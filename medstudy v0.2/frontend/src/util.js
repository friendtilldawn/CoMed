export const CATEGORIES = ['definition', 'clinical', 'investigation', 'treatment', 'redflag', 'other', 'physiology']

export const CATEGORY_COLORS = {
  definition: 'var(--cat-definition)',
  clinical: 'var(--cat-clinical)',
  investigation: 'var(--cat-investigation)',
  treatment: 'var(--cat-treatment)',
  redflag: 'var(--cat-redflag)',
  other: 'var(--cat-other)',
  physiology: 'var(--cat-physiology)',
}

export function formatInterval(seconds, lang = 'id') {
  if (seconds == null) return ''
  const s = Math.max(0, seconds)
  const id = lang === 'id'
  if (s < 60) return id ? '<1mnt' : '<1m'
  if (s < 3600) return `${Math.round(s / 60)}${id ? 'mnt' : 'm'}`
  if (s < 86400) return `${Math.round(s / 3600)}${id ? 'j' : 'h'}`
  const d = s / 86400
  if (d < 30) return `${Math.round(d)}${id ? 'hr' : 'd'}`
  if (d < 365) return `${(d / 30).toFixed(d < 60 ? 1 : 0).replace('.0', '')}${id ? 'bln' : 'mo'}`
  return `${(d / 365).toFixed(1).replace('.0', '')}${id ? 'th' : 'y'}`
}

export function formatDuration(ms, lang = 'id') {
  const min = Math.round((ms || 0) / 60000)
  if (min < 60) return `${min} ${lang === 'id' ? 'mnt' : 'min'}`
  const h = Math.floor(min / 60)
  return `${h} ${lang === 'id' ? 'j' : 'h'} ${min % 60} ${lang === 'id' ? 'mnt' : 'min'}`
}

export function systemName(s, lang) {
  if (!s) return ''
  return lang === 'en' && s.name_en ? s.name_en : s.name
}

export function pct(n, d) {
  return d ? Math.round((100 * n) / d) : 0
}

export function ytThumb(id) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

export function ytEmbed(v) {
  const base = 'https://www.youtube-nocookie.com/embed/'
  if (v.video_id) {
    const p = new URLSearchParams({ rel: '0', autoplay: '1' })
    if (v.start_seconds) p.set('start', v.start_seconds)
    if (v.list_id) p.set('list', v.list_id)
    return `${base}${v.video_id}?${p}`
  }
  if (v.list_id) return `${base}videoseries?list=${v.list_id}&autoplay=1`
  return null
}

export function secondsToClock(s) {
  if (!s) return ''
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(sec).padStart(2, '0')}`
}

export function clozeNumbers(text) {
  const set = new Set()
  for (const m of (text || '').matchAll(/{{c(\d+)::/g)) set.add(Number(m[1]))
  return [...set].sort((a, b) => a - b)
}

export function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function isoToday() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
