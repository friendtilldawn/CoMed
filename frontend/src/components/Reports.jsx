// Flag a card: "edit later" for people who can edit it, "report a problem" for everyone.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Modal } from './ui'
import { useSocialCounts } from './Social'

export const REASONS = ['wrong', 'outdated', 'typo', 'unclear', 'duplicate', 'other']

export function ReportDialog({ card, open, onClose, onChanged }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const [state, setState] = useState(null)
  const [reason, setReason] = useState('wrong')
  const [note, setNote] = useState('')
  const [editNote, setEditNote] = useState('')

  useEffect(() => {
    if (!open || !card) return
    setState(null)
    api.get(`/api/cards/${card.id}/reports`).then((s) => {
      setState(s)
      setReason(s.mine.report?.reason || 'wrong')
      setNote(s.mine.report?.note || '')
      setEditNote(s.mine.edit?.note || '')
    }).catch((e) => toast(errorText(e), 'error'))
  }, [open, card?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, msg) => {
    try {
      await fn()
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
