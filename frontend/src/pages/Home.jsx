import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { Kome } from '../components/Celebrate'
import { Bar, ErrorBox, Spinner } from '../components/ui'
import { useAuth, useLoad, useT } from '../context'
import { formatDuration, pct, systemName } from '../util'

export default function Home() {
  const { t, lang } = useT()
  const { user } = useAuth()
  const nav = useNavigate()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/dashboard'), [])

  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const d = data
  const rot = d.rotation
  const goalPct = Math.min(1, d.reviews_today / Math.max(1, d.daily_goal))
  const maxWeek = Math.max(1, ...d.week.map((w) => w.count))
  const dateLabel = new Date().toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const drillScope = rot?.system ? `&system_id=${rot.system.id}` : ''

  return (
    <div className="page home">
      <header className="home-head">
        <p className="muted">{dateLabel}</p>
        <h1>{t('hello', { name: user.display_name })}</h1>
        {d.course ? (
          <Link to={`/courses/${d.course.id}`} className="course-chip" style={{ '--course-color': d.course.color }}>
            <span>{d.course.icon}</span> {d.course.title} <Icon name="right" size={14} />
          </Link>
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

      {rot ? (
        <section className="rotation">
          <div className="rotation-head">
            <span className="rotation-icon">{rot.system?.icon || '🏥'}</span>
            <div>
              <p className="muted small">{t('active_rotation')}</p>
              <h2>{rot.name}</h2>
            </div>
            {rot.days_left != null && (
              <div className={`countdown ${rot.days_left <= 7 ? 'soon' : ''}`}>
                <b>{Math.max(0, rot.days_left)}</b>
                <span>{rot.exam_date ? t('days_to_exam') : t('days_left')}</span>
              </div>
            )}
          </div>
          {rot.stats && rot.stats.total > 0 && (
            <>
              <div className="rotation-progress">
                <Bar value={rot.stats.learned / rot.stats.total} label={t('learned')} />
                <span className="small muted">
                  {t('learned_of', { n: rot.stats.learned, total: rot.stats.total })} · {pct(rot.stats.mature, rot.stats.total)}% {t('mature').toLowerCase()}
                </span>
              </div>
              {rot.target_per_day > 0 && <p className="target">{t('target_today', { n: rot.target_per_day })}</p>}
            </>
          )}
          <div className="row-actions">
            {rot.next_topic && (
              <button className="btn btn-primary" onClick={() => nav(`/study/learn?topic_id=${rot.next_topic.id}`)}>
                {t('continue_topic', { name: rot.next_topic.name })}
              </button>
            )}
            {rot.system && (
              <Link className="btn btn-ghost" to={`/systems/${rot.system.id}`}>
                {t('open_path')}
              </Link>
            )}
          </div>
        </section>
      ) : (
        <Link to="/settings#rotations" className="rotation rotation-empty">
          <Icon name="calendar" size={22} />
          <div>
            <h3>{t('set_rotation')}</h3>
            <p className="muted small">{t('set_rotation_hint')}</p>
          </div>
          <Icon name="right" />
        </Link>
      )}

      {d.continue && (!rot || rot.next_topic?.id !== d.continue.topic_id) && (
        <section className="continue">
          <span className="continue-icon">{d.continue.system?.icon}</span>
          <div className="continue-body">
            <p className="muted small">{systemName(d.continue.system, lang)}</p>
            <h3>{d.continue.topic_name}</h3>
            <span className="small muted">{t('new_cards_waiting', { n: d.continue.new })}</span>
          </div>
          <button className="btn btn-ghost" onClick={() => nav(`/study/learn?topic_id=${d.continue.topic_id}`)}>
            {t('continue')}
          </button>
        </section>
      )}

      <section className="quick">
        <h2 className="section-title">{t('quick_drills')}</h2>
        <div className="quick-grid">
          <Link to={`/study/drill?categories=redflag${drillScope}`} className="quick-tile tile-redflag">
            <Icon name="flag" /> <span>{t('drill_redflags')}</span>
          </Link>
          <Link to={`/study/drill?categories=treatment${drillScope}`} className="quick-tile tile-treatment">
            <Icon name="bolt" /> <span>{t('drill_treatment')}</span>
          </Link>
          <Link to={`/study/drill?categories=definition,investigation${drillScope}`} className="quick-tile tile-definition">
            <Icon name="layers" /> <span>{t('drill_diagnosis')}</span>
          </Link>
          <Link to="/study/drill?source=weak" className="quick-tile tile-weak">
            <Icon name="repeat" /> <span>{t('drill_weak')}</span>
          </Link>
          {d.flagged > 0 && (
            <Link to="/study/drill?source=flagged" className="quick-tile tile-flagged">
              <Icon name="star" /> <span>{t('drill_flagged', { n: d.flagged })}</span>
            </Link>
          )}
        </div>
      </section>

      <section className="week">
        <div className="week-head">
          <h2 className="section-title">{t('last_7_days')}</h2>
          <Link to="/stats" className="small">{t('see_stats')}</Link>
        </div>
        <div className="week-bars">
          {d.week.map((w) => (
            <div key={w.date} className="week-col" title={`${w.date}: ${w.count}`}>
              <div className="week-bar" style={{ height: `${Math.max(4, (w.count / maxWeek) * 64)}px`, opacity: w.count ? 1 : 0.35 }} />
              <span>{new Date(w.date + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'narrow' })}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
