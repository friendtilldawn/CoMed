// Quiz: a course's roadmap of quiz topics, practising clinical questions, and editing them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import SortableList from '../components/SortableList'
import { AiPromptButton } from '../components/AiPrompt'
import { Stars } from '../components/Stars'
import { captureStreak, StreakCelebration } from '../components/Celebrate'
import { connectorPath, LIP, NODE, PeerStack, RING_BOX, RING_R, ROW, SWAY, usePathTop } from '../components/PathView'
import RichEditor from '../components/RichEditor'
import { SKDI_LEVELS, SkdiChip } from '../components/Skdi'
import { useStudyClock } from '../components/studyClock'
import { HighlighterButton, HlHtml, prefetchHighlights, useHighlighter } from '../components/Highlights'
import { feedbackEmoji, QuestionTools, useQuestionStar } from '../components/QuizTools'
import { ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner } from '../components/ui'
import { useLoad, useT, useToast } from '../context'
import { markdownToHtml, renderMarkdown, sanitize } from '../render'

const KEYS = ['A', 'B', 'C', 'D', 'E']
const html = (text, format) => (format === 'html' ? sanitize(text || '') : renderMarkdown(text || '').html)
const plain = (s) => (s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim()
const STATUS_CLASS = { empty: 'status-locked quiz-empty', locked: 'status-locked quiz-locked', new: 'status-available', retry: 'status-in_progress', done: 'status-completed' }

// ------------------------------------------------------------------ bulk import of quiz topics and questions
function QuizImport({ course, onClose, onDone }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const send = async (f, dry) => {
    const fd = new FormData()
    fd.append('file', f)
    fd.append('mode', 'quiz')
    fd.append('course_id', course.id)
    fd.append('dry_run', dry)
    return api.form('/api/import', fd)
  }
  const pick = async (f) => {
    setFile(f); setPreview(null); setErr(null)
    if (!f) return
    try { setPreview(await send(f, true)) } catch (e) { setErr(e) }
  }
  const go = async () => {
    setBusy(true)
    try {
      const r = await send(file, false)
      const q = r.stats.questions, s = r.stats.quiz_topics || { new: 0, updated: 0 }
      toast(t('quiz_imported', { topics: s.new + s.updated, questions: q.new + q.updated }))
      onDone(); onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const st = preview?.stats
  return (
    <Modal open onClose={onClose} title={t('import_questions')}>
      <div className="form quiz-import">
        <p className="small muted">{t('quiz_import_hint')}</p>
        <label className="file-drop">
          <input type="file" accept=".json,.comed,application/json,application/zip" onChange={(e) => pick(e.target.files?.[0] || null)} />
          <Icon name="upload" size={22} />
          <span>{file ? file.name : t('choose_file_json')}</span>
        </label>
        {err && <p className="notice error small">{errorText(err)}{err.detail ? ` (${err.detail})` : ''}</p>}
        {st && (
          <div className="import-preview">
            <p><b>{t('quiz_import_preview')}</b></p>
            <ul className="small">
              <li>{t('quiz_topics_new_upd', { n: st.quiz_topics?.new || 0, u: st.quiz_topics?.updated || 0 })}</li>
              <li>{t('questions_new_upd', { n: st.questions.new, u: st.questions.updated })}</li>
            </ul>
          </div>
        )}
        <div className="row-actions">
          <button className="btn btn-primary" disabled={!st || busy} onClick={go}><Icon name="upload" size={16} /> {t('import_now')}</button>
          <AiPromptButton kind="quiz" />
          <a className="btn btn-ghost btn-small" href="/example-quiz.json" download><Icon name="download" size={16} /> {t('quiz_example')}</a>
        </div>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ the Quiz tab
export function QuizTab({ course, onLocked, board }) {
  const { t } = useT()
  const { data, error, loading, reload } = useLoad(() => api.get(`/api/courses/${course.id}/quiz`), [course.id])
  const [sel, setSel] = useState(null)
  const [form, setForm] = useState(null)
  const [arranging, setArranging] = useState(false)
  const [importing, setImporting] = useState(false)
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading && !data) return <Spinner />
  const sets = data.sets
  return (
    <div className="quiz-tab">
      <p className="muted small quiz-intro">{t('quiz_intro')}</p>
      {data.preview && data.free_sets > 0 && <p className="free-note small"><Icon name="gift" size={16} /> <span>{t(data.free_sets === 1 ? 'quiz_free_note_one' : 'quiz_free_note', { n: data.free_sets })}</span></p>}
      {!data.preview && board}
      {data.starred > 0 && (
        <Link to={`/quiz/starred/${course.id}`} className="starred-chip"><Icon name="star" size={16} /> {t('starred_questions')} <b>{data.starred}</b></Link>
      )}
      {data.can_edit && (
        <div className="row-actions quiz-tools">
          <button className="btn btn-small btn-primary" onClick={() => setForm({})}><Icon name="plus" size={16} /> {t('add_quiz_topic')}</button>
          {sets.length > 1 && (
            <button className={`btn btn-small btn-ghost ${arranging ? 'on' : ''}`} onClick={() => setArranging((v) => !v)}>
              <Icon name="sliders" size={16} /> {arranging ? t('done') : t('arrange')}
            </button>
          )}
          <button className="btn btn-small btn-ghost" onClick={() => setImporting(true)}><Icon name="upload" size={16} /> {t('import_questions')}</button>
        </div>
      )}
      {arranging ? (
        <ArrangeSets course={course} sets={sets} onChanged={reload} onEdit={setForm} />
      ) : !sets.length ? (
        <Empty icon="bolt" title={t('quiz_empty')}>{data.can_edit ? t('quiz_empty_editor') : t('quiz_empty_hint')}</Empty>
      ) : (
        <QuizPath sets={sets} nextId={data.next_id} onOpen={data.preview ? (s) => (s.free && s.total ? setSel(s) : onLocked?.()) : setSel}
          endless={data.endless} course={course} onEndlessLocked={data.preview ? onLocked : null} canEdit={data.can_edit} />
      )}
      {data.can_edit && !arranging && <EndlessBanks banks={data.endless?.banks || []} onEdit={setForm} onAdd={() => setForm({ endless_only: 1 })} />}
      <QuizSheet set={sel} canEdit={data.can_edit} onClose={() => setSel(null)} onEdit={(s) => { setSel(null); setForm(s) }} />
      {importing && <QuizImport course={course} onClose={() => setImporting(false)} onDone={reload} />}
      <SetForm open={!!form} set={form} course={course} subtopics={data.subtopics} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload() }} />
    </div>
  )
}

function QuizPath({ sets, nextId, onOpen, endless, course, onEndlessLocked, canEdit }) {
  const { t } = useT()
  const nav = useNavigate()
  const toast = useToast()
  const wrapRef = useRef(null)
  const [width, setWidth] = useState(360)
  useEffect(() => {
    if (!wrapRef.current) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(wrapRef.current)
    return () => ro.disconnect()
  }, [])
  const sway = Math.min(110, Math.max(60, width / 2 - 90))
  const top = usePathTop(wrapRef)
  const nodes = sets.map((s, i) => ({ s, y: top + i * ROW, x: SWAY[i % SWAY.length] * sway }))
  const showEndless = endless?.total > 0
  const end = showEndless ? { y: top + sets.length * ROW, x: SWAY[sets.length % SWAY.length] * sway } : null
  const height = top + (sets.length + (showEndless ? 1 : 0)) * ROW
  const cx = width / 2
  return (
    <div className="path quiz-path" ref={wrapRef} style={{ height }}>
      <svg className="path-svg" width={width} height={height} aria-hidden="true">
        {nodes.slice(1).map((n, i) => (
          <path key={n.s.id} d={connectorPath(cx + nodes[i].x, nodes[i].y + NODE + LIP + 4, cx + n.x, n.y - 5)}
            className={`path-trace ${['done', 'retry', 'new'].includes(n.s.status) ? 'lit' : 'dim'}`} />
        ))}
        {end && nodes.length > 0 && (
          <path d={connectorPath(cx + nodes[nodes.length - 1].x, nodes[nodes.length - 1].y + NODE + LIP + 4, cx + end.x, end.y - 5)}
            className={`path-trace ${endless.unlocked ? 'lit' : 'dim'}`} />
        )}
      </svg>
      {nodes.map(({ s, x, y }) => (
        <div key={s.id} className={`path-node-wrap ${STATUS_CLASS[s.status]} ${x > 0 ? 'label-left' : 'label-right'}`} style={{ top: y, left: cx + x - NODE / 2 }}>
          <button className="path-node" onClick={() => onOpen(s)} aria-label={`${s.name} (${t('quiz_status_' + s.status)})`}>
            {s.best_total > 0 && s.status !== 'locked' && (
              <svg className="path-ring" width={RING_BOX} height={RING_BOX} aria-hidden="true"
                style={{ left: NODE / 2 - RING_BOX / 2, top: (NODE + LIP) / 2 - RING_BOX / 2 }}>
                <circle cx={RING_BOX / 2} cy={RING_BOX / 2} r={RING_R} />
                <circle className="path-ring-fill" cx={RING_BOX / 2} cy={RING_BOX / 2} r={RING_R}
                  strokeDasharray={`${2 * Math.PI * RING_R * Math.min(1, s.best_correct / s.best_total)} 999`}
                  transform={`rotate(-90 ${RING_BOX / 2} ${RING_BOX / 2})`} />
              </svg>
            )}
            <span className="path-face quiz-face">
              {s.status === 'locked' ? <Icon name="lock" size={26} stroke={2.4} /> : <span className="quiz-emoji">{s.icon || '❓'}</span>}
            </span>
          </button>
          {s.peers?.length > 0 && <PeerStack peers={s.peers} />}
          <button className="path-text" onClick={() => onOpen(s)} tabIndex={-1}
            style={{ width: x > 0 ? Math.max(90, Math.min(190, cx + x - NODE / 2 - 22)) : Math.max(90, Math.min(190, width - (cx + x + NODE / 2) - 22)) }}>
            {s.id === nextId && <span className="path-bubble">{s.status === 'retry' ? t('try_again') : t('start')}</span>}
            <span className="path-label">{s.name}</span>
            {(s.free || (canEdit && s.free_preview)) && <span className="free-tag">{t('free_tag')}</span>}
            {s.skdi && <SkdiChip level={s.skdi} className="path-skdi" />}
            {s.best_stars != null && <Stars n={s.best_stars} size={15} className="path-stars" />}
            <span className="path-meta">{!s.total ? t('quiz_soon') : s.locked ? (onEndlessLocked ? t('n_questions', { n: s.total }) : t('quiz_locked_short')) : s.best_stars != null ? t('best_score', { n: s.best_correct, total: s.best_total }) : t('n_questions', { n: s.total })}</span>
          </button>
        </div>
      ))}
      {end && (
        <div className={`path-node-wrap endless-node ${endless.unlocked ? 'status-available' : 'status-locked quiz-locked'} ${end.x > 0 ? 'label-left' : 'label-right'}`} style={{ top: end.y, left: cx + end.x - NODE / 2 }}>
          <button className="path-node" onClick={() => (endless.unlocked ? nav(`/quiz/endless/${course.id}`) : onEndlessLocked ? onEndlessLocked() : toast(t('endless_locked')))} aria-label={t('endless_mode')}>
            <span className="path-face quiz-face"><span className="endless-symbol">∞</span></span>
          </button>
          <button className="path-text" tabIndex={-1} onClick={() => (endless.unlocked ? nav(`/quiz/endless/${course.id}`) : onEndlessLocked ? onEndlessLocked() : toast(t('endless_locked')))}
            style={{ width: end.x > 0 ? Math.max(90, Math.min(190, cx + end.x - NODE / 2 - 22)) : Math.max(90, Math.min(190, width - (cx + end.x + NODE / 2) - 22)) }}>
            <span className="path-label">{t('endless_mode')}</span>
            <span className="path-meta">{endless.unlocked ? t('endless_hint', { n: endless.total }) : onEndlessLocked ? t('n_questions', { n: endless.total }) : t('endless_locked_short')}</span>
          </button>
        </div>
      )}
    </div>
  )
}

function QuizSheet({ set, canEdit, onClose, onEdit }) {
  const { t } = useT()
  const nav = useNavigate()
  if (!set) return null
  const wrong = set.answered - set.correct
  return (
    <Modal open={!!set} onClose={onClose} title={`${set.icon || ''} ${set.name}`}>
      <div className="quiz-sheet">
        <p className="small">
          <SkdiChip level={set.skdi} /> {set.total ? t('n_questions', { n: set.total }) : t('quiz_soon_long')}
        </p>
        {set.best_stars != null && (
          <div className="sheet-best"><Stars n={set.best_stars} size={22} /> <span className="small">{t('best_score', { n: set.best_correct, total: set.best_total })} · {t('n_runs', { n: set.runs })}</span></div>
        )}
        {set.description && <p className="muted">{set.description}</p>}
        {set.locked ? <p className="notice small"><Icon name="lock" size={14} /> {t('quiz_locked_long')}</p> : null}
        <div className="row-actions">
          {set.total > 0 && !set.locked && (
            <button className="btn btn-primary" onClick={() => nav(`/quiz/${set.id}`)}>
              <Icon name="bolt" size={18} /> {set.best_stars == null ? t('start_quiz_set') : set.best_stars === 3 ? t('play_again') : t('try_for_more')}
            </button>
          )}
          {wrong > 0 && !set.locked && <button className="btn btn-ghost" onClick={() => nav(`/quiz/${set.id}?wrong=1`)}>{t('retry_wrong_n', { n: wrong })}</button>}
          {canEdit && <Link className="btn btn-ghost" to={`/quiz/${set.id}/manage`}><Icon name="edit" size={16} /> {t('manage_questions')}</Link>}
          {canEdit && <button className="btn btn-ghost" onClick={() => onEdit(set)}><Icon name="sliders" size={16} /> {t('edit_quiz_topic')}</button>}
        </div>
      </div>
    </Modal>
  )
}

/** Editors only: question banks that are played in endless mode and never appear on the quiz map. */
function EndlessBanks({ banks, onEdit, onAdd }) {
  const { t } = useT()
  return (
    <div className="panel endless-banks">
      <div className="row-actions" style={{ justifyContent: 'space-between' }}>
        <div>
          <b><span className="endless-symbol sm">∞</span> {t('endless_banks_title')}</b>
          <p className="small muted" style={{ margin: 0 }}>{t('endless_banks_hint')}</p>
        </div>
        <button className="btn btn-small btn-ghost" onClick={onAdd}><Icon name="plus" size={16} /> {t('add_endless_bank')}</button>
      </div>
      {banks.length > 0 && (
        <ul className="manage-list">
          {banks.map((s) => (
            <li key={s.id}>
              <span className="manage-icon">{s.icon || '∞'}</span>
              <div className="manage-main">
                <b>{s.name}</b>
                <span className="small muted">{t('n_questions', { n: s.total })} <SkdiChip level={s.skdi} /></span>
              </div>
              <div className="manage-actions">
                <button className="icon-btn" onClick={() => onEdit(s)} aria-label={t('edit')}><Icon name="edit" size={16} /></button>
                <Link className="icon-btn" to={`/quiz/${s.id}/manage`} aria-label={t('manage_questions')} title={t('manage_questions')}><Icon name="menu" size={16} /></Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SetForm({ open, set, course, subtopics = [], onClose, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [v, setV] = useState({})
  useEffect(() => {
    if (open) setV({ name: set?.name || '', icon: set?.icon || '', skdi: set?.skdi || '', description: set?.description || '', system_id: set?.system_id || '', endless_only: !!set?.endless_only, free_preview: !!set?.free_preview })
  }, [open, set])
  const save = async () => {
    try {
      const body = { ...v, system_id: v.system_id ? Number(v.system_id) : 0, endless_only: !!v.endless_only, free_preview: !!v.free_preview && !v.endless_only }
      if (set?.id) await api.patch(`/api/quiz-sets/${set.id}`, body)
      else await api.post('/api/quiz-sets', { ...body, course_id: course.id })
      toast(t('saved'))
      onSaved()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const remove = async () => {
    await api.del(`/api/quiz-sets/${set.id}`)
    toast(t('deleted'))
    onSaved()
  }
  const set_ = (k) => (e) => setV({ ...v, [k]: e.target.value })
  return (
    <Modal open={open} onClose={onClose} title={set?.id ? t('edit_quiz_topic') : t('add_quiz_topic')}
      footer={<>
        {set?.id && <ConfirmButton onConfirm={remove}>{t('delete')}</ConfirmButton>}
        <button className="btn btn-primary" disabled={!v.name?.trim()} onClick={save}>{t('save')}</button>
      </>}>
      <div className="form">
        <div className="form-row">
          <Field label={t('quiz_topic_name')}><input value={v.name || ''} onChange={set_('name')} placeholder="Stroke" autoFocus /></Field>
          <Field label={t('emoji')}><input value={v.icon || ''} onChange={set_('icon')} placeholder="⚡" maxLength={8} className="emoji-input" /></Field>
        </div>
        <Field label={t('skdi_level')} hint={t('quiz_skdi_hint')}>
          <select value={v.skdi || ''} onChange={set_('skdi')}>
            <option value="">{t('skdi_none')}</option>
            {SKDI_LEVELS.map((l) => <option key={l} value={l}>SKDI {l}</option>)}
          </select>
        </Field>
        <Field label={t('description')}><textarea rows={2} value={v.description || ''} onChange={set_('description')} placeholder={t('quiz_desc_ph')} /></Field>
        <div className="field">
          <label className="check"><input type="checkbox" checked={!!v.endless_only} onChange={(e) => setV({ ...v, endless_only: e.target.checked })} /> {t('endless_only_label')}</label>
          <span className="field-hint">{t('endless_only_hint')}</span>
        </div>
        {!v.endless_only && (
          <div className="field">
            <label className="check"><input type="checkbox" checked={!!v.free_preview} onChange={(e) => setV({ ...v, free_preview: e.target.checked })} /> <Icon name="gift" size={16} /> {t('free_preview_label')}</label>
            <span className="field-hint">{t('free_preview_quiz_hint')}</span>
          </div>
        )}
        {subtopics.length > 0 && !v.endless_only && (
          <Field label={t('quiz_linked_subtopic')} hint={t('quiz_linked_subtopic_hint')}>
            <select value={v.system_id || ''} onChange={set_('system_id')}>
              <option value="">—</option>
              {subtopics.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
            </select>
          </Field>
        )}
      </div>
    </Modal>
  )
}

function ArrangeSets({ course, sets, onChanged, onEdit }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [list, setList] = useState(sets)
  useEffect(() => setList(sets), [sets])
  const save = async (l) => {
    const before = list
    setList(l)
    try {
      await api.post(`/api/courses/${course.id}/quiz/reorder`, { ids: l.map((s) => s.id) })
      onChanged()
    } catch (e) {
      setList(before)
      toast(errorText(e), 'error')
    }
  }
  const sortSkdi = async () => {
    await api.post(`/api/courses/${course.id}/quiz/sort-skdi`)
    toast(t('sorted_by_skdi'))
    onChanged()
  }
  return (
    <div className="panel">
      <div className="row-actions" style={{ justifyContent: 'space-between' }}>
        <p className="small muted" style={{ margin: 0 }}>{t('quiz_arrange_hint')}</p>
        <button className="btn btn-small btn-ghost" onClick={sortSkdi}>{t('sort_by_skdi')}</button>
      </div>
      <SortableList items={list} onReorder={save} className="manage-list" label={t('arrange')}
        renderItem={(s) => (
          <>
            <span className="manage-icon">{s.icon || '❓'}</span>
            <div className="manage-main">
              <b>{s.name}</b>
              <span className="small muted">{t('n_questions', { n: s.total })} <SkdiChip level={s.skdi} /></span>
            </div>
            <div className="manage-actions">
              <button className="icon-btn" onClick={() => onEdit(s)} aria-label={t('edit')}><Icon name="edit" size={16} /></button>
              <Link className="icon-btn" to={`/quiz/${s.id}/manage`} aria-label={t('manage_questions')} title={t('manage_questions')}><Icon name="menu" size={16} /></Link>
            </div>
          </>
        )} />
    </div>
  )
}

// ------------------------------------------------------------------ practice (full screen)
/** A run of stars (0–3); `n` null = never finished. */
export { Stars }

/**
 * Answering questions. Three modes:
 *   /quiz/:setId            a starred run through the topic's fixed questions
 *   /quiz/:setId?wrong=1    practise the ones you got wrong (no stars)
 *   /quiz/endless/:courseId endless questions from every topic
 */
export function QuizPractice() {
  const { setId, courseId, starCourseId } = useParams()
  const endless = !!courseId
  const starred = !!starCourseId
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const onlyWrong = !endless && !starred && new URLSearchParams(window.location.search).get('wrong') === '1'
  const practiceOnly = onlyWrong || starred // no run, no stars
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [i, setI] = useState(0)
  const [choice, setChoice] = useState('')
  const [result, setResult] = useState(null)
  const [score, setScore] = useState({ right: 0, done: 0, streak: 0, best: 0 })
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState(null) // finished run: stars etc.
  const [stopped, setStopped] = useState(false) // endless: showing the summary
  const inputRef = useRef(null)
  const hl = useHighlighter()
  const seen = useRef(new Set())
  const fetching = useRef(false)
  const reportRef = useRef(null)
  const [missed, setMissed] = useState([]) // questions answered wrong in this sitting

  const load = useCallback(async () => {
    setData(null); setError(null); setI(0); setChoice(''); setResult(null); setOutcome(null); setStopped(false); setMissed([])
    setScore({ right: 0, done: 0, streak: 0, best: 0 })
    try {
      if (starred) setData(await api.get(`/api/courses/${starCourseId}/quiz/starred`))
      else if (endless) {
        seen.current = new Set()
        setData(await api.get(`/api/courses/${courseId}/quiz/endless?n=20`))
      } else if (onlyWrong) setData(await api.get(`/api/quiz-sets/${setId}/practice?only_wrong=true`))
      else setData(await api.post(`/api/quiz-sets/${setId}/runs`))
    } catch (e) {
      setError(e)
    }
  }, [endless, courseId, setId, onlyWrong, starred, starCourseId])
  useEffect(() => { load() }, [load])
  useStudyClock('questions', data?.set?.course_id || data?.course?.id, !!data)

  const qs = data?.questions || []
  useEffect(() => { if (data?.questions) prefetchHighlights('question', data.questions.map((x) => x.id)) }, [data])
  const q = qs[i]
  const finished = !endless && data && i >= qs.length
  const setQ = useCallback((nq) => setData((d) => ({ ...d, questions: d.questions.map((x) => (x.id === nq.id ? nq : x)) })), [])
  const star = useQuestionStar(q, setQ)
  const skip = () => {
    if (!q || result) return
    if (endless) { next(); return }
    if (i >= qs.length - 1) { toast(t('skip_last')); return }
    setData((d) => ({ ...d, questions: [...d.questions.filter((x) => x.id !== q.id), q] }))
    setChoice('')
    toast(t('skipped_to_end'))
  }
  const courseOf = data?.set?.course_id || data?.course?.id
  const back = useCallback(() => nav(courseOf ? `/courses/${courseOf}?tab=quiz` : -1), [nav, courseOf])

  // A run is scored on the server once the last question is done.
  useEffect(() => {
    if (!finished || outcome || onlyWrong || !data?.run_id) return
    api.post(`/api/quiz-runs/${data.run_id}/finish`).then(setOutcome).catch((e) => toast(errorText(e), 'error'))
  }, [finished, outcome, onlyWrong, data, toast, errorText])

  const check = async () => {
    if (!q || busy || result || !choice.trim()) return
    setBusy(true)
    try {
      const r = await api.post(`/api/questions/${q.id}/answer`, { given: choice, run_id: data?.run_id || null })
      captureStreak(r)
      setResult(r)
      seen.current.add(q.id)
      if (!r.correct) setMissed((m) => [...m.filter((x) => x.id !== q.id), q])
      setScore((s) => {
        const streak = r.correct ? s.streak + 1 : 0
        return { right: s.right + (r.correct ? 1 : 0), done: s.done + 1, streak, best: Math.max(s.best, streak) }
      })
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const next = async () => {
    // Endless: top up the queue before it runs out.
    if (endless && i + 3 >= qs.length && !fetching.current) {
      fetching.current = true
      try {
        const more = await api.get(`/api/courses/${courseId}/quiz/endless?n=20&exclude=${[...seen.current].join(',')}`)
        setData((d) => ({ ...d, questions: [...d.questions, ...more.questions] }))
      } catch { /* try again next question */ } finally { fetching.current = false }
    }
    setI((n) => n + 1)
    setChoice('')
    setResult(null)
    window.scrollTo({ top: 0 })
  }
  const countMine = async () => {
    await api.post(`/api/questions/${q.id}/count-correct`)
    setResult((r) => ({ ...r, correct: true, overridden: true }))
    setMissed((m) => m.filter((x) => x.id !== q.id))
    setScore((s) => {
      const streak = s.streak + 1
      return { ...s, right: s.right + 1, streak, best: Math.max(s.best, streak) }
    })
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { endless && score.done && !stopped ? setStopped(true) : back(); return }
      if (!q || finished || stopped) return
      const typing = e.target.closest('input, textarea')
      if (e.target.closest('[role="dialog"]')) return
      if (e.key === 'Enter') { e.preventDefault(); result ? next() : check(); return }
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const low = e.key.toLowerCase()
        if (low === 'f') { star(); return }
        if (low === 'r') { reportRef.current?.(); return }
        if (low === 's' && !result) { skip(); return }
        if (low === 'e' && data?.can_edit) { window.open(`/questions/${q.id}/edit`, '_blank'); return }
      }
      if (typing || result || q.type !== 'mcq') return
      const k = e.key.toUpperCase()
      const idx = KEYS.indexOf(k) >= 0 ? KEYS.indexOf(k) : ['1', '2', '3', '4', '5'].indexOf(e.key)
      if (idx >= 0 && idx < q.options.length) setChoice(KEYS[idx])
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  useEffect(() => { if (q?.type === 'blank' && !result) inputRef.current?.focus() }, [q, result])

  if (error) {
    return (
      <div className="study study-center">
        <div className="done-card">
          <span className="done-icon"><Icon name="lock" size={30} /></span>
          <p>{error.code === 'quiz_locked' ? (endless ? t('endless_locked') : t('quiz_locked_long')) : errorText(error)}</p>
          <button className="btn btn-primary" onClick={() => nav(-1)}>{t('back_to_quiz')}</button>
        </div>
      </div>
    )
  }
  if (!data) return <div className="study"><Spinner /></div>
  const title = endless ? t('endless_mode') : starred ? t('starred_questions') : `${data.set.icon || ''} ${data.set.name}`

  return (
    <div className="study quiz-practice" style={{ '--sys-color': data.course?.color || undefined }}>
      <header className="study-top">
        <button className="icon-btn" onClick={() => (endless && score.done && !stopped ? setStopped(true) : back())} aria-label={t('close')}><Icon name="x" /></button>
        {endless ? (
          <span className="endless-score"><span className="ok">✓ {score.right}</span> <span className="no">✗ {score.done - score.right}</span>{score.streak > 1 && <span className="streak">🔥 {score.streak}</span>}</span>
        ) : (
          <>
            <div className="study-progress"><div style={{ width: `${qs.length ? (Math.min(i, qs.length) / qs.length) * 100 : 0}%` }} /></div>
            <span className="study-count">{Math.min(i + 1, qs.length)}/{qs.length}</span>
          </>
        )}
        {q && !finished && !stopped && <HighlighterButton />}
        {q && !finished && !stopped && <QuestionTools q={q} onStar={star} onSkip={!result ? skip : null} canEdit={data.can_edit} reportRef={reportRef} />}
      </header>
      {!qs.length ? (
        <Empty icon={starred ? 'star' : 'check'} title={starred ? t('starred_none') : t('quiz_nothing_wrong')} action={<button className="btn btn-primary" onClick={back}>{t('back_to_quiz')}</button>} />
      ) : stopped ? (
        <div className="quiz-done panel">
            <StreakCelebration />
          <div className="quiz-done-emoji">☄️</div>
          <h2>{t('endless_mode')}</h2>
          <p className="quiz-score"><b>{score.right}</b>/{score.done} {t('correct_word')}</p>
          {score.best > 1 && <p className="muted">{t('endless_best_streak', { n: score.best })}</p>}
          <MissedList items={missed} />
          <div className="row-actions" style={{ justifyContent: 'center' }}>
            <button className="btn btn-ghost" onClick={() => setStopped(false)}>{t('keep_going')}</button>
            <button className="btn btn-primary" onClick={back}>{t('back_to_quiz')}</button>
          </div>
        </div>
      ) : finished ? (
        practiceOnly ? (
          <div className="quiz-done panel">
            <StreakCelebration />
            <div className="quiz-done-emoji">{starred ? '⭐' : '📚'}</div>
            <h2>{title}</h2>
            <p className="quiz-score"><b>{score.right}</b>/{score.done} {t('correct_word')}</p>
            <p className="small muted">{t('practice_no_stars')}</p>
            <MissedList items={missed} />
            <div className="row-actions" style={{ justifyContent: 'center' }}>
              <button className="btn btn-primary" onClick={back}>{t('back_to_quiz')}</button>
            </div>
          </div>
        ) : !outcome ? <Spinner /> : (
          <div className="quiz-done panel run-done">
            <StreakCelebration />
            <Stars n={outcome.stars} size={44} className="big pop" />
            <h2>{title}</h2>
            <p className="quiz-score"><b>{outcome.correct}</b>/{outcome.total} {t('correct_word')} · {Math.round((outcome.correct / Math.max(1, outcome.total)) * 100)}%</p>
            <p className="run-verdict">{t('run_verdict_' + outcome.stars)}</p>
            <MissedList items={missed} onPractise={missed.length ? () => nav(`/quiz/${setId}?wrong=1`) : null} />
            {outcome.previous_best && (outcome.new_best
              ? <p className="new-best">🎉 {t('new_best')}</p>
              : <p className="small muted">{t('best_so_far')} <Stars n={outcome.best?.stars} size={14} /></p>)}
            {(() => {
              const passed = (outcome.best?.stars || 0) >= 1
              const goNext = passed && outcome.next && !outcome.next.locked
              const goEndless = passed && !outcome.next && outcome.endless_unlocked
              return (
                <>
                  <div className="run-next">
                    {goNext && (
                      <button className="btn btn-primary btn-lg" onClick={() => nav(`/quiz/${outcome.next.id}`)}>
                        {t('next_topic', { name: `${outcome.next.icon || ''} ${outcome.next.name}` })} <Icon name="right" size={18} />
                      </button>
                    )}
                    {goEndless && (
                      <button className="btn btn-primary btn-lg" onClick={() => nav(`/quiz/endless/${courseOf}`)}>
                        <span className="endless-symbol sm">∞</span> {t('endless_mode')}
                      </button>
                    )}
                    {!passed && <button className="btn btn-primary btn-lg" onClick={load}><Icon name="repeat" size={18} /> {t('try_again')}</button>}
                    <button className="btn btn-ghost btn-lg" onClick={back}>{t('back_to_quiz')}</button>
                  </div>
                  {goEndless && <p className="small muted">{t('all_topics_done')}</p>}
                  {passed && outcome.stars < 3 && <button className="link-btn small" onClick={load}>{t('retry_for_stars')}</button>}
                  {!passed && <p className="small muted">{t('need_one_star')}</p>}
                </>
              )
            })()}
          </div>
        )
      ) : (
        <div className="quiz-q">
          <p className="small muted quiz-q-head">
            {endless || starred ? <>{q.set?.icon} {q.set?.name}</> : <>{data.set.icon} {data.set.name}</>} · {q.type === 'mcq' ? t('q_type_mcq') : t('q_type_blank')} {!endless && !starred && <SkdiChip level={data.set.skdi} />}
            {!endless && !practiceOnly && data.best && <span className="quiz-best">· {t('best_so_far')} <Stars n={data.best.stars} size={13} /></span>}
            {practiceOnly && <span className="quiz-best">· {starred ? t('starred_questions') : t('practice_no_stars')}</span>}
          </p>
          <HlHtml kind="question" itemId={q.id} scope="stem" html={html(q.stem, q.format)} className="panel quiz-stem prose card-content" />
          {q.type === 'mcq' ? (
            <div className="quiz-options" role="radiogroup">
              {q.options.map((o) => {
                const state = !result ? (choice === o.key ? 'picked' : '') : o.key === result.answer ? 'right' : choice === o.key ? 'wrong' : 'faded'
                return (
                  <button key={o.key} role="radio" aria-checked={choice === o.key} disabled={!!result}
                    className={`quiz-option ${state}`} onClick={() => !hl.mode && setChoice(o.key)}>
                    <span className="quiz-key">{o.key}</span>
                    <HlHtml as="span" kind="question" itemId={q.id} scope={`opt-${o.key}`} html={html(o.text, q.format)} className="quiz-option-text" />
                    {result && o.key === result.answer && <Icon name="check" size={18} />}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="quiz-blank">
              <input ref={inputRef} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={!!result}
                placeholder={t('blank_ph')} className={result ? (result.correct ? 'right' : 'wrong') : ''} autoComplete="off" />
            </div>
          )}
          {result && (
            <div className={`quiz-feedback ${result.correct ? 'ok' : 'no'}`} role="status">
              <span className="fb-emoji" aria-hidden="true">{feedbackEmoji(result.correct, q.id + score.done)}</span>
              <b>{result.correct ? (result.overridden ? t('counted_correct') : t('correct_excl')) : t('not_quite')}</b>
              {!result.correct && q.type === 'mcq' && <span> {t('answer_is', { a: result.answer })}</span>}
              {q.type === 'blank' && <span> {t('accepted_answers')}: {result.answers.join(' · ')}</span>}
              {!result.correct && q.type === 'blank' && (
                <button className="btn btn-small btn-ghost" onClick={countMine}>{t('count_mine')}</button>
              )}
            </div>
          )}
          {result && (result.explanation || result.links.cards.length > 0 || result.links.notes.length > 0) && (
            <section className="panel quiz-explain">
              <h3>{t('explanation')}</h3>
              {result.explanation && <HlHtml kind="question" itemId={q.id} scope="explain" html={html(result.explanation, result.format)} className="prose" />}
              {(result.links.cards.length > 0 || result.links.notes.length > 0) && (
                <div className="quiz-links">
                  <p className="small muted">{t('related_material')}</p>
                  <ul>
                    {result.links.cards.map((c) => (
                      <li key={`c${c.id}`}><Link to={`/topics/${c.topic_id}?tab=cards`} target="_blank"><Icon name="layers" size={15} /> <span>{c.front}</span> <small className="muted">· {c.topic_name}</small></Link></li>
                    ))}
                    {result.links.notes.map((n) => (
                      <li key={`n${n.id}`}><Link to={`/notes/${n.id}`} target="_blank"><Icon name="book" size={15} /> <span>{n.title || t('untitled_note')}</span></Link></li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      )}
      {q && !finished && !stopped && (
        <div className="reveal-bar quiz-bar">
          {!result ? (
            <button className="btn btn-primary btn-lg grow" disabled={!choice.trim() || busy} onClick={check}>{t('check_answer')} <kbd className="desk-kbd">Enter</kbd></button>
          ) : (
            <button className="btn btn-primary btn-lg grow" onClick={next}>{endless || i + 1 < qs.length ? t('next_question') : t('see_results')} <kbd className="desk-kbd">Enter</kbd></button>
          )}
        </div>
      )}
    </div>
  )
}

/** The questions missed in this sitting, with a way to practise them again. */
function MissedList({ items, onPractise }) {
  const { t } = useT()
  if (!items?.length) return null
  return (
    <div className="missed quiz-missed">
      <p className="small"><b>{t('missed_n', { n: items.length })}</b></p>
      <ul>{items.slice(0, 8).map((q) => <li key={q.id}>{clip(plainText(q.stem, q.format), 110)}</li>)}</ul>
      {items.length > 8 && <p className="small muted">{t('and_n_more', { n: items.length - 8 })}</p>}
      {onPractise && <button className="btn btn-small btn-ghost" onClick={onPractise}><Icon name="repeat" size={15} /> {t('practise_missed')}</button>}
    </div>
  )
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

function plainText(text, format) {
  const div = document.createElement('div')
  div.innerHTML = html(text, format)
  return (div.textContent || '').replace(/\s+/g, ' ').trim()
}

// ------------------------------------------------------------------ managing a quiz topic's questions
export function QuizManage() {
  const { setId } = useParams()
  const { t, errorText } = useT()
  const toast = useToast()
  const { data, error, loading, reload, setData } = useLoad(() => api.get(`/api/quiz-sets/${setId}`), [setId])
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading && !data) return <Spinner />
  const qs = data.questions
  const save = async (l) => {
    const before = qs
    setData({ ...data, questions: l })
    try {
      await api.post(`/api/quiz-sets/${setId}/questions/reorder`, { ids: l.map((x) => x.id) })
    } catch (e) {
      setData({ ...data, questions: before })
      toast(errorText(e), 'error')
    }
  }
  const remove = async (q) => {
    await api.del(`/api/questions/${q.id}`)
    toast(t('deleted'))
    reload()
  }
  const row = (q) => (
    <>
      <span className="pill">{q.type === 'mcq' ? 'A–E' : '___'}</span>
      <div className="manage-main">
        <b className="q-preview">{plain(q.stem).slice(0, 180) || '—'}</b>
        {data.can_edit && (
          <span className="small muted">
            {q.type === 'mcq' ? `${t('answer_word')}: ${q.answer}` : `${t('accepted_answers')}: ${q.answers.join(', ')}`}
            {q.card_ids.length + q.note_ids.length > 0 && ` · ${t('n_links', { n: q.card_ids.length + q.note_ids.length })}`}
          </span>
        )}
      </div>
      {data.can_edit && (
        <div className="manage-actions">
          <Link className="icon-btn" to={`/questions/${q.id}/edit`} aria-label={t('edit')}><Icon name="edit" size={16} /></Link>
          <ConfirmButton className="icon-btn" onConfirm={() => remove(q)}><Icon name="trash" size={16} /></ConfirmButton>
        </div>
      )}
    </>
  )
  return (
    <div className="page narrow">
      <Link className="back-link" to={`/courses/${data.course.id}?tab=quiz`}><Icon name="left" size={16} /> {data.course.icon} {data.course.title} · {t('tab_quiz')}</Link>
      <header className="page-head"><h1>{data.icon} {data.name}</h1></header>
      <p className="muted page-sub"><SkdiChip level={data.skdi} /> {t('n_questions', { n: qs.length })}{data.description ? ` · ${data.description}` : ''}</p>
      <div className="row-actions">
        {data.can_edit && <Link className="btn btn-primary" to={`/quiz/${setId}/questions/new`}><Icon name="plus" size={18} /> {t('new_question')}</Link>}
        {qs.length > 0 && <Link className="btn btn-ghost" to={`/quiz/${setId}`}><Icon name="bolt" size={18} /> {t('start_quiz_set')}</Link>}
      </div>
      {!qs.length ? (
        <Empty icon="bolt" title={t('no_questions_yet')}>{t('no_questions_hint')}</Empty>
      ) : (
        data.can_edit
          ? <SortableList items={qs} onReorder={save} className="manage-list question-list" label={t('arrange')} renderItem={row} />
          : <ul className="manage-list question-list">{qs.map((q) => <li key={q.id}>{row(q)}</li>)}</ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ question editor (full screen)
const emptyDraft = (type = 'mcq') => ({ type, stem: '', options: ['', '', '', '', ''], answer: '', answers: '', explanation: '', cards: [], notes: [] })

export function QuestionStudio() {
  const { setId, qid } = useParams()
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [set, setSet] = useState(null)
  const [draft, setDraft] = useState(null)
  const [err, setErr] = useState(null)
  const [saving, setSaving] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [added, setAdded] = useState(0)
  const isNew = !qid

  useEffect(() => {
    (async () => {
      try {
        if (qid) {
          const q = await api.get(`/api/questions/${qid}`)
          const conv = (s) => (q.format === 'html' ? s : markdownToHtml(s))
          setSet({ ...q.set })
          setDraft({
            type: q.type, stem: conv(q.stem), explanation: conv(q.explanation || ''),
            options: [...q.options.map((o) => (q.format === 'html' ? o.text : plain(markdownToHtml(o.text)))), '', '', '', '', ''].slice(0, 5),
            answer: q.answer, answers: (q.answers || []).join('\n'), cards: q.links.cards, notes: q.links.notes,
          })
        } else {
          const s = await api.get(`/api/quiz-sets/${setId}`)
          setSet({ id: s.id, name: s.name, icon: s.icon, course_id: s.course.id })
          setDraft(emptyDraft())
        }
      } catch (e) { setErr(e) }
    })()
  }, [setId, qid])

  if (err) return <div className="studio"><ErrorBox error={err} /></div>
  if (!draft) return <div className="studio"><Spinner /></div>
  const up = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))
  const ready = plain(draft.stem) && (draft.type === 'mcq'
    ? draft.options.filter((o) => o.trim()).length >= 2 && draft.answer && draft.options[KEYS.indexOf(draft.answer)]?.trim()
    : draft.answers.split('\n').some((a) => a.trim()))
  const back = () => nav(`/quiz/${set.id}/manage`)

  const save = async (andNext) => {
    if (!ready || saving) return
    setSaving(true)
    try {
      const body = {
        set_id: set.id, type: draft.type, format: 'html', stem: draft.stem, explanation: draft.explanation,
        options: draft.options.map((o) => o.trim()), answer: draft.answer,
        answers: draft.answers.split('\n').map((a) => a.trim()).filter(Boolean),
        card_ids: draft.cards.map((c) => c.id), note_ids: draft.notes.map((n) => n.id),
      }
      if (isNew) await api.post('/api/questions', body)
      else await api.patch(`/api/questions/${qid}`, body)
      if (isNew && andNext) {
        toast(t('question_added'))
        setAdded((n) => n + 1)
        setDraft((d) => emptyDraft(d.type))
        setFormKey((k) => k + 1)
      } else {
        toast(t('saved'))
        back()
      }
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="studio">
      <header className="studio-top">
        <button className="icon-btn" onClick={back} aria-label={t('back')}><Icon name="left" /></button>
        <div className="studio-title">
          <b>{isNew ? t('new_question') : t('edit_question')}</b>
          <span className="small muted">{set.icon} {set.name}{added ? ` · ${t('n_added', { n: added })}` : ''}</span>
        </div>
        {isNew && <button className="btn btn-ghost studio-save-close" disabled={!ready || saving} onClick={() => save(false)}>{t('save_and_close')}</button>}
        <button className="btn btn-primary" disabled={!ready || saving} onClick={() => save(isNew)}>
          {isNew ? <><Icon name="plus" size={18} /> {t('save_and_next_q')}</> : t('save')}
        </button>
      </header>
      <div className="studio-grid">
        <div className="studio-form form" key={formKey}>
          <div className="segmented" role="group">
            <button type="button" className={draft.type === 'mcq' ? 'on' : ''} onClick={() => setDraft((d) => ({ ...d, type: 'mcq' }))}>{t('q_type_mcq')}</button>
            <button type="button" className={draft.type === 'blank' ? 'on' : ''} onClick={() => setDraft((d) => ({ ...d, type: 'blank' }))}>{t('q_type_blank')}</button>
          </div>
          <div className="field">
            <span className="field-label">{draft.type === 'mcq' ? t('q_vignette') : t('q_blank_sentence')}</span>
            <RichEditor value={draft.stem} onChange={up('stem')} minHeight={170} autoFocus label={t('q_vignette')}
              placeholder={draft.type === 'mcq' ? t('q_vignette_ph') : t('q_blank_ph')} />
            <span className="field-hint">{draft.type === 'mcq' ? t('q_vignette_hint') : t('q_blank_hint')}</span>
          </div>
          {draft.type === 'mcq' ? (
            <div className="field">
              <span className="field-label">{t('q_options')}</span>
              <div className="q-options-edit">
                {KEYS.map((k, i) => (
                  <label key={k} className={`q-opt-row ${draft.answer === k ? 'is-answer' : ''}`}>
                    <input type="radio" name="answer" checked={draft.answer === k} onChange={() => up('answer')(k)} aria-label={t('mark_correct', { k })} />
                    <span className="quiz-key">{k}</span>
                    <input value={draft.options[i]} placeholder={i < 2 ? t('q_option_ph') : t('q_option_optional')}
                      onChange={(e) => setDraft((d) => ({ ...d, options: d.options.map((o, j) => (j === i ? e.target.value : o)) }))} />
                  </label>
                ))}
              </div>
              <span className="field-hint">{t('q_options_hint')}</span>
            </div>
          ) : (
            <Field label={t('accepted_answers')} hint={t('q_answers_hint')}>
              <textarea rows={3} value={draft.answers} onChange={(e) => up('answers')(e.target.value)} placeholder={'ABCD2\nABCD²'} />
            </Field>
          )}
          <div className="field">
            <span className="field-label">{t('explanation')}</span>
            <RichEditor value={draft.explanation} onChange={up('explanation')} minHeight={140} label={t('explanation')} placeholder={t('q_explain_ph')} />
          </div>
          <LinkPicker courseId={set.course_id} cards={draft.cards} notes={draft.notes}
            onChange={(cards, notes) => setDraft((d) => ({ ...d, cards, notes }))} />
        </div>
        <aside className="studio-preview" aria-label={t('preview')}>
          <p className="small muted">{t('preview')}</p>
          <div className="panel quiz-stem prose card-content" dangerouslySetInnerHTML={{ __html: sanitize(draft.stem) || `<p class="muted">${t('q_vignette_ph')}</p>` }} />
          {draft.type === 'mcq' ? (
            <div className="quiz-options">
              {KEYS.map((k, i) => draft.options[i]?.trim() && (
                <div key={k} className={`quiz-option ${draft.answer === k ? 'right' : ''}`}><span className="quiz-key">{k}</span><span className="quiz-option-text">{draft.options[i]}</span></div>
              ))}
            </div>
          ) : (
            <div className="quiz-blank"><input disabled placeholder={draft.answers.split('\n')[0] || t('blank_ph')} /></div>
          )}
          {plain(draft.explanation) && <div className="panel quiz-explain prose" dangerouslySetInnerHTML={{ __html: sanitize(draft.explanation) }} />}
        </aside>
      </div>
    </div>
  )
}

function LinkPicker({ courseId, cards, notes, onChange }) {
  const { t } = useT()
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  useEffect(() => {
    const h = setTimeout(() => {
      api.get(`/api/courses/${courseId}/link-search?q=${encodeURIComponent(q)}`).then(setRes).catch(() => setRes(null))
    }, 250)
    return () => clearTimeout(h)
  }, [q, courseId])
  const cardIds = useMemo(() => new Set(cards.map((c) => c.id)), [cards])
  const noteIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes])
  return (
    <div className="field link-picker">
      <span className="field-label">{t('related_material')}</span>
      <span className="field-hint">{t('link_picker_hint')}</span>
      {(cards.length > 0 || notes.length > 0) && (
        <div className="chip-row">
          {cards.map((c) => <span key={`c${c.id}`} className="chip link-chip"><Icon name="layers" size={13} /> {c.front.slice(0, 60)}<button type="button" onClick={() => onChange(cards.filter((x) => x.id !== c.id), notes)} aria-label={t('remove')}>×</button></span>)}
          {notes.map((n) => <span key={`n${n.id}`} className="chip link-chip"><Icon name="book" size={13} /> {n.title || t('untitled_note')}<button type="button" onClick={() => onChange(cards, notes.filter((x) => x.id !== n.id))} aria-label={t('remove')}>×</button></span>)}
        </div>
      )}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('link_search_ph')} />
      {res && (res.cards.length > 0 || res.notes.length > 0) && (
        <ul className="link-results">
          {res.notes.filter((n) => !noteIds.has(n.id)).map((n) => (
            <li key={`n${n.id}`}><button type="button" onClick={() => onChange(cards, [...notes, n])}><Icon name="book" size={14} /> <span>{n.title || t('untitled_note')}</span> <Icon name="plus" size={14} /></button></li>
          ))}
          {res.cards.filter((c) => !cardIds.has(c.id)).map((c) => (
            <li key={`c${c.id}`}><button type="button" onClick={() => onChange([...cards, c], notes)}><Icon name="layers" size={14} /> <span>{c.front}</span> <small className="muted">{c.topic_name}</small> <Icon name="plus" size={14} /></button></li>
          ))}
        </ul>
      )}
    </div>
  )
}
