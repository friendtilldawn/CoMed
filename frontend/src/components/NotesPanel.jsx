import { Link } from 'react-router-dom'
import { useT } from '../context'
import Icon from './Icon'
import { Empty } from './ui'

export default function NotesPanel({ notes, scope, canEdit, compactEmpty = false }) {
  const { t, lang } = useT()
  const q = new URLSearchParams()
  if (scope.topic_id) q.set('topic_id', scope.topic_id)
  else if (scope.system_id) q.set('system_id', scope.system_id)
  else q.set('course_id', scope.course_id)
  const hasSummary = notes.some((n) => n.kind === 'summary')
  const hasFull = notes.some((n) => n.kind === 'full')
  return (
    <div className="stack">
      {notes.length === 0 && compactEmpty ? (
        canEdit && (
          <div className="row-actions">
            <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={16} /> {t('new_full_note')}</Link>
            <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=summary`}><Icon name="plus" size={16} /> {t('new_summary')}</Link>
          </div>
        )
      ) : notes.length === 0 ? (
        <Empty icon="book" title={t('no_notes')} action={canEdit && (
          <div className="row-actions center">
            <Link className="btn btn-primary" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={18} /> {t('new_full_note')}</Link>
            <Link className="btn btn-ghost" to={`/notes/new?${q}&kind=summary`}>{t('new_summary')}</Link>
          </div>
        )}>
          {scope.topic_id ? t('no_notes_topic_hint') : scope.system_id ? t('no_notes_system_hint') : t('no_notes_course_hint')}
        </Empty>
      ) : (
        <>
          <ul className="note-list">
            {notes.map((n) => (
              <li key={n.id}>
                <Link to={`/notes/${n.id}`} className={`note-row note-${n.kind}`}>
                  <span className="note-kind">{t('note_kind_' + n.kind)}</span>
                  <span className="note-title">{n.title || t('untitled')}</span>
                  <span className="muted small">
                    {n.updated_at ? new Date(n.updated_at * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB') : ''}
                    {n.length ? ` · ${Math.max(1, Math.round(n.length / 1200))} ${t('min_read')}` : ''}
                  </span>
                  <Icon name="right" size={18} />
                </Link>
              </li>
            ))}
          </ul>
          {canEdit && (
            <div className="row-actions">
              {!hasFull && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={16} /> {t('new_full_note')}</Link>}
              {!hasSummary && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=summary`}><Icon name="plus" size={16} /> {t('new_summary')}</Link>}
              {hasFull && hasSummary && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other`}><Icon name="plus" size={16} /> {t('new_note')}</Link>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
