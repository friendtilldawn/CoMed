import { useEffect, useId, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useT } from '../context'
import Icon from './Icon'
import { Avatar, useSocialCounts } from './Social'

const statusFromMode = (m) => (m === 'dnd' ? 'dnd' : m === 'invisible' ? 'offline' : 'online')

function useDueCount() {
  const loc = useLocation()
  const [due, setDue] = useState(0)
  useEffect(() => {
    let alive = true
    api.get('/api/study/counts').then((r) => alive && setDue(r.due_now)).catch(() => {})
    return () => {
      alive = false
    }
  }, [loc.pathname])
  return due
}

export function CometLogo({ size = 28 }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className="comet-logo">
      <defs>
        <linearGradient id={`tail${uid}`} gradientUnits="userSpaceOnUse" x1="41" y1="23" x2="9" y2="55">
          <stop offset="0" stopColor="#fff" stopOpacity=".95" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`streak${uid}`} gradientUnits="userSpaceOnUse" x1="44" y1="34" x2="22" y2="56">
          <stop offset="0" stopColor="#fff" stopOpacity=".7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="var(--brand)" />
      <path d="M48.8 30.8 L33.2 15.2 L9 55 Z" fill={`url(#tail${uid})`} />
      <path d="M46 36 L24 56" stroke={`url(#streak${uid})`} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M30 18 L12 34" stroke={`url(#streak${uid})`} strokeWidth="2" strokeLinecap="round" opacity=".7" />
      <circle cx="41" cy="23" r="11" fill="#fff" />
      <path d="M41 17.5v11M35.5 23h11" stroke="var(--brand)" strokeWidth="3.6" strokeLinecap="round" />
      <circle cx="53" cy="49" r="1.6" fill="#fff" opacity=".55" />
      <circle cx="18" cy="11" r="1.3" fill="#fff" opacity=".5" />
    </svg>
  )
}

export function Brand() {
  const { site } = useAuth() || {}
  return (
    <span className="brand">
      <CometLogo />
      <span className="brand-name">{site?.site_name || 'CoMed'}</span>
    </span>
  )
}

export default function Layout() {
  const { t, lang, setLang } = useT()
  const { user } = useAuth()
  const due = useDueCount()
  const loc = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [loc.pathname])

  const { unread, requests } = useSocialCounts()
  const learnActive = /^\/(learn|courses|systems|topics|notes)/.test(loc.pathname)
  const socialActive = /^\/(people|messages)/.test(loc.pathname)
  const main = [
    { to: '/', icon: 'home', label: t('nav_home'), end: true },
    { to: '/learn', icon: 'grid', label: t('nav_learn'), active: learnActive },
    { to: '/study/review', icon: 'repeat', label: t('nav_review'), badge: due },
    { to: '/discover', icon: 'compass', label: t('nav_discover') },
  ]
  const social = [
    { to: '/people', icon: 'users', label: t('nav_social'), badge: requests, social: true },
    { to: '/messages', icon: 'chat', label: t('nav_messages'), badge: unread, social: true },
  ]
  // Phones: Discover moves to the top bar so Socials fits in the bottom bar.
  const bottom = [main[0], main[1], main[2],
    { to: '/people', icon: 'users', label: t('nav_social'), badge: unread + requests, active: socialActive },
    { to: '/settings', icon: 'settings', label: t('nav_me') }]
  const extra = [
    { to: '/library', icon: 'library', label: t('nav_library') },
    { to: '/search', icon: 'search', label: t('nav_search') },
    { to: '/stats', icon: 'chart', label: t('nav_stats') },
    { to: '/import', icon: 'upload', label: t('nav_import') },
    { to: '/settings', icon: 'settings', label: t('nav_settings') },
  ]
  if (user?.is_admin) extra.push({ to: '/admin', icon: 'shield', label: t('nav_admin') })
  const cls = (base, n) => ({ isActive }) => `${base} ${isActive || n.active ? 'active' : ''}`

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/" className="sidebar-brand">
          <Brand />
        </Link>
        <nav className="side-nav">
          {[...main, ...social, ...extra].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={cls('side-link', n)}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {n.badge ? <span className="badge">{n.badge > 999 ? '999+' : n.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="lang-toggle" role="group" aria-label={t('language')}>
            <button className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>ID</button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
          </div>
          <Link to={`/people/${user?.id}`} className="sidebar-user">
            <Avatar user={user} size={30} status={statusFromMode(user?.status_mode)} />
            <span>{user?.display_name}</span>
          </Link>
        </div>
      </aside>

      <header className="topbar">
        <Link to="/" aria-label="CoMed">
          <Brand />
        </Link>
        <div className="topbar-actions">
          <button className="lang-mini" onClick={() => setLang(lang === 'id' ? 'en' : 'id')} aria-label={t('language')}>
            {lang === 'id' ? 'ID' : 'EN'}
          </button>
          <Link to="/discover" className="icon-btn" aria-label={t('nav_discover')}>
            <Icon name="compass" />
          </Link>
          <Link to="/messages" className="icon-btn topbar-msg" aria-label={t('nav_messages')}>
            <Icon name="chat" />
            {unread > 0 && <span className="badge badge-dot">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <Link to="/search" className="icon-btn" aria-label={t('nav_search')}>
            <Icon name="search" />
          </Link>
        </div>
      </header>

      <main className="main">
        <Outlet />
      </main>

      <nav className="bottom-nav">
        {bottom.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={cls('bottom-link', n)}>
            <span className="bottom-icon">
              <Icon name={n.icon} size={22} />
              {n.badge ? <span className="badge badge-dot">{n.badge > 99 ? '99+' : n.badge}</span> : null}
            </span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
