// Flag a card: "edit later" for people who can edit it, "report a problem" for everyone.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Modal } from './ui'
import { useSocialCounts } from './Social'

export const REASONS = ['wrong', 'outdated', 'typo', 'unclear', 'duplicate', 'other']

export function ReportDialog({ card, open, onClose, onChanged, onHidden }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const [state, setState] = useState(null)
  const [reason, setReason] = useState('wrong')
  const [note, setNote] = useState('')
  const [editNote, setEditNote] = useState('')
  const [offNote, setOffNote] = useState('')

  useEffect(() => {
    if (!open || !card) return
    setState(null)
    api.get(`/api/cards/${card.id}/reports`).then((s) => {
      setState(s)
      setReason(s.mine.report?.reason || 'wrong')
      setNote(s.mine.report?.note || '')
      setEditNote(s.mine.edit?.note || '')
      setOffNote(s.disabled?.note || '')
    }).catch((e) => toast(errorText(e), 'error'))
  }, [open, card?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, msg, hidden) => {
    try {
      await fn()
      if (hidden) onHidden?.()
      if (msg) toast(msg)
      refresh?.()
      onChanged?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  if (!open) return null
  const mine = state?.mine || {}
  return (
    <Modal open={open} onClose={onClose} title={t('flag_card')}>
      {!state ? <p className="muted">…</p> : (
        <div className="form report-dialog">
          <section className="report-sec turn-off">
            <h3><Icon name="eyeoff" size={17} /> {t('turn_off_card')}</h3>
            <div className="turn-off-row">
              <div>
                <b>{t('hide_for_me')}</b>
                <p className="small muted">{state.hidden ? t('hidden_for_me_on') : t('hide_for_me_hint')}</p>
              </div>
              <button className={`btn btn-small ${state.hidden ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => run(() => api.post(`/api/cards/${card.id}/suspend`, { value: !state.hidden }), state.hidden ? t('card_shown_again') : t('card_hidden_for_me'), !state.hidden)}>
                {state.hidden ? t('show_again') : t('hide')}
              </button>
            </div>
            {state.can_edit && (
              <div className="turn-off-row everyone">
                <div>
                  <b>{t('off_for_everyone')}</b>
                  <p className="small muted">{state.disabled ? t('off_by', { name: state.disabled.by_name || '—' }) : t('off_for_everyone_hint')}</p>
                  {!state.disabled && <input value={offNote} onChange={(e) => setOffNote(e.target.value)} placeholder={t('off_note_ph')} maxLength={300} />}
                  {state.disabled?.note && <p className="small fix-note">{state.disabled.note}</p>}
                </div>
                <button className={`btn btn-small ${state.disabled ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => run(() => api.post(`/api/cards/${card.id}/disable`, { value: !state.disabled, note: offNote }), state.disabled ? t('card_back_on') : t('card_off_everyone'), !state.disabled)}>
                  {state.disabled ? t('turn_back_on') : t('turn_off')}
                </button>
              </div>
            )}
          </section>
          {state.can_edit && (
            <section className="report-sec">
              <h3>{t('edit_later')}</h3>
              <p className="small muted">{t('edit_later_hint')}</p>
              <input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder={t('edit_later_ph')} maxLength={300} />
              <div className="row-actions">
                <button className="btn btn-small btn-primary" onClick={() => run(() => api.post(`/api/cards/${card.id}/report`, { kind: 'edit', reason: 'other', note: editNote }), t('flagged_edit_later'))}>
                  <Icon name="flag" size={16} /> {mine.edit ? t('update') : t('flag_edit_later')}
                </button>
                {mine.edit && <button className="btn btn-small btn-ghost" onClick={() => run(() => api.del(`/api/cards/${card.id}/report?kind=edit`), t('flag_removed'))}>{t('remove_flag')}</button>}
              </div>
            </section>
          )}
          <section className="report-sec">
            <h3>{t('report_problem')}</h3>
            <p className="small muted">{state.can_edit ? t('report_hint_editor') : t('report_hint')}</p>
            <div className="chip-row">
              {REASONS.map((r) => (
                <button key={r} type="button" className={`chip ${reason === r ? 'chip-active' : ''}`} onClick={() => setReason(r)}>{t('reason_' + r)}</button>
              ))}
            </div>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('report_note_ph')} maxLength={1000} />
            <div className="row-actions">
              <button className="btn btn-small btn-primary" onClick={() => run(() => api.post(`/api/cards/${card.id}/report`, { kind: 'report', reason, note }), t('report_sent'))}>
                {mine.report ? t('update_report') : t('send_report')}
              </button>
              {mine.report && <button className="btn btn-small btn-ghost" onClick={() => run(() => api.del(`/api/cards/${card.id}/report?kind=report`), t('report_withdrawn'))}>{t('withdraw_report')}</button>}
            </div>
          </section>
          {state.can_edit && state.open?.length > 0 && (
            <section className="report-sec">
              <h3>{t('open_reports_n', { n: state.open.length })}</h3>
              <ul className="report-list">
                {state.open.map((r) => (
                  <li key={r.id}><b>{r.kind === 'edit' ? t('edit_later') : t('reason_' + r.reason)}</b>{r.note && <> · {r.note}</>} <span className="muted small">· {r.by_name}</span></li>
                ))}
              </ul>
              <div className="row-actions">
                <button className="btn btn-small btn-ghost" onClick={() => run(() => api.post(`/api/cards/${card.id}/reports/resolve`, { status: 'resolved' }), t('marked_fixed'))}><Icon name="check" size={16} /> {t('mark_fixed')}</button>
                <Link className="btn btn-small btn-ghost" to="/fix" onClick={onClose}>{t('nav_fix')}</Link>
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}

/** Flag a quiz question: "edit later" for people who can edit the quiz, "report a problem" for everyone. */
export function QuestionReportDialog({ question, open, onClose }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const [state, setState] = useState(null)
  const [reason, setReason] = useState('wrong')
  const [note, setNote] = useState('')
  const [editNote, setEditNote] = useState('')
  useEffect(() => {
    if (!open || !question) return
    setState(null)
    api.get(`/api/questions/${question.id}/reports`).then((s) => {
      setState(s)
      setReason(s.mine.report?.reason || 'wrong')
      setNote(s.mine.report?.note || '')
      setEditNote(s.mine.edit?.note || '')
    }).catch((e) => toast(errorText(e), 'error'))
  }, [open, question?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn, msg) => {
    try {
      await fn()
      if (msg) toast(msg)
      refresh?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  if (!open) return null
  const mine = state?.mine || {}
  const base = `/api/questions/${question.id}`
  return (
    <Modal open={open} onClose={onClose} title={t('flag_question')}>
      {!state ? <p className="muted">…</p> : (
        <div className="form report-dialog">
          {state.can_edit && (
            <section className="report-sec">
              <h3>{t('edit_later')}</h3>
              <p className="small muted">{t('edit_later_hint_q')}</p>
              <input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder={t('edit_later_ph')} maxLength={300} />
              <div className="row-actions">
                <button className="btn btn-small btn-primary" onClick={() => run(() => api.post(`${base}/report`, { kind: 'edit', reason: 'other', note: editNote }), t('flagged_edit_later'))}>
                  <Icon name="flag" size={16} /> {mine.edit ? t('update') : t('flag_edit_later')}
                </button>
                {mine.edit && <button className="btn btn-small btn-ghost" onClick={() => run(() => api.del(`${base}/report?kind=edit`), t('flag_removed'))}>{t('remove_flag')}</button>}
                <Link className="btn btn-small btn-ghost" to={`/questions/${question.id}/edit`} target="_blank" rel="noreferrer"><Icon name="edit" size={16} /> {t('edit_question')}</Link>
              </div>
            </section>
          )}
          <section className="report-sec">
            <h3>{t('report_problem')}</h3>
            <p className="small muted">{state.can_edit ? t('report_hint_editor') : t('report_hint_q')}</p>
            <div className="chip-row">
              {REASONS.map((r) => (
                <button key={r} type="button" className={`chip ${reason === r ? 'chip-active' : ''}`} onClick={() => setReason(r)}>{t('reason_' + r)}</button>
              ))}
            </div>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('report_note_ph')} maxLength={1000} />
            <div className="row-actions">
              <button className="btn btn-small btn-primary" onClick={() => run(() => api.post(`${base}/report`, { kind: 'report', reason, note }), t('report_sent'))}>
                {mine.report ? t('update_report') : t('send_report')}
              </button>
              {mine.report && <button className="btn btn-small btn-ghost" onClick={() => run(() => api.del(`${base}/report?kind=report`), t('report_withdrawn'))}>{t('withdraw_report')}</button>}
            </div>
          </section>
          {state.can_edit && state.open?.length > 0 && (
            <section className="report-sec">
              <h3>{t('open_reports_n', { n: state.open.length })}</h3>
              <ul className="report-list">
                {state.open.map((r) => (
                  <li key={r.id}><b>{r.kind === 'edit' ? t('edit_later') : t('reason_' + r.reason)}</b>{r.note && <> · {r.note}</>} <span className="muted small">· {r.by_name}</span></li>
                ))}
              </ul>
              <div className="row-actions">
                <button className="btn btn-small btn-ghost" onClick={() => run(() => api.post(`${base}/reports/resolve`, { status: 'resolved' }), t('marked_fixed'))}><Icon name="check" size={16} /> {t('mark_fixed')}</button>
                <Link className="btn btn-small btn-ghost" to="/fix" onClick={onClose}>{t('nav_fix')}</Link>
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}
