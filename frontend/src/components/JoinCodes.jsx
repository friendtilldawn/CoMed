import { useState } from 'react'
import { api } from '../api'
import { useAuth, useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import { ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner } from './ui'

export function joinCodeLink(code, site) {
  const base = (site?.public_url || window.location.origin).replace(/\/$/, '')
  return `${base}/discover?code=${encodeURIComponent(code)}`
}

function shortDate(ts, lang) {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Make and manage the codes people use to join a course: single-use or shared, with an expiry date. */
export function JoinCodes({ course, onChanged }) {
  const { t, lang, errorText } = useT()
  const { site } = useAuth()
  const toast = useToast()
  const list = useLoad(() => api.get(`/api/courses/${course.id}/join-codes`), [course.id])
  const sum = useLoad(() => api.get(`/api/courses/${course.id}/join-codes/summary`), [course.id, list.data])
  const [f, setF] = useState({ max_uses: 1, expires_days: 7, count: 1, note: '' })
  const [fresh, setFresh] = useState([])
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const copy = async (text, msg) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(msg || t('copied'))
    } catch {
      window.prompt(t('copy_this'), text)
    }
  }
  const create = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api.post(`/api/courses/${course.id}/join-codes`, { ...f, max_uses: f.max_uses || null, expires_days: f.expires_days || null })
      setFresh(r.codes)
      setF((x) => ({ ...x, note: '' }))
      list.reload()
      onChanged?.()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const revoke = async (c) => {
    try {
      await api.del(`/api/join-codes/${c.id}`)
      setFresh((x) => x.filter((code) => code !== c.code))
      list.reload()
      onChanged?.()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }
  const waText = (code) => t('join_code_wa', { course: course.title, link: joinCodeLink(code, site), code })
  const rows = list.data || []
  const active = rows.filter((c) => c.status === 'active')
  const shown = showAll ? rows : active

  return (
    <div className="join-codes stack">
      <form className="join-codes-form" onSubmit={create}>
        <div className="jc-grid">
          <Field label={t('invite_uses')}>
            <select value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: Number(e.target.value) })}>
              {[1, 5, 10, 30, 50, 100].map((n) => <option key={n} value={n}>{n === 1 ? t('jc_once') : t('invite_n_uses', { n })}</option>)}
              <option value={0}>{t('jc_unlimited')}</option>
            </select>
          </Field>
          <Field label={t('invite_expires')}>
            <select value={f.expires_days} onChange={(e) => setF({ ...f, expires_days: Number(e.target.value) })}>
              {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{t('invite_in_days', { d })}</option>)}
              <option value={0}>{t('invite_never')}</option>
            </select>
          </Field>
          <Field label={t('jc_count')}>
            <select value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })}>
              {[1, 5, 10, 20, 30, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field label={t('invite_note')}>
            <input value={f.note} maxLength={80} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('invite_note_ph')} />
          </Field>
        </div>
        <button className="btn btn-primary" disabled={busy}><Icon name="plus" size={18} /> {f.count > 1 ? t('jc_make_n', { n: f.count }) : t('jc_make')}</button>
      </form>

      {fresh.length > 0 && (
        <div className="invite-fresh jc-fresh" role="status">
          <div className="jc-fresh-codes">
            {fresh.map((c) => <span key={c} className="invite-code">{c}</span>)}
          </div>
          <div className="row-actions">
            {fresh.length > 1
              ? <button type="button" className="btn btn-small" onClick={() => copy(fresh.join('\n'), t('jc_copied_n', { n: fresh.length }))}><Icon name="copy" size={16} /> {t('jc_copy_all')}</button>
              : <>
                  <button type="button" className="btn btn-small" onClick={() => copy(joinCodeLink(fresh[0], site))}><Icon name="link" size={16} /> {t('copy_link')}</button>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => copy(fresh[0])}><Icon name="copy" size={16} /> {t('copy_code')}</button>
                  <a className="btn btn-small btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(waText(fresh[0]))}`} target="_blank" rel="noreferrer"><Icon name="share" size={16} /> WhatsApp</a>
                </>}
          </div>
        </div>
      )}

      {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : (
        <div className="stack-sm">
          {sum.data?.total > 0 && (
            <div className="jc-summary">
              <span className="small"><b>{t('jc_summary', sum.data)}</b></span>
              <span className="jc-spark" title={t('jc_weeks')} aria-label={t('jc_weeks')}>
                {sum.data.weeks.map((n, i) => <i key={i} style={{ height: `${4 + (n / Math.max(1, ...sum.data.weeks)) * 22}px` }} title={String(n)} />)}
              </span>
              <a className="btn btn-ghost btn-small" href={`/api/courses/${course.id}/join-codes.csv`} download><Icon name="download" size={16} /> {t('jc_csv')}</a>
            </div>
          )}
          <div className="jc-list-head">
            <b>{showAll ? t('jc_all_codes') : t('jc_active_codes', { n: active.length })}</b>
            {rows.length > active.length && (
              <button type="button" className="link-btn small" onClick={() => setShowAll((v) => !v)}>{showAll ? t('jc_show_active') : t('jc_show_all', { n: rows.length })}</button>
            )}
          </div>
          {course.join_policy === 'code' && active.length === 0 && <p className="notice small">{t('jc_none_active')}</p>}
          {shown.length === 0 ? (!active.length && !rows.length ? <Empty icon="ticket" title={t('jc_empty')} /> : null) : (
            <ul className="jc-list">
              {shown.map((c) => (
                <li key={c.id} className={c.status !== 'active' ? 'dim' : ''}>
                  <div className="jc-main">
                    <span className="invite-code sm">{c.code}</span>
                    <span className={`pill inv-${c.status}`}>{t('inv_' + c.status)}</span>
                    <span className="small muted">{c.uses}/{c.max_uses ?? '∞'}</span>
                  </div>
                  <div className="jc-meta small muted">
                    {c.note && <span>{c.note}</span>}
                    <span>{c.expires_at ? t('jc_until', { d: shortDate(c.expires_at, lang) }) : t('jc_no_expiry')}</span>
                    {c.used_by.length > 0 && <span>{t('invite_used_by')}: {c.used_by.join(', ')}</span>}
                  </div>
                  <div className="jc-actions">
                    {c.status === 'active' && (
                      <>
                        <button type="button" className="icon-btn" title={t('copy_code')} aria-label={t('copy_code')} onClick={() => copy(c.code)}><Icon name="copy" size={18} /></button>
                        <button type="button" className="icon-btn" title={t('copy_link')} aria-label={t('copy_link')} onClick={() => copy(joinCodeLink(c.code, site))}><Icon name="link" size={18} /></button>
                      </>
                    )}
                    {c.status !== 'revoked' && (
                      <ConfirmButton className="icon-btn btn-danger" confirmText={c.uses ? t('confirm_revoke') : t('confirm_delete')} onConfirm={() => revoke(c)}>
                        <Icon name="x" size={18} />
                      </ConfirmButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export function JoinCodesModal({ course, onClose, onChanged }) {
  const { t } = useT()
  return (
    <Modal open={!!course} onClose={onClose} title={course ? `${course.icon || ''} ${t('jc_title')} · ${course.title}` : ''} wide>
      {course && <JoinCodes course={course} onChanged={onChanged} />}
    </Modal>
  )
}

/** "Have a code?" — join whichever course the code belongs to. */
export function JoinByCode({ open, onClose, initial = '', onJoined }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [code, setCode] = useState(initial)
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api.post('/api/join-by-code', { code })
      await api.post(`/api/courses/${r.course.id}/activate`)
      toast(t('joined_course', { name: r.course.title }))
      onJoined?.(r.course)
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('have_code')}>
      <form className="form" onSubmit={submit}>
        <p className="small muted">{t('have_code_hint')}</p>
        <div className="join-gate-row">
          <input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-2345"
            autoComplete="off" autoCapitalize="characters" maxLength={14} aria-label={t('join_code_label')} />
          <button className="btn btn-primary" disabled={!code.trim() || busy}>{t('join_course')}</button>
        </div>
      </form>
    </Modal>
  )
}
