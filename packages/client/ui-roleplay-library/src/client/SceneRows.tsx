/**
 * The scene-entry row list: add, edit, reorder, and remove `SceneEntry`
 * records. The character editor uses it for a card's opening scene; it is
 * written against the record and not against the card so the scene panel can
 * use the same list rather than growing a second one.
 */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import { TextField } from './Field.tsx'
import type { Translate } from './slots.ts'
import css from './SceneRows.module.css'

/**
 * The `type` values the tools document. Offered as suggestions, never as a
 * closed list: the tools accept any non-empty string, and narrowing the editor
 * to a dropdown would make a card unable to express a type the model can.
 */
const SUGGESTED_TYPES = ['character', 'location', 'outfit', 'pose', 'prop', 'mood'] as const

/** DOM id associating the suggestion list with every `type` input below. */
const TYPE_SUGGESTION_LIST = 'dsh-roleplay-scene-types'

/**
 * Move one row within a list.
 * @param entries - the current rows.
 * @param from - index of the row to move.
 * @param to - destination index; out-of-range returns the list unchanged.
 * @returns the reordered rows, or the same array when nothing moved.
 */
export function moveRow<T>(entries: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= entries.length || from === to) return [...entries]
  const next = [...entries]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved as T)
  return next
}

/** Render the editable scene-entry rows. */
export function SceneRows({ entries, t, newId, onChange }: {
  entries: readonly SceneEntry[]
  t: Translate
  newId: () => string
  onChange: (entries: SceneEntry[]) => void
}) {
  const patch = (index: number, field: keyof SceneEntry, value: string): void => {
    onChange(entries.map((entry, at) => at === index ? { ...entry, [field]: value } : entry))
  }
  return (
    <section className={css.section}>
      <h3 className={css.title}>{t('scene.title')}</h3>
      <p className={css.hint}>{t('scene.hint')}</p>
      <datalist id={TYPE_SUGGESTION_LIST}>
        {SUGGESTED_TYPES.map(type => <option key={type} value={type} />)}
      </datalist>
      {entries.length === 0
        ? <p className={css.empty}>{t('scene.empty')}</p>
        : (
          <ul className={css.rows}>
            {entries.map((entry, index) => (
              <li className={css.row} key={entry.id}>
                <div className={css.fields}>
                  <TextField
                    label={t('scene.field.type')}
                    value={entry.type}
                    listId={TYPE_SUGGESTION_LIST}
                    onChange={(value) => { patch(index, 'type', value) }}
                  />
                  <TextField
                    label={t('scene.field.name')}
                    value={entry.name}
                    onChange={(value) => { patch(index, 'name', value) }}
                  />
                  <TextField
                    label={t('scene.field.description')}
                    value={entry.description}
                    onChange={(value) => { patch(index, 'description', value) }}
                  />
                </div>
                <div className={css.rowActions}>
                  <Button
                    size="sm"
                    aria-label={t('action.moveUp')}
                    disabled={index === 0}
                    onClick={() => { onChange(moveRow(entries, index, index - 1)) }}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    aria-label={t('action.moveDown')}
                    disabled={index === entries.length - 1}
                    onClick={() => { onChange(moveRow(entries, index, index + 1)) }}
                  >
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    aria-label={t('action.removeRow')}
                    onClick={() => { onChange(entries.filter((_, at) => at !== index)) }}
                  >
                    ✕
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => { onChange([
          ...entries,
          // The Host validates every stored id; the browser only has to supply
          // a distinct string, so the brand is asserted at this one site.
          { id: newId() as SceneEntry['id'], type: 'character', name: '', description: '' },
        ]) }}
      >
        {t('action.addRow')}
      </Button>
    </section>
  )
}
