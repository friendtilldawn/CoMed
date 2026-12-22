import { useMemo, useState } from 'react'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import { Avatar } from './Social'
import { StageTag } from './Stage'
import { ConfirmButton, Modal, Spinner } from './ui'

/** Admins: see who's in a course, add people, remove people. */
export function CourseMembers({ course, onChanged }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const members = useLoad(() => api.get(`/api/courses/${course.id}/members`), [course.id])
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const list = members.data || []
  const shown = list.filter((m) => !q.trim() || `${m.display_name} ${m.username}`.toLowerCase().includes(q.trim().toLowerCase()))

  const remove = async (m) => {
    try {
      await api.del(`/api/courses/${course.id}/members/${m.id}`)
      members.reload()
      onChanged?.()
      toast(t('member_removed', { name: m.display_name }))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <div className="members stack-sm">
      <div className="members-head">
        <b>{t('members_n', { n: list.length })}</b>
        <button className="btn btn-small btn-primary" onClick={() => setAdding(true)}><Icon name="userplus" size={16} /> {t('add_people')}</button>
      </div>
      {list.length > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_people')} aria-label={t('search_people')} />}
      {members.loading && !members.data ? <Spinner /> : (
        <ul className="member-list">
          {shown.map((m) => (
            <li key={m.id}>
              <Avatar user={m} size={34} />
              <span className="member-name"><b>{m.display_name}</b> <StageTag stage={m.stage} /><span className="small muted">@{m.username}</span></span>
              {m.is_owner ? <span className="pill">{t('owner')}</span> : (
                <ConfirmButton className="icon-btn btn-danger" confirmText={t('confirm_remove_member', { name: m.display_name })} onConfirm={() => remove(m)}>
                  <Icon name="x" size={18} />
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">{course.join_policy === 'open' && course.visibility !== 'private' ? t('remove_member_open_hint') : t('remove_member_hint')}</p>
      <AddPeople open={adding} course={course} memberIds={list.map((m) => m.id)} onClose={() => setAdding(false)}
        onAdded={() => { members.reload(); onChanged?.() }} />
    </div>
  )
}

function AddPeople({ open, course, memberIds, onClose, onAdded }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const users = useLoad(() => (open ? api.get(`/api/courses/${course.id}/member-candidates`) : Promise.resolve(null)), [open])
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const candidates = useMemo(() => (users.data || [])
    .filter((u) => !memberIds.includes(u.id))
    .filter((u) => !q.trim() || `${u.display_name || ''} ${u.username} ${u.email || ''}`.toLowerCase().includes(q.trim().toLowerCase())), [users.data, memberIds, q])
  const toggle = (id) => setPicked((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })
  const add = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/api/courses/${course.id}/members`, { user_ids: [...picked] })
      toast(t('members_added', { n: r.added }))
      setPicked(new Set())
      setQ('')
      onAdded?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={`${t('add_people')} · ${course.title}`}
      footer={<button className="btn btn-primary" disabled={!picked.size || busy} onClick={add}>{picked.size ? t('add_n_people', { n: picked.size }) : t('add_people')}</button>}>
      <div className="stack-sm">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_people')} aria-label={t('search_people')} />
        {users.loading && !users.data ? <Spinner /> : candidates.length === 0 ? <p className="small muted">{t('everyone_is_in')}</p> : (
          <ul className="member-list pick">
            {candidates.map((u) => (
              <li key={u.id}>
                <label>
                  <input type="checkbox" checked={picked.has(u.id)} onChange={() => toggle(u.id)} />
                  <span className="member-name"><b>{u.display_name || u.username}</b> <StageTag stage={u.stage} /><span className="small muted">@{u.username}</span></span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

export function MembersModal({ course, onClose, onChanged }) {
  const { t } = useT()
  return (
    <Modal open={!!course} onClose={onClose} title={course ? `${course.icon || ''} ${t('members_title')} · ${course.title}` : ''}>
      {course && <CourseMembers course={course} onChanged={onChanged} />}
    </Modal>
  )
}
