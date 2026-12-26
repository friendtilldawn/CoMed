// Home cards under "Cards due now": which ones show, in what order, and the optional stats cards.
// The list of ids must match HOME_WIDGETS in backend/app/common.py.
import { Link } from 'react-router-dom'
import { useT } from '../context'
import { pct } from '../util'
import { Flame } from './Celebrate'
import Icon from './Icon'
import { Avatar } from './Social'
import { formatSeconds } from './studyClock'

export const WIDGETS = [
  { id: 'focus', icon: 'target' },
  { id: 'next_quiz', icon: 'bolt' },
  { id: 'continue', icon: 'book' },
  { id: 'quick_drills', icon: 'flag' },
  { id: 'week', icon: 'chart' },
  { id: 'goal', icon: 'check' },
  { id: 'streak', icon: 'fire' },
  { id: 'forecast', icon: 'calendar' },
  { id: 'retention', icon: 'repeat' },
  { id: 'time', icon: 'clock' },
  { id: 'quiz_stars', icon: 'star' },
  { id: 'rank', icon: 'trophy' },
  { id: 'heatmap', icon: 'grid' },
  { id: 'mastery', icon: 'layers' },
]
export const HOME_DEFAULT = ['focus', 'next_quiz', 'continue', 'quick_drills', 'week']
export const EXTRA_IDS = ['streak', 'forecast', 'retention', 'time', 'quiz_stars', 'rank', 'heatmap']  // need data from the server

/** A card on Home; in edit mode it gets a bar with move up / down / remove. */
export function WidgetFrame({ id, editing, first, last, onMove, onRemove, children }) {
  const { t } = useT()
  if (!editing) return children
  const w = WIDGETS.find((x) => x.id === id)
  return (
    <div className="widget-edit">
      <div className="widget-bar">
        <span className="widget-name"><Icon name={w?.icon || 'grid'} size={15} /> {t('w_' + id)}</span>
        <span className="widget-tools">
          <button className="icon-btn" disabled={first} onClick={() => onMove(-1)} aria-label={t('move_up')}><Icon name="up" size={18} /></button>
          <button className="icon-btn" disabled={last} onClick={() => onMove(1)} aria-label={t('move_down')}><Icon name="down" size={18} /></button>
          <button className="icon-btn" onClick={onRemove} aria-label={t('remove')}><Icon name="x" size={18} /></button>
        </span>
      </div>
      <div className="widget-body" inert="">{children}</div>
    </div>
  )
}

/** The bar on top of Home while customising: add the cards that are hidden, reset, done. */
export function HomeCustomizer({ order, onChange, onDone }) {
  const { t } = useT()
  const hidden = WIDGETS.filter((w) => !order.includes(w.id))
  return (
    <section className="panel home-customizer">
      <div className="row-between">
        <h2 className="section-title"><Icon name="sliders" size={18} /> {t('customize_home')}</h2>
        <button className="btn btn-primary btn-small" onClick={onDone}><Icon name="check" size={16} /> {t('done')}</button>
      </div>
      <p className="small muted">{t('customize_home_hint')}</p>
      {hidden.length > 0 && (
        <>
          <span className="field-label">{t('add_a_card')}</span>
          <div className="widget-add-grid">
            {hidden.map((w) => (
              <button key={w.id} className="widget-add" onClick={() => onChange([...order, w.id])}>
                <span className="widget-add-icon"><Icon name={w.icon} size={18} /></span>
                <span className="widget-add-text"><b>{t('w_' + w.id)}</b><span className="small muted">{t('wd_' + w.id)}</span></span>
                <Icon name="plus" size={18} />
              </button>
            ))}
          </div>
        </>
      )}
      <button className="link-btn small" onClick={() => onChange([...HOME_DEFAULT])}>{t('reset_home')}</button>
    </section>
  )
}

/** The optional stats cards. Returns null when there's nothing to show. */
export function ExtraWidget({ id, d }) {
  const x = d.extras || {}
  switch (id) {
    case 'goal': return <GoalCard d={d} />
    case 'streak': return x.streak ? <StreakCard d={d} s={x.streak} /> : null
    case 'forecast': return x.forecast ? <ForecastCard f={x.forecast} /> : null
    case 'retention': return x.retention ? <RetentionCard r={x.retention} /> : null
    case 'time': return x.time ? <TimeCard tm={x.time} /> : null
    case 'quiz_stars': return x.quiz_stars?.topics ? <QuizStarsCard q={x.quiz_stars} /> : null
    case 'rank': return x.rank ? <RankCard r={x.rank} /> : null
    case 'heatmap': return x.heatmap ? <MiniHeatmap h={x.heatmap} /> : null
    case 'mastery': return d.courses?.length ? <MasteryCard courses={d.courses} /> : null
    default: return null
  }
}

function Card({ id, icon, children, link, linkLabel }) {
  const { t } = useT()
  return (
    <section className={`panel hw hw-card-${id}`}>
      <div className="week-head">
        <h2 className="section-title"><Icon name={icon} size={17} /> {t('w_' + id)}</h2>
        {link && <Link to={link} className="small">{linkLabel || t('see_stats')}</Link>}
      </div>
      {children}
    </section>
  )
}

function Ring({ value, size = 84, children }) {
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <span className="hw-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden="true">
        <circle cx="40" cy="40" r={r} className="hw-ring-track" />
        <circle cx="40" cy="40" r={r} className="hw-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} transform="rotate(-90 40 40)" />
      </svg>
      <span className="hw-ring-mid">{children}</span>
    </span>
  )
}

function GoalCard({ d }) {
  const { t } = useT()
  const done = d.reviews_today
  return (
    <Card id="goal" icon="check">
      <div className="hw-row">
        <Ring value={done / Math.max(1, d.daily_goal)}><b>{done}</b><small>/{d.daily_goal}</small></Ring>
        <div className="hw-split">
          <span><i className="dot dot-cards" /> {t('goal_cards', { n: d.cards_today ?? done })}</span>
          <span><i className="dot dot-quiz" /> {t('goal_quiz', { n: d.questions_today ?? 0 })}</span>
          <span className="small muted">{done >= d.daily_goal ? t('goal_met_short') : t('goal_left', { n: d.daily_goal - done })}</span>
        </div>
      </div>
    </Card>
  )
}

function StreakCard({ d, s }) {
  const { t } = useT()
  return (
    <Card id="streak" icon="fire" link="/stats">
      <div className="hw-row">
        <span className="hw-flame"><Flame size={56} lit={d.streak > 0} days={d.streak} /><b>{d.streak}</b></span>
        <div className="hw-split">
          <span><b>{d.streak === 1 ? t('one_day') : t('n_days', { n: d.streak })}</b> {t('in_a_row')}</span>
          <span className="small muted">{t('longest')}: {s.longest === 1 ? t('one_day') : t('n_days', { n: s.longest })}</span>
          <span className="hw-dots" aria-label={t('last_30_days')}>
            {s.days_30.map((on, i) => <i key={i} className={on ? 'on' : ''} />)}
          </span>
        </div>
      </div>
    </Card>
  )
}

function ForecastCard({ f }) {
  const { t, lang } = useT()
  const max = Math.max(1, ...f.map((x) => x.count))
  const total = f.reduce((n, x) => n + x.count, 0)
  return (
    <Card id="forecast" icon="calendar" link="/stats">
      <p className="small muted">{t('forecast_total', { n: total })}</p>
      <div className="forecast hw-forecast">
        {f.map((x, i) => (
          <div key={x.date} className="fc-col" title={`${x.date}: ${x.count}`}>
            <span className="fc-val small">{x.count || ''}</span>
            <div className="fc-bar" style={{ height: `${(x.count / max) * 64}px` }} />
            <span className="fc-day small muted">{i === 0 ? t('today_short') : new Date(x.date + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'narrow' })}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

function RetentionCard({ r }) {
  const { t } = useT()
  const v = r.rate
  return (
    <Card id="retention" icon="repeat" link="/stats">
      <div className="hw-row">
        <Ring value={v || 0}><b>{v == null ? '—' : `${Math.round(v * 100)}%`}</b></Ring>
        <div className="hw-split">
          <span>{v == null ? t('retention_none') : v >= 0.85 ? t('retention_good') : v >= 0.75 ? t('retention_ok') : t('retention_low')}</span>
          <span className="small muted">{t('retention_from', { n: r.n })}</span>
        </div>
      </div>
    </Card>
  )
}

function TimeCard({ tm }) {
  const { t, lang } = useT()
  return (
    <Card id="time" icon="clock" link="/stats">
      <div className="time-tiles">
        <div><b>{formatSeconds(tm.today, lang)}</b><span>{t('today_short')}</span></div>
        <div><b>{formatSeconds(tm.week, lang)}</b><span>{t('this_week')}</span></div>
        <div><b>{formatSeconds(tm.all, lang)}</b><span>{t('all_time')}</span></div>
      </div>
    </Card>
  )
}

function QuizStarsCard({ q }) {
  const { t } = useT()
  return (
    <Card id="quiz_stars" icon="star">
      <div className="hw-row">
        <Ring value={q.stars / Math.max(1, q.possible)}><b>{q.stars}</b><small>★</small></Ring>
        <div className="hw-split">
          <span>{t('stars_of', { n: q.stars, total: q.possible })}</span>
          <span className="small muted">{t('quiz_topics_passed', { n: q.passed, total: q.topics })}</span>
        </div>
      </div>
      {q.courses.length > 1 && (
        <ul className="hw-bars">
          {q.courses.map((c) => (
            <li key={c.id}><Link to={`/courses/${c.id}?tab=quiz`}>{c.icon} {c.title}</Link><span className="hw-bar"><i style={{ width: `${pct(c.stars, c.possible)}%` }} /></span><small>{c.stars}/{c.possible}</small></li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function RankCard({ r }) {
  const { t } = useT()
  const medals = ['🥇', '🥈', '🥉']
  return (
    <Card id="rank" icon="trophy" link={`/courses/${r.course.id}?tab=leaderboard&board=overall`} linkLabel={t('see_board')}>
      <p className="small muted">{r.course.icon} {r.course.title} · {t('this_week')} · {t('board_overall')}</p>
      <div className="hw-row">
        <span className="hw-rank">{r.rank ? `#${r.rank}` : '–'}<small>{r.rank ? t('of_n', { n: r.of }) : r.shared ? '' : t('not_sharing')}</small></span>
        <ol className="hw-top">
          {r.top.map((p) => (
            <li key={p.user_id} className={p.is_me ? 'me' : ''}>
              <span>{medals[p.rank - 1]}</span>
              <Avatar user={{ id: p.user_id, display_name: p.name, avatar: p.avatar }} size={22} />
              <span className="hw-top-name">{p.is_me ? t('you') : p.name}</span>
              <small className="muted">{p.overall} {t('points_short')}</small>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  )
}

function MiniHeatmap({ h }) {
  const { t, lang } = useT()
  const end = new Date(h.today + 'T00:00')
  const start = new Date(end)
  start.setDate(start.getDate() - 7 * 11 - end.getDay())
  const cells = []
  for (let dd = new Date(start); dd <= end; dd.setDate(dd.getDate() + 1)) {
    const iso = new Date(dd.getTime() - dd.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    cells.push({ iso, n: h.days[iso] || 0 })
  }
  const max = Math.max(1, ...cells.map((c) => c.n))
  const level = (n) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const weeks = []
  cells.forEach((c, i) => { (weeks[Math.floor(i / 7)] = weeks[Math.floor(i / 7)] || []).push(c) })
  return (
    <Card id="heatmap" icon="grid" link="/stats">
      <div className="heatmap hw-heatmap" role="img" aria-label={t('activity_heatmap')}>
        {weeks.map((w, i) => (
          <div key={i} className="hm-week">
            {w.map((c) => <span key={c.iso} className={`hm-cell l${level(c.n)}`} title={`${new Date(c.iso + 'T00:00').toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB')}: ${c.n}`} />)}
          </div>
        ))}
      </div>
    </Card>
  )
}

function MasteryCard({ courses }) {
  const { t } = useT()
  const list = courses.filter((c) => c.total > 0).slice(0, 8)
  if (!list.length) return null
  return (
    <Card id="mastery" icon="layers" link="/stats">
      <ul className="hw-bars">
        {list.map((c) => (
          <li key={c.id}>
            <Link to={`/courses/${c.id}`}>{c.icon} {c.title}</Link>
            <span className="hw-bar two"><i style={{ width: `${pct(c.learned, c.total)}%` }} /><b style={{ width: `${pct(c.mature, c.total)}%` }} /></span>
            <small>{pct(c.learned, c.total)}%</small>
          </li>
        ))}
      </ul>
      <p className="small muted hw-legend"><i className="dot dot-cards" /> {t('learned')} · <i className="dot dot-mature" /> {t('mature')}</p>
    </Card>
  )
}
