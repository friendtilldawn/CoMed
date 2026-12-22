import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Bar, Empty, Field, Modal } from '../components/ui'
import { useT, useToast } from '../context'
import { systemName } from '../util'
import { Avatar } from '../components/Social'

export function SystemForm({ open, onClose, system, onSaved, courseId }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState(null)
  const init = system || { name: '', name_en: '', icon: '📘', color: '#0E6B66', description: '' }
  const v = f || init
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const close = () => {
    setF(null)
    onClose()
  }
  const save = async () => {
    try {
      if (system?.id) await api.patch(`/api/systems/${system.id}`, v)
      else await api.post('/api/systems', { ...v, course_id: courseId })
      toast(t('saved'))
      onSaved?.()
      close()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Modal open={open} onClose={close} title={system?.id ? t('edit_system') : t('add_system')}
      footer={<button className="btn btn-primary" disabled={!v.name?.trim()} onClick={save}>{t('save')}</button>}>
      <div className="form">
        <div className="form-row">
          <Field label={t('icon')}>
            <input value={v.icon || ''} onChange={set('icon')} maxLength={4} className="emoji-input" />
          </Field>
          <Field label={t('color')}>
            <input type="color" value={v.color || '#0E6B66'} onChange={set('color')} />
          </Field>
        </div>
        <Field label={t('name_id')}>
          <input value={v.name} onChange={set('name')} placeholder="Kardiologi" autoFocus />
        </Field>
        <Field label={t('name_en')}>
          <input value={v.name_en || ''} onChange={set('name_en')} placeholder="Cardiology" />
        </Field>
        <Field label={t('description')}>
          <textarea rows={2} value={v.description || ''} onChange={set('description')} />
        </Field>
      </div>
    </Modal>
  )
}

function TopicFaces({ people }) {
  const { t } = useT()
  if (!people?.length) return null
  const shown = people.slice(0, 3)
  return (
    <span className="topic-faces" title={t('studying_here', { names: people.slice(0, 5).map((p) => p.display_name).join(', ') })}>
      {shown.map((p) => <Avatar key={p.id} user={p} size={22} />)}
      {people.length > 3 && <span className="topic-faces-more">+{people.length - 3}</span>}
    </span>
  )
}

export default function SystemList({ course, systems, onChanged, where }) {
  const { t, lang } = useT()
  const [adding, setAdding] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [list, setList] = useState(systems)
  if (list !== systems && !editMode) setList(systems)

  const move = async (i, dir) => {
    const l = [...list]
    const j = i + dir
    if (j < 0 || j >= l.length) return
    ;[l[i], l[j]] = [l[j], l[i]]
    setList(l)
    await api.post('/api/systems/reorder', { ids: l.map((s) => s.id) })
  }

  const ordered = editMode ? list : [...list.filter((s) => s.stats.total > 0), ...list.filter((s) => s.stats.total === 0)]

  return (
    <div className="stack">
      {course.can_edit && (
        <div className="section-actions">
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> {t('add_system')}
          </button>
          {list.length > 1 && (
            <button className={`btn btn-ghost ${editMode ? 'on' : ''}`} onClick={() => { setEditMode((e) => !e); if (editMode) onChanged?.() }}>
              <Icon name="edit" size={18} /> {editMode ? t('done') : t('arrange')}
            </button>
          )}
          <Link className="btn btn-ghost" to={`/import?course_id=${course.id}`}>
            <Icon name="upload" size={18} /> {t('import_apkg')}
          </Link>
        </div>
      )}
      {list.length === 0 ? (
        <Empty icon="grid" title={t('no_systems')}>{course.can_edit ? t('no_systems_hint') : ''}</Empty>
      ) : (
        <ul className="system-list">
          {ordered.map((s, i) => {
            const st = s.stats
            const prog = st.total ? st.learned / st.total : 0
            return (
              <li key={s.id} className="system-row" style={{ '--sys-color': s.color }}>
                <Link to={`/systems/${s.id}`} className="system-link">
                  <span className="system-icon">{s.icon}{course.locked && <span className="system-lock" aria-label={t('locked_chip')}><Icon name="lock" size={12} stroke={2.6} /></span>}</span>
                  <div className="system-body">
                    <div className="system-title">
                      <h3>{systemName(s, lang)}</h3>
                      {st.due > 0 && <span className="pill pill-amber">{st.due} {t('due_short')}</span>}
                      {!editMode && <TopicFaces people={where?.[String(s.id)]} />}
                    </div>
                    <span className="muted small">
                      {s.topic_count} {t('topics')} · {st.total} {t('cards')}
                      {s.topics_completed > 0 && ` · ${s.topics_completed} ${t('completed').toLowerCase()}`}
                    </span>
                    {st.total > 0 && !course.locked && <Bar value={prog} color={s.color} label={t('learned')} />}
                  </div>
                </Link>
                {editMode && (
                  <div className="reorder">
                    <button className="icon-btn" onClick={() => move(i, -1)} aria-label="Up">▲</button>
                    <button className="icon-btn" onClick={() => move(i, 1)} aria-label="Down">▼</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <SystemForm open={adding} onClose={() => setAdding(false)} onSaved={onChanged} courseId={course.id} />
    </div>
  )
}
