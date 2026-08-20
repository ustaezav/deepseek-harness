/**
 * The pinned-character section in the sidebar: one row per pinned card,
 * applying that card to the current session on click.
 *
 * The section renders nothing at all when nothing is pinned — the shell gives
 * it no heading and no reserved height, so an unused feature costs a reader
 * nothing. On the 56px rail each row folds to its avatar alone, which is the
 * same fold every other sidebar control makes.
 */
import { useEffect, useState } from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PinnedSectionProps, PinnedCard } from './slots.ts'
import css from './PinnedSection.module.css'

/** Grapheme splitter for the portrait initial: a name may open with an emoji or a combining pair. */
const GRAPHEMES = new Intl.Segmenter()

/**
 * Reduce the library listing to the pinned cards, in pin order.
 * @param cards - every stored card.
 * @param pinned - the pinned ids, in the order they were pinned.
 * @returns one entry per pinned id that still resolves to a card.
 */
export function resolvePinned(
  cards: readonly PinnedCard[], pinned: readonly string[],
): PinnedCard[] {
  // A pinned id whose card was deleted contributes nothing rather than an
  // unclickable ghost row: the pin set is a browser preference and cannot
  // observe a deletion that happened in another window.
  return pinned.flatMap(id => cards.filter(card => card.id === id))
}

/** Render the pinned characters for one sidebar column state. */
export function PinnedSection({ wide, usePins, listCharacters, playCharacter, expandSidebar, t }: PinnedSectionProps) {
  const pinned = usePins(value => value)
  const [cards, setCards] = useState<readonly PinnedCard[]>([])
  useEffect(() => {
    if (pinned.length === 0) return
    // Last response wins, with no in-flight guard: every call returns the whole
    // library, and the rows are derived against the live pin set below, so an
    // overtaken response differs from the newest one only in freshness.
    void listCharacters().then(
      setCards,
      // A failed listing leaves the section empty rather than surfacing an
      // error in the shell: the sidebar has no notice surface, and the library
      // page reports the same failure where a person can act on it.
      () => { setCards([]) },
    )
  }, [listCharacters, pinned])
  // The sidebar has no notice surface, so a failed start is dropped here for
  // the same reason a failed listing is: the library page reports it where a
  // person can retry.
  const play = (id: string): void => { void playCharacter(id).catch(() => {}) }
  const rows = resolvePinned(cards, pinned)
  if (rows.length === 0) return null
  if (!wide) {
    return (
      <div className={css.rail}>
        {rows.map(card => (
          <Tooltip key={card.id} label={card.name} side="right" delayMs={500}>
            <button
              type="button"
              className={css.railEntry}
              aria-label={card.name}
              onClick={() => {
                expandSidebar()
                play(card.id)
              }}
            >
              <Portrait card={card} />
            </button>
          </Tooltip>
        ))}
      </div>
    )
  }
  return (
    <section className={css.root}>
      <h2 className={css.heading}>{t('pinned.heading')}</h2>
      <ul className={css.list}>
        {rows.map(card => (
          <li key={card.id}>
            <button
              type="button"
              className={css.entry}
              onClick={() => { play(card.id) }}
            >
              <Portrait card={card} />
              <span className={css.name}>{card.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The card's avatar, or its first character when it carries none. */
function Portrait({ card }: { card: PinnedCard }) {
  if (card.avatar !== undefined && card.avatar.length > 0) {
    return <img className={css.avatar} src={card.avatar} alt="" />
  }
  const first = [...GRAPHEMES.segment(card.name)][0]?.segment ?? '?'
  return <span className={css.initial} aria-hidden>{first}</span>
}
