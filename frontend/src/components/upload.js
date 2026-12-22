import { api } from '../api'

export async function uploadImage(file) {
  const fd = new FormData()
  fd.append('file', file)
  const r = await api.form('/api/media', fd)
  return r.url
}
