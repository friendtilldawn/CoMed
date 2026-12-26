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
      {status === 'open' && data?.disabled?.length > 0 && (
        <section className="fix-off">
          <h2 className="section-title"><Icon name="eyeoff" size={18} /> {t('turned_off_n', { n: data.disabled.length })}</h2>
          <ul className="fix-list">
            {data.disabled.map((c) => (
              <li key={c.card_id} className="panel fix-card off">
                <p className="small muted fix-ctx">
                  {c.course_icon} {c.course_title} › {c.system_icon} {c.system_name} › <Link to={`/topics/${c.topic_id}?tab=cards`}>{c.topic_name}</Link>
                </p>
                <p className="fix-front"><b>{c.front || '—'}</b></p>
                <p className="small muted">{t('off_by', { name: c.by_name || '—' })} · {timeAgo(c.disabled_at, lang)}{c.disabled_note && <> · <span className="fix-note">{c.disabled_note}</span></>}</p>
                <div className="row-actions">
                  <button className="btn btn-small btn-ghost" onClick={() => openEditor(c)}><Icon name="edit" size={16} /> {t('edit_card')}</button>
                  <button className="btn btn-small btn-primary" onClick={() => act(() => api.post(`/api/cards/${c.card_id}/disable`, { value: false }), t('card_back_on'))}>
                    <Icon name="eye" size={16} /> {t('turn_back_on')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {error ? <ErrorBox error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data.cards.length ? (
        data.disabled?.length || data.questions?.length ? null : (
        <Empty icon="check" title={status === 'open' ? t('fix_empty') : t('fix_empty_closed')}>{status === 'open' ? t('fix_empty_hint') : null}</Empty>)
      ) : (
        <>
        {data.disabled?.length > 0 && <h2 className="section-title">{t('reported_n', { n: data.cards.length })}</h2>}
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
              {c.disabled && <p className="small muted"><Icon name="eyeoff" size={14} /> {t('turned_off')}</p>}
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
        </>
      )}
      {data?.questions?.length > 0 && (
        <section className="fix-questions">
          <h2 className="section-title"><Icon name="bolt" size={18} /> {t('questions_to_fix_n', { n: data.questions.length })}</h2>
          <ul className="fix-list">
            {data.questions.map((q) => (
              <li key={q.question_id} className="panel fix-card">
                <p className="small muted fix-ctx">{q.course_icon} {q.course_title} › {q.set_icon} {q.set_name}</p>
                <p className="fix-front"><b>{q.stem || '—'}</b></p>
                <ul className="report-list">
                  {q.reports.map((r) => (
                    <li key={r.id}>
                      <span className={`pill ${r.kind === 'edit' ? '' : 'pill-amber'}`}>{r.kind === 'edit' ? t('edit_later') : t('reason_' + r.reason)}</span>
                      {r.note && <span className="fix-note">{r.note}</span>}
                      <span className="small muted">{r.by_name} · {timeAgo(r.created_at, lang)}{r.status !== 'open' && ` · ${t('status_' + r.status)}`}</span>
                      {status === 'open' && (
                        <button className="link-btn small" onClick={() => act(() => api.post(`/api/question-reports/${r.id}/resolve`, { status: 'dismissed' }), t('dismissed'))}>{t('dismiss')}</button>
                      )}
                    </li>
                  ))}
                </ul>
                {status === 'open' && (
                  <div className="row-actions">
                    <Link className="btn btn-small btn-ghost" to={`/questions/${q.question_id}/edit`}><Icon name="edit" size={16} /> {t('edit_question')}</Link>
                    <button className="btn btn-small btn-primary" onClick={() => act(() => api.post(`/api/questions/${q.question_id}/reports/resolve`, { status: 'resolved' }), t('marked_fixed'))}>
                      <Icon name="check" size={16} /> {t('mark_fixed')}
                    </button>
                    <ConfirmButton className="btn btn-small btn-ghost" confirmText={t('confirm_dismiss_all')}
                      onConfirm={() => act(() => api.post(`/api/questions/${q.question_id}/reports/resolve`, { status: 'dismissed' }), t('dismissed'))}>{t('dismiss_all')}</ConfirmButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <CardEditor open={!!editing} onClose={() => setEditing(null)} topicId={editing?.topic_id} card={editing} onSaved={() => reload()} />
    </div>
  )
}
