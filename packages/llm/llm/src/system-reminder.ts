/**
 * The `<system-reminder>` frame every producer of an injected context message
 * shares.
 *
 * Framing is caller-owned: the tags are baked into the message content rather
 * than added by the session or the assembler, so each producer would otherwise
 * re-derive them — and the one that forgot the escape would let authored text
 * carrying a close tag break out of its own frame and be read as harness
 * instruction.
 * @module @deepseek-ai/dsh-llm/src/system-reminder
 */

/** Opening tag of a context message's frame. */
export const SYSTEM_REMINDER_OPEN = '<system-reminder>'

/** Closing tag of a context message's frame. */
export const SYSTEM_REMINDER_CLOSE = '</system-reminder>'

/**
 * Neutralize a close tag inside authored text so it cannot end the frame early.
 *
 * The escape is a backslash inside the tag rather than an entity: the text is
 * read by a model, not parsed by an XML reader, and `<\/system-reminder>` still
 * reads as the literal the author wrote.
 * @param body - authored text that may contain a literal close tag.
 * @returns the text with every close tag neutralized.
 */
export function escapeSystemReminderBody(body: string): string {
  return body.replaceAll(SYSTEM_REMINDER_CLOSE, '<\\/system-reminder>')
}

/**
 * Wrap authored text in the shared frame, escaping any close tag it contains.
 * @param body - the text to frame.
 * @returns the framed block, ready to be one message's whole text content.
 */
export function frameSystemReminder(body: string): string {
  return [SYSTEM_REMINDER_OPEN, escapeSystemReminderBody(body), SYSTEM_REMINDER_CLOSE].join('\n')
}
