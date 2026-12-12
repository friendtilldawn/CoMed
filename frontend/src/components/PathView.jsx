import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Avatar } from './Social'
import { Modal } from './ui'

const NODE = 68
const ROW = 128
const HEADER = 72
const SWAY = [0, 0.55, 0.85, 0.55, 0, -0.55, -0.85, -0.55]
// ECG-like waveform drawn along each connector: [t along segment, perpendicular offset px]
const WAVE = [
  [0, 0], [0.26, 0], [0.31, -4], [0.36, 0], [0.43, 0], [0.46, 4], [0.5, -20], [0.54, 9], [0.57, 0],
  [0.67, 0], [0.74, -6], [0.81, 0], [1, 0],
]

function nodeIcon(topic) {
  if (topic.status === 'locked') return 'lock'
  if (topic.status === 'mastered') return 'crown'
  if (topic.status === 'completed') return 'check'
  if (topic.kind === 'physiology') return 'flask'
  if (topic.kind === 'skill') return 'tool'
  return 'pulse'
}

function wavePath(x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  return WAVE.map(([t, a], i) => `${i ? 'L' : 'M'}${(x1 + dx * t + nx * a).toFixed(1)} ${(y1 + dy * t + ny * a).toFixed(1)}`).join(' ')
}

export default function PathView({ topics, onChanged, canEdit }) {
  const { t } = useT()
  const nav = useNavigate()
  const wrapRef = useRef(null)
  const [width, setWidth] = useState(360)
  const [sel, setSel] = useState(null)

  useEffect(() => {
    if (!wrapRef.current) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(wrapRef.current)
    return () => ro.disconnect()
  }, [])

  const sway = Math.min(110, Math.max(60, width / 2 - 90))
  const layout = useMemo(() => {
    const items = []
    let y = 28
    let unit = null
    topics.forEach((topic, i) => {
      if ((topic.unit || '') !== unit) {
        unit = topic.unit || ''
        if (unit) {
          items.push({ type: 'unit', y, label: unit })
          y += HEADER
        }
      }
      items.push({ type: 'node', y, topic, x: SWAY[i % SWAY.length] * sway })
      y += ROW
    })
    return { items, height: y }
  }, [topics, sway])

  const nodes = layout.items.filter((i) => i.type === 'node')
  const currentId = (topics.find((x) => x.unlocked && (x.status === 'in_progress' || x.status === 'available') && x.stats.total > 0) || {}).id
  const cx = width / 2

  return (
    <div className="path" ref={wrapRef} style={{ height: layout.height }}>
      <svg className="path-svg" width={width} height={layout.height} aria-hidden="true">
        {nodes.slice(1).map((n, i) => {
          const a = nodes[i]
          const lit = n.topic.unlocked
          return (
            <path
              key={n.topic.id}
              d={wavePath(cx + a.x, a.y + NODE + 8, cx + n.x, n.y - 8)}
              className={`path-trace ${lit ? 'lit' : 'dim'}`}
            />
          )
        })}
      </svg>
      {layout.items.map((item) =>
        item.type === 'unit' ? (
          <div key={`u-${item.y}`} className="path-unit" style={{ top: item.y }}>
            <span>{item.label}</span>
          </div>
        ) : (
          <div
            key={item.topic.id}
            className={`path-node-wrap status-${item.topic.status} kind-${item.topic.kind} ${item.x > 0 ? 'label-left' : 'label-right'}`}
            style={{ top: item.y, left: cx + item.x - NODE / 2 }}
          >
            <button className="path-node" onClick={() => setSel(item.topic)} aria-label={`${item.topic.name} (${t('status_' + item.topic.status)})`}>
              {item.topic.status === 'in_progress' && (
                <svg className="path-ring" width={NODE + 16} height={NODE + 16} aria-hidden="true">
                  <circle cx={(NODE + 16) / 2} cy={(NODE + 16) / 2} r={(NODE + 10) / 2} />
                  <circle
                    className="path-ring-fill"
                    cx={(NODE + 16) / 2}
                    cy={(NODE + 16) / 2}
                    r={(NODE + 10) / 2}
                    strokeDasharray={`${Math.PI * (NODE + 10) * item.topic.progress} 999`}
                    transform={`rotate(-90 ${(NODE + 16) / 2} ${(NODE + 16) / 2})`}
                  />
                </svg>
              )}
              <span className="path-face">
                <Icon name={nodeIcon(item.topic)} size={28} stroke={2.4} />
              </span>
            </button>
            {item.topic.peers?.length > 0 && <PeerStack peers={item.topic.peers} />}
            <button
              className="path-text"
              onClick={() => setSel(item.topic)}
              tabIndex={-1}
              style={{ width: item.x > 0 ? Math.max(90, Math.min(190, cx + item.x - NODE / 2 - 22)) : Math.max(90, Math.min(190, width - (cx + item.x + NODE / 2) - 22)) }}
            >
              {item.topic.id === currentId && <span className="path-bubble">{item.topic.status === 'in_progress' ? t('continue') : t('start')}</span>}
              <span className="path-label">{item.topic.name}</span>
              {item.topic.stats.total > 0 && (
                <span className="path-meta">
                  {item.topic.stats.learned}/{item.topic.stats.total} {t('cards')}
                  {item.topic.stats.due > 0 && <b className="due-dot"> · {item.topic.stats.due} {t('due_short')}</b>}
                </span>
              )}
            </button>
          </div>
        ),
      )}
      <TopicSheet topic={sel} onClose={() => setSel(null)} onChanged={onChanged} nav={nav} canEdit={canEdit} />
    </div>
  )
}

function peerSentence(peers, t) {
  const names = peers.map((p) => p.display_name)
  if (names.length === 1) return t('peers_here_1', { a: names[0] })
  if (names.length === 2) return t('peers_here_2', { a: names[0], b: names[1] })
  return t('peers_here_n', { a: names[0], b: names[1], n: names.length - 2 })
}

/** Little faces on the corner of a bubble: who is up to this topic. Hover or tap for names. */
function PeerStack({ peers }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  const shown = peers.slice(0, 3)
  const extra = peers.length - shown.length
  return (
    <div className={`peer-stack ${open ? 'open' : ''}`} ref={ref}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)} onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}>
      <button className="peer-faces" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }} aria-label={peerSentence(peers, t)} aria-expanded={open}>
        {shown.map((p) => <Avatar key={p.id} user={p} size={24} />)}
        {extra > 0 && <span className="peer-more">+{extra}</span>}
      </button>
      {open && (
        <div className="peer-pop" role="tooltip">
          <p className="peer-pop-title">{t('peers_title')}</p>
          <ul>
            {peers.slice(0, 12).map((p) => (
              <li key={p.id}>
                <Link to={`/people/${p.id}`}><Avatar user={p} size={26} status={p.status} /> <span>{p.display_name}</span>{p.friend && <Icon name="users" size={12} className="friend-mark" />}</Link>
              </li>
            ))}
          </ul>
          {peers.length > 12 && <p className="small muted">{t('and_n_more', { n: peers.length - 12 })}</p>}
        </div>
      )}
    </div>
  )
}

function TopicSheet({ topic, onClose, onChanged, nav, canEdit }) {
  const { t } = useT()
  const toast = useToast()
  if (!topic) return null
  const st = topic.stats
  const locked = topic.status === 'locked'

  const unlock = async () => {
    await api.post(`/api/topics/${topic.id}/unlock`)
    toast(t('topic_unlocked'))
    onClose()
    onChanged?.()
  }

  return (
    <Modal open={!!topic} onClose={onClose} title={topic.name}>
      <div className="sheet">
        <p className={`sheet-status status-text-${topic.status}`}>
          <Icon name={nodeIcon(topic)} size={16} /> {t('status_' + topic.status)}
        </p>
        {topic.peers?.length > 0 && (
          <p className="sheet-peers">
            <span className="peer-faces">{topic.peers.slice(0, 4).map((p) => <Avatar key={p.id} user={p} size={24} />)}</span>
            <span className="small">{peerSentence(topic.peers, t)}</span>
          </p>
        )}
        {st.total > 0 ? (
          <div className="sheet-stats">
            <div><b>{st.new}</b><span>{t('new_cards')}</span></div>
            <div><b>{st.learned}</b><span>{t('learned')}</span></div>
            <div><b>{st.due}</b><span>{t('due')}</span></div>
            <div><b>{st.mature}</b><span>{t('mature')}</span></div>
          </div>
        ) : (
          <p className="muted">{t('topic_no_cards')}</p>
        )}
        {locked ? (
          <>
            <p className="muted">{t('locked_explainer')}</p>
            <div className="sheet-actions">
              <button className="btn btn-primary" onClick={unlock}>
                <Icon name="lock" size={18} /> {t('unlock_anyway')}
              </button>
              {canEdit && (
                <button className="btn btn-ghost" onClick={() => nav(`/topics/${topic.id}`)}>
                  {t('open_topic')}
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="sheet-actions">
            {st.new > 0 && (
              <button className="btn btn-primary" onClick={() => nav(`/study/learn?topic_id=${topic.id}`)}>
                <Icon name="book" size={18} /> {t('learn_new', { n: st.new })}
              </button>
            )}
            {st.due > 0 && (
              <button className="btn btn-amber" onClick={() => nav(`/study/review?topic_id=${topic.id}`)}>
                <Icon name="repeat" size={18} /> {t('review_n', { n: st.due })}
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => nav(`/topics/${topic.id}`)}>
              {t('open_topic')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
