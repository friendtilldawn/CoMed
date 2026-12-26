// "Do together": the card in a chat, the picker that starts one, and the screen where everyone plays the same items.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import { cardHtml, renderMarkdown, sanitize } from '../render'
import Icon from './Icon'
import { Avatar } from './Social'
import { ConfirmButton, Empty, ErrorBox, Modal, Spinner } from './ui'
import { HighlighterButton, HlHtml, prefetchHighlights, useHighlighter } from './Highlights'
import { feedbackEmoji, QuestionTools, useQuestionStar } from './QuizTools'
import { ReportDialog } from './Reports'
import { captureStreak, StreakCelebration } from './Celebrate'
import { ChatFireMoment, Flame, StreakBadge } from './Fire'

const PRESETS = [3, 5, 10]
const html = (text, format) => (format === 'html' ? sanitize(text || '') : renderMarkdown(text || '').html)

/** 🔥 3 next to a chat's name. Nothing until the first day is done. */
export function ChatStreak({ streak }) {
  const { t } = useT()
  if (!streak?.current) return null
  return (
    <StreakBadge n={streak.current} today={streak.today} className="chat-streak" title={t(streak.today ? 'chat_streak_today' : 'chat_streak_keep', { n: streak.current })} />
  )
}

function Faces({ people }) {
  const { t } = useT()
  return (
    <span className="tg-faces">
      {people.map((p) => (
        <span key={p.id} className={`tg-face ${p.finished ? 'done' : ''} ${p.in_chat ? '' : 'gone'}`}
          title={`${p.display_name}: ${p.finished ? t('tg_finished_score', { n: p.correct, total: p.total }) : t('tg_progress', { n: p.answered })}`}>
          <Avatar user={p} size={28} />
          {p.finished && <span className="tg-tick"><Icon name="check" size={10} stroke={3} /></span>}
        </span>
      ))}
    </span>
  )
}

/** The Do together card inside a chat. */
export function TogetherCard({ s, onChanged }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  if (!s) return <div className="tg-card gone small muted">{t('tg_gone')}</div>
  const me = s.me
  const waiting = s.need_count - s.finished_count
  const cancel = async () => {
    try {
      const r = await api.post(`/api/together/${s.id}/cancel`)
      onChanged?.(r)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <div className={`tg-card st-${s.status}`}>
      <div className="tg-head">
        <span className="tg-icon">{s.icon || (s.kind === 'quiz' ? '⚡' : '🗂️')}</span>
        <span className="tg-head-main">
          <span className="small tg-label"><Flame size={14} /> {t('tg_title')}</span>
          <b>{s.title}</b>
          <span className="small muted">{t(s.kind === 'quiz' ? 'tg_n_questions' : 'tg_n_cards', { n: s.n })} · {t('tg_by', { name: s.starter?.display_name || '—' })}</span>
        </span>
      </div>
      <div className="tg-people">
        <Faces people={s.people} />
        <span className="small muted">
          {s.status === 'active' ? t('tg_done_of', { n: s.finished_count, total: s.need_count }) : s.status === 'done' ? t('tg_all_done') : t('tg_cancelled')}
        </span>
      </div>
      {s.status === 'active' && (
        <div className="tg-actions">
          {me && !me.finished && (
            <button className="btn btn-primary btn-small" onClick={() => nav(`/together/${s.id}`)}>
              <Icon name="bolt" size={15} /> {me.answered ? t('tg_continue', { n: me.answered, total: s.n }) : t('tg_start')}
            </button>
          )}
          {me?.finished && <span className="small tg-mine"><Icon name="check" size={14} /> {t('tg_you_scored', { n: me.correct, total: me.total })} · {t('tg_waiting_n', { n: waiting })}</span>}
          {!me && <span className="small muted">{t('tg_not_in')}</span>}
          {s.is_starter && (
            <ConfirmButton className="btn btn-ghost btn-small" confirmText={t('tg_cancel_confirm')} onConfirm={cancel}>{t('tg_cancel')}</ConfirmButton>
          )}
        </div>
      )}
      {s.status === 'done' && (
        <div className="tg-actions">
          <Link className="btn btn-ghost btn-small" to={`/together/${s.id}`}>{t('tg_see_results')}</Link>
        </div>
      )}
    </div>
  )
}

/** Pick what to do together: a quiz topic (first) or flashcards, and how many. */
export function TogetherPicker({ open, chat, onClose, onStarted }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const courses = useLoad(() => (open ? api.get('/api/courses') : Promise.resolve(null)), [open])
  const [kind, setKind] = useState('quiz')
  const [courseId, setCourseId] = useState(null)
  const [pick, setPick] = useState(null) // { set_id } | { topic_id } | { system_id }
  const [n, setN] = useState(5)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const list = courses.data || []
  const cid = courseId || (list.find((c) => c.active) || list[0])?.id
  const opts = useLoad(() => (open && cid ? api.get(`/api/together-options?course_id=${cid}`) : Promise.resolve(null)), [open, cid])
  useEffect(() => { setPick(null) }, [kind, cid])
  useEffect(() => { if (open) { setKind('quiz'); setPick(null); setN(5); setCustom('') } }, [open])
  const count = custom ? Math.max(1, Math.min(50, parseInt(custom, 10) || 1)) : n
  const o = opts.data
  const start = async () => {
    if (!pick) return
    setBusy(true)
    try {
      const r = await api.post('/api/together', { ...chat, kind, ...pick, n: count })
      onStarted?.(r)
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('tg_new')}
      footer={<button className="btn btn-primary" disabled={!pick || busy} onClick={start}><Flame size={17} /> {t('tg_send', { n: count })}</button>}>
      <div className="form tg-picker">
        <p className="small muted">{t('tg_new_hint')}</p>
        <div className="segmented" role="radiogroup" aria-label={t('tg_what')}>
          {['quiz', 'cards'].map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
              <Icon name={k === 'quiz' ? 'bolt' : 'layers'} size={15} /> {t(k === 'quiz' ? 'tab_quiz' : 'tg_flashcards')}
            </button>
          ))}
        </div>
        {courses.loading && !courses.data ? <Spinner /> : !list.length ? <Empty icon="book" title={t('tg_no_courses')} /> : (
          <>
            <label className="field">
              <span className="field-label">{t('course')}</span>
              <select value={cid || ''} onChange={(e) => setCourseId(Number(e.target.value))}>
                {list.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.title}</option>)}
              </select>
            </label>
            {!o ? <Spinner /> : kind === 'quiz' ? (
              o.sets.length ? (
                <ul className="pick-list tg-options" role="radiogroup">
                  {o.sets.map((x) => (
                    <li key={x.id}>
                      <button type="button" role="radio" aria-checked={pick?.set_id === x.id} className={pick?.set_id === x.id ? 'on' : ''} onClick={() => setPick({ set_id: x.id })}>
                        <span className="course-emoji">{x.icon || '⚡'}</span><span className="pick-title">{x.name}</span>
                        <span className="small muted">{t('n_questions', { n: x.total })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="small muted">{t('tg_no_quiz')}</p>
            ) : o.systems.length ? (
              <ul className="pick-list tg-options" role="radiogroup">
                {o.systems.map((s) => (
                  <li key={s.id}>
                    {s.whole ? (
                      <button type="button" role="radio" aria-checked={pick?.system_id === s.id} className={`tg-sys ${pick?.system_id === s.id ? 'on' : ''}`} onClick={() => setPick({ system_id: s.id })}>
                        <span className="course-emoji">{s.icon}</span><span className="pick-title">{s.name}</span>
                        <span className="small muted">{t('tg_all_cards', { n: s.total })}</span>
                      </button>
                    ) : <p className="tg-sys-head"><span className="course-emoji">{s.icon}</span> <b>{s.name}</b></p>}
                    <ul className="tg-subs">
                      {s.subtopics.map((x) => (
                        <li key={x.id}>
                          <button type="button" role="radio" aria-checked={pick?.topic_id === x.id} className={pick?.topic_id === x.id ? 'on' : ''} onClick={() => setPick({ topic_id: x.id })}>
                            <span className="pick-title">{x.name}</span><span className="small muted">{t('n_cards', { n: x.total })}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : <p className="small muted">{t('tg_no_cards')}</p>}
            <div className="field">
              <span className="field-label">{t(kind === 'quiz' ? 'tg_how_many_q' : 'tg_how_many_c')}</span>
              <div className="tg-count">
                {PRESETS.map((p) => (
                  <button key={p} type="button" className={`chip ${!custom && n === p ? 'chip-active' : ''}`} onClick={() => { setN(p); setCustom('') }}>{p}</button>
                ))}
                <input className={`tg-custom ${custom ? 'on' : ''}`} inputMode="numeric" pattern="[0-9]*" placeholder={t('tg_other')} value={custom}
                  aria-label={t('tg_other')} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 2))} />
              </div>
              <span className="field-hint">{t('tg_count_hint')}</span>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function People({ s }) {
  const { t } = useT()
  const sorted = [...s.people].sort((a, b) => (b.finished - a.finished) || ((b.correct ?? -1) - (a.correct ?? -1)))
  return (
    <ul className="tg-results">
      {sorted.map((p) => (
        <li key={p.id} className={p.finished ? 'done' : ''}>
          <Avatar user={p} size={34} />
          <b>{p.display_name}</b>
          {p.finished ? <span className="tg-score">{p.correct}/{p.total}</span> : <span className="small muted">{p.in_chat ? t('tg_progress', { n: p.answered }) : t('tg_left_chat')}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Where everyone else is: little faces riding along the progress bar. */
function TrackFaces({ people, n, meId }) {
  const { t } = useT()
  const others = people.filter((p) => p.id !== meId && p.in_chat)
  if (!others.length) return null
  return (
    <div className="tg-track-faces" aria-label={others.map((p) => `${p.display_name}: ${p.finished ? t('tg_finished_score', { n: p.correct, total: p.total }) : t('tg_progress', { n: p.answered })}`).join(', ')}>
      {others.map((p, k) => (
        <span key={p.id} className={`tg-rider ${p.finished ? 'done' : ''}`} style={{ left: `${Math.min(1, p.answered / Math.max(1, n)) * 100}%`, zIndex: 10 + k }}
          title={`${p.display_name}: ${p.finished ? t('tg_finished_score', { n: p.correct, total: p.total }) : t('tg_progress', { n: p.answered })}`}>
          <Avatar user={p} size={22} />
          {p.finished && <span className="tg-tick"><Icon name="check" size={9} stroke={3} /></span>}
        </span>
      ))}
    </div>
  )
}

/** /together/:id — play the session, then see how everyone did. */
export default function TogetherPlay() {
  const { id } = useParams()
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const hl = useHighlighter()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [i, setI] = useState(0)
  const [choice, setChoice] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reportCard, setReportCard] = useState(false)
  const reportRef = useRef(null)
  const load = useCallback(async () => {
    try {
      const d = await api.get(`/api/together/${id}`)
      setData(d)
      setI(d.items.findIndex((x) => !d.answers[String(x.id)]))
    } catch (e) {
      setError(e)
    }
  }, [id])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!data?.items?.length) return
    prefetchHighlights(data.kind === 'quiz' ? 'question' : 'card', data.items.map((x) => x.id))
  }, [data?.items, data?.kind]) // eslint-disable-line react-hooks/exhaustive-deps
  const playing = data && data.can_play && i >= 0 && i < data.items.length
  // Keep everyone's progress fresh: while playing (the faces on the bar) and while waiting for the others.
  useEffect(() => {
    if (!data || data.status !== 'active') return
    const h = setInterval(async () => {
      try {
        const fresh = await api.get(`/api/together/${id}`)
        setData((d) => (playing ? { ...d, people: fresh.people, status: fresh.status, finished_count: fresh.finished_count, need_count: fresh.need_count } : fresh))
      } catch { /* next time */ }
    }, playing ? 6000 : 5000)
    return () => clearInterval(h)
  }, [data?.status, playing, id]) // eslint-disable-line react-hooks/exhaustive-deps
  const item = playing ? data.items[i] : null
  const cardFront = useMemo(() => (item && data.kind === 'cards' ? cardHtml(item, 'front') : ''), [item, data?.kind]) // eslint-disable-line react-hooks/exhaustive-deps
  const cardBack = useMemo(() => (item && data.kind === 'cards' ? cardHtml(item, 'back') : ''), [item, data?.kind]) // eslint-disable-line react-hooks/exhaustive-deps
  const setItem = useCallback((nx) => setData((d) => ({ ...d, items: d.items.map((x) => (x.id === nx.id ? nx : x)) })), [])
  const starQuestion = useQuestionStar(data?.kind === 'quiz' ? item : null, setItem)
  const star = async () => {
    if (!item) return
    if (data.kind === 'quiz') return starQuestion()
    const v = !item.flagged
    setItem({ ...item, flagged: v ? 1 : 0 })
    try { await api.post(`/api/cards/${item.id}/flag`, { value: v }) } catch (e) { setItem({ ...item }); toast(errorText(e), 'error') }
  }

  const send = async (body) => {
    setBusy(true)
    try {
      const r = await api.post(`/api/together/${id}/answer`, { item_id: item.id, ...body })
      captureStreak(r)
      setResult(r)
      setData((d) => ({ ...d, ...r.session, answers: { ...d.answers, [String(item.id)]: { correct: r.correct } }, streak: r.streak || d.streak }))
      return r
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const next = () => {
    const nx = data.items.findIndex((x, k) => k > i && !data.answers[String(x.id)])
    setI(nx)
    setChoice(''); setResult(null); setRevealed(false)
    if (nx < 0) setData((d) => ({ ...d, can_play: false }))
    window.scrollTo({ top: 0 })
  }
  const grade = async (knew) => {
    const r = await send({ knew })
    if (r) next()
  }

  useEffect(() => {
    const onKey = (e) => {
      if (!playing || e.target.closest('[role="dialog"]')) return
      if (e.key === 'Escape') { nav(data.chat_url); return }
      const typing = e.target.closest('input, textarea')
      const low = e.key.toLowerCase()
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (low === 'f') { star(); return }
        if (low === 'r') { data.kind === 'quiz' ? reportRef.current?.() : setReportCard(true); return }
      }
      if (data.kind === 'quiz') {
        if (e.key === 'Enter') { e.preventDefault(); if (result) next(); else if (choice.trim() && !busy) send({ given: choice }); return }
        if (typing || result || item.type !== 'mcq') return
        const k = e.key.toUpperCase()
        const idx = 'ABCDE'.indexOf(k) >= 0 ? 'ABCDE'.indexOf(k) : ['1', '2', '3', '4', '5'].indexOf(e.key)
        if (idx >= 0 && idx < item.options.length) setChoice('ABCDE'[idx])
      } else if (!typing) {
        if (!revealed && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setRevealed(true) }
        else if (revealed && !busy && e.key === '1') grade(false)
        else if (revealed && !busy && e.key === '2') grade(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  if (error) return <div className="study study-center"><ErrorBox error={error} onRetry={load} /></div>
  if (!data) return <div className="study"><Spinner /></div>
  const back = () => nav(data.chat_url)
  const done = Object.keys(data.answers).length

  if (!playing) {
    const me = data.me
    const waiting = data.people.filter((p) => p.in_chat && !p.finished)
    return (
      <div className="study study-center">
        <StreakCelebration />
        <ChatFireMoment scope={data.chat_url} streak={data.status === 'done' ? data.streak : null} />
        <div className="done-card tg-done">
          <span className="done-icon">{data.status === 'done' ? <Flame size={40} days={data.streak?.current || 1} /> : data.status === 'cancelled' ? <Icon name="x" size={30} /> : <Flame size={36} lit={false} />}</span>
          <p className="small muted">{data.icon} {data.title}</p>
          <h1>{data.status === 'done' ? t('tg_all_done') : data.status === 'cancelled' ? t('tg_cancelled') : me?.finished ? t('tg_you_done') : t('tg_title')}</h1>
          {me?.finished && <p className="big-score">{me.correct}/{me.total}</p>}
          {data.status === 'done' && data.streak?.current > 0 && <p className="tg-streak-line"><StreakBadge n={data.streak.current} today={data.streak.today} /> {t('tg_streak_days', { n: data.streak.current })}</p>}
          {data.status === 'active' && waiting.length > 0 && <p className="muted">{t('tg_waiting_for', { names: waiting.map((p) => p.display_name).join(', ') })}</p>}
          {!data.participant && <p className="muted">{t('tg_not_in')}</p>}
          <People s={data} />
          <div className="row-actions center">
            <button className="btn btn-primary" onClick={back}><Icon name="chat" size={16} /> {t('tg_back_to_chat')}</button>
          </div>
        </div>
      </div>
    )
  }

  const head = <p className="small muted quiz-q-head"><Flame size={14} /> {t('tg_title')} · {data.icon} {data.title}</p>
  return (
    <div className="study quiz-practice tg-play">
      <header className="study-top">
        <button className="icon-btn" onClick={back} aria-label={t('close')}><Icon name="x" /></button>
        <div className="tg-track">
          <div className="study-progress"><div style={{ width: `${(done / data.n) * 100}%` }} /></div>
          <TrackFaces people={data.people} n={data.n} meId={data.me?.id} />
        </div>
        <span className="study-count">{Math.min(done + (result ? 0 : 1), data.n)}/{data.n}</span>
        <HighlighterButton />
        {data.kind === 'quiz' ? (
          <QuestionTools q={item} onStar={star} reportRef={reportRef} />
        ) : (
          <>
            <button className="icon-btn" onClick={() => setReportCard(true)} aria-label={t('flag_card')} title={`${t('flag_card')} (R)`}><Icon name="flag" /></button>
            <button className={`icon-btn star ${item.flagged ? 'on' : ''}`} onClick={star} aria-pressed={!!item.flagged} aria-label={t('flag')} title={`${t('flag')} (F)`}><Icon name="star" /></button>
            <ReportDialog card={item} open={reportCard} onClose={() => setReportCard(false)} />
          </>
        )}
      </header>
      {data.kind === 'quiz' ? (
        <div className="quiz-q">
          {head}
          <HlHtml kind="question" itemId={item.id} scope="stem" html={html(item.stem, item.format)} className="panel quiz-stem prose card-content" />
          {item.type === 'mcq' ? (
            <div className="quiz-options" role="radiogroup">
              {item.options.map((o) => {
                const state = !result ? (choice === o.key ? 'picked' : '') : o.key === result.answer ? 'right' : choice === o.key ? 'wrong' : 'faded'
                return (
                  <button key={o.key} role="radio" aria-checked={choice === o.key} disabled={!!result} className={`quiz-option ${state}`} onClick={() => !hl.mode && setChoice(o.key)}>
                    <span className="quiz-key">{o.key}</span>
                    <HlHtml as="span" kind="question" itemId={item.id} scope={`opt-${o.key}`} html={html(o.text, item.format)} className="quiz-option-text" />
                    {result && o.key === result.answer && <Icon name="check" size={18} />}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="quiz-blank">
              <input value={choice} onChange={(e) => setChoice(e.target.value)} disabled={!!result} placeholder={t('blank_ph')} autoComplete="off" autoFocus
                className={result ? (result.correct ? 'right' : 'wrong') : ''} />
            </div>
          )}
          {result && (
            <div className={`quiz-feedback ${result.correct ? 'ok' : 'no'}`} role="status">
              <span className="fb-emoji" aria-hidden="true">{feedbackEmoji(result.correct, item.id + done)}</span>
              <b>{result.correct ? t('correct_excl') : t('not_quite')}</b>
              {!result.correct && item.type === 'mcq' && <span> {t('answer_is', { a: result.answer })}</span>}
              {item.type === 'blank' && <span> {t('accepted_answers')}: {(result.answers || []).join(' · ')}</span>}
            </div>
          )}
          {result?.explanation && (
            <section className="panel quiz-explain">
              <h3>{t('explanation')}</h3>
              <HlHtml kind="question" itemId={item.id} scope="explain" html={html(result.explanation, result.format)} className="prose" />
            </section>
          )}
        </div>
      ) : (
        <div className="quiz-q">
          {head}
          <article className={`flashcard side-${revealed ? 'back' : 'front'} tg-flash`} key={`${item.id}-${revealed}`}>
            <div className="flashcard-meta"><span className="muted small flashcard-topic">{item.system_icon} {item.topic_name}</span></div>
            <HlHtml kind="card" itemId={item.id} scope="card" html={revealed ? cardBack : cardFront} className="prose card-content" />
          </article>
        </div>
      )}
      <div className="reveal-bar quiz-bar">
        {data.kind === 'quiz' ? (
          !result
            ? <button className="btn btn-primary btn-lg grow" disabled={!choice.trim() || busy} onClick={() => send({ given: choice })}>{t('check_answer')} <kbd className="desk-kbd">Enter</kbd></button>
            : <button className="btn btn-primary btn-lg grow" onClick={next}>{done < data.n ? t('next_question') : t('see_results')} <kbd className="desk-kbd">Enter</kbd></button>
        ) : !revealed ? (
          <button className="btn btn-primary btn-lg grow" onClick={() => setRevealed(true)}>{t('show_answer')} <kbd className="desk-kbd">Space</kbd></button>
        ) : (
          <>
            <button className="btn btn-lg grow tg-no" disabled={busy} onClick={() => grade(false)}>❌ {t('tg_didnt_know')} <kbd className="desk-kbd">1</kbd></button>
            <button className="btn btn-primary btn-lg grow" disabled={busy} onClick={() => grade(true)}>✅ {t('tg_knew')} <kbd className="desk-kbd">2</kbd></button>
          </>
        )}
      </div>
    </div>
  )
}
