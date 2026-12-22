// PDF reader built on PDF.js, so PDFs look and work the same on phones, tablets and computers
// (browsers' own viewers differ a lot: iPhones often show only the first page, Android downloads it).
// Loaded only when someone opens a PDF.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'
import 'pdfjs-dist/legacy/web/pdf_viewer.css'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { useT } from '../context'
import Icon from './Icon'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const POS_KEY = 'ms_pdf_pos:'
const TOC_KEY = 'ms_pdf_toc' // keep the contents panel open on wide screens

/** The PDF's bookmarks as a tree, each with the page it points to (for marking the current section). */
async function loadOutline(doc) {
  const raw = await doc.getOutline().catch(() => null)
  if (!raw?.length) return { tree: [], flat: [] }
  let id = 0
  const pageOf = async (dest) => {
    try {
      const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      if (!Array.isArray(d) || d[0] == null) return null
      if (typeof d[0] === 'object') return (await doc.getPageIndex(d[0])) + 1
      if (Number.isInteger(d[0])) return d[0] + 1
    } catch { /* broken bookmark */ }
    return null
  }
  const build = (items, depth, parent) => items.map((it) => {
    const node = { id: id++, title: (it.title || '').trim() || '—', dest: it.dest, url: it.url, bold: it.bold, italic: it.italic, depth, parent, page: null }
    node.items = it.items?.length ? build(it.items, depth + 1, node) : []
    return node
  })
  const tree = build(raw, 0, null)
  const flat = []
  const walk = (list) => list.forEach((n) => { flat.push(n); walk(n.items) })
  walk(tree)
  await Promise.all(flat.slice(0, 3000).map(async (n) => { if (n.dest) n.page = await pageOf(n.dest) }))
  return { tree, flat }
}

/** The section you're in: the bookmark that starts nearest before the current page. */
function activeFor(flat, page) {
  let best = null
  for (const n of flat) if (n.page != null && n.page <= page && (!best || n.page >= best.page)) best = n
  return best
}

function TocTree({ items, activeId, open, toggle, pick }) {
  return (
    <ul className="toc-list" role="group">
      {items.map((n) => (
        <li key={n.id} role="treeitem" aria-expanded={n.items.length ? open.has(n.id) : undefined} aria-selected={n.id === activeId}>
          <div className={`toc-row ${n.id === activeId ? 'active' : ''}`} style={{ '--depth': n.depth }}>
            {n.items.length
              ? <button type="button" className={`toc-fold ${open.has(n.id) ? 'open' : ''}`} onClick={() => toggle(n.id)} aria-label={n.title} tabIndex={-1}><Icon name="chevron" size={15} /></button>
              : <span className="toc-fold" aria-hidden="true" />}
            <button type="button" className={`toc-link ${n.bold ? 'b' : ''} ${n.italic ? 'i' : ''}`} onClick={() => pick(n)} data-toc={n.id}>
              <span className="toc-title">{n.title}</span>
              {n.page != null && <span className="toc-page">{n.page}</span>}
            </button>
          </div>
          {n.items.length > 0 && open.has(n.id) && <TocTree items={n.items} activeId={activeId} open={open} toggle={toggle} pick={pick} />}
        </li>
      ))}
    </ul>
  )
}

/**
 * `url` of the PDF; `inline` shows it in the page with a button to go full screen, otherwise it opens
 * full screen and `onClose` closes it.
 */
export default function PdfReader({ url, title, downloadUrl, onClose, inline = false }) {
  const { t } = useT()
  const containerRef = useRef(null)
  const viewerRef = useRef(null)
  const pdf = useRef(null) // { viewer, eventBus, doc, task }
  const [full, setFull] = useState(!inline)
  const [state, setState] = useState({ loading: true, progress: 0, error: null })
  const [pages, setPages] = useState(0)
  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [scale, setScale] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)
  const [dark, setDark] = useState(() => document.documentElement.getAttribute('data-theme') === 'dark')
  const [find, setFind] = useState(null) // null = closed, else { query, total, current }
  const findInput = useRef(null)
  const readerRef = useRef(null)
  const tocRef = useRef(null)
  const [outline, setOutline] = useState({ tree: [], flat: [] })
  const [toc, setToc] = useState(false)
  const [tocOpen, setTocOpen] = useState(() => new Set()) // folded-open bookmark ids
  const [wide, setWide] = useState(true)

  // ---------------------------------------------------------------- load
  useEffect(() => {
    const container = containerRef.current
    const eventBus = new EventBus()
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer' })
    const findController = new PDFFindController({ eventBus, linkService })
    const viewer = new PDFViewer({
      container, viewer: viewerRef.current, eventBus, linkService, findController,
      textLayerMode: 1, removePageBorders: false,
      maxCanvasPixels: window.matchMedia?.('(pointer: coarse)').matches ? 2 ** 24 : 2 ** 25,
    })
    linkService.setViewer(viewer)
    pdf.current = { viewer, eventBus, linkService }
    let alive = true

    eventBus.on('pagesinit', () => {
      viewer.currentScaleValue = 'auto' // fits the width on phones, caps at 125% on big screens
      let saved = 0
      try { saved = Number(localStorage.getItem(POS_KEY + url)) || 0 } catch { /* private mode */ }
      if (saved > 1 && saved <= viewer.pagesCount) viewer.currentPageNumber = saved
    })
    eventBus.on('pagechanging', (e) => {
      setPage(e.pageNumber)
      setPageInput(String(e.pageNumber))
      try { localStorage.setItem(POS_KEY + url, String(e.pageNumber)) } catch { /* ignore */ }
    })
    eventBus.on('scalechanging', (e) => {
      setScale(e.scale)
      setFitWidth(e.presetValue === 'page-width' || e.presetValue === 'auto')
    })
    eventBus.on('updatefindmatchescount', ({ matchesCount }) => setFind((f) => f && { ...f, total: matchesCount.total, current: matchesCount.current }))
    eventBus.on('updatefindcontrolstate', ({ matchesCount }) => matchesCount && setFind((f) => f && { ...f, total: matchesCount.total, current: matchesCount.current }))

    const task = pdfjs.getDocument({
      url, withCredentials: true,
      cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/',
    })
    task.onProgress = ({ loaded, total }) => alive && total && setState((s) => ({ ...s, progress: Math.min(1, loaded / total) }))
    pdf.current.task = task
    task.promise.then((doc) => {
      if (!alive) return
      pdf.current.doc = doc
      viewer.setDocument(doc)
      linkService.setDocument(doc)
      setPages(doc.numPages)
      setState({ loading: false, progress: 1, error: null })
      loadOutline(doc).then((o) => {
        if (!alive) return
        setOutline(o)
        let keep = false
        try { keep = localStorage.getItem(TOC_KEY) === '1' } catch { /* ignore */ }
        if (o.tree.length && keep && (readerRef.current?.clientWidth || 0) >= 760) setToc(true)
      })
    }).catch((err) => {
      if (!alive) return
      setState({ loading: false, progress: 0, error: err?.name === 'PasswordException' ? 'pdf_password' : 'pdf_failed' })
    })

    // Keep "fit to width" when the window or tablet rotates.
    const ro = new ResizeObserver(() => {
      const v = viewer.currentScaleValue
      if (v === 'page-width' || v === 'auto') viewer.currentScaleValue = v
    })
    ro.observe(container)

    return () => {
      alive = false
      ro.disconnect()
      task.destroy()
      try { viewer.setDocument(null) } catch { /* already gone */ }
      pdf.current = null
    }
  }, [url])

  // ---------------------------------------------------------------- pinch / ctrl+wheel zoom
  useEffect(() => {
    const container = containerRef.current
    const viewerEl = viewerRef.current
    let pinch = null
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    const start = (e) => {
      if (e.touches.length !== 2) return
      const [a, b] = e.touches
      const rect = viewerEl.getBoundingClientRect()
      const cx = (a.clientX + b.clientX) / 2
      const cy = (a.clientY + b.clientY) / 2
      pinch = { d0: dist(a, b), ratio: 1, cx, cy }
      viewerEl.style.transformOrigin = `${cx - rect.left}px ${cy - rect.top}px`
    }
    const move = (e) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const [a, b] = e.touches
      pinch.ratio = Math.max(0.3, Math.min(6, dist(a, b) / pinch.d0))
      viewerEl.style.transform = `scale(${pinch.ratio})`
    }
    const end = () => {
      if (!pinch) return
      const { ratio, cx, cy } = pinch
      pinch = null
      viewerEl.style.transform = ''
      if (Math.abs(ratio - 1) > 0.02) pdf.current?.viewer.updateScale({ scaleFactor: ratio, origin: [cx, cy] })
    }
    const wheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      pdf.current?.viewer.updateScale({ scaleFactor: Math.exp(-e.deltaY / 200), origin: [e.clientX, e.clientY] })
    }
    container.addEventListener('touchstart', start, { passive: true })
    container.addEventListener('touchmove', move, { passive: false })
    container.addEventListener('touchend', end)
    container.addEventListener('touchcancel', end)
    container.addEventListener('wheel', wheel, { passive: false })
    return () => {
      container.removeEventListener('touchstart', start)
      container.removeEventListener('touchmove', move)
      container.removeEventListener('touchend', end)
      container.removeEventListener('touchcancel', end)
      container.removeEventListener('wheel', wheel)
    }
  }, [])

  // ---------------------------------------------------------------- actions
  const go = useCallback((n) => {
    const v = pdf.current?.viewer
    if (!v || !v.pagesCount) return
    v.currentPageNumber = Math.max(1, Math.min(v.pagesCount, n))
  }, [])
  const zoom = useCallback((steps) => pdf.current?.viewer.updateScale({ steps }), [])
  // Tap the percentage: fit (auto) ↔ fill the whole width.
  const fit = useCallback(() => {
    const v = pdf.current?.viewer
    if (v) v.currentScaleValue = v.currentScaleValue === 'auto' ? 'page-width' : 'auto'
  }, [])
  const search = useCallback((query, again = false, previous = false) => {
    pdf.current?.eventBus.dispatch('find', {
      source: null, type: again ? 'again' : '', query, caseSensitive: false, entireWord: false,
      highlightAll: true, findPrevious: previous, matchDiacritics: false,
    })
  }, [])
  const openFind = useCallback(() => {
    setFind((f) => f || { query: '', total: 0, current: 0 })
    setTimeout(() => findInput.current?.focus(), 30)
  }, [])
  const closeFind = useCallback(() => {
    setFind(null)
    pdf.current?.eventBus.dispatch('findbarclose', { source: null })
  }, [])

  // Contents: side panel when the reader is wide, a sheet from the bottom when it's narrow.
  useEffect(() => {
    const el = readerRef.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => setWide(el.clientWidth >= 760))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const active = useMemo(() => activeFor(outline.flat, page), [outline, page])
  const showToc = useCallback((v) => {
    setToc(v)
    if (wide) { try { localStorage.setItem(TOC_KEY, v ? '1' : '0') } catch { /* ignore */ } }
  }, [wide])
  // Opening the contents unfolds the way to the current section and scrolls it into view.
  useEffect(() => {
    if (!toc || !active) return
    setTocOpen((prev) => {
      const next = new Set(prev)
      for (let p = active.parent; p; p = p.parent) next.add(p.id)
      return next
    })
    requestAnimationFrame(() => tocRef.current?.querySelector(`[data-toc="${active.id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [toc, active])
  const toggleToc = useCallback((id) => setTocOpen((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }), [])
  // Jump to a bookmark but keep your zoom (many PDFs' bookmarks would otherwise reset it to "fit page").
  const pickToc = useCallback(async (n) => {
    const p = pdf.current
    if (!wide) setToc(false)
    if (n.url && !n.dest) { window.open(n.url, '_blank', 'noopener'); return }
    if (!p?.doc || !n.dest) return
    try {
      const d = typeof n.dest === 'string' ? await p.doc.getDestination(n.dest) : n.dest
      if (!n.page || !Array.isArray(d)) throw new Error('fallback')
      const kind = d[1]?.name
      let left = null
      let top = null
      if (kind === 'XYZ') { left = d[2]; top = d[3] } else if (kind === 'FitH' || kind === 'FitBH') top = d[2]
      else if (kind === 'FitR') { left = d[2]; top = d[5] }
      p.viewer.scrollPageIntoView({ pageNumber: n.page, destArray: [null, { name: 'XYZ' }, left, top, null], allowNegativeOffset: true })
    } catch {
      p.linkService.goToDestination(n.dest)
    }
  }, [wide])

  // Full screen: lock the page behind and take the keyboard.
  useEffect(() => {
    if (!full) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      const typing = e.target.closest?.('input, textarea')
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (toc && !wide) setToc(false)
        else if (find) closeFind()
        else if (inline) setFull(false)
        else onClose?.()
        return
      }
      if (typing) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(page + 1) }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(page - 1) }
      else if (e.key === '+' || e.key === '=') zoom(1)
      else if (e.key === '-') zoom(-1)
    }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey) }
  }, [full, find, toc, wide, page, inline, onClose, go, zoom, openFind, closeFind])

  // Re-fit after switching between inline and full screen.
  useEffect(() => {
    requestAnimationFrame(() => {
      const v = pdf.current?.viewer
      if (v && (v.currentScaleValue === 'page-width' || v.currentScaleValue === 'auto')) v.currentScaleValue = v.currentScaleValue
    })
  }, [full])

  return (
    <div ref={readerRef} className={`pdf-reader ${full ? 'is-full' : 'is-inline'} ${dark ? 'pdf-dark' : ''}`} role={full ? 'dialog' : 'region'} aria-modal={full || undefined} aria-label={title || 'PDF'}>
      <div className="pdf-bar">
        {full && (inline
          ? <button className="icon-btn" onClick={() => setFull(false)} aria-label={t('exit_full_screen')} title={t('exit_full_screen')}><Icon name="shrink" /></button>
          : <button className="icon-btn" onClick={onClose} aria-label={t('close')} title={t('close')}><Icon name="x" /></button>)}
        {title && <span className="pdf-title" title={title}>{title}</span>}
        <div className="pdf-pager">
          <button className="icon-btn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t('pdf_prev_page')}><Icon name="left" size={18} /></button>
          <form onSubmit={(e) => { e.preventDefault(); go(Number(pageInput) || page) }}>
            <input value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))} onBlur={() => setPageInput(String(page))}
              inputMode="numeric" aria-label={t('pdf_page')} />
          </form>
          <span className="pdf-of">/ {pages || '–'}</span>
          <button className="icon-btn" onClick={() => go(page + 1)} disabled={!pages || page >= pages} aria-label={t('pdf_next_page')}><Icon name="right" size={18} /></button>
        </div>
        <div className="pdf-zoom">
          <button className="icon-btn" onClick={() => zoom(-1)} aria-label={t('zoom_out')} title={t('zoom_out')}><Icon name="minus" size={18} /></button>
          <button className={`pdf-scale ${fitWidth ? 'on' : ''}`} onClick={fit} title={t('fit_width')}>{Math.round(scale * 100)}%</button>
          <button className="icon-btn" onClick={() => zoom(1)} aria-label={t('zoom_in')} title={t('zoom_in')}><Icon name="plus" size={18} /></button>
        </div>
        <div className="pdf-actions">
          {outline.tree.length > 0 && (
            <button className={`icon-btn pdf-toc-btn ${toc ? 'on' : ''}`} onClick={() => showToc(!toc)} aria-pressed={toc} aria-label={t('pdf_contents')} title={t('pdf_contents')}>
              <Icon name="toc" size={19} />
            </button>
          )}
          <button className={`icon-btn ${find ? 'on' : ''}`} onClick={() => (find ? closeFind() : openFind())} aria-label={t('search_in_pdf')} title={t('search_in_pdf')}><Icon name="search" size={19} /></button>
          <button className={`icon-btn ${dark ? 'on' : ''}`} onClick={() => setDark((d) => !d)} aria-label={t('pdf_dark')} title={t('pdf_dark')}><Icon name="moon" size={19} /></button>
          <a className="icon-btn" href={downloadUrl || url} download aria-label={t('download')} title={t('download')}><Icon name="download" size={19} /></a>
          {inline && !full && <button className="icon-btn" onClick={() => setFull(true)} aria-label={t('full_screen')} title={t('full_screen')}><Icon name="expand" size={19} /></button>}
        </div>
      </div>
      {find && (
        <form className="pdf-find" onSubmit={(e) => { e.preventDefault(); search(find.query, true, e.nativeEvent?.submitter?.dataset?.prev === '1') }}>
          <Icon name="search" size={16} />
          <input ref={findInput} value={find.query} placeholder={t('search_in_pdf')} enterKeyHint="search"
            onChange={(e) => { const query = e.target.value; setFind((f) => ({ ...f, query })); search(query) }}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); search(find.query, true, true) } }} />
          <span className="small muted pdf-find-count">{find.query ? (find.total ? `${find.current}/${find.total}` : t('no_matches')) : ''}</span>
          <button type="submit" data-prev="1" className="icon-btn" aria-label={t('previous')}><Icon name="up" size={18} /></button>
          <button type="submit" className="icon-btn" aria-label={t('next')}><Icon name="down" size={18} /></button>
          <button type="button" className="icon-btn" onClick={closeFind} aria-label={t('close')}><Icon name="x" size={18} /></button>
        </form>
      )}
      <div className={`pdf-stage ${toc && wide ? 'with-toc' : ''}`}>
        {toc && outline.tree.length > 0 && (
          <>
            {!wide && <div className="pdf-toc-backdrop" onClick={() => setToc(false)} />}
            <aside ref={tocRef} className={`pdf-toc ${wide ? 'side' : 'sheet'}`} role="tree" aria-label={t('pdf_contents')}>
              <div className="pdf-toc-head">
                <b>{t('pdf_contents')}</b>
                {active && <span className="small muted">{t('pdf_you_are_in', { s: active.title })}</span>}
                <button className="icon-btn" onClick={() => showToc(false)} aria-label={t('close')}><Icon name="x" size={18} /></button>
              </div>
              <div className="pdf-toc-body">
                <TocTree items={outline.tree} activeId={active?.id} open={tocOpen} toggle={toggleToc} pick={pickToc} />
              </div>
            </aside>
          </>
        )}
        <div ref={containerRef} className="pdf-container" tabIndex={-1}>
          <div ref={viewerRef} className="pdfViewer" />
        </div>
        {state.loading && (
          <div className="pdf-status">
            <span>{t('pdf_loading')}</span>
            <div className="pdf-progress"><div style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>
          </div>
        )}
        {state.error && (
          <div className="pdf-status">
            <p>{t(state.error)}</p>
            <a className="btn btn-primary" href={downloadUrl || url} target="_blank" rel="noreferrer"><Icon name="download" size={18} /> {t('download')}</a>
          </div>
        )}
      </div>
    </div>
  )
}
