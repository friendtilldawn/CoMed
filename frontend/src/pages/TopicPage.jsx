import { useState } from 'react'
import { MineBox, mine as mineOf, shared as sharedOf } from '../components/Mine'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import CardManager from '../components/CardManager'
import Icon from '../components/Icon'
import NotesPanel from '../components/NotesPanel'
import { ResourceList, VideoList } from '../components/Resources'
import { BackLink, CategoryChip, ErrorBox, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { CATEGORIES, pct, systemName } from '../util'
import { TopicForm } from './SystemPage'
import { SkdiChip } from '../components/Skdi'
import { PreviewBanner, UnlockModal } from '../components/Unlock'

export default function TopicPage() {
  const { id } = useParams()
  const { t, lang } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'overview'
  const { data: topic, error, loading, reload } = useLoad(() => api.get(`/api/topics/${id}`), [id])
  const [editing, setEditing] = useState(false)
  const [unlocking, setUnlocking] = useState(false)

  if (loading && !topic) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const st = topic.stats
  const locked = topic.status === 'locked'

  const toggleRead = async () => {
    await api.post(`/api/topics/${topic.id}/notes-read`, { value: !topic.notes_read })
    reload()
  }
  const toggleComplete = async () => {
    await api.post(`/api/topics/${topic.id}/complete`, { value: !topic.completed })
    toast(topic.completed ? t('marked_incomplete') : t('marked_complete'))
    reload()
  }
  const unlock = async () => {
    await api.post(`/api/topics/${topic.id}/unlock`)
    reload()
  }

  const tabs = [
    { id: 'overview', label: t('tab_overview'), icon: 'pulse' },
    { id: 'notes', label: t('tab_notes'), icon: 'book', count: topic.notes.length },
    { id: 'cards', label: t('tab_cards'), icon: 'layers', count: st.total },
    { id: 'guidelines', label: t('tab_guidelines'), icon: 'file', count: topic.resources.length },
    { id: 'videos', label: t('tab_videos'), icon: 'play', count: topic.videos.length },
  ]
  const firstNote = topic.notes.find((n) => n.kind === 'summary') || topic.notes[0]

  return (
    <div className="page" style={{ '--sys-color': topic.system.color }}>
      <BackLink to={`/systems/${topic.system.id}`}>
        {topic.system.icon} {systemName(topic.system, lang)}
      </BackLink>
      <header className="topic-head">
        <div>
          <p className="muted small">
            {topic.unit && <>{topic.unit} · </>}
            {t('kind_topic_' + topic.kind)} <SkdiChip level={topic.skdi} />
          </p>
          <h1>{topic.name}</h1>
          {topic.name_en && <p className="muted">{topic.name_en}</p>}
        </div>
        {topic.can_edit && (
          <button className="icon-btn" onClick={() => setEditing(true)} aria-label={t('edit_topic')}>
            <Icon name="edit" />
          </button>
        )}
      </header>

      {topic.preview && <PreviewBanner course={topic.course} onUnlock={() => setUnlocking(true)} free="subtopic" />}

      {locked && (
        <div className="notice">
          <Icon name="lock" size={18} />
          <span>{t('locked_explainer')}</span>
          <button className="btn btn-small btn-ghost" onClick={unlock}>{t('unlock_anyway')}</button>
        </div>
      )}

      <ol className="steps">
        <li className={topic.notes_read ? 'done' : ''}>
          <button onClick={toggleRead} aria-pressed={topic.notes_read}>
            <span className="step-mark">{topic.notes_read ? <Icon name="check" size={16} /> : <Icon name="book" size={16} />}</span>
            <span className="step-text"><b>{t('step_read')}</b><span>{topic.notes_read ? t('done') : t('tap_when_read')}</span></span>
          </button>
        </li>
        <li className={st.total && st.new === 0 ? 'done' : ''}>
          <div>
            <span className="step-mark">{st.total && st.new === 0 ? <Icon name="check" size={16} /> : <Icon name="layers" size={16} />}</span>
            <span className="step-text"><b>{t('step_learn')}</b><span>{st.learned}/{st.total}</span></span>
          </div>
        </li>
        <li className={topic.status === 'mastered' ? 'done gold' : ''}>
          <div>
            <span className="step-mark">{topic.status === 'mastered' ? <Icon name="crown" size={16} /> : <Icon name="repeat" size={16} />}</span>
            <span className="step-text"><b>{t('step_master')}</b><span>{pct(st.mature, st.total)}% {t('mature').toLowerCase()}</span></span>
          </div>
        </li>
      </ol>

      <div className="cta-row">
        {st.new > 0 && (
          <button className="btn btn-primary" onClick={() => nav(`/study/learn?topic_id=${topic.id}`)}>
            <Icon name="book" size={18} /> {t('learn_new', { n: st.new })}
          </button>
        )}
        {st.due > 0 && (
          <button className="btn btn-amber" onClick={() => nav(`/study/review?topic_id=${topic.id}`)}>
            <Icon name="repeat" size={18} /> {t('review_n', { n: st.due })}
          </button>
        )}
        {st.learned > 0 && !topic.preview && (
          <Link className="btn btn-ghost" to={`/study/drill?topic_id=${topic.id}`}>
            <Icon name="bolt" size={18} /> {t('drill')}
          </Link>
        )}
        {firstNote && (
          <Link className="btn btn-ghost" to={`/notes/${firstNote.id}`}>
            <Icon name="book" size={18} /> {t('read_notes')}
          </Link>
        )}
      </div>

      <Tabs tabs={tabs} value={tab} onChange={(v) => setSp(v === 'overview' ? {} : { tab: v }, { replace: true })} />

      <div className="tab-panel">
        {tab === 'overview' && (
          <div className="stack">
            {st.total > 0 ? (
              <div className="cat-breakdown">
                {CATEGORIES.filter((c) => topic.categories[c]).map((c) => {
                  const x = topic.categories[c]
                  return (
                    <div key={c} className="cat-line">
                      <CategoryChip category={c} />
                      <span className="small muted">{x.total - x.new}/{x.total}</span>
                    </div>
                  )
                })}
                {topic.categories.physiology && user.settings.physiology_last && (
                  <p className="small muted">{t('physiology_last_note')}</p>
                )}
              </div>
            ) : (
              <p className="muted">{t('topic_no_cards')}</p>
            )}
            {topic.description && <p>{topic.description}</p>}
            <div className="row-actions">
              <button className="btn btn-ghost btn-small" onClick={toggleComplete}>
                <Icon name="check" size={16} /> {topic.completed ? t('mark_incomplete') : t('mark_complete')}
              </button>
            </div>
          </div>
        )}
        {tab === 'notes' && <><NotesPanel notes={sharedOf(topic.notes)} scope={{ topic_id: topic.id }} canEdit={!!topic.perms?.notes} />{!topic.preview && <MineBox kind="notes" items={mineOf(topic.notes)} scope={{ topic_id: topic.id }} />}</>}
        {tab === 'cards' && <CardManager topic={topic} onChanged={reload} canEdit={topic.can_edit} />}
        {tab === 'guidelines' && <><ResourceList items={sharedOf(topic.resources)} scope={{ topic_id: topic.id }} canEdit={!!topic.perms?.guidelines} onChanged={reload} />{!topic.preview && <MineBox kind="guidelines" items={mineOf(topic.resources)} scope={{ topic_id: topic.id }} onChanged={reload} />}</>}
        {tab === 'videos' && <><VideoList items={sharedOf(topic.videos)} scope={{ topic_id: topic.id }} canEdit={!!topic.perms?.videos} onChanged={reload} />{!topic.preview && <MineBox kind="videos" items={mineOf(topic.videos)} scope={{ topic_id: topic.id }} onChanged={reload} />}</>}
      </div>

      <nav className="prev-next">
        {topic.prev_id ? <Link to={`/topics/${topic.prev_id}`} className="btn btn-ghost"><Icon name="left" size={18} /> {t('previous')}</Link> : <span />}
        {topic.next_id && <Link to={`/topics/${topic.next_id}`} className="btn btn-ghost">{t('next')} <Icon name="right" size={18} /></Link>}
      </nav>
      <TopicForm open={editing} onClose={() => setEditing(false)} systemId={topic.system_id} topic={topic} onSaved={reload} />
      {topic.preview && <UnlockModal open={unlocking} course={topic.course} onClose={() => setUnlocking(false)} onJoined={() => { setUnlocking(false); reload() }} />}
    </div>
  )
}
