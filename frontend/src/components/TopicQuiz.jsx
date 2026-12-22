// Once every subtopic on a topic's roadmap is done, suggest that topic's quiz.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useT } from '../context'
import Icon from './Icon'
import { Stars } from './Stars'

/** The quiz topic to suggest: the first one not passed yet, then the first without 3 stars, else the first. */
export function pickQuiz(q) {
  const sets = q?.sets || []
  return sets.find((s) => (s.best_stars || 0) < 1) || sets.find((s) => (s.best_stars || 0) < 3) || sets[0] || null
}

export function quizLink(set, courseId) {
  return set && !set.locked ? `/quiz/${set.id}` : `/courses/${courseId}?tab=quiz`
}

/** Card on the topic page. Big while the quiz hasn't been passed; a slim line after. */
export function QuizNudge({ quiz, courseId, systemName, canEditQuiz }) {
  const { t } = useT()
  const nav = useNavigate()
  if (!quiz?.done) return null
  const set = pickQuiz(quiz)
  if (!set) {
    if (!quiz.course_has_questions && !canEditQuiz) return null
    return (
      <div className="quiz-nudge">
        <span className="quiz-nudge-icon"><Icon name="trophy" size={26} /></span>
        <div className="quiz-nudge-body">
          <b>{t('nudge_done_title')}</b>
          <span className="small muted">{quiz.course_has_questions ? t('nudge_course_quiz') : ''}{canEditQuiz ? ` ${t('nudge_link_hint')}` : ''}</span>
        </div>
        {quiz.course_has_questions && (
          <button className="btn btn-primary" onClick={() => nav(`/courses/${courseId}?tab=quiz`)}><Icon name="bolt" size={18} /> {t('open_quiz_tab')}</button>
        )}
      </div>
    )
  }
  const passed = (set.best_stars || 0) >= 1
  if (passed)
    return (
      <div className="quiz-nudge slim">
        <Stars n={set.best_stars} size={18} />
        <span className="quiz-nudge-body small">
          <b>{set.name}</b> · {t('best_score', { n: set.best_correct, total: set.best_total })}
          {set.best_stars < 3 && <span className="muted"> · {t('nudge_aim_3')}</span>}
        </span>
        <Link className="btn btn-ghost btn-small" to={quizLink(set, courseId)}><Icon name="repeat" size={16} /> {t('retake_quiz')}</Link>
      </div>
    )
  return (
    <div className="quiz-nudge">
      <span className="quiz-nudge-icon"><Icon name="trophy" size={26} /></span>
      <div className="quiz-nudge-body">
        <b>{t('nudge_done_title')}</b>
        <span className="small">{set.locked ? t('nudge_locked', { name: set.name }) : t('nudge_take', { name: set.name || systemName, n: set.total })}</span>
      </div>
      <button className="btn btn-primary" onClick={() => nav(quizLink(set, courseId))}>
        <Icon name={set.locked ? 'lock' : 'bolt'} size={18} /> {set.locked ? t('open_quiz_tab') : t('take_quiz')}
      </button>
    </div>
  )
}

/** On the "batch done" screen of a Learn session: if that finished the topic, point at its quiz. */
export function QuizAfterLearn({ systemId }) {
  const { t } = useT()
  const [s, setS] = useState(null)
  useEffect(() => {
    if (!systemId) return
    let live = true
    api.get(`/api/systems/${systemId}`).then((d) => live && setS(d)).catch(() => {})
    return () => { live = false }
  }, [systemId])
  if (!s?.quiz?.done) return null
  const set = pickQuiz(s.quiz)
  if (set && (set.best_stars || 0) >= 1) return null
  if (!set && !s.quiz.course_has_questions) return null
  return (
    <div className="quiz-after">
      <Icon name="trophy" size={22} />
      <span className="small">{t('nudge_after_learn', { name: s.name })}</span>
      <Link className="btn btn-primary btn-small" to={quizLink(set, s.course.id)}>
        <Icon name="bolt" size={16} /> {set && !set.locked ? t('take_quiz') : t('open_quiz_tab')}
      </Link>
    </div>
  )
}
