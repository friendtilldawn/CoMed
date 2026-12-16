// "Cards to fix": reported cards and edit-later flags in the courses you can edit.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import CardEditor from '../components/CardEditor'
import Icon from '../components/Icon'
import { useSocialCounts } from '../components/Social'
import { ConfirmButton, Empty, ErrorBox, Spinner } from '../components/ui'
import { useLoad, useT, useToast } from '../context'
import { timeAgo } from '../components/Social'

export default function FixPage() {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const { refresh } = useSocialCounts()
  const [status, setStatus] = useState('open')
  const { data, error, loading, reload } = useLoad(() => api.get(`/api/reports?status=${status}`), [status])
  const [editing, setEditing] = useState(null)

  const act = async (fn, msg) => {
    try {
      await fn()
      if (msg) toast(msg)
      reload()
      refresh?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const openEditor = async (c) => {
    try {
      setEditing(await api.get(`/api/cards/${c.card_id}`))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <div className="page narrow fix-page">
      <header className="page-head"><h1>{t('nav_fix')}</h1></header>
      <p className="muted page-sub">{t('fix_sub')}</p>
      <div className="segmented">
        <button className={status === 'open' ? 'on' : ''} onClick={() => setStatus('open')}>{t('fix_open')}</button>
        <button className={status === 'closed' ? 'on' : ''} onClick={() => setStatus('closed')}>{t('fix_closed')}</button>
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data.cards.length ? (
        <Empty icon="check" title={status === 'open' ? t('fix_empty') : t('fix_empty_closed')}>{status === 'open' ? t('fix_empty_hint') : null}</Empty>
      ) : (
        <ul className="fix-list">
          {data.cards.map((c) => (
            <li key={c.card_id} className="panel fix-card">
              <p className="small muted fix-ctx">
                {c.course_icon} {c.course_title} › {c.system_icon} {c.system_name} › <Link to={`/topics/${c.topic_id}?tab=cards`}>{c.topic_name}</Link>
              </p>
              <p className="fix-front"><b>{c.front || '—'}</b></p>
              {c.back && <p className="small fix-back">{c.back}</p>}
              <ul className="report-list">
                {c.reports.map((r) => (
                  <li key={r.id}>
                    <span className={`pill ${r.kind === 'edit' ? '' : 'pill-amber'}`}>{r.kind === 'edit' ? t('edit_later') : t('reason_' + r.reason)}</span>
                    {r.note && <span className="fix-note">{r.note}</span>}
                    <span className="small muted">{r.by_name} · {timeAgo(r.created_at, lang)}{r.status !== 'open' && ` · ${t('status_' + r.status)}`}</span>
                    {status === 'open' && (
                      <button className="link-btn small" onClick={() => act(() => api.post(`/api/reports/${r.id}/resolve`, { status: 'dismissed' }), t('dismissed'))}>{t('dismiss')}</button>
                    )}
                  </li>
                ))}
              </ul>
              {status === 'open' && (
                <div className="row-actions">
                  <button className="btn btn-small btn-ghost" onClick={() => openEditor(c)}><Icon name="edit" size={16} /> {t('edit_card')}</button>
                  <button className="btn btn-small btn-primary" onClick={() => act(() => api.post(`/api/cards/${c.card_id}/reports/resolve`, { status: 'resolved' }), t('marked_fixed'))}>
                    <Icon name="check" size={16} /> {t('mark_fixed')}
                  </button>
                  <ConfirmButton className="btn btn-small btn-ghost" confirmText={t('confirm_dismiss_all')}
                    onConfirm={() => act(() => api.post(`/api/cards/${c.card_id}/reports/resolve`, { status: 'dismissed' }), t('dismissed'))}>{t('dismiss_all')}</ConfirmButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <CardEditor open={!!editing} onClose={() => setEditing(null)} topicId={editing?.topic_id} card={editing} onSaved={() => reload()} />
    </div>
  )
}
