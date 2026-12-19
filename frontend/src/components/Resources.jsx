import { useState } from 'react'
import { api } from '../api'
import { useT, useToast } from '../context'
import { secondsToClock, ytEmbed, ytThumb } from '../util'
import Icon from './Icon'
import { ConfirmButton, Empty, Field, Modal } from './ui'
import { isPdf, PdfModal } from './Pdf'

const KINDS = ['guideline', 'textbook', 'journal', 'other']

export function ResourceList({ items, scope, canEdit, onChanged, showContext = false, compactEmpty = false, mine = false }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [reading, setReading] = useState(null)
  const year = new Date().getFullYear()

  const remove = async (id) => {
    try {
      await api.del(`/api/resources/${id}`)
      onChanged?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <div className="stack">
      <PdfModal open={!!reading} url={reading ? `/api/files/${reading.id}` : ''} title={reading?.title} onClose={() => setReading(null)} />
      {canEdit && scope && (
        <div className="section-actions">
          <button className="btn btn-ghost" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> {mine ? t('add_my_file') : t('add_resource')}
          </button>
        </div>
      )}
      {items.length === 0 && (compactEmpty || mine) ? null : items.length === 0 ? (
        <Empty icon="file" title={t('no_resources')}>{t('no_resources_hint')}</Empty>
      ) : (
        <ul className="resource-list">
          {items.map((r) => {
            const old = r.year && year - r.year >= 5
            return (
              <li key={r.id} className={`resource kind-${r.kind}`}>
                <span className="resource-icon">
                  <Icon name={r.kind === 'textbook' ? 'book' : 'file'} size={22} />
                </span>
                <div className="resource-body">
                  <div className="resource-top">
                    <span className="kind-label">{t('kind_' + r.kind)}</span>
                    {r.year && <span className={`year ${old ? 'year-old' : ''}`} title={old ? t('older_5y') : ''}>{r.year}</span>}
                  </div>
                  <h4>{r.title}</h4>
                  {(r.organization || r.description) && (
                    <p className="muted small">{[r.organization, r.description].filter(Boolean).join(' — ')}</p>
                  )}
                  {showContext && r.topic_name && <p className="muted small">↳ {r.topic_name}</p>}
                  <div className="resource-actions">
                    {r.file_name && isPdf(r.file_orig || r.file_name) && (
                      <button className="btn btn-small btn-primary" onClick={() => setReading(r)}>
                        <Icon name="book" size={16} /> {t('read_pdf')}
                      </button>
                    )}
                    {r.file_name && !isPdf(r.file_orig || r.file_name) && (
                      <a className="btn btn-small btn-primary" href={`/api/files/${r.id}`} target="_blank" rel="noreferrer">
                        <Icon name="file" size={16} /> {t('open_file')}
                      </a>
                    )}
                    {r.url && (
                      <a className="btn btn-small btn-ghost" href={r.url} target="_blank" rel="noreferrer">
                        <Icon name="link" size={16} /> {t('open_link')}
                      </a>
                    )}
                    {canEdit && (
                      <ConfirmButton className="btn btn-small btn-ghost btn-danger" onConfirm={() => remove(r.id)}>
                        <Icon name="trash" size={16} />
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <ResourceForm open={adding} onClose={() => setAdding(false)} scope={scope} onSaved={onChanged} mine={mine} />
    </div>
  )
}

const MINE_TYPES = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.pptx'
const MINE_MAX = 50 * 1024 * 1024

function ResourceForm({ open, onClose, scope, onSaved, mine = false }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState({ title: '', kind: 'guideline', organization: '', year: '', url: '', description: '' })
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))

  const save = async () => {
    setSaving(true)
    try {
      const fd = new FormData()
      Object.entries(mine ? { ...f, kind: 'other' } : f).forEach(([k, v]) => fd.append(k, v))
      if (mine) fd.append('private', '1')
      if (scope?.system_id) fd.append('system_id', scope.system_id)
      if (scope?.topic_id) fd.append('topic_id', scope.topic_id)
      if (scope?.course_id) fd.append('course_id', scope.course_id)
      if (file) fd.append('file', file)
      await api.form('/api/resources', fd)
      toast(t('saved'))
      setF({ title: '', kind: 'guideline', organization: '', year: '', url: '', description: '' })
      setFile(null)
      onSaved?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mine ? t('add_my_file') : t('add_resource')}
      footer={<button className="btn btn-primary" disabled={!f.title.trim() || saving || (mine && !file && !f.url.trim())} onClick={save}>{saving && file ? t('uploading') : t('save')}</button>}
    >
      {mine ? (
        <div className="form">
          <p className="small muted mine-note"><Icon name="lock" size={14} /> {t('mine_only_you')}</p>
          <Field label={t('choose_file')} hint={t('mine_file_hint')}>
            <input type="file" accept={MINE_TYPES} onChange={(e) => {
              const fl = e.target.files?.[0] || null
              if (fl && fl.size > MINE_MAX) { toast(t('err_file_too_large'), 'error'); e.target.value = ''; return }
              setFile(fl)
              if (fl && !f.title.trim()) setF((s) => ({ ...s, title: fl.name.replace(/\.[^.]+$/, '') }))
            }} />
          </Field>
          <Field label={t('title')}>
            <input value={f.title} onChange={set('title')} />
          </Field>
          <Field label={t('url')} hint={t('mine_link_hint')}>
            <input type="url" value={f.url} onChange={set('url')} placeholder="https://" />
          </Field>
          <Field label={t('description')}>
            <input value={f.description} onChange={set('description')} />
          </Field>
        </div>
      ) : (
      <div className="form">
        <Field label={t('title')}>
          <input value={f.title} onChange={set('title')} placeholder="PNPK Tata Laksana …" autoFocus />
        </Field>
        <div className="form-row">
          <Field label={t('kind')}>
            <select value={f.kind} onChange={set('kind')}>
              {KINDS.map((k) => <option key={k} value={k}>{t('kind_' + k)}</option>)}
            </select>
          </Field>
          <Field label={t('year')}>
            <input inputMode="numeric" value={f.year} onChange={set('year')} placeholder="2024" />
          </Field>
        </div>
        <Field label={t('organization')}>
          <input value={f.organization} onChange={set('organization')} placeholder="Kemenkes RI, PERKI, ESC, AHA…" />
        </Field>
        <Field label={t('url')}>
          <input type="url" value={f.url} onChange={set('url')} placeholder="https://" />
        </Field>
        <Field label={t('upload_file')} hint={t('upload_file_hint')}>
          <input type="file" accept=".pdf,.epub,.png,.jpg,.jpeg,.docx,.pptx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </Field>
        <Field label={t('description')}>
          <input value={f.description} onChange={set('description')} placeholder={t('resource_desc_ph')} />
        </Field>
      </div>
      )}
    </Modal>
  )
}

export function VideoList({ items, scope, canEdit, onChanged, showContext = false, compactEmpty = false, mine = false }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [playing, setPlaying] = useState(null)

  const remove = async (id) => {
    try {
      await api.del(`/api/videos/${id}`)
      onChanged?.()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <div className="stack">
      {canEdit && scope && (
        <div className="section-actions">
          <button className="btn btn-ghost" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> {mine ? t('add_my_video') : t('add_video')}
          </button>
        </div>
      )}
      {items.length === 0 && (compactEmpty || mine) ? null : items.length === 0 ? (
        <Empty icon="play" title={t('no_videos')}>{t('no_videos_hint')}</Empty>
      ) : (
        <div className="video-grid">
          {items.map((v) => {
            const embed = ytEmbed(v)
            return (
              <article key={v.id} className="video">
                {embed ? (
                  playing === v.id ? (
                    <div className="video-frame">
                      <iframe src={embed} title={v.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
                    </div>
                  ) : (
                    <button className="video-thumb" onClick={() => setPlaying(v.id)} aria-label={`${t('play')}: ${v.title}`}>
                      {v.video_id ? <img src={ytThumb(v.video_id)} alt="" loading="lazy" /> : <span className="video-ph" />}
                      <span className="video-play"><Icon name="play" size={44} stroke={1.6} /></span>
                      {v.start_seconds > 0 && <span className="video-time">▶ {secondsToClock(v.start_seconds)}</span>}
                    </button>
                  )
                ) : (
                  <a className="video-thumb video-ext" href={v.url} target="_blank" rel="noreferrer">
                    <Icon name="link" size={28} />
                  </a>
                )}
                <div className="video-body">
                  <h4>{v.title}</h4>
                  <p className="muted small">
                    {[v.channel, showContext && (v.topic_name || v.system_name)].filter(Boolean).join(' — ')}
                  </p>
                  {v.description && <p className="small">{v.description}</p>}
                  <div className="resource-actions">
                    <a className="btn btn-small btn-ghost" href={v.url} target="_blank" rel="noreferrer">
                      <Icon name="link" size={16} /> YouTube
                    </a>
                    {canEdit && (
                      <ConfirmButton className="btn btn-small btn-ghost btn-danger" onConfirm={() => remove(v.id)}>
                        <Icon name="trash" size={16} />
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
      <VideoForm open={adding} onClose={() => setAdding(false)} scope={scope} onSaved={onChanged} mine={mine} />
    </div>
  )
}

function VideoForm({ open, onClose, scope, onSaved, mine = false }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [f, setF] = useState({ url: '', title: '', channel: '', description: '' })
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const save = async () => {
    try {
      await api.post('/api/videos', { ...f, system_id: scope?.system_id, topic_id: scope?.topic_id, course_id: scope?.course_id, private: mine })
      toast(t('saved'))
      setF({ url: '', title: '', channel: '', description: '' })
      onSaved?.()
      onClose()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mine ? t('add_my_video') : t('add_video')}
      footer={<button className="btn btn-primary" disabled={!f.url.trim()} onClick={save}>{t('save')}</button>}
    >
      <div className="form">
        {mine && <p className="small muted mine-note"><Icon name="lock" size={14} /> {t('mine_only_you')}</p>}
        <Field label={t('video_url')} hint={t('video_url_hint')}>
          <input type="url" value={f.url} onChange={set('url')} placeholder="https://youtu.be/…" autoFocus />
        </Field>
        <Field label={t('title')}>
          <input value={f.title} onChange={set('title')} />
        </Field>
        <Field label={t('channel')}>
          <input value={f.channel} onChange={set('channel')} />
        </Field>
        <Field label={t('description')}>
          <input value={f.description} onChange={set('description')} />
        </Field>
      </div>
    </Modal>
  )
}
