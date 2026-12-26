import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useT, useToast } from '../context'
import { Flame, Kome } from './Celebrate'
import Icon from './Icon'
import { usePopover } from './Popover'
import { pushBlocker, registerSW, currentSubscription, enablePush } from './push'
import { Avatar, StatusDot, StatusSelect, statusFromMode, timeAgo, useSocialCounts } from './Social'
import SocialPanel from './SocialPanel'
import { Modal } from './ui'
import { InstallButton } from './InstallApp'
import { nextTier, tierOf, TIERS } from './Fire'

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1' } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(k, v ? '1' : '0') } catch {} },
}

/** Due count, streak and today's goal for the menu badge, the flame and the goal bar. */
function useCounts() {
  const loc = useLocation()
  const [c, setC] = useState({ due_now: 0, streak: 0, studied_today: false, reviews_today: 0, daily_goal: 50, week: [] })
  useEffect(() => {
    let alive = true
    api.get('/api/study/counts').then((r) => alive && setC(r)).catch(() => {})
    return () => { alive = false }
  }, [loc.pathname])
  return c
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
  const { t } = useT()
  const { user } = useAuth()
  const counts = useCounts()
  const loc = useLocation()
  const { unread, requests, notifications } = useSocialCounts()
  const [collapsed, setCollapsed] = useState(() => store.get('ms_nav_collapsed', false))
  const [panel, setPanel] = useState(() => store.get('ms_social_panel', window.innerWidth >= 1440))
  const searchRef = useRef(null)
  const nav = useNavigate()

  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => { registerSW() }, [])
  const toggleNav = useCallback(() => setCollapsed((v) => { store.set('ms_nav_collapsed', !v); return !v }), [])
  const togglePanel = useCallback(() => setPanel((v) => { store.set('ms_social_panel', !v); return !v }), [])
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus() }
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleNav() }
      if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); panelBtn.current?.() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleNav])
  // On People and Messages the panel would repeat the page, so it starts closed there,
  // but the button still opens it on demand.
  const onSocialPage = /^\/(people|messages)/.test(loc.pathname)
  const [hereOpen, setHereOpen] = useState(false)
  useEffect(() => setHereOpen(false), [loc.pathname])
  const panelShown = onSocialPage ? hereOpen : panel
  const onPanelButton = onSocialPage ? () => setHereOpen((v) => !v) : togglePanel
  const panelBtn = useRef(null)
  panelBtn.current = onPanelButton

  const learnActive = /^\/(learn|courses|systems|topics|notes)/.test(loc.pathname)
  const socialActive = /^\/(people|messages)/.test(loc.pathname)
  const main = [
    { to: '/', icon: 'home', label: t('nav_home'), end: true },
    { to: '/learn', icon: 'grid', label: t('nav_learn'), active: learnActive },
    { to: '/study/review', icon: 'repeat', label: t('nav_review'), badge: counts.due_now },
    { to: '/discover', icon: 'compass', label: t('nav_discover') },
    { to: '/library', icon: 'library', label: t('nav_library') },
  ]
  // Phones: Discover moves to the top bar so Socials fits in the bottom bar.
  const bottom = [main[0], main[1], main[2],
    { to: '/people', icon: 'users', label: t('nav_social'), badge: unread + requests, active: socialActive },
    { to: '/settings', icon: 'settings', label: t('nav_me') }]
  const cls = (base, n) => ({ isActive }) => `${base} ${isActive || n.active ? 'active' : ''}`
  const goalPct = Math.min(1, counts.reviews_today / Math.max(1, counts.daily_goal))

  return (
    <div className={`shell ${collapsed ? 'nav-collapsed' : ''} ${panelShown ? 'panel-open' : ''}`}>
      <aside className="sidebar">
        <div className="sb-top">
          <Link to="/" className="sidebar-brand" aria-label="CoMed"><Brand /></Link>
          <button className="icon-btn sb-collapse" onClick={toggleNav} aria-label={collapsed ? t('expand_menu') : t('collapse_menu')}
            title={`${collapsed ? t('expand_menu') : t('collapse_menu')} (Ctrl+\\)`}>
            <Icon name="sidebar" size={20} />
          </button>
        </div>
        <CoursePill collapsed={collapsed} />
        <nav className="side-nav">
          {main.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={cls('side-link', n)} title={collapsed ? n.label : undefined}>
              <Icon name={n.icon} />
              <span className="side-label">{n.label}</span>
              {n.badge ? <span className="badge">{n.badge > 999 ? '999+' : n.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
        <Link to="/" className="sb-goal" title={t('goal_progress', { n: counts.reviews_today, goal: counts.daily_goal })}>
          <span className="sb-goal-ring" style={{ '--p': goalPct }}><Icon name="target" size={16} /></span>
          <span className="sb-goal-text">
            <b>{t('today_goal')}</b>
            <span className="small muted">{counts.reviews_today}/{counts.daily_goal} {t('answers_short')}</span>
            <span className="sb-goal-bar"><i style={{ width: `${goalPct * 100}%` }} /></span>
          </span>
        </Link>
      </aside>

      <header className="topbar">
        <Link to="/" aria-label="CoMed"><Brand /></Link>
        <div className="topbar-actions">
          <Link to="/discover" className="icon-btn" aria-label={t('nav_discover')}><Icon name="compass" /></Link>
          <NotificationBell count={notifications} />
          <Link to="/messages" className="icon-btn topbar-msg" aria-label={t('nav_messages')}>
            <Icon name="chat" />
            {unread > 0 && <span className="badge badge-dot">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <Link to="/search" className="icon-btn" aria-label={t('nav_search')}><Icon name="search" /></Link>
        </div>
      </header>

      <div className="workspace">
        <header className="deskbar">
          <form className="desk-search" role="search" onSubmit={(e) => {
            e.preventDefault()
            const q = searchRef.current?.value.trim()
            if (q) { nav(`/search?q=${encodeURIComponent(q)}`); searchRef.current.blur() }
          }}>
            <Icon name="search" size={18} />
            <input ref={searchRef} type="search" placeholder={t('search_everything')} aria-label={t('nav_search')} />
            <kbd>Ctrl K</kbd>
          </form>
          <div className="desk-actions">
            <StreakChip counts={counts} />
            <NotificationBell count={notifications} />
            <Link to="/messages" className="icon-btn desk-icon" aria-label={t('nav_messages')} title={t('nav_messages')}>
              <Icon name="chat" />
              {unread > 0 && <span className="badge badge-dot">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <button className={`icon-btn desk-icon ${panelShown ? 'on' : ''}`} onClick={onPanelButton} aria-pressed={panelShown}
              aria-label={t('toggle_social_panel')} title={`${t('toggle_social_panel')} (Ctrl+.)`}>
              <Icon name="panelright" />
              {requests > 0 && <span className="badge badge-dot">{requests}</span>}
            </button>
            <AvatarMenu />
          </div>
        </header>
        <main className="main">
          <UserViewBanner />
          <Outlet />
        </main>
      </div>

      <SocialPanel open={panelShown} onClose={onPanelButton} />
      {panelShown && <div className="panel-scrim" onClick={onPanelButton} aria-hidden="true" />}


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

// ------------------------------------------------------------------ current course switcher
function CoursePill({ collapsed }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const { user } = useAuth()
  const [courses, setCourses] = useState(null)
  const [active, setActive] = useState(null)
  const loc = useLocation()
  const focus = user?.settings?.focus_course_ids || []
  useEffect(() => {
    api.get('/api/courses').then((list) => {
      const rank = (c) => (focus.includes(c.id) ? focus.indexOf(c.id) : 1000)
      list = [...list].sort((a, b) => rank(a) - rank(b))
      setCourses(list)
      setActive(list.find((c) => c.active) || list[0] || null)
    }).catch(() => {})
  }, [loc.pathname, focus.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (c) => {
    try {
      // With a focus, the current course follows the focus: only a focused course can become current.
      if (!focus.length || focus.includes(c.id)) {
        await api.post(`/api/courses/${c.id}/activate`)
        setActive(c)
      }
      setOpen(false)
      nav(`/courses/${c.id}`)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <div className="course-pill-wrap">
      <button className="course-pill" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} title={collapsed ? active?.title : t('switch_course')}>
        <span className="course-pill-icon" style={{ background: active?.color || 'var(--brand-soft)' }}>{active?.icon || '📚'}</span>
        <span className="course-pill-text">
          <span className="small muted">{t('current_course')}</span>
          <b>{active?.title || t('pick_a_course')}</b>
        </span>
        <Icon name="down" size={16} className="course-pill-chev" />
      </button>
      <CourseSheet open={open} onClose={() => setOpen(false)} courses={courses || []} active={active} focus={focus} onPick={pick} />
    </div>
  )
}

/** Switch course: a searchable, scrollable list (focus courses first), with links to find, make and arrange courses. */
function CourseSheet({ open, onClose, courses, active, focus, onPick }) {
  const { t } = useT()
  const [q, setQ] = useState('')
  useEffect(() => { if (open) setQ('') }, [open])
  const needle = q.trim().toLowerCase()
  const shown = needle ? courses.filter((c) => c.title.toLowerCase().includes(needle)) : courses
  const inFocus = shown.filter((c) => focus.includes(c.id))
  const rest = shown.filter((c) => !focus.includes(c.id))
  const row = (c) => {
    const pct = c.cards_count ? Math.round((c.my_learned / c.cards_count) * 100) : 0
    return (
      <li key={c.id}>
        <button className={`cs-row ${active?.id === c.id ? 'on' : ''}`} onClick={() => onPick(c)} style={{ '--course-color': c.color }}>
          <span className="course-icon small-icon">{c.icon}</span>
          <span className="cs-text">
            <b>{c.title}</b>
            <span className="small muted">{t('cs_meta', { pct, n: c.cards_count })}</span>
            {c.cards_count > 0 && <span className="cs-bar"><i style={{ width: `${pct}%` }} /></span>}
          </span>
          {active?.id === c.id ? <span className="pill pill-brand">{t('current_course')}</span> : <Icon name="right" size={16} className="muted" />}
        </button>
      </li>
    )
  }
  return (
    <Modal open={open} onClose={onClose} title={t('current_course')}>
      <div className="course-sheet">
        {courses.length > 5 && (
          <div className="search-box sm"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('cs_search')} autoFocus /></div>
        )}
        {inFocus.length > 0 && (
          <section>
            <p className="cs-head"><Icon name="target" size={15} /> {t('in_focus')}</p>
            <p className="small muted cs-note">{t('switch_follows_focus')}</p>
            <ul className="cs-list">{inFocus.map(row)}</ul>
          </section>
        )}
        {rest.length > 0 && (
          <section>
            {inFocus.length > 0 && <p className="cs-head">{t('joined_courses')}</p>}
            <ul className="cs-list">{rest.map(row)}</ul>
          </section>
        )}
        {!shown.length && <p className="muted small">{courses.length ? t('no_results') : t('cs_none')}</p>}
        <div className="cs-links">
          <Link to="/discover" className="btn btn-ghost btn-small" onClick={onClose}><Icon name="compass" size={16} /> {t('find_more_courses')}</Link>
          {courses.length > 1 && <Link to="/discover?arrange=1" className="btn btn-ghost btn-small" onClick={onClose}><Icon name="grip" size={16} /> {t('cs_arrange')}</Link>}
          <Link to="/import" className="btn btn-ghost btn-small" onClick={onClose}><Icon name="upload" size={16} /> {t('create_or_import')}</Link>
        </div>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ streak flame
function StreakChip({ counts }) {
  const { t, lang } = useT()
  const pop = usePopover()
  const lit = counts.studied_today
  const days = counts.week || []
  return (
    <div className="pop-wrap" ref={pop.ref}>
      <button className={`streak-chip ${lit ? 'lit' : 'unlit'}`} onClick={pop.toggle} aria-expanded={pop.open}
        title={lit ? t('streak_safe') : t('streak_not_yet')}>
        <Flame size={22} lit={lit} days={counts.streak} /> <b>{counts.streak}</b>
      </button>
      {pop.open && (
        <div className="popover streak-pop">
          <div className="streak-pop-head">
            <Flame size={54} lit={lit} days={counts.streak} />
            <div>
              <b className="streak-pop-num">{t('n_day_streak', { n: counts.streak })}</b>
              <span className="small muted">{lit ? t('streak_safe') : counts.streak ? t('streak_at_risk_short') : t('streak_start')}</span>
            </div>
          </div>
          {counts.streak > 0 && (
            <p className="small streak-tier">
              <span className={`fm-tier t-${TIERS[tierOf(counts.streak)].key}`}>{t('tier_' + TIERS[tierOf(counts.streak)].key)}</span>
              {nextTier(counts.streak) && <span className="muted">{t('fire_next', { tier: t('tier_' + nextTier(counts.streak).key), n: nextTier(counts.streak).from })}</span>}
            </p>
          )}
          <div className="week-dots">
            {days.map((d) => (
              <span key={d.date} className={`week-dot ${d.count ? 'on' : ''}`}>
                <i>{d.count ? '🔥' : ''}</i>
                <span>{new Date(d.date + 'T12:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'narrow' })}</span>
              </span>
            ))}
          </div>
          {counts.longest > 0 && <p className="small muted">{t('best_streak', { n: counts.longest })}</p>}
          {!lit && <Link to={counts.due_now ? '/study/review' : '/learn'} className="btn btn-primary btn-small">{t('save_streak_now')}</Link>}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ notifications
const KIND_ICON = { reminder_due: '🛰️', reminder_new: '🪐', reminder_generic: '☄️', streak_risk: '🔥', milestone: '🏆',
  paused: '😢', friend_request: '👋', friend_accepted: '🤝', test: '🔔', together_started: '🔥', together_done: '🔥',
  card_report: '🩺', question_report: '🩺' }

function NotificationBell({ count }) {
  const { t, lang } = useT()
  const nav = useNavigate()
  const pop = usePopover()
  const { refresh } = useSocialCounts()
  const [data, setData] = useState(null)
  const [push, setPush] = useState({ on: true, block: null })
  const toast = useToast()
  useEffect(() => {
    if (!pop.open) return
    api.get('/api/notifications').then((d) => {
      setData(d)
      if (d.unread) api.post('/api/notifications/read').then(refresh).catch(() => {})
    }).catch(() => {})
    const block = pushBlocker()
    currentSubscription().then((s) => setPush({ on: !!s, block })).catch(() => setPush({ on: false, block }))
  }, [pop.open]) // eslint-disable-line react-hooks/exhaustive-deps
  const turnOn = async () => {
    try {
      await enablePush()
      setPush({ on: true, block: null })
      toast(t('push_enabled'))
    } catch (e) {
      toast(t('push_err_' + (e.message || 'unsupported')), 'error')
    }
  }
  return (
    <div className="pop-wrap" ref={pop.ref}>
      <button className="icon-btn desk-icon" onClick={pop.toggle} aria-expanded={pop.open} aria-label={t('notifications')} title={t('notifications')}>
        <Icon name="bell" />
        {count > 0 && <span className="badge badge-dot">{count > 99 ? '99+' : count}</span>}
      </button>
      {pop.open && (
        <div className="popover notif-pop">
          <div className="notif-head">
            <b>{t('notifications')}</b>
            <Link to="/settings#notifications" className="small">{t('notification_settings')}</Link>
          </div>
          {!push.on && !push.block && (
            <div className="notif-push">
              <Kome mood="happy" size={46} />
              <span className="small">{t('push_pitch')}</span>
              <button className="btn btn-primary btn-small" onClick={turnOn}>{t('turn_on')}</button>
            </div>
          )}
          {!data ? <p className="notif-empty muted small">…</p> : !data.items.length ? (
            <div className="notif-empty"><Kome mood="sleepy" size={70} /><span className="small muted">{t('no_notifications')}</span></div>
          ) : (
            <ul className="notif-list">
              {data.items.map((n) => (
                <li key={n.id}>
                  <button className={`notif-item ${n.read_at ? '' : 'new'}`} onClick={() => { pop.setOpen(false); nav(n.url || '/') }}>
                    <span className="notif-emoji" aria-hidden="true">{KIND_ICON[n.kind] || '☄️'}</span>
                    <span className="notif-text">
                      <b>{n.title}</b>
                      <span>{n.body}</span>
                      <span className="small muted">{timeAgo(n.created_at, lang)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ admin "user view"
export function useViewSwitch() {
  const { errorText } = useT()
  const toast = useToast()
  return async (asUser) => {
    try {
      await api.post('/api/me/view', { as_user: asUser })
      // Reload so every page re-reads what this account may see and edit.
      const path = window.location.pathname
      window.location.assign(asUser && path.startsWith('/admin') ? '/' : path + window.location.search)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
}

function UserViewBanner() {
  const { t } = useT()
  const { user } = useAuth()
  const setView = useViewSwitch()
  if (!user?.viewing_as_user) return null
  return (
    <div className="user-view-banner" role="status">
      <Icon name="eye" size={18} />
      <span>{t('user_view_on')}</span>
      <button className="btn btn-small" onClick={() => setView(false)}>{t('user_view_exit')}</button>
    </div>
  )
}

/** Light / dark / follow the device, one tap from the profile menu. */
function ThemeSwitch() {
  const { t, errorText } = useT()
  const { user, updateMe } = useAuth()
  const toast = useToast()
  const cur = user?.settings?.theme || 'auto'
  const set = async (th) => {
    if (th === cur) return
    localStorage.setItem('ms_theme', th)
    try { await updateMe({ settings: { theme: th } }) } catch (e) { toast(errorText(e), 'error') }
  }
  return (
    <div className="pop-lang pop-theme">
      <span className="small muted">{t('theme_mode')}</span>
      <div className="lang-toggle theme-toggle" role="radiogroup" aria-label={t('theme_mode')}>
        {[['light', 'sun'], ['dark', 'moon'], ['auto', 'globe']].map(([th, icon]) => (
          <button key={th} role="radio" aria-checked={cur === th} className={cur === th ? 'on' : ''} onClick={() => set(th)} title={t('theme_' + th)} aria-label={t('theme_' + th)}>
            <Icon name={icon} size={15} />
          </button>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ profile menu
function AvatarMenu() {
  const { t, lang, setLang, errorText } = useT()
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const pop = usePopover()
  const setView = useViewSwitch()
  const { to_fix: toFix = 0 } = useSocialCounts()
  const mode = user?.status_mode || 'auto'
  const setMode = async (m) => {
    try {
      const r = await api.patch('/api/me/social', { status_mode: m })
      setUser({ ...user, status_mode: r.status_mode })
      api.post('/api/presence', { state: 'active' }).catch(() => {})
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <div className="pop-wrap" ref={pop.ref}>
      <button className="avatar-btn" onClick={pop.toggle} aria-expanded={pop.open} aria-label={t('account_menu')}>
        <Avatar user={user} size={36} status={statusFromMode(mode)} />
      </button>
      {pop.open && (
        <div className="popover avatar-pop" role="menu">
          <Link to={`/people/${user.id}`} className="avatar-pop-head">
            <Avatar user={user} size={44} status={statusFromMode(mode)} />
            <span><b>{user.display_name}</b><span className="small muted">@{user.username}</span></span>
          </Link>
          <StatusSelect value={mode} onChange={setMode} className="in-menu" />
          <div className="pop-sep" />
          <Link to={`/people/${user.id}`} className="pop-item" role="menuitem"><Icon name="user" size={18} /> {t('my_profile')}</Link>
          <Link to="/stats" className="pop-item" role="menuitem"><Icon name="chart" size={18} /> {t('nav_stats')}</Link>
          <Link to="/import" className="pop-item" role="menuitem"><Icon name="upload" size={18} /> {t('nav_import')}</Link>
          {(toFix > 0 || user.is_admin) && (
            <Link to="/fix" className="pop-item" role="menuitem"><Icon name="flag" size={18} /> {t('nav_fix')}{toFix > 0 && <span className="badge pop-badge">{toFix}</span>}</Link>
          )}
          <Link to="/settings" className="pop-item" role="menuitem"><Icon name="settings" size={18} /> {t('nav_settings')}</Link>
          <InstallButton onDone={() => pop.setOpen(false)} />
          {user.is_admin && <Link to="/admin" className="pop-item" role="menuitem"><Icon name="shield" size={18} /> {t('nav_admin')}</Link>}
          {(user.is_admin || user.viewing_as_user) && (
            <button className="pop-item" role="menuitem" onClick={() => { pop.setOpen(false); setView(!user.viewing_as_user) }}>
              <Icon name="eye" size={18} /> {user.viewing_as_user ? t('user_view_exit') : t('user_view_enter')}
            </button>
          )}
          <div className="pop-sep" />
          <ThemeSwitch />
          <div className="pop-lang">
            <span className="small muted">{t('language')}</span>
            <div className="lang-toggle" role="group" aria-label={t('language')}>
              <button className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>ID</button>
              <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
            </div>
          </div>
          <button className="pop-item danger" role="menuitem" onClick={logout}><Icon name="logout" size={18} /> {t('sign_out')}</button>
        </div>
      )}
    </div>
  )
}
