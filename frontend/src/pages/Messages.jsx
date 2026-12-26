// Chats: direct messages and group chats. Text, photos, course invites (direct) and Do together cards. Polls while open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Avatar, resizeImage, statusText, timeAgo, useSocialCounts } from '../components/Social'
import { ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner } from '../components/ui'
import { ChatStreak, TogetherCard, TogetherPicker } from '../components/Together'
import { ChatFireMoment, Flame, StreakBadge, tierOf, TIERS } from '../components/Fire'
import { useAuth, useLoad, useT, useToast } from '../context'
import { VisibilityBadge } from './Courses'

const THREAD_POLL = 4000
const LIST_POLL = 15000

function usePoll(fn, ms, deps) {
  useEffect(() => {
    let id
    const tick = () => document.visibilityState === 'visible' && fn()
    id = setInterval(tick, ms)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

/** A system line ("Sari added Bima", "Everyone finished"), worded in the reader's language. */
export function systemText(m, t) {
  const e = m.meta || {}
  const names = (e.names || []).join(', ')
  return t('sys_' + (e.event || 'unknown'), { by: e.by || '', name: e.name || '', names, title: e.title || '', n: e.streak || 0 })
}

function preview(m, t) {
  if (!m) return ''
  if (m.deleted) return t('msg_unsent')
  if (m.kind === 'system') return systemText(m, t)
  const who = m.mine ? `${t('you')}: ` : m.sender ? `${m.sender.display_name}: ` : ''
  if (m.kind === 'together') return who + '🔥 ' + t('tg_title') + (m.together ? `: ${m.together.title}` : '')
  if (m.body) return who + m.body
  if (m.image) return who + t('msg_photo')
  if (m.course || m.had_course) return who + t('msg_course_invite')
  return ''
}

function ConversationList({ activeId, activeGroup }) {
  const { t, lang } = useT()
  const { data, error, loading, reload } = useLoad(async () => {
    const [direct, groups] = await Promise.all([api.get('/api/messages'), api.get('/api/groups')])
    const rows = [...direct.map((c) => ({ ...c, at: c.last?.created_at || 0 })), ...groups.map((g) => ({ group: g, at: g.activity_at || 0 }))]
    return rows.sort((a, b) => b.at - a.at)
  }, [])
  usePoll(reload, LIST_POLL, [])
  useEffect(() => { reload() }, [activeId, activeGroup]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (!data.length) {
    return <Empty icon="chat" title={t('no_conversations')} action={<Link className="btn btn-ghost" to="/people">{t('find_people')}</Link>} />
  }
  return (
    <ul className="convo-list">
      {data.map((c) => c.group ? (
        <li key={`g${c.group.id}`}>
          <Link to={`/messages/g/${c.group.id}`} className={`convo ${String(c.group.id) === String(activeGroup) ? 'active' : ''} ${c.group.unread ? 'unread' : ''}`}>
            <span className="group-avatar" style={{ width: 46, height: 46 }}>{c.group.icon}</span>
            <span className="convo-main">
              <span className="convo-top">
                <b><span className="convo-name">{c.group.name}</span><StreakBadge n={c.group.streak} today={c.group.streak_today} title={t(c.group.streak_today ? 'chat_streak_today' : 'chat_streak_keep', { n: c.group.streak })} /></b>
                <span className="small muted">{timeAgo(c.group.activity_at, lang)}</span>
              </span>
              <span className="convo-preview">{c.group.together_active && c.group.last?.kind !== 'together' && <span className="tg-dot" title={t('tg_title')}>🔥 </span>}{preview(c.group.last, t)}</span>
            </span>
            {c.group.unread > 0 && <span className="badge">{c.group.unread}</span>}
          </Link>
        </li>
      ) : (
        <li key={c.user.id}>
          <Link to={`/messages/${c.user.id}`} className={`convo ${String(c.user.id) === String(activeId) ? 'active' : ''} ${c.unread ? 'unread' : ''}`}>
            <Avatar user={c.user} size={46} status={c.user.presence.status} />
            <span className="convo-main">
              <span className="convo-top">
                <b><span className="convo-name">{c.user.display_name}</span><StreakBadge n={c.streak} today={c.streak_today} title={t(c.streak_today ? 'chat_streak_today' : 'chat_streak_keep', { n: c.streak })} /></b>
                <span className="small muted">{timeAgo(c.last.created_at, lang)}</span>
              </span>
              <span className="convo-preview">{preview(c.last, t)}</span>
            </span>
            {c.unread > 0 && <span className="badge">{c.unread}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function dayLabel(ts, lang) {
  const d = new Date(ts * 1000)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  const same = (a, b) => a.toDateString() === b.toDateString()
  if (same(d, today)) return lang === 'id' ? 'Hari ini' : 'Today'
  if (same(d, y)) return lang === 'id' ? 'Kemarin' : 'Yesterday'
  return d.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
}

function CourseInvite({ m, onJoined }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  if (!m.course) return <div className="msg-course gone"><Icon name="book" size={18} /> {t('course_unavailable')}</div>
  const join = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/api/messages/item/${m.id}/join`)
      toast(t('joined_course_msg'))
      onJoined?.()
      nav(`/courses/${r.course_id}`)
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="msg-course">
      <span className="msg-course-icon" style={{ background: m.course.color || 'var(--brand)' }}>{m.course.icon}</span>
      <span className="msg-course-main">
        <span className="small muted">{t('msg_course_invite')}</span>
        <b>{m.course.title}</b>
        <VisibilityBadge v={m.course.visibility} />
      </span>
      {m.mine || m.course.joined ? (
        <Link className="btn btn-ghost btn-small" to={`/courses/${m.course.id}`}>{t('open')}</Link>
      ) : (
        <button className="btn btn-primary btn-small" disabled={busy} onClick={join}>{t('join_course_btn')}</button>
      )}
    </div>
  )
}

function Bubble({ m, lastReadId, isLastMine, onUnsend, onJoined, onImage, onMedia, group, showSender, onTogether }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const time = new Date(m.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (m.kind === 'system') return <div className={`msg-system ${m.meta?.event === 'together_done' ? 'win' : ''}`}><span>{systemText(m, t)}</span></div>
  if (m.kind === 'together') {
    return (
      <div className={`msg ${m.mine ? 'mine' : 'theirs'} msg-together`}>
        <div className="msg-stack">
          {group && !m.mine && showSender && m.sender && <span className="msg-sender">{m.sender.display_name}</span>}
          <TogetherCard s={m.together} onChanged={onTogether} />
          <span className="msg-meta">{time}</span>
        </div>
      </div>
    )
  }
  const canUnsend = m.mine && !m.deleted
  return (
    <div className={`msg ${m.mine ? 'mine' : 'theirs'} ${m.deleted ? 'deleted' : ''} ${group && !m.mine ? 'in-group' : ''}`}>
      {group && !m.mine && (showSender && m.sender ? <Avatar user={m.sender} size={28} className="msg-avatar" /> : <span className="msg-avatar-space" />)}
      <div className="msg-stack" onClick={() => canUnsend && setOpen((o) => !o)}>
        {group && !m.mine && showSender && m.sender && <span className="msg-sender">{m.sender.display_name}</span>}
        {m.deleted ? (
          <div className="bubble ghost"><Icon name="x" size={14} /> {t('msg_unsent')}</div>
        ) : (
          <>
            {m.image && <button className="msg-image" onClick={(e) => { e.stopPropagation(); onImage(m.image) }}><img src={m.image} alt={t('msg_photo')} onLoad={onMedia} /></button>}
            {(m.course || m.had_course) && <CourseInvite m={m} onJoined={onJoined} />}
            {m.body && <div className="bubble">{m.body}</div>}
          </>
        )}
        <span className="msg-meta">
          {time}
          {m.mine && isLastMine && lastReadId >= m.id && <> · {t('msg_read')}</>}
        </span>
      </div>
      {canUnsend && (
        <button className={`msg-more ${open ? 'show' : ''}`} onClick={() => { setOpen(false); onUnsend(m) }} title={t('unsend')} aria-label={t('unsend')}>
          <Icon name="undo" size={15} /> <span>{t('unsend')}</span>
        </button>
      )}
    </div>
  )
}

function CoursePicker({ open, onClose, onPick }) {
  const { t } = useT()
  const { data, loading } = useLoad(() => (open ? api.get('/api/messages-courses') : Promise.resolve(null)), [open])
  return (
    <Modal open={open} onClose={onClose} title={t('attach_course')}>
      <p className="small muted">{t('attach_course_hint')}</p>
      {loading || !data ? <Spinner /> : !data.length ? <Empty icon="book" title={t('no_courses_to_share')} /> : (
        <ul className="pick-list">
          {data.map((c) => (
            <li key={c.id}>
              <button onClick={() => onPick(c)}>
                <span className="course-emoji">{c.icon}</span>
                <span className="pick-title">{c.title}</span>
                <VisibilityBadge v={c.visibility} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

function Composer({ chat, onSent, together, onTogetherStarted, streak }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [body, setBody] = useState('')
  const [image, setImage] = useState(null) // { url, preview }
  const [course, setCourse] = useState(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tgOpen, setTgOpen] = useState(false)
  const fileRef = useRef(null)
  const taRef = useRef(null)
  const isGroup = chat.type === 'group'

  useLayoutEffect(() => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(160, el.scrollHeight) + 'px'
  }, [body])

  const pickImage = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setBusy(true)
    try {
      const blob = f.type === 'image/gif' ? f : await resizeImage(f, { max: 1600, quality: 0.85 })
      const fd = new FormData()
      fd.append('file', blob, f.type === 'image/gif' ? 'photo.gif' : 'photo.jpg')
      const r = await api.form('/api/media', fd)
      setImage({ url: r.url })
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const send = async () => {
    if (busy || !(body.trim() || image || course)) return
    setBusy(true)
    try {
      const m = isGroup
        ? await api.post(`/api/groups/${chat.id}/messages`, { body, image: image?.url || null })
        : await api.post(`/api/messages/${chat.id}`, { body, image: image?.url || null, course_id: course?.id || null })
      setBody(''); setImage(null); setCourse(null)
      onSent(m)
      taRef.current?.focus()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const onKey = (e) => {
    // Enter sends on a keyboard; on phones Enter adds a new line and the button sends.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
      e.preventDefault()
      send()
    }
  }
  return (
    <div className="composer">
      {(image || course) && (
        <div className="composer-attach">
          {image && (
            <span className="attach-chip img">
              <img src={image.url} alt="" />
              <button onClick={() => setImage(null)} aria-label={t('remove')}><Icon name="x" size={14} /></button>
            </span>
          )}
          {course && (
            <span className="attach-chip">
              <span>{course.icon}</span> {course.title}
              <button onClick={() => setCourse(null)} aria-label={t('remove')}><Icon name="x" size={14} /></button>
            </span>
          )}
        </div>
      )}
      <div className="composer-row">
        <button className="icon-btn" onClick={() => fileRef.current?.click()} disabled={busy} aria-label={t('attach_photo')} title={t('attach_photo')}><Icon name="image" /></button>
        {!isGroup && <button className="icon-btn" onClick={() => setPicking(true)} disabled={busy} aria-label={t('attach_course')} title={t('attach_course')}><Icon name="book" /></button>}
        <button className={`icon-btn tg-btn ${together ? 'busy' : ''}`} disabled={busy}
          onClick={() => (together ? toast(t('tg_one_at_a_time')) : setTgOpen(true))}
          aria-label={t('tg_new')} title={together ? t('tg_one_at_a_time') : t('tg_new')}><Flame size={22} days={streak?.current || 1} /></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickImage} />
        <textarea ref={taRef} rows={1} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} onKeyDown={onKey} placeholder={t('type_message')} aria-label={t('type_message')} />
        <button className="btn btn-primary send-btn" onClick={send} disabled={busy || !(body.trim() || image || course)} aria-label={t('send')}>
          <Icon name="send" size={18} />
        </button>
      </div>
      <CoursePicker open={picking} onClose={() => setPicking(false)} onPick={(c) => { setCourse(c); setPicking(false) }} />
      <TogetherPicker open={tgOpen} chat={isGroup ? { group_id: Number(chat.id) } : { user_id: Number(chat.id) }} onClose={() => setTgOpen(false)}
        onStarted={(s) => { setTgOpen(false); onTogetherStarted?.(s) }} />
    </div>
  )
}

function Thread({ chat }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const { refresh } = useSocialCounts()
  const [state, setState] = useState({ loading: true })
  const [msgs, setMsgs] = useState([])
  const [viewer, setViewer] = useState(null)
  const [info, setInfo] = useState(false)
  const scroller = useRef(null)
  const stick = useRef(true)
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0
  const isGroup = chat.type === 'group'
  const base = isGroup ? `/api/groups/${chat.id}/messages` : `/api/messages/${chat.id}`

  const load = useCallback(async () => {
    try {
      const r = await api.get(base)
      setMsgs(r.messages)
      setState({ loading: false, ...r })
      stick.current = true
      refresh()
    } catch (e) {
      setState({ loading: false, error: e })
    }
  }, [base]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setState({ loading: true }); setMsgs([]); load() }, [load])

  // Do together cards change as people play: replace their summaries in place.
  const applyTogether = (list) => {
    if (!list?.length) return
    const byId = Object.fromEntries(list.filter(Boolean).map((x) => [x.id, x]))
    setMsgs((all) => all.map((m) => (m.kind === 'together' && m.together && byId[m.together.id] ? { ...m, together: byId[m.together.id] } : m)))
  }
  const poll = async () => {
    if (state.loading || state.error) return
    try {
      const r = await api.get(`${base}?after=${lastId}`)
      if (r.messages.length) {
        const el = scroller.current
        stick.current = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120
        setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))])
        refresh()
      }
      applyTogether(r.together_updates)
      setState((s) => ({ ...s, user: r.user, group: r.group, can_send: r.can_send, reason: r.reason, last_read_id: r.last_read_id,
        streak: r.streak, together: r.together }))
    } catch (e) {
      if (isGroup && e?.status === 404) nav('/messages') // removed from the group
    }
  }
  usePoll(poll, THREAD_POLL, [chat.id, lastId, state.loading])

  const older = async () => {
    const el = scroller.current
    const h = el?.scrollHeight || 0
    const r = await api.get(`${base}?before=${msgs[0].id}`)
    stick.current = false
    setMsgs((m) => [...r.messages, ...m])
    setState((s) => ({ ...s, has_more: r.has_more }))
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h })
  }

  const toBottom = useCallback(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [])
  useLayoutEffect(toBottom, [msgs, toBottom])
  const onScroll = () => {
    const el = scroller.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const unsend = async (m) => {
    try {
      await api.del(isGroup ? `/api/groups/${chat.id}/messages/${m.id}` : `/api/messages/item/${m.id}`)
      setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', image: null, course: null, had_course: null } : x)))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  if (state.loading) return <div className="thread"><Spinner /></div>
  if (state.error) return <div className="thread"><ErrorBox error={state.error} onRetry={load} /></div>
  const u = state.user
  const g = isGroup ? state.group : null
  const streak = isGroup ? g?.streak : state.streak
  const together = isGroup ? g?.together : state.together
  const lastMineId = [...msgs].reverse().find((m) => m.mine && m.kind !== 'system')?.id
  return (
    <div className="thread">
      <header className="thread-head">
        <Link to="/messages" className="icon-btn thread-back" aria-label={t('back')}><Icon name="left" /></Link>
        {g ? (
          <button className="thread-who as-button" onClick={() => setInfo(true)} aria-label={t('group_info')}>
            <span className="group-avatar" style={{ width: 40, height: 40 }}>{g.icon}</span>
            <span>
              <b>{g.name}</b>
              <span className="small muted">{t('n_members', { n: g.members.length })}</span>
            </span>
          </button>
        ) : (
          <Link to={`/people/${u.id}`} className="thread-who">
            <Avatar user={u} size={40} status={u.presence.status} />
            <span>
              <b>{u.display_name}</b>
              <span className={`small status-line st-${u.presence.status}`}>{statusText(u.presence, t, lang)}</span>
            </span>
          </Link>
        )}
        <ChatStreak streak={streak} />
        <ChatFireMoment scope={isGroup ? `/messages/g/${g?.id}` : `/messages/${u?.id}`} streak={streak} name={g ? g.name : u?.display_name} />
        {g && <button className="icon-btn" onClick={() => setInfo(true)} aria-label={t('group_info')} title={t('group_info')}><Icon name="settings" size={20} /></button>}
      </header>
      <div className="thread-scroll" ref={scroller} onScroll={onScroll}>
        {state.has_more && <button className="btn btn-ghost btn-small older-btn" onClick={older}>{t('older_messages')}</button>}
        {!msgs.length && <p className="thread-empty muted">{g ? t('group_say_hi') : t('say_hi', { name: u.display_name })}</p>}
        {msgs.map((m, i) => {
          const prev = msgs[i - 1]
          const showDay = !prev || new Date(prev.created_at * 1000).toDateString() !== new Date(m.created_at * 1000).toDateString()
          const showSender = !prev || showDay || prev.kind === 'system' || prev.sender?.id !== m.sender?.id
          return (
            <div key={m.id}>
              {showDay && <div className="day-sep"><span>{dayLabel(m.created_at, lang)}</span></div>}
              <Bubble m={m} lastReadId={state.last_read_id || 0} isLastMine={!isGroup && m.id === lastMineId} onUnsend={unsend} onJoined={load}
                onImage={setViewer} onMedia={toBottom} group={isGroup} showSender={showSender}
                onTogether={(s) => { applyTogether([s]); poll() }} />
            </div>
          )
        })}
      </div>
      {state.can_send ? (
        <Composer chat={chat} streak={streak} together={together && together.status === 'active' ? together : null}
          onSent={(m) => { stick.current = true; setMsgs((all) => [...all, m]) }}
          onTogetherStarted={() => { stick.current = true; poll() }} />
      ) : (
        <p className="composer-blocked small muted">{t('cannot_message_' + state.reason, { name: u?.display_name })}</p>
      )}
      <Modal open={!!viewer} onClose={() => setViewer(null)} title={t('msg_photo')} wide>
        {viewer && <img src={viewer} alt="" className="photo-full" />}
      </Modal>
      {g && <GroupInfo open={info} group={g} onClose={() => setInfo(false)} onChanged={(ng) => { setState((s) => ({ ...s, group: ng })); poll() }}
        onLeft={() => nav('/messages')} />}
    </div>
  )
}

/** Pick people for a group: friends first, then everyone else you can message. */
function PeoplePicker({ selected, onChange, exclude = [] }) {
  const { t } = useT()
  const { data, loading } = useLoad(() => api.get('/api/people'), [])
  const [q, setQ] = useState('')
  const list = (data || []).filter((p) => p.relation !== 'self' && !exclude.includes(p.id))
  const needle = q.trim().toLowerCase()
  const shown = needle ? list.filter((p) => `${p.display_name} ${p.username}`.toLowerCase().includes(needle)) : list
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="people-pick">
      <div className="search-box sm"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_people')} /></div>
      {loading && !data ? <Spinner /> : (
        <ul className="pick-list people-pick-list">
          {shown.slice(0, 80).map((p) => (
            <li key={p.id}>
              <button type="button" className={selected.includes(p.id) ? 'on' : ''} onClick={() => toggle(p.id)} aria-pressed={selected.includes(p.id)}>
                <Avatar user={p} size={32} />
                <span className="pick-title">{p.display_name}<span className="small muted"> @{p.username}</span></span>
                {p.relation === 'friend' && <span className="pill small">{t('friend')}</span>}
                <span className="pick-check">{selected.includes(p.id) && <Icon name="check" size={16} />}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const GROUP_ICONS = ['👥', '🩺', '🫀', '🧠', '💊', '📚', '🔥', '⭐', '🏥', '☄️']

function NewGroup({ open, onClose }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('👥')
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setName(''); setIcon('👥'); setPicked([]) } }, [open])
  const create = async () => {
    setBusy(true)
    try {
      const g = await api.post('/api/groups', { name, icon, user_ids: picked })
      onClose()
      nav(`/messages/g/${g.id}`)
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('new_group')}
      footer={<button className="btn btn-primary" disabled={!name.trim() || !picked.length || busy} onClick={create}>{t('create_group_n', { n: picked.length + 1 })}</button>}>
      <div className="form">
        <div className="icon-pick">
          {GROUP_ICONS.map((x) => <button key={x} type="button" className={icon === x ? 'on' : ''} onClick={() => setIcon(x)} aria-label={x}>{x}</button>)}
        </div>
        <Field label={t('group_name')}><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t('group_name_ph')} autoFocus /></Field>
        <p className="field-label">{t('add_people')} {picked.length > 0 && <span className="muted">({picked.length})</span>}</p>
        <PeoplePicker selected={picked} onChange={setPicked} />
      </div>
    </Modal>
  )
}

function GroupInfo({ open, group, onClose, onChanged, onLeft }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const { user } = useAuth()
  const [name, setName] = useState(group.name)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState([])
  useEffect(() => { if (open) { setName(group.name); setAdding(false); setPicked([]) } }, [open, group.name])
  const call = async (fn) => {
    try {
      const r = await fn()
      if (r?.id) onChanged(r)
      return r
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const leave = async () => {
    const r = await call(() => api.del(`/api/groups/${group.id}/members/${user.id}`))
    if (r) { onClose(); onLeft() }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('group_info')}>
      <div className="form group-info">
        <div className="icon-pick">
          {GROUP_ICONS.map((x) => <button key={x} type="button" className={group.icon === x ? 'on' : ''} onClick={() => call(() => api.patch(`/api/groups/${group.id}`, { icon: x }))} aria-label={x}>{x}</button>)}
        </div>
        <Field label={t('group_name')}>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== group.name && call(() => api.patch(`/api/groups/${group.id}`, { name }))} />
        </Field>
        {group.streak?.current > 0 && <p className="tg-streak-line small"><Flame size={18} days={group.streak.current} lit={group.streak.today} /> {t('chat_streak_info', { n: group.streak.current, best: group.streak.longest })} <span className={`fm-tier t-${TIERS[tierOf(group.streak.current)].key}`}>{t('tier_' + TIERS[tierOf(group.streak.current)].key)}</span></p>}
        <div className="week-head">
          <p className="field-label">{t('n_members', { n: group.members.length })}</p>
          {!adding && <button className="btn btn-ghost btn-small" onClick={() => setAdding(true)}><Icon name="plus" size={15} /> {t('add_people')}</button>}
        </div>
        {adding ? (
          <>
            <PeoplePicker selected={picked} onChange={setPicked} exclude={group.members.map((m) => m.id)} />
            <div className="row-actions">
              <button className="btn btn-primary btn-small" disabled={!picked.length} onClick={async () => { if (await call(() => api.post(`/api/groups/${group.id}/members`, { user_ids: picked }))) { setAdding(false); setPicked([]) } }}>
                {t('add_n', { n: picked.length })}
              </button>
              <button className="btn btn-ghost btn-small" onClick={() => setAdding(false)}>{t('cancel')}</button>
            </div>
          </>
        ) : (
          <ul className="manage-list group-members">
            {group.members.map((m) => (
              <li key={m.id}>
                <Avatar user={m} size={34} status={m.presence?.status} />
                <div className="manage-main">
                  <b>{m.display_name}{m.id === user.id ? ` (${t('you')})` : ''}</b>
                  <span className="small muted">@{m.username}{m.id === group.owner_id ? ` · ${t('group_owner')}` : ''}</span>
                </div>
                {group.is_owner && m.id !== user.id && (
                  <ConfirmButton className="icon-btn btn-danger" confirmText={t('group_remove_confirm', { name: m.display_name })}
                    onConfirm={() => call(() => api.del(`/api/groups/${group.id}/members/${m.id}`)).then(() => onChanged({ ...group, members: group.members.filter((x) => x.id !== m.id) }))}>
                    <Icon name="x" size={16} />
                  </ConfirmButton>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="danger-zone">
          <ConfirmButton confirmText={t('group_leave_confirm')} onConfirm={leave}>{t('group_leave')}</ConfirmButton>
        </div>
      </div>
    </Modal>
  )
}

export default function Messages() {
  const { id, gid } = useParams()
  const { t } = useT()
  const [creating, setCreating] = useState(false)
  const chat = gid ? { type: 'group', id: gid } : id ? { type: 'user', id } : null
  return (
    <div className={`page messages-page ${chat ? 'has-thread' : ''}`}>
      <aside className="convo-pane panel">
        <header className="convo-head">
          <h1>{t('nav_messages')}</h1>
          <span className="row-actions nowrap">
            <button className="icon-btn" onClick={() => setCreating(true)} title={t('new_group')} aria-label={t('new_group')}><Icon name="users" /></button>
            <Link to="/people" className="icon-btn" title={t('new_message')} aria-label={t('new_message')}><Icon name="edit" /></Link>
          </span>
        </header>
        <ConversationList activeId={id} activeGroup={gid} />
      </aside>
      <section className="thread-pane panel">
        {chat ? <Thread key={`${chat.type}-${chat.id}`} chat={chat} /> : <Empty icon="chat" title={t('pick_conversation')}>{t('pick_conversation_hint')}</Empty>}
      </section>
      <NewGroup open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
