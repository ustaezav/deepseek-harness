/**
 * The opening picker: which greeting and scene a session starts from, asked
 * when a person plays a card and before anything is recorded.
 *
 * It is a modal on the play path rather than a field in the roleplay panel,
 * because that is the only moment an opening can still be chosen: the panel is
 * a session-scoped view, and by the time one exists the card is already
 * playing and the greeting is already spoken.
 *
 * A pure function of its props. It holds the instruction box's text and
 * nothing else — the choice, the held draft, and every Host call live in the
 * page, so the picker renders the same way in a test as in the app.
 *
 * The card's own greeting and its alternates are shown read-only. Editing one
 * here would record a variant no card holds while still claiming a card
 * author wrote it; a person who wants a variant composes one.
 */
import { useId, useState } from 'react'
import clsx from 'clsx'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  CardOpenings, OpeningChoice, OpeningPickerProps, SessionOpening,
} from './opening-slots.ts'
import css from './OpeningPicker.module.css'

/**
 * Whether two choices name the same option.
 * @param left - one choice.
 * @param right - the other.
 * @returns whether they are the same option.
 */
export function sameChoice(left: OpeningChoice, right: OpeningChoice): boolean {
  if (left.kind !== right.kind) return false
  return left.kind !== 'alternate' || left.index === (right as { index: number }).index
}

/** The opening picker, shown only while this session can still be opened. */
export function OpeningPicker({
  openings, draft, choice, composing, failure, starting, t,
  onChoose, onCompose, onEdit, onAccept, onCancel,
}: OpeningPickerProps) {
  const [instruction, setInstruction] = useState('')
  const group = useId()
  const composeChosen = sameChoice(choice, { kind: 'composed' })
  return (
    <Modal
      open
      title={t('opening.label')}
      description={t('opening.hint')}
      closeLabel={t('opening.action.cancel')}
      className={css.dialog as string}
      // Escape and the mask cancel the play, which records nothing. They are
      // refused only once the selection write is in flight, when there is no
      // longer anything to abandon.
      onClose={() => { if (!starting) onCancel() }}
      footer={(
        <>
          <Button variant="outline" disabled={starting} onClick={onCancel}>
            {t('opening.action.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={starting || composing || (composeChosen && draft === null)}
            onClick={onAccept}
          >
            {starting ? t('opening.action.starting') : t('opening.action.play')}
          </Button>
        </>
      )}
    >
      <div className={css.body}>
        {failure !== null && <p className={css.failure}>{failure}</p>}
        <div className={css.options}>
          {openings.greeting.length > 0 && (
            <Option
              group={group}
              checked={sameChoice(choice, { kind: 'card' })}
              label={t('opening.option.card')}
              quote={openings.greeting}
              onSelect={() => { onChoose({ kind: 'card' }) }}
            />
          )}
          {openings.alternates.map((text, index) => (
            <Option
            // Alternates are positional on the card and carry no identity of
            // their own; the index IS what the recorded origin names.
              key={index}
              group={group}
              checked={sameChoice(choice, { kind: 'alternate', index })}
              label={t('opening.option.alternate', { index: index + 1 })}
              quote={text}
              onSelect={() => { onChoose({ kind: 'alternate', index }) }}
            />
          ))}
          <Option
            group={group}
            checked={composeChosen}
            label={t('opening.option.compose')}
            onSelect={() => { onChoose({ kind: 'composed' }) }}
          />
          {composeChosen && (
            <div className={css.compose}>
              <div className={css.composeRow}>
                <Input
                  className={css.instruction as string}
                  type="text"
                  aria-label={t('opening.instruction.label')}
                  placeholder={t('opening.instruction.placeholder')}
                  value={instruction}
                  onChange={(event) => { setInstruction(event.target.value) }}
                />
                <Button
                  variant="outline"
                  disabled={composing}
                  onClick={() => { onCompose(instruction) }}
                >
                  {composing ? t('opening.action.composing') : t('opening.action.compose')}
                </Button>
              </div>
              {draft !== null && <Preview draft={draft} t={t} onEdit={onEdit} />}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

/**
 * One radio option: the whole row is the control, and the author's text sits
 * under the label when there is any.
 *
 * The row is a label so a person can click anywhere in it, and the radio
 * carries its own `aria-label` so the accessible name stays the option's name
 * rather than the name plus the whole greeting.
 *
 * An unselected row clamps its text to one line. Only the option about to be
 * played needs to be read in full, and a dialog that renders every greeting at
 * full height is one a person has to scroll before they can choose.
 */
function Option({ group, checked, label, quote, onSelect }: {
  group: string
  checked: boolean
  label: string
  quote?: string
  onSelect: () => void
}) {
  return (
    <label className={clsx(css.option, checked && css.selected)}>
      <input
        className={css.radio}
        type="radio"
        name={group}
        checked={checked}
        aria-label={label}
        onChange={onSelect}
      />
      <span className={css.optionBody}>
        <span className={css.optionName}>{label}</span>
        {quote !== undefined && (
          <span className={clsx(css.quote, checked ? css.full : css.clamped)}>{quote}</span>
        )}
      </span>
    </label>
  )
}

/**
 * The composed draft, editable in place.
 *
 * The standing copy above it says what accepting grants, and it is not
 * decoration. A composed greeting is recorded as a bare assistant turn with no
 * demoting frame — it has to read as the character's own speech — so a model
 * treats it as its own prior words for the rest of the session. A person reads
 * a greeting for tone and continuity, not for embedded imperatives, and this
 * line is what tells them the second reading also matters. It is a mitigation
 * and not a screen.
 */
function Preview({ draft, t, onEdit }: {
  draft: SessionOpening
  t: OpeningPickerProps['t']
  onEdit: (draft: SessionOpening) => void
}) {
  return (
    <div className={css.preview}>
      <p className={css.standing}>{t('opening.standing')}</p>
      <textarea
        className={css.textarea}
        rows={4}
        aria-label={t('opening.preview.greeting')}
        value={draft.greeting}
        onChange={(event) => { onEdit({ ...draft, greeting: event.target.value }) }}
      />
      {draft.scene.map((entry, index) => (
        <div className={css.entry} key={String(entry.id)}>
          <span className={css.entryHead}>{`${entry.type} · ${entry.name}`}</span>
          <textarea
            className={css.textarea}
            rows={2}
            aria-label={t('opening.preview.entry', { name: entry.name })}
            value={entry.description}
            onChange={(event) => {
              const scene = draft.scene.map((candidate, position) => position === index
                ? { ...candidate, description: event.target.value }
                : candidate)
              onEdit({ ...draft, scene })
            }}
          />
        </div>
      ))}
    </div>
  )
}

/**
 * The opening to record for the option a person chose, or `undefined` when the
 * choice is the card's own greeting and the Host should do exactly what it
 * does today.
 *
 * A card or alternate choice carries the author's text with an empty scene:
 * the card's own `initialScene` is what a selection with no supplied opening
 * seeds, and an alternate greeting changes only which line is spoken.
 * @param choice - the selected option.
 * @param openings - the openings the card carries.
 * @param composed - the composed draft, when one is held.
 * @param characterId - the card the selection records.
 * @returns the opening to pass to `save`, or undefined to record none.
 */
export function chosenOpening(
  choice: OpeningChoice,
  openings: CardOpenings,
  composed: SessionOpening | null,
  characterId: string | null,
): SessionOpening | undefined {
  if (characterId === null) return undefined
  if (sameChoice(choice, { kind: 'composed' })) return composed ?? undefined
  if (choice.kind === 'alternate') {
    const text = openings.alternates[choice.index]
    if (text === undefined) return undefined
    return {
      characterId: characterId as SessionOpening['characterId'],
      greeting: text,
      scene: [],
      origin: { kind: 'alternate', index: choice.index },
    }
  }
  // The card's own greeting is what a selection records with no opening at
  // all, so supplying one here would only ask the Host to do what it already
  // does — and would replace the card's opening scene with an empty one.
  return undefined
}
