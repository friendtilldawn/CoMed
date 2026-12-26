// Courses behind a join code: people can look around (topics, roadmaps, how much material there is),
// and anything that opens real content asks for the code first.
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Field, Modal } from './ui'
import { renderMarkdown } from '../render'

export function UnlockModal({ open, course, onClose, onJoined }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(false)
  const [opened, setOpened] = useState(false)
  const [err, setErr] = useState('')
  if (!course) return null
  const closed = course.join_policy === 'closed'
  const submit = async (e) => {
    e.preventDefault()
    if (!code.trim() || busy) return
    setBusy(true)
    setErr('')
    try {
      await api.post(`/api/courses/${course.id}/join`, { code })
      await api.post(`/api/courses/${course.id}/activate`)
      setOpened(true)
      toast(t('joined_course', { name: course.title }))
      setTimeout(() => { setOpened(false); setCode(''); onJoined?.() }, 650)
    } catch (err) {
      setShake(true)
      setTimeout(() => setShake(false), 450)
      setErr(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="">
      <form className="unlock" onSubmit={submit}>
        <div className={`unlock-lock ${shake ? 'shake' : ''} ${opened ? 'open' : ''}`} aria-hidden="true">
          <Icon name={opened ? 'unlock' : 'lock'} size={34} stroke={2.2} />
        </div>
        <p className="unlock-course"><span>{course.icon}</span> {course.title}</p>
        <h2>{closed ? t('unlock_closed_title') : t('unlock_title')}</h2>
        <p className="muted small">{closed ? t('join_closed_msg') : t('unlock_hint')}</p>
        {!closed && course.buy_url && (
          <div className="unlock-buy">
            {course.price_text && <span className="price-tag">{course.price_text}</span>}
            <a className="btn btn-ghost unlock-btn" href={course.buy_url} target="_blank" rel="noopener noreferrer"><Icon name="ticket" size={18} /> {course.buy_label || t('buy_access')}</a>
            <span className="small muted">{t('already_have_code')}</span>
          </div>
        )}
        {!closed && (
          <>
            <input autoFocus value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr('') }} placeholder="ABCD-2345"
              autoComplete="off" autoCapitalize="characters" maxLength={14} aria-label={t('join_code_label')} className={`unlock-input ${err ? 'bad' : ''}`} aria-invalid={!!err} />
            {err && <p className="unlock-err small" role="alert">{err}</p>}
            <button className="btn btn-primary btn-lg unlock-btn" disabled={!code.trim() || busy}>
              <Icon name="unlock" size={18} /> {t('unlock_course')}
            </button>
          </>
        )}
        <button type="button" className="link-btn small" onClick={onClose}>{t('keep_looking')}</button>
      </form>
    </Modal>
  )
}

/** The bar at the top of a previewed course or topic. */
/** "Free to try: 3 subtopics and 1 quiz topic. Unlock the course for the rest." */
function freeLine(t, f) {
  const n = (key, x) => t(x === 1 ? key + '_one' : key, { n: x })
  const parts = [f.subtopics && n('n_subtopics_free', f.subtopics), f.quiz && n('n_quiz_free', f.quiz)].filter(Boolean)
  return t('free_course_hint', { what: parts.join(t('and_word')) })
}

/** free: null (all locked) | 'topic' / 'subtopic' / 'quiz' (this item is free to try) | 'some' (parts of this page are). */
export function PreviewBanner({ course, onUnlock, free = null }) {
  const { t } = useT()
  return (
    <div className={`preview-banner ${free ? 'is-free' : ''}`} role="note">
      <span className="preview-banner-lock"><Icon name={free ? 'gift' : 'lock'} size={18} /></span>
      <span className="preview-banner-text">
        <b>{free && free !== 'some' ? t('free_preview_title') : t('preview_title')}</b>
        <span className="small">{free === 'some' ? (course.free ? freeLine(t, course.free) : t('free_some_hint')) : free ? t('free_item_hint_' + free) : course.join_policy === 'closed' ? t('preview_hint_closed') : t('preview_hint')}</span>
      </span>
      {course.join_policy !== 'closed' && (
        <span className="preview-banner-actions">
          {course.buy_url && <a className="btn btn-ghost btn-small" href={course.buy_url} target="_blank" rel="noopener noreferrer"><Icon name="ticket" size={16} /> {course.price_text || course.buy_label || t('buy_access')}</a>}
          <button className="btn btn-primary btn-small" onClick={onUnlock}><Icon name="unlock" size={16} /> {t('unlock_course')}</button>
        </span>
      )}
    </div>
  )
}

/** Notes / guidelines / videos you can't open yet: how many there are, behind frosted glass. */
export function LockedMaterials({ kind, count, onUnlock }) {
  const { t } = useT()
  const rows = Math.max(3, Math.min(5, count || 3))
  return (
    <div className="locked-materials">
      <div className="locked-ghosts" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="ghost-row">
            <span className="ghost-icon" />
            <span className="ghost-lines"><span style={{ width: `${55 + ((i * 17) % 35)}%` }} /><span style={{ width: `${30 + ((i * 23) % 30)}%` }} /></span>
          </div>
        ))}
      </div>
      <div className="locked-over">
        <span className="locked-over-lock"><Icon name="lock" size={26} stroke={2.2} /></span>
        <b>{count === 1 ? t('locked_one_' + kind) : count ? t('locked_count_' + kind, { n: count }) : t('locked_none_' + kind)}</b>
        <span className="small muted">{t('locked_materials_hint')}</span>
        <button className="btn btn-primary" onClick={onUnlock}><Icon name="unlock" size={18} /> {t('unlock_course')}</button>
      </div>
    </div>
  )
}

/** Top of a previewed course: what's inside, the price, and where to buy a code. */
export function SalesCard({ course, onUnlock }) {
  const { t } = useT()
  const pitch = course.sales_pitch ? renderMarkdown(course.sales_pitch).html : ''
  const counts = [
    [course.systems_count, t('systems_lc')], [course.topics_count, t('subtopics_lc')], [course.cards_count, t('cards')],
    [course.quiz_questions, t('questions_lc')], [course.materials?.notes, t('notes_lc')], [course.materials?.guidelines, t('guidelines_lc')],
  ].filter(([n]) => n)
  if (!pitch && !course.buy_url && !course.price_text) return null
  return (
    <section className="panel sales-card">
      <div className="sales-head">
        <div>
          <p className="small muted">{t('whats_inside')}</p>
          <div className="sales-counts">{counts.map(([n, l]) => <span key={l}><b>{n.toLocaleString()}</b> {l}</span>)}</div>
        </div>
        {course.price_text && <span className="price-tag big">{course.price_text}</span>}
      </div>
      {pitch && <div className="prose sales-pitch" dangerouslySetInnerHTML={{ __html: pitch }} />}
      {course.join_policy !== 'closed' && (
        <div className="row-actions">
          {course.buy_url && <a className="btn btn-primary" href={course.buy_url} target="_blank" rel="noopener noreferrer"><Icon name="ticket" size={18} /> {course.buy_label || t('buy_access')}</a>}
          <button className={`btn ${course.buy_url ? 'btn-ghost' : 'btn-primary'}`} onClick={onUnlock}><Icon name="unlock" size={18} /> {t('have_a_code_btn')}</button>
        </div>
      )}
    </section>
  )
}

/** Course settings (owner / admin): price, buy link and "what's inside" for people previewing. */
export function SalesSettings({ course, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState({})
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setF({ price_text: course.price_text || '', buy_url: course.buy_url || '', buy_label: course.buy_label || '', sales_pitch: course.sales_pitch || '' })
  }, [course.id, course.price_text, course.buy_url, course.buy_label, course.sales_pitch])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    try {
      await api.patch(`/api/courses/${course.id}`, f)
      toast(t('saved'))
      onSaved?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <details className="sales-settings" open={open || !!course.buy_url} onToggle={(e) => setOpen(e.target.open)}>
      <summary><Icon name="ticket" size={18} /> {t('selling_title')}</summary>
      <p className="small muted">{t('selling_hint')}</p>
      <div className="form">
        <div className="form-row">
          <Field label={t('price_text')}><input value={f.price_text || ''} onChange={set('price_text')} maxLength={60} placeholder="Rp 99.000" /></Field>
          <Field label={t('buy_label')}><input value={f.buy_label || ''} onChange={set('buy_label')} maxLength={40} placeholder={t('buy_access')} /></Field>
        </div>
        <Field label={t('buy_url')} hint={t('buy_url_hint')}><input value={f.buy_url || ''} onChange={set('buy_url')} maxLength={600} placeholder="https://… / 0812…" /></Field>
        <Field label={t('sales_pitch')} hint={t('sales_pitch_hint')}><textarea rows={5} value={f.sales_pitch || ''} onChange={set('sales_pitch')} maxLength={4000} placeholder={t('sales_pitch_ph')} /></Field>
        <div className="row-actions"><button className="btn btn-primary btn-small" onClick={save}>{t('save')}</button></div>
      </div>
    </details>
  )
}
