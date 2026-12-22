// Full-screen card editor: /topics/:id/cards/new and /cards/:id/edit.
// Big editing area on the left, a live preview of the card on the right (a toggle on phones).
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { CardFields, CardPreview, draftBody, draftFrom, draftReady } from '../components/CardEditor'
import Icon from '../components/Icon'
import { ConfirmButton, ErrorBox, Spinner } from '../components/ui'
import { useT, useToast } from '../context'

export default function CardStudio() {
  const { id, cardId } = useParams()
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const isNew = !cardId
  const [card, setCard] = useState(null)
  const [topic, setTopic] = useState(null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [added, setAdded] = useState(0)
  const [showPreview, setShowPreview] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [formKey, setFormKey] = useState(0)

  useEffect(() => {
    (async () => {
      try {
        const c = cardId ? await api.get(`/api/cards/${cardId}`) : null
        const tp = await api.get(`/api/topics/${c ? c.topic_id : id}`)
        setCard(c)
        setTopic(tp)
        setDraft(draftFrom(c))
      } catch (e) {
        setError(e)
      }
    })()
  }, [id, cardId])

  const update = useCallback((fn) => { setDraft(fn); setDirty(true) }, [])
  const back = () => nav(`/topics/${topic.id}?tab=cards`)

  const save = async (andNext) => {
    if (!draftReady(draft) || saving) return
    setSaving(true)
    try {
      const body = draftBody(draft, topic.id)
      if (isNew) await api.post('/api/cards', body)
      else await api.patch(`/api/cards/${card.id}`, body)
      setDirty(false)
      if (isNew && andNext) {
        setAdded((n) => n + 1)
        toast(t('card_added'))
        setDraft((d) => draftFrom(null, { type: d.type, category: d.category, tags: d.tags }))
        setFormKey((k) => k + 1) // fresh editors, cursor back in the front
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

  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key === 'Enter') { e.preventDefault(); save(true) }
      else if (e.key.toLowerCase() === 's') { e.preventDefault(); save(false) }
    }
    const warn = (e) => { if (dirty) { e.preventDefault(); e.returnValue = '' } }
    document.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', warn)
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', warn) }
  })

  if (error) return <div className="studio"><ErrorBox error={error} /></div>
  if (!draft || !topic) return <div className="studio"><Spinner /></div>

  const remove = async () => {
    await api.del(`/api/cards/${card.id}`)
    toast(t('card_deleted'))
    back()
  }

  return (
    <div className="studio">
      <header className="studio-top">
        <button className="icon-btn" onClick={back} aria-label={t('back')}><Icon name="left" /></button>
        <div className="studio-title">
          <b>{isNew ? t('new_card') : t('edit_card')}</b>
          <span className="small muted">{topic.system?.icon} {topic.name}{isNew && added > 0 ? ` · ${t('n_added', { n: added })}` : ''}</span>
        </div>
        <button className="btn btn-ghost btn-small preview-toggle" onClick={() => setShowPreview((v) => !v)} aria-pressed={showPreview}>
          <Icon name="eye" size={16} /> {showPreview ? t('edit') : t('preview')}
        </button>
        {!isNew && <ConfirmButton className="btn btn-ghost btn-small" onConfirm={remove}><Icon name="trash" size={16} /></ConfirmButton>}
        {isNew ? (
          <>
            <button className="btn btn-ghost studio-save-close" disabled={!draftReady(draft) || saving} onClick={() => save(false)}>{t('save_and_close')}</button>
            <button className="btn btn-primary" disabled={!draftReady(draft) || saving} onClick={() => save(true)} title="Ctrl+Enter">
              <Icon name="plus" size={18} /> {t('save_and_next')}
            </button>
          </>
        ) : (
          <button className="btn btn-primary" disabled={!draftReady(draft) || saving} onClick={() => save(false)} title="Ctrl+S">{t('save')}</button>
        )}
      </header>
      <div className={`studio-grid ${showPreview ? 'show-preview' : ''}`}>
        <div className="studio-form" key={formKey}>
          <CardFields draft={draft} setDraft={update} big isNew={isNew} />
          <p className="small muted studio-keys">{isNew ? t('studio_keys_new') : t('studio_keys_edit')}</p>
        </div>
        <aside className="studio-preview" aria-label={t('preview')}>
          <p className="small muted">{t('preview')}</p>
          <CardPreview draft={draft} />
        </aside>
      </div>
    </div>
  )
}
