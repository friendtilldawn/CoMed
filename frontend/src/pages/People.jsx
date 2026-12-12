// Socials: everyone on the server, friends and requests, plus profile pages.
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Avatar, bannerBg, statusText, StatusDot, useSocialCounts } from '../components/Social'
import { ConfirmButton, Empty, ErrorBox, Modal, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'

export function useRelationActions(onDone) {
  const { t, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const run = async (fn, msg) => {
    try {
      await fn()
      if (msg) toast(t(msg))
      refresh()
      onDone?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return {
    add: (id) => run(() => api.post(`/api/friends/${id}`), 'friend_request_sent'),
    accept: (id) => run(() => api.post(`/api/friends/${id}/accept`), 'friend_added'),
    decline: (id) => run(() => api.post(`/api/friends/${id}/decline`)),
    remove: (id) => run(() => api.del(`/api/friends/${id}`), 'friend_removed'),
    block: (id) => run(() => api.post(`/api/blocks/${id}`), 'user_blocked'),
    unblock: (id) => run(() => api.del(`/api/blocks/${id}`), 'user_unblocked'),
  }
}

export function StatusLine({ p, className = '' }) {
  const { t, lang } = useT()
  const st = p?.status || 'offline'
  return (
    <span className={`status-line st-${st} ${className}`}>
      {p?.course?.icon && st === 'studying' && <span aria-hidden="true">{p.course.icon} </span>}
      {statusText(p, t, lang)}
    </span>
  )
}

function RelationButtons({ p, act, compact }) {
  const { t } = useT()
  const nav = useNavigate()
  if (p.relation === 'self') return null
  const msg = (
    <button className={compact ? 'icon-btn' : 'btn btn-ghost'} onClick={(e) => { e.stopPropagation(); nav(`/messages/${p.id}`) }} aria-label={t('message')} title={t('message')}>
      <Icon name="chat" size={compact ? 20 : 18} />{!compact && ` ${t('message')}`}
    </button>
  )
  const stop = (fn) => (e) => { e.stopPropagation(); fn() }
  if (p.relation === 'incoming') {
    return (
      <div className="rel-actions">
        <button className="btn btn-primary btn-small" onClick={stop(() => act.accept(p.id))}><Icon name="check" size={16} /> {t('accept')}</button>
        <button className="btn btn-ghost btn-small" onClick={stop(() => act.decline(p.id))}>{t('decline')}</button>
      </div>
    )
  }
  return (
    <div className="rel-actions">
      {p.relation === 'none' && (
        <button className={compact ? 'icon-btn' : 'btn btn-primary'} onClick={stop(() => act.add(p.id))} aria-label={t('add_friend')} title={t('add_friend')}>
          <Icon name="userplus" size={compact ? 20 : 18} />{!compact && ` ${t('add_friend')}`}
        </button>
      )}
      {p.relation === 'outgoing' && (compact
        ? <span className="pill" title={t('request_sent')}>{t('requested')}</span>
        : <ConfirmButton className="btn btn-ghost" confirmText={t('confirm_cancel_request')} onConfirm={() => act.remove(p.id)}><Icon name="clock" size={18} /> {t('request_sent')}</ConfirmButton>)}
      {p.relation === 'friend' && !compact && <span className="pill pill-friend"><Icon name="users" size={14} /> {t('friends_badge')}</span>}
      {msg}
    </div>
  )
}

function PersonRow({ p, act }) {
  const nav = useNavigate()
  const { t } = useT()
  return (
    <li className="person-row" onClick={() => nav(`/people/${p.id}`)}>
      <Avatar user={p} size={48} status={p.presence.status} />
      <div className="person-main">
        <span className="person-name">
          {p.display_name}
          {p.relation === 'friend' && <Icon name="users" size={14} className="friend-mark" title={t('friends_badge')} />}
          {p.relation === 'self' && <span className="pill">{t('you')}</span>}
        </span>
        <StatusLine p={p.presence} className="small" />
      </div>
      <RelationButtons p={p} act={act} compact />
    </li>
  )
}

export function MyStatus({ me, onChanged }) {
  const { t, errorText } = useT()
  const { user, setUser } = useAuth()
  const toast = useToast()
  const set = async (mode) => {
    try {
      const r = await api.patch('/api/me/social', { status_mode: mode })
      setUser({ ...user, status_mode: r.status_mode })
      await api.post('/api/presence', { state: 'active' })
      onChanged?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const mode = user.status_mode || 'auto'
  return (
    <div className="my-status">
      <Link to={`/people/${user.id}`} className="my-status-who">
        <Avatar user={user} size={52} status={me?.presence?.status || 'online'} />
        <span>
          <b>{user.display_name}</b>
          <StatusLine p={me?.presence} className="small" />
        </span>
      </Link>
      <div className="segmented status-picker" role="radiogroup" aria-label={t('my_status')}>
        {[['auto', 'online'], ['dnd', 'dnd'], ['invisible', 'offline']].map(([m, dot]) => (
          <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => set(m)}>
            <StatusDot status={dot} size={10} /> {t('smode_' + m)}
          </button>
        ))}
      </div>
    </div>
  )
}

export function People() {
  const { t } = useT()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'all'
  const [q, setQ] = useState('')
  const { unread } = useSocialCounts()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/people'), [])
  const act = useRelationActions(reload)
  const me = data?.find((p) => p.relation === 'self')
  const lists = useMemo(() => {
    const others = (data || []).filter((p) => p.relation !== 'self')
    const match = (p) => !q.trim() || `${p.display_name} ${p.username}`.toLowerCase().includes(q.trim().toLowerCase())
    return {
      all: others.filter(match),
      friends: others.filter((p) => p.relation === 'friend').filter(match),
      requests: others.filter((p) => p.relation === 'incoming' || p.relation === 'outgoing').filter(match),
    }
  }, [data, q])
  const incoming = (data || []).filter((p) => p.relation === 'incoming').length
  const online = lists.all.filter((p) => p.presence.status !== 'offline').length

  return (
    <div className="page narrow people-page">
      <header className="page-head">
        <h1><Icon name="users" size={26} /> {t('nav_social')}</h1>
        <Link to="/messages" className="btn btn-ghost">
          <Icon name="chat" size={18} /> {t('nav_messages')} {unread > 0 && <span className="badge">{unread}</span>}
        </Link>
      </header>
      {me && <MyStatus me={me} onChanged={reload} />}
      <Tabs
        value={tab}
        onChange={(v) => setSp(v === 'all' ? {} : { tab: v }, { replace: true })}
        tabs={[
          { id: 'all', label: t('everyone'), icon: 'globe' },
          { id: 'friends', label: t('friends'), icon: 'users', count: (data || []).filter((p) => p.relation === 'friend').length },
          { id: 'requests', label: t('requests'), icon: 'userplus', count: incoming },
        ]}
      />
      <div className="people-tools">
        <label className="search-box">
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_people')} />
        </label>
        {tab === 'all' && data && <span className="small muted">{t('n_online', { n: online })}</span>}
      </div>
      {loading && !data ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        lists[tab].length ? (
          <ul className="people-list panel">
            {tab === 'requests' && lists.requests.some((p) => p.relation === 'incoming') && <li className="list-head">{t('incoming_requests')}</li>}
            {(tab === 'requests' ? [...lists.requests].sort((a, b) => (a.relation === 'incoming' ? -1 : 1) - (b.relation === 'incoming' ? -1 : 1)) : lists[tab]).map((p, i, arr) => (
              <PersonGroup key={p.id} p={p} prev={arr[i - 1]} tab={tab} act={act} />
            ))}
          </ul>
        ) : (
          <Empty icon={tab === 'friends' ? 'users' : 'userplus'} title={q ? t('no_matches') : t(tab === 'friends' ? 'no_friends' : tab === 'requests' ? 'no_requests' : 'no_people')}
            action={tab === 'friends' && !q ? <button className="btn btn-ghost" onClick={() => setSp({}, { replace: true })}>{t('browse_everyone')}</button> : null} />
        )
      )}
    </div>
  )
}

function PersonGroup({ p, prev, tab, act }) {
  const { t } = useT()
  const head = tab === 'requests' && p.relation === 'outgoing' && prev?.relation !== 'outgoing'
  return (
    <>
      {head && <li className="list-head">{t('sent_requests')}</li>}
      <PersonRow p={p} act={act} />
    </>
  )
}

// ------------------------------------------------------------------ profile page
export function Profile() {
  const { id } = useParams()
  const { t, lang } = useT()
  const nav = useNavigate()
  const { data: p, error, loading, reload } = useLoad(() => api.get(`/api/people/${id}`), [id])
  const act = useRelationActions(reload)
  const [menu, setMenu] = useState(false)
  if (loading && !p) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const self = p.relation === 'self'
  const blocked = p.relation === 'blocked'
  const joined = p.joined ? new Date(p.joined * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { month: 'long', year: 'numeric' }) : null
  return (
    <div className="page narrow profile-page">
      <section className="profile-card panel">
        <div className="profile-banner" style={{ background: p.banner ? `center / cover no-repeat url("${p.banner}")` : bannerBg(p.banner_color) }} />
        <div className="profile-head">
          <Avatar user={p} size={104} status={blocked ? null : p.presence.status} className="profile-avatar" />
          <div className="profile-actions">
            {self ? (
              <Link to="/settings#profile" className="btn btn-ghost"><Icon name="edit" size={18} /> {t('edit_profile')}</Link>
            ) : blocked ? (
              <button className="btn btn-ghost" onClick={() => act.unblock(p.id)}>{t('unblock')}</button>
            ) : (
              <>
                {p.relation === 'incoming' ? (
                  <>
                    <button className="btn btn-primary" onClick={() => act.accept(p.id)}><Icon name="check" size={18} /> {t('accept')}</button>
                    <button className="btn btn-ghost" onClick={() => act.decline(p.id)}>{t('decline')}</button>
                  </>
                ) : (
                  <RelationButtonsNoMsg p={p} act={act} />
                )}
                {p.can_message && <button className="btn btn-ghost" onClick={() => nav(`/messages/${p.id}`)}><Icon name="chat" size={18} /> {t('message')}</button>}
                <button className="icon-btn" onClick={() => setMenu(true)} aria-label={t('more')}><Icon name="more" /></button>
              </>
            )}
          </div>
        </div>
        <div className="profile-body">
          <h1>{p.display_name}</h1>
          <span className="muted">@{p.username}{p.is_admin && <span className="pill">{t('role_admin')}</span>}</span>
          {!blocked && <StatusLine p={p.presence} />}
          {p.bio && <p className="profile-bio">{p.bio}</p>}
          {joined && <span className="small muted"><Icon name="calendar" size={14} /> {t('joined_on', { d: joined })}</span>}
        </div>
      </section>

      {p.stats && (
        <section className="profile-stats">
          {[
            ['fire', p.stats.streak, t('day_streak')],
            ['layers', p.stats.learned, t('cards_learned')],
            ['star', p.stats.mature, t('mature')],
            ['repeat', p.stats.reviews_7d, t('reviews_7d')],
            ['users', p.friends, t('friends')],
          ].map(([icon, n, label]) => (
            <div key={label} className="stat-tile panel">
              <Icon name={icon} size={18} />
              <b>{n}</b>
              <span className="small muted">{label}</span>
            </div>
          ))}
        </section>
      )}

      {p.courses?.length > 0 && (
        <section className="panel">
          <h2 className="panel-title">{t('profile_courses')}</h2>
          <ul className="profile-courses">
            {p.courses.map((c) => (
              <li key={c.id}><Link to={`/courses/${c.id}`}><span className="course-emoji">{c.icon}</span> {c.title}</Link></li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={menu} onClose={() => setMenu(false)} title={p.display_name}>
        <div className="stack">
          {p.relation === 'friend' && (
            <ConfirmButton className="btn btn-ghost btn-block" confirmText={t('confirm_remove_friend')} onConfirm={() => { setMenu(false); act.remove(p.id) }}>
              <Icon name="x" size={18} /> {t('remove_friend')}
            </ConfirmButton>
          )}
          <p className="small muted">{t('block_explainer')}</p>
          <ConfirmButton className="btn btn-ghost btn-danger btn-block" confirmText={t('confirm_block')} onConfirm={() => { setMenu(false); act.block(p.id) }}>
            <Icon name="block" size={18} /> {t('block_user', { name: p.display_name })}
          </ConfirmButton>
        </div>
      </Modal>
    </div>
  )
}

function RelationButtonsNoMsg({ p, act }) {
  const { t } = useT()
  if (p.relation === 'none') return <button className="btn btn-primary" onClick={() => act.add(p.id)}><Icon name="userplus" size={18} /> {t('add_friend')}</button>
  if (p.relation === 'outgoing') {
    return <ConfirmButton className="btn btn-ghost" confirmText={t('confirm_cancel_request')} onConfirm={() => act.remove(p.id)}><Icon name="clock" size={18} /> {t('request_sent')}</ConfirmButton>
  }
  if (p.relation === 'friend') return <span className="pill pill-friend big"><Icon name="users" size={16} /> {t('friends_badge')}</span>
  return null
}

export { RelationButtons }
