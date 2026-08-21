/**
 * The memories one character owns, inside its editor: a read-mostly list with
 * a per-row delete and the count against the injection ceiling.
 *
 * A section of the character editor rather than a fourth top-level record
 * type, because a person never authors a memory — they inspect one and delete
 * one. The ceiling readout is what makes Phase 2's hard failure actionable
 * before it fires: a selection that breaches a ceiling fails outright, so the
 * number a character is approaching has to be visible.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { CharacterMemory } from '@deepseek-ai/dsh-roleplay-character/types'
import type { MemoryCeilings, Translate } from './slots.ts'
import css from './MemorySection.module.css'

/** The kinds, in the order the section renders them. */
const KINDS = [
  ['summary', 'memory.kind.summary'],
  ['promise', 'memory.kind.promise'],
  ['achievement', 'memory.kind.achievement'],
  ['card-edit', 'memory.kind.cardEdit'],
] as const satisfies ReadonlyArray<readonly [CharacterMemory['kind'], string]>

/** Render one character's memories. */
export function MemorySection({ characterId, t, listMemories, deleteMemory, memoryCeilings }: {
  characterId: string
  t: Translate
  listMemories: (characterId: string) => Promise<CharacterMemory[]>
  deleteMemory: (id: string) => Promise<void>
  memoryCeilings: () => Promise<MemoryCeilings>
}) {
  const [memories, setMemories] = useState<CharacterMemory[] | null>(null)
  const [ceilings, setCeilings] = useState<MemoryCeilings | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CharacterMemory | null>(null)

  const load = useCallback(async () => {
    const [rows, limits] = await Promise.all([listMemories(characterId), memoryCeilings()])
    setMemories(rows)
    setCeilings(limits)
  }, [characterId, listMemories, memoryCeilings])

  useEffect(() => {
    const alive = { current: true }
    void (async () => {
      try {
        await load()
      } catch (error) {
        if (alive.current) setFailure(messageOf(error))
      }
    })()
    return () => { alive.current = false }
  }, [load])

  // Takes the row rather than re-reading `pendingDelete`: it is only ever
  // called from inside the branch that has one, so re-reading would add a
  // null check that nothing can reach.
  const confirmDelete = useCallback((target: CharacterMemory) => {
    setPendingDelete(null)
    setFailure(null)
    void (async () => {
      try {
        await deleteMemory(target.id)
        await load()
      } catch (error) {
        setFailure(messageOf(error))
      }
    })()
  }, [deleteMemory, load])

  // A failed load still renders the section: the point of the readout is that
  // a person can act on it, and a silently absent section reads as "this
  // character has no memories" — the one thing it must never imply.
  if (memories === null && failure === null) return null

  return (
    <section className={css.section} aria-label={t('memory.title')}>
      <h3 className={css.title}>{t('memory.title')}</h3>
      <p className={css.hint}>{t('memory.hint')}</p>
      {failure !== null && <p className={css.failure}>{failure}</p>}
      {memories !== null && ceilings !== null && (
        <p className={css.count}>
          {t('memory.count', {
            count: String(injectable(memories).length),
            ceiling: String(ceilings.maxInjectedMemories),
          })}
        </p>
      )}
      {memories !== null && (memories.length === 0
        ? <p className={css.empty}>{t('memory.empty')}</p>
        : KINDS.map(([kind, label]) => {
          const rows = memories.filter(memory => memory.kind === kind)
          if (rows.length === 0) return null
          return (
            <div className={css.group} key={kind}>
              <p className={css.groupTitle}>{t(label)}</p>
              {rows.map(memory => (
                <MemoryRow
                  key={memory.id}
                  memory={memory}
                  t={t}
                  onDelete={() => { setPendingDelete(memory) }}
                />
              ))}
            </div>
          )
        }))}
      {pendingDelete !== null && (
        <div className={css.confirm} role="alertdialog" aria-label={t('memory.delete.title')}>
          <p className={css.confirmText}>
            {t('memory.delete.confirm', { title: titleOf(pendingDelete, t) })}
          </p>
          <div className={css.confirmActions}>
            <Button variant="primary" onClick={() => { confirmDelete(pendingDelete) }}>
              {t('memory.delete.yes')}
            </Button>
            <Button variant="ghost" onClick={() => { setPendingDelete(null) }}>
              {t('memory.delete.no')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

/** One memory row: its text, or its before/after when it is an audit record. */
function MemoryRow({ memory, t, onDelete }: {
  memory: CharacterMemory
  t: Translate
  onDelete: () => void
}) {
  return (
    <div className={css.row}>
      <div className={css.rowBody}>
        <p className={css.rowTitle}>{titleOf(memory, t)}</p>
        {memory.kind === 'card-edit'
          ? (
            <div className={css.diff}>
              <div className={css.diffSide}>
                <span className={css.diffLabel}>{t('memory.diff.before')}</span>
                <span className={css.diffText}>{memory.before}</span>
              </div>
              <div className={css.diffSide}>
                <span className={css.diffLabel}>{t('memory.diff.after')}</span>
                <span className={css.diffText}>{memory.after}</span>
              </div>
            </div>
          )
          : <p className={css.rowText}>{memory.content}</p>}
      </div>
      <Button variant="ghost" onClick={onDelete}>{t('memory.delete')}</Button>
    </div>
  )
}

/**
 * What names one memory in a listing and in a delete confirmation. An audit
 * record has no title of its own, so it is named by the field it changed —
 * which is what a person restoring a card by hand is looking for.
 * @param memory - the memory to name.
 * @param t - the copy seat.
 * @returns the display name.
 */
export function titleOf(memory: CharacterMemory, t: Translate): string {
  return memory.kind === 'card-edit'
    ? t('memory.cardEdit.title', { field: memory.field })
    : memory.title
}

/**
 * The memories that count against the injection ceiling. Audit records do not:
 * they never enter a character block.
 * @param memories - every memory the character owns.
 * @returns the ones a selection would inject.
 */
export function injectable(memories: readonly CharacterMemory[]): CharacterMemory[] {
  return memories.filter(memory => memory.kind !== 'card-edit')
}

/**
 * The message a failed Host call should show.
 * @param error - the rejection value.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
