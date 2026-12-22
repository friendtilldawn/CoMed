// Card editing: the fields (shared by the full-screen editor and the quick pop-up used while studying).
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useT, useToast } from '../context'
import { cardHtml, markdownToHtml } from '../render'
import { CATEGORIES, clozeNumbers } from '../util'
import Icon from './Icon'
import RichEditor from './RichEditor'
import { CategoryChip, Field, Modal } from './ui'
import { uploadImage } from './upload'

export { uploadImage }

function insertAt(el, value, setValue, text) {
  const start = el?.selectionStart ?? value.length
  const end = el?.selectionEnd ?? value.length
  const next = value.slice(0, start) + text + value.slice(end)
  setValue(next)
  requestAnimationFrame(() => {
    if (el) {
      el.focus()
      el.selectionStart = el.selectionEnd = start + text.length
    }
  })
}

/** Image button for Markdown text areas (notes). */
export function ImageButton({ targetRef, value, setValue }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const inputRef = useRef(null)
  return (
    <>
      <button type="button" className="btn btn-small btn-ghost" onClick={() => inputRef.current?.click()}>
        <Icon name="image" size={16} /> {t('insert_image')}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const url = await uploadImage(f)
            insertAt(targetRef.current, value, setValue, `\n![](${url})\n`)
          } catch (err) {
            toast(errorText(err), 'error')
          }
        }}
      />
    </>
  )
}

const plain = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim()

/** Editable copy of a card. Markdown cards are shown as formatted text and saved as HTML. */
export function draftFrom(card, defaults = {}) {
  const conv = (s) => (card?.format === 'html' ? s || '' : markdownToHtml(s || ''))
  return {
    type: card?.type === 'cloze' ? 'cloze' : card?.type === 'anki' ? 'anki' : (defaults.type || 'basic'),
    front: conv(card?.front), back: conv(card?.back), extra: conv(card?.extra),
    category: card?.category || defaults.category || 'definition', tags: card?.tags ?? defaults.tags ?? '',
    back_has_front: card?.back_has_front,
  }
}

// Browsers type a non-breaking space after formatting changes; between words it should be a normal space.
const tidy = (html) => (html || '').replace(/&nbsp;(?=[^\s<&])/g, ' ').replace(/&nbsp;$/, '').trim()

export function draftBody(d, topicId) {
  return {
    topic_id: topicId, type: d.type === 'anki' ? undefined : d.type, format: 'html',
    front: tidy(d.front), back: d.type === 'cloze' ? '' : tidy(d.back), extra: tidy(d.extra), category: d.category, tags: d.tags,
  }
}

export const draftReady = (d) => !!plain(d.front) && (d.type !== 'cloze' || clozeNumbers(d.front).length > 0)

export function previewOf(d) {
  return { type: d.type, format: 'html', front: d.front, back: d.back, extra: d.extra, cloze_ord: clozeNumbers(d.front)[0] || 1, back_has_front: d.back_has_front }
}

export function CardFields({ draft, setDraft, big = false, autoFocus = true, isNew = false }) {
  const { t } = useT()
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))
  const [showExtra, setShowExtra] = useState(!!plain(draft.extra))
  useEffect(() => { if (plain(draft.extra)) setShowExtra(true) }, [draft.extra])
  const cloze = draft.type === 'cloze'
  return (
    <div className="form card-fields">
      {draft.type === 'anki' ? <p className="muted small">{t('anki_card_note')}</p> : isNew ? (
        <div className="segmented" role="group" aria-label={t('card_type')}>
          <button type="button" className={!cloze ? 'on' : ''} onClick={() => setDraft((d) => ({ ...d, type: 'basic' }))}>{t('type_basic')}</button>
          <button type="button" className={cloze ? 'on' : ''} onClick={() => setDraft((d) => ({ ...d, type: 'cloze' }))}>{t('type_cloze')}</button>
        </div>
      ) : null}
      <div className="field">
        <span className="field-label">{cloze ? t('cloze_text') : t('card_front')}</span>
        <RichEditor value={draft.front} onChange={set('front')} cloze={cloze} autoFocus={autoFocus} minHeight={big ? 150 : 90}
          placeholder={cloze ? t('cloze_placeholder') : t('front_placeholder')} label={cloze ? t('cloze_text') : t('card_front')} />
        <span className="field-hint">{cloze ? t('cloze_hint_rich') : t('editor_hint')}</span>
      </div>
      {!cloze && (
        <div className="field">
          <span className="field-label">{t('card_back')}</span>
          <RichEditor value={draft.back} onChange={set('back')} minHeight={big ? 200 : 110} placeholder={t('back_placeholder')} label={t('card_back')} />
        </div>
      )}
      {showExtra ? (
        <div className="field">
          <span className="field-label">{t('extra')}</span>
          <RichEditor value={draft.extra} onChange={set('extra')} minHeight={70} placeholder={t('extra_hint')} label={t('extra')} />
        </div>
      ) : (
        <button type="button" className="btn btn-ghost btn-small add-extra" onClick={() => setShowExtra(true)}><Icon name="plus" size={16} /> {t('add_extra')}</button>
      )}
      <div className="field">
        <span className="field-label">{t('category')}</span>
        <div className="chip-row">
          {CATEGORIES.map((c) => (
            <CategoryChip key={c} category={c} active={draft.category === c} onClick={() => set('category')(c)} />
          ))}
        </div>
      </div>
      <Field label={t('tags')} hint={t('tags_hint')}>
        <input value={draft.tags} onChange={(e) => set('tags')(e.target.value)} placeholder="ukmppd skdi-4a" />
      </Field>
    </div>
  )
}

export function CardPreview({ draft }) {
  const p = useMemo(() => previewOf(draft), [draft])
  return (
    <div className="editor-preview">
      <div className="card-face prose card-content" dangerouslySetInnerHTML={{ __html: cardHtml(p, 'front') }} />
      <div className="card-face prose card-content" dangerouslySetInnerHTML={{ __html: cardHtml(p, 'back') }} />
    </div>
  )
}

/** Quick pop-up editor (used while studying and from "Cards to fix"). */
export default function CardEditor({ open, onClose, topicId, card, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [draft, setDraft] = useState(() => draftFrom(card))
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(draftFrom(card))
    setPreview(false)
  }, [open, card])

  const save = async () => {
    setSaving(true)
    try {
      const body = draftBody(draft, topicId)
      if (card?.id) await api.patch(`/api/cards/${card.id}`, body)
      else await api.post('/api/cards', body)
      toast(t('saved'))
      onSaved?.()
      if (!card?.id) setDraft((d) => draftFrom(null, { type: d.type, category: d.category, tags: d.tags }))
      else onClose()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={card?.id ? t('edit_card') : t('new_card')}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => setPreview((p) => !p)}>
            <Icon name="eye" size={18} /> {preview ? t('edit') : t('preview')}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving || !draftReady(draft)}>
            {card?.id ? t('save') : t('save_and_next')}
          </button>
        </>
      }
    >
      {preview ? <CardPreview draft={draft} /> : <CardFields draft={draft} setDraft={setDraft} isNew={!card?.id} />}
    </Modal>
  )
}
