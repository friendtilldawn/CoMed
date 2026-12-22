import { useEffect, useRef, useState } from 'react'
import { useStudyClock } from '../components/studyClock'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { ImageButton } from '../components/CardEditor'
import Icon from '../components/Icon'
import { BackLink, ConfirmButton, ErrorBox, Markdown, Spinner } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { systemName } from '../util'
import { PdfInline } from '../components/Pdf'

const TOPIC_TEMPLATE = {
  id: `## Definisi

## Kriteria diagnosis

## Manifestasi klinis
-

## Pemeriksaan penunjang
1.

## Diagnosis banding

## Tatalaksana
- **Non-farmakologis:**
- **Farmakologis:**

> [!REDFLAG]
>

## Komplikasi & prognosis

## Kapan merujuk

> [!PEARL]
>

## Patofisiologi (opsional)
`,
  en: `## Definition

## Diagnostic criteria

## Clinical features
-

## Investigations
1.

## Differential diagnosis

## Management
- **Non-pharmacological:**
- **Pharmacological:**

> [!REDFLAG]
>

## Complications & prognosis

## When to refer

> [!PEARL]
>

## Pathophysiology (optional)
`,
}

const SYSTEM_TEMPLATE = {
  id: `## Ringkasan high-yield

| Penyakit | Kunci diagnosis | Penunjang | Tatalaksana awal | Red flag |
|---|---|---|---|---|
|  |  |  |  |  |

## Pendekatan keluhan utama

## Obat yang sering dipakai
| Obat | Dosis | Catatan |
|---|---|---|
|  |  |  |
`,
  en: `## High-yield summary

| Disease | Diagnostic key | Tests | First-line treatment | Red flags |
|---|---|---|---|---|
|  |  |  |  |  |

## Approach to chief complaints

## Common drugs
| Drug | Dose | Notes |
|---|---|---|
|  |  |  |
`,
}

function useFontScale() {
  const [scale, setScale] = useState(() => Number(localStorage.getItem('ms_note_scale') || 1))
  useEffect(() => localStorage.setItem('ms_note_scale', scale), [scale])
  return [scale, setScale]
}

export function NoteView() {
  const { id } = useParams()
  const { t, lang } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const { data: n, error, loading, reload } = useLoad(() => api.get(`/api/notes/${id}`), [id])
  const [scale, setScale] = useFontScale()
  useStudyClock('reading', n?.course?.id, !!n)

  if (loading && !n) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const back = n.topic ? `/topics/${n.topic.id}?tab=notes` : n.system ? `/systems/${n.system.id}?tab=notes` : `/courses/${n.course?.id}?tab=notes`

  const markRead = async () => {
    await api.post(`/api/topics/${n.topic.id}/notes-read`, { value: true })
    toast(t('marked_read'))
  }

  return (
    <div className="page note-page">
      <BackLink to={back}>{n.topic ? n.topic.name : n.system ? `${n.system.icon} ${systemName(n.system, lang)}` : `${n.course?.icon || ''} ${n.course?.title || ''}`}</BackLink>
      <header className="note-head">
        <span className={`note-kind note-${n.kind}`}>{t('note_kind_' + n.kind)}</span>
        {n.private && <span className="mine-pill" title={t('mine_only_you')}><Icon name="lock" size={12} /> {t('mine_short')}</span>}
        <h1>{n.title || t('untitled')}</h1>
        <div className="note-tools">
          <span className="muted small">{t('updated')} {new Date(n.updated_at * 1000).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB')}</span>
          {n.body.trim() && <div className="font-size" role="group" aria-label={t('text_size')}>
            <button onClick={() => setScale((s) => Math.max(0.85, +(s - 0.1).toFixed(2)))}>A−</button>
            <button onClick={() => setScale((s) => Math.min(1.5, +(s + 0.1).toFixed(2)))}>A+</button>
          </div>}
          {n.can_edit && (
            <Link to={`/notes/${n.id}/edit`} className="btn btn-small btn-ghost">
              <Icon name="edit" size={16} /> {t('edit')}
            </Link>
          )}
        </div>
      </header>
      {n.file_orig && (
        <PdfInline url={`/api/note-files/${n.id}?v=${n.updated_at}`} title={n.title || n.file_orig} />
      )}
      {n.body.trim() ? (
        <div style={{ '--note-scale': scale }}>
          <Markdown text={n.body} withToc className="note-prose" />
        </div>
      ) : !n.file_orig && (
        <p className="muted">{t('empty_note')}</p>
      )}
      {n.topic && (
        <div className="note-foot">
          <button className="btn btn-primary" onClick={markRead}>
            <Icon name="check" size={18} /> {t('mark_read')}
          </button>
          <Link className="btn btn-ghost" to={`/study/learn?topic_id=${n.topic.id}`}>{t('learn_cards_now')}</Link>
        </div>
      )}
    </div>
  )
}

export function NoteEditor() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const isNew = !id
  const topicId = sp.get('topic_id')
  const systemId = sp.get('system_id')
  const courseId = sp.get('course_id')
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState(sp.get('kind') || 'full')
  const [body, setBody] = useState('')
  const [view, setView] = useState('write')
  const [dirty, setDirty] = useState(false)
  const [loaded, setLoaded] = useState(isNew)
  const [ctx, setCtx] = useState(null)
  const [fileOrig, setFileOrig] = useState('') // the PDF already on the note
  const [pdfFile, setPdfFile] = useState(null) // a new PDF picked here, uploaded on save
  const [dropPdf, setDropPdf] = useState(false)
  const [saving, setSaving] = useState(false)
  const wantsPdf = sp.get('pdf') === '1'
  const [isPrivate, setIsPrivate] = useState(sp.get('private') === '1')
  const fileRef = useRef(null)
  const ref = useRef(null)

  useEffect(() => {
    if (isNew) {
      if (topicId) api.get(`/api/topics/${topicId}`).then((tp) => {
        setCtx({ topic: tp, system: tp.system })
        setTitle(tp.name)
      })
      else if (systemId) api.get(`/api/systems/${systemId}`).then((s) => {
        setCtx({ system: s })
        setTitle(`${kind === 'summary' ? (lang === 'id' ? 'Ringkasan' : 'Summary') : (lang === 'id' ? 'Catatan' : 'Notes')} ${systemName(s, lang)}`)
      })
      else if (courseId) api.get(`/api/courses/${courseId}`).then((c) => {
        setCtx({ course: c })
        setTitle(`${kind === 'summary' ? (lang === 'id' ? 'Ringkasan' : 'Summary') : (lang === 'id' ? 'Catatan' : 'Notes')} ${c.title}`)
      })
      return
    }
    api.get(`/api/notes/${id}`).then((n) => {
      setTitle(n.title || '')
      setKind(n.kind)
      setBody(n.body)
      setFileOrig(n.file_orig || '')
      setIsPrivate(!!n.private)
      setCtx({ topic: n.topic, system: n.system, course: n.course })
      setLoaded(true)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    const warn = (e) => {
      if (dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const sendPdf = async (noteId) => {
    if (pdfFile) {
      const fd = new FormData()
      fd.append('file', pdfFile)
      await api.form(`/api/notes/${noteId}/file`, fd)
    } else if (dropPdf && fileOrig) await api.del(`/api/notes/${noteId}/file`)
  }
  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      if (isNew) {
        const r = await api.post('/api/notes', { title, kind, body, private: isPrivate, topic_id: topicId ? Number(topicId) : null, system_id: systemId ? Number(systemId) : null, course_id: courseId ? Number(courseId) : null })
        try {
          await sendPdf(r.id)
        } catch (e) {
          toast(errorText(e), 'error')
        }
        setDirty(false)
        toast(t('saved'))
        nav(`/notes/${r.id}`, { replace: true })
      } else {
        await api.patch(`/api/notes/${id}`, { title, kind, body })
        await sendPdf(id)
        setDirty(false)
        toast(t('saved'))
        nav(`/notes/${id}`)
      }
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }
  const pickPdf = (f) => {
    if (!f) return
    if (!/\.pdf$/i.test(f.name)) { toast(t('err_file_type_not_allowed'), 'error'); return }
    setPdfFile(f)
    setDropPdf(false)
    setDirty(true)
    if (isNew && (!title.trim() || title === ctx?.topic?.name || /^(Catatan|Notes|Ringkasan|Summary) /.test(title))) setTitle(f.name.replace(/\.pdf$/i, ''))
  }


  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        save()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const update = (v) => {
    setBody(v)
    setDirty(true)
  }
  const wrap = (before, after = '', placeholder = '') => {
    const el = ref.current
    const s = el?.selectionStart ?? body.length
    const e = el?.selectionEnd ?? body.length
    const sel = body.slice(s, e) || placeholder
    update(body.slice(0, s) + before + sel + after + body.slice(e))
    requestAnimationFrame(() => {
      el?.focus()
      if (el) {
        el.selectionStart = s + before.length
        el.selectionEnd = s + before.length + sel.length
      }
    })
  }
  const insertBlock = (text) => {
    const el = ref.current
    const s = el?.selectionStart ?? body.length
    const pre = s > 0 && body[s - 1] !== '\n' ? '\n\n' : ''
    update(body.slice(0, s) + pre + text + body.slice(s))
  }
  const template = () => {
    const tpl = (topicId || ctx?.topic ? TOPIC_TEMPLATE : SYSTEM_TEMPLATE)[lang] || TOPIC_TEMPLATE.id
    update(body.trim() ? `${body}\n\n${tpl}` : tpl)
  }
  const remove = async () => {
    await api.del(`/api/notes/${id}`)
    nav(ctx?.topic ? `/topics/${ctx.topic.id}?tab=notes` : ctx?.system ? `/systems/${ctx.system.id}?tab=notes` : `/courses/${ctx?.course?.id}?tab=notes`)
  }

  if (!loaded) return <Spinner />

  return (
    <div className="page editor-page">
      <header className="editor-head">
        <button className="btn btn-ghost btn-small" onClick={() => nav(-1)}><Icon name="left" size={16} /> {t('back')}</button>
        <span className="muted small">{isPrivate && <span className="mine-pill"><Icon name="lock" size={12} /> {t('mine_short')}</span>} {ctx?.topic?.name || (ctx?.system ? systemName(ctx.system, lang) : ctx?.course?.title)}</span>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving && pdfFile ? t('uploading') : t('save')}</button>
      </header>
      <div className={`pdf-attach ${pdfFile || (fileOrig && !dropPdf) ? 'has' : ''} ${wantsPdf && isNew && !pdfFile ? 'wanted' : ''}`}>
        <Icon name="pdf" size={22} />
        <div className="pdf-attach-text">
          {pdfFile ? <><b>{pdfFile.name}</b><span className="small muted">{(pdfFile.size / 1048576).toFixed(1)} MB · {t('pdf_will_upload')}</span></>
            : fileOrig && !dropPdf ? <><b>{fileOrig}</b><span className="small muted">{t('pdf_attached')}</span></>
              : <><b>{t('pdf_none')}</b><span className="small muted">{t('pdf_note_hint')}</span></>}
        </div>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { pickPdf(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" className={`btn btn-small ${wantsPdf && isNew && !pdfFile ? 'btn-primary' : 'btn-ghost'}`} onClick={() => fileRef.current?.click()}>{pdfFile || (fileOrig && !dropPdf) ? t('replace') : t('choose_pdf')}</button>
        {(pdfFile || (fileOrig && !dropPdf)) && (
          <button type="button" className="icon-btn btn-danger" aria-label={t('remove')} title={t('remove')}
            onClick={() => { if (pdfFile) setPdfFile(null); else setDropPdf(true); setDirty(true) }}><Icon name="x" size={18} /></button>
        )}
      </div>
      <input className="title-input" value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true) }} placeholder={t('title')} />
      <div className="editor-meta">
        <select value={kind} onChange={(e) => { setKind(e.target.value); setDirty(true) }}>
          {['full', 'summary', 'other'].map((k) => <option key={k} value={k}>{t('note_kind_' + k)}</option>)}
        </select>
        <div className="segmented small-seg">
          <button className={view === 'write' ? 'on' : ''} onClick={() => setView('write')}>{t('write')}</button>
          <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}>{t('preview')}</button>
          <button className={`desk-only ${view === 'split' ? 'on' : ''}`} onClick={() => setView('split')}>{t('split')}</button>
        </div>
      </div>
      <div className="toolbar">
        <button onClick={() => wrap('\n## ', '', t('heading'))} title={t('heading')}>H2</button>
        <button onClick={() => wrap('\n### ', '', t('heading'))} title={t('heading')}>H3</button>
        <button onClick={() => wrap('**', '**', 'teks')} title="Bold"><b>B</b></button>
        <button onClick={() => wrap('*', '*', 'teks')} title="Italic"><i>I</i></button>
        <button onClick={() => wrap('\n- ', '', 'poin')}>• {t('list')}</button>
        <button onClick={() => insertBlock('| Kolom 1 | Kolom 2 |\n|---|---|\n|  |  |\n')}>{t('table')}</button>
        <button className="tb-red" onClick={() => insertBlock('> [!REDFLAG]\n> \n')}>Red flag</button>
        <button className="tb-pearl" onClick={() => insertBlock('> [!PEARL]\n> \n')}>Pearl</button>
        <button onClick={() => insertBlock('> [!NOTE]\n> \n')}>{t('callout_note')}</button>
        <ImageButton targetRef={ref} value={body} setValue={update} />
        <button className="tb-template" onClick={template}><Icon name="layers" size={15} /> {t('insert_template')}</button>
      </div>
      <div className={`editor-area view-${view}`}>
        {view !== 'preview' && (
          <textarea ref={ref} className="editor-text" value={body} onChange={(e) => update(e.target.value)} placeholder={t('note_placeholder')} spellCheck={false} />
        )}
        {view !== 'write' && (
          <div className="editor-render">
            <Markdown text={body} className="note-prose" />
          </div>
        )}
      </div>
      {!isNew && (
        <div className="danger-zone">
          <ConfirmButton onConfirm={remove}>{t('delete_note')}</ConfirmButton>
        </div>
      )}
    </div>
  )
}
