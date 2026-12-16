// Right-hand Socials panel on desktop: who's around, friend requests and recent chats.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Avatar, statusText, timeAgo, useSocialCounts } from './Social'

const GROUPS = [
  ['studying', 'grp_studying'],
  ['online', 'grp_online'],
  ['away', 'grp_away_busy'],
  ['offline', 'grp_offline'],
]

function usePolled(url, ms, on) {
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!on) return
    let alive = true
    const load = () => document.visibilityState === 'visible' && api.get(url).then((d) => alive && setData(d)).catch(() => {})
    load()
    const id = setInterval(load, ms)
    return () => { alive = false; clearInterval(id) }
  }, [url, ms, on])
  return [data, setData]
}

export default function SocialPanel({ open, onClose }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const { unread, refresh } = useSocialCounts()
  const [tab, setTab] = useState('people')
  const [people, setPeople] = usePolled('/api/people', 30000, open)
  const [convos] = usePolled('/api/messages', 20000, open && tab === 'chats')
  const [showOffline, setShowOffline] = useState(false)

  const others = (people || []).filter((p) => p.relation !== 'self')
  const incoming = others.filter((p) => p.relation === 'incoming')
  const bucket = (p) => (p.presence.status === 'dnd' ? 'away' : p.presence.status)
  const addFriend = async (p) => {
    try {
      const r = await api.post(`/api/friends/${p.id}`)
      const rel = r?.relation || 'outgoing'
      setPeople((all) => all.map((x) => (x.id === p.id ? { ...x, relation: rel } : x)))
      toast(t(rel === 'friend' ? 'friend_added' : 'friend_request_sent'))
      refresh()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const respond = async (p, accept) => {
    try {
      await api.post(`/api/friends/${p.id}/${accept ? 'accept' : 'decline'}`)
      setPeople((all) => all.map((x) => (x.id === p.id ? { ...x, relation: accept ? 'friend' : 'none' } : x)))
      refresh()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <aside className={`social-panel ${open ? 'open' : ''}`} aria-label={t('nav_social')} aria-hidden={!open}>
      <header className="sp-head">
        <h2>{t('nav_social')}</h2>
        <Link to="/people" className="icon-btn" title={t('see_all_people')} aria-label={t('see_all_people')}><Icon name="users" size={18} /></Link>
        <button className="icon-btn" onClick={onClose} aria-label={t('close_panel')} title={t('close_panel')}><Icon name="x" size={18} /></button>
      </header>
      <div className="sp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>{t('people')}</button>
        <button role="tab" aria-selected={tab === 'chats'} className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}>
          {t('nav_messages')} {unread > 0 && <span className="badge">{unread}</span>}
        </button>
      </div>
      <div className="sp-body">
        {tab === 'people' && (
          <>
            {incoming.length > 0 && (
              <section className="sp-group">
                <h3>{t('incoming_requests')} <span>{incoming.length}</span></h3>
                {incoming.map((p) => (
                  <div key={p.id} className="sp-request">
                    <Link to={`/people/${p.id}`} className="sp-person"><Avatar user={p} size={34} /><b>{p.display_name}</b></Link>
                    <div className="sp-req-actions">
                      <button className="icon-btn ok" onClick={() => respond(p, true)} aria-label={t('accept')} title={t('accept')}><Icon name="check" size={18} /></button>
                      <button className="icon-btn" onClick={() => respond(p, false)} aria-label={t('decline')} title={t('decline')}><Icon name="x" size={18} /></button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            {!people && <p className="sp-empty muted small">…</p>}
            {GROUPS.map(([key, label]) => {
              const list = others.filter((p) => bucket(p) === key)
              if (!list.length) return null
              const collapsed = key === 'offline' && !showOffline
              return (
                <section key={key} className={`sp-group grp-${key}`}>
                  <h3>
                    {key === 'offline' ? (
                      <button className="sp-toggle" onClick={() => setShowOffline((v) => !v)} aria-expanded={!collapsed}>
                        <Icon name={collapsed ? 'right' : 'down'} size={14} /> {t(label)} <span>{list.length}</span>
                      </button>
                    ) : (<>{t(label)} <span>{list.length}</span></>)}
                  </h3>
                  {!collapsed && list.map((p) => (
                    <div key={p.id} className="sp-row">
                      <Link to={`/people/${p.id}`} className="sp-person">
                        <Avatar user={p} size={34} status={p.presence.status} />
                        <span className="sp-text">
                          <b>{p.display_name}{p.relation === 'friend' && <Icon name="users" size={12} className="friend-mark" />}</b>
                          <span className={`status-line st-${p.presence.status}`}>{statusText(p.presence, t, lang)}</span>
                        </span>
                      </Link>
                      <span className="sp-actions">
                        {p.relation === 'none' && (
                          <button className="icon-btn sp-msg" onClick={() => addFriend(p)} aria-label={t('add_friend')} title={t('add_friend')}><Icon name="userplus" size={17} /></button>
                        )}
                        {p.relation === 'outgoing' && (
                          <span className="icon-btn sp-msg sent" title={t('requested')} aria-label={t('requested')}><Icon name="clock" size={16} /></span>
                        )}
                        <button className="icon-btn sp-msg" onClick={() => nav(`/messages/${p.id}`)} aria-label={t('message')} title={t('message')}><Icon name="chat" size={17} /></button>
                      </span>
                    </div>
                  ))}
                </section>
              )
            })}
            {people && !others.length && <p className="sp-empty muted small">{t('no_people')}</p>}
          </>
        )}
        {tab === 'chats' && (
          <>
            {!convos ? <p className="sp-empty muted small">…</p> : !convos.length ? (
              <p className="sp-empty muted small">{t('no_conversations')}</p>
            ) : convos.map((c) => (
              <Link key={c.user.id} to={`/messages/${c.user.id}`} className={`sp-convo ${c.unread ? 'unread' : ''}`}>
                <Avatar user={c.user} size={36} status={c.user.presence.status} />
                <span className="sp-text">
                  <span className="sp-convo-top"><b>{c.user.display_name}</b><span className="small muted">{timeAgo(c.last.created_at, lang)}</span></span>
                  <span className="sp-preview">{c.last.deleted ? t('msg_unsent') : (c.last.mine ? `${t('you')}: ` : '') + (c.last.body || (c.last.image ? t('msg_photo') : t('msg_course_invite')))}</span>
                </span>
                {c.unread > 0 && <span className="badge">{c.unread}</span>}
              </Link>
            ))}
            <Link to="/messages" className="btn btn-ghost btn-small sp-all">{t('open_messages')}</Link>
          </>
        )}
      </div>
    </aside>
  )
}
