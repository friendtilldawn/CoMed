import { lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { Spinner } from './ui'

// The reader (and PDF.js) is only downloaded the first time someone opens a PDF.
const PdfReader = lazy(() => import('./PdfReader'))

export const isPdf = (name) => /\.pdf$/i.test(name || '')

/** The reader in the page, with a full-screen button. */
export function PdfInline(props) {
  return (
    <Suspense fallback={<div className="pdf-reader is-inline pdf-wait"><Spinner /></div>}>
      <PdfReader inline {...props} />
    </Suspense>
  )
}

/** The reader over everything; `open` false renders nothing. */
export function PdfModal({ open, ...props }) {
  if (!open) return null
  return createPortal(
    <Suspense fallback={<div className="pdf-reader is-full pdf-wait"><Spinner /></div>}>
      <PdfReader {...props} />
    </Suspense>,
    document.body,
  )
}
