// Swipe to rate a flashcard on touchscreens: left = forgot, down = hard, right = good, up = easy.
// Vertical drags scroll a long answer first; only once it can't scroll further does the card move.
import { useEffect, useRef, useState } from 'react'
import { useAuth, useT } from '../context'

export const RATING_EMOJI = { 1: '😵', 2: '😓', 3: '🙂', 4: '🤩' }
const DIR_RATING = { left: 1, down: 2, right: 3, up: 4 }
const RATING_KEY = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' }
const COMMIT = 90 // px
const TUTORIAL_KEY = 'ms_swipe_tutorial_seen'

const coarse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

/** True when this device is touch-first and the person hasn't turned swiping off. */
export function useSwipeEnabled() {
  const { user } = useAuth()
  const [touch, setTouch] = useState(coarse)
  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)')
    if (!mq) return
    const on = () => setTouch(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return touch && user?.settings?.swipe_rate !== false
}

function pageCanScroll(dy) {
  const el = document.scrollingElement || document.documentElement
  if (dy > 0) return el.scrollTop > 0 // finger moving down: page can scroll up
  return el.scrollTop + window.innerHeight < el.scrollHeight - 1
}

/**
 * Wraps the card. `armed` = the answer is showing and a swipe rates it.
 * Before that, a tap calls onTap (show the answer).
 */
export function SwipeCard({ armed, enabled, onSwipe, onTap, resetKey, children }) {
  const { t } = useT()
  const ref = useRef(null)
  const g = useRef(null)
  const [pos, setPos] = useState(null) // { dx, dy, dir, axis }
  const [fly, setFly] = useState(null)

  useEffect(() => { setPos(null); setFly(null) }, [resetKey])

  if (!enabled) return children

  const down = (e) => {
    if (e.pointerType === 'mouse' || fly) return
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, lastY: e.clientY, t: performance.now(), axis: null, mode: null }
  }
  const move = (e) => {
    const s = g.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (!s.axis) {
      if (Math.hypot(dx, dy) < 8) return
      s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      // Before the answer shows the browser scrolls as usual; afterwards we take over the gesture.
      if (!armed) s.mode = 'none'
      else s.mode = s.axis === 'y' && pageCanScroll(dy) ? 'scroll' : 'swipe'
      if (s.mode !== 'none') ref.current?.setPointerCapture?.(e.pointerId)
    }
    if (s.mode === 'scroll') {
      const delta = e.clientY - s.lastY
      if (delta && !pageCanScroll(delta)) {
        // reached the end of a long answer: carry on as a swipe from here
        s.mode = 'swipe'; s.x = e.clientX; s.y = e.clientY; s.t = performance.now()
        return
      }
      window.scrollBy(0, -delta)
      s.lastY = e.clientY
      return
    }
    if (s.mode !== 'swipe') return
    const ax = s.axis === 'x' ? dx : dx * 0.25
    const ay = s.axis === 'y' ? dy : dy * 0.25
    const dist = s.axis === 'x' ? Math.abs(dx) : Math.abs(dy)
    const dir = dist < 36 ? null : s.axis === 'x' ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down')
    setPos({ dx: ax, dy: ay, dir, axis: s.axis, ready: dist >= COMMIT })
  }
  const up = (e) => {
    const s = g.current
    g.current = null
    if (!s || s.id !== e.pointerId) return
    if (!s.axis) {
      const sel = window.getSelection?.()
      if (!armed && !e.target.closest?.('mark.hl') && (!sel || sel.isCollapsed)) onTap?.()
      return
    }
    if (s.mode !== 'swipe' || !pos) { setPos(null); return }
    const dist = s.axis === 'x' ? Math.abs(pos.dx) : Math.abs(pos.dy)
    const speed = dist / Math.max(1, performance.now() - s.t)
    if (pos.dir && (dist >= COMMIT || (speed > 0.6 && dist > 40))) {
      const far = Math.max(window.innerWidth, window.innerHeight)
      const v = { left: [-far, 0], right: [far, 0], up: [0, -far], down: [0, far] }[pos.dir]
      setFly({ dx: v[0], dy: v[1], dir: pos.dir })
      const rating = DIR_RATING[pos.dir]
      navigator.vibrate?.(12)
      setTimeout(() => onSwipe(rating), 170)
      setTimeout(() => { setFly(null); setPos(null) }, 1400) // in case the answer didn't go through
    } else setPos(null)
  }

  const p = fly || pos
  const style = p
    ? { transform: `translate(${p.dx}px, ${p.dy}px) rotate(${Math.abs(p.dx) > Math.abs(p.dy) ? p.dx * 0.05 : 0}deg)`,
        transition: fly ? 'transform 0.18s ease-in, opacity 0.18s ease-in' : 'none', opacity: fly ? 0 : 1 }
    : { transition: 'transform 0.2s ease-out' }
  const dir = fly?.dir || pos?.dir
  const rating = dir && DIR_RATING[dir]
  return (
    <div ref={ref} className={`swipe-card ${armed ? 'armed' : ''}`} style={style}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { g.current = null; setPos(null) }}>
      {children}
      {rating && (
        <div className={`swipe-stamp r${rating} dir-${dir} ${pos?.ready || fly ? 'ready' : ''}`} aria-hidden="true">
          <span>{RATING_EMOJI[rating]}</span> {t('rate_' + RATING_KEY[rating])}
        </div>
      )}
    </div>
  )
}

/** First-time animated walkthrough of the four swipes. */
export function SwipeTutorial({ show, force = false, onDone }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!show) return
    let seen = false
    try { seen = localStorage.getItem(TUTORIAL_KEY) === '1' } catch { /* private mode */ }
    if (force || !seen) setOpen(true)
  }, [show, force])
  if (!open) return null
  const close = () => {
    try { localStorage.setItem(TUTORIAL_KEY, '1') } catch { /* ignore */ }
    setOpen(false)
    onDone?.()
  }
  return (
    <div className="swipe-tut" role="dialog" aria-modal="true" aria-label={t('swipe_tut_title')}>
      <div className="swipe-tut-card">
        <h2>{t('swipe_tut_title')}</h2>
        <p className="muted small">{t('swipe_tut_text')}</p>
        <div className="swipe-demo" aria-hidden="true">
          {[['up', 4], ['left', 1], ['right', 3], ['down', 2]].map(([d, r]) => (
            <span key={d} className={`demo-label at-${d} r${r}`}><b>{RATING_EMOJI[r]}</b>{t('rate_' + RATING_KEY[r])}</span>
          ))}
          <div className="demo-card"><i /><i /><i /></div>
          <span className="demo-finger" />
        </div>
        <ul className="swipe-tut-list small">
          <li><b>←</b> {RATING_EMOJI[1]} {t('rate_again')}</li>
          <li><b>↓</b> {RATING_EMOJI[2]} {t('rate_hard')}</li>
          <li><b>→</b> {RATING_EMOJI[3]} {t('rate_good')}</li>
          <li><b>↑</b> {RATING_EMOJI[4]} {t('rate_easy')}</li>
        </ul>
        <p className="muted small">{t('swipe_tut_tap')}</p>
        <button className="btn btn-primary btn-block" onClick={close}>{t('got_it')}</button>
      </div>
    </div>
  )
}

export function resetSwipeTutorial() {
  try { localStorage.removeItem(TUTORIAL_KEY) } catch { /* ignore */ }
}
