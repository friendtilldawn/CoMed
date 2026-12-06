import { useMemo, useState } from 'react'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import { cardPreview } from '../render'
import { CATEGORIES, CATEGORY_COLORS, formatInterval } from '../util'
import CardEditor from './CardEditor'
import Icon from './Icon'
import { CategoryChip, Empty, Field, Modal, Spinner } from './ui'

export function aiPrompt(lang) {
  if (lang === 'en')
    return `Create high-yield flashcards for a medical student on clinical rotation from the material below.
Output ONE card per line, columns separated by " | " (pipe):
front | back | category
category must be one of: definition, clinical, investigation, treatment, redflag, physiology, other
Prioritise diagnostic criteria/definitions, diagnostic tests, treatment (with doses where relevant) and red flags. Keep physiology to a minimum.
Keep answers short (max ~25 words); use \\n for a line break. For lists, prefer one card per list. Cloze format is allowed in the front: {{c1::answer}}.
No header row, no numbering, no extra text.

Material:
[paste here]`
  return `Buat flashcard high-yield untuk koas dari materi di bawah.
Tulis SATU kartu per baris, kolom dipisah " | " (garis tegak):
depan | belakang | kategori
kategori salah satu dari: definisi, klinis, penunjang, tatalaksana, redflag, fisiologi, lainnya
Utamakan kriteria diagnosis/definisi, pemeriksaan penunjang, tatalaksana (sertakan dosis bila relevan), dan red flag. Fisiologi seperlunya saja.
Jawaban singkat (maks. ±25 kata); pakai \\n untuk baris baru. Format cloze boleh di kolom depan: {{c1::jawaban}}.
Tanpa baris judul, tanpa penomoran, tanpa teks tambahan.

Materi:
[tempel di sini]`
}

export function PasteModal({ open, onClose, topicId, onSaved }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const [text, setText] = useState('')
  const [cat, setCat] = useState('other')
  const [busy, setBusy] = useState(false)
  const lines = text.split('\n').filter((l) => l.trim() && !/^\|?[\s:\-|]+\|?$/.test(l.trim())).length

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt(lang))
      toast(t('prompt_copied'))
    } catch {
      setText(aiPrompt(lang))
    }
  }
  const save = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/api/topics/${topicId}/cards/paste`, { text, default_category: cat })
      toast(t('paste_result', { n: r.created, skipped: r.skipped }))
      setText('')
      onSaved?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} wide title={t('paste_cards')}
      footer={<button className="btn btn-primary" disabled={!text.trim() || busy} onClick={save}>{t('add_n_lines', { n: lines })}</button>}>
      <div className="form">
        <p className="small muted">{t('paste_help')}</p>
        <pre className="code-sample">{'Kriteria SIRS? | ≥2 dari: suhu >38/<36°C, HR >90, RR >20, leukosit >12rb/<4rb | definisi\nDosis loading aspirin SKA? | 150–300 mg oral | tatalaksana\nTrias Beck: {{c1::hipotensi}}, {{c2::JVP ↑}}, {{c3::suara jantung menjauh}} | | redflag'}</pre>
        <button type="button" className="btn btn-ghost btn-small" onClick={copyPrompt}>
          <Icon name="layers" size={16} /> {t('copy_ai_prompt')}
        </button>
        <Field label={t('cards_text')}>
          <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} className="mono" />
        </Field>
        <Field label={t('default_category')}>
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t('cat_' + c)}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  )
}

function stateLabel(card, t, lang) {
  if (card.suspended) return { text: t('suspended'), cls: 'st-susp' }
  if (card.state === 'new') return { text: t('state_new'), cls: 'st-new' }
  const now = Date.now() / 1000
  if (card.due <= now) return { text: t('due'), cls: 'st-due' }
  return { text: formatInterval(card.due - now, lang), cls: card.state === 'review' ? 'st-review' : 'st-learning' }
}

export default function CardManager({ topic, onChanged, canEdit }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [pasting, setPasting] = useState(false)
  const [selected, setSelected] = useState(new Set())
  const { data, loading, reload } = useLoad(() => api.get(`/api/topics/${topic.id}/cards`), [topic.id])

  const cards = useMemo(() => {
    let list = data || []
    if (cat) list = list.filter((c) => c.category === cat)
    if (q.trim()) {
      const s = q.toLowerCase()
      list = list.filter((c) => (cardPreview(c) + ' ' + cardPreview(c, 'back') + ' ' + c.tags).toLowerCase().includes(s))
    }
    // one row per cloze group / anki note
    const seen = new Set()
    return list.filter((c) => {
      if (c.type !== 'cloze' || !c.group_id) return true
      if (seen.has(c.group_id)) return false
      seen.add(c.group_id)
      return true
    })
  }, [data, cat, q])

  const counts = useMemo(() => {
    const m = {}
    ;(data || []).forEach((c) => (m[c.category] = (m[c.category] || 0) + 1))
    return m
  }, [data])

  const refresh = () => {
    reload()
    onChanged?.()
  }
  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  const bulk = async (action, value) => {
    try {
      const ids = []
      ;(data || []).forEach((c) => {
        const head = cards.find((x) => x.id === c.id) || (c.group_id && cards.find((x) => x.group_id === c.group_id))
        if (head && selected.has(head.id)) ids.push(c.id)
      })
      const r = await api.post('/api/cards/bulk', { ids, action, value })
      toast(t('bulk_done', { n: r.affected }))
      setSelected(new Set())
      refresh()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const toggleFlag = async (c) => {
    await api.post(`/api/cards/${c.id}/flag`, { value: !c.flagged })
    reload()
  }

  return (
    <div className="stack">
      <div className="section-actions">
        {canEdit && (
          <>
            <button className="btn btn-primary" onClick={() => setEditing({})}>
              <Icon name="plus" size={18} /> {t('new_card')}
            </button>
            <button className="btn btn-ghost" onClick={() => setPasting(true)}>
              <Icon name="layers" size={18} /> {t('paste_cards')}
            </button>
          </>
        )}
        <input className="search-input" placeholder={t('search_cards')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chip-row">
        <button className={`chip ${!cat ? 'chip-active' : ''}`} onClick={() => setCat('')}>{t('all')} <span className="chip-count">{data?.length || 0}</span></button>
        {CATEGORIES.filter((c) => counts[c]).map((c) => (
          <CategoryChip key={c} category={c} count={counts[c]} active={cat === c} onClick={() => setCat(cat === c ? '' : c)} />
        ))}
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <span>{t('n_selected', { n: selected.size })}</span>
          {canEdit && (
            <select defaultValue="" onChange={(e) => e.target.value && bulk('category', e.target.value)}>
              <option value="">{t('set_category')}</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{t('cat_' + c)}</option>)}
            </select>
          )}
          <button className="btn btn-small btn-ghost" onClick={() => bulk('suspend')}>{t('suspend')}</button>
          <button className="btn btn-small btn-ghost" onClick={() => bulk('unsuspend')}>{t('unsuspend')}</button>
          <button className="btn btn-small btn-ghost" onClick={() => bulk('reset')}>{t('reset_progress')}</button>
          {canEdit && <button className="btn btn-small btn-ghost btn-danger" onClick={() => bulk('delete')}>{t('delete')}</button>}
          <button className="icon-btn" onClick={() => setSelected(new Set())} aria-label={t('cancel')}><Icon name="x" size={18} /></button>
        </div>
      )}

      {loading && !data ? (
        <Spinner />
      ) : cards.length === 0 ? (
        <Empty icon="layers" title={t('no_cards')}>{canEdit ? t('no_cards_hint') : ''}</Empty>
      ) : (
        <ul className="card-list">
          {cards.map((c) => {
            const s = stateLabel(c, t, lang)
            return (
              <li key={c.id} className={`card-row ${selected.has(c.id) ? 'sel' : ''}`}>
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={t('select')} />
                <span className="cat-bar" style={{ background: CATEGORY_COLORS[c.category] }} title={t('cat_' + c.category)} />
                <button className="card-row-main" onClick={() => canEdit && setEditing(c)}>
                  <span className="card-row-front">{cardPreview(c) || '—'}</span>
                  <span className="card-row-back muted small">
                    {c.type === 'cloze' ? `${t('type_cloze')} · ${(c.front.match(/{{c\d+::/g) || []).length}×` : cardPreview(c, 'back').slice(0, 140)}
                  </span>
                </button>
                <button className={`icon-btn star ${c.flagged ? 'on' : ''}`} onClick={() => toggleFlag(c)} aria-label={t('flag')}>
                  <Icon name="star" size={18} />
                </button>
                <span className={`state ${s.cls}`}>{s.text}</span>
              </li>
            )
          })}
        </ul>
      )}
      <CardEditor open={!!editing} onClose={() => setEditing(null)} topicId={topic.id} card={editing?.id ? editing : null} onSaved={refresh} />
      <PasteModal open={pasting} onClose={() => setPasting(false)} topicId={topic.id} onSaved={refresh} />
    </div>
  )
}
