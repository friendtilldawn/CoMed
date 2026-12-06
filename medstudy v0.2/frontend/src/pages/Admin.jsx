import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { DEFAULTS, TOKENS, themeVars } from '../theme'
import { VisibilityBadge } from './Courses'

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
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState(null)
  const [f, setF] = useState({ username: '', password: '', display_name: '', role: 'user' })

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
      await api.post('/api/users', { username: f.username, password: f.password, display_name: f.display_name, is_admin: f.role === 'admin', can_edit: f.role !== 'user' })
      setOpen(false)
      setF({ username: '', password: '', display_name: '', role: 'user' })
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
            <tr><th>{t('display_name')}</th><th>{t('role')}</th><th>{t('adm_last_active')}</th><th>{t('reviewed')}</th><th>{t('adm_courses')}</th><th /></tr>
          </thead>
          <tbody>
            {users.data.map((u) => (
              <tr key={u.id}>
                <td><b>{u.display_name || u.username}</b><br /><span className="small muted">@{u.username}</span></td>
                <td>
                  <select value={roleOf(u)} disabled={u.id === user.id} onChange={(e) => setRole(u, e.target.value)}>
                    <option value="user">{t('role_user')}</option>
                    <option value="editor">{t('role_editor')}</option>
                    <option value="admin">{t('role_admin')}</option>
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
  const patch = async (id, body) => {
    try {
      await api.patch(`/api/courses/${id}`, body)
      courses.reload()
      toast(t('saved'))
    } catch (e) {
      toast(errorText(e), 'error')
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
      <p className="small muted">{t('adm_courses_hint')}</p>
      <div className="chip-row">
        {['', 'featured', 'public', 'private'].map((v) => (
          <button key={v} className={`chip ${filter === v ? 'chip-active' : ''}`} onClick={() => setFilter(v)}>{v ? t('vis_' + v) : t('all')}</button>
        ))}
      </div>
      {list.length === 0 ? <Empty icon="grid" title={t('no_courses')} /> : (
        <ul className="admin-courses">
          {list.map((c) => (
            <li key={c.id}>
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
                <ConfirmButton className="icon-btn btn-danger" onConfirm={async () => { await api.del(`/api/courses/${c.id}`); courses.reload() }}><Icon name="trash" size={18} /></ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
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
      <label className="toggle-row">
        <span><span className="toggle-label">{t('allow_registration')}</span><span className="field-hint">{t('allow_registration_hint')}</span></span>
        <input type="checkbox" role="switch" checked={s.allow_registration} onChange={(e) => patch({ allow_registration: e.target.checked })} />
      </label>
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
    </div>
  )
}
