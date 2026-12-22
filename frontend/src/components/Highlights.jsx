// Personal text highlights on flashcards and quiz questions (only you see yours).
//
// A highlight is saved as the highlighted words plus a little text either side, then found again in
// whatever the card renders to. Marks are added straight into the rendered HTML (which React leaves
// alone once set), and re-applied whenever the card or the highlights change.
//
// Ways to highlight:
//   • select text (mouse, or long-press on touch) → colour toolbar appears; `H` highlights the selection
//   • highlighter mode (button or `H` with nothing selected) → drag a finger, pen or mouse over words;
//     one finger draws, two fingers scroll/zoom
//   • tap a highlight → change its colour or remove it
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'

export const HL_COLORS = ['yellow', 'green', 'blue', 'pink']
const COLOR_KEY = 'ms_hl_color'

// ------------------------------------------------------------------ data
const cache = new Map() // "card:12" -> [highlight]
const subs = new Map() // key -> Set(setState)
const pending = new Map() // key -> Promise
const k = (kind, id) => `${kind}:${id}`

function publish(key) {
  for (const fn of subs.get(key) || []) fn(cache.get(key) || [])
}

/** Load highlights for many items at once (call when a study queue loads). */
export function prefetchHighlights(kind, ids) {
  const need = [...new Set(ids)].filter((id) => id && !cache.has(k(kind, id)) && !pending.has(k(kind, id)))
  if (!need.length) return Promise.resolve()
  const p = api.get(`/api/highlights?kind=${kind}&ids=${need.join(',')}`).then((out) => {
    for (const id of need) {
      cache.set(k(kind, id), out[String(id)] || [])
      pending.delete(k(kind, id))
      publish(k(kind, id))
    }
  }).catch(() => need.forEach((id) => pending.delete(k(kind, id))))
  need.forEach((id) => pending.set(k(kind, id), p))
  return p
}

export function useHighlights(kind, id) {
  const key = k(kind, id)
  const [list, setList] = useState(() => cache.get(key) || [])
  useEffect(() => {
    if (!id) return undefined
    setList(cache.get(key) || [])
    let set = subs.get(key)
    if (!set) subs.set(key, (set = new Set()))
    set.add(setList)
    if (!cache.has(key)) prefetchHighlights(kind, [id])
    return () => set.delete(setList)
  }, [key, kind, id])
  return list
}

async function addHighlight(kind, itemId, data) {
  const h = await api.post('/api/highlights', { kind, item_id: itemId, ...data })
  const key = k(kind, itemId)
  cache.set(key, [...(cache.get(key) || []), h])
  publish(key)
  return h
}

async function removeHighlights(kind, itemId, ids) {
  const key = k(kind, itemId)
  cache.set(key, (cache.get(key) || []).filter((h) => !ids.includes(h.id)))
  publish(key)
  await Promise.all(ids.map((id) => api.del(`/api/highlights/${id}`).catch(() => null)))
}

async function recolorHighlights(kind, itemId, ids, color) {
  const key = k(kind, itemId)
  cache.set(key, (cache.get(key) || []).map((h) => (ids.includes(h.id) ? { ...h, color } : h)))
  publish(key)
  await Promise.all(ids.map((id) => api.patch(`/api/highlights/${id}`, { color }).catch(() => null)))
}

// ------------------------------------------------------------------ text model
const BLOCKY = /^(UL|OL|TABLE|TBODY|THEAD|TFOOT|TR|COLGROUP|SELECT)$/

function textNodes(root) {
  const out = []
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let n
  let pos = 0
  while ((n = w.nextNode())) {
    out.push({ node: n, start: pos, end: pos + n.data.length })
    pos += n.data.length
  }
  return { nodes: out, text: out.map((x) => x.node.data).join('') }
}

/** Character offsets of a DOM point inside root (same counting as textNodes). */
function offsetOf(root, node, offset) {
  const r = document.createRange()
  r.setStart(root, 0)
  try {
    r.setEnd(node, offset)
  } catch {
    return null
  }
  return r.toString().length
}

function common(a, b, fromEnd) {
  let n = 0
  const max = Math.min(a.length, b.length)
  while (n < max && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++
  return n
}

/** Where a saved highlight sits in this text, or null if its words aren't there any more. */
export function findAnchor(text, h) {
  const q = h.quote
  if (!q) return null
  let best = null
  let bestScore = -1
  let i = text.indexOf(q)
  while (i !== -1) {
    const score = common(text.slice(Math.max(0, i - 40), i), h.prefix || '', true) + common(text.slice(i + q.length, i + q.length + 40), h.suffix || '', false)
    if (score > bestScore) { best = i; bestScore = score }
    i = text.indexOf(q, i + 1)
  }
  return best === null ? null : { start: best, end: best + q.length }
}

function wrap(root, start, end, h) {
  const { nodes } = textNodes(root)
  for (const t of nodes) {
    if (t.end <= start || t.start >= end) continue
    const node = t.node
    if (!node.data.trim() && node.parentNode && BLOCKY.test(node.parentNode.nodeName)) continue
    let target = node
    const a = Math.max(0, start - t.start)
    const b = Math.min(node.data.length, end - t.start)
    if (b <= a) continue
    if (a > 0) target = target.splitText(a)
    if (b - a < target.data.length) target.splitText(b - a)
    const mark = document.createElement('mark')
    mark.className = `hl hl-${h.color || 'yellow'}`
    mark.dataset.hl = h.id
    target.parentNode.insertBefore(mark, target)
    mark.appendChild(target)
  }
}

function clearMarks(root) {
  const marks = root.querySelectorAll('mark.hl')
  if (!marks.length) return
  marks.forEach((m) => m.replaceWith(...m.childNodes))
  root.normalize()
}

/** Paints `list` into the element at `ref`. `html` is whatever makes the content re-render. */
export function useApplyHighlights(ref, list, html, scope) {
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    clearMarks(root)
    const mine = list.filter((h) => (h.scope || '') === (scope || ''))
    if (!mine.length) return
    const { text } = textNodes(root)
    const placed = mine.map((h) => ({ h, at: findAnchor(text, h) })).filter((x) => x.at)
    for (const { h, at } of placed) wrap(root, at.start, at.end, h)
  }, [ref, list, html, scope])
}

/** A block of HTML you can highlight. */
export function HlHtml({ kind, itemId, scope = '', html, className = '', as: Tag = 'div' }) {
  const ref = useRef(null)
  const list = useHighlights(kind, itemId)
  useApplyHighlights(ref, list, html, scope)
  return <Tag ref={ref} className={`hl-root ${className}`} data-hl-kind={kind} data-hl-id={itemId} data-hl-scope={scope}
    dangerouslySetInnerHTML={{ __html: html }} />
}

// ------------------------------------------------------------------ mode (shared by the page)
const HlCtx = createContext(null)

export function useHighlighter() {
  return useContext(HlCtx) || { mode: false, setMode: () => {}, color: 'yellow', setColor: () => {} }
}

function rootOf(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement
  return el?.closest?.('.hl-root[data-hl-kind]') || null
}

function caretAt(x, y) {
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y)
    return p ? { node: p.offsetNode, offset: p.offset } : null
  }
  const r = document.caretRangeFromPoint?.(x, y)
  return r ? { node: r.startContainer, offset: r.startOffset } : null
}

function selectionInfo() {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  const root = rootOf(range.commonAncestorContainer)
  if (!root) return null
  return { range, root }
}

/** Turn a DOM range inside a root into the data we save. */
function describe(root, range) {
  let start = offsetOf(root, range.startContainer, range.startOffset)
  let end = offsetOf(root, range.endContainer, range.endOffset)
  if (start == null || end == null) return null
  if (end < start) [start, end] = [end, start]
  const { text } = textNodes(root)
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  if (end - start < 1) return null
  return {
    kind: root.dataset.hlKind,
    itemId: Number(root.dataset.hlId),
    data: { scope: root.dataset.hlScope || '', quote: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32) },
    start, end,
  }
}

/** Highlights in this root that overlap [start, end). */
function overlapping(root, start, end) {
  const ids = new Set()
  root.querySelectorAll('mark.hl').forEach((m) => {
    const s = offsetOf(root, m, 0)
    const e = s + m.textContent.length
    if (s < end && e > start) ids.add(Number(m.dataset.hl))
  })
  return [...ids]
}

/**
 * Wrap a study page in this. It owns the floating colour toolbar, highlighter mode and the `H` key.
 * `disabled` turns everything off (e.g. while a dialog is open).
 */
export function HighlightProvider({ children }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [mode, setModeState] = useState(false)
  const [color, setColorState] = useState(() => {
    try { return HL_COLORS.includes(localStorage.getItem(COLOR_KEY)) ? localStorage.getItem(COLOR_KEY) : 'yellow' } catch { return 'yellow' }
  })
  const [bar, setBar] = useState(null) // { x, y, below, sel?: {...}, hit?: {kind,itemId,ids,color} }
  const drag = useRef(null)
  const colorRef = useRef(color)
  colorRef.current = color

  const setColor = useCallback((c) => {
    setColorState(c)
    try { localStorage.setItem(COLOR_KEY, c) } catch { /* private mode */ }
  }, [])
  const setMode = useCallback((v) => {
    setModeState((m) => (typeof v === 'function' ? v(m) : v))
    setBar(null)
    window.getSelection()?.removeAllRanges()
  }, [])

  const create = useCallback(async (root, range, c = colorRef.current) => {
    let d = describe(root, range)
    window.getSelection()?.removeAllRanges()
    setBar(null)
    if (!d) return
    // Highlighting over existing highlights merges them into one, in the new colour.
    const old = overlapping(root, d.start, d.end)
    if (old.length) {
      let { start, end } = d
      root.querySelectorAll('mark.hl').forEach((m) => {
        if (!old.includes(Number(m.dataset.hl))) return
        const s0 = offsetOf(root, m, 0)
        start = Math.min(start, s0)
        end = Math.max(end, s0 + m.textContent.length)
      })
      const { text } = textNodes(root)
      d = { ...d, data: { ...d.data, quote: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32) } }
    }
    try {
      await addHighlight(d.kind, d.itemId, { ...d.data, color: c })
      if (old.length) await removeHighlights(d.kind, d.itemId, old)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }, [toast, errorText])

  // Selection → toolbar (not in highlighter mode, which saves straight away).
  useEffect(() => {
    if (mode) return undefined
    let timer = null
    const show = () => {
      const info = selectionInfo()
      if (!info) { setBar((b) => (b?.sel ? null : b)); return }
      const rect = info.range.getBoundingClientRect()
      if (!rect.width && !rect.height) return
      const d = describe(info.root, info.range)
      if (!d) return
      const touch = window.matchMedia?.('(pointer: coarse)').matches
      setBar({ x: rect.left + rect.width / 2, y: touch ? rect.bottom : rect.top, below: touch, sel: { root: info.root, range: info.range.cloneRange(), d, overlaps: overlapping(info.root, d.start, d.end) } })
    }
    const onChange = () => { clearTimeout(timer); timer = setTimeout(show, 180) }
    document.addEventListener('selectionchange', onChange)
    return () => { clearTimeout(timer); document.removeEventListener('selectionchange', onChange) }
  }, [mode])

  // Tap a highlight → its toolbar (or, in highlighter mode, remove it).
  useEffect(() => {
    const onClick = (e) => {
      const m = e.target.closest?.('mark.hl')
      if (!m) return
      const root = rootOf(m)
      if (!root || selectionInfo()) return
      e.preventDefault()
      e.stopPropagation()
      const kind = root.dataset.hlKind
      const itemId = Number(root.dataset.hlId)
      const id = Number(m.dataset.hl)
      if (mode) return // handled on pointerup
      const rect = m.getBoundingClientRect()
      const touch = window.matchMedia?.('(pointer: coarse)').matches
      setBar({ x: rect.left + rect.width / 2, y: touch ? rect.bottom : rect.top, below: touch, hit: { kind, itemId, ids: [id], color: m.className.match(/hl-(\w+)/)?.[1] } })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [mode])

  // Highlighter mode: drag over words with any pointer.
  useEffect(() => {
    if (!mode) return undefined
    const down = (e) => {
      if (e.button > 0) return
      const root = rootOf(e.target)
      if (!root) return
      const c = caretAt(e.clientX, e.clientY)
      if (!c || !root.contains(c.node)) return
      e.preventDefault()
      const onMark = e.target.closest('mark.hl')
      drag.current = { id: e.pointerId, root, start: c, moved: false, x: e.clientX, y: e.clientY, mark: onMark ? Number(onMark.dataset.hl) : null }
      root.setPointerCapture?.(e.pointerId)
    }
    const move = (e) => {
      const g = drag.current
      if (!g || g.id !== e.pointerId) return
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return
      g.moved = true
      const c = caretAt(e.clientX, e.clientY)
      if (!c || !g.root.contains(c.node)) return
      g.end = c
      try { window.getSelection().setBaseAndExtent(g.start.node, g.start.offset, c.node, c.offset) } catch { /* outside */ }
      e.preventDefault()
    }
    const up = (e) => {
      const g = drag.current
      if (!g || g.id !== e.pointerId) return
      drag.current = null
      const sel = window.getSelection()
      if (g.moved && sel && !sel.isCollapsed && sel.rangeCount) create(g.root, sel.getRangeAt(0))
      else {
        sel?.removeAllRanges()
        if (!g.moved && g.mark) removeHighlights(g.root.dataset.hlKind, Number(g.root.dataset.hlId), [g.mark])
      }
    }
    const cancel = () => { drag.current = null }
    document.addEventListener('pointerdown', down, { capture: true, passive: false })
    document.addEventListener('pointermove', move, { capture: true, passive: false })
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', cancel, true)
    return () => {
      document.removeEventListener('pointerdown', down, { capture: true })
      document.removeEventListener('pointermove', move, { capture: true })
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', cancel, true)
    }
  }, [mode, create])

  // `H`: highlight the selection, or switch highlighter mode. Esc leaves the mode / closes the toolbar.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'h' || e.key === 'H') {
        const info = selectionInfo()
        e.preventDefault()
        e.stopImmediatePropagation()
        if (info) create(info.root, info.range)
        else setMode((m) => !m)
      } else if (e.key === 'Escape' && (bar || mode)) {
        e.stopImmediatePropagation()
        if (bar) { setBar(null); window.getSelection()?.removeAllRanges() } else setMode(false)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [bar, mode, create, setMode])

  // Hide the toolbar when scrolling or tapping elsewhere.
  useEffect(() => {
    if (!bar) return undefined
    const close = (e) => {
      if (e.type === 'pointerdown' && (e.target.closest?.('.hl-toolbar') || e.target.closest?.('mark.hl'))) return
      if (e.type === 'pointerdown' && bar.sel) return // the selection change will decide
      setBar(null)
    }
    window.addEventListener('scroll', close, true)
    document.addEventListener('pointerdown', close, true)
    return () => { window.removeEventListener('scroll', close, true); document.removeEventListener('pointerdown', close, true) }
  }, [bar])

  const pick = async (c) => {
    setColor(c)
    if (bar?.sel) return create(bar.sel.root, bar.sel.range, c)
    if (bar?.hit) { recolorHighlights(bar.hit.kind, bar.hit.itemId, bar.hit.ids, c); setBar(null) }
  }
  const remove = () => {
    const target = bar?.hit || (bar?.sel && { kind: bar.sel.d.kind, itemId: bar.sel.d.itemId, ids: bar.sel.overlaps })
    if (target?.ids?.length) removeHighlights(target.kind, target.itemId, target.ids)
    window.getSelection()?.removeAllRanges()
    setBar(null)
  }

  const value = useMemo(() => ({ mode, setMode, color, setColor }), [mode, setMode, color, setColor])
  const canRemove = !!(bar && (bar.hit || bar.sel?.overlaps?.length))
  return (
    <HlCtx.Provider value={value}>
      <div className={mode ? 'hl-mode' : ''} style={{ display: 'contents' }}>{children}</div>
      {bar && createPortal(
        <div className={`hl-toolbar ${bar.below ? 'below' : ''}`} role="toolbar" aria-label={t('highlight')}
          style={{ left: Math.max(120, Math.min(window.innerWidth - 120, bar.x)), top: bar.y }}
          onPointerDown={(e) => e.preventDefault()}>
          {HL_COLORS.map((c) => (
            <button key={c} type="button" className={`hl-swatch hl-${c} ${(bar.hit?.color || color) === c ? 'on' : ''}`}
              onClick={() => pick(c)} aria-label={t('hl_color_' + c)} title={t('hl_color_' + c)} />
          ))}
          {canRemove && <button type="button" className="hl-remove" onClick={remove} aria-label={t('remove_highlight')} title={t('remove_highlight')}><Icon name="x" size={16} /></button>}
        </div>,
        document.body,
      )}
      {mode && createPortal(
        <div className="hl-modebar" role="status">
          <Icon name="highlighter" size={18} />
          <span className="hl-modebar-text">{t('hl_mode_on')}</span>
          {HL_COLORS.map((c) => (
            <button key={c} type="button" className={`hl-swatch hl-${c} ${color === c ? 'on' : ''}`} onClick={() => setColor(c)} aria-label={t('hl_color_' + c)} />
          ))}
          <button type="button" className="btn btn-small" onClick={() => setMode(false)}>{t('done')}</button>
        </div>,
        document.body,
      )}
    </HlCtx.Provider>
  )
}

/** The marker button for a study/quiz top bar. */
export function HighlighterButton() {
  const { t } = useT()
  const { mode, setMode } = useHighlighter()
  return (
    <button className={`icon-btn hl-toggle ${mode ? 'on' : ''}`} onClick={() => setMode((m) => !m)} aria-pressed={mode}
      aria-label={t('highlighter')} title={`${t('highlighter')} (H)`}>
      <Icon name="highlighter" />
    </button>
  )
}
