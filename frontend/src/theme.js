// Theme engine: built-in palette + accent presets + admin-made custom themes.
// Tokens are plain hex colours; everything else (soft tints, pressed edges, text-on-brand) is derived.

export const TOKENS = ['bg', 'surface', 'surface2', 'ink', 'ink2', 'line', 'brand', 'amber', 'trace', 'good']

export const DEFAULTS = {
  light: { bg: '#eaf0ef', surface: '#ffffff', surface2: '#f4f8f7', ink: '#12211f', ink2: '#4b5f5c', line: '#d3dfdc', brand: '#0e6b66', amber: '#c98510', trace: '#cf3f36', good: '#23855a' },
  dark: { bg: '#0c1719', surface: '#122224', surface2: '#172b2e', ink: '#e1ebe9', ink2: '#9fb3b0', line: '#24403f', brand: '#3bae9f', amber: '#e5a83a', trace: '#f06a60', good: '#4cc08a' },
}

// [light, dark]
export const ACCENTS = {
  teal: ['#0e6b66', '#3bae9f'],
  blue: ['#2459a8', '#6aa6ea'],
  indigo: ['#4b47a8', '#a19df0'],
  plum: ['#7b3f8c', '#c993dc'],
  rose: ['#b23a5b', '#f0849f'],
  orange: ['#a8501a', '#f0a05a'],
  green: ['#2f7d3a', '#6cc47a'],
  graphite: ['#3b4a4f', '#a9b8bc'],
}

const FONTS = {
  jakarta: "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', system-ui, sans-serif",
  serif: "'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  rounded: "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Plus Jakarta Sans Variable', system-ui, sans-serif",
}
const RADII = { sharp: ['6px', '8px'], default: ['14px', '20px'], round: ['20px', '28px'] }

function luminance(hex) {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function onColor(hex) {
  try {
    return luminance(hex) > 0.36 ? '#0b1716' : '#ffffff'
  } catch {
    return '#ffffff'
  }
}

/** Full set of CSS custom properties for one mode, from (partial) tokens. */
export function themeVars(tokens = {}, mode = 'light', { font, radius } = {}) {
  const t = { ...DEFAULTS[mode], ...tokens }
  const v = {
    '--bg': t.bg,
    '--surface': t.surface,
    '--surface-2': t.surface2,
    '--ink': t.ink,
    '--ink-2': t.ink2,
    '--ink-3': `color-mix(in srgb, ${t.ink2} 70%, ${t.surface})`,
    '--line': t.line,
    '--line-2': `color-mix(in srgb, ${t.line} 55%, ${t.surface})`,
    '--brand': t.brand,
    '--brand-ink': `color-mix(in srgb, ${t.brand} 72%, #000)`,
    '--brand-soft': `color-mix(in srgb, ${t.brand} ${mode === 'dark' ? 22 : 15}%, ${t.surface})`,
    '--on-brand': onColor(t.brand),
    '--amber': t.amber,
    '--amber-ink': `color-mix(in srgb, ${t.amber} 72%, #000)`,
    '--amber-soft': `color-mix(in srgb, ${t.amber} ${mode === 'dark' ? 22 : 16}%, ${t.surface})`,
    '--trace': t.trace,
    '--trace-soft': `color-mix(in srgb, ${t.trace} ${mode === 'dark' ? 20 : 13}%, ${t.surface})`,
    '--good': t.good,
    '--grid-minor': `color-mix(in srgb, ${t.trace} 7%, transparent)`,
    '--grid-major': `color-mix(in srgb, ${t.trace} 15%, transparent)`,
    '--cat-definition': t.brand,
    '--cat-redflag': t.trace,
    '--cat-treatment': t.good,
  }
  if (font && FONTS[font]) v['--font'] = FONTS[font]
  if (radius && RADII[radius]) {
    v['--radius'] = RADII[radius][0]
    v['--radius-lg'] = RADII[radius][1]
  }
  return v
}

function block(selector, vars) {
  return `${selector}{${Object.entries(vars).map(([k, val]) => `${k}:${val}`).join(';')}}`
}

/** CSS overriding the built-in palette for the user's choice, or '' for the default look. */
export function buildThemeCss(settings, themes = []) {
  const custom = settings?.custom_theme_id ? themes.find((x) => x.id === settings.custom_theme_id) : null
  if (custom) {
    const opts = { font: custom.font, radius: custom.radius }
    return block(':root:root', themeVars(custom.light, 'light', opts)) + block(":root:root[data-theme='dark']", themeVars(custom.dark, 'dark', opts))
  }
  const accent = ACCENTS[settings?.accent]
  if (accent && settings.accent !== 'teal') {
    return block(':root:root', themeVars({ brand: accent[0] }, 'light')) + block(":root:root[data-theme='dark']", themeVars({ brand: accent[1] }, 'dark'))
  }
  return ''
}

export function applyTheme(css, mode) {
  let el = document.getElementById('ms-theme')
  if (!el) {
    el = document.createElement('style')
    el.id = 'ms-theme'
    document.head.appendChild(el)
  }
  el.textContent = css
  const dark = mode === 'dark' || (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() : bg || '#0E6B66')
  try {
    localStorage.setItem('ms_theme_css', css)
    localStorage.setItem('ms_theme', mode)
  } catch {}
}
