/**
 * Character card to the text a model reads. A pure function of the card and
 * the user's display name, so the same card always renders the same block and
 * a snapshot can pin it.
 *
 * It lives beside `macros.ts`, which already owns macro expansion, rather than
 * in the prompt row: the selection service injects the rendered card into the
 * conversation and injects `roleplayConfig`, so it cannot import the prompt
 * row back.
 * @module @deepseek-ai/dsh-roleplay-character/src/render
 */

import { frameSystemReminder } from '@deepseek-ai/dsh-llm'
import { expandCardMacros } from './macros.ts'
import type { CharacterCard } from './types.ts'

/** One labelled block of the rendered prompt; a block with empty body is dropped. */
interface PromptBlock {
  /** Heading written above the body, or `undefined` for an unlabelled block. */
  readonly label?: string
  /** Card-authored body text. */
  readonly body: string
}

/**
 * Render one character card as the description a model plays from.
 *
 * The card's own `system_prompt` leads when present, because it is the
 * author's instruction to the model about how to play the card, and the
 * descriptive blocks that follow are the material it instructs over. Empty
 * fields contribute nothing, so a sparse card renders a short prompt rather
 * than a scaffold of empty headings.
 *
 * `post_history_instructions` is NOT part of this text: it belongs after the
 * message history, which is a different assembly position than a system-prompt
 * section, and rendering it here would place it before the history instead.
 *
 * @param card - the selected character card.
 * @param userName - the display name `{{user}}` stands for in card text.
 * @returns the rendered character text; empty when the card carries no content.
 */
export function renderCardPrompt(card: CharacterCard, userName: string): string {
  const blocks: PromptBlock[] = [
    { body: card.system_prompt ?? '' },
    { body: card.name.length === 0 ? '' : `You are ${card.name}.` },
    { label: 'Description', body: card.description },
    { label: 'Personality', body: card.personality },
    { label: 'Scenario', body: card.scenario },
    { label: 'Example dialogue', body: card.mes_example },
  ]
  return blocks
    .map(block => ({ ...block, body: expandCardMacros(block.body, card.name, userName).trim() }))
    .filter(block => block.body.length > 0)
    .map(block => block.label === undefined ? block.body : `${block.label}:\n${block.body}`)
    .join('\n\n')
}

const CONTEXT_INTRO =
  'This is the character you are playing in this roleplay. Speak and act as this '
  + 'character for the rest of the session.'

const REPLACEMENT_INTRO =
  'The character you are playing has changed. This description replaces the '
  + 'character described earlier in this conversation; play this one from here on.'

/**
 * Render one card as the context message a session logs ahead of its greeting.
 *
 * The card is authored text of arbitrary origin, so it is framed rather than
 * appended raw: the frame is what tells the model this is an instruction about
 * the session and not something the user said in the story.
 * @param card - the selected character card.
 * @param userName - the display name `{{user}}` stands for in card text.
 * @param replacing - whether an earlier card block already stands in this log.
 * @returns the framed block, ready to be one message's whole text content.
 */
export function renderCardContext(
  card: CharacterCard,
  userName: string,
  replacing: boolean,
): string {
  const intro = replacing ? REPLACEMENT_INTRO : CONTEXT_INTRO
  const body = renderCardPrompt(card, userName)
  return frameSystemReminder(body.length === 0 ? intro : `${intro}\n\n${body}`)
}
