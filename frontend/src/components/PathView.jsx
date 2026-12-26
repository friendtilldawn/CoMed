import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useT, useToast } from '../context'
import Icon from './Icon'
import { Avatar } from './Social'
import { SkdiChip } from './Skdi'
import { Modal } from './ui'

export const NODE = 68
export const ROW = 128
const HEADER = 72

/** Room above the first bubble, so a tall label beside it (Start, a two-line name, SKDI, stars, score)
 *  never sticks out of the top of the card. Measured after each render; only changes when it has to. */
export function usePathTop(wrapRef, enabled = true) {
  const [top, setTop] = useState(28)
  useLayoutEffect(() => {
    const el = enabled && wrapRef.current?.querySelector('.path-node-wrap .path-text')
    const need = el ? Math.max(28, Math.ceil(el.offsetHeight / 2 - (NODE + LIP) / 2) + 16) : 28
    if (need !== top) setTop(need)
  })
  return top
}
// Bubbles zig-zag centre → right → centre → left, so every connector has a level stretch for its heartbeat.
export const SWAY = [0, 0.62, 0, -0.62]
export const LIP = 6 // the 3D edge under each bubble
// One sinus beat on the flat middle stretch of a connector, read left to right: [t along the run, y offset px,
// Bézier controls]. P and T are rounded waves (curves); the QRS stays sharp, like a real trace.
const BEAT = [
  [0, 0],
  [0.17, 0],
  [0.25, -3.4, [0.2, 0], [0.22, -3.4]], // P wave
  [0.33, 0, [0.28, -3.4], [0.3, 0]],
  [0.41, 0], // PR segment
  [0.455, 2.6], [0.515, -14], [0.575, 6.5], [0.615, 0], // QRS
  [0.665, 0], // ST segment
  [0.775, -4.8, [0.7, 0], [0.735, -4.8]], // T wave: slower up than down
  [0.87, 0, [0.815, -4.8], [0.84, 0]],
  [1, 0],
]

/** The beat between x = L and L + w on baseline y. Going right to left it's drawn backwards, so it still reads left to right. */
function beatPath(L, w, y, backwards, f) {
  const X = (t) => f(L + w * t)
  const Y = (o) => f(y + o)
  let d = ''
  if (!backwards) {
    for (let i = 1; i < BEAT.length; i++) {
      const [t, o, c1, c2] = BEAT[i]
      d += c1 ? ` C${X(c1[0])} ${Y(c1[1])} ${X(c2[0])} ${Y(c2[1])} ${X(t)} ${Y(o)}` : ` L${X(t)} ${Y(o)}`
    }
  } else {
    for (let i = BEAT.length - 1; i > 0; i--) {
      const [, , c1, c2] = BEAT[i]
      const [pt, po] = BEAT[i - 1]
      d += c1 ? ` C${X(c2[0])} ${Y(c2[1])} ${X(c1[0])} ${Y(c1[1])} ${X(pt)} ${Y(po)}` : ` L${X(pt)} ${Y(po)}`
    }
  }
  return d
}
// Progress ring: centred on the bubble *including* its 3D edge, with an even gap all round.
export const RING_R = (NODE + LIP) / 2 + 7
export const RING_BOX = Math.ceil(2 * (RING_R + 3))

function nodeIcon(topic) {
  if (topic.status === 'locked') return 'lock'
  if (topic.status === 'mastered') return 'crown'
  if (topic.status === 'completed') return 'check'
  if (topic.kind === 'physiology') return 'flask'
  if (topic.kind === 'skill') return 'tool'
  return 'pulse'
}

// Down from one bubble, a level run across (with the heartbeat kept upright), then down into the next.
export function connectorPath(x1, y1, x2, y2) {
  const f = (n) => n.toFixed(1)
  const ym = (y1 + y2) / 2
  const dx = x2 - x1
  const s = dx >= 0 ? 1 : -1
  const r = Math.max(0, Math.min(12, Math.abs(dx) / 3, (y2 - y1) / 2 - 2))
  let d = `M${f(x1)} ${f(y1)} L${f(x1)} ${f(ym - r)} Q${f(x1)} ${f(ym)} ${f(x1 + s * r)} ${f(ym)}`
  const a = x1 + s * r
  const run = Math.abs(dx) - 2 * r
  if (run >= 16) {
    const w = Math.min(run, 50)
    const start = a + s * (run - w) / 2 // where the beat begins, in the direction of travel
    const L = s > 0 ? start : start - w
    d += ` L${f(start)} ${f(ym)}` + beatPath(L, w, ym, s < 0, f)
  }
  d += ` L${f(x2 - s * r)} ${f(ym)} Q${f(x2)} ${f(ym)} ${f(x2)} ${f(ym + r)} L${f(x2)} ${f(y2)}`
  return d
}

export default function PathView({ topics, onChanged, canEdit, onLocked, finale, highlightId }) {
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
  const top = usePathTop(wrapRef, !(topics[0]?.unit)) // a section label on top already leaves room
  const layout = useMemo(() => {
    const items = []
    let y = topics[0]?.unit ? 28 : top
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
    if (finale) {
      items.push({ type: 'finale', y: y + 8, x: SWAY[topics.length % SWAY.length] * sway })
      y += ROW + 8
    }
    return { items, height: y }
  }, [topics, sway, !!finale, top])

  const nodes = layout.items.filter((i) => i.type === 'node')
  // Previewing a code-only course: free subtopics open as usual, the rest ask for the code.
  const open = (topic) => (onLocked && !topic.free ? onLocked(topic) : setSel(topic))
  useEffect(() => {
    if (!highlightId) return
    const el = document.querySelector(`.path-node-wrap[data-topic="${highlightId}"]`)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [highlightId, layout.height])
  const fin = layout.items.find((i) => i.type === 'finale')
  const lastNode = nodes[nodes.length - 1]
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
              d={connectorPath(cx + a.x, a.y + NODE + LIP + 4, cx + n.x, n.y - 5)}
              className={`path-trace ${lit ? 'lit' : 'dim'}`}
            />
          )
        })}
        {fin && lastNode && (
          <path d={connectorPath(cx + lastNode.x, lastNode.y + NODE + LIP + 4, cx + fin.x, fin.y - 5)}
            className={`path-trace finale-trace ${finale.ready ? 'lit' : 'dim'}`} />
        )}
      </svg>
      {layout.items.map((item) =>
        item.type === 'finale' ? (
          <div key="finale" className={`path-node-wrap path-finale ${finale.ready ? 'ready' : 'waiting'} ${item.x > 0 ? 'label-left' : 'label-right'}`}
            style={{ top: item.y, left: cx + item.x - NODE / 2 }}>
            <button className="path-node" onClick={finale.onClick} aria-label={finale.label}>
              <span className="path-face"><Icon name={finale.ready ? 'trophy' : 'flag'} size={30} stroke={2.4} /></span>
            </button>
            <button className="path-text" onClick={finale.onClick} tabIndex={-1}
              style={{ width: item.x > 0 ? Math.max(90, Math.min(190, cx + item.x - NODE / 2 - 22)) : Math.max(90, Math.min(190, width - (cx + item.x + NODE / 2) - 22)) }}>
              {finale.ready && finale.bubble && <span className="path-bubble">{finale.bubble}</span>}
              <span className="path-label">{finale.label}</span>
              {finale.stars}
              <span className="path-meta">{finale.meta}</span>
            </button>
          </div>
        ) : item.type === 'unit' ? (
          <div key={`u-${item.y}`} className="path-unit" style={{ top: item.y }}>
            <span>{item.label}</span>
          </div>
        ) : (
          <div
            key={item.topic.id}
            className={`path-node-wrap status-${item.topic.status} kind-${item.topic.kind} ${item.x > 0 ? 'label-left' : 'label-right'} ${item.topic.id === highlightId ? 'just-back' : ''}`}
            data-topic={item.topic.id}
            style={{ top: item.y, left: cx + item.x - NODE / 2 }}
          >
            <button className="path-node" onClick={() => open(item.topic)} aria-label={`${item.topic.name} (${t('status_' + item.topic.status)})${item.topic.free ? ` · ${t('free_tag')}` : ''}`}>
              {item.topic.status === 'in_progress' && (
                <svg className="path-ring" width={RING_BOX} height={RING_BOX} aria-hidden="true"
                  style={{ left: NODE / 2 - RING_BOX / 2, top: (NODE + LIP) / 2 - RING_BOX / 2 }}>
                  <circle cx={RING_BOX / 2} cy={RING_BOX / 2} r={RING_R} />
                  <circle
                    className="path-ring-fill"
                    cx={RING_BOX / 2}
                    cy={RING_BOX / 2}
                    r={RING_R}
                    strokeDasharray={`${2 * Math.PI * RING_R * item.topic.progress} 999`}
                    transform={`rotate(-90 ${RING_BOX / 2} ${RING_BOX / 2})`}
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
              onClick={() => open(item.topic)}
              tabIndex={-1}
              style={{ width: item.x > 0 ? Math.max(90, Math.min(190, cx + item.x - NODE / 2 - 22)) : Math.max(90, Math.min(190, width - (cx + item.x + NODE / 2) - 22)) }}
            >
              {item.topic.id === currentId && <span className="path-bubble">{item.topic.status === 'in_progress' ? t('continue') : t('start')}</span>}
              <span className="path-label">{item.topic.name}</span>
              {(item.topic.free || (canEdit && item.topic.free_preview)) && <span className="free-tag">{t('free_tag')}</span>}
              {item.topic.skdi && <SkdiChip level={item.topic.skdi} className="path-skdi" />}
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

/** Little faces on the bottom corner of a bubble: who is up to this topic. Hover or tap for names. */
export function PeerStack({ peers }) {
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
          <Icon name={nodeIcon(topic)} size={16} /> {t('status_' + topic.status)} <SkdiChip level={topic.skdi} />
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
