import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { AiPromptButton } from '../components/AiPrompt'
import { ResourceList, VideoList } from '../components/Resources'
import { Bar, CategoryChip, Empty, ErrorBox, Field, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { CATEGORIES, formatDuration, pct, systemName } from '../util'
import { formatSeconds } from '../components/studyClock'

// ------------------------------------------------------------------ Library (all guidelines & videos)
export function Library() {
  const { t } = useT()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'guidelines'
  const course = sp.get('course') || ''
  const [kind, setKind] = useState('')
  const res = useLoad(() => api.get('/api/resources'), [])
  const vids = useLoad(() => api.get('/api/videos'), [])
  // Courses that have something in the Library, for the course filter.
  const courses = useMemo(() => {
    const m = new Map()
    ;[...(res.data || []), ...(vids.data || [])].forEach((x) => x.course_id && !m.has(x.course_id) && m.set(x.course_id, { id: x.course_id, title: x.course_title, icon: x.course_icon }))
    return [...m.values()]
  }, [res.data, vids.data])
  const inCourse = (x) => !course || String(x.course_id) === course
  const resList = (res.data || []).filter(inCourse)
  const vidList = (vids.data || []).filter(inCourse)
  const setParam = (k, v) => {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    setSp(next, { replace: true })
  }

  const grouped = (items) => {
    const m = new Map()
    items.forEach((x) => {
      const k = x.system_id
      if (!m.has(k)) m.set(k, { name: x.system_name, icon: x.system_icon, id: k, items: [] })
      m.get(k).items.push(x)
    })
    return [...m.values()]
  }

  return (
    <div className="page">
      <header className="page-head"><h1>{t('nav_library')}</h1></header>
      <p className="muted page-sub">{t('library_sub')}</p>
      {courses.length > 1 && (
        <label className="lib-course">
          <Icon name="layers" size={16} />
          <select value={course} onChange={(e) => setParam('course', e.target.value)} aria-label={t('lib_course_filter')}>
            <option value="">{t('sales_all_courses')}</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.title}</option>)}
          </select>
        </label>
      )}
      <Tabs
        tabs={[
          { id: 'guidelines', label: t('tab_guidelines'), icon: 'file', count: res.data ? resList.length : undefined },
          { id: 'videos', label: t('tab_videos'), icon: 'play', count: vids.data ? vidList.length : undefined },
        ]}
        value={tab}
        onChange={(v) => setParam('tab', v)}
      />
      <div className="tab-panel">
        {tab === 'guidelines' &&
          (res.loading && !res.data ? <Spinner /> : (
            <>
              <div className="chip-row">
                {['', 'guideline', 'textbook', 'journal', 'other'].map((k) => (
                  <button key={k} className={`chip ${kind === k ? 'chip-active' : ''}`} onClick={() => setKind(k)}>
                    {k ? t('kind_' + k) : t('all')}
                  </button>
                ))}
              </div>
              {resList.length === 0 ? (
                <Empty icon="file" title={t('no_resources')}>{t('library_empty_hint')}</Empty>
              ) : (
                grouped(resList.filter((r) => !kind || r.kind === kind)).map((g) => (
                  <section key={g.id} className="lib-group">
                    <h2 className="section-title"><Link to={`/systems/${g.id}?tab=guidelines`}>{g.icon} {g.name}</Link></h2>
                    <ResourceList items={g.items} showContext />
                  </section>
                ))
              )}
            </>
          ))}
        {tab === 'videos' &&
          (vids.loading && !vids.data ? <Spinner /> : vidList.length === 0 ? (
            <Empty icon="play" title={t('no_videos')}>{t('library_empty_hint')}</Empty>
          ) : (
            grouped(vidList).map((g) => (
              <section key={g.id} className="lib-group">
                <h2 className="section-title"><Link to={`/systems/${g.id}?tab=videos`}>{g.icon} {g.name}</Link></h2>
                <VideoList items={g.items} showContext />
              </section>
            ))
          ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Search
export function Search() {
  const { t } = useT()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState(sp.get('q') || '')
  const [results, setResults] = useState(null)
  const urlQ = sp.get('q') || ''
  useEffect(() => {
    if (urlQ && urlQ !== q.trim()) setQ(urlQ) // a new search from the top bar
  }, [urlQ]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setResults(null)
      return
    }
    const id = setTimeout(async () => {
      setSp(term ? { q: term } : {}, { replace: true })
      try {
        setResults(await api.get(`/api/search?q=${encodeURIComponent(term)}`))
      } catch {
        setResults([])
      }
    }, 220)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const link = (r) => {
    if (r.kind === 'card') return `/topics/${r.topic_id}?tab=cards`
    if (r.kind === 'note') return `/notes/${r.id}`
    if (r.kind === 'topic') return `/topics/${r.id}`
    if (r.kind === 'resource') return r.topic_id ? `/topics/${r.topic_id}?tab=guidelines` : `/systems/${r.system_id}?tab=guidelines`
    if (r.kind === 'video') return r.topic_id ? `/topics/${r.topic_id}?tab=videos` : `/systems/${r.system_id}?tab=videos`
    return '/'
  }
  const icons = { card: 'layers', note: 'book', topic: 'pulse', resource: 'file', video: 'play' }

  return (
    <div className="page">
      <header className="page-head"><h1>{t('nav_search')}</h1></header>
      <div className="search-box">
        <Icon name="search" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_placeholder')} />
      </div>
      {results && results.length === 0 && <Empty icon="search" title={t('no_results')}>{t('no_results_hint')}</Empty>}
      {results && results.length > 0 && (
        <ul className="search-results">
          {results.map((r) => (
            <li key={`${r.kind}-${r.id}`}>
              <Link to={link(r)} className="search-row">
                <span className={`search-kind sk-${r.kind}`}><Icon name={icons[r.kind]} size={18} /></span>
                <span className="search-body">
                  <span className="search-title" dangerouslySetInnerHTML={{ __html: r.title }} />
                  {r.snippet && <span className="search-snip small muted" dangerouslySetInnerHTML={{ __html: r.snippet }} />}
                  <span className="small muted">{t('kind_search_' + r.kind)}{r.context ? ` · ${r.context}` : ''}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Stats
function Heatmap({ data, today }) {
  const { t, lang } = useT()
  const cells = useMemo(() => {
    const end = new Date(today + 'T00:00')
    const start = new Date(end)
    start.setDate(start.getDate() - 7 * 52 - end.getDay())
    const out = []
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
      out.push({ iso, n: data[iso] || 0, dow: d.getDay() })
    }
    return out
  }, [data, today])
  const max = Math.max(1, ...cells.map((c) => c.n))
  const level = (n) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const weeks = []
  cells.forEach((c, i) => {
    const w = Math.floor(i / 7)
    ;(weeks[w] = weeks[w] || []).push(c)
  })
  return (
    <div className="heatmap-wrap">
      <div className="heatmap" role="img" aria-label={t('activity_heatmap')}>
        {weeks.map((w, i) => (
          <div key={i} className="hm-week">
            {w.map((c) => (
              <span key={c.iso} className={`hm-cell l${level(c.n)}`} title={`${new Date(c.iso + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB')}: ${c.n}`} />
            ))}
          </div>
        ))}
      </div>
      <div className="hm-legend small muted">
        {t('less')} {[0, 1, 2, 3, 4].map((l) => <span key={l} className={`hm-cell l${l}`} />)} {t('more')}
      </div>
    </div>
  )
}

export function Stats() {
  const { t, lang } = useT()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/stats'), [])
  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const d = data
  const maxF = Math.max(1, ...d.forecast.map((f) => f.count))
  return (
    <div className="page stats">
      <header className="page-head"><h1>{t('nav_stats')}</h1></header>
      <div className="stat-tiles">
        <div className="stat-tile"><b>{d.streak}</b><span>{t('day_streak')}</span><small className="muted">{t('longest')}: {d.longest_streak}</small></div>
        <div className="stat-tile"><b>{d.total_reviews.toLocaleString()}</b><span>{t('total_reviews')}</span><small className="muted">{formatDuration(d.total_time_ms, lang)}</small></div>
        <div className="stat-tile"><b>{d.retention_30 == null ? '—' : `${Math.round(d.retention_30 * 100)}%`}</b><span>{t('retention_30')}</span><small className="muted">{t('n_reviews', { n: d.retention_n })}</small></div>
      </div>

      {d.time && (
        <section className="panel study-time">
          <h2 className="section-title">{t('study_time')}</h2>
          <div className="time-tiles">
            <div><b>{formatSeconds(d.time.today, lang)}</b><span>{t('today_short')}</span></div>
            <div><b>{formatSeconds(d.time.week, lang)}</b><span>{t('this_week')}</span></div>
            <div><b>{formatSeconds(d.time.all, lang)}</b><span>{t('all_time')}</span></div>
          </div>
          <div className="time-split small">
            {['cards', 'reading', 'questions'].map((k) => (
              <span key={k} className={`time-k k-${k}`}><i />{t('time_' + k)} · {formatSeconds(d.time.week_by_kind[k], lang)}</span>
            ))}
          </div>
          <p className="small muted">{t('study_time_hint')}</p>
        </section>
      )}

      <section className="panel">
        <h2 className="section-title">{t('activity')}</h2>
        <Heatmap data={d.heatmap} today={d.today} />
      </section>

      <section className="panel">
        <h2 className="section-title">{t('forecast_14')}</h2>
        <div className="forecast">
          {d.forecast.map((f, i) => (
            <div key={f.date} className="fc-col" title={`${f.date}: ${f.count}`}>
              <span className="fc-val small">{f.count || ''}</span>
              <div className="fc-bar" style={{ height: `${(f.count / maxF) * 100}px` }} />
              <span className="fc-day small muted">{i === 0 ? t('today_short') : new Date(f.date + 'T00:00').getDate()}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2 className="section-title">{t('by_system')}</h2>
        {!d.courses?.length ? <p className="muted">{t('no_data_yet')}</p> : (
          <ul className="sys-bars">
            {d.courses.map((s) => (
              <li key={s.id}>
                <Link to={`/courses/${s.id}`}>{s.icon} {s.title}{s.focused && <span className="focus-dot" title={t('in_focus')}><Icon name="target" size={13} /></span>}</Link>
                <Bar value={s.learned / s.total} color={s.color} label={t('learned')} />
                <span className="small muted">{pct(s.learned, s.total)}% {t('learned').toLowerCase()} · {pct(s.mature, s.total)}% {t('mature').toLowerCase()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2 className="section-title">{t('by_category')}</h2>
        <ul className="sys-bars">
          {CATEGORIES.filter((c) => d.by_category[c]).map((c) => {
            const x = d.by_category[c]
            return (
              <li key={c}>
                <CategoryChip category={c} />
                <Bar value={x.learned / x.total} color={`var(--cat-${c})`} label={t('cat_' + c)} />
                <span className="small muted">{x.learned}/{x.total} · {pct(x.mature, x.total)}% {t('mature').toLowerCase()}</span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

// ------------------------------------------------------------------ Import
export function ImportPage() {
  const { t, errorText } = useT()
  const toast = useToast()
  const [sp] = useSearchParams()
  const courses = useLoad(() => api.get('/api/courses'), [])
  const editable = (courses.data || []).filter((c) => c.can_edit)
  const [file, setFile] = useState(null)
  const [kind, setKind] = useState(null) // json | comed | apkg (from the preview)
  const [mode, setMode] = useState(sp.get('course_id') ? 'into' : 'course')
  const [courseId, setCourseId] = useState(sp.get('course_id') || '')
  const [courseTitle, setCourseTitle] = useState('')
  const [systems, setSystems] = useState([])
  const [systemId, setSystemId] = useState(sp.get('system_id') || '')
  const [topics, setTopics] = useState([])
  const [topicId, setTopicId] = useState('')
  const [cat, setCat] = useState('other')
  const [infer, setInfer] = useState(true)
  const [skipRoot, setSkipRoot] = useState(false)
  const [preview, setPreview] = useState(null)
  const [previewErr, setPreviewErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const isDeck = kind === 'json' || kind === 'comed'
  // apkg modes: course | auto | system | topic; deck modes: course | into
  const apkgMode = mode === 'into' ? 'auto' : mode

  useEffect(() => {
    if (!courseId) return setSystems([])
    api.get(`/api/systems?course_id=${courseId}`).then(setSystems).catch(() => setSystems([]))
  }, [courseId])
  useEffect(() => {
    if (!systemId) return setTopics([])
    api.get(`/api/systems/${systemId}`).then((x) => setTopics(x.topics)).catch(() => setTopics([]))
  }, [systemId])

  const needsTarget = isDeck ? mode === 'into' && !courseId
    : (apkgMode === 'auto' && !courseId) || (apkgMode === 'system' && !systemId) || (apkgMode === 'topic' && !topicId)
  const formData = (dry) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('mode', isDeck || !kind ? mode : apkgMode)
    fd.append('course_id', courseId)
    fd.append('course_title', courseTitle)
    fd.append('system_id', systemId)
    fd.append('topic_id', topicId)
    fd.append('default_category', cat)
    fd.append('infer_tags', infer)
    fd.append('skip_root', skipRoot)
    fd.append('dry_run', dry)
    return fd
  }
  // Preview whenever the file or the target changes.
  useEffect(() => {
    if (!file) return
    if (kind && needsTarget) return setPreview(null)
    let live = true
    setPreviewErr(null)
    const h = setTimeout(async () => {
      try {
        const r = await api.form('/api/import', formData(true))
        if (!live) return
        setKind(r.type)
        setPreview(r)
      } catch (e) {
        if (live) { setPreview(null); setPreviewErr(e) }
      }
    }, 200)
    return () => { live = false; clearTimeout(h) }
  }, [file, mode, courseId, systemId, topicId, skipRoot, kind && needsTarget]) // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (f) => {
    setFile(f)
    setKind(null)
    setPreview(null)
    setResult(null)
    if (mode !== 'course' && mode !== 'into') setMode('course')
  }
  const submit = async () => {
    setBusy(true)
    try {
      const r = await api.form('/api/import', formData(false))
      setResult(r)
      setPreview(null)
      courses.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const resultLink = result && (result.course_id ? `/courses/${result.course_id}` : courseId ? `/courses/${courseId}` : null)
  const modes = isDeck ? ['course', 'into'] : ['course', 'auto', 'system', 'topic']
  const modeKey = (m) => (isDeck ? `deck_mode_${m}` : `mode_${m}`)
  const cur = isDeck ? mode : apkgMode

  return (
    <div className="page narrow">
      <header className="page-head"><h1>{t('import_title')}</h1></header>
      <p className="muted page-sub">{t('import_sub_any')}</p>
      <div className="panel form">
        <Field label={t('import_file')} hint={t('import_file_hint')}>
          <input type="file" accept=".json,.comed,.zip,.apkg,.colpkg,application/json" onChange={(e) => pick(e.target.files?.[0] || null)} />
        </Field>
        {kind && <p className="import-kind"><span className={`pill kind-${kind}`}>{t('kind_' + kind)}</span> {t('kind_' + kind + '_hint')}</p>}
        {file && (
          <div className="field">
            <span className="field-label">{t('import_into')}</span>
            <div className="radio-cards">
              {modes.map((m) => (
                <label key={m} className={cur === m ? 'on' : ''}>
                  <input type="radio" name="mode" checked={cur === m} onChange={() => setMode(m === 'auto' ? 'into' : m)} />
                  <b>{t(modeKey(m))}</b>
                  <span className="small muted">{t(modeKey(m) + '_hint')}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        {file && !isDeck && kind && cur === 'course' && (
          <Field label={t('course_title')} hint={t('course_title_import_hint')}>
            <input value={courseTitle} onChange={(e) => setCourseTitle(e.target.value)} placeholder={file?.name?.replace(/\.(apkg|colpkg)$/i, '') || ''} />
          </Field>
        )}
        {file && cur !== 'course' && (
          <Field label={t('course')} hint={editable.length ? '' : t('no_editable_courses')}>
            <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setSystemId(''); setTopicId('') }}>
              <option value="">—</option>
              {editable.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.title}</option>)}
            </select>
          </Field>
        )}
        {!isDeck && (cur === 'system' || cur === 'topic') && courseId && (
          <Field label={t('system')}>
            <select value={systemId} onChange={(e) => { setSystemId(e.target.value); setTopicId('') }}>
              <option value="">—</option>
              {systems.map((x) => <option key={x.id} value={x.id}>{x.icon} {x.name}</option>)}
            </select>
          </Field>
        )}
        {!isDeck && cur === 'topic' && systemId && (
          <Field label={t('topic')}>
            <select value={topicId} onChange={(e) => setTopicId(e.target.value)}>
              <option value="">—</option>
              {topics.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        )}
        {kind === 'apkg' && (
          <>
            {cur === 'auto' && <label className="check"><input type="checkbox" checked={skipRoot} onChange={(e) => setSkipRoot(e.target.checked)} /> {t('skip_root')}</label>}
            <Field label={t('default_category')}>
              <select value={cat} onChange={(e) => setCat(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{t('cat_' + c)}</option>)}
              </select>
            </Field>
            <label className="check"><input type="checkbox" checked={infer} onChange={(e) => setInfer(e.target.checked)} /> {t('infer_from_tags')}</label>
          </>
        )}
        {previewErr && <p className="notice err">{errorText(previewErr)}</p>}
        {preview && <ImportPreview p={preview} />}
        <button className="btn btn-primary btn-lg" disabled={!file || !preview || busy || needsTarget} onClick={submit}>
          {busy ? t('importing') : preview && preview.type !== 'apkg' && !preview.course_new ? t('import_update_btn') : t('import_btn')}
        </button>
        {busy && <Spinner label={t('import_wait')} />}
      </div>
      {result && (
        <div className="panel import-result">
          <h2>{t('import_done')}</h2>
          <ImportCounts p={result} />
          {result.decks && <p className="small muted">{t('decks')}: {result.decks.join(', ')}</p>}
          <p className="small">{t('import_next')}</p>
          {resultLink && <Link className="btn btn-primary" to={resultLink}>{t('open_course')}</Link>}
        </div>
      )}
      <div className="panel deck-help">
        <h2 className="section-title">{t('deck_format_title')}</h2>
        <p className="small">{t('deck_format_text')}</p>
        <div className="row-actions">
          <a className="btn btn-ghost btn-small" href="/example-deck.json" download><Icon name="download" size={16} /> {t('deck_example')}</a>
          <AiPromptButton kind="deck" label={t('deck_copy_prompt')} />
        </div>
        <p className="small muted">{t('other_ways_text')}</p>
      </div>
    </div>
  )
}

function ImportCounts({ p }) {
  const { t } = useT()
  if (p.type === 'apkg') {
    return (
      <div className="sheet-stats">
        <div><b>{p.created}</b><span>{t('imported_new')}</span></div>
        <div><b>{p.updated}</b><span>{t('imported_updated')}</span></div>
        <div><b>{p.media}</b><span>{t('media_files')}</span></div>
        <div><b>{p.skipped}</b><span>{t('skipped')}</span></div>
      </div>
    )
  }
  const s = p.stats
  return (
    <div className="sheet-stats deck-stats">
      {['subtopics', 'topics', 'cards'].map((k) => (
        <div key={k}>
          <b>{s[k].new}</b>
          <span>{t('deck_' + k)}</span>
          <small className={s[k].updated ? 'upd' : ''}>{t('n_updated', { n: s[k].updated })}</small>
        </div>
      ))}
      {s.questions && (s.questions.new + s.questions.updated) > 0 && (
        <div><b>{s.questions.new}</b><span>{t('n_questions', { n: '' }).trim()}</span><small className={s.questions.updated ? 'upd' : ''}>{t('n_updated', { n: s.questions.updated })}</small></div>
      )}
      <div><b>{p.media}</b><span>{t('media_files')}</span></div>
    </div>
  )
}

function ImportPreview({ p }) {
  const { t } = useT()
  return (
    <div className="import-preview">
      <p className="small muted">{t('preview_label')}</p>
      {p.type !== 'apkg' && (
        <p className="preview-course">
          <span className="preview-emoji">{p.course.emoji || '📘'}</span>
          <b>{p.course.name}</b>
          <span className={`pill ${p.course_new ? 'pill-new' : 'pill-amber'}`}>{p.course_new ? t('deck_will_create') : t('deck_will_update')}</span>
        </p>
      )}
      <ImportCounts p={p} />
      {p.type === 'apkg' && p.decks?.length > 0 && <p className="small muted">{t('decks')}: {p.decks.slice(0, 8).join(', ')}{p.decks.length > 8 ? '…' : ''}</p>}
      {(p.warnings || []).map((w, i) => <p key={i} className="notice small">{t('err_' + w.code)}: {w.detail}</p>)}
      {p.type !== 'apkg' && !p.course_new && <p className="small muted">{t('deck_update_explainer')}</p>}
    </div>
  )
}
