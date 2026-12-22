import { Link } from 'react-router-dom'
import { useT } from '../context'
import Icon from './Icon'
import { Empty } from './ui'

export default function NotesPanel({ notes, scope, canEdit, compactEmpty = false, mine = false }) {
  const { t, lang } = useT()
  const q = new URLSearchParams()
  if (scope.topic_id) q.set('topic_id', scope.topic_id)
  else if (scope.system_id) q.set('system_id', scope.system_id)
  else q.set('course_id', scope.course_id)
  if (mine) {
    return (
      <div className="stack">
        {notes.length > 0 && <NoteRows notes={notes} t={t} lang={lang} />}
        <div className="row-actions">
          <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other&private=1`}><Icon name="plus" size={16} /> {t('add_my_note')}</Link>
          <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other&pdf=1&private=1`}><Icon name="pdf" size={16} /> {t('add_my_pdf')}</Link>
        </div>
      </div>
    )
  }
  const hasSummary = notes.some((n) => n.kind === 'summary')
  const hasFull = notes.some((n) => n.kind === 'full')
  return (
    <div className="stack">
      {notes.length === 0 && compactEmpty ? (
        canEdit && (
          <div className="row-actions">
            <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={16} /> {t('new_full_note')}</Link>
            <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=summary`}><Icon name="plus" size={16} /> {t('new_summary')}</Link>
            <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other&pdf=1`}><Icon name="pdf" size={16} /> {t('add_pdf_note')}</Link>
          </div>
        )
      ) : notes.length === 0 ? (
        <Empty icon="book" title={t('no_notes')} action={canEdit && (
          <div className="row-actions center">
            <Link className="btn btn-primary" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={18} /> {t('new_full_note')}</Link>
            <Link className="btn btn-ghost" to={`/notes/new?${q}&kind=summary`}>{t('new_summary')}</Link>
            <Link className="btn btn-ghost" to={`/notes/new?${q}&kind=other&pdf=1`}><Icon name="pdf" size={18} /> {t('add_pdf_note')}</Link>
          </div>
        )}>
          {scope.topic_id ? t('no_notes_topic_hint') : scope.system_id ? t('no_notes_system_hint') : t('no_notes_course_hint')}
        </Empty>
      ) : (
        <>
          <NoteRows notes={notes} t={t} lang={lang} />
          {canEdit && (
            <div className="row-actions">
              {!hasFull && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=full`}><Icon name="plus" size={16} /> {t('new_full_note')}</Link>}
              {!hasSummary && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=summary`}><Icon name="plus" size={16} /> {t('new_summary')}</Link>}
              {hasFull && hasSummary && <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other`}><Icon name="plus" size={16} /> {t('new_note')}</Link>}
              <Link className="btn btn-ghost btn-small" to={`/notes/new?${q}&kind=other&pdf=1`}><Icon name="pdf" size={16} /> {t('add_pdf_note')}</Link>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function NoteRows({ notes, t, lang }) {
  return (
    <ul className="note-list">
      {notes.map((n) => (
        <li key={n.id}>
          <Link to={`/notes/${n.id}`} className={`note-row note-${n.kind}`}>
            <span className="note-kind">{n.private_to ? <><Icon name="lock" size={12} /> {t('mine_short')}</> : t('note_kind_' + n.kind)}</span>
            <span className="note-title">{n.file_orig && <span className="pdf-badge"><Icon name="pdf" size={14} /> PDF</span>}{n.title || t('untitled')}</span>
            <span className="muted small">
              {n.updated_at ? new Date(n.updated_at * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB') : ''}
              {n.length ? ` · ${Math.max(1, Math.round(n.length / 1200))} ${t('min_read')}` : ''}
            </span>
            <Icon name="right" size={18} />
          </Link>
        </li>
      ))}
    </ul>
  )
}
