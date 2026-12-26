import { useState } from 'react'
import { api } from '../api'
import { useLoad, useT, useToast } from '../context'
import Icon from './Icon'
import SortableList from './SortableList'
import { ConfirmButton, ErrorBox, Spinner } from './ui'

/**
 * The order of Featured and Community courses in Discover. Admins and site editors only;
 * each person orders their own Joined section instead.
 */
export default function CourseOrder({ onDone }) {
  const { t, lang, errorText } = useT()
  const toast = useToast()
  const disc = useLoad(() => api.get('/api/courses/discover'), [])
  const admin = useLoad(() => api.get('/api/admin/course-categories'), [])
  const [cats, setCats] = useState(null)
  const [featured, setFeatured] = useState(null)
  const [community, setCommunity] = useState(null)
  const [mode, setModeState] = useState(null)
  if (disc.error) return <ErrorBox error={disc.error} onRetry={disc.reload} />
  if (admin.error) return <ErrorBox error={admin.error} onRetry={admin.reload} />
  if (!disc.data || !admin.data) return <Spinner />
  const f = featured || disc.data.featured
  const cl = cats || admin.data.categories
  const catName = (g) => (lang === 'en' ? g.name_en : g.name_id)
  const assign = async (x, catId) => {
    const before = f
    setFeatured(f.map((y) => (y.id === x.id ? { ...y, category_id: catId } : y)))
    try {
      const r = await api.put('/api/admin/course-categories/assign', { course_id: x.id, category_id: catId })
      setCats(r.categories)
    } catch (e) { setFeatured(before); toast(errorText(e), 'error') }
  }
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
  const featuredRow = (x) => (
    <div className="course-sort-row grow">
      {row(x)}
      {cl.length > 0 && (
        <select className="cat-select" value={x.category_id || ''} aria-label={t('fcat_of', { name: x.title })}
          onChange={(e) => assign(x, e.target.value ? Number(e.target.value) : null)} onPointerDown={(e) => e.stopPropagation()}>
          <option value="">{t('fcat_none')}</option>
          {cl.map((g) => <option key={g.id} value={g.id}>{catName(g)}</option>)}
        </select>
      )}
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
      <FeaturedCategories cats={cl} onChange={setCats} />
      <section className="stack">
        <h3 className="section-title"><Icon name="star" size={18} /> {t('featured_courses')}</h3>
        {cl.length > 0 && <p className="small muted">{t('fcat_assign_hint')}</p>}
        {f.length === 0 ? <p className="small muted">{t('no_featured')}</p> : (
          <SortableList items={f} onReorder={saveFeatured} className="manage-list" label={t('featured_courses')} renderItem={featuredRow} />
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

/** Categories that group Featured courses in Discover (Preclinical, Clinical…): names in both languages, in order. */
function FeaturedCategories({ cats, onChange }) {
  const { t, errorText } = useT()
  const toast = useToast()
  const [nid, setNid] = useState('')
  const [nen, setNen] = useState('')
  const call = async (fn) => {
    try {
      const r = await fn()
      if (r?.categories) onChange(r.categories)
      return true
    } catch (e) {
      toast(errorText(e), 'error')
      return false
    }
  }
  const add = async (e) => {
    e.preventDefault()
    if (!nid.trim() && !nen.trim()) return
    if (await call(() => api.post('/api/admin/course-categories', { name_id: nid, name_en: nen }))) { setNid(''); setNen('') }
  }
  const rename = (g, field, value) => {
    if (value.trim() === g[field] || !value.trim()) return
    call(() => api.patch(`/api/admin/course-categories/${g.id}`, { [field]: value }))
  }
  const reorder = (l) => {
    onChange(l)
    call(() => api.put('/api/admin/course-categories/order', { ids: l.map((g) => g.id) }))
  }
  return (
    <section className="stack cat-manager">
      <h3 className="section-title"><Icon name="layers" size={18} /> {t('fcat_title')}</h3>
      <p className="small muted">{t('fcat_hint')}</p>
      {cats.length > 0 && (
        <SortableList items={cats} onReorder={reorder} className="manage-list" label={t('fcat_title')}
          renderItem={(g) => (
            <div className="cat-row grow">
              <input key={`id${g.id}${g.name_id}`} defaultValue={g.name_id} maxLength={40} aria-label={t('fcat_name_id')} placeholder={t('fcat_name_id')}
                onBlur={(e) => rename(g, 'name_id', e.target.value)} onPointerDown={(e) => e.stopPropagation()} />
              <input key={`en${g.id}${g.name_en}`} defaultValue={g.name_en} maxLength={40} aria-label={t('fcat_name_en')} placeholder={t('fcat_name_en')}
                onBlur={(e) => rename(g, 'name_en', e.target.value)} onPointerDown={(e) => e.stopPropagation()} />
              <span className="small muted cat-count">{t('n_courses', { n: g.courses || 0 })}</span>
              <ConfirmButton className="icon-btn btn-danger" confirmText={t('fcat_delete_confirm')}
                onConfirm={() => call(() => api.del(`/api/admin/course-categories/${g.id}`))}><Icon name="trash" size={17} /></ConfirmButton>
            </div>
          )} />
      )}
      <form className="cat-add" onSubmit={add}>
        <input value={nid} onChange={(e) => setNid(e.target.value)} maxLength={40} placeholder={t('fcat_name_id_ph')} aria-label={t('fcat_name_id')} />
        <input value={nen} onChange={(e) => setNen(e.target.value)} maxLength={40} placeholder={t('fcat_name_en_ph')} aria-label={t('fcat_name_en')} />
        <button className="btn btn-ghost" disabled={!nid.trim() && !nen.trim()}><Icon name="plus" size={16} /> {t('fcat_add')}</button>
      </form>
    </section>
  )
}
