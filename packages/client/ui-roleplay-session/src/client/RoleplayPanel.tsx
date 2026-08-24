/**
 * The roleplay selection panel: one view tab showing what this session plays
 * and letting a person change it.
 *
 * Read and write are separate paths on purpose. The live selection arrives
 * through `useProjection('roleplayConfig')`, so an event appended anywhere —
 * another window, a resumed log, a future seeder — shows up here without this
 * package subscribing to anything. Writing goes through the one Remote, which
 * validates and appends; the browser never writes a session log.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  RecordOption, RoleplayPanelBodyProps, RoleplayPanelProps, RoleplaySelection, Translate,
} from './slots.ts'
import type { MemoryProposal } from './memory-slots.ts'
import { MemoryGate } from './MemoryGate.tsx'
import css from './RoleplayPanel.module.css'

/** The selection a session with no recorded choice starts from. */
const EMPTY: RoleplaySelection = {
  characterId: null,
  lorebookIds: [],
  // On, matching the fold's own default: this preset exists to play
  // characters, so its prompt is what a session that has never chosen gets.
  rulesetEnabled: true,
  rulesetOverride: null,
}

/** The Host catalogs a picker offers, once loaded. */
interface Catalogs {
  characters: RecordOption[]
  lorebooks: RecordOption[]
}

const NO_CATALOGS: Catalogs = { characters: [], lorebooks: [] }


/**
 * Whether two selections would record the same event, so an untouched panel
 * offers no save and an externally changed selection reliably resets the draft.
 * @param left - one selection.
 * @param right - the other.
 * @returns whether they are equal field by field.
 */
export function sameSelection(left: RoleplaySelection, right: RoleplaySelection): boolean {
  return left.characterId === right.characterId
    && left.rulesetEnabled === right.rulesetEnabled
    && left.rulesetOverride === right.rulesetOverride
    && sameList(left.lorebookIds, right.lorebookIds)
}

/**
 * Compare two selected-name lists as ordered sequences. Order is meaningful:
 * it is what the Host records and replays.
 * @param left - one list.
 * @param right - the other.
 * @returns whether they hold the same members in the same order.
 */
function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/**
 * Add or remove one member, keeping the result in the catalog's own order so
 * two people who tick the same boxes record the same selection.
 * @param selected - the currently selected members.
 * @param value - the member being toggled.
 * @param order - the catalog order the result is sorted into.
 * @returns the next selection.
 */
export function toggle(
  selected: readonly string[],
  value: string,
  order: readonly string[],
): string[] {
  const next = selected.includes(value)
    ? selected.filter(member => member !== value)
    : [...selected, value]
  return order.filter(member => next.includes(member))
}

/**
 * The registered view tab: the projection read seat, and nothing else. Split
 * from the panel body so the body is a pure function of its props, exactly as
 * ui-goal splits its dock from its bar.
 */
export function RoleplayView({ useProjection, ...rest }: RoleplayPanelProps) {
  return <RoleplayPanel live={useProjection('roleplayConfig')} {...rest} />
}

/** The panel body: what a person sees and changes. */
export function RoleplayPanel({
  live, t, listCharacters, listLorebooks, save, propose, applyMemories,
}: RoleplayPanelBodyProps) {
  const [catalogs, setCatalogs] = useState<Catalogs>(NO_CATALOGS)
  const [draft, setDraft] = useState<RoleplaySelection>(EMPTY)
  const [failure, setFailure] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [proposal, setProposal] = useState<MemoryProposal | null>(null)
  const [proposing, setProposing] = useState(false)

  useEffect(() => {
    const alive = { current: true }
    void (async () => {
      try {
        const [characters, lorebooks] = await Promise.all([
          listCharacters(), listLorebooks(),
        ])
        if (alive.current) setCatalogs({ characters, lorebooks })
      } catch (error) {
        if (alive.current) setFailure(t('failure.load', { message: messageOf(error) }))
      }
    })()
    return () => { alive.current = false }
  }, [listCharacters, listLorebooks, t])

  // The projection is the authority: an event appended elsewhere resets the
  // draft rather than being silently overwritten by whatever is typed here.
  // Nothing this panel saves round-trips as a surprise, because a saved draft
  // already equals the value the projection then delivers.
  useEffect(() => {
    setDraft(live ?? EMPTY)
    setSaved(false)
  }, [live])

  const current = live ?? EMPTY
  const dirty = !sameSelection(draft, current)
  const playing = current.characterId

  // A proposal is only ever applicable to the character it was generated
  // about, and the Host rejects a mismatch anyway. Dropping it here keeps a
  // person from filling in a gate that cannot be applied.
  const stale = proposal !== null && proposal.characterId !== playing
  useEffect(() => {
    if (stale) setProposal(null)
  }, [stale])

  const extract = useCallback(() => {
    setFailure(null)
    setProposing(true)
    void (async () => {
      try {
        setProposal(await propose())
      } catch (error) {
        setFailure(t('memory.failure.propose', { message: messageOf(error) }))
      } finally {
        setProposing(false)
      }
    })()
  }, [propose, t])

  const commit = useCallback(() => {
    setFailure(null)
    void (async () => {
      try {
        await save(draft)
        setSaved(true)
      } catch (error) {
        setFailure(t('failure.save', { message: messageOf(error) }))
      }
    })()
  }, [draft, save, t])

  return (
    <section className={css.panel} aria-label={t('view.title')}>
      {failure !== null && <p className={css.failure}>{failure}</p>}
      <CharacterField
        t={t}
        options={catalogs.characters}
        value={draft.characterId}
        onChange={(characterId) => { setDraft({ ...draft, characterId }) }}
      />
      <CheckboxField
        label={t('lorebook.label')}
        hint={t('lorebook.hint')}
        empty={t('lorebook.empty')}
        options={catalogs.lorebooks.map(option => ({ value: option.id, label: option.name }))}
        selected={draft.lorebookIds}
        onToggle={(value, order) => {
          setDraft({ ...draft, lorebookIds: toggle(draft.lorebookIds, value, order) })
        }}
      />
      <RulesetField
        t={t}
        enabled={draft.rulesetEnabled}
        value={draft.rulesetOverride}
        onToggle={(rulesetEnabled) => { setDraft({ ...draft, rulesetEnabled }) }}
        onChange={(rulesetOverride) => { setDraft({ ...draft, rulesetOverride }) }}
      />
      <div className={css.actions}>
        <Button variant="primary" disabled={!dirty} onClick={commit}>{t('action.save')}</Button>
        <Button
          variant="outline"
          disabled={!dirty}
          onClick={() => { setDraft(current); setFailure(null) }}
        >
          {t('action.reset')}
        </Button>
        {dirty && <p className={css.state}>{t('state.dirty')}</p>}
        {!dirty && saved && <p className={css.state}>{t('state.saved')}</p>}
      </div>
      <div className={css.actions}>
        <Button
          variant="outline"
          disabled={playing === null || proposing}
          title={playing === null ? t('memory.trigger.disabled') : undefined}
          onClick={extract}
        >
          {proposing ? t('memory.trigger.pending') : t('memory.trigger')}
        </Button>
        <p className={css.hint}>{t('memory.trigger.hint')}</p>
      </div>
      {proposal !== null && !stale && (
        <MemoryGate
          proposal={proposal}
          t={t}
          onApply={applyMemories}
          onClose={() => { setProposal(null) }}
        />
      )}
    </section>
  )
}

/** The card picker: a closed list, because a card must exist to be played. */
function CharacterField({ t, options, value, onChange }: {
  t: Translate
  options: readonly RecordOption[]
  value: string | null
  onChange: (value: string | null) => void
}) {
  const id = useId()
  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{t('character.label')}</label>
      <select
        id={id}
        className={css.select}
        value={value ?? ''}
        onChange={(event) => { onChange(event.target.value === '' ? null : event.target.value) }}
      >
        <option value="">{t('character.none')}</option>
        {options.map(option => (
          <option key={option.id} value={option.id}>{option.name}</option>
        ))}
      </select>
      <p className={css.hint}>{t('character.hint')}</p>
      {options.length === 0 && <p className={css.empty}>{t('character.empty')}</p>}
    </div>
  )
}

/** One selectable member of a multi-select field. */
interface CheckboxOption {
  value: string
  label: string
  description?: string
}

/** A multi-select over one catalog, rendered as plain checkboxes. */
function CheckboxField({ label, hint, empty, options, selected, onToggle }: {
  label: string
  hint: string
  empty: string
  options: readonly CheckboxOption[]
  selected: readonly string[]
  onToggle: (value: string, order: string[]) => void
}) {
  const order = options.map(option => option.value)
  return (
    <div className={css.field}>
      <p className={css.label}>{label}</p>
      {options.length === 0
        ? <p className={css.empty}>{empty}</p>
        : (
          <div className={css.options}>
            {options.map(option => (
              <label className={css.option} key={option.value}>
                <input
                  type="checkbox"
                  checked={selected.includes(option.value)}
                  onChange={() => { onToggle(option.value, order) }}
                />
                <span>{option.label}</span>
                {option.description !== undefined && (
                  <span className={css.optionDescription}>{option.description}</span>
                )}
              </label>
            ))}
          </div>
        )}
      <p className={css.hint}>{hint}</p>
    </div>
  )
}

/**
 * The ruleset field: a toggle and the text it governs.
 *
 * An empty textarea records `null` rather than `''`. The two are not the same
 * choice — `null` keeps the built-in ruleset and `''` would make the session's
 * whole system prompt empty — so the field cannot let a cleared box mean the
 * second one by accident.
 */
function RulesetField({ t, enabled, value, onToggle, onChange }: {
  t: Translate
  enabled: boolean
  value: string | null
  onToggle: (value: boolean) => void
  onChange: (value: string | null) => void
}) {
  const id = useId()
  const toggleId = useId()
  return (
    <div className={css.field}>
      <span className={css.label}>{t('ruleset.label')}</span>
      <label className={css.toggle} htmlFor={toggleId}>
        <input
          id={toggleId}
          type="checkbox"
          checked={enabled}
          onChange={(event) => { onToggle(event.target.checked) }}
        />
        {t('ruleset.toggle')}
      </label>
      {!enabled && <p className={css.hint}>{t('ruleset.off')}</p>}
      <textarea
        id={id}
        className={css.textarea}
        rows={4}
        disabled={!enabled}
        placeholder={t('ruleset.placeholder')}
        aria-label={t('ruleset.label')}
        value={value ?? ''}
        onChange={(event) => { onChange(event.target.value === '' ? null : event.target.value) }}
      />
      <p className={css.hint}>{t('ruleset.hint')}</p>
    </div>
  )
}

/**
 * The message a failed Host call should show. A wire failure carries the
 * Host's own text, which is more useful than anything this package could say.
 * @param error - the rejection value.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
