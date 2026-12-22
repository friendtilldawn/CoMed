// Kome the comet, the streak celebration after the first session of the day, and Home nudges.
import { useEffect, useState } from 'react'
import { useT } from '../context'

/** Kome: the app's comet mascot. mood: happy | worried | party | sleepy */
export function Kome({ mood = 'happy', size = 96, className = '' }) {
  const eyes = {
    happy: <><ellipse cx="68" cy="47" rx="3.4" ry="4.2" /><ellipse cx="86" cy="47" rx="3.4" ry="4.2" /></>,
    worried: <><ellipse cx="68" cy="49" rx="3.2" ry="4" /><ellipse cx="86" cy="49" rx="3.2" ry="4" /><path d="M62 39l9 3M92 39l-9 3" className="kome-line" /></>,
    party: <><path d="M63 48q5-6 10 0M81 48q5-6 10 0" className="kome-line" /></>,
    sleepy: <><path d="M63 48q5 4 10 0M81 48q5 4 10 0" className="kome-line" /></>,
  }[mood]
  const mouth = {
    happy: <path d="M70 57q7 7 14 0" className="kome-line" />,
    worried: <path d="M71 61q6-4 12 0" className="kome-line" />,
    party: <path d="M68 55q9 13 18 0z" className="kome-mouth" />,
    sleepy: <ellipse cx="77" cy="60" rx="3" ry="2.4" className="kome-mouth" />,
  }[mood]
  return (
    <svg viewBox="0 0 120 100" width={size} height={size * (100 / 120)} className={`kome kome-${mood} ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id="kome-tail" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFB547" />
          <stop offset="1" stopColor="#FF7A59" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="kome-tail" d="M60 32C36 26 14 46 3 80c20-15 37-17 56-8 4-14 4-27 1-40z" fill="url(#kome-tail)" />
      <path className="kome-tail kome-tail2" d="M54 60C38 62 24 72 14 90c16-8 30-10 44-6z" fill="url(#kome-tail)" opacity=".65" />
      <circle cx="77" cy="50" r="27" fill="#FFCB52" stroke="#EFA531" strokeWidth="3" />
      <circle cx="69" cy="38" r="6" fill="#FFE29A" opacity=".8" />
      <g fill="#1F2B2A">{eyes}</g>
      <circle cx="61" cy="56" r="4" fill="#FF8FA3" opacity=".55" />
      <circle cx="93" cy="56" r="4" fill="#FF8FA3" opacity=".55" />
      {mouth}
      <path className="kome-spark" d="M108 16l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#FFCB52" />
      <path className="kome-spark kome-spark2" d="M100 84l1.4 3.4 3.4 1.4-3.4 1.4L100 94l-1.4-3.4-3.4-1.4 3.4-1.4z" fill="#FFB547" />
    </svg>
  )
}

export function Flame({ size = 120, lit = true }) {
  return (
    <svg viewBox="0 0 64 80" width={size * 0.8} height={size} className={`flame ${lit ? 'lit' : ''}`} aria-hidden="true">
      <path className="flame-outer" d="M32 2c4 14 22 22 22 44a22 22 0 0 1-44 0c0-10 5-17 10-22 0 8 4 12 8 13-3-12 0-24 4-35z" />
      <path className="flame-inner" d="M32 38c2 7 11 11 11 21a11 11 0 0 1-22 0c0-5 3-8 5-10 0 4 2 6 4 6-1-6 0-11 2-17z" />
    </svg>
  )
}

// The first answer of the day returns a streak event; sessions hand it here and the done screen shows it.
let pending = null
export function captureStreak(r) {
  if (r?.streak_event) pending = r.streak_event
}

export function StreakCelebration() {
  const { t } = useT()
  const [ev, setEv] = useState(() => {
    const e = pending
    pending = null
    return e
  })
  useEffect(() => {
    if (!ev) return
    const onKey = (e) => (e.key === 'Enter' || e.key === 'Escape') && setEv(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ev])
  if (!ev) return null
  return (
    <div className={`celebrate ${ev.milestone ? 'milestone' : ''}`} role="dialog" aria-modal="true" aria-label={ev.title}>
      {ev.milestone && <div className="confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
      <div className="celebrate-card">
        <div className="celebrate-flame">
          <Flame size={150} />
          <span className="celebrate-num">{ev.streak}</span>
        </div>
        <h2>{ev.title}</h2>
        <p>{ev.body}</p>
        {ev.longest > ev.streak && <p className="small muted">{t('best_streak', { n: ev.longest })}</p>}
        {ev.milestone && <Kome mood="party" size={88} className="celebrate-kome" />}
        <button className="btn btn-primary btn-lg" autoFocus onClick={() => setEv(null)}>{t('keep_going')}</button>
      </div>
    </div>
  )
}
