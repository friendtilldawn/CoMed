import { useT } from '../context'
import Icon from './Icon'
import NotesPanel from './NotesPanel'
import { ResourceList, VideoList } from './Resources'

export const shared = (items) => (items || []).filter((x) => !x.private_to)
export const mine = (items) => (items || []).filter((x) => x.private_to)

/** Your own notes, files or videos in this course/topic/subtopic. Nobody else sees them. */
export function MineBox({ kind, items, scope, onChanged, showContext = false }) {
  const { t } = useT()
  return (
    <section className="mine-box">
      <h3 className="mine-head"><Icon name="lock" size={16} /> {t('mine_title')}</h3>
      <p className="small muted">{t('mine_hint_' + kind)}</p>
      {kind === 'notes' ? <NotesPanel notes={items} scope={scope} mine />
        : kind === 'guidelines' ? <ResourceList items={items} scope={scope} canEdit onChanged={onChanged} showContext={showContext} mine />
          : <VideoList items={items} scope={scope} canEdit onChanged={onChanged} showContext={showContext} mine />}
    </section>
  )
}
