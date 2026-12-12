import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { DICT } from './i18n-dict'
import { applyTheme, buildThemeCss } from './theme'

// ------------------------------------------------------------------ auth
const AuthCtx = createContext(null)

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, needsSetup: false, user: null, site: { site_name: 'CoMed' } })

  const refresh = useCallback(async () => {
    try {
      const s = await api.get('/api/auth/status')
      setState({ loading: false, needsSetup: s.needs_setup, user: s.user, site: s.site || { site_name: 'CoMed' } })
      if (s.site?.site_name) document.title = s.site.site_name
    } catch {
      setState((x) => ({ ...x, loading: false, needsSetup: false, user: null }))
    }
  }, [])

  useEffect(() => {
    refresh()
    const onUnauth = () => setState((s) => ({ ...s, user: null }))
    window.addEventListener('ms:unauthorized', onUnauth)
    return () => window.removeEventListener('ms:unauthorized', onUnauth)
  }, [refresh])

  const updateMe = useCallback(async (patch) => {
    const u = await api.patch('/api/me', patch)
    setState((s) => ({ ...s, user: u }))
    return u
  }, [])

  const setUser = useCallback((user) => setState((s) => ({ ...s, user, needsSetup: false })), [])
  const setSite = useCallback((site) => {
    setState((s) => ({ ...s, site }))
    if (site?.site_name) document.title = site.site_name
  }, [])

  const logout = useCallback(async () => {
    await api.post('/api/presence/leave').catch(() => {})
    await api.post('/api/auth/logout')
    setState((s) => ({ ...s, user: null }))
  }, [])

  const value = useMemo(() => ({ ...state, refresh, updateMe, setUser, setSite, logout }), [state, refresh, updateMe, setUser, setSite, logout])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)

// ------------------------------------------------------------------ i18n
const I18nCtx = createContext(null)

function guessLang() {
  const saved = localStorage.getItem('ms_lang')
  if (saved === 'id' || saved === 'en') return saved
  return (navigator.language || '').toLowerCase().startsWith('id') ? 'id' : 'en'
}

export function I18nProvider({ children }) {
  const { user, updateMe } = useAuth()
  const [localLang, setLocalLang] = useState(guessLang)
  const lang = user?.lang || localLang

  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.setItem('ms_lang', lang)
  }, [lang])

  const t = useCallback(
    (key, vars) => {
      let s = DICT[lang]?.[key] ?? DICT.en[key] ?? key
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v)
      return s
    },
    [lang],
  )

  const setLang = useCallback(
    async (l) => {
      setLocalLang(l)
      if (user) await updateMe({ lang: l })
    },
    [user, updateMe],
  )

  const errorText = useCallback(
    (err) => {
      const code = err?.code || err?.message || 'request_failed'
      const msg = DICT[lang]?.[`err_${code}`] ?? DICT.en[`err_${code}`] ?? t('err_request_failed')
      return err?.detail ? `${msg} (${err.detail})` : msg
    },
    [lang, t],
  )

  const value = useMemo(() => ({ lang, t, setLang, errorText }), [lang, t, setLang, errorText])
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>
}

export const useT = () => useContext(I18nCtx)

// ------------------------------------------------------------------ toast
const ToastCtx = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const idRef = useRef(0)
  const push = useCallback((text, kind = 'info') => {
    const id = ++idRef.current
    setToasts((ts) => [...ts, { id, text, kind }])
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast toast-${x.kind}`}>
            {x.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

// ------------------------------------------------------------------ theme
export function useTheme() {
  const { user, site } = useAuth()
  const st = user?.settings
  // New accounts get the server's default (light unless the admin changes it); "auto" follows the device.
  const mode = st?.theme || localStorage.getItem('ms_theme') || site?.default_theme || document.documentElement.getAttribute('data-default-theme') || 'light'
  const [themes, setThemes] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    window.addEventListener('ms:themes-changed', bump)
    return () => window.removeEventListener('ms:themes-changed', bump)
  }, [])

  useEffect(() => {
    if (!user || !st?.custom_theme_id) return
    api.get('/api/themes').then(setThemes).catch(() => setThemes([]))
  }, [user?.id, st?.custom_theme_id, version]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user && st?.custom_theme_id && themes === null) return
    const css = user ? buildThemeCss(st, themes || []) : localStorage.getItem('ms_theme_css') || ''
    const apply = () => applyTheme(css, mode)
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [user, mode, st?.accent, st?.custom_theme_id, themes]) // eslint-disable-line react-hooks/exhaustive-deps
}

// ------------------------------------------------------------------ data loading hook
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const fnRef = useRef(fn)
  fnRef.current = fn
  const reload = useCallback(async () => {
    try {
      const data = await fnRef.current()
      setState({ data, error: null, loading: false })
      return data
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }))
    }
  }, [])
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { ...state, reload, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) }
}
