/**
 * The memory verify gate: every proposed part on its own row, nothing written
 * until Apply, and card edits shown as a two-block field diff.
 *
 * A pure function of its props. The proposal is transient state that dies with
 * the modal — there is no store and no refresh chain, because re-running the
 * extraction is one button and one call.
 */
import { useCallback, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from './slots.ts'
import type {
  AcceptedProposal, MemoryGateProps, ProposedCardEdit, ProposedMemory,
} from './memory-slots.ts'
import css from './MemoryGate.module.css'

/** Which rows a person has checked, by index within their own list. */
interface Acceptance {
  memories: ReadonlySet<number>
  cardEdits: ReadonlySet<number>
}

const NOTHING: Acceptance = { memories: new Set(), cardEdits: new Set() }

/**
 * Add or remove one index.
 * @param selected - the currently checked indices.
 * @param index - the row being toggled.
 * @returns the next set.
 */
function toggleIndex(selected: ReadonlySet<number>, index: number): Set<number> {
  const next = new Set(selected)
  if (!next.delete(index)) next.add(index)
  return next
}

/**
 * The heading copy key each proposed memory renders under.
 *
 * A total record rather than a switch ending in `assertNever`: the kinds are a
 * closed union, so `satisfies` makes a missing arm a compile error and there is
 * no unreachable runtime branch to carry.
 */
const KIND_KEY = {
  summary: 'memory.kind.summary',
  promise: 'memory.kind.promise',
  achievement: 'memory.kind.achievement',
} as const satisfies Record<ProposedMemory['kind'], string>

/** The gate modal. */
export function MemoryGate({ proposal, t, onApply, onClose }: MemoryGateProps) {
  // Every box starts unchecked. A gate that pre-accepts what a model wrote is
  // not a gate; the person opts in to each part deliberately.
  const [accepted, setAccepted] = useState<Acceptance>(NOTHING)
  const [failure, setFailure] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [written, setWritten] = useState<number | null>(null)

  const total = accepted.memories.size + accepted.cardEdits.size
  const offered = proposal.memories.length + proposal.cardEdits.length

  const apply = useCallback(() => {
    setFailure(null)
    setPending(true)
    void (async () => {
      try {
        await onApply(selected(proposal, accepted))
        setWritten(total)
      } catch (error) {
        // The checkbox state survives, so a retry is one click. The Host makes
        // a retry idempotent or fails loud; the browser does not try to reason
        // about what landed.
        setFailure(t('memory.failure.apply', { message: messageOf(error) }))
      } finally {
        setPending(false)
      }
    })()
  }, [accepted, onApply, proposal, t, total])

  if (written !== null) {
    return (
      <GateFrame t={t} onClose={onClose}>
        <p className={css.done}>{t('memory.done', { count: String(written) })}</p>
        <p className={css.note}>{t('memory.done.next')}</p>
        <div className={css.actions}>
          <Button variant="primary" onClick={onClose}>{t('memory.action.close')}</Button>
        </div>
      </GateFrame>
    )
  }

  if (offered === 0) {
    return (
      <GateFrame t={t} onClose={onClose}>
        <p className={css.empty}>{t('memory.empty')}</p>
        <div className={css.actions}>
          <Button variant="outline" onClick={onClose}>{t('memory.action.close')}</Button>
        </div>
      </GateFrame>
    )
  }

  return (
    <GateFrame t={t} onClose={onClose}>
      {/* The user-facing half of the prompt-injection mitigation. A card
          imported from elsewhere can steer the extraction into proposing text
          that reads as an instruction, and the person clicking the checkbox is
          the last control — so the copy says what acceptance grants rather
          than framing the list as "memories to save". */}
      <p className={css.standing}>{t('memory.standing')}</p>
      {failure !== null && <p className={css.failure}>{failure}</p>}

      {proposal.memories.length > 0 && (
        <section className={css.group} aria-label={t('memory.section.memories')}>
          <h3 className={css.groupTitle}>{t('memory.section.memories')}</h3>
          {proposal.memories.map((memory, index) => (
            <label className={css.row} key={`${memory.kind}:${memory.title}:${String(index)}`}>
              <input
                type="checkbox"
                checked={accepted.memories.has(index)}
                onChange={() => {
                  setAccepted({ ...accepted, memories: toggleIndex(accepted.memories, index) })
                }}
              />
              <span className={css.rowBody}>
                <span className={css.rowTitle}>{t(KIND_KEY[memory.kind])} — {memory.title}</span>
                <span className={css.rowText}>{memory.content}</span>
              </span>
            </label>
          ))}
        </section>
      )}

      {proposal.cardEdits.length > 0 && (
        <section className={css.group} aria-label={t('memory.section.cardEdits')}>
          <h3 className={css.groupTitle}>{t('memory.section.cardEdits')}</h3>
          {proposal.cardEdits.map((edit, index) => (
            <label className={css.row} key={edit.field}>
              <input
                type="checkbox"
                checked={accepted.cardEdits.has(index)}
                onChange={() => {
                  setAccepted({ ...accepted, cardEdits: toggleIndex(accepted.cardEdits, index) })
                }}
              />
              <span className={css.rowBody}>
                <span className={css.rowTitle}>{edit.field}</span>
                <span className={css.rowText}>{edit.reason}</span>
                <FieldDiff t={t} edit={edit} />
              </span>
            </label>
          ))}
        </section>
      )}

      <div className={css.actions}>
        <Button variant="primary" disabled={total === 0 || pending} onClick={apply}>
          {t('memory.action.apply', { count: String(total), total: String(offered) })}
        </Button>
        <Button variant="outline" disabled={pending} onClick={onClose}>
          {t('memory.action.cancel')}
        </Button>
      </div>
    </GateFrame>
  )
}

/**
 * The stored value beside the proposed one.
 *
 * Two labelled blocks rather than a character-level diff: the proposed text is
 * prose the model rewrote wholesale, a word-level diff of two paragraphs is
 * noise, and no diff renderer exists in `ui-primitives` to reuse.
 *
 * The `before` shown is a PREVIEW read when the proposal was generated. The
 * value actually recorded in the audit memory is whatever the Host's atomic
 * update supersedes at apply time, which can differ if the card changed in
 * between — which is exactly why the gate's value is never the one written.
 */
export function FieldDiff({ t, edit }: { t: Translate; edit: ProposedCardEdit }) {
  return (
    <span className={css.diff}>
      <span className={css.diffSide}>
        <span className={css.diffLabel}>{t('memory.diff.before')}</span>
        <span className={css.diffText}>{edit.before}</span>
      </span>
      <span className={css.diffSide}>
        <span className={css.diffLabel}>{t('memory.diff.after')}</span>
        <span className={css.diffText}>{edit.after}</span>
      </span>
    </span>
  )
}

/** The modal shell every gate state renders inside. */
function GateFrame({ t, onClose, children }: {
  t: Translate
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div className={css.backdrop} role="dialog" aria-modal="true" aria-label={t('memory.title')}>
      <div className={css.modal}>
        <header className={css.header}>
          <h2 className={css.title}>{t('memory.title')}</h2>
          <Button variant="ghost" onClick={onClose} aria-label={t('memory.action.close')}>×</Button>
        </header>
        <div className={css.body}>{children}</div>
      </div>
    </div>
  )
}

/**
 * Reduce a proposal to exactly the parts a person checked.
 * @param proposal - the whole proposal under review.
 * @param accepted - which rows are checked.
 * @returns the payload to send, carrying the character the proposal is about.
 */
export function selected(proposal: MemoryGateProps['proposal'], accepted: Acceptance): AcceptedProposal {
  return {
    characterId: proposal.characterId,
    memories: proposal.memories.filter((_, index) => accepted.memories.has(index)),
    cardEdits: proposal.cardEdits
      .filter((_, index) => accepted.cardEdits.has(index))
      .map(edit => ({ field: edit.field, after: edit.after })),
  }
}

/**
 * The message a failed Host call should show; the Host's own text is more
 * useful than anything this package could say.
 * @param error - the rejection value.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
