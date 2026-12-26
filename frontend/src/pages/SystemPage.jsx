import { useEffect, useState } from 'react'
import { MineBox, mine as mineOf, shared as sharedOf } from '../components/Mine'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import SortableList from '../components/SortableList'
import NotesPanel from '../components/NotesPanel'
import PathView from '../components/PathView'
import { ResourceList, VideoList } from '../components/Resources'
import { BackLink, ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { pct, systemName } from '../util'
import { FreePreviewCheck, SystemForm } from './Systems'
import { SKDI_LEVELS, SkdiChip } from '../components/Skdi'
import { LockedMaterials, PreviewBanner, UnlockModal } from '../components/Unlock'
import { QuizNudge, pickQuiz, quizLink } from '../components/TopicQuiz'
import { Stars } from '../components/Stars'

export default function SystemPage() {
  const { id } = useParams()
  const { t, lang } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'path'
  const { data: s, error, loading, reload } = useLoad(() => api.get(`/api/systems/${id}`), [id])
  const [editing, setEditing] = useState(false)
  const [unlocking, setUnlocking] = useState(false)

  if (loading && !s) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const st = s.stats
  const preview = !!s.preview
  const locked = preview && !s.free // a free topic opens like in a joined course
  const freeNew = locked ? s.topics.filter((x) => x.free).reduce((a, x) => a + (x.stats?.new || 0), 0) : 0
  const ask = () => setUnlocking(true)
  const cnt = s.counts || { notes: s.notes.length, guidelines: s.resources.length, videos: s.videos.length }
  const cardTotal = locked ? s.topics.reduce((a, x) => a + (x.stats?.total || 0), 0) : st.total
  const tabs = [
    { id: 'path', label: t('tab_path'), icon: 'pulse' },
    { id: 'notes', label: t('tab_notes'), icon: locked ? 'lock' : 'book', count: cnt.notes },
    { id: 'guidelines', label: t('tab_guidelines'), icon: locked ? 'lock' : 'file', count: cnt.guidelines },
    { id: 'videos', label: t('tab_videos'), icon: locked ? 'lock' : 'play', count: cnt.videos },
  ]
  if (s.can_edit) tabs.push({ id: 'manage', label: t('tab_manage'), icon: 'edit' })
  const q = s.quiz
  const qset = pickQuiz(q)
  const finale = !locked && q && (qset || q.course_has_questions) && s.topics.length ? {
    ready: q.done,
    label: qset ? qset.name : t('tab_quiz'),
    bubble: qset && (qset.best_stars || 0) >= 1 ? null : t('take_quiz'),
    stars: qset && qset.best_stars != null ? <Stars n={qset.best_stars} size={15} className="path-stars" /> : null,
    meta: !q.done ? t('finale_waiting') : qset ? t('n_questions', { n: qset.total }) : t('nudge_course_quiz_short'),
    onClick: () => (q.done ? nav(quizLink(qset, s.course.id)) : toast(t('finale_waiting_toast'))),
  } : null

  return (
    <div className={`page ${locked ? 'is-preview' : ''}`} style={{ '--sys-color': s.color }}>
      <BackLink to={`/courses/${s.course.id}`}>{s.course.icon} {s.course.title}</BackLink>
      <header className="sys-head">
        <span className="sys-head-icon">{s.icon}</span>
        <div className="sys-head-body">
          <h1>{systemName(s, lang)}</h1>
          {lang === 'en' && s.name_en ? <p className="muted small">{s.name}</p> : s.name_en ? <p className="muted small">{s.name_en}</p> : null}
          <p className="sys-stats small">
            <span><b>{s.topics.length}</b> {t('topics')}</span>
            <span><b>{cardTotal}</b> {t('cards')}</span>
            {!locked && <span><b>{pct(st.learned, st.total)}%</b> {t('learned').toLowerCase()}</span>}
            {!locked && <span><b>{pct(st.mature, st.total)}%</b> {t('mature').toLowerCase()}</span>}
          </p>
        </div>
        {s.can_edit && (
          <button className="icon-btn" onClick={() => setEditing(true)} aria-label={t('edit_system')}>
            <Icon name="edit" />
          </button>
        )}
      </header>

      <div className="cta-row">
        {preview && <PreviewBanner course={s.course} onUnlock={ask} free={s.free ? 'topic' : s.free_topics ? 'some' : null} />}
        {freeNew > 0 && (
          <button className="btn btn-primary" onClick={() => nav(`/study/learn?system_id=${s.id}`)}>
            <Icon name="book" size={18} /> {t('learn_free_cards')}
          </button>
        )}
        {s.next_topic_id && (
          <button className="btn btn-primary" onClick={() => nav(`/study/learn?system_id=${s.id}`)}>
            <Icon name="book" size={18} /> {t('learn_new_cards')}
          </button>
        )}
        {st.due > 0 && (
          <button className="btn btn-amber" onClick={() => nav(`/study/review?system_id=${s.id}`)}>
            <Icon name="repeat" size={18} /> {t('review_n', { n: st.due })}
          </button>
        )}
        {st.learned > 0 && !preview && (
          <Link className="btn btn-ghost" to={`/study/drill?system_id=${s.id}`}>
            <Icon name="bolt" size={18} /> {t('drill')}
          </Link>
        )}
      </div>

      {!locked && <QuizNudge quiz={q} courseId={s.course.id} systemName={systemName(s, lang)} canEditQuiz={!!s.perms?.quiz} />}

      <Tabs tabs={tabs} value={tab} onChange={(v) => setSp(v === 'path' ? {} : { tab: v }, { replace: true })} />

      <div className="tab-panel">
        {tab === 'path' &&
          (s.topics.length ? (
            <PathView topics={s.topics} onChanged={reload} canEdit={s.can_edit} onLocked={locked ? ask : undefined} finale={finale}
              highlightId={Number(sp.get('from')) || null} />
          ) : (
            <Empty icon="pulse" title={t('no_topics')} action={s.can_edit && (
              <button className="btn btn-primary" onClick={() => setSp({ tab: 'manage' })}>{t('add_topic')}</button>
            )}>{t('no_topics_hint')}</Empty>
          ))}
        {locked && tab !== 'path' && <LockedMaterials kind={tab} count={cnt[tab]} onUnlock={ask} />}
        {!locked && tab === 'notes' && <><NotesPanel notes={sharedOf(s.notes)} scope={{ system_id: s.id }} canEdit={!!s.perms?.notes} />{!preview && <MineBox kind="notes" items={mineOf(s.notes)} scope={{ system_id: s.id }} />}</>}
        {!locked && tab === 'guidelines' && <><ResourceList items={sharedOf(s.resources)} scope={{ system_id: s.id }} canEdit={!!s.perms?.guidelines} onChanged={reload} />{!preview && <MineBox kind="guidelines" items={mineOf(s.resources)} scope={{ system_id: s.id }} onChanged={reload} />}</>}
        {!locked && tab === 'videos' && <><VideoList items={sharedOf(s.videos)} scope={{ system_id: s.id }} canEdit={!!s.perms?.videos} onChanged={reload} />{!preview && <MineBox kind="videos" items={mineOf(s.videos)} scope={{ system_id: s.id }} onChanged={reload} />}</>}
        {tab === 'manage' && <ManageTopics system={s} onChanged={reload} />}
      </div>
      <UnlockModal open={unlocking} course={s.course} onClose={() => setUnlocking(false)} onJoined={() => { setUnlocking(false); reload() }} />
      <SystemForm open={editing} onClose={() => setEditing(false)} system={s} onSaved={reload} courseId={s.course_id} />
    </div>
  )
}

const KINDS = ['disease', 'skill', 'physiology', 'general']

export function TopicForm({ open, onClose, systemId, topic, onSaved, units = [] }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState(null)
  const v = f || topic || { name: '', name_en: '', unit: units[units.length - 1] || '', kind: 'disease', description: '' }
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const close = () => {
    setF(null)
    onClose()
  }
  const save = async () => {
    try {
      if (topic?.id) await api.patch(`/api/topics/${topic.id}`, v)
      else await api.post('/api/topics', { ...v, system_id: systemId })
      toast(t('saved'))
      onSaved?.()
      close()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Modal open={open} onClose={close} title={topic?.id ? t('edit_topic') : t('add_topic')}
      footer={<button className="btn btn-primary" disabled={!v.name?.trim()} onClick={save}>{t('save')}</button>}>
      <div className="form">
        <Field label={t('topic_name')}>
          <input value={v.name} onChange={set('name')} placeholder="Gagal Jantung Akut" autoFocus />
        </Field>
        <Field label={t('name_en')}>
          <input value={v.name_en || ''} onChange={set('name_en')} placeholder="Acute Heart Failure" />
        </Field>
        <div className="form-row">
          <Field label={t('unit')} hint={t('unit_hint')}>
            <input value={v.unit || ''} onChange={set('unit')} list="unit-list" />
            <datalist id="unit-list">{units.map((u) => <option key={u} value={u} />)}</datalist>
          </Field>
          <Field label={t('topic_kind')}>
            <select value={v.kind} onChange={set('kind')}>
              {KINDS.map((k) => <option key={k} value={k}>{t('kind_topic_' + k)}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t('skdi_level')} hint={t('skdi_level_hint')}>
          <select value={v.skdi || ''} onChange={set('skdi')}>
            <option value="">{t('skdi_none')}</option>
            {SKDI_LEVELS.map((l) => <option key={l} value={l}>SKDI {l}</option>)}
          </select>
        </Field>
        <Field label={t('description')}>
          <textarea rows={2} value={v.description || ''} onChange={set('description')} />
        </Field>
        <FreePreviewCheck value={v.free_preview} onChange={(on) => setF({ ...v, free_preview: on })} hint={t('free_preview_subtopic_hint')} />
      </div>
    </Modal>
  )
}

function ManageTopics({ system, onChanged }) {
  const { t, errorText } = useT()
  const sortSkdi = async () => {
    try {
      await api.post(`/api/systems/${system.id}/sort-skdi`)
      toast(t('sorted_by_skdi'))
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const toast = useToast()
  const nav = useNavigate()
  const [list, setList] = useState(system.topics)
  useEffect(() => setList(system.topics), [system.topics])
  const [form, setForm] = useState(null)
  const units = [...new Set(system.topics.map((x) => x.unit).filter(Boolean))]

  const save = async (l) => {
    const before = list
    setList(l)
    try {
      await api.post('/api/topics/reorder', { ids: l.map((x) => x.id) })
      onChanged()
    } catch (e) {
      setList(before)
      toast(errorText(e), 'error')
    }
  }
  const toggleFree = async (topic) => {
    const on = !topic.free_preview
    setList((l) => l.map((x) => (x.id === topic.id ? { ...x, free_preview: on ? 1 : 0 } : x)))
    try {
      await api.patch(`/api/topics/${topic.id}`, { free_preview: on })
      toast(on ? t('free_on', { name: topic.name }) : t('free_off', { name: topic.name }))
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
      onChanged()
    }
  }
  const remove = async (id) => {
    try {
      await api.del(`/api/topics/${id}`)
      setList((l) => l.filter((x) => x.id !== id))
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const removeSystem = async () => {
    await api.del(`/api/systems/${system.id}`)
    nav(`/courses/${system.course_id}`)
  }

  return (
    <div className="stack">
      <div className="section-actions">
        <button className="btn btn-primary" onClick={() => setForm({})}>
          <Icon name="plus" size={18} /> {t('add_topic')}
        </button>
        <Link className="btn btn-ghost" to={`/import?system_id=${system.id}`}>
          <Icon name="upload" size={18} /> {t('import_apkg')}
        </Link>
      </div>
      <div className="row-actions" style={{ justifyContent: 'space-between' }}>
        <p className="small muted" style={{ margin: 0 }}>{t('skdi_order_note')}</p>
        <button className="btn btn-small btn-ghost" onClick={sortSkdi}>{t('sort_by_skdi')}</button>
      </div>
      <SortableList items={list} onReorder={save} className="manage-list" label={t('arrange')}
        renderItem={(topic) => (
          <>
            <div className="manage-main">
              <span className="manage-unit small muted">{topic.unit}</span>
              <Link to={`/topics/${topic.id}`}>{topic.name}</Link>
              <span className="small muted">{t('kind_topic_' + topic.kind)} · {topic.stats.total} {t('cards')} <SkdiChip level={topic.skdi} /></span>
            </div>
            <div className="manage-actions">
              <button className={`free-toggle ${topic.free_preview || system.free_preview ? 'on' : ''}`} disabled={!!system.free_preview}
                onClick={() => toggleFree(topic)} aria-pressed={!!(topic.free_preview || system.free_preview)}
                title={system.free_preview ? t('free_via_topic') : t('free_preview_label')}>
                <Icon name="gift" size={15} /> {t('free_tag')}
              </button>
              <button className="icon-btn" onClick={() => setForm(topic)} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
              <ConfirmButton className="icon-btn btn-danger" onConfirm={() => remove(topic.id)}><Icon name="trash" size={18} /></ConfirmButton>
            </div>
          </>
        )} />
      <div className="danger-zone">
        <p className="small muted">{t('delete_system_hint')}</p>
        <ConfirmButton onConfirm={removeSystem}>{t('delete_system')}</ConfirmButton>
      </div>
      <TopicForm
        open={!!form}
        onClose={() => setForm(null)}
        systemId={system.id}
        topic={form?.id ? form : null}
        units={units}
        onSaved={async () => {
          const s = await api.get(`/api/systems/${system.id}`)
          setList(s.topics)
          onChanged()
        }}
      />
    </div>
  )
}
