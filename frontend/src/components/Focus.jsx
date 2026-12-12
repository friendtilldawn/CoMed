// Focus: the courses (or a package of courses) someone is concentrating on right now.
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth, useT, useToast } from '../context'
import Icon from './Icon'
import { Modal, Spinner } from './ui'

export function useFocusSetter() {
  const { user, setUser } = useAuth()
  return (r) => setUser({ ...user, settings: { ...user.settings, focus_course_ids: r.focus_course_ids, focus_bundle_id: r.focus_bundle_id } })
}

/** Pick courses to focus on, or a whole package. Order of picking = order on Home. */
export function FocusPicker({ open, onClose, onSaved }) {
  const { t, errorText } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const applyFocus = useFocusSetter()
  const [courses, setCourses] = useState(null)
  const [bundles, setBundles] = useState([])
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setPicked(user.settings?.focus_course_ids || [])
    Promise.all([api.get('/api/courses'), api.get('/api/courses/discover?q='), api.get('/api/bundles')]).then(([mine, disc, b]) => {
      const all = [...mine]
      for (const c of [...(disc.featured || []), ...(disc.community || [])]) if (!all.some((x) => x.id === c.id)) all.push(c)
      setCourses(all)
      setBundles(b)
    }).catch((e) => toast(errorText(e), 'error'))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const save = async (ids) => {
    setBusy(true)
    try {
      const r = ids.length ? await api.put('/api/focus', { course_ids: ids }) : await api.del('/api/focus')
      applyFocus(r)
      onSaved?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const useBundle = async (b) => {
    setBusy(true)
    try {
      applyFocus(await api.post(`/api/bundles/${b.id}/focus`))
      toast(t('focus_bundle_set', { name: b.title }))
      onSaved?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('focus_title')}
      footer={<>
        {picked.length > 0 && <button className="btn btn-ghost" disabled={busy} onClick={() => save([])}>{t('clear_focus')}</button>}
        <button className="btn btn-primary" disabled={busy} onClick={() => save(picked)}>{t('save')}</button>
      </>}>
      <p className="small muted">{t('focus_hint')}</p>
      {bundles.length > 0 && (
        <div className="focus-bundles">
          <span className="field-label">{t('use_a_package')}</span>
          <div className="focus-bundle-row">
            {bundles.map((b) => (
              <button key={b.id} className={`bundle-chip ${b.focused ? 'on' : ''}`} disabled={busy} onClick={() => useBundle(b)}>
                <span>{b.icon}</span> {b.title} <span className="small muted">{b.courses.length}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <span className="field-label">{t('or_pick_courses')}</span>
      {!courses ? <Spinner /> : (
        <ul className="focus-list">
          {courses.map((c) => {
            const n = picked.indexOf(c.id)
            return (
              <li key={c.id}>
                <button className={`focus-item ${n >= 0 ? 'on' : ''}`} onClick={() => toggle(c.id)} aria-pressed={n >= 0}>
                  <span className="focus-num">{n >= 0 ? n + 1 : ''}</span>
                  <span className="focus-icon" style={{ background: c.color || 'var(--brand-soft)' }}>{c.icon}</span>
                  <span className="focus-text"><b>{c.title}</b>
                    <span className="small muted">{c.systems_count ?? ''} {t('systems_lc')}{c.joined === false ? ` · ${t('not_joined')}` : ''}</span>
                  </span>
                  {n >= 0 && <Icon name="check" size={18} />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Modal>
  )
}
