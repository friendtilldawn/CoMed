import { cpSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// PDF.js needs a few data files at run time (fonts for PDFs that don't embed them, character maps for
// CJK text, and image decoders). They're copied next to the app under /pdfjs/ and only fetched when needed.
const PDFJS = resolve('node_modules/pdfjs-dist')
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm']
function pdfjsAssets() {
  return {
    name: 'pdfjs-assets',
    apply: 'build',
    writeBundle(opts) {
      for (const d of PDFJS_DIRS) {
        const src = resolve(PDFJS, d)
        if (existsSync(src)) cpSync(src, resolve(opts.dir || 'dist', 'pdfjs', d), { recursive: true })
      }
    },
  }
}

// PDF.js's viewer stylesheet also styles its full app (.sidebar, .dialog, .page …), which would clash
// with CoMed's own classes. Keep only the parts the embedded reader uses.
const KEEP = [':root', '.textLayer', '.annotationLayer{', '.canvasWrapper', '.pdfViewer', '.spread', '[data-main-rotation']
function trimPdfViewerCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let out = ''
  let depth = 0
  let start = 0
  let prelude = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (ch === '{') {
      if (depth === 0) prelude = css.slice(start, i).trim()
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        const key = prelude.replace(/\s+/g, ' ')
        if (KEEP.some((k) => (k.endsWith('{') ? key === k.slice(0, -1) : key.startsWith(k)))) out += css.slice(start, i + 1) + '\n'
        start = i + 1
      }
    } else if (ch === ';' && depth === 0) {
      start = i + 1 // top-level @import etc.: drop
    }
  }
  return out
}
function pdfjsCss() {
  return {
    name: 'pdfjs-trim-css',
    enforce: 'pre',
    transform(code, id) {
      if (/pdfjs-dist[\\/].*pdf_viewer\.css$/.test(id)) return { code: trimPdfViewerCss(code), map: null }
      return null
    },
  }
}

export default defineConfig({
  plugins: [react(), pdfjsAssets(), pdfjsCss()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/media': 'http://localhost:8000',
    },
    fs: { allow: ['.'] },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
})
