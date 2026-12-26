import { useAuth, useT } from '../context'

// Role tags (Preklinik, Dokter Muda, Dokter, …). The admin manages the list in Admin → Server.
export const STAGE_COLORS = ['blue', 'rose', 'green', 'amber', 'purple', 'teal', 'gray']

export function useStageTags() {
  const { site } = useAuth()
  const { lang } = useT()
  const tags = site?.stage_tags || []
  const name = (tag) => (lang === 'id' ? tag.name_id : tag.name_en) || tag.name_en || tag.name_id
  return { tags, name, find: (key) => tags.find((x) => x.key === key) }
}

export function StageTag({ stage, className = '' }) {
  const { find, name } = useStageTags()
  const tag = stage && find(stage)
  if (!tag) return null
  return <span className={`stage-tag stage-c-${tag.color} ${className}`}>{name(tag)}</span>
}

/** Pick your role tag; `none` adds a "don't show" choice (value ''). */
export function StagePicker({ value, onChange, none = true, label, dropdown }) {
  const { t } = useT()
  const { tags, name } = useStageTags()
  if (!tags.length) return null
  const opts = [...tags.map((x) => ({ key: x.key, label: name(x) })), ...(none ? [{ key: '', label: t('stage_none') }] : [])]
  if (dropdown) {
    return (
      <label className="field">
        <span className="field-label">{label || t('stage_label')}</span>
        <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
          {!value && !none && <option value="" disabled>{t('choose')}</option>}
          {opts.map((o) => <option key={o.key || 'none'} value={o.key}>{o.label}</option>)}
        </select>
        <span className="field-hint">{t('stage_hint')}</span>
      </label>
    )
  }
  return (
    <div className="field">
      <span className="field-label">{label || t('stage_label')}</span>
      <div className="segmented stage-picker" role="radiogroup" aria-label={label || t('stage_label')}>
        {opts.map((o) => (
          <button key={o.key || 'none'} type="button" role="radio" aria-checked={(value || '') === o.key} className={(value || '') === o.key ? 'on' : ''}
            onClick={() => onChange(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      <span className="field-hint">{t('stage_hint')}</span>
    </div>
  )
}
