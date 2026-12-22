// Thin fetch wrapper. Errors carry the backend "detail" code so the UI can translate it.
export class ApiError extends Error {
  constructor(code, status, detail = '') {
    super(code)
    this.code = code
    this.status = status
    this.detail = detail // e.g. where in an imported file the problem is
  }
}

async function request(method, url, body, isForm = false) {
  const opts = { method, credentials: 'same-origin', headers: {} }
  if (body !== undefined) {
    if (isForm) opts.body = body
    else {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
  }
  const res = await fetch(url, opts)
  if (res.status === 401 && !url.startsWith('/api/auth')) {
    window.dispatchEvent(new CustomEvent('ms:unauthorized'))
  }
  if (!res.ok) {
    let code = 'request_failed'
    let detail = ''
    try {
      const j = await res.json()
      if (typeof j.detail === 'string') code = j.detail
      else if (j.detail && typeof j.detail.code === 'string') ({ code, detail = '' } = j.detail)
    } catch {}
    throw new ApiError(code, res.status, detail)
  }
  const ct = res.headers.get('content-type') || ''
  return ct.includes('application/json') ? res.json() : res
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body ?? {}),
  patch: (url, body) => request('PATCH', url, body ?? {}),
  put: (url, body) => request('PUT', url, body ?? {}),
  del: (url) => request('DELETE', url),
  form: (url, formData) => request('POST', url, formData, true),
}

export function qs(params) {
  const p = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v)
  })
  const s = p.toString()
  return s ? `?${s}` : ''
}
