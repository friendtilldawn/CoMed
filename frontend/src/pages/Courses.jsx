import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import SortableList from '../components/SortableList'
import CourseOrder from '../components/CourseOrder'
import { FocusPicker, useFocusSetter } from '../components/Focus'
import { Avatar } from '../components/Social'
import { Bar, ConfirmButton, Empty, ErrorBox, Field, Modal, Spinner, Tabs } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { pct } from '../util'
import NotesPanel from '../components/NotesPanel'
import { formatSeconds } from '../components/studyClock'
import { ResourceList, VideoList } from '../components/Resources'
import SystemList from './Systems'
import { QuizTab } from './Quiz'
import { JoinByCode, JoinCodes } from '../components/JoinCodes'
import { StageTag } from '../components/Stage'
import { CourseMembers } from '../components/Members'
import { PermissionsPanel } from '../components/Permissions'
import { MineBox, mine as mineOf, shared as sharedOf } from '../components/Mine'
import { LockedMaterials, PreviewBanner, SalesCard, SalesSettings, UnlockModal } from '../components/Unlock'

// ------------------------------------------------------------------ shared bits
export function VisibilityBadge({ v }) {
  const { t } = useT()
  const icon = v === 'featured' ? 'star' : v === 'public' ? 'globe' : 'lock'
  return (
    <span className={`vis-badge vis-${v}`}>
      <Icon name={icon} size={13} stroke={2.4} /> {t('vis_' + v)}
    </span>
  )
}

export function CourseForm({ open, onClose, course, onSaved }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const nav = useNavigate()
  const [f, setF] = useState(null)
  const v = f || course || { title: '', description: '', icon: '📚', color: '#0E6B66' }
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value })
  const close = () => {
    setF(null)
    onClose()
  }
  const save = async () => {
    try {
      const body = { title: v.title, description: v.description, icon: v.icon, color: v.color }
      if (course?.id) {
        await api.patch(`/api/courses/${course.id}`, body)
        onSaved?.()
      } else {
        const r = await api.post('/api/courses', body)
        await api.post(`/api/courses/${r.id}/activate`)
        nav(`/courses/${r.id}`)
      }
      toast(t('saved'))
      close()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Modal open={open} onClose={close} title={course?.id ? t('edit_course') : t('create_course')}
      footer={<button className="btn btn-primary" disabled={!v.title?.trim()} onClick={save}>{course?.id ? t('save') : t('create_course')}</button>}>
      <div className="form">
        {!course?.id && <p className="small muted">{t('create_course_hint')}</p>}
        <div className="form-row">
          <Field label={t('icon')}><input className="emoji-input" maxLength={4} value={v.icon || ''} onChange={set('icon')} /></Field>
          <Field label={t('color')}><input type="color" value={v.color || '#0E6B66'} onChange={set('color')} /></Field>
        </div>
        <Field label={t('course_title')}><input value={v.title} onChange={set('title')} placeholder="Farmakologi Klinis" autoFocus /></Field>
        <Field label={t('description')}><textarea rows={3} value={v.description || ''} onChange={set('description')} placeholder={t('course_desc_ph')} /></Field>
      </div>
    </Modal>
  )
}

function CourseCard({ c, onChanged }) {
  const { t } = useT()
  const nav = useNavigate()
  const toast = useToast()
  const join = async (e) => {
    e.preventDefault()
    await api.post(`/api/courses/${c.id}/activate`)
    toast(t('joined_course', { name: c.title }))
    nav(`/courses/${c.id}`)
  }
  const progress = c.cards_count ? c.my_learned / c.cards_count : 0
  return (
    <Link to={`/courses/${c.id}`} className="course-card" style={{ '--course-color': c.color }}>
      <span className="course-icon">{c.icon}</span>
      <div className="course-body">
        <div className="course-top">
          <h3>{c.title}</h3>
          {c.active && <span className="pill pill-brand">{t('active')}</span>}
          {!c.joined && c.locked && (
            <span className={`pill course-lock lock-${c.join_policy}`} title={t('join_' + c.join_policy + '_hint')}>
              <Icon name="lock" size={12} /> {c.price_text || t('join_' + c.join_policy + '_short')}
            </span>
          )}
        </div>
        <p className="small muted course-meta">
          {c.visibility === 'featured' ? <><Icon name="star" size={12} /> {t('by_provider')}</> : <>{t('by_user', { name: c.owner_name })}</>}
          {' · '}{c.systems_count} {t('systems_lc')} · {c.cards_count} {t('cards')} · {c.members_count} {t('members_lc')}
        </p>
        {c.description && <p className="small course-desc">{c.description}</p>}
        {c.joined && c.cards_count > 0 && <Bar value={progress} color={c.color} label={t('learned')} />}
      </div>
      {!c.joined && !c.locked && (
        <button className="btn btn-small btn-primary course-join" onClick={join}>
          <Icon name="plus" size={16} /> {t('join')}
        </button>
      )}
    </Link>
  )
}

// ------------------------------------------------------------------ /learn -> active course
export function LearnRedirect() {
  const { data, loading } = useLoad(() => api.get('/api/courses'), [])
  if (loading && !data) return <Spinner />
  const active = (data || []).find((c) => c.active) || (data || [])[0]
  return <Navigate to={active ? `/courses/${active.id}` : '/discover'} replace />
}

// ------------------------------------------------------------------ Discover
export function Discover() {
  const { t } = useT()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const [codeOpen, setCodeOpen] = useState(!!sp.get('code'))
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [creating, setCreating] = useState(false)
  const mine = useLoad(() => api.get('/api/courses'), [])
  const disc = useLoad(() => api.get(`/api/courses/discover?q=${encodeURIComponent(term)}`), [term])

  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 250)
    return () => clearTimeout(id)
  }, [q])

  const notJoined = (list) => (list || []).filter((c) => !c.joined)
  const { user } = useAuth()
  const [ordering, setOrdering] = useState(false)
  const canOrder = !!(user?.is_admin || user?.can_edit)

  return (
    <div className="page">
      <header className="page-head">
        <h1>{t('discover_title')}</h1>
        <div className="head-actions">
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={18} /> {t('create_course')}</button>
          <button className="btn btn-ghost" onClick={() => setCodeOpen(true)}><Icon name="ticket" size={18} /> {t('have_code')}</button>
          <Link className="btn btn-ghost" to="/import"><Icon name="upload" size={18} /> {t('import_apkg')}</Link>
        </div>
      </header>
      <JoinByCode open={codeOpen} initial={sp.get('code') || ''} onClose={() => { setCodeOpen(false); if (sp.get('code')) setSp({}, { replace: true }) }}
        onJoined={(c) => nav(`/courses/${c.id}`)} />
      <p className="muted page-sub">{t('discover_sub')}</p>

      <Packages />

      <div className="search-box">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_courses')} />
      </div>

      {ordering ? <CourseOrder onDone={() => { setOrdering(false); disc.reload() }} /> : disc.loading && !disc.data ? <Spinner /> : disc.error ? <ErrorBox error={disc.error} onRetry={disc.reload} /> : (
        <>
          <section className="stack">
            <div className="week-head">
              <h2 className="section-title"><Icon name="star" size={18} /> {t('featured_courses')}</h2>
              {canOrder && <button className="btn btn-ghost btn-small" onClick={() => setOrdering(true)}><Icon name="grip" size={16} /> {t('adm_arrange_discover')}</button>}
            </div>
            {notJoined(disc.data.featured).length === 0 ? (
              <p className="muted small">{disc.data.featured.length ? t('featured_all_joined') : t('no_featured')}</p>
            ) : (
              <FeaturedByCategory list={notJoined(disc.data.featured)} categories={disc.data.categories || []} />
            )}
          </section>
          <JoinedCourses mine={mine} term={term} />
          <section className="stack">
            <h2 className="section-title"><Icon name="users" size={18} /> {t('community_courses')}</h2>
            {notJoined(disc.data.community).length === 0 ? (
              <Empty icon="globe" title={t('no_community')}>{t('no_community_hint')}</Empty>
            ) : (
              <div className="course-grid">{notJoined(disc.data.community).map((c) => <CourseCard key={c.id} c={c} />)}</div>
            )}
          </section>
        </>
      )}
      <CourseForm open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}

/** Featured courses, grouped under the categories admins set up (in their order). Courses without one come last. */
function FeaturedByCategory({ list, categories }) {
  const { t, lang } = useT()
  const groups = categories.map((g) => ({ g, items: list.filter((c) => c.category_id === g.id) })).filter((x) => x.items.length)
  const rest = list.filter((c) => !categories.some((g) => g.id === c.category_id))
  if (!groups.length) return <div className="course-grid">{list.map((c) => <CourseCard key={c.id} c={c} />)}</div>
  return (
    <div className="featured-cats">
      {groups.map(({ g, items }) => (
        <div key={g.id} className="featured-cat">
          <h3 className="cat-head">{lang === 'en' ? g.name_en : g.name_id} <span className="cat-n">{items.length}</span></h3>
          <div className="course-grid">{items.map((c) => <CourseCard key={c.id} c={c} />)}</div>
        </div>
      ))}
      {rest.length > 0 && (
        <div className="featured-cat">
          <h3 className="cat-head">{t('fcat_other')} <span className="cat-n">{rest.length}</span></h3>
          <div className="course-grid">{rest.map((c) => <CourseCard key={c.id} c={c} />)}</div>
        </div>
      )}
    </div>
  )
}

/** Courses you've joined. Only this section can be put in your own order (Featured and Community are ordered by admins). */
function JoinedCourses({ mine, term }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [sp] = useSearchParams()
  const [arranging, setArranging] = useState(() => sp.has('arrange'))
  const list = mine.data || []
  if (!list.length) return null
  const needle = term.toLowerCase()
  const shown = needle ? list.filter((c) => `${c.title} ${c.description || ''}`.toLowerCase().includes(needle)) : list
  const save = async (l) => {
    const before = list
    mine.setData(l)
    try {
      await api.put('/api/courses/my-order', { ids: l.map((c) => c.id) })
    } catch (e) {
      mine.setData(before)
      toast(errorText(e), 'error')
    }
  }
  return (
    <section className="stack joined-courses">
      <div className="week-head">
        <h2 className="section-title"><Icon name="check" size={18} /> {t('joined_courses')}</h2>
        {list.length > 1 && (
          <button className={`btn btn-ghost btn-small ${arranging ? 'on' : ''}`} onClick={() => setArranging((a) => !a)}>
            <Icon name={arranging ? 'check' : 'grip'} size={16} /> {arranging ? t('done') : t('arrange')}
          </button>
        )}
      </div>
      {arranging ? (
        <>
          <p className="small muted sort-hint">{t('joined_arrange_hint')}</p>
          <SortableList items={list} onReorder={save} className="manage-list" label={t('joined_courses')}
            renderItem={(c) => (
              <div className="course-sort-row grow" style={{ '--course-color': c.color }}>
                <span className="course-icon">{c.icon}</span>
                <div className="admin-course-body">
                  <b>{c.title}</b>
                  <span className="small muted">{c.systems_count} {t('systems_lc')} · {c.cards_count} {t('cards')}</span>
                </div>
                {c.active && <span className="pill pill-brand">{t('active')}</span>}
              </div>
            )} />
        </>
      ) : shown.length ? (
        <div className="course-grid">{shown.map((c) => <CourseCard key={c.id} c={c} onChanged={mine.reload} />)}</div>
      ) : (
        <p className="muted small">{t('no_results')}</p>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ course switcher
function CourseSwitcher({ current }) {
  const { t } = useT()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const mine = useLoad(() => (open ? api.get('/api/courses') : Promise.resolve(null)), [open])
  const { user } = useAuth()
  const focus = user?.settings?.focus_course_ids || []
  const pick = async (c) => {
    // with a focus, the current course follows the focus
    if (!focus.length || focus.includes(c.id)) await api.post(`/api/courses/${c.id}/activate`)
    setOpen(false)
    nav(`/courses/${c.id}`)
  }
  return (
    <>
      <button className="switcher" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="repeat" size={15} /> {t('switch_course')}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('my_courses')}>
        {!mine.data ? <Spinner /> : (
          <div className="stack">
            <ul className="switch-list">
              {mine.data.map((c) => (
                <li key={c.id}>
                  <button className={`switch-row ${c.id === current ? 'on' : ''}`} onClick={() => pick(c)}>
                    <span className="course-icon small-icon">{c.icon}</span>
                    <span className="switch-body">
                      <b>{c.title}</b>
                      <span className="small muted">{pct(c.my_learned, c.cards_count)}% {t('learned').toLowerCase()} · {c.cards_count} {t('cards')}</span>
                    </span>
                    {c.id === current && <Icon name="check" size={18} />}
                  </button>
                </li>
              ))}
            </ul>
            <Link className="btn btn-ghost" to="/discover" onClick={() => setOpen(false)}><Icon name="compass" size={18} /> {t('discover_more')}</Link>
          </div>
        )}
      </Modal>
    </>
  )
}

// ------------------------------------------------------------------ Course page
export function CoursePage() {
  const { id } = useParams()
  const { t } = useT()
  const { site } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'systems'
  const { data: c, error, loading, reload } = useLoad(() => api.get(`/api/courses/${id}`), [id])
  const [unlocking, setUnlocking] = useState(false)
  const glanceOn = !!(site?.leaderboards && c && !c.locked && c.joined && (c.visibility !== 'private' || c.members_count > 1))
  const glance = useLoad(() => (glanceOn ? api.get(`/api/courses/${id}/board-glance`) : Promise.resolve(null)), [id, glanceOn])
  const g = glance.data?.enabled ? glance.data : null

  if (loading && !c) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const totals = c.systems.reduce((a, s) => ({ total: a.total + s.stats.total, learned: a.learned + s.stats.learned, due: a.due + s.stats.due, new: a.new + s.stats.new }), { total: 0, learned: 0, due: 0, new: 0 })
  const join = async () => {
    await api.post(`/api/courses/${c.id}/activate`)
    toast(t('joined_course', { name: c.title }))
    reload()
  }
  const showBoard = site?.leaderboards && (c.visibility !== 'private' || c.members_count > 1) && !c.locked
  const m = c.materials || {}
  const locked = !!c.locked
  const ask = () => setUnlocking(true)
  const tabs = [
    { id: 'systems', label: t('tab_systems'), icon: 'grid', count: c.systems.length },
    { id: 'quiz', label: t('tab_quiz'), icon: locked && !c.free?.quiz ? 'lock' : 'bolt' },
    { id: 'notes', label: t('tab_notes'), icon: 'book', count: m.notes || undefined },
    { id: 'guidelines', label: t('tab_guidelines'), icon: 'file', count: m.guidelines || undefined },
    { id: 'videos', label: t('tab_videos'), icon: 'play', count: m.videos || undefined },
  ]
  if (showBoard) tabs.push({ id: 'leaderboard', label: t('tab_leaderboard'), icon: 'trophy' })
  const runsCourse = c.can_manage_perms || Object.values(c.perms || {}).some(Boolean)
  tabs.push({ id: 'about', label: runsCourse ? t('tab_course_settings') : t('tab_about'), icon: runsCourse ? 'sliders' : 'book' })
  const shownTab = tab

  return (
    <div className={`page ${locked ? 'is-preview' : ''}`} style={{ '--sys-color': c.color }}>
      <header className="course-head">
        <span className="course-icon big-icon">{c.icon}</span>
        <div className="course-head-body">
          <div className="course-badges">
            <VisibilityBadge v={c.visibility} />
            {locked && <span className="lock-chip"><Icon name="lock" size={13} /> {t('locked_chip')}</span>}
            {c.joined && <CourseSwitcher current={c.id} />}
            {g && showBoard && g.ranked > 1 && (
              <button className="rank-chip" onClick={() => setSp({ tab: 'leaderboard' }, { replace: true })} title={t('tab_leaderboard')}>
                <Icon name="trophy" size={14} /> {g.shared && g.rank ? t('rank_week', { n: g.rank }) : t('see_board')}
              </button>
            )}
          </div>
          <h1 className={/\S{18}/.test(c.title) ? 'long-word' : undefined}>{c.title}</h1>
          <p className="small muted">
            {c.visibility === 'featured' ? t('by_provider') : t('by_user', { name: c.owner_name })} · {c.members_count} {t('members_lc')}
          </p>
          {totals.total > 0 && !c.locked && (
            <div className="course-progress">
              <Bar value={totals.learned / totals.total} color={c.color} label={t('learned')} />
              <span className="small muted">{t('learned_of', { n: totals.learned, total: totals.total })}</span>
            </div>
          )}
        </div>
      </header>

      <div className="cta-row">
        {locked ? (
          <PreviewBanner course={c} onUnlock={ask} free={c.free && (c.free.subtopics || c.free.quiz) ? 'some' : null} />
        ) : !c.joined ? (
          <button className="btn btn-primary btn-lg" onClick={join}><Icon name="plus" size={18} /> {t('join_course')}</button>
        ) : (
          <>
            {totals.new > 0 && (
              <button className="btn btn-primary" onClick={() => nav(`/study/learn?course_id=${c.id}`)}>
                <Icon name="book" size={18} /> {t('learn_new_cards')}
              </button>
            )}
            {totals.due > 0 && (
              <button className="btn btn-amber" onClick={() => nav(`/study/review?course_id=${c.id}`)}>
                <Icon name="repeat" size={18} /> {t('review_n', { n: totals.due })}
              </button>
            )}
            {totals.learned > 0 && (
              <Link className="btn btn-ghost" to={`/study/drill?course_id=${c.id}`}><Icon name="bolt" size={18} /> {t('drill')}</Link>
            )}
          </>
        )}
      </div>

      {tabs.length > 1 && <Tabs tabs={tabs} value={shownTab} onChange={(v) => setSp(v === 'systems' ? {} : { tab: v }, { replace: true })} />}
      <div className="tab-panel">
        {shownTab === 'systems' && g && showBoard && g.top.length > 1 && <MiniPodium g={g} onOpen={() => setSp({ tab: 'leaderboard' }, { replace: true })} />}
        {shownTab === 'systems' && locked && <SalesCard course={c} onUnlock={ask} />}
        {shownTab === 'systems' && <SystemList course={c} systems={c.systems} onChanged={reload} where={g?.where} />}
        {shownTab === 'quiz' && <QuizTab course={c} onLocked={ask} board={showBoard && c.joined ? <QuizBoardCard course={c} onOpen={() => setSp({ tab: 'leaderboard', board: 'quiz' }, { replace: true })} /> : null} />}
        {['notes', 'guidelines', 'videos'].includes(shownTab) && (locked
          ? <><CourseMaterials course={c} kind={shownTab} preview /><LockedMaterials kind={shownTab} count={m[shownTab]} onUnlock={ask} /></>
          : <CourseMaterials course={c} kind={shownTab} onChanged={reload} />)}
        {shownTab === 'leaderboard' && showBoard && <Leaderboard course={c} onChanged={reload} />}
        {shownTab === 'about' && <CourseAbout course={c} onChanged={reload} />}
      </div>
      <UnlockModal open={unlocking} course={c} onClose={() => setUnlocking(false)} onJoined={() => { setUnlocking(false); reload() }} />
    </div>
  )
}

// ------------------------------------------------------------------ joining a code-only / closed course
function JoinGate({ course, onJoined }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  if (course.join_policy === 'closed') {
    return <p className="join-gate muted"><Icon name="lock" size={18} /> {t('join_closed_msg')}</p>
  }
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api.post(`/api/courses/${course.id}/join`, { code })
      await api.post(`/api/courses/${course.id}/activate`)
      toast(t('joined_course', { name: course.title }))
      onJoined()
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="join-gate" onSubmit={submit}>
      <label className="small muted" htmlFor="join-code"><Icon name="lock" size={14} /> {t('enter_join_code')}</label>
      <div className="join-gate-row">
        <input id="join-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123"
          autoComplete="off" autoCapitalize="characters" maxLength={12} />
        <button className="btn btn-primary" disabled={!code.trim() || busy}>{t('join_course')}</button>
      </div>
    </form>
  )
}

// ------------------------------------------------------------------ notes / guidelines / videos for the whole course
/** Free items in a locked course, grouped by topic, above the locked list. */
function FreeMaterials({ kind, items }) {
  const { t } = useT()
  if (!items?.length) return null
  const groups = []
  for (const x of items) {
    let g = groups[groups.length - 1]
    if (!g || g.id !== x.system_id) groups.push((g = { id: x.system_id, name: x.system_name, icon: x.system_icon, items: [] }))
    g.items.push(x)
  }
  const list = (arr) => kind === 'notes' ? <NotesPanel notes={arr} scope={{}} canEdit={false} compactEmpty />
    : kind === 'guidelines' ? <ResourceList items={arr} canEdit={false} showContext compactEmpty /> : <VideoList items={arr} canEdit={false} showContext compactEmpty />
  return (
    <div className="stack course-materials free-materials">
      <p className="free-head"><Icon name="gift" size={18} /> <b>{t('free_to_try')}</b></p>
      {groups.map((g) => (
        <section key={g.id} className="mat-group">
          <h3 className="mat-group-head"><Link to={`/systems/${g.id}?tab=${kind}`}><span>{g.icon}</span> {g.name}</Link></h3>
          {list(g.items)}
        </section>
      ))}
    </div>
  )
}

/** preview: someone previewing a locked course; shows only the items an editor made free (or nothing). */
function CourseMaterials({ course, kind, onChanged, preview }) {
  const { t } = useT()
  const { data, loading, error, reload } = useLoad(() => api.get(`/api/courses/${course.id}/materials`), [course.id])
  if (preview && (!data || error)) return null
  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const all = data[kind === 'guidelines' ? 'resources' : kind]
  if (preview) return <FreeMaterials kind={kind} items={all} />
  const items = sharedOf(all)
  const myItems = mineOf(all)
  const canEdit = !!data.perms?.[kind === 'guidelines' ? 'guidelines' : kind]
  const refresh = () => { reload(); onChanged?.() }
  const courseWide = items.filter((x) => !x.system_id)
  const groups = []
  for (const x of items) {
    if (!x.system_id) continue
    let g = groups[groups.length - 1]
    if (!g || g.id !== x.system_id) groups.push((g = { id: x.system_id, name: x.system_name, icon: x.system_icon, items: [] }))
    g.items.push(x)
  }
  const compact = groups.length > 0
  const list = (arr, scope, edit) =>
    kind === 'notes' ? <NotesPanel notes={arr} scope={scope || {}} canEdit={!!scope && edit} compactEmpty={compact} />
      : kind === 'guidelines' ? <ResourceList items={arr} scope={scope} canEdit={edit} onChanged={refresh} showContext compactEmpty={compact} />
        : <VideoList items={arr} scope={scope} canEdit={edit} onChanged={refresh} showContext compactEmpty={compact} />
  const myBox = <MineBox kind={kind} items={myItems} scope={{ course_id: course.id }} onChanged={refresh} showContext />
  if (!items.length && !canEdit) {
    return (
      <div className="stack course-materials">
        <Empty icon={kind === 'videos' ? 'play' : kind === 'notes' ? 'book' : 'file'} title={t('no_course_' + kind)}>{t('course_materials_hint')}</Empty>
        {myBox}
      </div>
    )
  }
  return (
    <div className="stack course-materials">
      {(courseWide.length > 0 || canEdit) && (
        <section className="mat-group">
          <h3 className="mat-group-head"><span>{course.icon} {t('whole_course')}</span></h3>
          {list(courseWide, { course_id: course.id }, canEdit)}
        </section>
      )}
      {groups.map((g) => (
        <section key={g.id} className="mat-group">
          <h3 className="mat-group-head">
            <Link to={`/systems/${g.id}?tab=${kind}`}><span>{g.icon}</span> {g.name}</Link>
            <span className="muted small">{g.items.length}</span>
          </h3>
          {list(g.items, null, canEdit)}
        </section>
      ))}
      {canEdit && <p className="small muted">{t('course_materials_hint')}</p>}
      {myBox}
    </div>
  )
}

// ------------------------------------------------------------------ leaderboard at a glance
function MiniPodium({ g, onOpen }) {
  const { t } = useT()
  return (
    <button className="mini-podium" onClick={onOpen} aria-label={t('tab_leaderboard')}>
      <span className="mini-podium-label small muted"><Icon name="trophy" size={14} /> {t('this_week')}</span>
      <span className="mini-podium-list">
        {g.top.map((r) => (
          <span key={r.user_id} className={`mp-item ${r.is_me ? 'me' : ''}`}>
            <span className="mp-medal" aria-hidden="true">{MEDALS[r.rank - 1]}</span>
            <Avatar user={{ id: r.user_id, display_name: r.name, avatar: r.avatar }} size={24} />
            <span className="mp-name">{r.is_me ? t('you') : r.name}</span>
            <span className="mp-xp small muted">{r.xp} XP</span>
          </span>
        ))}
      </span>
      {g.shared && g.rank > 3 && <span className="mp-me small">{t('you_are_n', { n: g.rank })}</span>}
      <span className="mp-more small">{t('see_board')} <Icon name="right" size={14} /></span>
    </button>
  )
}

/** Quiz tab: the stars board at a glance (your rank and the top 3). */
function QuizBoardCard({ course, onOpen }) {
  const { t } = useT()
  const { data: g } = useLoad(() => api.get(`/api/courses/${course.id}/board-glance?board=quiz`), [course.id])
  if (!g?.enabled || !g.top?.length) return null
  return (
    <button className="mini-podium quiz-board" onClick={onOpen} aria-label={t('board_quiz')}>
      <span className="mini-podium-label small muted"><Icon name="bolt" size={14} /> {t('board_quiz')}</span>
      <span className="mini-podium-list">
        {g.top.map((r) => (
          <span key={r.user_id} className={`mp-item ${r.is_me ? 'me' : ''}`}>
            <span className="mp-medal" aria-hidden="true">{MEDALS[r.rank - 1]}</span>
            <Avatar user={{ id: r.user_id, display_name: r.name, avatar: r.avatar }} size={24} />
            <span className="mp-name">{r.is_me ? t('you') : r.name}</span>
            <span className="mp-xp small muted">{r.stars} ★</span>
          </span>
        ))}
      </span>
      {g.shared && g.rank > 3 && <span className="mp-me small">{t('you_are_n', { n: g.rank })} · {g.stars} ★</span>}
      <span className="mp-more small">{t('see_board')} <Icon name="right" size={14} /></span>
    </button>
  )
}

// ------------------------------------------------------------------ leaderboard
const MEDALS = ['🥇', '🥈', '🥉']

function Leaderboard({ course, onChanged }) {
  const { t, lang } = useT()
  const toast = useToast()
  const [period, setPeriod] = useState('week')
  const [sort, setSort] = useState('xp')
  const [board, setBoard] = useState(() => new URLSearchParams(window.location.search).get('board') || 'learn')
  const { data, loading, reload } = useLoad(() => api.get(`/api/courses/${course.id}/leaderboard?period=${period}&sort=${sort}&board=${board}`), [course.id, period, sort, board])

  const setShare = async (value) => {
    await api.post(`/api/courses/${course.id}/share`, { value })
    toast(value ? t('sharing_on') : t('sharing_off'))
    reload()
    onChanged?.()
  }

  if (loading && !data) return <Spinner />
  if (!data?.enabled) return <Empty icon="trophy" title={t('leaderboards_off')} />
  const me = data.me
  return (
    <div className="stack">
      <div className={`share-card ${me?.shared ? 'on' : ''}`}>
        <div>
          <b>{me?.shared ? t('you_are_on_board') : t('join_board')}</b>
          <p className="small muted">{t('share_explainer')}</p>
        </div>
        <label className="toggle-row inline">
          <input type="checkbox" role="switch" checked={!!me?.shared} onChange={(e) => setShare(e.target.checked)} aria-label={t('share_progress')} />
        </label>
      </div>
      <div className="segmented board-kind" role="tablist">
        {['learn', 'quiz', 'overall'].map((b) => (
          <button key={b} role="tab" aria-selected={board === b} className={board === b ? 'on' : ''} onClick={() => setBoard(b)}>
            <Icon name={b === 'learn' ? 'layers' : b === 'quiz' ? 'bolt' : 'trophy'} size={15} /> {t('board_' + b)}
          </button>
        ))}
      </div>
      <div className="board-controls">
        <div className="segmented">
          <button className={period === 'week' ? 'on' : ''} onClick={() => setPeriod('week')}>{t('this_week')}</button>
          <button className={period === 'all' ? 'on' : ''} onClick={() => setPeriod('all')}>{t('all_time')}</button>
        </div>
        {board === 'learn' && (
          <div className="segmented">
            <button className={sort === 'xp' ? 'on' : ''} onClick={() => setSort('xp')}>XP</button>
            <button className={sort === 'time' ? 'on' : ''} onClick={() => setSort('time')}><Icon name="clock" size={14} /> {t('study_time')}</button>
          </div>
        )}
      </div>
      {data.rows.length === 0 ? (
        <Empty icon="trophy" title={t('board_empty')}>{t('board_empty_hint')}</Empty>
      ) : (
        <ol className="board">
          {data.rows.map((r) => (
            <li key={r.user_id} className={`board-row ${r.is_me ? 'me' : ''} ${!r.shared ? 'private' : ''}`}>
              <span className="board-rank">{r.rank ? (r.rank <= 3 ? MEDALS[r.rank - 1] : r.rank) : '–'}</span>
              <Link to={`/people/${r.user_id}`} className="board-avatar" aria-label={r.name}><Avatar user={{ id: r.user_id, display_name: r.name, avatar: r.avatar }} size={38} /></Link>
              <span className="board-name">
                <b>{r.name}{r.is_me && ` (${t('you')})`} <StageTag stage={r.stage} /></b>
                <span className="small muted">
                  {board === 'quiz'
                    ? <>{t('quiz_topics_done', { n: r.quiz_topics, total: data.quiz_topics })}{r.quiz_accuracy != null && ` · ${Math.round(r.quiz_accuracy * 100)}% ${t('correct_word')}`}</>
                    : <>{r.learned}/{data.total_cards} {t('cards')} · {pct(r.mature, data.total_cards)}% {t('mature').toLowerCase()}</>}
                  {r.streak > 0 && <> · <Icon name="fire" size={12} /> {r.streak}</>}
                </span>
                {!r.shared && <span className="small muted">{t('only_you_see')}</span>}
              </span>
              {board === 'quiz' ? <span className="board-xp"><b>{r.stars}</b> ★</span>
                : board === 'overall' ? <span className="board-xp"><b>{r.overall}</b> {t('points_short')}</span>
                : sort === 'time' ? <span className="board-xp"><b>{formatSeconds(r.seconds, lang)}</b></span>
                : <span className="board-xp"><b>{r.xp}</b> XP</span>}
            </li>
          ))}
        </ol>
      )}
      <p className="small muted">{board === 'quiz' ? t('quiz_board_explainer') : board === 'overall' ? t('overall_explainer') : sort === 'time' ? t('study_time_hint') : t('xp_explainer')} · {t('n_sharing', { n: data.shared, total: data.members })}</p>
    </div>
  )
}

// ------------------------------------------------------------------ about / settings
function CourseAbout({ course, onChanged }) {
  const { t, errorText } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [editing, setEditing] = useState(false)

  const patch = async (body, msg) => {
    try {
      await api.patch(`/api/courses/${course.id}`, body)
      if (msg) toast(msg)
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const copy = async () => {
    try {
      const r = await api.post(`/api/courses/${course.id}/copy`)
      toast(t('copied_course'))
      nav(`/courses/${r.id}`)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const leave = async () => {
    await api.post(`/api/courses/${course.id}/leave`)
    toast(t('left_course'))
    nav('/discover')
  }
  const remove = async () => {
    await api.del(`/api/courses/${course.id}`)
    nav('/discover')
  }
  const canShare = course.is_owner || user.is_admin

  return (
    <div className="stack">
      <section className="panel">
        <div className="row-between">
          <h2 className="section-title">{t('about_course')}</h2>
          {course.can_manage_perms && <button className="btn btn-small btn-ghost" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> {t('edit')}</button>}
        </div>
        <p>{course.description || <span className="muted">{t('no_description')}</span>}</p>
        <p className="small muted">{course.systems_count} {t('systems_lc')} · {course.topics_count} {t('topics')} · {course.cards_count} {t('cards')}</p>
      </section>

      {canShare && course.visibility !== 'featured' && (
        <section className="panel">
          <h2 className="section-title">{t('sharing')}</h2>
          <div className="radio-cards">
            {['private', 'public'].map((v) => (
              <label key={v} className={course.visibility === v ? 'on' : ''}>
                <input type="radio" name="vis" checked={course.visibility === v} onChange={() => patch({ visibility: v }, t('saved'))} />
                <b>{t('vis_' + v)}</b>
                <span className="small muted">{t('vis_' + v + '_hint')}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {course.can_manage_joining && course.visibility !== 'private' && (
        <section className="panel">
          <h2 className="section-title">{t('who_can_join')}</h2>
          <div className="radio-cards">
            {['open', 'code', 'closed'].map((v) => (
              <label key={v} className={course.join_policy === v ? 'on' : ''}>
                <input type="radio" name="join" checked={course.join_policy === v} onChange={() => patch({ join_policy: v }, t('saved'))} />
                <b>{t('join_' + v)}</b>
                <span className="small muted">{t('join_' + v + '_hint')}</span>
              </label>
            ))}
          </div>
          {course.join_policy !== 'open' && <SalesSettings course={course} onSaved={onChanged} />}
          {course.join_policy === 'code' && (
            <>
              <h3 className="jc-heading"><Icon name="ticket" size={18} /> {t('jc_title')}</h3>
              <p className="small muted">{t('jc_hint')}</p>
              <JoinCodes course={course} onChanged={onChanged} />
            </>
          )}
        </section>
      )}

      {user.is_admin && (
        <section className="panel">
          <h2 className="section-title"><Icon name="shield" size={18} /> {t('admin_controls')}</h2>
          <label className="toggle-row">
            <span><span className="toggle-label">{t('feature_course')}</span><span className="field-hint">{t('feature_course_hint')}</span></span>
            <input type="checkbox" role="switch" checked={course.visibility === 'featured'} onChange={(e) => patch({ visibility: e.target.checked ? 'featured' : 'public' }, t('saved'))} />
          </label>
          {course.visibility === 'featured' && (
            <label className="toggle-row">
              <span><span className="toggle-label">{t('auto_enroll')}</span><span className="field-hint">{t('auto_enroll_hint')}</span></span>
              <input type="checkbox" role="switch" checked={!!course.auto_enroll} onChange={(e) => patch({ auto_enroll: e.target.checked }, t('saved'))} />
            </label>
          )}
        </section>
      )}

      {course.can_manage_perms && (
        <section className="panel">
          <h2 className="section-title"><Icon name="key" size={18} /> {t('permissions')}</h2>
          <PermissionsPanel course={course} onChanged={onChanged} />
        </section>
      )}

      {course.perms?.members && (
        <section className="panel">
          <h2 className="section-title"><Icon name="users" size={18} /> {t('members_title')}</h2>
          <CourseMembers course={course} onChanged={onChanged} />
        </section>
      )}

      {!course.locked && (course.can_copy || (course.joined && !course.is_owner) || course.is_owner || user.is_admin) && <section className="panel">
        <div className="row-actions">
          {course.can_copy && <button className="btn btn-ghost" onClick={copy}><Icon name="copy" size={18} /> {t('copy_course')}</button>}
          {course.joined && !course.is_owner && <ConfirmButton className="btn btn-ghost" onConfirm={leave} confirmText={t('confirm_leave')}>{t('leave_course')}</ConfirmButton>}
        </div>
        {course.can_copy && <>
          <p className="small muted">{t('copy_course_hint')}</p>
          <div className="row-actions">
            <a className="btn btn-ghost btn-small" href={`/api/courses/${course.id}/export?fmt=json`} download><Icon name="download" size={16} /> {t('export_json')}</a>
            <a className="btn btn-ghost btn-small" href={`/api/courses/${course.id}/export?fmt=comed`} download><Icon name="download" size={16} /> {t('export_comed')}</a>
          </div>
          <p className="small muted">{t('export_hint')}</p>
        </>}
        {(course.is_owner || user.is_admin) && (
          <div className="danger-zone">
            <p className="small muted">{t('delete_course_hint')}</p>
            <ConfirmButton onConfirm={remove}>{t('delete_course')}</ConfirmButton>
          </div>
        )}
      </section>}
      <CourseForm open={editing} onClose={() => setEditing(false)} course={course} onSaved={onChanged} />
    </div>
  )
}

// ------------------------------------------------------------------ packages (bundles of courses)
function Packages() {
  const { t, errorText } = useT()
  const { user } = useAuth()
  const toast = useToast()
  const applyFocus = useFocusSetter()
  const list = useLoad(() => api.get('/api/bundles'), [])
  const [picker, setPicker] = useState(false)
  const focus = async (b) => {
    try {
      applyFocus(b.focused ? await api.del('/api/focus') : await api.post(`/api/bundles/${b.id}/focus`))
      toast(b.focused ? t('focus_cleared') : t('focus_bundle_set', { name: b.title }))
      list.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  if (!list.data?.length && !user.is_admin) {
    return (
      <button className="focus-cta" onClick={() => setPicker(true)}>
        <Icon name="target" size={18} /> <span><b>{t('set_focus')}</b> <span className="small muted">{t('focus_cta_hint')}</span></span>
        <FocusPicker open={picker} onClose={() => setPicker(false)} />
      </button>
    )
  }
  return (
    <section className="stack" id="packages">
      <div className="week-head">
        <h2 className="section-title">{t('packages')}</h2>
        <div className="row-actions">
          <button className="btn btn-ghost btn-small" onClick={() => setPicker(true)}><Icon name="target" size={16} /> {t('pick_own_focus')}</button>
          {user.is_admin && <Link className="btn btn-ghost btn-small" to="/admin?tab=bundles"><Icon name="settings" size={16} /> {t('manage_packages')}</Link>}
        </div>
      </div>
      {list.data?.length ? (
        <div className="bundle-grid">
          {list.data.map((b) => (
            <article key={b.id} className={`bundle-card ${b.focused ? 'focused' : ''}`}>
              <div className="bundle-head">
                <span className="bundle-icon">{b.icon}</span>
                <div>
                  <h3>{b.title}</h3>
                  {b.description && <p className="small muted">{b.description}</p>}
                </div>
              </div>
              <div className="bundle-courses">
                {b.courses.map((c) => (
                  <Link key={c.id} to={`/courses/${c.id}`} className="bundle-course" title={c.title}><span>{c.icon}</span> {c.title}</Link>
                ))}
              </div>
              <button className={`btn btn-small ${b.focused ? 'btn-ghost' : 'btn-primary'}`} onClick={() => focus(b)}>
                <Icon name={b.focused ? 'check' : 'target'} size={16} /> {b.focused ? t('focusing_now') : t('focus_on_package')}
              </button>
            </article>
          ))}
        </div>
      ) : (
        <p className="small muted">{t('no_packages_admin')}</p>
      )}
      <FocusPicker open={picker} onClose={() => setPicker(false)} onSaved={list.reload} />
    </section>
  )
}
