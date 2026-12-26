import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, qs } from '../api'
import CardEditor from '../components/CardEditor'
import { ReportDialog } from '../components/Reports'
import Icon from '../components/Icon'
import { QuizAfterLearn } from '../components/TopicQuiz'
import { captureStreak, StreakCelebration } from '../components/Celebrate'
import { RATING_EMOJI, SwipeCard, SwipeTutorial, useSwipeEnabled } from '../components/Swipe'
import { HighlighterButton, HlHtml, prefetchHighlights, useHighlighter } from '../components/Highlights'
import { useStudyClock } from '../components/studyClock'
import { CategoryChip, ErrorBox, Spinner } from '../components/ui'
import { useAuth, useT, useToast } from '../context'
import { cardHtml, cardPreview } from '../render'
import { CATEGORIES, formatDuration, formatInterval, shuffle } from '../util'

const RATINGS = [
  { r: 1, key: 'again', cls: 'g-again' },
  { r: 2, key: 'hard', cls: 'g-hard' },
  { r: 3, key: 'good', cls: 'g-good' },
  { r: 4, key: 'easy', cls: 'g-easy' },
]

function useKeys(handler) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest('input, textarea, select, [role="dialog"]')) return
      ref.current(e)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}

function scopeParams(sp) {
  return { topic_id: sp.get('topic_id') || undefined, system_id: sp.get('system_id') || undefined, course_id: sp.get('course_id') || undefined,
    focus: sp.get('focus') || undefined }
}

/** Where "Finish" / close goes. A session on one subtopic goes back to its topic's roadmap (not into the
 *  subtopic page), with that bubble highlighted. */
function exitPath(sp, systemId) {
  if (sp.get('topic_id') && systemId) return `/systems/${systemId}?from=${sp.get('topic_id')}`
  if (sp.get('topic_id')) return `/topics/${sp.get('topic_id')}`
  if (sp.get('system_id')) return `/systems/${sp.get('system_id')}`
  if (sp.get('course_id')) return `/courses/${sp.get('course_id')}`
  return '/'
}

// ------------------------------------------------------------------ shared pieces
function StudyTop({ onExit, done, total, label, children }) {
  const { t } = useT()
  const p = total ? Math.min(1, done / total) : 0
  return (
    <header className="study-top">
      <button className="icon-btn" onClick={onExit} aria-label={t('close')}>
        <Icon name="x" />
      </button>
      <div className="study-progress" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${p * 100}%` }} />
      </div>
      <span className="study-count">{label}</span>
      {children}
    </header>
  )
}

function Flashcard({ card, side, phaseLabel }) {
  const html = useMemo(() => cardHtml(card, side), [card, side])
  return (
    <article className={`flashcard side-${side}`} key={`${card.id}-${side}`}>
      <div className="flashcard-meta">
        <CategoryChip category={card.category} />
        <span className="muted small flashcard-topic">{card.system_icon} {card.topic_name}</span>
        {phaseLabel && <span className="phase-label small">{phaseLabel}</span>}
      </div>
      <HlHtml kind="card" itemId={card.id} scope="card" html={html} className="prose card-content" />
    </article>
  )
}

function GradeBar({ card, onGrade }) {
  const { t, lang } = useT()
  return (
    <div className="grade-bar">
      {RATINGS.map(({ r, key, cls }) => (
        <button key={r} className={`grade ${cls}`} onClick={() => onGrade(r)}>
          <span className="grade-int">{formatInterval(card.intervals?.[r], lang)}</span>
          <span className="grade-label"><span className="grade-emoji" aria-hidden="true">{RATING_EMOJI[r]}</span> {t('rate_' + key)}</span>
          <kbd>{r}</kbd>
        </button>
      ))}
    </div>
  )
}

function RevealBar({ onReveal, label }) {
  const { t } = useT()
  return (
    <div className="grade-bar">
      <button className="btn btn-primary btn-lg btn-block reveal" onClick={onReveal}>
        {label || t('show_answer')} <kbd>Space</kbd>
      </button>
    </div>
  )
}

function CardTools({ card, onEdited, onFlag, onSkip, onHidden, reportRef }) {
  const { t } = useT()
  const [editing, setEditing] = useState(false)
  const [reporting, setReporting] = useState(false)
  if (reportRef) reportRef.current = () => setReporting(true)
  return (
    <>
      <button className="icon-btn" onClick={() => setReporting(true)} aria-label={t('flag_card')} title={`${t('flag_card')} (R)`}>
        <Icon name="flag" />
      </button>
      <ReportDialog card={card} open={reporting} onClose={() => setReporting(false)} onHidden={onHidden} />
      {onSkip && (
        <button className="icon-btn" onClick={onSkip} aria-label={t('skip_card')} title={`${t('skip_card')} (S)`}>
          <Icon name="fastforward" />
        </button>
      )}
      <button className={`icon-btn star ${card.flagged ? 'on' : ''}`} onClick={onFlag} aria-label={t('flag')} title={`${t('flag')} (F)`}>
        <Icon name="star" />
      </button>
      {card.can_edit && (
        <button className="icon-btn" onClick={() => setEditing(true)} aria-label={t('edit')} title={`${t('edit')} (E)`}>
          <Icon name="edit" />
        </button>
      )}
      <CardEditor
        open={editing}
        onClose={() => setEditing(false)}
        topicId={card.topic_id}
        card={card}
        onSaved={async () => {
          const fresh = await api.get(`/api/cards/${card.id}`)
          onEdited({ ...card, ...fresh })
        }}
      />
    </>
  )
}

// Put the current card off until tomorrow, then drop it from this session.
function useSkip(card, drop) {
  const { t, errorText } = useT()
  const toast = useToast()
  return useCallback(async () => {
    if (!card) return
    try {
      await api.post('/api/study/skip', { card_id: card.id })
      drop(card)
      toast(t('skipped_until_tomorrow'))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }, [card, drop, t, toast, errorText])
}

function useFlag(card, setCard) {
  return useCallback(async () => {
    if (!card) return
    const v = !card.flagged
    setCard({ ...card, flagged: v ? 1 : 0 })
    await api.post(`/api/cards/${card.id}/flag`, { value: v })
  }, [card, setCard])
}

// ------------------------------------------------------------------ LEARN ("study from zero")
export function LearnSession() {
  const [sp] = useSearchParams()
  const { t, lang, errorText } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const settings = user.settings
  const [size, setSize] = useState(Number(sp.get('size')) || settings.batch_size)
  const [phase, setPhase] = useState('loading')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [idx, setIdx] = useState(0)
  const [queue, setQueue] = useState([])
  useEffect(() => { prefetchHighlights('card', queue.map((c) => c.id)) }, [queue])
  const [revealed, setRevealed] = useState(false)
  const [results, setResults] = useState({})
  const [answered, setAnswered] = useState(0)
  const [loadedSize, setLoadedSize] = useState(null)
  const shownAt = useRef(Date.now())
  const exit = () => nav(exitPath(sp, data?.scope?.topic?.system_id || data?.cards?.[0]?.system_id))

  const load = useCallback(
    async (override = false, autoStart = false) => {
      setPhase('loading')
      try {
        const d = await api.get('/api/study/learn' + qs({ ...scopeParams(sp), size, override: override ? 1 : undefined }))
        setData(d)
        setLoadedSize(size)
        setIdx(0)
        setResults({})
        setAnswered(0)
        if (!d.cards.length) setPhase(d.remaining_new > 0 && d.daily_remaining === 0 ? 'limit' : 'empty')
        else setPhase(autoStart ? 'read' : 'intro')
      } catch (e) {
        setError(e)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sp, size],
  )
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cards = data?.cards || []
  useEffect(() => { if (data?.cards) prefetchHighlights('card', data.cards.map((c) => c.id)) }, [data])
  const startQuiz = () => {
    setQueue(settings.shuffle_quiz ? shuffle(cards) : [...cards])
    setRevealed(false)
    shownAt.current = Date.now()
    setPhase('quiz')
  }
  const current = phase === 'quiz' ? queue[0] : cards[idx]
  const setCurrent = (c) => {
    if (phase === 'quiz') setQueue((q) => [c, ...q.slice(1)])
    else setData((d) => ({ ...d, cards: d.cards.map((x) => (x.id === c.id ? c : x)) }))
  }
  const flag = useFlag(current, setCurrent)
  const swipe = useSwipeEnabled()
  const hl = useHighlighter()
  useStudyClock('cards', current?.course_id, phase === 'read' || phase === 'quiz')
  const reportRef = useRef(null)
  const dropCard = useCallback((c) => {
    if (phase === 'quiz') {
      setQueue((q) => {
        const next = q.filter((x) => x.id !== c.id)
        if (!next.length) setTimeout(() => setPhase('summary'), 0)
        return next
      })
      setRevealed(false)
      shownAt.current = Date.now()
    }
    setData((d) => {
      const left = d.cards.filter((x) => x.id !== c.id)
      if (phase === 'read') {
        if (!left.length) setTimeout(() => setPhase('empty'), 0)
        else setIdx((i) => Math.min(i, left.length - 1))
      }
      return { ...d, cards: left, remaining_new: Math.max(0, d.remaining_new - 1) }
    })
  }, [phase])
  const skip = useSkip(current, dropCard)

  const grade = async (rating) => {
    const card = queue[0]
    try {
      const r = await api.post('/api/study/answer', { card_id: card.id, rating, mode: 'learn', elapsed_ms: Math.min(60000, Date.now() - shownAt.current) })
      captureStreak(r)
      setResults((m) => ({ ...m, [card.id]: m[card.id] ?? rating }))
      setAnswered((n) => n + 1)
      const rest = queue.slice(1)
      const next = rating === 1 ? [...rest, { ...card, intervals: r.intervals }] : rest
      setQueue(next)
      setRevealed(false)
      shownAt.current = Date.now()
      if (!next.length) setPhase('summary')
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  useKeys((e) => {
    if (e.key === 'Escape') return exit()
    if (phase === 'read') {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        idx < cards.length - 1 ? setIdx(idx + 1) : startQuiz()
      } else if (e.key === 'ArrowLeft' && idx > 0) setIdx(idx - 1)
      else if (e.key === 's') skip()
    } else if (phase === 'quiz') {
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key))
      else if (e.key === 'f') flag()
      else if (e.key === 's') skip()
      else if (e.key === 'r') reportRef.current?.()
    } else if (phase === 'intro' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      size === loadedSize ? setPhase('read') : load(false, true)
    }
  })

  if (error) return <div className="study"><ErrorBox error={error} onRetry={() => load()} /></div>
  if (phase === 'loading') return <div className="study"><Spinner /></div>

  const topicName = data?.scope?.topic?.name || cards[0]?.topic_name || ''

  if (phase === 'empty' || phase === 'limit')
    return (
      <div className="study study-center">
        <div className="done-card">
          <span className="done-icon"><Icon name={phase === 'limit' ? 'calendar' : 'check'} size={34} /></span>
          <h1>{phase === 'limit' ? t('daily_limit_reached') : t('no_new_cards')}</h1>
          <p className="muted">{phase === 'limit' ? t('daily_limit_hint') : data?.focus_done ? t('focus_done_hint') : t('no_new_cards_hint')}</p>
          {phase === 'empty' && <QuizAfterLearn systemId={sp.get('system_id') || data?.scope?.topic?.system_id} />}
          <div className="row-actions center">
            {phase === 'limit' && <button className="btn btn-primary" onClick={() => load(true, true)}>{t('learn_anyway')}</button>}
            <Link className="btn btn-ghost" to="/study/review">{t('nav_review')}</Link>
            <button className="btn btn-ghost" onClick={exit}>{t('back')}</button>
          </div>
        </div>
      </div>
    )

  if (phase === 'intro')
    return (
      <div className="study study-center">
        <div className="done-card intro-card">
          <p className="muted small">{t('study_from_zero')}</p>
          <h1>{topicName}</h1>
          <ol className="intro-steps">
            <li><b>{t('intro_read')}</b><span>{t('intro_read_hint')}</span></li>
            <li><b>{t('intro_quiz')}</b><span>{t('intro_quiz_hint')}</span></li>
          </ol>
          <div className="stepper">
            <span>{t('cards_per_batch')}</span>
            <div className="stepper-ctl">
              <button onClick={() => setSize((s) => Math.max(2, s - 1))} aria-label="−">−</button>
              <b>{size}</b>
              <button onClick={() => setSize((s) => Math.min(30, s + 1))} aria-label="+">+</button>
            </div>
          </div>
          <p className="small muted">{t('new_remaining', { n: data.remaining_new })}</p>
          <div className="row-actions center">
            <button className="btn btn-primary btn-lg" onClick={() => (size === loadedSize ? setPhase('read') : load(false, true))}>
              {t('start_reading')} <kbd className="desk-kbd">Enter</kbd>
            </button>
            <button className="btn btn-ghost" onClick={exit}>{t('back')}</button>
          </div>
        </div>
      </div>
    )

  if (phase === 'summary') {
    const firstTry = cards.filter((c) => results[c.id] > 1).length
    const missed = cards.filter((c) => results[c.id] === 1)
    const more = Math.max(0, data.remaining_new - cards.length)
    return (
      <div className="study study-center">
        <StreakCelebration />
        <div className="done-card">
          <span className="done-icon"><Icon name="check" size={34} /></span>
          <h1>{t('batch_done')}</h1>
          <p className="big-score">{firstTry}/{cards.length}</p>
          <p className="muted">{t('first_try_correct')}</p>
          {missed.length > 0 && (
            <div className="missed">
              <p className="small"><b>{t('review_these')}</b></p>
              <ul>{missed.map((c) => <li key={c.id}>{cardPreview(c).slice(0, 90)}</li>)}</ul>
            </div>
          )}
          <p className="small muted">{t('learned_cards_return')}</p>
          {more === 0 && <QuizAfterLearn systemId={cards[0]?.system_id} />}
          <div className="row-actions center">
            {more > 0 && <button className="btn btn-primary" onClick={() => load(false, true)}>{t('next_batch', { n: Math.min(size, more) })}</button>}
            <button className="btn btn-ghost" onClick={exit}>{t('finish')}</button>
          </div>
        </div>
      </div>
    )
  }

  const total = cards.length * 2
  const doneCount = phase === 'read' ? idx : cards.length + Math.min(cards.length, cards.length - queue.length)
  return (
    <div className="study">
      <StudyTop onExit={exit} done={doneCount} total={total} label={phase === 'read' ? `${idx + 1}/${cards.length}` : `${queue.length}`}>
        {current && <HighlighterButton />}
        {current && <CardTools card={current} onEdited={setCurrent} onFlag={flag} onSkip={skip} onHidden={() => dropCard(current)} reportRef={reportRef} />}
      </StudyTop>
      <div className="stage">
        {phase === 'read' && (
          <>
            <div className="phase-dots" aria-hidden="true">
              {cards.map((c, i) => <span key={c.id} className={i === idx ? 'on' : i < idx ? 'past' : ''} />)}
            </div>
            <Flashcard card={current} side="back" phaseLabel={t('reading')} />
          </>
        )}
        {phase === 'quiz' && current && (
          <SwipeCard enabled={swipe && !hl.mode} armed={revealed} onTap={() => setRevealed(true)} onSwipe={grade} resetKey={`${current.id}-${queue.length}-${revealed}`}>
            <Flashcard card={current} side={revealed ? 'back' : 'front'} phaseLabel={t('quiz')} />
          </SwipeCard>
        )}
      </div>
      {phase === 'read' ? (
        <div className="grade-bar read-bar">
          <button className="btn btn-ghost btn-lg" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
            <Icon name="left" />
          </button>
          {idx < cards.length - 1 ? (
            <button className="btn btn-primary btn-lg grow" onClick={(e) => { e.currentTarget.blur(); setIdx(idx + 1) }}>
              {t('next_card')} <Icon name="right" /> <kbd className="desk-kbd">Space</kbd>
            </button>
          ) : (
            <button className="btn btn-amber btn-lg grow" onClick={(e) => { e.currentTarget.blur(); startQuiz() }}>
              {t('start_quiz')} <Icon name="bolt" /> <kbd className="desk-kbd">Space</kbd>
            </button>
          )}
        </div>
      ) : revealed ? (
        <GradeBar card={current} onGrade={grade} />
      ) : (
        <RevealBar onReveal={() => setRevealed(true)} label={swipe ? t('tap_to_show') : null} />
      )}
      {phase === 'quiz' && answered === 0 && <p className="hint-line small muted">{t('quiz_hint')}</p>}
      <SwipeTutorial show={swipe && phase === 'quiz' && revealed} />
    </div>
  )
}

// ------------------------------------------------------------------ REVIEW
export function ReviewSession() {
  const [sp] = useSearchParams()
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [state, setState] = useState({ loading: true })
  const [queue, setQueue] = useState([])
  useEffect(() => { prefetchHighlights('card', queue.map((c) => c.id)) }, [queue])
  const [revealed, setRevealed] = useState(false)
  const [stats, setStats] = useState({ done: 0, again: 0, ms: 0 })
  const [initialTotal, setInitialTotal] = useState(0)
  const shownAt = useRef(Date.now())
  const systemOf = useRef(null)
  if (!systemOf.current && queue[0]?.system_id) systemOf.current = queue[0].system_id
  const exit = () => nav(exitPath(sp, systemOf.current))
  const ahead = Number(sp.get('ahead')) || 0

  const load = useCallback(async () => {
    setState({ loading: true })
    try {
      const d = await api.get('/api/study/review' + qs({ ...scopeParams(sp), ahead: sp.get('ahead') || undefined }))
      setQueue(d.cards)
      setInitialTotal(d.cards.length)
      setState({ loading: false, nextIn: d.next_learning_in, total: d.total_due, aheadCounts: d.ahead_counts || {} })
      setRevealed(false)
      shownAt.current = Date.now()
    } catch (e) {
      setState({ loading: false, error: e })
    }
  }, [sp])
  useEffect(() => {
    load()
  }, [load])

  const current = queue[0]
  const setCurrent = (c) => setQueue((q) => [c, ...q.slice(1)])
  const flag = useFlag(current, setCurrent)
  const swipe = useSwipeEnabled()
  const hl = useHighlighter()
  useStudyClock('cards', current?.course_id, !!current)
  const reportRef = useRef(null)
  const dropCard = useCallback((c) => {
    setQueue((q) => q.filter((x) => x.id !== c.id))
    setInitialTotal((n) => Math.max(0, n - 1))
    setRevealed(false)
    shownAt.current = Date.now()
  }, [])
  const skip = useSkip(current, dropCard)

  const grade = async (rating) => {
    const card = queue[0]
    const elapsed = Math.min(60000, Date.now() - shownAt.current)
    try {
      const r = await api.post('/api/study/answer', { card_id: card.id, rating, mode: ahead ? 'ahead' : 'review', elapsed_ms: elapsed })
      captureStreak(r)
      if (r.leech) toast(t('leech_warning'), 'warn')
      setStats((s) => ({ done: s.done + 1, again: s.again + (rating === 1 ? 1 : 0), ms: s.ms + elapsed }))
      const rest = queue.slice(1)
      setQueue(r.due_in < 20 * 60 ? [...rest, { ...card, intervals: r.intervals, state: r.state }] : rest)
      setRevealed(false)
      shownAt.current = Date.now()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const undo = async () => {
    try {
      const r = await api.post('/api/study/undo')
      if (!r.card) return
      setQueue((q) => [r.card, ...q.filter((x) => x.id !== r.card.id)])
      setStats((s) => ({ ...s, done: Math.max(0, s.done - 1) }))
      setRevealed(false)
      toast(t('undone'))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  useKeys((e) => {
    if (e.key === 'Escape') return exit()
    if (!current) return
    if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault()
      setRevealed(true)
    } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key))
    else if (e.key === 'u' || e.key === 'z') undo()
    else if (e.key === 'f') flag()
    else if (e.key === 's') skip()
    else if (e.key === 'r') reportRef.current?.()
  })

  if (state.loading) return <div className="study"><Spinner /></div>
  if (state.error) return <div className="study"><ErrorBox error={state.error} onRetry={load} /></div>

  if (!current) {
    const acc = stats.done ? Math.round(((stats.done - stats.again) / stats.done) * 100) : null
    return (
      <div className="study study-center">
        {stats.done > 0 && <StreakCelebration />}
        <div className="done-card">
          <span className="done-icon"><Icon name="check" size={34} /></span>
          <h1>{stats.done ? t('review_done') : t('nothing_due')}</h1>
          {stats.done > 0 && (
            <div className="sheet-stats">
              <div><b>{stats.done}</b><span>{t('reviewed')}</span></div>
              <div><b>{acc}%</b><span>{t('accuracy')}</span></div>
              <div><b>{formatDuration(stats.ms, lang)}</b><span>{t('time')}</span></div>
            </div>
          )}
          {state.nextIn != null && <p className="muted small">{t('next_learning_in', { t: formatInterval(state.nextIn, lang) })}</p>}
          <ReviewAhead counts={state.aheadCounts} sp={sp} onPick={() => setStats({ done: 0, again: 0, ms: 0 })} />
          <div className="row-actions center">
            {state.nextIn != null && <button className="btn btn-ghost" onClick={load}>{t('check_again')}</button>}
            {stats.done > 0 && <button className="btn btn-ghost" onClick={undo}><Icon name="undo" size={18} /> {t('undo')}</button>}
            <Link className="btn btn-primary" to={sp.get('topic_id') || sp.get('system_id') || sp.get('course_id') ? `/study/learn${qs(scopeParams(sp))}` : '/'}>
              {sp.get('topic_id') || sp.get('system_id') || sp.get('course_id') ? t('learn_new_cards') : t('nav_home')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="study">
      <StudyTop onExit={exit} done={stats.done} total={Math.max(initialTotal, stats.done + queue.length)} label={ahead ? `${t('review_ahead_short')} · ${queue.length}` : `${queue.length}`}>
        <button className="icon-btn" onClick={undo} disabled={!stats.done} aria-label={t('undo')} title={`${t('undo')} (U)`}>
          <Icon name="undo" />
        </button>
        <HighlighterButton />
        <CardTools card={current} onEdited={setCurrent} onFlag={flag} onSkip={skip} onHidden={() => dropCard(current)} reportRef={reportRef} />
      </StudyTop>
      <div className="stage">
        <SwipeCard enabled={swipe && !hl.mode} armed={revealed} onTap={() => setRevealed(true)} onSwipe={grade} resetKey={`${current.id}-${stats.done}-${revealed}`}>
          <Flashcard card={current} side={revealed ? 'back' : 'front'} phaseLabel={current.state !== 'review' ? t('state_' + current.state) : null} />
        </SwipeCard>
      </div>
      {revealed ? <GradeBar card={current} onGrade={grade} /> : <RevealBar onReveal={() => setRevealed(true)} label={swipe ? t('tap_to_show') : null} />}
      <SwipeTutorial show={swipe && revealed} />
    </div>
  )
}

// Study cards before they're due. Shown when the regular queue is empty.
function ReviewAhead({ counts, sp, onPick }) {
  const { t } = useT()
  const nav = useNavigate()
  const opts = [1, 3, 7].filter((d) => counts?.[d] > 0)
  if (!opts.length) return null
  const go = (d) => {
    const p = new URLSearchParams(sp)
    p.set('ahead', String(d))
    onPick?.()
    nav(`/study/review?${p.toString()}`, { replace: true })
  }
  return (
    <div className="ahead-box">
      <p className="ahead-title"><Icon name="clock" size={18} /> {t('review_ahead')}</p>
      <p className="small muted">{t('review_ahead_hint')}</p>
      <div className="ahead-opts">
        {opts.map((d) => (
          <button key={d} className="btn btn-ghost btn-small" onClick={() => go(d)}>
            {t('review_ahead_days', { d })} <span className="pill">{counts[d]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ DRILL (no scheduling impact)
export function DrillSession() {
  const [sp] = useSearchParams()
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [cats, setCats] = useState(() => (sp.get('categories') || '').split(',').filter((c) => CATEGORIES.includes(c)))
  const [source, setSource] = useState(sp.get('source') || 'learned')
  const [limit, setLimit] = useState(20)
  const [phase, setPhase] = useState('setup')
  const [queue, setQueue] = useState([])
  useEffect(() => { prefetchHighlights('card', queue.map((c) => c.id)) }, [queue])
  const [revealed, setRevealed] = useState(false)
  const [score, setScore] = useState({ right: 0, wrong: [] })
  const [total, setTotal] = useState(0)
  useStudyClock('cards', queue[0]?.course_id, phase === 'run' && queue.length > 0)
  const shownAt = useRef(Date.now())
  const systemOf = useRef(null)
  if (!systemOf.current && queue[0]?.system_id) systemOf.current = queue[0].system_id
  const exit = () => nav(exitPath(sp, systemOf.current))
  const autostart = useRef(!!(sp.get('categories') || sp.get('source')))

  const start = useCallback(
    async (preset) => {
      try {
        const d = preset ? { cards: preset } : await api.get('/api/study/drill' + qs({ ...scopeParams(sp), categories: cats.join(','), source, limit }))
        setQueue(d.cards)
        setTotal(d.cards.length)
        setScore({ right: 0, wrong: [] })
        setRevealed(false)
        shownAt.current = Date.now()
        setPhase(d.cards.length ? 'run' : 'none')
      } catch (e) {
        toast(errorText(e), 'error')
      }
    },
    [sp, cats, source, limit, toast, errorText],
  )
  useEffect(() => {
    if (autostart.current) {
      autostart.current = false
      start()
    }
  }, [start])

  const current = queue[0]
  const answer = async (correct) => {
    const card = queue[0]
    api.post('/api/study/drill-log', { card_id: card.id, correct, elapsed_ms: Math.min(60000, Date.now() - shownAt.current) }).then(captureStreak).catch(() => {})
    setScore((s) => (correct ? { ...s, right: s.right + 1 } : { ...s, wrong: [...s.wrong, card] }))
    const rest = queue.slice(1)
    setQueue(rest)
    setRevealed(false)
    shownAt.current = Date.now()
    if (!rest.length) setPhase('done')
  }

  useKeys((e) => {
    if (e.key === 'Escape') return exit()
    if (phase !== 'run' || !current) return
    if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault()
      setRevealed(true)
    } else if (revealed && (e.key === '1' || e.key === 'ArrowLeft')) answer(false)
    else if (revealed && (e.key === '2' || e.key === 'ArrowRight')) answer(true)
  })

  if (phase === 'setup' || phase === 'none')
    return (
      <div className="study study-center">
        <div className="done-card drill-setup">
          <span className="done-icon"><Icon name="bolt" size={30} /></span>
          <h1>{t('drill_title')}</h1>
          <p className="muted small">{t('drill_sub')}</p>
          <div className="field">
            <span className="field-label">{t('category')}</span>
            <div className="chip-row center">
              {CATEGORIES.map((c) => (
                <CategoryChip key={c} category={c} active={cats.includes(c)} onClick={() => setCats((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))} />
              ))}
            </div>
          </div>
          <div className="segmented">
            {['learned', 'all', 'weak', 'flagged'].map((s) => (
              <button key={s} className={source === s ? 'on' : ''} onClick={() => setSource(s)}>{t('src_' + s)}</button>
            ))}
          </div>
          <div className="segmented">
            {[10, 20, 50].map((n) => (
              <button key={n} className={limit === n ? 'on' : ''} onClick={() => setLimit(n)}>{n}</button>
            ))}
          </div>
          {phase === 'none' && <p className="form-error">{t('drill_none')}</p>}
          <div className="row-actions center">
            <button className="btn btn-primary btn-lg" onClick={() => start()}>{t('start')}</button>
            <button className="btn btn-ghost" onClick={exit}>{t('back')}</button>
          </div>
        </div>
      </div>
    )

  if (phase === 'done')
    return (
      <div className="study study-center">
        <StreakCelebration />
        <div className="done-card">
          <span className="done-icon"><Icon name="bolt" size={30} /></span>
          <h1>{t('drill_done')}</h1>
          <p className="big-score">{score.right}/{total}</p>
          {score.wrong.length > 0 && (
            <div className="missed">
              <p className="small"><b>{t('missed')}</b></p>
              <ul>{score.wrong.map((c) => <li key={c.id}>{cardPreview(c).slice(0, 90)}</li>)}</ul>
            </div>
          )}
          <div className="row-actions center">
            {score.wrong.length > 0 && <button className="btn btn-primary" onClick={() => start(shuffle(score.wrong))}>{t('retry_missed')}</button>}
            <button className="btn btn-ghost" onClick={() => setPhase('setup')}>{t('new_drill')}</button>
            <button className="btn btn-ghost" onClick={exit}>{t('finish')}</button>
          </div>
        </div>
      </div>
    )

  return (
    <div className="study">
      <StudyTop onExit={exit} done={total - queue.length} total={total} label={`${score.right}✓ ${score.wrong.length}✗`}>
        <HighlighterButton />
      </StudyTop>
      <div className="stage">
        <Flashcard card={current} side={revealed ? 'back' : 'front'} phaseLabel={t('drill')} />
      </div>
      {revealed ? (
        <div className="grade-bar two">
          <button className="grade g-again" onClick={() => answer(false)}>
            <span className="grade-label">{t('wrong')}</span><kbd>1</kbd>
          </button>
          <button className="grade g-good" onClick={() => answer(true)}>
            <span className="grade-label">{t('right')}</span><kbd>2</kbd>
          </button>
        </div>
      ) : (
        <RevealBar onReveal={() => setRevealed(true)} />
      )}
    </div>
  )
}
