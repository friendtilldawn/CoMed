// The tools beside a quiz question (like the ones beside a flashcard): report, skip, star, edit.
import { useCallback, useState } from 'react'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { QuestionReportDialog } from './Reports'

/** Star / unstar a question; returns a toggle that updates the item through setItem. */
export function useQuestionStar(q, setItem) {
  const { t, errorText } = useT()
  const toast = useToast()
  return useCallback(async () => {
    if (!q) return
    const v = !q.flagged
    setItem({ ...q, flagged: v })
    try {
      await api.post(`/api/questions/${q.id}/flag`, { value: v })
      toast(v ? t('q_starred') : t('q_unstarred'))
    } catch (e) {
      setItem({ ...q, flagged: !v })
      toast(errorText(e), 'error')
    }
  }, [q, setItem, t, toast, errorText])
}

export function QuestionTools({ q, onStar, onSkip, canEdit, reportRef }) {
  const { t } = useT()
  const [reporting, setReporting] = useState(false)
  if (reportRef) reportRef.current = () => setReporting(true)
  if (!q) return null
  return (
    <>
      <button className="icon-btn" onClick={() => setReporting(true)} aria-label={t('flag_question')} title={`${t('flag_question')} (R)`}>
        <Icon name="flag" />
      </button>
      <QuestionReportDialog question={q} open={reporting} onClose={() => setReporting(false)} />
      {onSkip && (
        <button className="icon-btn" onClick={onSkip} aria-label={t('skip_question')} title={`${t('skip_question')} (S)`}>
          <Icon name="fastforward" />
        </button>
      )}
      <button className={`icon-btn star ${q.flagged ? 'on' : ''}`} onClick={onStar} aria-pressed={!!q.flagged}
        aria-label={q.flagged ? t('unstar_question') : t('star_question')} title={`${q.flagged ? t('unstar_question') : t('star_question')} (F)`}>
        <Icon name="star" />
      </button>
      {canEdit && (
        <a className="icon-btn" href={`/questions/${q.id}/edit`} target="_blank" rel="noreferrer" aria-label={t('edit_question')} title={`${t('edit_question')} (E)`}>
          <Icon name="edit" />
        </a>
      )}
    </>
  )
}

/** A short cheer under the answer, so right and wrong feel different at a glance. */
const RIGHT = ['🎯', '✅', '🔥', '💪', '🌟']
const WRONG = ['❌', '🤔', '📚']
export function feedbackEmoji(correct, seed = 0) {
  const list = correct ? RIGHT : WRONG
  return list[Math.abs(seed) % list.length]
}
