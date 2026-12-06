import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useT, useToast } from '../context'
import { cardHtml } from '../render'
import { CATEGORIES, clozeNumbers } from '../util'
import Icon from './Icon'
import { CategoryChip, Field, Modal } from './ui'

export async function uploadImage(file) {
  const fd = new FormData()
  fd.append('file', file)
  const r = await api.form('/api/media', fd)
  return r.url
}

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

export default function CardEditor({ open, onClose, topicId, card, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const isAnki = card?.format === 'html'
  const [type, setType] = useState('basic')
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [extra, setExtra] = useState('')
  const [category, setCategory] = useState('definition')
  const [tags, setTags] = useState('')
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)
  const frontRef = useRef(null)
  const backRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setType(card?.type === 'cloze' ? 'cloze' : 'basic')
    setFront(card?.front || '')
    setBack(card?.back || '')
    setExtra(card?.extra || '')
    setCategory(card?.category || 'definition')
    setTags(card?.tags || '')
    setPreview(false)
    setTimeout(() => frontRef.current?.focus({ preventScroll: true }), 50)
  }, [open, card])

  const wrapCloze = () => {
    const el = frontRef.current
    const nums = clozeNumbers(front)
    const n = (nums[nums.length - 1] || 0) + 1
    const s = el?.selectionStart ?? front.length
    const e = el?.selectionEnd ?? front.length
    const selected = front.slice(s, e) || '…'
    const text = `{{c${n}::${selected}}}`
    setFront(front.slice(0, s) + text + front.slice(e))
  }

  const save = async () => {
    setSaving(true)
    try {
      const body = { topic_id: topicId, type, front, back, extra, category, tags }
      if (card?.id) await api.patch(`/api/cards/${card.id}`, body)
      else await api.post('/api/cards', body)
      toast(t('saved'))
      onSaved?.()
      if (!card?.id) {
        setFront('')
        setBack('')
        setExtra('')
        frontRef.current?.focus()
      } else onClose()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  const previewCard = { type, format: isAnki ? 'html' : 'md', front, back, extra, cloze_ord: clozeNumbers(front)[0] || 1, back_has_front: card?.back_has_front }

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
          <button className="btn btn-primary" onClick={save} disabled={saving || !front.trim()}>
            {card?.id ? t('save') : t('save_and_next')}
          </button>
        </>
      }
    >
      {preview ? (
        <div className="editor-preview">
          <div className="card-face prose" dangerouslySetInnerHTML={{ __html: cardHtml(previewCard, 'front') }} />
          <div className="card-face prose" dangerouslySetInnerHTML={{ __html: cardHtml(previewCard, 'back') }} />
        </div>
      ) : (
        <div className="form">
          {!isAnki && (
            <div className="segmented" role="group">
              <button className={type === 'basic' ? 'on' : ''} onClick={() => setType('basic')}>{t('type_basic')}</button>
              <button className={type === 'cloze' ? 'on' : ''} onClick={() => setType('cloze')}>{t('type_cloze')}</button>
            </div>
          )}
          {isAnki && <p className="muted small">{t('anki_html_note')}</p>}
          <Field label={type === 'cloze' ? t('cloze_text') : t('card_front')} hint={type === 'cloze' ? t('cloze_hint') : t('markdown_hint')}>
            <textarea ref={frontRef} rows={type === 'cloze' ? 5 : 3} value={front} onChange={(e) => setFront(e.target.value)} />
          </Field>
          <div className="row-actions">
            {type === 'cloze' && (
              <button type="button" className="btn btn-small btn-ghost" onClick={wrapCloze}>
                {'{{c1::…}}'} {t('make_cloze')}
              </button>
            )}
            {!isAnki && <ImageButton targetRef={frontRef} value={front} setValue={setFront} />}
          </div>
          {type === 'basic' && (
            <Field label={t('card_back')}>
              <textarea ref={backRef} rows={5} value={back} onChange={(e) => setBack(e.target.value)} />
            </Field>
          )}
          {!isAnki && (
            <Field label={t('extra')} hint={t('extra_hint')}>
              <textarea rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} />
            </Field>
          )}
          <div className="field">
            <span className="field-label">{t('category')}</span>
            <div className="chip-row">
              {CATEGORIES.map((c) => (
                <CategoryChip key={c} category={c} active={category === c} onClick={() => setCategory(c)} />
              ))}
            </div>
          </div>
          <Field label={t('tags')}>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ukmppd skdi-4a" />
          </Field>
        </div>
      )}
    </Modal>
  )
}
