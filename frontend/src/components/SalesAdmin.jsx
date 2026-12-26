import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import { JoinCodesModal, joinCodeLink } from './JoinCodes'
import { Avatar } from './Social'
import { ConfirmButton, Empty, ErrorBox, Spinner } from './ui'

const STATUSES = ['', 'active', 'used', 'expired', 'revoked']
const PAGE = 100

function day(ts, lang) {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: '2-digit' })
}

/** Admin → Sales: how code sales are going across all courses, and every code in one list. */
export default function SalesAdmin() {
  const { t, lang } = useT()
  const sales = useLoad(() => api.get('/api/admin/sales'), [])
  const [codesFor, setCodesFor] = useState(null)
  const [filterCourse, setFilterCourse] = useState('')
  const [bump, setBump] = useState(0) // refreshes the code list after codes are made or revoked
  if (sales.error) return <ErrorBox error={sales.error} onRetry={sales.reload} />
  if (!sales.data) return <Spinner />
  const { total, courses, recent } = sales.data
  const refresh = () => { sales.reload(); setBump((b) => b + 1) }

  return (
    <div className="stack sales">
      <div className="stat-tiles">
        <div className="stat-tile"><b>{total.redeemed}</b><span>{t('sales_redeemed')}</span><small className="muted">{t('sales_recent_counts', { w: total.redeemed_7d, m: total.redeemed_30d })}</small></div>
        <div className="stat-tile"><b>{total.codes.active}</b><span>{t('sales_unused')}</span><small className="muted">{t('sales_made_n', { n: total.codes.total })}</small></div>
        <div className="stat-tile"><b>{total.on_code}</b><span>{t('sales_courses_on_code')}</span><small className="muted">{t('sales_courses_listed', { n: total.courses })}</small></div>
        <div className="stat-tile"><b>{total.codes.expired + total.codes.revoked}</b><span>{t('sales_dead')}</span><small className="muted">{t('inv_expired')} {total.codes.expired} · {t('inv_revoked')} {total.codes.revoked}</small></div>
      </div>

      <WeekChart weeks={total.weeks} />

      <section className="stack">
        <h2 className="section-title">{t('sales_by_course')}</h2>
        {courses.length === 0 ? <Empty icon="ticket" title={t('sales_none')}>{t('sales_none_hint')}</Empty> : (
          <ul className="sales-courses">
            {courses.map((c) => (
              <li key={c.id} className="panel" style={{ '--course-color': c.color }}>
                <div className="sales-course-head">
                  <span className="course-icon small-icon">{c.icon}</span>
                  <div className="grow">
                    <Link to={`/courses/${c.id}`}><b>{c.title}</b></Link>
                    <span className="small muted sales-sub">
                      {c.price_text || t('sales_no_price')} · {t('join_' + (c.join_policy || 'open') + '_short')} · {t('vis_' + c.visibility)}
                    </span>
                  </div>
                  <Spark weeks={c.weeks} />
                </div>
                <dl className="sales-nums">
                  <div title={t('sales_redeemed')}><dt>{t('sales_used_short')}</dt><dd>{c.redeemed}</dd></div>
                  <div title={t('sales_30d')}><dt>{t('sales_30d_short')}</dt><dd>{c.redeemed_30d}</dd></div>
                  <div title={t('sales_unused')}><dt>{t('sales_unused_short')}</dt><dd className={c.join_policy === 'code' && !c.codes.active ? 'warn' : ''}>{c.codes.active}</dd></div>
                  <div title={t('members_title')}><dt>{t('sales_members_short')}</dt><dd>{c.members}</dd></div>
                </dl>
                <div className="row-actions">
                  <button className="btn btn-small btn-primary" onClick={() => setCodesFor(c)}><Icon name="plus" size={16} /> {t('jc_make')}</button>
                  <button className="btn btn-small btn-ghost" onClick={() => { setFilterCourse(String(c.id)); document.getElementById('sales-codes')?.scrollIntoView({ behavior: 'smooth' }) }}>
                    <Icon name="ticket" size={16} /> {t('sales_see_codes')}
                  </button>
                  <a className="btn btn-small btn-ghost" href={`/api/courses/${c.id}/join-codes.csv`} download><Icon name="download" size={16} /> CSV</a>
                  {c.last_redeemed_at && <span className="small muted">{t('sales_last', { d: day(c.last_redeemed_at, lang) })}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {recent.length > 0 && (
        <section className="stack">
          <h2 className="section-title">{t('sales_latest')}</h2>
          <ul className="manage-list sales-recent">
            {recent.map((r) => (
              <li key={`${r.code}-${r.user_id}`}>
                <Avatar user={{ id: r.user_id, display_name: r.name, avatar: r.avatar }} size={32} />
                <div className="manage-main">
                  <b>{r.name}</b>
                  <span className="small muted">{r.course_icon} {r.course_title} · <span className="mono-code">{r.code}</span>{r.note ? ` · ${r.note}` : ''}</span>
                </div>
                <span className="small muted nowrap">{day(r.redeemed_at, lang)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AllCodes courses={courses} course={filterCourse} setCourse={setFilterCourse} bump={bump} onChanged={refresh} />
      <JoinCodesModal course={codesFor && { ...codesFor, join_policy: 'code' }} onClose={() => { setCodesFor(null); refresh() }} onChanged={refresh} />
    </div>
  )
}

/** Joins with a code per week, oldest on the left. One series, so no legend; each bar names its count on hover. */
function WeekChart({ weeks }) {
  const { t, lang } = useT()
  const max = Math.max(1, ...weeks)
  const label = (i) => {
    const d = new Date(Date.now() - (7 - i) * 7 * 86400000)
    return d.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short' })
  }
  return (
    <section className="panel sales-chart">
      <div className="week-head">
        <h2 className="section-title">{t('jc_weeks')}</h2>
        <span className="small muted">{t('sales_total_8w', { n: weeks.reduce((a, b) => a + b, 0) })}</span>
      </div>
      <div className="sales-bars" role="img" aria-label={`${t('jc_weeks')}: ${weeks.join(', ')}`}>
        {weeks.map((n, i) => (
          <div key={i} className="sales-col" title={`${t('sales_week_of', { d: label(i) })}: ${n}`}>
            <span className="sales-val">{n || ''}</span>
            <div className="sales-track"><i style={{ height: `${n ? Math.max(4, (n / max) * 100) : 0}%` }} /></div>
            <span className="sales-x">{label(i)}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

function Spark({ weeks }) {
  const { t } = useT()
  const max = Math.max(1, ...weeks)
  return (
    <span className="jc-spark" title={t('jc_weeks')} aria-label={`${t('jc_weeks')}: ${weeks.join(', ')}`}>
      {weeks.map((n, i) => <i key={i} style={{ height: `${4 + (n / max) * 22}px` }} title={String(n)} />)}
    </span>
  )
}

/** Every code across courses, newest first: filter, search, copy, revoke, download what's shown. */
function AllCodes({ courses, course, setCourse, bump, onChanged }) {
  const { t, lang, errorText } = useT()
  const { site } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [rows, setRows] = useState(null)
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 250)
    return () => clearTimeout(id)
  }, [q])
  const params = (offset) => new URLSearchParams({ ...(course ? { course_id: course } : {}), ...(status ? { status } : {}), ...(term ? { q: term } : {}), limit: PAGE, offset }).toString()
  const load = async (more = false) => {
    setBusy(true)
    try {
      const r = await api.get(`/api/admin/codes?${params(more ? rows.length : 0)}`)
      setRows(more ? [...rows, ...r.codes] : r.codes)
      setCount(r.total)
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => { load() }, [course, status, term, bump]) // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast(t('copied')) } catch { window.prompt(t('copy_this'), text) }
  }
  const revoke = async (c) => {
    try {
      await api.del(`/api/join-codes/${c.id}`)
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const csv = `/api/admin/codes.csv?${new URLSearchParams({ ...(course ? { course_id: course } : {}), ...(status ? { status } : {}), ...(term ? { q: term } : {}) })}`

  return (
    <section className="stack" id="sales-codes">
      <div className="week-head">
        <h2 className="section-title">{t('sales_all_codes')}</h2>
        <a className="btn btn-ghost btn-small" href={csv} download><Icon name="download" size={16} /> {t('sales_csv_shown')}</a>
      </div>
      <div className="sales-filters">
        <select value={course} onChange={(e) => setCourse(e.target.value)} aria-label={t('adm_courses')}>
          <option value="">{t('sales_all_courses')}</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.title}</option>)}
        </select>
        <div className="search-box sm">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('sales_search_ph')} />
        </div>
      </div>
      <div className="chip-row">
        {STATUSES.map((s) => (
          <button key={s} className={`chip ${status === s ? 'chip-active' : ''}`} onClick={() => setStatus(s)}>{s ? t('inv_' + s) : t('all')}</button>
        ))}
      </div>
      {rows === null ? <Spinner /> : rows.length === 0 ? <Empty icon="ticket" title={t('sales_no_codes')} /> : (
        <>
          <p className="small muted">{t('sales_showing', { n: rows.length, total: count })}</p>
          <ul className="jc-list sales-code-list">
            {rows.map((c) => (
              <li key={c.id} className={c.status !== 'active' ? 'dim' : ''}>
                <div className="jc-main">
                  <span className="invite-code sm">{c.code}</span>
                  <span className={`pill inv-${c.status}`}>{t('inv_' + c.status)}</span>
                  <span className="small muted">{c.uses}/{c.max_uses ?? '∞'}</span>
                </div>
                <div className="jc-meta small muted">
                  <span>{c.course_icon} {c.course_title}</span>
                  {c.note && <span>{c.note}</span>}
                  <span>{c.expires_at ? t('jc_until', { d: day(c.expires_at, lang) }) : t('jc_no_expiry')}</span>
                  {c.used_by.length > 0 && <span>{t('invite_used_by')}: {c.used_by.map((u) => `${u.name} (${day(u.at, lang)})`).join(', ')}</span>}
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
          {rows.length < count && <button className="btn btn-ghost" disabled={busy} onClick={() => load(true)}>{t('load_more_n', { n: Math.min(PAGE, count - rows.length) })}</button>}
        </>
      )}
    </section>
  )
}
