/**
 * The library's left pane: one row per stored record with its edit,
 * duplicate, and delete actions. Both tabs render through it, so a record
 * row looks and behaves the same whichever table it came from.
 */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from './slots.ts'
import css from './RecordList.module.css'

/** One row's display data, projected by the caller from its own record type. */
export interface RecordRow {
  /** The record id, handed straight back to the row callbacks. */
  id: string
  /** Display name. */
  title: string
  /** Secondary line: the updated time, an entry count, whatever the tab has. */
  subtitle: string
  /** Optional avatar `data:` URI. */
  avatar?: string
}

/** Render the record rows, or the tab's empty-state sentence. */
export function RecordList({ rows, emptyText, t, onEdit, onDuplicate, onDelete, onExport, onPlay, pinned, onTogglePin }: {
  rows: readonly RecordRow[]
  emptyText: string
  t: Translate
  onEdit: (id: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
  /**
   * Start playing one record. Absent for a table whose records are not played
   * on their own, which is what keeps the lorebook tab from offering it.
   */
  onPlay?: (id: string) => void
  /**
   * The pinned ids, when this tab's records can be pinned. Absent for a table
   * with no sidebar surface, which is what keeps the lorebook tab from
   * offering an action that would go nowhere.
   */
  pinned?: readonly string[]
  /** Pin or unpin one record; required exactly when `pinned` is given. */
  onTogglePin?: (id: string) => void
  /**
   * Write one record out. The PNG format is offered only for a row that has
   * an avatar, because a card without one has no image to carry the card and
   * this harness will not invent a portrait for it.
   */
  onExport: (id: string, format: 'json' | 'png') => void
}) {
  if (rows.length === 0) return <p className={css.empty}>{emptyText}</p>
  return (
    <ul className={css.list}>
      {rows.map(row => (
        <li className={css.row} key={row.id}>
          {row.avatar !== undefined && row.avatar.length > 0 && (
            <img className={css.avatar} src={row.avatar} alt="" />
          )}
          <button className={css.identity} type="button" onClick={() => { onEdit(row.id) }}>
            <span className={css.title}>{row.title}</span>
            <span className={css.subtitle}>{row.subtitle}</span>
          </button>
          <div className={css.actions}>
            {onPlay !== undefined && (
              <Button size="sm" variant="primary" onClick={() => { onPlay(row.id) }}>
                {t('action.play')}
              </Button>
            )}
            {pinned !== undefined && onTogglePin !== undefined && (
              <Button size="sm" onClick={() => { onTogglePin(row.id) }}>
                {t(pinned.includes(row.id) ? 'action.unpin' : 'action.pin')}
              </Button>
            )}
            <Button size="sm" onClick={() => { onDuplicate(row.id) }}>{t('action.duplicate')}</Button>
            <Button size="sm" onClick={() => { onExport(row.id, 'json') }}>{t('action.exportJson')}</Button>
            {row.avatar !== undefined && row.avatar.length > 0 && (
              <Button size="sm" onClick={() => { onExport(row.id, 'png') }}>{t('action.exportPng')}</Button>
            )}
            <Button size="sm" onClick={() => { onDelete(row.id) }}>{t('action.delete')}</Button>
          </div>
        </li>
      ))}
    </ul>
  )
}
