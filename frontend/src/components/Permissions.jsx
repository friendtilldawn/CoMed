import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import { Avatar } from './Social'
import { StageTag, useStageTags } from './Stage'
import { Modal, Spinner } from './ui'

const ICONS = { cards: 'layers', quiz: 'bolt', notes: 'book', guidelines: 'file', videos: 'play', members: 'users', copy: 'copy' }
const key = (g) => `${g.perm}|${g.subject_type}|${g.subject}`

/**
 * Who can do what in a course. Each permission lists who has it: groups (Editors, everyone in the course),
 * role tags (e.g. Dokter Muda) and specific people. Admins, and the owner of a non-featured course, can always do everything.
 */
export function PermissionsPanel({ course, onChanged }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const data = useLoad(() => api.get(`/api/courses/${course.id}/permissions`), [course.id])
  const [grants, setGrants] = useState(null)
  const [adding, setAdding] = useState(null) // perm being added to
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (data.data) setGrants(data.data.grants) }, [data.data])

  const save = async (next) => {
    const prev = grants
    setGrants(next)
    setSaving(true)
    try {
      const r = await api.put(`/api/courses/${course.id}/permissions`, { grants: next.map(({ perm, subject_type, subject }) => ({ perm, subject_type, subject })) })
      setGrants(r.grants)
      onChanged?.()
    } catch (e) {
      setGrants(prev)
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }
  if (data.loading && !data.data) return <Spinner />
  if (!data.data || !grants) return null
  const d = data.data
  const remove = (g) => save(grants.filter((x) => key(x) !== key(g)))
  const add = (perm, items) => {
    const have = new Set(grants.map(key))
    const extra = items.map((it) => ({ perm, ...it })).filter((g) => !have.has(key(g)))
    if (extra.length) save([...grants, ...extra])
    setAdding(null)
  }

  return (
    <div className="perm-panel stack-sm">
      <p className="small muted">{d.featured ? t('perm_intro_featured') : t('perm_intro')}</p>
      <ul className="perm-list">
        {d.perms.map((p) => {
          const mine = grants.filter((g) => g.perm === p)
          return (
            <li key={p}>
              <div className="perm-head">
                <span className="perm-icon"><Icon name={ICONS[p]} size={18} /></span>
                <span className="perm-text"><b>{t('perm_' + p)}</b><span className="small muted">{t('perm_' + p + '_hint')}</span></span>
              </div>
              <div className="perm-chips">
                <span className="perm-chip fixed" title={t('perm_always_hint')}><Icon name="shield" size={13} /> {t('perm_admins')}</span>
                {mine.map((g) => (
                  <span key={key(g)} className={`perm-chip pc-${g.subject_type}`}>
                    <GrantLabel g={g} />
                    <button type="button" onClick={() => remove(g)} aria-label={t('remove')} disabled={saving}><Icon name="x" size={13} /></button>
                  </span>
                ))}
                <button type="button" className="perm-add" onClick={() => setAdding(p)} disabled={saving}><Icon name="plus" size={14} /> {t('perm_add')}</button>
              </div>
            </li>
          )
        })}
      </ul>
      <GrantPicker open={!!adding} perm={adding} course={course} stages={d.stages} taken={new Set(grants.filter((g) => g.perm === adding).map(key))}
        onClose={() => setAdding(null)} onPick={(items) => add(adding, items)} />
    </div>
  )
}

function GrantLabel({ g }) {
  const { t } = useT()
  const { find, name } = useStageTags()
  if (g.subject_type === 'group') return <><Icon name={g.subject === 'editor' ? 'edit' : 'users'} size={13} /> {t('perm_group_' + g.subject)}</>
  if (g.subject_type === 'stage') {
    const tag = find(g.subject)
    return <><Icon name="tag" size={13} /> {tag ? name(tag) : g.subject}</>
  }
  return <><Avatar user={{ id: g.user.id, display_name: g.user.name, avatar: g.user.avatar }} size={18} /> {g.user.name}</>
}

function GrantPicker({ open, perm, course, stages, taken, onClose, onPick }) {
  const { t } = useT()
  const { name } = useStageTags()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(() => new Map())
  const people = useLoad(() => (open ? api.get(`/api/courses/${course.id}/grant-people?q=${encodeURIComponent(q)}`) : Promise.resolve([])), [open, q])
  useEffect(() => { if (!open) { setPicked(new Map()); setQ('') } }, [open])
  const toggle = (it) => setPicked((m) => {
    const n = new Map(m)
    const k = `${it.subject_type}|${it.subject}`
    if (n.has(k)) n.delete(k)
    else n.set(k, it)
    return n
  })
  const row = (it, label) => {
    const k = `${it.subject_type}|${it.subject}`
    const already = taken.has(`${perm}|${k}`)
    return (
      <li key={k}>
        <label className={already ? 'dim' : ''}>
          <input type="checkbox" disabled={already} checked={already || picked.has(k)} onChange={() => toggle(it)} />
          {label}
        </label>
      </li>
    )
  }
  const list = useMemo(() => people.data || [], [people.data])
  return (
    <Modal open={open} onClose={onClose} title={perm ? `${t('perm_add_to')} · ${t('perm_' + perm)}` : ''}
      footer={<button className="btn btn-primary" disabled={!picked.size} onClick={() => onPick([...picked.values()])}>{picked.size ? t('perm_give_n', { n: picked.size }) : t('perm_add')}</button>}>
      <div className="stack-sm grant-picker">
        <h4>{t('perm_groups')}</h4>
        <ul className="member-list pick">
          {row({ subject_type: 'group', subject: 'editor' }, <span className="member-name"><b>{t('perm_group_editor')}</b><span className="small muted">{t('perm_group_editor_hint')}</span></span>)}
          {row({ subject_type: 'group', subject: 'members' }, <span className="member-name"><b>{t('perm_group_members')}</b><span className="small muted">{t('perm_group_members_hint')}</span></span>)}
        </ul>
        {stages.length > 0 && <>
          <h4>{t('perm_roles')}</h4>
          <ul className="member-list pick">
            {stages.map((s) => row({ subject_type: 'stage', subject: s.key }, <span className="member-name"><StageTag stage={s.key} /><span className="small muted">{t('perm_role_hint', { role: name(s) })}</span></span>))}
          </ul>
        </>}
        <h4>{t('perm_people')}</h4>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_people')} aria-label={t('search_people')} />
        {people.loading && !people.data ? <Spinner /> : (
          <ul className="member-list pick">
            {list.map((u) => row({ subject_type: 'user', subject: String(u.id) }, <span className="member-name"><b>{u.display_name}</b> <StageTag stage={u.stage} /><span className="small muted">@{u.username}</span></span>))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
