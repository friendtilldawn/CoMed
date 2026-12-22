// Counts active study time and reports it to the server every 30 seconds.
// Time only runs while the tab is visible and the person did something (tap, key, scroll) in the
// last 5 minutes, so leaving a card open doesn't add up. The server caps it again on its side.
import { useEffect, useRef } from 'react'

const IDLE_MS = 5 * 60 * 1000
const FLUSH_MS = 30 * 1000

function send(body) {
  try {
    fetch('/api/time', {
      method: 'POST', keepalive: true, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => {})
  } catch { /* offline: drop it */ }
}

/** kind: 'cards' | 'reading' | 'questions'. courseId may change as cards from other courses come up. */
export function useStudyClock(kind, courseId, enabled = true) {
  const st = useRef({ acc: 0, lastAct: Date.now(), lastTick: Date.now(), course: courseId || null })

  // A new course: hand over what was counted so far to the previous one first.
  useEffect(() => {
    const s = st.current
    if ((courseId || null) === s.course) return
    if (s.acc >= 1) {
      send({ seconds: Math.floor(s.acc), kind, course_id: s.course })
      s.acc -= Math.floor(s.acc)
    }
    s.course = courseId || null
  }, [courseId, kind])

  useEffect(() => {
    if (!enabled) return
    const s = st.current
    s.lastAct = Date.now()
    s.lastTick = Date.now()
    const poke = () => { s.lastAct = Date.now() }
    const flush = () => {
      const whole = Math.floor(s.acc)
      if (whole >= 1) {
        send({ seconds: whole, kind, course_id: s.course })
        s.acc -= whole
      }
    }
    const tick = () => {
      const t = Date.now()
      const dt = Math.min(2000, t - s.lastTick) // a throttled background tab doesn't get a lump sum
      s.lastTick = t
      if (document.visibilityState === 'visible' && t - s.lastAct < IDLE_MS) s.acc += dt / 1000
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush()
      else { s.lastTick = Date.now() }
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']
    events.forEach((e) => window.addEventListener(e, poke, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', flush)
    const t1 = setInterval(tick, 1000)
    const t2 = setInterval(flush, FLUSH_MS)
    return () => {
      tick()
      flush()
      clearInterval(t1)
      clearInterval(t2)
      events.forEach((e) => window.removeEventListener(e, poke, { capture: true }))
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', flush)
    }
  }, [kind, enabled])
}

export function formatSeconds(sec, lang = 'id') {
  const min = Math.floor((sec || 0) / 60)
  if (min < 60) return `${min} ${lang === 'id' ? 'mnt' : 'min'}`
  const h = Math.floor(min / 60)
  return `${h} ${lang === 'id' ? 'j' : 'h'} ${min % 60} ${lang === 'id' ? 'mnt' : 'min'}`
}
