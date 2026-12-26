import { useState } from 'react'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import SortableList from './SortableList'
import { ErrorBox, Spinner } from './ui'

/**
 * The order of Featured and Community courses in Discover. Admins and site editors only;
 * each person orders their own Joined section instead.
 */
export default function CourseOrder({ onDone }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const disc = useLoad(() => api.get('/api/courses/discover'), [])
  const [featured, setFeatured] = useState(null)
  const [community, setCommunity] = useState(null)
  const [mode, setModeState] = useState(null)
  if (disc.error) return <ErrorBox error={disc.error} onRetry={disc.reload} />
  if (!disc.data) return <Spinner />
  const f = featured || disc.data.featured
  const c = community || disc.data.community
  const m = mode || disc.data.community_order || 'popular'
  const popular = [...c].sort((a, b) => b.members_count - a.members_count)

  const row = (x) => (
    <div className="course-sort-row grow">
      <span className="course-icon small-icon">{x.icon}</span>
      <div className="admin-course-body">
        <b>{x.title}</b>
        <span className="small muted">{x.members_count} {t('members_lc')} · {x.cards_count} {t('cards')}</span>
      </div>
    </div>
  )
  const saveFeatured = async (l) => {
    const before = f
    setFeatured(l)
    try { await api.put('/api/admin/featured-order', { ids: l.map((x) => x.id) }) } catch (e) { setFeatured(before); toast(errorText(e), 'error') }
  }
  const saveCommunity = async (l) => {
    const before = c
    setCommunity(l)
    try {
      await api.put('/api/admin/community-order', { ids: l.map((x) => x.id) })
      setModeState('manual')
    } catch (e) { setCommunity(before); toast(errorText(e), 'error') }
  }
  const setMode = async (next) => {
    if (next === m) return
    if (next === 'manual') return saveCommunity(popular)
    try {
      await api.put('/api/admin/community-order', { mode: 'popular' })
      setModeState('popular')
    } catch (e) { toast(errorText(e), 'error') }
  }
  return (
    <div className="stack course-order">
      <div className="section-actions">
        <button className="btn btn-primary" onClick={onDone}><Icon name="check" size={18} /> {t('done')}</button>
      </div>
      <p className="small muted">{t('adm_order_hint')}</p>
      <section className="stack">
        <h3 className="section-title"><Icon name="star" size={18} /> {t('featured_courses')}</h3>
        {f.length === 0 ? <p className="small muted">{t('no_featured')}</p> : (
          <SortableList items={f} onReorder={saveFeatured} className="manage-list" label={t('featured_courses')} renderItem={row} />
        )}
      </section>
      <section className="stack">
        <h3 className="section-title"><Icon name="users" size={18} /> {t('community_courses')}</h3>
        <div className="segmented" role="radiogroup" aria-label={t('community_courses')}>
          {['popular', 'manual'].map((k) => (
            <button key={k} type="button" role="radio" aria-checked={m === k} className={m === k ? 'on' : ''} onClick={() => setMode(k)}>{t('order_' + k)}</button>
          ))}
        </div>
        {c.length === 0 ? <p className="small muted">{t('no_community')}</p> : m === 'manual' ? (
          <SortableList items={c} onReorder={saveCommunity} className="manage-list" label={t('community_courses')} renderItem={row} />
        ) : (
          <>
            <p className="small muted">{t('order_popular_hint')}</p>
            <ul className="manage-list">{popular.map((x) => <li key={x.id}>{row(x)}</li>)}</ul>
          </>
        )}
      </section>
    </div>
  )
}
