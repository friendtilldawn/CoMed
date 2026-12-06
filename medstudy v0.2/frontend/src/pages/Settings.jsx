import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { ConfirmButton, Field, Modal } from '../components/ui'
import { ACCENTS } from '../theme'
import { ThemePreview } from './Admin'
import { useAuth, useLoad, useT, useToast } from '../context'

function Section({ id, title, children }) {
  return (
    <section className="panel settings-section" id={id}>
      <h2 className="section-title">{title}</h2>
      {children}
    </section>
  )
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="toggle-row">
      <span>
        <span className="toggle-label">{label}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export default function Settings() {
  const { t, lang, setLang, errorText } = useT()
  const { user, updateMe, logout } = useAuth()
  const toast = useToast()
  const loc = useLocation()
  const s = user.settings

  useEffect(() => {
    if (loc.hash) setTimeout(() => document.querySelector(loc.hash)?.scrollIntoView({ behavior: 'smooth' }), 150)
  }, [loc.hash])

  const setSetting = async (k, v) => {
    try {
      await updateMe({ settings: { [k]: v } })
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <div className="page narrow settings">
      <header className="page-head">
        <h1>{t('nav_settings')}</h1>
        <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size={18} /> {t('sign_out')}</button>
      </header>

      <nav className="settings-links mobile-only">
        <Link to="/stats" className="settings-link"><Icon name="chart" /> {t('nav_stats')}</Link>
        <Link to="/import" className="settings-link"><Icon name="upload" /> {t('nav_import')}</Link>
        <Link to="/library" className="settings-link"><Icon name="library" /> {t('nav_library')}</Link>
        <Link to="/search" className="settings-link"><Icon name="search" /> {t('nav_search')}</Link>
        {user.is_admin && <Link to="/admin" className="settings-link"><Icon name="shield" /> {t('nav_admin')}</Link>}
      </nav>

      <Section title={t('profile')}>
        <Field label={t('display_name')}>
          <input defaultValue={user.display_name} onBlur={(e) => e.target.value !== user.display_name && updateMe({ display_name: e.target.value })} />
        </Field>
        <div className="field">
          <span className="field-label">{t('language')}</span>
          <div className="segmented">
            <button className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>Bahasa Indonesia</button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
          </div>
          <span className="field-hint">{t('language_hint')}</span>
        </div>
        <PasswordForm />
      </Section>

      <Section id="appearance" title={t('appearance')}>
        <Appearance settings={s} setSetting={setSetting} />
      </Section>

      <Section title={t('study_settings')}>
        <div className="form-row">
          <Field label={t('cards_per_batch')} hint={t('batch_hint')}>
            <input type="number" min={2} max={30} key={'batch_size-' + s.batch_size} defaultValue={s.batch_size} onBlur={(e) => Number(e.target.value) !== s.batch_size && setSetting('batch_size', Number(e.target.value))} />
          </Field>
          <Field label={t('daily_new_limit')}>
            <input type="number" min={0} max={500} key={'daily_new_limit-' + s.daily_new_limit} defaultValue={s.daily_new_limit} onBlur={(e) => Number(e.target.value) !== s.daily_new_limit && setSetting('daily_new_limit', Number(e.target.value))} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={t('daily_goal')} hint={t('daily_goal_hint')}>
            <input type="number" min={5} max={2000} key={'daily_goal-' + s.daily_goal} defaultValue={s.daily_goal} onBlur={(e) => Number(e.target.value) !== s.daily_goal && setSetting('daily_goal', Number(e.target.value))} />
          </Field>
          <RetentionField value={s.desired_retention} onCommit={(v) => setSetting('desired_retention', v)} />
        </div>
        <Toggle checked={s.lock_progression} onChange={(v) => setSetting('lock_progression', v)} label={t('lock_progression')} hint={t('lock_progression_hint')} />
        <Toggle checked={s.physiology_last} onChange={(v) => setSetting('physiology_last', v)} label={t('physiology_last')} hint={t('physiology_last_hint')} />
        <Toggle checked={s.shuffle_quiz} onChange={(v) => setSetting('shuffle_quiz', v)} label={t('shuffle_quiz')} />
        <div className="form-row">
          <Field label={t('timezone')}>
            <select value={s.timezone} onChange={(e) => setSetting('timezone', e.target.value)}>
              {['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Singapore', 'Europe/London', 'UTC'].map((z) => <option key={z}>{z}</option>)}
            </select>
          </Field>
          <Field label={t('day_start_hour')} hint={t('day_start_hint')}>
            <input type="number" min={0} max={12} key={'day_start_hour-' + s.day_start_hour} defaultValue={s.day_start_hour} onBlur={(e) => Number(e.target.value) !== s.day_start_hour && setSetting('day_start_hour', Number(e.target.value))} />
          </Field>
        </div>
      </Section>

      <Section id="rotations" title={t('rotations')}>
        <Rotations />
      </Section>

      <Section title={t('privacy')}>
        <Toggle checked={s.share_progress_default} onChange={(v) => setSetting('share_progress_default', v)} label={t('share_default')} hint={t('share_default_hint')} />
      </Section>

      {user.is_admin && (
        <Link to="/admin" className="panel admin-link">
          <Icon name="shield" size={22} />
          <span><b>{t('nav_admin')}</b><span className="small muted">{t('admin_link_hint')}</span></span>
          <Icon name="right" />
        </Link>
      )}

      <Section title={t('data')}>
        <div className="row-actions">
          <Link to="/import" className="btn btn-ghost"><Icon name="upload" size={18} /> {t('import_apkg')}</Link>
          {user.is_admin && (
            <a className="btn btn-ghost" href="/api/admin/backup"><Icon name="download" size={18} /> {t('download_backup')}</a>
          )}
        </div>
        <p className="small muted">{t('backup_hint')}</p>
      </Section>

      <Section title={t('shortcuts')}>
        <dl className="shortcuts small">
          <dt><kbd>Space</kbd></dt><dd>{t('sc_reveal')}</dd>
          <dt><kbd>1</kbd>–<kbd>4</kbd></dt><dd>{t('sc_grade')}</dd>
          <dt><kbd>U</kbd></dt><dd>{t('undo')}</dd>
          <dt><kbd>F</kbd></dt><dd>{t('flag')}</dd>
          <dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>{t('sc_nav')}</dd>
          <dt><kbd>Esc</kbd></dt><dd>{t('close')}</dd>
        </dl>
      </Section>
    </div>
  )
}

function RetentionField({ value, onCommit }) {
  const { t } = useT()
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = () => v !== value && onCommit(v)
  return (
    <Field label={`${t('desired_retention')}: ${Math.round(v * 100)}%`} hint={t('retention_hint')}>
      <input type="range" min={0.8} max={0.97} step={0.01} value={v} onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </Field>
  )
}

function PasswordForm() {
  const { t, errorText } = useT()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ current: '', new: '' })
  const save = async () => {
    try {
      await api.post('/api/me/password', f)
      toast(t('password_changed'))
      setOpen(false)
      setF({ current: '', new: '' })
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <button className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>{t('change_password')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('change_password')}
        footer={<button className="btn btn-primary" onClick={save} disabled={f.new.length < 6}>{t('save')}</button>}>
        <div className="form">
          <Field label={t('current_password')}><input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" /></Field>
          <Field label={t('new_password')} hint={t('password_hint')}><input type="password" value={f.new} onChange={(e) => setF({ ...f, new: e.target.value })} autoComplete="new-password" /></Field>
        </div>
      </Modal>
    </>
  )
}

function Rotations() {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const rots = useLoad(() => api.get('/api/rotations'), [])
  const systems = useLoad(() => api.get('/api/systems?all=1'), [])
  const empty = { name: '', system_id: '', start_date: '', end_date: '', exam_date: '' }
  const [f, setF] = useState(empty)
  const [open, setOpen] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const fmt = (d) => (d ? new Date(d + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short' }) : '–')

  const save = async () => {
    try {
      await api.post('/api/rotations', { ...f, system_id: f.system_id ? Number(f.system_id) : null })
      setF(empty)
      setOpen(false)
      rots.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const activate = async (r) => {
    await api.patch(`/api/rotations/${r.id}`, { active: !r.active })
    rots.reload()
  }
  const remove = async (r) => {
    await api.del(`/api/rotations/${r.id}`)
    rots.reload()
  }

  return (
    <div className="stack">
      <p className="small muted">{t('rotations_hint')}</p>
      <ul className="rot-list">
        {(rots.data || []).map((r) => (
          <li key={r.id} className={r.active ? 'active' : ''}>
            <span className="rot-icon">{r.system?.icon || '🏥'}</span>
            <div className="rot-body">
              <b>{r.name}</b>
              <span className="small muted">
                {fmt(r.start_date)} – {fmt(r.end_date)}{r.exam_date ? ` · ${t('exam')}: ${fmt(r.exam_date)}` : ''}
              </span>
            </div>
            <button className={`btn btn-small ${r.active ? 'btn-primary' : 'btn-ghost'}`} onClick={() => activate(r)}>
              {r.active ? t('active') : t('set_active')}
            </button>
            <ConfirmButton className="icon-btn btn-danger" onConfirm={() => remove(r)}><Icon name="trash" size={18} /></ConfirmButton>
          </li>
        ))}
      </ul>
      <button className="btn btn-ghost" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> {t('add_rotation')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('add_rotation')}
        footer={<button className="btn btn-primary" disabled={!f.name.trim()} onClick={save}>{t('save')}</button>}>
        <div className="form">
          <Field label={t('rotation_name')}><input value={f.name} onChange={set('name')} placeholder="Stase Ilmu Penyakit Dalam" autoFocus /></Field>
          <Field label={t('linked_system')} hint={t('linked_system_hint')}>
            <select value={f.system_id} onChange={set('system_id')}>
              <option value="">—</option>
              {(systems.data || []).map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name} — {s.course_title}</option>)}
            </select>
          </Field>
          <div className="form-row">
            <Field label={t('start_date')}><input type="date" value={f.start_date} onChange={set('start_date')} /></Field>
            <Field label={t('end_date')}><input type="date" value={f.end_date} onChange={set('end_date')} /></Field>
          </div>
          <Field label={t('exam_date')}><input type="date" value={f.exam_date} onChange={set('exam_date')} /></Field>
        </div>
      </Modal>
    </div>
  )
}

function Appearance({ settings: s, setSetting }) {
  const { t } = useT()
  const themes = useLoad(() => api.get('/api/themes'), [])
  const custom = s.custom_theme_id && (themes.data || []).find((x) => x.id === s.custom_theme_id)
  return (
    <div className="stack">
      <div className="field">
        <span className="field-label">{t('theme_mode')}</span>
        <div className="segmented">
          {['auto', 'light', 'dark'].map((th) => (
            <button key={th} className={s.theme === th ? 'on' : ''} onClick={() => setSetting('theme', th)}>
              <Icon name={th === 'dark' ? 'moon' : th === 'light' ? 'sun' : 'globe'} size={16} /> {t('theme_' + th)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">{t('accent_color')}</span>
        <div className="swatches" role="radiogroup" aria-label={t('accent_color')}>
          {Object.entries(ACCENTS).map(([key, [light, dark]]) => (
            <button
              key={key}
              role="radio"
              aria-checked={!custom && s.accent === key}
              className={`swatch ${!custom && s.accent === key ? 'on' : ''}`}
              style={{ '--sw-l': light, '--sw-d': dark }}
              onClick={async () => { if (s.custom_theme_id) await setSetting('custom_theme_id', 0); setSetting('accent', key) }}
              title={t('accent_' + key)}
            >
              <span />
              <small>{t('accent_' + key)}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">{t('custom_themes')}</span>
        {themes.loading && !themes.data ? null : (themes.data || []).length === 0 ? (
          <span className="field-hint">{t('no_custom_themes')}</span>
        ) : (
          <div className="theme-grid small-grid">
            {themes.data.map((th) => (
              <button key={th.id} className={`theme-card pick ${s.custom_theme_id === th.id ? 'on' : ''}`} onClick={() => setSetting('custom_theme_id', s.custom_theme_id === th.id ? 0 : th.id)}>
                <div className="theme-pair">
                  <ThemePreview tokens={th.light} mode="light" font={th.font} radius={th.radius} compact />
                  <ThemePreview tokens={th.dark} mode="dark" font={th.font} radius={th.radius} compact />
                </div>
                <span className="row-between"><b>{th.name}</b>{s.custom_theme_id === th.id && <Icon name="check" size={18} />}</span>
              </button>
            ))}
          </div>
        )}
        {custom && <button className="btn btn-small btn-ghost" onClick={() => setSetting('custom_theme_id', 0)}>{t('use_default_theme')}</button>}
      </div>
    </div>
  )
}
