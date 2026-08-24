/**
 * The opening-greeting seeder: whether a session owes a card's `first_mes` a
 * turn of its own, and what that turn carries. Pure and free of any service,
 * so the caller that owns the append path decides when to run it and this
 * module stays testable against a synthetic log.
 * @module @deepseek-ai/dsh-roleplay-session-config/src/greeting
 */

import { expandCardMacros } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard } from '@deepseek-ai/dsh-roleplay-character'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** The turn a seeded greeting occupies, and the text it speaks. */
export interface GreetingTurn {
  /** Turn number, one past the last the log holds. */
  turn: number
  /** Step number; a greeting is always the turn's only step. */
  step: number
  /** The card's opening message with its macros expanded. */
  text: string
}

/**
 * The turn a greeting occupies in a log that holds no turn yet.
 *
 * Shared with the supplied-opening path so both greetings land in the same
 * position. Only the position is shared: the conditions {@link greetingTurn}
 * returns `null` for are rejections on that path, and a shared `null` would
 * reintroduce the silent discard those rejections exist to prevent.
 * @returns the turn and step a greeting occupies.
 */
export function greetingPosition(): { turn: number; step: number } {
  return { turn: 1, step: 1 }
}

/**
 * The greeting turn a session owes a newly selected card, or `null` when it
 * owes none.
 *
 * Three conditions must hold together, each read from the session log rather
 * than from memory, so a process restart between two selections reaches the
 * same answer:
 *
 * - the card carries an opening message that is more than whitespace;
 * - no earlier `roleplay/config` in this log named a character, so switching
 *   cards mid-session speaks no second greeting;
 * - the log holds no turn yet, so a greeting only ever opens a conversation
 *   and never interrupts one already under way.
 * @param card - the newly selected card.
 * @param events - the session log as it stands before the selection is appended.
 * @param priorCardSelections - how many earlier `roleplay/config` events in this log named a character.
 * @param userName - the display name `{{user}}` stands for.
 * @returns the turn to append, or null when this session owes none.
 */
export function greetingTurn(
  card: CharacterCard,
  events: readonly SessionEvent[],
  priorCardSelections: number,
  userName: string,
): GreetingTurn | null {
  if (priorCardSelections > 0) return null
  if (events.some(event => event.type === 'turn/start')) return null
  const text = expandCardMacros(card.first_mes, card.name, userName).trim()
  return text.length === 0 ? null : { ...greetingPosition(), text }
}
