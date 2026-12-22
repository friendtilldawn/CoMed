// Socials building blocks: avatars with a status dot, status labels, the presence heartbeat,
// and client-side image resizing for avatars, banners and photos in messages.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useT } from '../context'
import Icon from './Icon'

export const BANNERS = {
  teal: ['#0e6b66', '#2a9d8f'],
  ocean: ['#1d4e89', '#3a86c8'],
  dusk: ['#3d3b8e', '#b0578d'],
  plum: ['#5b2a6e', '#9c4f96'],
  rose: ['#9e2a4a', '#e07a7a'],
  amber: ['#a35d00', '#e8a33d'],
  forest: ['#1f5130', '#5b9a54'],
  graphite: ['#2b3433', '#62706e'],
}
export const bannerBg = (color) => {
  const [a, b] = BANNERS[color] || BANNERS.teal
  return `linear-gradient(120deg, ${a}, ${b})`
}

const AV_COLORS = ['#0e6b66', '#2f6db0', '#8a5a12', '#23855a', '#b0413e', '#6e57b8', '#9c4f96', '#3a6f7a']
function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function Avatar({ user, size = 40, status, className = '' }) {
  const name = user?.display_name || user?.name || user?.username || '?'
  const bg = AV_COLORS[(user?.id || user?.user_id || 0) % AV_COLORS.length]
  return (
    <span className={`avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {user?.avatar ? <img src={user.avatar} alt="" loading="lazy" /> : <span className="avatar-initials" style={{ background: bg }}>{initials(name)}</span>}
      {status && <StatusDot status={status} size={Math.max(10, Math.round(size * 0.3))} />}
    </span>
  )
}

export function StatusDot({ status, size = 12 }) {
  const { t } = useT()
  return <span className={`status-dot st-${status}`} style={{ width: size, height: size }} title={t('status_' + status)} aria-label={t('status_' + status)} />
}

const STATUS_MODES = [['auto', 'online'], ['dnd', 'dnd'], ['invisible', 'offline']]
export const statusFromMode = (m) => (m === 'dnd' ? 'dnd' : m === 'invisible' ? 'offline' : 'online')

// A small dropdown that opens in place (never pokes out of narrow menus).
export function StatusSelect({ value, onChange, className = '' }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const mode = value || 'auto'
  return (
    <div className={`status-select ${open ? 'open' : ''} ${className}`}>
      <button type="button" className="status-select-btn" aria-expanded={open} aria-label={t('my_status')} onClick={() => setOpen((o) => !o)}>
        <StatusDot status={statusFromMode(mode)} size={10} />
        <span>{t('smode_' + mode)}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div className="status-select-list" role="listbox" aria-label={t('my_status')}>
          {STATUS_MODES.map(([m, dot]) => (
            <button key={m} type="button" role="option" aria-selected={mode === m} className={mode === m ? 'on' : ''}
              onClick={() => { setOpen(false); if (m !== mode) onChange(m) }}>
              <StatusDot status={dot} size={10} />
              <span><b>{t('smode_' + m)}</b><small>{t('smode_' + m + '_hint')}</small></span>
              {mode === m && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function timeAgo(ts, lang) {
  if (!ts) return ''
  const s = Math.max(1, Math.floor(Date.now() / 1000 - ts))
  const rtf = new Intl.RelativeTimeFormat(lang === 'id' ? 'id' : 'en', { numeric: 'auto' })
  if (s < 60) return rtf.format(-s, 'second')
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute')
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), 'hour')
  if (s < 86400 * 30) return rtf.format(-Math.floor(s / 86400), 'day')
  return new Date(ts * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "Studying Kurikulum Koas" / "Online" / "Away" / "Do not disturb" / "Last active 2 hours ago". */
export function statusText(p, t, lang, { lastSeen = true } = {}) {
  if (!p) return ''
  if (p.status === 'studying') return p.course ? t('status_studying_course', { course: p.course.title }) : t('status_studying')
  if (p.status === 'offline' && lastSeen && p.last_seen) return t('last_active', { t: timeAgo(p.last_seen, lang) })
  return t('status_' + p.status)
}

// ------------------------------------------------------------------ presence heartbeat
const IDLE_AFTER = 15 * 60 * 1000
const BEAT = 45 * 1000
const PresenceCtx = createContext({ unread: 0, requests: 0, refresh: () => {} })
export const useSocialCounts = () => useContext(PresenceCtx)

export function PresenceProvider({ children }) {
  const { user } = useAuth()
  const loc = useLocation()
  const [counts, setCounts] = useState({ unread: 0, requests: 0 })
  const lastInput = useRef(Date.now())
  const locRef = useRef(loc)
  locRef.current = loc
  const wasIdle = useRef(false)

  const beat = useCallback(async () => {
    if (!user) return
    const idle = Date.now() - lastInput.current > IDLE_AFTER
    wasIdle.current = idle
    const { pathname, search } = locRef.current
    const sp = new URLSearchParams(search)
    const studying = pathname.startsWith('/study/')
    try {
      const r = await api.post('/api/presence', {
        state: idle ? 'idle' : 'active', studying,
        topic_id: Number(sp.get('topic_id')) || null, system_id: Number(sp.get('system_id')) || null,
        course_id: Number(sp.get('course_id')) || null,
      })
      setCounts({ unread: r.unread, requests: r.requests, to_fix: r.to_fix || 0 })
    } catch {}
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return
    const onInput = () => {
      lastInput.current = Date.now()
      if (wasIdle.current) beat() // coming back from "away" shows up right away
    }
    const onVis = () => document.visibilityState === 'visible' && (onInput(), beat())
    const leave = () => navigator.sendBeacon?.('/api/presence/leave')
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove']
    evs.forEach((e) => window.addEventListener(e, onInput, { passive: true }))
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', leave)
    beat()
    const id = setInterval(beat, BEAT)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, onInput))
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', leave)
      clearInterval(id)
    }
  }, [user?.id, beat]) // eslint-disable-line react-hooks/exhaustive-deps

  // Entering or leaving a study session updates "Studying …" without waiting for the next beat.
  const studyKey = loc.pathname.startsWith('/study/') ? loc.pathname + loc.search : ''
  useEffect(() => {
    if (user) beat()
  }, [studyKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => api.get('/api/social/counts').then(setCounts).catch(() => {}), [])
  return <PresenceCtx.Provider value={{ ...counts, refresh }}>{children}</PresenceCtx.Provider>
}

// ------------------------------------------------------------------ images
/** Resize/crop an image file in the browser. Returns a JPEG Blob. */
export async function resizeImage(file, { width, height, max, quality = 0.86 }) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('bad_image'))
      i.src = url
    })
    let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0, dw, dh
    if (width && height) { // cover-crop to the exact box
      const scale = Math.max(width / sw, height / sh)
      const cw = width / scale, ch = height / scale
      sx = (sw - cw) / 2; sy = (sh - ch) / 2; sw = cw; sh = ch
      dw = width; dh = height
    } else {
      const scale = Math.min(1, max / Math.max(sw, sh))
      dw = Math.round(sw * scale); dh = Math.round(sh * scale)
    }
    const c = document.createElement('canvas')
    c.width = dw; c.height = dh
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, dw, dh)
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh)
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality))
  } finally {
    URL.revokeObjectURL(url)
  }
}
