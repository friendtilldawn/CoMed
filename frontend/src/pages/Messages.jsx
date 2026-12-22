// Direct messages: conversation list + thread. Text, photos and course invites. Polls while open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Avatar, resizeImage, statusText, timeAgo, useSocialCounts } from '../components/Social'
import { Empty, ErrorBox, Modal, Spinner } from '../components/ui'
import { useLoad, useT, useToast } from '../context'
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

function preview(m, t) {
  if (!m) return ''
  if (m.deleted) return t('msg_unsent')
  const who = m.mine ? `${t('you')}: ` : ''
  if (m.body) return who + m.body
  if (m.image) return who + t('msg_photo')
  if (m.course || m.had_course) return who + t('msg_course_invite')
  return ''
}

function ConversationList({ activeId }) {
  const { t, lang } = useT()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/messages'), [])
  usePoll(reload, LIST_POLL, [])
  useEffect(() => { reload() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (!data.length) {
    return <Empty icon="chat" title={t('no_conversations')} action={<Link className="btn btn-ghost" to="/people">{t('find_people')}</Link>} />
  }
  return (
    <ul className="convo-list">
      {data.map((c) => (
        <li key={c.user.id}>
          <Link to={`/messages/${c.user.id}`} className={`convo ${String(c.user.id) === String(activeId) ? 'active' : ''} ${c.unread ? 'unread' : ''}`}>
            <Avatar user={c.user} size={46} status={c.user.presence.status} />
            <span className="convo-main">
              <span className="convo-top">
                <b>{c.user.display_name}</b>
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

function Bubble({ m, lastReadId, isLastMine, onUnsend, onJoined, onImage, onMedia }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const time = new Date(m.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <div className={`msg ${m.mine ? 'mine' : 'theirs'} ${m.deleted ? 'deleted' : ''}`}>
      <div className="msg-stack" onClick={() => m.mine && !m.deleted && setOpen((o) => !o)}>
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
      {m.mine && !m.deleted && (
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

function Composer({ uid, onSent }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [body, setBody] = useState('')
  const [image, setImage] = useState(null) // { url, preview }
  const [course, setCourse] = useState(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  const taRef = useRef(null)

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
      const m = await api.post(`/api/messages/${uid}`, { body, image: image?.url || null, course_id: course?.id || null })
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
        <button className="icon-btn" onClick={() => setPicking(true)} disabled={busy} aria-label={t('attach_course')} title={t('attach_course')}><Icon name="book" /></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickImage} />
        <textarea ref={taRef} rows={1} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} onKeyDown={onKey} placeholder={t('type_message')} aria-label={t('type_message')} />
        <button className="btn btn-primary send-btn" onClick={send} disabled={busy || !(body.trim() || image || course)} aria-label={t('send')}>
          <Icon name="send" size={18} />
        </button>
      </div>
      <CoursePicker open={picking} onClose={() => setPicking(false)} onPick={(c) => { setCourse(c); setPicking(false) }} />
    </div>
  )
}

function Thread({ uid }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const [state, setState] = useState({ loading: true })
  const [msgs, setMsgs] = useState([])
  const [viewer, setViewer] = useState(null)
  const scroller = useRef(null)
  const stick = useRef(true)
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/api/messages/${uid}`)
      setMsgs(r.messages)
      setState({ loading: false, ...r })
      stick.current = true
      refresh()
    } catch (e) {
      setState({ loading: false, error: e })
    }
  }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setState({ loading: true }); setMsgs([]); load() }, [load])

  const poll = async () => {
    if (state.loading || state.error) return
    try {
      const r = await api.get(`/api/messages/${uid}?after=${lastId}`)
      if (r.messages.length) {
        const el = scroller.current
        stick.current = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120
        setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))])
        refresh()
      }
      setState((s) => ({ ...s, user: r.user, can_send: r.can_send, reason: r.reason, last_read_id: r.last_read_id }))
    } catch {}
  }
  usePoll(poll, THREAD_POLL, [uid, lastId, state.loading])

  const older = async () => {
    const el = scroller.current
    const h = el?.scrollHeight || 0
    const r = await api.get(`/api/messages/${uid}?before=${msgs[0].id}`)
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
  // Follow new messages only while the reader is at the bottom; photos that finish loading keep it there.
  const onScroll = () => {
    const el = scroller.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const unsend = async (m) => {
    try {
      await api.del(`/api/messages/item/${m.id}`)
      setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', image: null, course: null, had_course: null } : x)))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  if (state.loading) return <div className="thread"><Spinner /></div>
  if (state.error) return <div className="thread"><ErrorBox error={state.error} onRetry={load} /></div>
  const u = state.user
  const lastMineId = [...msgs].reverse().find((m) => m.mine)?.id
  return (
    <div className="thread">
      <header className="thread-head">
        <Link to="/messages" className="icon-btn thread-back" aria-label={t('back')}><Icon name="left" /></Link>
        <Link to={`/people/${u.id}`} className="thread-who">
          <Avatar user={u} size={40} status={u.presence.status} />
          <span>
            <b>{u.display_name}</b>
            <span className={`small status-line st-${u.presence.status}`}>{statusText(u.presence, t, lang)}</span>
          </span>
        </Link>
      </header>
      <div className="thread-scroll" ref={scroller} onScroll={onScroll}>
        {state.has_more && <button className="btn btn-ghost btn-small older-btn" onClick={older}>{t('older_messages')}</button>}
        {!msgs.length && <p className="thread-empty muted">{t('say_hi', { name: u.display_name })}</p>}
        {msgs.map((m, i) => {
          const showDay = !msgs[i - 1] || new Date(msgs[i - 1].created_at * 1000).toDateString() !== new Date(m.created_at * 1000).toDateString()
          return (
            <div key={m.id}>
              {showDay && <div className="day-sep"><span>{dayLabel(m.created_at, lang)}</span></div>}
              <Bubble m={m} lastReadId={state.last_read_id || 0} isLastMine={m.id === lastMineId} onUnsend={unsend} onJoined={load} onImage={setViewer} onMedia={toBottom} />
            </div>
          )
        })}
      </div>
      {state.can_send ? (
        <Composer uid={uid} onSent={(m) => { stick.current = true; setMsgs((all) => [...all, m]) }} />
      ) : (
        <p className="composer-blocked small muted">{t('cannot_message_' + state.reason, { name: u.display_name })}</p>
      )}
      <Modal open={!!viewer} onClose={() => setViewer(null)} title={t('msg_photo')} wide>
        {viewer && <img src={viewer} alt="" className="photo-full" />}
      </Modal>
    </div>
  )
}

export default function Messages() {
  const { id } = useParams()
  const { t } = useT()
  return (
    <div className={`page messages-page ${id ? 'has-thread' : ''}`}>
      <aside className="convo-pane panel">
        <header className="convo-head">
          <h1>{t('nav_messages')}</h1>
          <Link to="/people" className="icon-btn" title={t('new_message')} aria-label={t('new_message')}><Icon name="edit" /></Link>
        </header>
        <ConversationList activeId={id} />
      </aside>
      <section className="thread-pane panel">
        {id ? <Thread key={id} uid={id} /> : <Empty icon="chat" title={t('pick_conversation')}>{t('pick_conversation_hint')}</Empty>}
      </section>
    </div>
  )
}
