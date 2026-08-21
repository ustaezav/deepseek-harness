/**
 * The character-card form: every field of the stored record, the opening-scene
 * rows, and a read-only view of whatever an import carried in `extensions`.
 * A draft is edited in the store and committed in one write, so a half-typed
 * card never reaches storage.
 */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { CharacterCardInput } from '@deepseek-ai/dsh-roleplay-character/types'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import type { CharacterMemory } from '@deepseek-ai/dsh-roleplay-character/types'
import { ListField, TextAreaField, TextField } from './Field.tsx'
import { MemorySection } from './MemorySection.tsx'
import { SceneRows } from './SceneRows.tsx'
import type { MemoryCeilings, Translate } from './slots.ts'
import css from './Editor.module.css'

/** The three memory verbs the editor's memory section drives. */
export interface CharacterEditorMemories {
  /** Every memory this character owns, oldest first. */
  listMemories: (characterId: string) => Promise<CharacterMemory[]>
  /** Delete one memory permanently. */
  deleteMemory: (id: string) => Promise<void>
  /** The configured injection ceilings. */
  memoryCeilings: () => Promise<MemoryCeilings>
}

/**
 * Whether a draft may be committed. The Host refuses a nameless card, so the
 * editor refuses it first rather than turning a predictable rejection into an
 * error message.
 * @param draft - the card being edited.
 * @returns true when the draft can be saved.
 */
export function isSavableCharacter(draft: CharacterCardInput): boolean {
  return draft.name.trim().length > 0
}

/** Render the character-card editor over one draft. */
export function CharacterEditor({
  draft, t, newId, saving, onPatch, onSave, onCancel, memories,
}: {
  draft: CharacterCardInput
  t: Translate
  newId: () => string
  saving: boolean
  onPatch: (patch: Partial<CharacterCardInput>) => void
  onSave: () => void
  onCancel: () => void
  memories: CharacterEditorMemories
}) {
  const extensionKeys = Object.keys(draft.extensions)
  return (
    <form
      className={css.editor}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <TextField
        label={t('character.field.name')}
        value={draft.name}
        onChange={(name) => { onPatch({ name }) }}
      />
      <TextAreaField
        label={t('character.field.description')}
        value={draft.description}
        rows={5}
        onChange={(description) => { onPatch({ description }) }}
      />
      <TextAreaField
        label={t('character.field.personality')}
        value={draft.personality}
        onChange={(personality) => { onPatch({ personality }) }}
      />
      <TextAreaField
        label={t('character.field.scenario')}
        value={draft.scenario}
        onChange={(scenario) => { onPatch({ scenario }) }}
      />
      <TextAreaField
        label={t('character.field.first_mes')}
        value={draft.first_mes}
        onChange={(first_mes) => { onPatch({ first_mes }) }}
      />
      <TextAreaField
        label={t('character.field.mes_example')}
        value={draft.mes_example}
        onChange={(mes_example) => { onPatch({ mes_example }) }}
      />
      <TextAreaField
        label={t('character.field.system_prompt')}
        value={draft.system_prompt ?? ''}
        hint={t('character.hint.system_prompt')}
        onChange={(value) => { onPatch({ system_prompt: value }) }}
      />
      <TextAreaField
        label={t('character.field.post_history_instructions')}
        value={draft.post_history_instructions ?? ''}
        onChange={(value) => { onPatch({ post_history_instructions: value }) }}
      />
      <ListField
        label={t('character.field.alternate_greetings')}
        value={draft.alternate_greetings}
        onChange={(alternate_greetings) => { onPatch({ alternate_greetings }) }}
      />
      <ListField
        label={t('character.field.tags')}
        value={draft.tags}
        hint={t('character.hint.tags')}
        onChange={(tags) => { onPatch({ tags }) }}
      />
      <div className={css.pair}>
        <TextField
          label={t('character.field.creator')}
          value={draft.creator}
          onChange={(creator) => { onPatch({ creator }) }}
        />
        <TextField
          label={t('character.field.character_version')}
          value={draft.character_version}
          onChange={(character_version) => { onPatch({ character_version }) }}
        />
      </div>
      <TextField
        label={t('character.field.avatar')}
        value={draft.avatar ?? ''}
        onChange={(value) => { onPatch({ avatar: value }) }}
      />

      <SceneRows
        entries={draft.initialScene}
        t={t}
        newId={newId}
        onChange={(initialScene: SceneEntry[]) => { onPatch({ initialScene }) }}
      />

      <section className={css.extensions}>
        <h3 className={css.extensionsTitle}>{t('extensions.title')}</h3>
        <p className={css.extensionsHint}>{t('extensions.hint')}</p>
        {extensionKeys.length === 0
          ? <p className={css.extensionsHint}>{t('extensions.empty')}</p>
          // Read-only on purpose: the point of these fields is that they
          // survive a round trip untouched, which hand-editing would defeat.
          : <pre className={css.extensionsBody}>{JSON.stringify(draft.extensions, null, 2)}</pre>}
      </section>

      <MemorySection
        characterId={draft.id}
        t={t}
        listMemories={memories.listMemories}
        deleteMemory={memories.deleteMemory}
        memoryCeilings={memories.memoryCeilings}
      />

      <div className={css.actions}>
        <Button variant="ghost" onClick={onCancel}>{t('action.cancel')}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={saving || !isSavableCharacter(draft)}
        >
          {t('action.save')}
        </Button>
      </div>
    </form>
  )
}
