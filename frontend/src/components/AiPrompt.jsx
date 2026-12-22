// "AI prompt" button: shows the full prompt (so people can read and tweak it) with a Copy button.
import { useState } from 'react'
import { aiPrompt } from '../aiPrompts'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Modal } from './ui'

export function AiPromptButton({ kind = 'deck', className = 'btn btn-ghost btn-small', label }) {
  const { t, lang } = useT()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [pLang, setPLang] = useState(lang)
  const text = aiPrompt(kind, pLang)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast(t('prompt_copied'))
    } catch {
      const ta = document.querySelector('.ai-prompt-text')
      ta?.select()
      toast(t('copy_this'))
    }
  }
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}><Icon name="copy" size={16} /> {label || t('ai_prompt_btn')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={kind === 'quiz' ? t('ai_prompt_quiz_title') : t('ai_prompt_deck_title')} wide>
        <div className="ai-prompt">
          <p className="small muted">{t('ai_prompt_how')}</p>
          <div className="segmented small-seg">
            <button className={pLang === 'id' ? 'on' : ''} onClick={() => setPLang('id')}>Bahasa Indonesia</button>
            <button className={pLang === 'en' ? 'on' : ''} onClick={() => setPLang('en')}>English</button>
          </div>
          <textarea className="ai-prompt-text" readOnly value={text} rows={14} onFocus={(e) => e.target.select()} />
          <div className="row-actions">
            <button className="btn btn-primary" onClick={copy}><Icon name="copy" size={16} /> {t('copy_prompt')}</button>
            <span className="small muted">{t('ai_prompt_len', { n: text.length.toLocaleString() })}</span>
          </div>
        </div>
      </Modal>
    </>
  )
}
