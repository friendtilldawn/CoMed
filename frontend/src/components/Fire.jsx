// Streak flames: the colour grows with the streak (solo and chat streaks alike), and a big moment plays
// when a flame is first lit or reaches a new colour.
import { useEffect, useId, useState } from 'react'
import { useT } from '../context'

/** The day each colour starts. Index = tier. */
export const TIERS = [
  { from: 1, key: 'spark' },
  { from: 3, key: 'ember' },
  { from: 10, key: 'rose' },
  { from: 25, key: 'violet' },
  { from: 50, key: 'blue' },
  { from: 100, key: 'aurora' },
  { from: 200, key: 'jade' },
  { from: 300, key: 'gold' },
  { from: 500, key: 'prism' },
]

export function tierOf(days) {
  let k = 0
  for (let i = 0; i < TIERS.length; i++) if ((days || 0) >= TIERS[i].from) k = i
  return k
}
/** Day 1 (lit) or the first day of a new colour. */
export const isTierStart = (days) => TIERS.some((x) => x.from === days)
export const nextTier = (days) => TIERS.find((x) => x.from > (days || 0)) || null

/** The flame drawing. `days` picks the colour; `lit` false draws it grey (not done today). */
export function Flame({ size = 120, lit = true, days = 1, className = '' }) {
  const uid = useId().replace(/:/g, '')
  const tier = tierOf(days)
  const prism = lit && TIERS[tier].key === 'prism'
  return (
    <svg viewBox="0 0 64 80" width={size * 0.8} height={size} className={`flame t-${TIERS[tier].key} ${lit ? 'lit' : ''} ${className}`} aria-hidden="true">
      {prism && (
        <defs>
          <linearGradient id={`prism${uid}`} x1="0" y1="1" x2="0.6" y2="0">
            <stop offset="0" stopColor="#ff4f9a" />
            <stop offset="0.35" stopColor="#8f5bff" />
            <stop offset="0.7" stopColor="#22c3ff" />
            <stop offset="1" stopColor="#3fdc8a" />
          </linearGradient>
        </defs>
      )}
      <path className="flame-outer" style={prism ? { fill: `url(#prism${uid})` } : undefined}
        d="M32 2c4 14 22 22 22 44a22 22 0 0 1-44 0c0-10 5-17 10-22 0 8 4 12 8 13-3-12 0-24 4-35z" />
      <path className="flame-inner" d="M32 38c2 7 11 11 11 21a11 11 0 0 1-22 0c0-5 3-8 5-10 0 4 2 6 4 6-1-6 0-11 2-17z" />
    </svg>
  )
}

/** A small flame with the count, for lists and chat headers. */
export function StreakBadge({ n, today, className = '', title }) {
  if (!n) return null
  return (
    <span className={`streak-badge t-${TIERS[tierOf(n)].key} ${today ? 'lit' : ''} ${className}`} title={title}>
      <Flame size={15} days={n} lit /> {n}
    </span>
  )
}

// ------------------------------------------------------------------ "seen" bookkeeping (once per streak per day)
const SEEN_KEY = 'ms_fire_seen'
const today = () => new Date().toLocaleDateString('en-CA') // local YYYY-MM-DD
function seenList() {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') } catch { return [] }
}
export function fireSeen(scope, days) {
  return seenList().includes(`${scope}|${days}|${today()}`)
}
export function markFireSeen(scope, days) {
  try {
    const list = seenList().filter((k) => k !== `${scope}|${days}|${today()}`)
    list.push(`${scope}|${days}|${today()}`)
    localStorage.setItem(SEEN_KEY, JSON.stringify(list.slice(-80)))
  } catch { /* private mode: it may show again */ }
}

/** The big moment: a flame lights (day 1) or changes colour, filling most of the screen. */
export function FireMoment({ days, title, body, who, longest, onClose }) {
  const { t } = useT()
  const tier = tierOf(days)
  const prev = tier > 0 ? TIERS[tier - 1] : null
  const changed = days > 1 && !!prev
  const nx = nextTier(days)
  useEffect(() => {
    const onKey = (e) => (e.key === 'Enter' || e.key === 'Escape') && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const key = TIERS[tier].key
  return (
    <div className="fire-moment-wrap" role="dialog" aria-modal="true" aria-label={t(changed ? 'fire_new_colour' : 'fire_lit')} onClick={onClose}>
      <div className={`fire-moment t-${key} ${changed ? 'changed' : 'first'}`} onClick={(e) => e.stopPropagation()}>
        <div className="fm-glow" aria-hidden="true" />
        <div className="fm-stage" aria-hidden="true">
          <div className="fm-sparks">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
          {changed && <span className="fm-old"><Flame size={210} days={prev.from} /></span>}
          <span className="fm-ring" />
          <span className="fm-new"><Flame size={210} days={days} /></span>
        </div>
        <div className="fm-text">
          <p className="fm-day"><b>{days}</b> {t(days === 1 ? 'fire_day_one' : 'fire_days')}</p>
          <p className={`fm-tier t-${key}`}>{t('tier_' + key)}</p>
          <h2>{title || t(changed ? 'fire_new_colour' : 'fire_lit')}</h2>
          {who && <p className="fm-who">{who}</p>}
          {body && <p className="fm-body">{body}</p>}
          {!body && <p className="fm-body">{t(changed ? 'fire_changed_body' : 'fire_lit_body', { tier: t('tier_' + key) })}</p>}
          <div className="fm-ladder" aria-hidden="true">
            {TIERS.map((x, i) => <span key={x.key} className={`t-${x.key} ${i < tier ? 'past' : i === tier ? 'on' : ''}`} />)}
          </div>
          {nx && <p className="fm-next small">{t('fire_next', { tier: t('tier_' + nx.key), n: nx.from })}</p>}
          {longest > days && <p className="small fm-next">{t('best_streak', { n: longest })}</p>}
          <button className="btn btn-lg fm-btn" autoFocus onClick={onClose}>{t('keep_going')}</button>
        </div>
      </div>
    </div>
  )
}

/** Shows the moment once when a chat's streak is lit today on day 1 or on the first day of a new colour. */
export function ChatFireMoment({ scope, streak, name }) {
  const { t } = useT()
  const days = streak?.current || 0
  const due = !!(streak?.today && isTierStart(days) && scope && !fireSeen(scope, days))
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!due) return
    const h = setTimeout(() => setOpen(true), 350)
    return () => clearTimeout(h)
  }, [due, scope, days])
  if (!open) return null
  const close = () => { markFireSeen(scope, days); setOpen(false) }
  return <FireMoment days={days} title={t(days === 1 ? 'chat_fire_lit' : 'chat_fire_new')} who={name} longest={streak.longest} onClose={close} />
}
