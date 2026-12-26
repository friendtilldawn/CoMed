import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../context'
import { renderMarkdown } from '../render'
import { CATEGORY_COLORS } from '../util'
import Icon from './Icon'

export function Spinner({ label }) {
  return (
    <div className="spinner-wrap" role="status">
      <svg className="spinner-trace" viewBox="0 0 120 30" aria-hidden="true">
        <path d="M0 17h22c2.5 0 3.5-4 6-4s3.5 4 6 4h6l2 3 5-17 5 21 2.5-7h6c3 0 4.5-6 8-6s5 6 8 6h41" />
      </svg>
      {label && <span>{label}</span>}
    </div>
  )
}

export function ErrorBox({ error, onRetry }) {
  const { t, errorText } = useT()
  return (
    <div className="error-box">
      <p>{errorText(error)}</p>
      {onRetry && (
        <button className="btn btn-ghost" onClick={onRetry}>
          {t('retry')}
        </button>
      )}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide, footer }) {
  const ref = useRef(null)
  // Parents pass a new onClose function on every render (i.e. every keystroke in a form).
  // Keep it in a ref so the effect below only runs when the modal opens/closes —
  // otherwise it would re-focus the dialog and pull focus out of the text box.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && closeRef.current?.()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('no-scroll')
    const el = ref.current
    // Focus the dialog only if nothing inside it (e.g. an autoFocus field) already has focus.
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('no-scroll')
    }
  }, [open])
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeRef.current?.()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function ProgressRing({ value = 0, size = 64, stroke = 5, color = 'var(--brand)', track = 'var(--line)', children }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(1, value))
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {v > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeDasharray={`${c * v} ${c}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <span className="ring-inner">{children}</span>
    </span>
  )
}

export function Bar({ value, color = 'var(--brand)', label }) {
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  )
}

export function CategoryChip({ category, count, active, onClick }) {
  const { t } = useT()
  const El = onClick ? 'button' : 'span'
  return (
    <El
      className={`chip chip-cat ${active ? 'chip-active' : ''}`}
      style={{ '--chip-color': CATEGORY_COLORS[category] || 'var(--cat-other)' }}
      onClick={onClick}
      type={onClick ? 'button' : undefined}
    >
      <span className="chip-dot" />
      {t('cat_' + category)}
      {count != null && <span className="chip-count">{count}</span>}
    </El>
  )
}

export function Markdown({ text, withToc = false, className = '' }) {
  const { t } = useT()
  const { html, toc } = useMemo(() => renderMarkdown(text, t), [text, t])
  return (
    <>
      {withToc && toc.length > 2 && (
        <nav className="toc" aria-label={t('contents')}>
          {toc.map((h) => (
            <a key={h.id} href={`#${h.id}`} className={`toc-l${h.level}`} onClick={(e) => {
              e.preventDefault()
              document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}>
              {h.text}
            </a>
          ))}
        </nav>
      )}
      <div className={`prose ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
    </>
  )
}

export function Empty({ icon = 'layers', title, children, action }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={28} />
      </span>
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={value === tab.id}
          className={`tab ${value === tab.id ? 'tab-active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          {tab.icon && <Icon name={tab.icon} size={17} />}
          <span>{tab.label}</span>
          {tab.count ? <span className="tab-count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

/** Two taps to delete. An icon button keeps its size and shows the question in a small bubble beside it,
 *  so the text never spills out of a round button; a text button swaps its label. */
export function ConfirmButton({ onConfirm, children, className = 'btn btn-ghost btn-danger', confirmText, disabled }) {
  const { t } = useT()
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(id)
  }, [armed])
  const iconOnly = /\bicon-btn\b/.test(className)
  const text = confirmText || t('confirm_delete')
  return (
    <button
      type="button"
      disabled={disabled}
      className={`${className} confirm-btn ${armed ? 'armed' : ''}`}
      aria-label={armed ? text : undefined}
      onClick={(e) => { e.stopPropagation(); armed ? (setArmed(false), onConfirm()) : setArmed(true) }}
    >
      {iconOnly ? <>{armed ? <Icon name="check" size={18} /> : children}{armed && <span className="confirm-tip" role="status">{text}</span>}</>
        : armed ? <span className="confirm-text">{text}</span> : children}
    </button>
  )
}

export function BackLink({ to, children }) {
  return (
    <Link to={to} className="back-link">
      <Icon name="left" size={16} />
      {children}
    </Link>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}
