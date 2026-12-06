import { useState } from 'react'
import { api } from '../api'
import { Brand } from '../components/Layout'
import { useAuth, useT } from '../context'

function LangSwitch() {
  const { lang, setLang } = useT()
  return (
    <div className="lang-toggle auth-lang" role="group">
      <button className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>Bahasa Indonesia</button>
      <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
    </div>
  )
}

export default function AuthPage({ setup }) {
  const { t, lang, errorText } = useT()
  const { setUser, site } = useAuth()
  const [register, setRegister] = useState(false)
  const [f, setF] = useState({ username: '', password: '', display_name: '', seed_outline: true, seed_demo: true })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = setup
        ? await api.post('/api/auth/setup', { ...f, lang })
        : register
          ? await api.post('/api/auth/register', { ...f, lang })
          : await api.post('/api/auth/login', f)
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
        <h1>{setup ? t('setup_title') : register ? t('register_title') : t('login_title')}</h1>
        <p className="muted">{setup ? t('setup_sub') : register ? t('register_sub') : t('login_sub')}</p>
        <LangSwitch />
        {(setup || register) && (
          <label className="field">
            <span className="field-label">{t('display_name')}</span>
            <input value={f.display_name} onChange={set('display_name')} autoComplete="name" />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t('username')}</span>
          <input value={f.username} onChange={set('username')} autoComplete="username" required minLength={2} autoCapitalize="none" />
        </label>
        <label className="field">
          <span className="field-label">{t('password')}</span>
          <input type="password" value={f.password} onChange={set('password')} autoComplete={setup || register ? 'new-password' : 'current-password'} required minLength={6} />
          {(setup || register) && <span className="field-hint">{t('password_hint')}</span>}
        </label>
        {setup && (
          <fieldset className="checks">
            <label><input type="checkbox" checked={f.seed_outline} onChange={set('seed_outline')} /> {t('seed_outline')}</label>
            <label><input type="checkbox" checked={f.seed_demo} onChange={set('seed_demo')} /> {t('seed_demo')}</label>
          </fieldset>
        )}
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {setup || register ? t('create_account') : t('sign_in')}
        </button>
        {!setup && site?.allow_registration && (
          <button type="button" className="btn btn-ghost btn-block" onClick={() => { setRegister((r) => !r); setError(null) }}>
            {register ? t('have_account') : t('no_account')}
          </button>
        )}
      </form>
    </div>
  )
}
