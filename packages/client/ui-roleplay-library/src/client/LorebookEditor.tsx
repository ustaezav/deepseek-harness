/**
 * The lorebook form: the book's own fields plus its entry rows. An entry is
 * keywords, the text they inject, whether it participates at all, and the
 * order several matched entries take.
 */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Lorebook, LorebookEntry } from '@deepseek-ai/dsh-roleplay-character/types'
import { ListField, TextAreaField, TextField } from './Field.tsx'
import { moveRow } from './SceneRows.tsx'
import type { Translate } from './slots.ts'
import css from './Editor.module.css'

/**
 * Whether a draft may be committed. The Host refuses a nameless lorebook, so
 * the editor refuses it first.
 * @param draft - the lorebook being edited.
 * @returns true when the draft can be saved.
 */
export function isSavableLorebook(draft: Lorebook): boolean {
  return draft.name.trim().length > 0
}

/** Render the lorebook editor over one draft. */
export function LorebookEditor({ draft, t, newId, saving, onPatch, onSave, onCancel }: {
  draft: Lorebook
  t: Translate
  newId: () => string
  saving: boolean
  onPatch: (patch: Partial<Lorebook>) => void
  onSave: () => void
  onCancel: () => void
}) {
  const patchEntry = (index: number, patch: Partial<LorebookEntry>): void => {
    onPatch({
      entries: draft.entries.map((entry, at) => at === index ? { ...entry, ...patch } : entry),
    })
  }
  return (
    <form
      className={css.editor}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <TextField
        label={t('lorebook.field.name')}
        value={draft.name}
        onChange={(name) => { onPatch({ name }) }}
      />
      <TextAreaField
        label={t('lorebook.field.description')}
        value={draft.description}
        onChange={(description) => { onPatch({ description }) }}
      />

      <section className={css.entries}>
        <h3 className={css.entriesTitle}>{t('lorebook.entries.title')}</h3>
        {draft.entries.length === 0
          ? <p className={css.entriesEmpty}>{t('lorebook.entries.empty')}</p>
          : (
            <ul className={css.entryRows}>
              {draft.entries.map((entry, index) => (
                <li className={css.entryRow} key={entry.id}>
                  <ListField
                    label={t('lorebook.field.keys')}
                    value={entry.keys}
                    hint={t('lorebook.hint.keys')}
                    onChange={(keys) => { patchEntry(index, { keys }) }}
                  />
                  <TextAreaField
                    label={t('lorebook.field.content')}
                    value={entry.content}
                    onChange={(content) => { patchEntry(index, { content }) }}
                  />
                  <div className={css.entryControls}>
                    <label className={css.toggle}>
                      <input
                        type="checkbox"
                        checked={entry.enabled}
                        onChange={(event) => { patchEntry(index, { enabled: event.target.checked }) }}
                      />
                      {t('lorebook.field.enabled')}
                    </label>
                    <Button
                      size="sm"
                      aria-label={t('action.moveUp')}
                      disabled={index === 0}
                      onClick={() => { onPatch({ entries: moveRow(draft.entries, index, index - 1) }) }}
                    >
                      ↑
                    </Button>
                    <Button
                      size="sm"
                      aria-label={t('action.moveDown')}
                      disabled={index === draft.entries.length - 1}
                      onClick={() => { onPatch({ entries: moveRow(draft.entries, index, index + 1) }) }}
                    >
                      ↓
                    </Button>
                    <Button
                      size="sm"
                      aria-label={t('action.removeRow')}
                      onClick={() => { onPatch({
                        entries: draft.entries.filter((_, at) => at !== index),
                      }) }}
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
          onClick={() => { onPatch({
            entries: [
              ...draft.entries,
              // The Host validates every stored id; the browser only has to
              // supply a distinct string, so the brand is asserted here.
              {
                id: newId() as LorebookEntry['id'],
                keys: [],
                content: '',
                enabled: true,
                // Appending at the end of the current order keeps a new entry
                // last until someone deliberately moves it.
                insertionOrder: draft.entries.length,
                extensions: {},
              },
            ],
          }) }}
        >
          {t('action.addRow')}
        </Button>
      </section>

      <div className={css.actions}>
        <Button variant="ghost" onClick={onCancel}>{t('action.cancel')}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={saving || !isSavableLorebook(draft)}
        >
          {t('action.save')}
        </Button>
      </div>
    </form>
  )
}
