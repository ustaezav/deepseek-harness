/**
 * The character tab's gallery: one portrait tile per card.
 *
 * A character card carries a portrait its author drew, and the list this
 * replaced showed it at 32px beside six buttons. A card library is the one
 * surface in this app whose records are pictures, so the picture is what the
 * tile is; the name, the age, and the actions sit under it.
 *
 * Tiles are a grid rather than a list because a person browsing for someone to
 * play recognises the face before they read the name.
 */
import { useState } from 'react'
import clsx from 'clsx'
import { RecordActions } from './RecordActions.tsx'
import type { RecordActions as Verbs, RecordRow } from './records.ts'
import { hasAvatar, initialOf } from './records.ts'
import type { Translate } from './slots.ts'
import css from './CardGrid.module.css'

/**
 * Render the character tiles, or the tab's empty-state sentence.
 * @param props.rows - the cards to show, already filtered by any search.
 * @param props.selectedId - the card the editor is holding, or null.
 * @returns the gallery.
 */
export function CardGrid({ rows, emptyText, selectedId, t, verbs }: {
  rows: readonly RecordRow[]
  emptyText: string
  selectedId: string | null
  t: Translate
  verbs: Verbs
}) {
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  if (rows.length === 0) return <p className={css.empty}>{emptyText}</p>
  return (
    <ul className={css.grid}>
      {rows.map(row => (
        <li
          className={clsx(css.tile, row.id === selectedId && css.selected)}
          key={row.id}
        >
          <button
            type="button"
            className={css.identity}
            aria-label={t('action.edit.record', { name: row.title })}
            onClick={() => { verbs.onEdit(row.id) }}
          >
            <span className={css.portrait}>
              {hasAvatar(row)
                ? <img className={css.image} src={row.avatar} alt="" />
                : <span className={css.initial} aria-hidden="true">{initialOf(row.title)}</span>}
              {verbs.pinned?.includes(row.id) === true && (
                <span className={css.pin} role="img" aria-label={t('state.pinned')} />
              )}
            </span>
            <span className={css.meta}>
              <span className={css.title} title={row.title}>{row.title}</span>
              <span className={css.subtitle}>{row.subtitle}</span>
            </span>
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
