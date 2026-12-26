import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Brand } from '../components/Layout'
import Icon from '../components/Icon'
import { useAuth, useT } from '../context'
import { StagePicker } from '../components/Stage'

function LangSwitch() {
  const { lang, setLang } = useT()
  return (
    <div className="lang-toggle auth-lang" role="group">
      <button type="button" className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>Bahasa Indonesia</button>
      <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
    </div>
  )
}

const EMPTY = { username: '', email: '', password: '', confirm: '', display_name: '', invite: '', stage: '', seed_outline: true, seed_demo: true }

// Invite links look like /join/ABCD-EFGH (or ?invite=ABCD-EFGH).
function inviteFromUrl() {
  const m = window.location.pathname.match(/^\/join\/([A-Za-z0-9-]{4,20})\/?$/)
  return (m?.[1] || new URLSearchParams(window.location.search).get('invite') || '').toUpperCase()
}

function InviteField({ value, onChange, onCheck }) {
  const { t } = useT()
  const [check, setCheck] = useState(null)
  useEffect(() => {
    const code = value.trim()
    if (code.replace(/-/g, '').length < 8) { setCheck(null); onCheck?.(null); return }
    let live = true
    const h = setTimeout(() => {
      api.get(`/api/auth/invite/${encodeURIComponent(code)}`)
        .then((r) => { if (live) { setCheck(r); onCheck?.(r) } })
        .catch(() => { if (live) { setCheck(null); onCheck?.(null) } })
    }, 250)
    return () => { live = false; clearTimeout(h) }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="field">
      <span className="field-label">{t('invite_code')}</span>
      <input value={value} onChange={onChange} placeholder="ABCD-EFGH" autoCapitalize="characters" autoCorrect="off" spellCheck={false} required className="mono-input" autoFocus />
      {check?.valid && <span className="field-hint ok-text"><Icon name="check" size={14} /> {t('invite_ok')}</span>}
      {check && !check.valid && <span className="field-hint err-text">{t('err_' + check.reason)}</span>}
      {!check && <span className="field-hint">{t('invite_code_hint')}</span>}
    </label>
  )
}

export default function AuthPage({ setup }) {
  const { t, lang, errorText } = useT()
  const { setUser, site } = useAuth()
  const regMode = site?.registration || (site?.allow_registration ? 'open' : 'closed')
  const canRegister = !setup && regMode !== 'closed'
  const urlInvite = inviteFromUrl()
  const [mode, setMode] = useState(() =>
    canRegister && (urlInvite || new URLSearchParams(window.location.search).has('signup')) ? 'register' : 'login')
  const [f, setF] = useState(() => ({ ...EMPTY, invite: urlInvite }))
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  // When joining needs a code, sign-up is two steps: the code first, then the account.
  const [codeCheck, setCodeCheck] = useState(null)
  const [codeOk, setCodeOk] = useState(false)
  const register = mode === 'register'
  const needCode = register && regMode === 'invite'
  const codeStep = needCode && !codeOk
  const newAccount = setup || (register && !codeStep)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  // Opened from an invite link: once the code checks out, go straight to the account form.
  const autoNext = useRef(!!urlInvite)
  useEffect(() => {
    if (autoNext.current && codeCheck?.valid) { autoNext.current = false; setCodeOk(true) }
  }, [codeCheck])

  const switchMode = (m) => {
    setMode(m)
    setError(null)
    setF((s) => ({ ...s, password: '', confirm: '' }))
  }

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    if (codeStep) {
      if (codeCheck?.valid) setCodeOk(true)
      else setError(codeCheck ? t('err_' + codeCheck.reason) : t('invite_code_hint'))
      return
    }
    if (newAccount && f.password !== f.confirm) {
      setError(t('err_password_mismatch'))
      return
    }
    setBusy(true)
    try {
      const body = { username: f.username, email: f.email, password: f.password, display_name: f.display_name, stage: f.stage, lang }
      const r = setup
        ? await api.post('/api/auth/setup', { ...body, seed_outline: f.seed_outline, seed_demo: f.seed_demo })
        : register
          ? await api.post('/api/auth/register', { ...body, invite: f.invite })
          : await api.post('/api/auth/login', { username: f.username, password: f.password })
      if (register && window.location.pathname.startsWith('/join/')) window.history.replaceState(null, '', '/')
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
          <path d="M0 70h96c6 0 9-12 16-12s10 12 16 12h18l5 9 12-62 13 72 7-19h16c8 0 12-16 21-16s13 16 21 16h263" />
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
        <p className="muted">{setup ? t('setup_sub') : codeStep ? t('register_code_first') : register ? (urlInvite ? t('register_sub_invited', { site: site?.site_name || 'CoMed' }) : t('register_sub')) : t('login_sub')}</p>
        <LangSwitch />
        {codeStep && <InviteField value={f.invite} onChange={(e) => setF((s) => ({ ...s, invite: e.target.value.toUpperCase() }))} onCheck={setCodeCheck} />}
        {needCode && codeOk && (
          <p className="code-ok small"><Icon name="check" size={15} /> {t('invite_code')}: <b className="mono-code">{f.invite}</b>
            <button type="button" className="link-btn" onClick={() => { setCodeOk(false); setError(null) }}>{t('change')}</button></p>
        )}
        {newAccount && (
          <label className="field">
            <span className="field-label">{t('display_name')}</span>
            <input value={f.display_name} onChange={set('display_name')} autoComplete="name" />
          </label>
        )}
        {newAccount && <StagePicker value={f.stage} onChange={(s) => setF((x) => ({ ...x, stage: s }))} label={t('stage_signup')} dropdown />}
        {!codeStep && <label className="field">
          <span className="field-label">{newAccount ? t('username') : t('username_or_email')}</span>
          <input value={f.username} onChange={set('username')} autoComplete="username" required minLength={2} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>}
        {newAccount && (
          <label className="field">
            <span className="field-label">{t('email')}</span>
            <input type="email" value={f.email} onChange={set('email')} autoComplete="email" required={register} inputMode="email" autoCapitalize="none" spellCheck={false} />
            <span className="field-hint">{t('email_hint')}</span>
          </label>
        )}
        {!codeStep && <label className="field">
          <span className="field-label">{t('password')}</span>
          <input type="password" value={f.password} onChange={set('password')} autoComplete={newAccount ? 'new-password' : 'current-password'} required minLength={6} />
          {newAccount && <span className="field-hint">{t('password_hint')}</span>}
        </label>}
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
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || (codeStep && !codeCheck?.valid)}>
          {codeStep ? t('continue') : newAccount ? t('create_account') : t('sign_in')}
        </button>
        {!setup && !canRegister && <p className="small muted auth-note">{t('ask_admin_for_account')}</p>}
      </form>
    </div>
  )
}

/** Accounts made before email was required are asked once, right after they sign in. */
export function EmailGate() {
  const { t, errorText } = useT()
  const { setUser, user, logout } = useAuth()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const me = await api.patch('/api/me', { email })
      setUser({ ...user, ...me })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        <h1>{t('email_gate_title')}</h1>
        <p className="muted">{t('email_gate_text', { name: user.display_name })}</p>
        <label className="field">
          <span className="field-label">{t('email')}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus inputMode="email" autoCapitalize="none" spellCheck={false} />
          <span className="field-hint">{t('email_hint')}</span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || !email.trim()}>{t('save_and_continue')}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={logout}>{t('sign_out')}</button>
      </form>
    </div>
  )
}
