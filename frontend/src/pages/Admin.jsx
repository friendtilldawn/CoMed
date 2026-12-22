import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { DEFAULTS, TOKENS, themeVars } from '../theme'
import { VisibilityBadge } from './Courses'
import { JoinCodesModal } from '../components/JoinCodes'
import { MembersModal } from '../components/Members'
import { STAGE_COLORS, StageTag, useStageTags } from '../components/Stage'

function bytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function when(ts, lang) {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short' })
}

export default function Admin() {
  const { t } = useT()
  const { user } = useAuth()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'overview'
  if (!user.is_admin) return <Navigate to="/" replace />
  const tabs = [
    { id: 'overview', label: t('adm_overview'), icon: 'chart' },
    { id: 'users', label: t('users'), icon: 'users' },
    { id: 'invites', label: t('adm_invites'), icon: 'ticket' },
    { id: 'bundles', label: t('packages'), icon: 'layers' },
    { id: 'courses', label: t('adm_courses'), icon: 'grid' },
    { id: 'themes', label: t('adm_themes'), icon: 'palette' },
    { id: 'site', label: t('adm_site'), icon: 'settings' },
  ]
  return (
    <div className="page">
      <header className="page-head">
        <h1><Icon name="shield" size={26} /> {t('nav_admin')}</h1>
      </header>
      <Tabs tabs={tabs} value={tab} onChange={(v) => setSp(v === 'overview' ? {} : { tab: v }, { replace: true })} />
      <div className="tab-panel">
        {tab === 'overview' && <Overview />}
        {tab === 'users' && <UsersAdmin />}
        {tab === 'invites' && <InvitesAdmin />}
        {tab === 'bundles' && <BundlesAdmin />}
        {tab === 'courses' && <CoursesAdmin />}
        {tab === 'themes' && <ThemesAdmin />}
        {tab === 'site' && <SiteAdmin />}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ overview
function Overview() {
  const { t } = useT()
  const { data: d, error, loading, reload } = useLoad(() => api.get('/api/admin/overview'), [])
  if (loading && !d) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const tiles = [
    [d.users, t('users'), `${d.active_7d} ${t('adm_active_7d')}`],
    [(d.courses.featured || 0) + (d.courses.public || 0) + (d.courses.private || 0), t('adm_courses'),
      `${d.courses.featured || 0} ${t('vis_featured').toLowerCase()} · ${d.courses.public || 0} ${t('vis_public').toLowerCase()} · ${d.courses.private || 0} ${t('vis_private').toLowerCase()}`],
    [d.cards.toLocaleString(), t('cards'), `${d.notes} ${t('tab_notes').toLowerCase()} · ${d.resources} ${t('tab_guidelines').toLowerCase()} · ${d.videos} ${t('tab_videos').toLowerCase()}`],
    [d.reviews_today.toLocaleString(), t('adm_reviews_today'), `${d.reviews_7d.toLocaleString()} ${t('adm_last_7d')}`],
    [bytes(d.db_bytes + d.media_bytes + d.files_bytes), t('adm_storage'), `DB ${bytes(d.db_bytes)} · media ${bytes(d.media_bytes)} · PDF ${bytes(d.files_bytes)}`],
  ]
  return (
    <div className="stack">
      <div className="stat-tiles">
        {tiles.map(([n, label, sub]) => (
          <div key={label} className="stat-tile"><b>{n}</b><span>{label}</span><small className="muted">{sub}</small></div>
        ))}
      </div>
      <div className="panel">
        <h2 className="section-title">{t('data')}</h2>
        <div className="row-actions">
          <a className="btn btn-ghost" href="/api/admin/backup"><Icon name="download" size={18} /> {t('download_backup')}</a>
          <button className="btn btn-ghost" onClick={async () => { await api.post('/api/admin/reindex'); reload() }}><Icon name="search" size={18} /> {t('adm_reindex')}</button>
        </div>
        <p className="small muted">{t('backup_hint')}</p>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ users
function roleOf(u) {
  return u.is_admin ? 'admin' : u.can_edit ? 'editor' : 'user'
}

function UsersAdmin() {
  const { t, lang, errorText } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const users = useLoad(() => api.get('/api/users'), [])
  const stageTags = useStageTags()
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState(null)
  const [em, setEm] = useState(null)
  const [f, setF] = useState({ username: '', email: '', password: '', display_name: '', role: 'user' })

  const patch = async (id, body, msg) => {
    try {
      await api.patch(`/api/users/${id}`, body)
      users.reload()
      if (msg) toast(msg)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const setRole = (u, role) => patch(u.id, { is_admin: role === 'admin', can_edit: role !== 'user' }, t('saved'))
  const add = async () => {
    try {
      await api.post('/api/users', { username: f.username, email: f.email, password: f.password, display_name: f.display_name, is_admin: f.role === 'admin', can_edit: f.role !== 'user' })
      setOpen(false)
      setF({ username: '', email: '', password: '', display_name: '', role: 'user' })
      users.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  if (users.loading && !users.data) return <Spinner />
  return (
    <div className="stack">
      <div className="section-actions">
        <button className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> {t('add_user')}</button>
      </div>
      <p className="small muted">{t('roles_hint')}</p>
      <div className="table-card">
        <table className="data-table">
          <thead>
            <tr><th>{t('display_name')}</th><th>{t('access')}</th><th>{t('stage_label')}</th><th>{t('adm_last_active')}</th><th>{t('reviewed')}</th><th>{t('adm_courses')}</th><th /></tr>
          </thead>
          <tbody>
            {users.data.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.display_name || u.username}</b><br /><span className="small muted">@{u.username}</span><br />
                  <button className="link-btn small" onClick={() => setEm({ id: u.id, name: u.display_name || u.username, value: u.email || '' })}>
                    {u.email || <span className="muted">{t('no_email_yet')}</span>}
                  </button>
                </td>
                <td>
                  <select value={roleOf(u)} disabled={u.id === user.id} onChange={(e) => setRole(u, e.target.value)}>
                    <option value="user">{t('role_user')}</option>
                    <option value="editor">{t('role_editor')}</option>
                    <option value="admin">{t('role_admin')}</option>
                  </select>
                </td>
                <td>
                  <select value={u.stage || ''} onChange={(e) => patch(u.id, { stage: e.target.value }, t('saved'))} aria-label={t('stage_label')}>
                    <option value="">—</option>
                    {stageTags.tags.map((s) => <option key={s.key} value={s.key}>{stageTags.name(s)}</option>)}
                  </select>
                </td>
                <td className="small">{when(u.last_active, lang)}</td>
                <td className="small">{u.reviews}</td>
                <td className="small">{u.courses}</td>
                <td className="cell-actions">
                  {u.id !== user.id && (
                    <>
                      <button className="btn btn-small btn-ghost" onClick={() => setPw({ id: u.id, name: u.display_name || u.username, value: '' })}>{t('reset_password')}</button>
                      <ConfirmButton className="icon-btn btn-danger" onConfirm={async () => { await api.del(`/api/users/${u.id}`); users.reload() }}><Icon name="trash" size={18} /></ConfirmButton>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">{t('delete_user_hint')}</p>

      <Modal open={open} onClose={() => setOpen(false)} title={t('add_user')}
        footer={<button className="btn btn-primary" disabled={f.username.length < 2 || f.password.length < 6} onClick={add}>{t('save')}</button>}>
        <div className="form">
          <Field label={t('display_name')}><input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
          <Field label={t('username')}><input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoCapitalize="none" /></Field>
          <Field label={t('email')} hint={t('adm_email_optional')}><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoCapitalize="none" /></Field>
          <Field label={t('password')} hint={t('password_hint')}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label={t('role')}>
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              <option value="user">{t('role_user')}</option>
              <option value="editor">{t('role_editor')}</option>
              <option value="admin">{t('role_admin')}</option>
            </select>
          </Field>
        </div>
      </Modal>
      <Modal open={!!em} onClose={() => setEm(null)} title={`${t('email')}: ${em?.name || ''}`}
        footer={<button className="btn btn-primary" onClick={async () => { await patch(em.id, { email: em.value }, t('saved')); setEm(null) }}>{t('save')}</button>}>
        <Field label={t('email')} hint={t('adm_email_hint')}><input type="email" value={em?.value || ''} onChange={(e) => setEm({ ...em, value: e.target.value })} autoFocus /></Field>
      </Modal>
      <Modal open={!!pw} onClose={() => setPw(null)} title={`${t('reset_password')}: ${pw?.name || ''}`}
        footer={<button className="btn btn-primary" disabled={(pw?.value || '').length < 6} onClick={async () => { await patch(pw.id, { password: pw.value }, t('password_changed')); setPw(null) }}>{t('save')}</button>}>
        <Field label={t('new_password')} hint={t('password_hint')}><input type="password" value={pw?.value || ''} onChange={(e) => setPw({ ...pw, value: e.target.value })} autoFocus /></Field>
      </Modal>
    </div>
  )
}

// ------------------------------------------------------------------ courses
function CoursesAdmin() {
  const { t, errorText } = useT()
  const toast = useToast()
  const courses = useLoad(() => api.get('/api/admin/courses'), [])
  const [filter, setFilter] = useState('')
  const [codesFor, setCodesFor] = useState(null)
  const [membersFor, setMembersFor] = useState(null)
  const patch = async (id, body) => {
    try {
      await api.patch(`/api/courses/${id}`, body)
      courses.reload()
      toast(t('saved'))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const featuredIds = (courses.data || []).filter((c) => c.visibility === 'featured').map((c) => c.id)
  const move = async (id, dir) => {
    const ids = [...featuredIds]
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    courses.setData((all) => {
      const byId = Object.fromEntries(all.map((c) => [c.id, c]))
      return [...ids.map((x) => byId[x]), ...all.filter((c) => c.visibility !== 'featured')]
    })
    try {
      await api.put('/api/admin/featured-order', { ids })
    } catch (e) {
      toast(errorText(e), 'error')
      courses.reload()
    }
  }
  if (courses.loading && !courses.data) return <Spinner />
  const list = (courses.data || []).filter((c) => !filter || c.visibility === filter)
  return (
    <div className="stack">
      <div className="section-actions">
        <Link className="btn btn-primary" to="/import"><Icon name="upload" size={18} /> {t('adm_new_course_apkg')}</Link>
        <Link className="btn btn-ghost" to="/discover"><Icon name="compass" size={18} /> {t('nav_discover')}</Link>
      </div>
      <p className="small muted">{t('adm_courses_hint')} {t('adm_featured_order_hint')}</p>
      <div className="chip-row">
        {['', 'featured', 'public', 'private'].map((v) => (
          <button key={v} className={`chip ${filter === v ? 'chip-active' : ''}`} onClick={() => setFilter(v)}>{v ? t('vis_' + v) : t('all')}</button>
        ))}
      </div>
      {list.length === 0 ? <Empty icon="grid" title={t('no_courses')} /> : (
        <ul className="admin-courses">
          {list.map((c) => (
            <li key={c.id}>
              {c.visibility === 'featured' && (
                <span className="order-btns">
                  <button className="icon-btn" disabled={featuredIds[0] === c.id} onClick={() => move(c.id, -1)} aria-label={t('move_up')} title={t('move_up')}><Icon name="up" size={16} /></button>
                  <button className="icon-btn" disabled={featuredIds[featuredIds.length - 1] === c.id} onClick={() => move(c.id, 1)} aria-label={t('move_down')} title={t('move_down')}><Icon name="down" size={16} /></button>
                </span>
              )}
              <span className="course-icon small-icon">{c.icon}</span>
              <div className="admin-course-body">
                <Link to={`/courses/${c.id}`}><b>{c.title}</b></Link>
                <span className="small muted">{t('by_user', { name: c.owner_name || '—' })} · {c.systems_count} {t('systems_lc')} · {c.cards_count} {t('cards')} · {c.members_count} {t('members_lc')}</span>
              </div>
              <div className="admin-course-ctl">
                <select value={c.visibility} onChange={(e) => patch(c.id, { visibility: e.target.value })} aria-label={t('visibility')}>
                  <option value="private">{t('vis_private')}</option>
                  <option value="public">{t('vis_public')}</option>
                  <option value="featured">{t('vis_featured')}</option>
                </select>
                {c.visibility === 'featured' && (
                  <label className="check small"><input type="checkbox" checked={!!c.auto_enroll} onChange={(e) => patch(c.id, { auto_enroll: e.target.checked })} /> {t('auto_enroll_short')}</label>
                )}
                {c.visibility !== 'private' && (
                  <select value={c.join_policy || 'open'} onChange={(e) => patch(c.id, { join_policy: e.target.value })} aria-label={t('who_can_join')} title={t('who_can_join')}>
                    <option value="open">{t('join_open')}</option>
                    <option value="code">{t('join_code_short')}</option>
                    <option value="closed">{t('join_closed')}</option>
                  </select>
                )}
                {c.visibility !== 'private' && c.join_policy === 'code' && (
                  <button className={`btn btn-small btn-ghost jc-open ${c.join_codes_active ? '' : 'warn'}`} onClick={() => setCodesFor(c)} title={t('jc_title')}>
                    <Icon name="ticket" size={16} /> {t('jc_codes_n', { n: c.join_codes_active || 0 })}
                  </button>
                )}
                <button className="btn btn-small btn-ghost" onClick={() => setMembersFor(c)} title={t('members_title')}><Icon name="users" size={16} /> {c.members_count}</button>
                <ConfirmButton className="icon-btn btn-danger" onConfirm={async () => { await api.del(`/api/courses/${c.id}`); courses.reload() }}><Icon name="trash" size={18} /></ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      <MembersModal course={membersFor} onClose={() => setMembersFor(null)} onChanged={courses.reload} />
      <JoinCodesModal course={codesFor && { ...codesFor, join_policy: 'code' }} onClose={() => setCodesFor(null)} onChanged={courses.reload} />
    </div>
  )
}

// ------------------------------------------------------------------ themes
export function ThemePreview({ tokens, mode, font, radius, compact }) {
  const vars = themeVars(tokens, mode, { font, radius })
  return (
    <div className={`theme-preview ${compact ? 'compact' : ''}`} style={{ ...vars, background: 'var(--bg)', color: 'var(--ink)', fontFamily: 'var(--font)' }}>
      <div className="tp-card">
        <div className="tp-head"><span className="tp-dot" /> <b>Kardiologi</b><span className="tp-pill">12 tempo</span></div>
        <svg viewBox="0 0 160 24" className="tp-trace" aria-hidden="true"><path d="M0 14h50l5-7 5 12 7-18 6 18 4-5h83" /></svg>
        {!compact && <p className="tp-text">Kriteria elevasi ST: ≥1 mm di ≥2 sadapan bersebelahan.</p>}
        <div className="tp-actions">
          <span className="tp-btn">Mulai</span>
          {!compact && <span className="tp-ghost">Lewati</span>}
          <span className="tp-flag">Red flag</span>
        </div>
      </div>
    </div>
  )
}

const LABELS = { bg: 'theme_bg', surface: 'theme_surface', surface2: 'theme_surface2', ink: 'theme_ink', ink2: 'theme_ink2', line: 'theme_line', brand: 'theme_brand', amber: 'theme_amber', trace: 'theme_trace', good: 'theme_good' }

function ThemeEditor({ open, onClose, theme, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const blank = { name: '', font: 'jakarta', radius: 'default', light: { ...DEFAULTS.light }, dark: { ...DEFAULTS.dark } }
  const [f, setF] = useState(null)
  const [mode, setMode] = useState('light')
  const v = f || (theme ? { ...theme, light: { ...DEFAULTS.light, ...theme.light }, dark: { ...DEFAULTS.dark, ...theme.dark } } : blank)
  const setTok = (k, val) => setF({ ...v, [mode]: { ...v[mode], [k]: val } })
  const close = () => {
    setF(null)
    onClose()
  }
  const save = async () => {
    try {
      const body = { name: v.name, font: v.font, radius: v.radius, light: v.light, dark: v.dark }
      if (theme?.id) await api.patch(`/api/admin/themes/${theme.id}`, body)
      else await api.post('/api/admin/themes', body)
      window.dispatchEvent(new Event('ms:themes-changed'))
      toast(t('saved'))
      onSaved()
      close()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Modal open={open} onClose={close} wide title={theme?.id ? t('edit_theme') : t('new_theme')}
      footer={<button className="btn btn-primary" disabled={!v.name?.trim()} onClick={save}>{t('save')}</button>}>
      <div className="theme-editor">
        <div className="form">
          <Field label={t('theme_name')}><input value={v.name} onChange={(e) => setF({ ...v, name: e.target.value })} placeholder="Scrubs Biru" autoFocus /></Field>
          <div className="form-row">
            <Field label={t('theme_font')}>
              <select value={v.font} onChange={(e) => setF({ ...v, font: e.target.value })}>
                {['jakarta', 'serif', 'system', 'rounded'].map((x) => <option key={x} value={x}>{t('font_' + x)}</option>)}
              </select>
            </Field>
            <Field label={t('theme_radius')}>
              <select value={v.radius} onChange={(e) => setF({ ...v, radius: e.target.value })}>
                {['sharp', 'default', 'round'].map((x) => <option key={x} value={x}>{t('radius_' + x)}</option>)}
              </select>
            </Field>
          </div>
          <div className="segmented">
            <button className={mode === 'light' ? 'on' : ''} onClick={() => setMode('light')}><Icon name="sun" size={16} /> {t('theme_light')}</button>
            <button className={mode === 'dark' ? 'on' : ''} onClick={() => setMode('dark')}><Icon name="moon" size={16} /> {t('theme_dark')}</button>
          </div>
          <div className="token-grid">
            {TOKENS.map((k) => (
              <label key={k} className="token">
                <input type="color" value={v[mode][k]} onChange={(e) => setTok(k, e.target.value)} />
                <span>{t(LABELS[k])}</span>
              </label>
            ))}
          </div>
          <button className="btn btn-small btn-ghost" onClick={() => setF({ ...v, [mode]: { ...DEFAULTS[mode] } })}>{t('reset_mode_colors')}</button>
        </div>
        <div className="theme-preview-wrap">
          <span className="small muted">{t('preview')} · {t(mode === 'light' ? 'theme_light' : 'theme_dark')}</span>
          <ThemePreview tokens={v[mode]} mode={mode} font={v.font} radius={v.radius} />
        </div>
      </div>
    </Modal>
  )
}

function ThemesAdmin() {
  const { t } = useT()
  const themes = useLoad(() => api.get('/api/themes'), [])
  const [editing, setEditing] = useState(null)
  if (themes.loading && !themes.data) return <Spinner />
  return (
    <div className="stack">
      <div className="section-actions">
        <button className="btn btn-primary" onClick={() => setEditing({})}><Icon name="plus" size={18} /> {t('new_theme')}</button>
      </div>
      <p className="small muted">{t('themes_admin_hint')}</p>
      {themes.data.length === 0 ? <Empty icon="palette" title={t('no_themes')} /> : (
        <div className="theme-grid">
          {themes.data.map((th) => (
            <div key={th.id} className="theme-card">
              <div className="theme-pair">
                <ThemePreview tokens={th.light} mode="light" font={th.font} radius={th.radius} compact />
                <ThemePreview tokens={th.dark} mode="dark" font={th.font} radius={th.radius} compact />
              </div>
              <div className="row-between">
                <b>{th.name}</b>
                <div className="row-actions">
                  <button className="icon-btn" onClick={() => setEditing(th)} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                  <ConfirmButton className="icon-btn btn-danger" onConfirm={async () => { await api.del(`/api/admin/themes/${th.id}`); window.dispatchEvent(new Event('ms:themes-changed')); themes.reload() }}><Icon name="trash" size={18} /></ConfirmButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <ThemeEditor open={!!editing} onClose={() => setEditing(null)} theme={editing?.id ? editing : null} onSaved={themes.reload} />
    </div>
  )
}

// ------------------------------------------------------------------ site
function SiteAdmin() {
  const { t, errorText } = useT()
  const { setSite } = useAuth()
  const toast = useToast()
  const site = useLoad(() => api.get('/api/admin/site'), [])
  const patch = async (body) => {
    try {
      const s = await api.patch('/api/admin/site', body)
      site.setData(s)
      setSite(s)
      toast(t('saved'))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  if (site.loading && !site.data) return <Spinner />
  const s = site.data
  return (
    <div className="panel stack">
      <Field label={t('site_name')} hint={t('site_name_hint')}>
        <input key={s.site_name} defaultValue={s.site_name} maxLength={40} onBlur={(e) => e.target.value !== s.site_name && patch({ site_name: e.target.value })} />
      </Field>
      <Field label={t('registration_mode')} hint={t('registration_mode_hint')}>
        <div className="segmented reg-mode" role="radiogroup">
          {['invite', 'open', 'closed'].map((m) => (
            <button key={m} type="button" role="radio" aria-checked={s.registration === m} className={s.registration === m ? 'on' : ''} onClick={() => patch({ registration: m })}>
              {t('reg_' + m)}
            </button>
          ))}
        </div>
      </Field>
      <Field label={t('public_url')} hint={t('public_url_hint')}>
        <input key={s.public_url} defaultValue={s.public_url} placeholder="https://study.friendtilldawn.com" inputMode="url" autoCapitalize="none" spellCheck={false}
          onBlur={(e) => e.target.value.trim().replace(/\/$/, '') !== s.public_url && patch({ public_url: e.target.value })} />
      </Field>
      <Field label={t('default_theme')} hint={t('default_theme_hint')}>
        <select value={s.default_theme} onChange={(e) => patch({ default_theme: e.target.value })}>
          <option value="light">{t('theme_light')}</option>
          <option value="dark">{t('theme_dark')}</option>
          <option value="auto">{t('theme_auto')}</option>
        </select>
      </Field>
      <label className="toggle-row">
        <span><span className="toggle-label">{t('enable_leaderboards')}</span><span className="field-hint">{t('enable_leaderboards_hint')}</span></span>
        <input type="checkbox" role="switch" checked={s.leaderboards} onChange={(e) => patch({ leaderboards: e.target.checked })} />
      </label>
      <Field label={t('default_language')}>
        <select value={s.default_lang} onChange={(e) => patch({ default_lang: e.target.value })}>
          <option value="id">Bahasa Indonesia</option>
          <option value="en">English</option>
        </select>
      </Field>
      <StudyRules />
      <RoleTags />
    </div>
  )
}

// Role tags people show next to their name (Preklinik, Dokter Muda, Dokter, …).
function RoleTags() {
  const { t, errorText } = useT()
  const { site, setSite } = useAuth()
  const toast = useToast()
  const list = useLoad(() => api.get('/api/admin/stage-tags'), [])
  const [draft, setDraft] = useState({ name_en: '', name_id: '', color: 'teal' })
  const done = (tags, msg = t('saved')) => {
    list.setData(tags)
    setSite({ ...site, stage_tags: tags.map(({ key, name_en, name_id, color }) => ({ key, name_en, name_id, color })) })
    toast(msg)
  }
  const call = async (fn, msg) => {
    try {
      done(await fn(), msg)
      return true
    } catch (e) {
      toast(errorText(e), 'error')
      return false
    }
  }
  const tags = list.data || []
  const move = (i, d) => {
    const keys = tags.map((x) => x.key)
    ;[keys[i], keys[i + d]] = [keys[i + d], keys[i]]
    call(() => api.put('/api/admin/stage-tags/order', { keys }))
  }
  const add = async (e) => {
    e.preventDefault()
    if (await call(() => api.post('/api/admin/stage-tags', draft), t('tag_added'))) setDraft({ name_en: '', name_id: '', color: draft.color })
  }
  return (
    <section className="role-tags">
      <h2 className="section-title">{t('role_tags')}</h2>
      <p className="small muted">{t('role_tags_hint')}</p>
      {list.loading && !list.data ? <Spinner /> : (
        <ul className="role-tag-list">
          {tags.map((x, i) => (
            <li key={x.key}>
              <span className="order-btns">
                <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('move_up')} title={t('move_up')}><Icon name="up" size={16} /></button>
                <button className="icon-btn" disabled={i === tags.length - 1} onClick={() => move(i, 1)} aria-label={t('move_down')} title={t('move_down')}><Icon name="down" size={16} /></button>
              </span>
              <div className="role-tag-fields">
                <label><span className="small muted">Indonesia</span>
                  <input key={`${x.key}-id-${x.name_id}`} defaultValue={x.name_id} maxLength={30}
                    onBlur={(e) => e.target.value.trim() !== x.name_id && call(() => api.patch(`/api/admin/stage-tags/${x.key}`, { name_id: e.target.value }))} /></label>
                <label><span className="small muted">English</span>
                  <input key={`${x.key}-en-${x.name_en}`} defaultValue={x.name_en} maxLength={30}
                    onBlur={(e) => e.target.value.trim() !== x.name_en && call(() => api.patch(`/api/admin/stage-tags/${x.key}`, { name_en: e.target.value }))} /></label>
              </div>
              <ColorDots value={x.color} onChange={(color) => call(() => api.patch(`/api/admin/stage-tags/${x.key}`, { color }))} />
              <span className="role-tag-preview"><StageTag stage={x.key} /><span className="small muted">{t('tag_people', { n: x.users })}</span></span>
              <ConfirmButton className="icon-btn btn-danger" confirmText={x.users ? t('tag_delete_confirm', { n: x.users }) : t('confirm_delete')}
                onConfirm={() => call(() => api.del(`/api/admin/stage-tags/${x.key}`), t('deleted'))}>
                <Icon name="trash" size={18} />
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      <form className="role-tag-add" onSubmit={add}>
        <div className="role-tag-fields">
          <label><span className="small muted">Indonesia</span>
            <input value={draft.name_id} maxLength={30} onChange={(e) => setDraft({ ...draft, name_id: e.target.value })} placeholder={t('tag_ph_id')} /></label>
          <label><span className="small muted">English</span>
            <input value={draft.name_en} maxLength={30} onChange={(e) => setDraft({ ...draft, name_en: e.target.value })} placeholder={t('tag_ph_en')} /></label>
        </div>
        <ColorDots value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
        <button className="btn btn-primary" disabled={!draft.name_en.trim() && !draft.name_id.trim()}><Icon name="plus" size={18} /> {t('add_tag')}</button>
      </form>
    </section>
  )
}

function ColorDots({ value, onChange }) {
  const { t } = useT()
  return (
    <span className="color-dots" role="radiogroup" aria-label={t('tag_color')}>
      {STAGE_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} title={c}
          className={`color-dot stage-c-${c} ${value === c ? 'on' : ''}`} onClick={() => value !== c && onChange(c)} />
      ))}
    </span>
  )
}

// How studying works for everyone (these used to be in each person's settings).
function StudyRules() {
  const { t, errorText } = useT()
  const { refresh } = useAuth()
  const toast = useToast()
  const r = useLoad(() => api.get('/api/admin/study-rules'), [])
  if (!r.data) return null
  const v = r.data.rules
  const save = async (body) => {
    try {
      const out = await api.put('/api/admin/study-rules', body)
      r.setData({ ...r.data, rules: out.rules })
      refresh?.()
      toast(t('saved'))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const num = (k, min, max, step = 1) => (
    <input type="number" min={min} max={max} step={step} key={k + v[k]} defaultValue={v[k]}
      onBlur={(e) => Number(e.target.value) !== v[k] && save({ [k]: Number(e.target.value) })} />
  )
  const toggle = (k) => (
    <label className="toggle-row">
      <span><span className="toggle-label">{t(k)}</span><span className="field-hint">{t(k + '_hint')}</span></span>
      <input type="checkbox" role="switch" checked={!!v[k]} onChange={(e) => save({ [k]: e.target.checked })} />
    </label>
  )
  return (
    <section className="study-rules">
      <h3 className="section-title">{t('study_rules')}</h3>
      <p className="small muted">{t('study_rules_hint')}</p>
      <div className="form-row">
        <Field label={t('cards_per_batch')} hint={t('batch_hint')}>{num('batch_size', 2, 30)}</Field>
        <Field label={t('desired_retention')} hint={t('retention_hint')}>{num('desired_retention', 0.7, 0.99, 0.01)}</Field>
      </div>
      <div className="form-row">
        <Field label={t('daily_review_limit')} hint={t('daily_review_limit_hint')}>{num('daily_review_limit', 10, 5000)}</Field>
        <Field label={t('day_start_hour')} hint={t('day_start_hint')}>{num('day_start_hour', 0, 12)}</Field>
      </div>
      {toggle('lock_progression')}
      {toggle('physiology_last')}
      {toggle('shuffle_quiz')}
      {toggle('skdi_first')}
    </section>
  )
}

// ------------------------------------------------------------------ sign-up invites
export function inviteLink(code, site) {
  const base = (site?.public_url || window.location.origin).replace(/\/$/, '')
  return `${base}/join/${code}`
}

function InvitesAdmin() {
  const { t, lang, errorText } = useT()
  const { site } = useAuth()
  const toast = useToast()
  const list = useLoad(() => api.get('/api/admin/invites'), [])
  const [f, setF] = useState({ note: '', max_uses: 1, expires_days: 7 })
  const [fresh, setFresh] = useState(null)
  const [busy, setBusy] = useState(false)

  const create = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api.post('/api/admin/invites', { ...f, expires_days: f.expires_days || null })
      setFresh(r.code)
      setF((x) => ({ ...x, note: '' }))
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(t('copied'))
    } catch {
      window.prompt(t('copy_this'), text)
    }
  }
  const waText = (code) => t('invite_wa_text', { site: site?.site_name || 'CoMed', link: inviteLink(code, site), code })
  const revoke = async (inv) => {
    try {
      await api.del(`/api/admin/invites/${inv.id}`)
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }
  const regMode = site?.registration

  return (
    <div className="stack">
      {regMode !== 'invite' && (
        <p className="notice">{regMode === 'open' ? t('invites_mode_open') : t('invites_mode_closed')}</p>
      )}
      <form className="panel invite-form" onSubmit={create}>
        <h2 className="panel-title"><Icon name="ticket" size={20} /> {t('new_invite')}</h2>
        <div className="invite-grid">
          <Field label={t('invite_note')} hint={t('invite_note_hint')}>
            <input value={f.note} maxLength={80} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('invite_note_ph')} />
          </Field>
          <Field label={t('invite_uses')}>
            <select value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: Number(e.target.value) })}>
              {[1, 5, 10, 25, 50].map((n) => <option key={n} value={n}>{n === 1 ? t('invite_single_use') : t('invite_n_uses', { n })}</option>)}
            </select>
          </Field>
          <Field label={t('invite_expires')}>
            <select value={f.expires_days} onChange={(e) => setF({ ...f, expires_days: Number(e.target.value) })}>
              {[1, 7, 30].map((d) => <option key={d} value={d}>{t('invite_in_days', { d })}</option>)}
              <option value={0}>{t('invite_never')}</option>
            </select>
          </Field>
        </div>
        <button className="btn btn-primary" disabled={busy}><Icon name="plus" size={18} /> {t('generate_invite')}</button>
        {fresh && (
          <div className="invite-fresh" role="status">
            <span className="invite-code">{fresh}</span>
            <code className="invite-link">{inviteLink(fresh, site)}</code>
            <div className="row-actions">
              <button type="button" className="btn btn-small" onClick={() => copy(inviteLink(fresh, site))}><Icon name="link" size={16} /> {t('copy_link')}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => copy(fresh)}><Icon name="copy" size={16} /> {t('copy_code')}</button>
              <a className="btn btn-small btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(waText(fresh))}`} target="_blank" rel="noreferrer"><Icon name="share" size={16} /> WhatsApp</a>
            </div>
          </div>
        )}
      </form>

      <div className="panel">
        <h2 className="panel-title">{t('invites')}</h2>
        {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : !list.data.length ? (
          <Empty icon="ticket" title={t('no_invites')} />
        ) : (
          <div className="table-card">
            <table className="data-table invites-table">
              <thead>
                <tr><th>{t('invite_code')}</th><th>{t('invite_note')}</th><th>{t('status')}</th><th>{t('invite_used_by')}</th><th>{t('invite_expires')}</th><th /></tr>
              </thead>
              <tbody>
                {list.data.map((inv) => (
                  <tr key={inv.id} className={inv.status !== 'active' ? 'dim' : ''}>
                    <td><span className="invite-code sm">{inv.code}</span></td>
                    <td>{inv.note || <span className="muted">—</span>}</td>
                    <td><span className={`pill inv-${inv.status}`}>{t('inv_' + inv.status)}</span> <span className="small muted">{inv.uses}/{inv.max_uses}</span></td>
                    <td className="small">{inv.used_by.length ? inv.used_by.join(', ') : <span className="muted">—</span>}</td>
                    <td className="small">{inv.expires_at ? when(inv.expires_at, lang) : t('invite_never')}</td>
                    <td className="row-actions nowrap">
                      {inv.status === 'active' && (
                        <>
                          <button className="icon-btn" title={t('copy_link')} aria-label={t('copy_link')} onClick={() => copy(inviteLink(inv.code, site))}><Icon name="link" size={18} /></button>
                          <a className="icon-btn" title="WhatsApp" aria-label="WhatsApp" href={`https://wa.me/?text=${encodeURIComponent(waText(inv.code))}`} target="_blank" rel="noreferrer"><Icon name="share" size={18} /></a>
                        </>
                      )}
                      {inv.status !== 'revoked' && (
                        <ConfirmButton className="btn btn-small btn-ghost btn-danger" confirmText={inv.uses ? t('confirm_revoke') : t('confirm_delete')} onConfirm={() => revoke(inv)}>
                          <Icon name="x" size={16} /> {inv.uses ? t('revoke') : t('delete')}
                        </ConfirmButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ packages (bundles of courses)
function BundlesAdmin() {
  const { t, errorText } = useT()
  const toast = useToast()
  const list = useLoad(() => api.get('/api/bundles'), [])
  const courses = useLoad(() => api.get('/api/admin/courses'), [])
  const [edit, setEdit] = useState(null) // null | {} (new) | bundle
  const remove = async (b) => {
    try {
      await api.del(`/api/bundles/${b.id}`)
      list.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const move = async (b, dir) => {
    const arr = [...list.data]
    const i = arr.findIndex((x) => x.id === b.id)
    const j = i + dir
    if (j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    await Promise.all(arr.map((x, pos) => api.patch(`/api/bundles/${x.id}`, { position: pos })))
    list.reload()
  }
  return (
    <div className="stack">
      <p className="small muted">{t('packages_admin_hint')}</p>
      <div><button className="btn btn-primary" onClick={() => setEdit({})}><Icon name="plus" size={18} /> {t('new_package')}</button></div>
      {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <Empty icon="layers" title={t('no_packages_yet')} /> : (
        <ul className="bundle-admin-list">
          {list.data.map((b, i) => (
            <li key={b.id} className="panel">
              <span className="bundle-icon">{b.icon}</span>
              <div className="bundle-admin-main">
                <b>{b.title}</b>
                <span className="small muted">{b.courses.map((c) => `${c.icon} ${c.title}`).join('  ·  ') || t('no_courses_in_package')}</span>
              </div>
              <div className="row-actions nowrap">
                <button className="icon-btn" disabled={i === 0} onClick={() => move(b, -1)} aria-label={t('move_up')}><Icon name="up" size={18} /></button>
                <button className="icon-btn" disabled={i === list.data.length - 1} onClick={() => move(b, 1)} aria-label={t('move_down')}><Icon name="down" size={18} /></button>
                <button className="btn btn-ghost btn-small" onClick={() => setEdit(b)}><Icon name="edit" size={16} /> {t('edit')}</button>
                <ConfirmButton className="btn btn-ghost btn-small btn-danger" confirmText={t('confirm_delete')} onConfirm={() => remove(b)}>
                  <Icon name="trash" size={16} />
                </ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <BundleForm bundle={edit} courses={courses.data || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload() }} />}
    </div>
  )
}

function BundleForm({ bundle, courses, onClose, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState({ title: bundle.title || '', icon: bundle.icon || '🎒', description: bundle.description || '',
    course_ids: (bundle.courses || []).map((c) => c.id) })
  const [busy, setBusy] = useState(false)
  const toggle = (id) => setF((x) => ({ ...x, course_ids: x.course_ids.includes(id) ? x.course_ids.filter((c) => c !== id) : [...x.course_ids, id] }))
  const shareable = courses.filter((c) => c.visibility !== 'private')
  const save = async () => {
    setBusy(true)
    try {
      if (bundle.id) await api.patch(`/api/bundles/${bundle.id}`, f)
      else await api.post('/api/bundles', f)
      onSaved()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={onClose} title={bundle.id ? t('edit_package') : t('new_package')}
      footer={<button className="btn btn-primary" disabled={busy || !f.title.trim()} onClick={save}>{t('save')}</button>}>
      <div className="form">
        <div className="form-row">
          <Field label={t('icon')}><input className="emoji-input" value={f.icon} maxLength={8} onChange={(e) => setF({ ...f, icon: e.target.value })} /></Field>
          <Field label={t('package_name')}><input value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Paket Stase Mayor" autoFocus /></Field>
        </div>
        <Field label={t('description')}><input value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="IPD, IKA, Obsgin, Bedah" /></Field>
        <div className="field">
          <span className="field-label">{t('package_courses')}</span>
          <span className="field-hint">{t('package_courses_hint')}</span>
          <ul className="focus-list">
            {shareable.map((c) => {
              const n = f.course_ids.indexOf(c.id)
              return (
                <li key={c.id}>
                  <button type="button" className={`focus-item ${n >= 0 ? 'on' : ''}`} onClick={() => toggle(c.id)} aria-pressed={n >= 0}>
                    <span className="focus-num">{n >= 0 ? n + 1 : ''}</span>
                    <span className="focus-icon" style={{ background: c.color || 'var(--brand-soft)' }}>{c.icon}</span>
                    <span className="focus-text"><b>{c.title}</b><span className="small muted">{t('vis_' + c.visibility)}</span></span>
                    {n >= 0 && <Icon name="check" size={18} />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </Modal>
  )
}
