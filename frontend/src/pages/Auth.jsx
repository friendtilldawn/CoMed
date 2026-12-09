import { useState } from 'react'
import { api } from '../api'
import { Brand } from '../components/Layout'
import { useAuth, useT } from '../context'

function LangSwitch() {
  const { lang, setLang } = useT()
  return (
    <div className="lang-toggle auth-lang" role="group">
      <button type="button" className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>Bahasa Indonesia</button>
      <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
    </div>
  )
}

const EMPTY = { username: '', password: '', confirm: '', display_name: '', seed_outline: true, seed_demo: true }

export default function AuthPage({ setup }) {
  const { t, lang, errorText } = useT()
  const { setUser, site } = useAuth()
  const canRegister = !setup && !!site?.allow_registration
  const [mode, setMode] = useState(() => (canRegister && new URLSearchParams(window.location.search).has('signup') ? 'register' : 'login'))
  const [f, setF] = useState(EMPTY)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const register = mode === 'register'
  const newAccount = setup || register
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  const switchMode = (m) => {
    setMode(m)
    setError(null)
    setF((s) => ({ ...s, password: '', confirm: '' }))
  }

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    if (newAccount && f.password !== f.confirm) {
      setError(t('err_password_mismatch'))
      return
    }
    setBusy(true)
    try {
      const body = { username: f.username, password: f.password, display_name: f.display_name, lang }
      const r = setup
        ? await api.post('/api/auth/setup', { ...body, seed_outline: f.seed_outline, seed_demo: f.seed_demo })
        : register
          ? await api.post('/api/auth/register', body)
          : await api.post('/api/auth/login', { username: f.username, password: f.password })
      setUser(r.user)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth">
      <div className="auth-grid" aria-hidden="true">
        <svg viewBox="0 0 600 120" preserveAspectRatio="none">
          <path d="M0 70h120l12-18 12 36 16-70 14 70 10-18h80l10-10 10 10h316" />
        </svg>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        {canRegister && (
          <div className="segmented auth-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!register} className={!register ? 'on' : ''} onClick={() => switchMode('login')}>{t('sign_in')}</button>
            <button type="button" role="tab" aria-selected={register} className={register ? 'on' : ''} onClick={() => switchMode('register')}>{t('create_account')}</button>
          </div>
        )}
        <h1>{setup ? t('setup_title') : register ? t('register_title') : t('login_title')}</h1>
        <p className="muted">{setup ? t('setup_sub') : register ? t('register_sub') : t('login_sub')}</p>
        <LangSwitch />
        {newAccount && (
          <label className="field">
            <span className="field-label">{t('display_name')}</span>
            <input value={f.display_name} onChange={set('display_name')} autoComplete="name" placeholder={t('display_name_ph')} />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t('username')}</span>
          <input value={f.username} onChange={set('username')} autoComplete="username" required minLength={2} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <label className="field">
          <span className="field-label">{t('password')}</span>
          <input type="password" value={f.password} onChange={set('password')} autoComplete={newAccount ? 'new-password' : 'current-password'} required minLength={6} />
          {newAccount && <span className="field-hint">{t('password_hint')}</span>}
        </label>
        {newAccount && (
          <label className="field">
            <span className="field-label">{t('confirm_password')}</span>
            <input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" required minLength={6} />
          </label>
        )}
        {setup && (
          <fieldset className="checks">
            <label><input type="checkbox" checked={f.seed_outline} onChange={set('seed_outline')} /> {t('seed_outline')}</label>
            <label><input type="checkbox" checked={f.seed_demo} onChange={set('seed_demo')} /> {t('seed_demo')}</label>
          </fieldset>
        )}
        {register && <p className="small muted auth-note">{t('register_role_note')}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {newAccount ? t('create_account') : t('sign_in')}
        </button>
        {!setup && !canRegister && <p className="small muted auth-note">{t('ask_admin_for_account')}</p>}
      </form>
    </div>
  )
}
