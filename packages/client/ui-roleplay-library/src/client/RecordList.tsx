/**
 * The lorebook tab's list: one row per stored book.
 *
 * Lorebooks carry no portrait, so there is nothing for a gallery tile to
 * show and a row is the honest form. Characters use {@link CardGrid} instead.
 */
import { useState } from 'react'
import clsx from 'clsx'
import { RecordActions } from './RecordActions.tsx'
import type { RecordActions as Verbs, RecordRow } from './records.ts'
import type { Translate } from './slots.ts'
import css from './RecordList.module.css'

/**
 * Render the record rows, or the tab's empty-state sentence.
 * @param props.rows - the records to show, already filtered by any search.
 * @param props.selectedId - the record the editor is holding, or null.
 * @returns the list.
 */
export function RecordList({ rows, emptyText, selectedId, t, verbs }: {
  rows: readonly RecordRow[]
  emptyText: string
  selectedId: string | null
  t: Translate
  verbs: Verbs
}) {
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  if (rows.length === 0) return <p className={css.empty}>{emptyText}</p>
  return (
    <ul className={css.list}>
      {rows.map(row => (
        <li className={clsx(css.row, row.id === selectedId && css.selected)} key={row.id}>
          <button
            className={css.identity}
            type="button"
            aria-label={t('action.edit.record', { name: row.title })}
            onClick={() => { verbs.onEdit(row.id) }}
          >
            <span className={css.title}>{row.title}</span>
            <span className={css.subtitle}>{row.subtitle}</span>
          </button>
          <RecordActions
            row={row}
            t={t}
            verbs={verbs}
            open={openMenu === row.id}
            onOpenChange={(next) => { setOpenMenu(next ? row.id : null) }}
          />
        </li>
      ))}
    </ul>
  )
}
