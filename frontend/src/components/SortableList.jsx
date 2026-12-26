import { useEffect, useRef, useState } from 'react'
import { useT } from '../context'
import Icon from './Icon'

/**
 * A list you can put in order three ways:
 *  - drag the grip (mouse, pen or finger; the page scrolls when you reach the edge),
 *  - type a position number,
 *  - focus the grip and press ↑ / ↓.
 * `onReorder(items)` receives the whole list in its new order; the caller saves it.
 *
 *   <SortableList items={list} onReorder={save} itemClassName="manage-row"
 *     renderItem={(x) => <div className="manage-main">{x.name}</div>} />
 */
export default function SortableList({ items, onReorder, renderItem, getKey = (x) => x.id, className = '', itemClassName = '', label, disabled }) {
  const { t } = useT()
  const listRef = useRef(null)
  const drag = useRef(null)
  const [dragging, setDragging] = useState(null)
  const [settling, setSettling] = useState(false)

  useEffect(() => () => drag.current && cancelAnimationFrame(drag.current.raf), [])

  const commit = (from, to) => {
    to = Math.max(0, Math.min(items.length - 1, to))
    if (from === to || from < 0) return
    const l = [...items]
    const [x] = l.splice(from, 1)
    l.splice(to, 0, x)
    // drop without the slide-back animation: the new order is rendered where the items already are
    setSettling(true)
    onReorder(l)
    setTimeout(() => setSettling(false), 60)
  }

  const layout = () => {
    const d = drag.current
    if (!d) return
    const dy = d.y + window.scrollY - d.startY
    const me = d.rects[d.i]
    const centre = me.top + me.h / 2 + dy
    let target = 0
    d.rects.forEach((r, k) => { if (k !== d.i && r.top + r.h / 2 < centre) target++ })
    d.target = target
    const shift = me.h + d.gap
    d.els.forEach((el, k) => {
      if (k === d.i) el.style.transform = `translateY(${dy}px)`
      else if (k > d.i && k <= target) el.style.transform = `translateY(${-shift}px)`
      else if (k < d.i && k >= target) el.style.transform = `translateY(${shift}px)`
      else el.style.transform = ''
    })
  }

  const loop = () => {
    const d = drag.current
    if (!d) return
    const edge = 72
    const speed = d.y < edge ? -Math.ceil((edge - d.y) / 6) : d.y > window.innerHeight - edge ? Math.ceil((d.y - window.innerHeight + edge) / 6) : 0
    if (speed) {
      window.scrollBy(0, speed)
      layout()
    }
    d.raf = requestAnimationFrame(loop)
  }

  const clear = () => {
    const d = drag.current
    if (!d) return
    cancelAnimationFrame(d.raf)
    d.els.forEach((el) => { el.style.transform = '' })
    drag.current = null
    setDragging(null)
    return d
  }

  const onPointerDown = (e, i) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const els = [...listRef.current.children]
    const rects = els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top + window.scrollY, h: r.height }
    })
    const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].top - rects[0].h) : 0
    drag.current = { i, target: i, startY: e.clientY + window.scrollY, y: e.clientY, rects, els, gap, raf: 0 }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDragging(getKey(items[i]))
    drag.current.raf = requestAnimationFrame(loop)
  }
  const onPointerMove = (e) => {
    if (!drag.current) return
    drag.current.y = e.clientY
    layout()
  }
  const onPointerUp = () => {
    const d = clear()
    if (d) commit(d.i, d.target)
  }
  const onKeyDown = (e, i) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const to = i + (e.key === 'ArrowUp' ? -1 : 1)
      commit(i, to)
      // keep the keyboard on the item that moved
      requestAnimationFrame(() => listRef.current?.children[Math.max(0, Math.min(items.length - 1, to))]?.querySelector('.sort-grip')?.focus())
    }
  }

  return (
    <ul ref={listRef} className={`sortable ${className} ${dragging != null ? 'is-dragging' : ''} ${settling ? 'settling' : ''}`} aria-label={label}>
      {items.map((x, i) => {
        const key = getKey(x)
        return (
          <li key={key} className={`sortable-item ${itemClassName} ${dragging === key ? 'dragging' : ''}`}>
            <div className="sort-ctl">
              <button type="button" className="sort-grip" disabled={disabled}
                aria-label={t('drag_to_move')} title={t('drag_to_move')}
                onPointerDown={(e) => onPointerDown(e, i)} onPointerMove={onPointerMove}
                onPointerUp={onPointerUp} onPointerCancel={clear} onKeyDown={(e) => onKeyDown(e, i)}>
                <Icon name="grip" size={18} />
              </button>
              <PositionInput pos={i + 1} max={items.length} disabled={disabled} onCommit={(n) => commit(i, n - 1)} />
            </div>
            {renderItem(x, i)}
          </li>
        )
      })}
    </ul>
  )
}

/** The item's place in the list; type another number to move it there. */
function PositionInput({ pos, max, onCommit, disabled }) {
  const { t } = useT()
  const [v, setV] = useState(String(pos))
  useEffect(() => setV(String(pos)), [pos])
  const done = () => {
    const n = parseInt(v, 10)
    if (Number.isFinite(n) && n !== pos) onCommit(Math.max(1, Math.min(max, n)))
    else setV(String(pos))
  }
  return (
    <input className="sort-num" inputMode="numeric" pattern="[0-9]*" value={v} disabled={disabled}
      aria-label={t('position_of', { n: pos, total: max })} title={t('type_position')}
      onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 4))}
      onFocus={(e) => e.target.select()} onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } if (e.key === 'Escape') { setV(String(pos)); e.currentTarget.blur() } }} />
  )
}
