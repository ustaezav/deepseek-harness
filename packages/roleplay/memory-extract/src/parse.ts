/**
 * Model reply to a validated proposal, as a pure function of the reply text.
 * Model output crosses a trust boundary, so it is parsed and validated here
 * before anything reaches the gate — and validated again by the library's own
 * schema at write.
 *
 * Separate from the service so the whole parse can be tested without a model.
 * @module @deepseek-ai/dsh-roleplay-memory-extract/src/parse
 */

import { z } from 'zod'
import { expandCardMacros } from '@deepseek-ai/dsh-roleplay-character'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import type { MemoryProposal, ProposedCardEdit, ProposedMemory, ProposedMemoryKind } from './types.ts'

/** One free-text entry as the model returns it. */
const entrySchema = z.strictObject({
  title: z.string().trim().min(1),
  content: z.string().trim().min(1),
})

/** One card edit as the model returns it; `field` cannot name a fourth. */
const cardEditSchema = z.strictObject({
  field: z.enum(['description', 'personality', 'scenario']),
  after: z.string().trim().min(1),
  reason: z.string().trim().min(1),
})

/** The whole reply object. Absent arrays read as empty; a quiet session legitimately produces nothing. */
const replySchema = z.strictObject({
  summaries: z.array(entrySchema).default([]),
  promises: z.array(entrySchema).default([]),
  achievements: z.array(entrySchema).default([]),
  cardEdits: z.array(cardEditSchema).default([]),
})

/** The three reply arrays and the memory kind each becomes. */
const ENTRY_ARRAYS = [
  ['summaries', 'summary'],
  ['promises', 'promise'],
  ['achievements', 'achievement'],
] as const satisfies ReadonlyArray<readonly ['summaries' | 'promises' | 'achievements', ProposedMemoryKind]>

/** What the parse needs to know about the character it is proposing for. */
export interface ProposalSubject {
  /** The card the proposal is about. */
  characterId: string
  /** The card's name, which `{{char}}` stands for. */
  characterName: string
  /** The display name `{{user}}` stands for. */
  userName: string
  /** Stored value of each whitelisted field, so a proposed edit can show a diff. */
  fields: Record<'description' | 'personality' | 'scenario', string>
}

/** Ceilings a reply must respect. */
export interface ProposalCeilings {
  /** Maximum entries in any one reply array. */
  maxProposedEntries: number
}

/**
 * Extract the one JSON object from a model reply.
 *
 * Models fence JSON and preface it despite being told not to, so the span from
 * the first `{` to the last `}` is taken rather than the whole reply. That is
 * a recovery from a formatting habit, not a tolerance for arbitrary output:
 * anything that does not then parse fails.
 * @param reply - the model's whole text output.
 * @returns the parsed JSON value.
 * @throws Error naming the problem when no object is present or it is not JSON.
 */
function extractJson(reply: string): unknown {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start === -1 || end < start) {
    throw new Error('roleplay-memory-extract: the model reply contains no JSON object')
  }
  try {
    return JSON.parse(reply.slice(start, end + 1))
  } catch (error) {
    throw new Error(
      `roleplay-memory-extract: the model reply is not valid JSON: ${String(error)}`,
    )
  }
}

/**
 * Expand the card macros in one proposed string and reject a surviving group.
 *
 * A proposal becomes durable text that a later session renders into its
 * character block, and that block's assembly rejects an unresolvable `{{`
 * group. Catching it here means the person is told at the gate rather than
 * finding a card they can no longer select.
 * @param text - one proposed string.
 * @param subject - the character and user names the macros stand for.
 * @param label - the field name, used in the failure message.
 * @returns the expanded text.
 * @throws Error naming the field and the group.
 */
function expanded(text: string, subject: ProposalSubject, label: string): string {
  const value = expandCardMacros(text.trim(), subject.characterName, subject.userName)
  if (value.includes('{{')) {
    // The `includes` above guarantees this pattern matches: it accepts a bare
    // `{{` with nothing after it.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const group = /\{\{[^}]*\}?\}?/.exec(value)![0]
    throw new Error(
      `roleplay-memory-extract: the proposed \`${label}\` carries an unresolvable "{{" group `
      + `(${JSON.stringify(group)}); memory text must be plain prose`,
    )
  }
  return value
}

/**
 * Parse and validate one model reply into a proposal.
 * @param reply - the model's whole text output.
 * @param subject - the character the proposal is about and the names its macros expand to.
 * @param ceilings - the reply-size ceilings this deployment allows.
 * @returns the validated proposal, carrying the character it was generated about.
 * @throws Error naming the cause for a reply that is not JSON, does not match
 * the expected members, names a field outside the whitelist, exceeds a ceiling,
 * or carries an unresolvable macro group.
 */
export function parseProposal(
  reply: string,
  subject: ProposalSubject,
  ceilings: ProposalCeilings,
): MemoryProposal {
  const result = replySchema.safeParse(extractJson(reply))
  if (!result.success) {
    throw new Error(
      `roleplay-memory-extract: the model reply does not match the requested JSON: ${JSON.stringify(result.error.issues)}`,
    )
  }
  const parsed = result.data
  for (const [array] of ENTRY_ARRAYS) {
    if (parsed[array].length > ceilings.maxProposedEntries) {
      throw new Error(
        `roleplay-memory-extract: maxProposedEntries is ${ceilings.maxProposedEntries} `
        + `but the model returned ${parsed[array].length} entries in \`${array}\``,
      )
    }
  }
  if (parsed.cardEdits.length > ceilings.maxProposedEntries) {
    throw new Error(
      `roleplay-memory-extract: maxProposedEntries is ${ceilings.maxProposedEntries} `
      + `but the model returned ${parsed.cardEdits.length} entries in \`cardEdits\``,
    )
  }
  const seen = new Set<string>()
  for (const edit of parsed.cardEdits) {
    if (seen.has(edit.field)) {
      throw new Error(
        `roleplay-memory-extract: the model proposed two edits to \`${edit.field}\`; `
        + 'a field can only be written once per apply',
      )
    }
    seen.add(edit.field)
  }
  const memories: ProposedMemory[] = ENTRY_ARRAYS.flatMap(([array, kind]) => parsed[array]
    .map(entry => ({
      kind,
      title: expanded(entry.title, subject, `${array} title`),
      content: expanded(entry.content, subject, `${array} content`),
    })))
  const cardEdits: ProposedCardEdit[] = parsed.cardEdits.map(edit => ({
    field: edit.field,
    before: subject.fields[edit.field],
    after: expanded(edit.after, subject, `cardEdits ${edit.field}`),
    reason: edit.reason.trim(),
  }))
  return { characterId: CharacterId(subject.characterId), memories, cardEdits }
}
