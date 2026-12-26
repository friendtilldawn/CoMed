// "Add to home screen": the browser's own install prompt where there is one (Chrome, Edge, Android),
// step-by-step help where there isn't (iPhone/iPad Safari, other browsers).
let deferred = null
const listeners = new Set()
const notify = () => listeners.forEach((fn) => fn())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our own button instead of the browser's mini-bar
    deferred = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    try { localStorage.setItem('ms_installed', '1') } catch { /* private mode */ }
    notify()
  })
}

export function isInstalled() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}

/** Which help to show when there's no prompt: 'ios' | 'android' | 'mac-safari' | 'desktop'. */
export function platform() {
  const ua = navigator.userAgent
  const iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (iOS) return 'ios'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'mac-safari'
  return 'desktop'
}

export const canPrompt = () => !!deferred

/** Shows the browser's install prompt. Resolves to true when accepted. */
export async function promptInstall() {
  if (!deferred) return false
  const e = deferred
  deferred = null
  e.prompt()
  const { outcome } = await e.userChoice
  notify()
  return outcome === 'accepted'
}

export function onInstallChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
