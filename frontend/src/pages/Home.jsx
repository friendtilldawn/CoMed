import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Kome } from '../components/Celebrate'
import { FocusPicker } from '../components/Focus'
import { Bar, ErrorBox, Spinner } from '../components/ui'
import { useAuth, useLoad, useT, useToast } from '../context'
import { formatDuration, pct, systemName } from '../util'
import { HOME_DEFAULT, HomeCustomizer, WidgetFrame, ExtraWidget, EXTRA_IDS } from '../components/HomeWidgets'

export default function Home() {
  const { t, lang, errorText } = useT()
  const { user, setUser } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/dashboard'), [])
  const [focusOpen, setFocusOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editingOrder, setEditingOrder] = useState(null)

  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const d = data
  const fo = d.focus
  const goalPct = Math.min(1, d.reviews_today / Math.max(1, d.daily_goal))
  const maxWeek = Math.max(1, ...d.week.map((w) => w.count))
  const dateLabel = new Date().toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const drillScope = fo?.courses?.length === 1 ? `&course_id=${fo.courses[0].id}` : ''
  const order = editingOrder || d.widgets || HOME_DEFAULT
  const save = async (next) => {
    setEditingOrder(next)
    try {
      const r = await api.patch('/api/me', { settings: { home_widgets: next } })
      setUser(r)
      if (next.some((w) => EXTRA_IDS.includes(w) && !(d.widgets || []).includes(w))) reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    save(next)
  }
  const renderWidget = (id) => {
    switch (id) {
      case 'focus':
        return fo ? <FocusCard fo={fo} d={d} onEdit={() => setFocusOpen(true)} /> : <HomeCourses d={d} onFocus={() => setFocusOpen(true)} />
      case 'next_quiz':
        return d.next_quiz ? <QuizNext q={d.next_quiz} /> : null
      case 'continue':
        return d.continue && !fo ? <ContinueCard c={d.continue} /> : null
      case 'quick_drills':
        return <QuickDrills d={d} drillScope={drillScope} />
      case 'week':
        return <WeekBars d={d} maxWeek={maxWeek} />
      default:
        return <ExtraWidget id={id} d={d} />
    }
  }

  return (
    <div className="page home">
      <header className="home-head">
        <p className="muted">{dateLabel}</p>
        <h1>{t('hello', { name: user.display_name })}</h1>
        {fo ? (
          <button className="course-chip" onClick={() => setFocusOpen(true)}>
            <Icon name="target" size={14} /> {fo.name || fo.courses.map((c) => c.title).join(' · ')} <Icon name="down" size={14} />
          </button>
        ) : d.course ? (
          d.focus_bundle ? (
            <button className="course-chip" onClick={() => setFocusOpen(true)}>
              <span>{d.focus_bundle.icon}</span> {d.focus_bundle.title} <Icon name="down" size={14} />
            </button>
          ) : (
            <Link to={`/courses/${d.course.id}`} className="course-chip" style={{ '--course-color': d.course.color }}>
              <span>{d.course.icon}</span> {d.course.title} <Icon name="right" size={14} />
            </Link>
          )
        ) : (
          <Link to="/discover" className="course-chip"><Icon name="compass" size={14} /> {t('pick_a_course')}</Link>
        )}
      </header>

      {d.nudge && (
        <section className={`nudge nudge-${d.nudge.kind}`}>
          <Kome mood={d.nudge.kind === 'goal_met' ? 'party' : d.nudge.kind === 'streak_risk' ? 'worried' : 'happy'} size={92} />
          <div className="nudge-bubble">
            <b>{d.nudge.title}</b>
            <span>{d.nudge.body}</span>
          </div>
        </section>
      )}

      <section className={`today ${d.due_now ? 'has-due' : 'clear'}`}>
        <div className="today-main">
          <span className="today-num">{d.due_now}</span>
          <span className="today-label">{d.due_now ? t('cards_due_now') : t('all_caught_up')}</span>
          {d.due_today > d.due_now && <span className="muted small">{t('more_due_later', { n: d.due_today - d.due_now })}</span>}
        </div>
        {d.due_now > 0 ? (
          <button className="btn btn-primary btn-lg" onClick={() => nav('/study/review')}>
            <Icon name="repeat" /> {t('start_review')}
          </button>
        ) : d.continue ? (
          <button className="btn btn-primary btn-lg" onClick={() => nav(`/study/learn?topic_id=${d.continue.topic_id}`)}>
            <Icon name="book" /> {t('learn_new_cards')}
          </button>
        ) : null}
        {!d.due_now && d.ahead_7 > 0 && (
          <button className="btn btn-ghost today-ahead" onClick={() => nav('/study/review?ahead=7')} title={t('review_ahead_hint')}>
            <Icon name="fastforward" size={18} /> {t('review_ahead')} <span className="pill">{d.ahead_7}</span>
          </button>
        )}
        <div className="today-strip">
          <div className="goal">
            <span className="small">{t('daily_goal_progress', { n: d.reviews_today, goal: d.daily_goal })}</span>
            <Bar value={goalPct} label={t('daily_goal')} />
          </div>
          <div className="mini-stats">
            <span title={t('streak')}><b>{d.streak}</b> {t('day_streak')}</span>
            <span><b>{d.new_today}</b>/{d.daily_new_limit} {t('new_short')}</span>
            <span><b>{formatDuration(d.time_today_ms, lang)}</b></span>
          </div>
        </div>
      </section>

      {editing && <HomeCustomizer order={order} onChange={save} onDone={() => setEditing(false)} />}
      {order.map((id, i) => {
        const node = renderWidget(id)
        if (!editing && !node) return null
        return (
          <WidgetFrame key={id} id={id} editing={editing} first={i === 0} last={i === order.length - 1}
            onMove={(dir) => move(i, dir)} onRemove={() => save(order.filter((x) => x !== id))}>
            {node || <p className="muted small widget-empty">{t('widget_nothing_now')}</p>}
          </WidgetFrame>
        )
      })}
      <FocusPicker open={focusOpen} onClose={() => setFocusOpen(false)} onSaved={reload} />
      {!editing && (
        <button className="btn btn-ghost home-customize" onClick={() => setEditing(true)}><Icon name="sliders" size={16} /> {t('customize_home')}</button>
      )}
    </div>
  )
}

/** The focus: chosen courses, optional stase name and dates, countdown, daily target and what's next. */
function FocusCard({ fo, d, onEdit }) {
  const { t, lang } = useT()
  const nav = useNavigate()
  const st = fo.stats || {}
  const current = (d.courses || []).find((c) => c.active) || fo.courses[0]
  const fmt = (x) => new Date(x + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short' })
  return (
    <section className="rotation focus-card">
      <div className="rotation-head">
        <span className="rotation-icon">{fo.courses.length === 1 ? fo.courses[0].icon : <Icon name="target" size={24} />}</span>
        <div className="grow">
          <p className="muted small">{t('your_focus')}</p>
          <h2>{fo.name || fo.courses.map((c) => c.title).join(' · ')}</h2>
          {(fo.start_date || fo.end_date) && <span className="small muted">{[fo.start_date && fmt(fo.start_date), fo.end_date && fmt(fo.end_date)].filter(Boolean).join(' – ')}</span>}
        </div>
        {fo.days_left != null && (
          <div className={`countdown ${fo.days_left <= 7 ? 'soon' : ''}`}>
            <b>{Math.max(0, fo.days_left)}</b>
            <span>{fo.exam_date ? t('days_to_exam') : t('days_left')}</span>
          </div>
        )}
      </div>
      {fo.courses.length > 1 && (
        <div className="focus-course-chips">
          {fo.courses.map((c) => <Link key={c.id} to={`/courses/${c.id}`} className="pill" style={{ '--course-color': c.color }}>{c.icon} {c.title}</Link>)}
        </div>
      )}
      {st.total > 0 && (
        <div className="rotation-progress">
          <Bar value={st.learned / st.total} label={t('learned')} />
          <span className="small muted">{t('learned_of', { n: st.learned, total: st.total })} · {pct(st.mature, st.total)}% {t('mature').toLowerCase()}</span>
        </div>
      )}
      {fo.target_per_day > 0 && <p className="target">{t('target_today', { n: fo.target_per_day })}</p>}
      <div className="row-actions">
        {d.continue && (
          <button className="btn btn-primary" onClick={() => nav(`/study/learn?topic_id=${d.continue.topic_id}`)}>
            <Icon name="book" size={18} /> {t('continue_topic', { name: d.continue.topic_name })}
          </button>
        )}
        {current && (
          <button className="btn btn-ghost" onClick={() => nav(`/courses/${current.id}`)}>
            <Icon name="layers" size={16} /> {fo.courses.length > 1 ? t('open_named_course', { name: current.title }) : t('open_course')}
          </button>
        )}
        <button className="btn btn-ghost" onClick={onEdit}><Icon name="target" size={16} /> {t('change_focus')}</button>
      </div>
      {d.other_courses > 0 && <p className="small muted focus-paused">{t('focus_paused', { n: d.other_courses })}</p>}
    </section>
  )
}

/** Next quiz topic to take (inside the focus when one is set). */
function QuizNext({ q }) {
  const { t } = useT()
  const nav = useNavigate()
  return (
    <section className="continue quiz-next">
      <span className="continue-icon">{q.icon || '⚡'}</span>
      <div className="continue-body">
        <p className="muted small">{q.course_icon} {q.course_title} › {t('tab_quiz')}</p>
        <h3>{q.name}</h3>
        <span className="small muted">{q.status === 'retry' ? t('quiz_next_retry') : t('n_questions', { n: q.total })}</span>
      </div>
      <button className="btn btn-ghost" onClick={() => nav(`/quiz/${q.id}`)}><Icon name="bolt" size={16} /> {t('take_quiz')}</button>
    </section>
  )
}

/** Your courses, focused ones first; the focus buttons push those courses harder. */
function HomeCourses({ d, onFocus }) {
  const { t } = useT()
  const nav = useNavigate()
  const list = d.courses || []
  if (!list.length) return null
  const focused = list.filter((c) => c.focused)
  const focusDue = focused.reduce((n, c) => n + c.due, 0)
  const focusNew = focused.reduce((n, c) => n + c.new, 0)
  const current = list.find((c) => c.active) || list[0]
  return (
    <section className="home-courses">
      <div className="week-head">
        <h2 className="section-title">{focused.length ? t('your_focus') : t('your_courses_home')}</h2>
        <button className="btn btn-ghost btn-small" onClick={onFocus}><Icon name="target" size={16} /> {focused.length ? t('change_focus') : t('set_focus')}</button>
      </div>
      <div className="focus-actions">
        {focused.length > 0 && focusDue > 0 && <button className="btn btn-primary btn-small" onClick={() => nav('/study/review?focus=1')}><Icon name="repeat" size={16} /> {t('review_focus', { n: focusDue })}</button>}
        {focused.length > 0 && focusNew > 0 && <button className="btn btn-ghost btn-small" onClick={() => nav('/study/learn?focus=1')}><Icon name="book" size={16} /> {t('learn_focus')}</button>}
        {current && <button className="btn btn-ghost btn-small" onClick={() => nav(`/courses/${current.id}`)}><Icon name="layers" size={16} /> {t('open_named_course', { name: current.title })}</button>}
      </div>
      <div className="hc-row">
        {list.map((c) => (
          <Link key={c.id} to={`/courses/${c.id}`} className={`hc-card ${c.focused ? 'focused' : ''}`} style={{ '--course-color': c.color }}>
            <span className="hc-top">
              <span className="hc-icon">{c.icon}</span>
              {c.focused && <span className="hc-star" title={t('in_focus')}><Icon name="target" size={14} /></span>}
              {c.active && <span className="hc-current">{t('current_course')}</span>}
            </span>
            <b className="hc-title">{c.title}</b>
            <span className="small muted">{c.subtopics} {t('systems_lc')}{c.due ? ` · ${t('n_due', { n: c.due })}` : ''}</span>
            <span className="hc-bar"><i style={{ width: `${c.total ? (c.learned / c.total) * 100 : 0}%` }} /></span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function ContinueCard({ c }) {
  const { t, lang } = useT()
  const nav = useNavigate()
  return (
    <section className="continue">
      <span className="continue-icon">{c.system?.icon}</span>
      <div className="continue-body">
        <p className="muted small">{c.system?.course_title ? `${c.system.course_title} › ` : ''}{systemName(c.system, lang)}</p>
        <h3>{c.topic_name}</h3>
        <span className="small muted">{t('new_cards_waiting', { n: c.new })}</span>
      </div>
      <button className="btn btn-ghost" onClick={() => nav(`/study/learn?topic_id=${c.topic_id}`)}>{t('continue')}</button>
    </section>
  )
}

function QuickDrills({ d, drillScope }) {
  const { t } = useT()
  return (
    <section className="quick">
      <h2 className="section-title">{t('quick_drills')}</h2>
      <div className="quick-grid">
        <Link to={`/study/drill?categories=redflag${drillScope}`} className="quick-tile tile-redflag"><Icon name="flag" /> <span>{t('drill_redflags')}</span></Link>
        <Link to={`/study/drill?categories=treatment${drillScope}`} className="quick-tile tile-treatment"><Icon name="bolt" /> <span>{t('drill_treatment')}</span></Link>
        <Link to={`/study/drill?categories=definition,investigation${drillScope}`} className="quick-tile tile-definition"><Icon name="layers" /> <span>{t('drill_diagnosis')}</span></Link>
        <Link to="/study/drill?source=weak" className="quick-tile tile-weak"><Icon name="repeat" /> <span>{t('drill_weak')}</span></Link>
        {d.flagged > 0 && <Link to="/study/drill?source=flagged" className="quick-tile tile-flagged"><Icon name="star" /> <span>{t('drill_flagged', { n: d.flagged })}</span></Link>}
      </div>
    </section>
  )
}

function WeekBars({ d, maxWeek }) {
  const { t, lang } = useT()
  return (
    <section className="week">
      <div className="week-head">
        <h2 className="section-title">{t('last_7_days')}</h2>
        <Link to="/stats" className="small">{t('see_stats')}</Link>
      </div>
      <div className="week-bars">
        {d.week.map((w) => (
          <div key={w.date} className="week-col" title={`${w.date}: ${w.count}`}>
            <div className="week-track"><div className="week-bar" style={{ height: `${Math.max(6, (w.count / maxWeek) * 100)}%`, opacity: w.count ? 1 : 0.35 }} /></div>
            <span>{new Date(w.date + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'narrow' })}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
