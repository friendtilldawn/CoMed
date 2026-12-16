import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({ gfm: true, breaks: true })

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('href') && !node.getAttribute('href').startsWith('#')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

const PURIFY = {
  ADD_TAGS: ['audio', 'video', 'source', 'details', 'summary'],
  ADD_ATTR: ['controls', 'preload', 'target'],
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'script'],
}

export function sanitize(html) {
  return DOMPurify.sanitize(html || '', PURIFY)
}

const CLOZE_RE = /{{c(\d+)::((?:(?!{{c\d+::)(?!}}).)*?)(?:::((?:(?!{{c\d+::)(?!}}).)*?))?}}/gs

/** n = active cloze number; n = null highlights every cloze (used in card lists). */
export function renderCloze(text, n, answer) {
  let out = text || ''
  let prev
  do {
    prev = out
    out = out.replace(CLOZE_RE, (_m, num, content, hint) => {
      if (n === null) return `<span class="cloze">${content}</span>`
      if (Number(num) !== n) return content
      return answer ? `<span class="cloze">${content}</span>` : `<span class="cloze cloze-q">[${hint || '…'}]</span>`
    })
  } while (out !== prev)
  return out
}

const CALLOUT_KINDS = ['note', 'tip', 'pearl', 'warning', 'redflag', 'important', 'caution']

function slug(text, used) {
  let s = text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'h'
  let k = s
  let i = 2
  while (used.has(k)) k = `${s}-${i++}`
  used.add(k)
  return k
}

/** Markdown -> sanitized HTML (+ table of contents for h2/h3). */
export function renderMarkdown(md, t = (k) => k) {
  let html = marked.parse(md || '')
  html = html.replace(/<blockquote>\s*<p>\[!(\w+)\]\s*(?:<br\s*\/?>)?\s*/gi, (m, kind) => {
    const k = kind.toLowerCase()
    if (!CALLOUT_KINDS.includes(k)) return m
    return `<blockquote class="callout callout-${k}"><p class="callout-title">${t('callout_' + k)}</p><p>`
  })
  html = html.replace(/<p>\s*<\/p>/g, '')
  html = sanitize(html)
  const toc = []
  const used = new Set()
  html = html.replace(/<h([23])([^>]*)>(.*?)<\/h\1>/g, (_m, lvl, attrs, inner) => {
    const id = slug(inner, used)
    toc.push({ id, level: Number(lvl), text: inner.replace(/<[^>]+>/g, '') })
    return `<h${lvl}${attrs} id="${id}">${inner}</h${lvl}>`
  })
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>')
  return { html, toc }
}

function md(text) {
  return renderMarkdown(text).html
}

const CALLOUT_LABEL = { note: 'Note', tip: 'Tip', pearl: 'Pearl', warning: 'Warning', redflag: 'Red flag', important: 'Important', caution: 'Caution' }

/** Markdown card text -> plain HTML for the visual editor (callouts kept, no table wrappers or heading ids). */
export function markdownToHtml(text) {
  if (!text) return ''
  let html = marked.parse(text)
  html = html.replace(/<blockquote>\s*<p>\[!(\w+)\]\s*(?:<br\s*\/?>)?\s*/gi, (m, kind) => {
    const k = kind.toLowerCase()
    if (!CALLOUT_KINDS.includes(k)) return m
    return `<blockquote class="callout callout-${k}"><p class="callout-title">${CALLOUT_LABEL[k] || k}</p><p>`
  })
  return sanitize(html.replace(/<p>\s*<\/p>/g, '')).trim()
}

/** HTML for one face of a card. side: 'front' | 'back' (back includes the question). */
export function cardHtml(card, side) {
  if (!card) return ''
  const body = (text) => (card.format === 'html' ? sanitize(text || '') : md(text))
  const extra = () => (card.extra ? `<div class="card-extra">${body(card.extra)}</div>` : '')
  if (card.format === 'html' && card.type !== 'basic' && card.type !== 'cloze') {
    // Anki notes: the answer side may already include the question.
    if (side === 'front') return sanitize(card.front)
    if (card.back_has_front) return sanitize(card.back) + extra()
    return sanitize(card.front) + '<hr class="answer-rule">' + sanitize(card.back) + extra()
  }
  if (card.type === 'cloze') {
    const n = card.cloze_ord
    if (side === 'front') return body(renderCloze(card.front, n, false))
    return body(renderCloze(card.front, n, true)) + extra()
  }
  const front = body(card.front)
  if (side === 'front') return front
  return `${front}<hr class="answer-rule">${body(card.back)}${extra()}`
}

/** One-line plain preview for lists. */
export function cardPreview(card, field = 'front') {
  let s = card[field] || ''
  s = s.replace(/{{c\d+::(.*?)(?:::[^}]*)?}}/gs, '[$1]')
  s = s.replace(/(^|\n)\s*(?:[-+]|\d+\.)\s+/g, ' • ')
  s = s.replace(/<[^>]+>/g, ' ').replace(/[*_#>`|]/g, '').replace(/&nbsp;/g, ' ')
  const el = document.createElement('textarea')
  el.innerHTML = s
  return el.value.replace(/\s+/g, ' ').trim()
}
