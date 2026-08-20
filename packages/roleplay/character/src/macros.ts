/**
 * Card-text macro expansion, shared by every surface that renders authored
 * card text: the system-prompt renderer and the greeting the selection
 * service seeds into a session log.
 * @module @deepseek-ai/dsh-roleplay-character/src/macros
 */

/**
 * The card macros this expander handles. They are expanded here rather than
 * registered as prompt variables because the prompt registry interpolates
 * `{{…}}` strictly and throws on an unknown reference: a card carrying
 * `{{char}}` — the SillyTavern convention, present in most foreign cards —
 * would otherwise fail every assembly instead of rendering.
 *
 * A `{{…}}` group this pattern does not name is left alone, and an
 * unregistered one still throws at the registry. That is deliberate: a card
 * referencing something nothing can supply is a broken card, and a silent
 * drop would ship text the author never wrote.
 */
const CARD_MACRO_RE = /\{\{\s*(char|user)\s*\}\}/g

/**
 * Expand the card macros in one authored string.
 *
 * A `null` character name leaves `{{char}}` intact rather than expanding it to
 * nothing: text that addresses a character while no card is selected is a
 * broken combination, and the registry's strict interpolation is the right
 * place for it to be reported. Expanding it away would ship a sentence with a
 * hole in it instead.
 * @param text - authored text, possibly carrying `{{char}}` / `{{user}}`.
 * @param characterName - the value `{{char}}` stands for, or `null` when
 * nothing supplies one.
 * @param userName - the value `{{user}}` stands for.
 * @returns the text with the supplied macros replaced.
 */
export function expandCardMacros(
  text: string,
  characterName: string | null,
  userName: string,
): string {
  return text.replace(CARD_MACRO_RE, (match, macro: string) => {
    if (macro === 'user') return userName
    return characterName ?? match
  })
}
