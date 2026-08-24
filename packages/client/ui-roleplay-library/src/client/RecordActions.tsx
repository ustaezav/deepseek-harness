/**
 * The actions one record offers, as a Play button and an overflow menu.
 *
 * Every action used to be its own button on the row, which put six controls on
 * a record and pushed a destructive one into the same rank as duplicate. Play
 * is the only thing a person does often enough to deserve a permanent control;
 * the rest live behind the overflow, where Delete can be a danger row instead
 * of a sixth identical button.
 *
 * The menu portals because both surfaces that use it scroll inside themselves,
 * and an in-place list would be cropped by that.
 */
import {
  IconCopyOutline16, IconDownloadOutline16, IconEditOutline16, IconEllipsisOutline16,
  IconPlayOutline16, IconTrashOutline16, Menu,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { RecordActions as Verbs, RecordRow } from './records.ts'
import { hasAvatar } from './records.ts'
import type { Translate } from './slots.ts'
import css from './RecordActions.module.css'

/**
 * Render the Play control and overflow trigger for one record.
 * @param props.row - the record these actions address.
 * @param props.open - whether this row's overflow list is showing; the owner
 * holds it so only one row's menu is ever open.
 * @returns the action cluster.
 */
export function RecordActions({ row, t, open, onOpenChange, verbs }: {
  row: RecordRow
  t: Translate
  open: boolean
  onOpenChange: (open: boolean) => void
  verbs: Verbs
}) {
  const { onEdit, onDuplicate, onDelete, onExport, onPlay, pinned, onTogglePin } = verbs
  const items: MenuEntry[] = [
    { id: 'edit', label: t('action.edit'), icon: <IconEditOutline16 /> },
    { id: 'duplicate', label: t('action.duplicate'), icon: <IconCopyOutline16 /> },
    ...pinned === undefined
      ? []
      : [{ id: 'pin', label: t(pinned.includes(row.id) ? 'action.unpin' : 'action.pin') }],
    { type: 'separator', id: 'export-sep' },
    { id: 'exportJson', label: t('action.exportJson'), icon: <IconDownloadOutline16 /> },
    ...hasAvatar(row) ? [{ id: 'exportPng', label: t('action.exportPng') }] : [],
    { type: 'separator', id: 'delete-sep' },
    { id: 'delete', label: t('action.delete'), icon: <IconTrashOutline16 />, danger: true },
  ]
  return (
    <div className={css.actions}>
      {onPlay !== undefined && (
        <button
          type="button"
          className={css.play}
          onClick={() => { onPlay(row.id) }}
        >
          <IconPlayOutline16 />
          {t('action.play')}
        </button>
      )}
      <Menu
        open={open}
        items={items}
        align="end"
        portal
        onClose={() => { onOpenChange(false) }}
        onSelect={(id) => {
          onOpenChange(false)
          if (id === 'edit') onEdit(row.id)
          else if (id === 'duplicate') onDuplicate(row.id)
          else if (id === 'pin') onTogglePin?.(row.id)
          else if (id === 'exportJson') onExport(row.id, 'json')
          else if (id === 'exportPng') onExport(row.id, 'png')
          else if (id === 'delete') onDelete(row.id)
        }}
        anchor={(
          <button
            type="button"
            className={css.more}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('action.more', { name: row.title })}
            onClick={() => { onOpenChange(!open) }}
          >
            <IconEllipsisOutline16 />
          </button>
        )}
      />
    </div>
  )
}
