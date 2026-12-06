import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useT } from '../context'
import Icon from './Icon'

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

export function Brand() {
  const { site } = useAuth() || {}
  return (
    <span className="brand">
      <svg viewBox="0 0 64 64" width="28" height="28" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="var(--brand)" />
        <path d="M8 36h11l4-9 6 20 6-30 5 19h16" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="brand-name">{site?.site_name || 'MedStudy'}</span>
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

  const learnActive = /^\/(learn|courses|systems|topics|notes)/.test(loc.pathname)
  const main = [
    { to: '/', icon: 'home', label: t('nav_home'), end: true },
    { to: '/learn', icon: 'grid', label: t('nav_learn'), active: learnActive },
    { to: '/study/review', icon: 'repeat', label: t('nav_review'), badge: due },
    { to: '/discover', icon: 'compass', label: t('nav_discover') },
  ]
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
          {[...main, ...extra].map((n) => (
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
          <span className="sidebar-user">{user?.display_name}</span>
        </div>
      </aside>

      <header className="topbar">
        <Link to="/" aria-label="MedStudy">
          <Brand />
        </Link>
        <div className="topbar-actions">
          <button className="lang-mini" onClick={() => setLang(lang === 'id' ? 'en' : 'id')} aria-label={t('language')}>
            {lang === 'id' ? 'ID' : 'EN'}
          </button>
          <Link to="/search" className="icon-btn" aria-label={t('nav_search')}>
            <Icon name="search" />
          </Link>
        </div>
      </header>

      <main className="main">
        <Outlet />
      </main>

      <nav className="bottom-nav">
        {[...main, { to: '/settings', icon: 'settings', label: t('nav_me') }].map((n) => (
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
