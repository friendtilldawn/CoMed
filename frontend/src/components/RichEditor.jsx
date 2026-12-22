// A "what you see is what you get" editor for card text. It edits the card's HTML in place, so
// cards imported from Anki keep their own layout (chips, callouts, colours) instead of being
// flattened, and there's still an HTML view for anyone who wants it.
import DOMPurify from 'dompurify'
import { useEffect, useRef, useState } from 'react'
import { useT, useToast } from '../context'
import { sanitize } from '../render'
import { uploadImage } from './upload'
import Icon from './Icon'

const PASTE_CLEAN = { FORBID_ATTR: ['style', 'class', 'id'], FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'input', 'button', 'font', 'meta'] }
const CLOZE_NUM = /{{c(\d+)::/g

const exec = (cmd, arg = null) => document.execCommand(cmd, false, arg)

function selectionIn(el) {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return null
  const r = sel.getRangeAt(0)
  return el.contains(r.commonAncestorContainer) ? { sel, range: r } : null
}

function closest(el, node, tag) {
  let n = node?.nodeType === 3 ? node.parentNode : node
  while (n && n !== el) {
    if (n.nodeName === tag) return n
    n = n.parentNode
  }
  return null
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** True when HTML carries its own layout (classes, inline styles, divs) that a plain editor would lose. */
export function isStyledHtml(html) {
  return /\s(class|style)=|<div[\s>]|<span[\s>]/i.test(html || '')
}

export default function RichEditor({ value, onChange, placeholder = '', cloze = false, minHeight = 120, autoFocus = false, label }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const ref = useRef(null)
  const last = useRef(null)
  const fileRef = useRef(null)
  const [source, setSource] = useState(false)
  const [active, setActive] = useState({})
  const [inTable, setInTable] = useState(false)

  // Only push outside changes into the editable area (pushing our own edits back would move the caret).
  useEffect(() => {
    if (source || !ref.current) return
    if (value !== last.current) {
      ref.current.innerHTML = sanitize(value || '')
      last.current = value
    }
  }, [value, source])

  useEffect(() => {
    if (autoFocus && ref.current) setTimeout(() => ref.current?.focus({ preventScroll: true }), 30)
  }, [autoFocus])

  useEffect(() => {
    const onSel = () => {
      const el = ref.current
      const s = el && selectionIn(el)
      if (!s) return
      setActive({
        bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'), strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'), ol: document.queryCommandState('insertOrderedList'),
        sub: document.queryCommandState('subscript'), sup: document.queryCommandState('superscript'),
        h: !!closest(el, s.range.startContainer, 'H3'), mark: !!closest(el, s.range.startContainer, 'MARK'),
      })
      setInTable(!!closest(el, s.range.startContainer, 'TD') || !!closest(el, s.range.startContainer, 'TH'))
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  const emit = () => {
    const el = ref.current
    if (!el) return
    const empty = !el.textContent.trim() && !el.querySelector('img, audio, table, hr')
    const html = empty ? '' : el.innerHTML
    last.current = html
    onChange(html)
  }
  const run = (fn) => (e) => {
    e.preventDefault()
    ref.current?.focus()
    try { document.execCommand('styleWithCSS', false, false) } catch { /* older browsers */ }
    fn()
    emit()
  }

  const toggleHeading = () => {
    const s = selectionIn(ref.current)
    exec('formatBlock', s && closest(ref.current, s.range.startContainer, 'H3') ? 'P' : 'H3')
  }
  const toggleMark = () => {
    const s = selectionIn(ref.current)
    if (!s) return
    const m = closest(ref.current, s.range.startContainer, 'MARK')
    if (m) {
      m.replaceWith(...m.childNodes)
      return
    }
    if (s.range.collapsed) return
    const mark = document.createElement('mark')
    mark.appendChild(s.range.extractContents())
    s.range.insertNode(mark)
    s.sel.removeAllRanges()
    const r = document.createRange()
    r.selectNodeContents(mark)
    s.sel.addRange(r)
  }
  const red = () => {
    try { document.execCommand('styleWithCSS', false, true) } catch { /* ignore */ }
    exec('foreColor', document.queryCommandValue('foreColor').replace(/\s/g, '') === 'rgb(192,57,43)' ? 'inherit' : '#c0392b')
  }
  const link = () => {
    const url = window.prompt(t('link_url'), 'https://')
    if (url && /^https?:\/\//i.test(url.trim())) exec('createLink', url.trim())
  }
  const placeCaret = (node) => {
    const r = document.createRange()
    r.selectNodeContents(node)
    r.collapse(true)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
  }
  const table = () => {
    const cell = (tag) => `<${tag}><br></${tag}>`
    exec('insertHTML', `<table data-new="1"><thead><tr>${cell('th')}${cell('th')}</tr></thead><tbody><tr>${cell('td')}${cell('td')}</tr><tr>${cell('td')}${cell('td')}</tr></tbody></table><p><br></p>`)
    const tb = ref.current?.querySelector('table[data-new]')
    if (tb) {
      tb.removeAttribute('data-new')
      placeCaret(tb.querySelector('th, td'))
    }
  }
  // Tab / Shift+Tab move between table cells; Tab in the last cell adds a row.
  const tabInTable = (back) => {
    const s = selectionIn(ref.current)
    const cell = s && (closest(ref.current, s.range.startContainer, 'TD') || closest(ref.current, s.range.startContainer, 'TH'))
    if (!cell) return false
    const cells = [...cell.closest('table').querySelectorAll('th, td')]
    const i = cells.indexOf(cell)
    let next = cells[i + (back ? -1 : 1)]
    if (!next && !back) {
      addRow()
      next = [...cell.closest('table').querySelectorAll('th, td')][i + 1]
    }
    if (next) placeCaret(next)
    return true
  }
  const addRow = () => {
    const s = selectionIn(ref.current)
    const tr = s && closest(ref.current, s.range.startContainer, 'TR')
    if (!tr) return
    const row = document.createElement('tr')
    for (let i = 0; i < tr.children.length; i++) row.appendChild(Object.assign(document.createElement('td'), { innerHTML: '<br>' }))
    const body = tr.parentNode.nodeName === 'THEAD' ? tr.closest('table').querySelector('tbody') || tr.parentNode : tr.parentNode
    if (tr.parentNode.nodeName === 'THEAD') body.prepend(row)
    else tr.after(row)
  }
  const addCol = () => {
    const s = selectionIn(ref.current)
    const cell = s && (closest(ref.current, s.range.startContainer, 'TD') || closest(ref.current, s.range.startContainer, 'TH'))
    if (!cell) return
    const idx = [...cell.parentNode.children].indexOf(cell)
    cell.closest('table').querySelectorAll('tr').forEach((tr) => {
      const ref2 = tr.children[idx]
      const n = document.createElement(ref2?.nodeName === 'TH' ? 'th' : 'td')
      n.innerHTML = '<br>'
      if (ref2) ref2.after(n)
      else tr.appendChild(n)
    })
  }
  const callout = (kind) => {
    exec('insertHTML', `<blockquote class="callout callout-${kind}"><p class="callout-title">${escapeHtml(t('callout_' + kind))}</p><p>${escapeHtml(window.getSelection()?.toString() || '…')}</p></blockquote><p><br></p>`)
  }
  const makeCloze = (same = false) => {
    const el = ref.current
    const nums = [...(el.textContent || '').matchAll(CLOZE_NUM)].map((m) => Number(m[1]))
    const top = nums.length ? Math.max(...nums) : 0
    const n = same && top ? top : top + 1
    const [, lead, core, trail] = (window.getSelection()?.toString() || '').match(/^(\s*)([\s\S]*?)(\s*)$/)
    exec('insertText', `${lead}{{c${n}::${core || '…'}}}${trail}`)
  }
  const insertImageFile = async (file) => {
    try {
      const url = await uploadImage(file)
      ref.current?.focus()
      exec('insertHTML', `<img src="${url}" alt="">`)
      emit()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const onPaste = (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
    if (files.length) {
      e.preventDefault()
      files.forEach(insertImageFile)
      return
    }
    const html = e.clipboardData?.getData('text/html')
    if (html) {
      e.preventDefault()
      exec('insertHTML', DOMPurify.sanitize(html, PASTE_CLEAN))
      emit()
    }
  }
  const onDrop = (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    e.preventDefault()
    files.forEach(insertImageFile)
  }
  const onKeyDown = (e) => {
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.shiftKey && e.key.toLowerCase() === 'c' && cloze) { e.preventDefault(); makeCloze(e.altKey); emit() }
    else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); emit() }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); toggleMark(); emit() }
    else if (e.key === 'Tab' && !mod && tabInTable(e.shiftKey)) { e.preventDefault(); emit() }
  }

  const Btn = ({ on, label: l, title, onPress, children, wide }) => (
    <button type="button" className={`rt-btn ${on ? 'on' : ''} ${wide ? 'wide' : ''}`} title={title || l} aria-label={l} aria-pressed={on ? true : undefined}
      onMouseDown={onPress} disabled={source && !wide}>{children}</button>
  )

  return (
    <div className={`rich ${source ? 'is-source' : ''}`}>
      <div className="rt-bar" role="toolbar" aria-label={label || t('formatting')}>
        <Btn label={t('fmt_bold')} title={`${t('fmt_bold')} (Ctrl+B)`} on={active.bold} onPress={run(() => exec('bold'))}><b>B</b></Btn>
        <Btn label={t('fmt_italic')} title={`${t('fmt_italic')} (Ctrl+I)`} on={active.italic} onPress={run(() => exec('italic'))}><i>I</i></Btn>
        <Btn label={t('fmt_underline')} title={`${t('fmt_underline')} (Ctrl+U)`} on={active.underline} onPress={run(() => exec('underline'))}><u>U</u></Btn>
        <Btn label={t('fmt_highlight')} title={`${t('fmt_highlight')} (Ctrl+Shift+H)`} on={active.mark} onPress={run(toggleMark)}><mark className="rt-mark">ab</mark></Btn>
        <Btn label={t('fmt_red')} onPress={run(red)}><span className="rt-red">A</span></Btn>
        <span className="rt-sep" />
        <Btn label={t('fmt_heading')} on={active.h} onPress={run(toggleHeading)}>H</Btn>
        <Btn label={t('fmt_bullets')} on={active.ul} onPress={run(() => exec('insertUnorderedList'))}>•≡</Btn>
        <Btn label={t('fmt_numbers')} on={active.ol} onPress={run(() => exec('insertOrderedList'))}>1≡</Btn>
        <Btn label={t('fmt_sub')} on={active.sub} onPress={run(() => exec('subscript'))}>x₂</Btn>
        <Btn label={t('fmt_sup')} on={active.sup} onPress={run(() => exec('superscript'))}>x²</Btn>
        <span className="rt-sep" />
        <Btn label={t('fmt_link')} title={`${t('fmt_link')} (Ctrl+K)`} onPress={run(link)}><Icon name="link" size={16} /></Btn>
        <Btn label={t('insert_image')} onPress={(e) => { e.preventDefault(); fileRef.current?.click() }}><Icon name="image" size={16} /></Btn>
        <Btn label={t('fmt_table')} onPress={run(table)}>▦</Btn>
        {inTable && <Btn label={t('fmt_add_row')} onPress={run(addRow)}>+≡</Btn>}
        {inTable && <Btn label={t('fmt_add_col')} onPress={run(addCol)}>+⫼</Btn>}
        <Btn label={t('callout_pearl')} title={t('fmt_callout_pearl')} onPress={run(() => callout('pearl'))}>💎</Btn>
        <Btn label={t('callout_redflag')} title={t('fmt_callout_redflag')} onPress={run(() => callout('redflag'))}>🚩</Btn>
        {cloze && (
          <Btn wide label={t('cloze_btn')} title={t('cloze_btn_title')} onPress={run(() => makeCloze(false))}><span className="rt-cloze">[…]</span> {t('cloze_btn')}</Btn>
        )}
        <span className="rt-sep" />
        <Btn label={t('fmt_clear')} onPress={run(() => { exec('removeFormat'); exec('unlink') })}>T̸</Btn>
        <Btn label={t('undo')} onPress={run(() => exec('undo'))}><Icon name="undo" size={16} /></Btn>
        <button type="button" className={`rt-btn wide ${source ? 'on' : ''}`} title={t('fmt_source')} aria-pressed={source}
          onClick={() => {
            if (source && ref.current) {
              ref.current.innerHTML = sanitize(value || '')
              last.current = value
            }
            setSource((s) => !s)
          }}>
          {'</>'}
        </button>
      </div>
      {source ? (
        <textarea className="rt-source" value={value || ''} onChange={(e) => onChange(e.target.value)} style={{ minHeight }} spellCheck={false} />
      ) : (
        <div
          ref={ref}
          className="rich-area prose card-content"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          data-placeholder={placeholder}
          style={{ minHeight }}
          onInput={emit}
          onBlur={emit}
          onPaste={onPaste}
          onDrop={onDrop}
          onKeyDown={onKeyDown}
        />
      )}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) insertImageFile(f) }} />
    </div>
  )
}
