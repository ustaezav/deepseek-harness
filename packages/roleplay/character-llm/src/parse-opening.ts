/**
 * Model reply to a validated opening. A pure function of the reply text and
 * the card context, so every rejection this call can raise is testable with no
 * model and no session.
 *
 * This is a model-JSON validation boundary: the greeting becomes a logged
 * assistant turn and the scene becomes real `scene/set` events, so nothing
 * reaches either writer unchecked.
 * @module @deepseek-ai/dsh-roleplay-character-llm/src/parse-opening
 */

import { z } from 'zod'
import { expandCardMacros } from '@deepseek-ai/dsh-roleplay-character'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'

/** The operation name every failure raised here is prefixed with. */
export const OPENING_OPERATION = 'roleplay-opening-compose'

/** The names one composed opening's macros expand to. */
export interface OpeningSubject {
  /** The card's display name, standing for `{{char}}`. */
  characterName: string
  /** The person's display name, standing for `{{user}}`. */
  userName: string
}

/** What one composed opening may contain. */
export interface OpeningCeilings {
  /** Maximum scene entries the model may return. */
  maxSceneEntries: number
}

/** One validated opening, before it is stamped with its character and origin. */
export interface ParsedOpening {
  /** The greeting the character speaks. */
  greeting: string
  /** The scene the session starts in. */
  scene: SceneEntry[]
}

const replySchema = z.object({
  greeting: z.string(),
  scene: z.array(z.object({
    id: z.string(),
    type: z.string(),
    name: z.string(),
    description: z.string(),
  })).default([]),
})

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
    throw new Error(`${OPENING_OPERATION}: the model reply contains no JSON object`)
  }
  try {
    return JSON.parse(reply.slice(start, end + 1))
  } catch (error) {
    throw new Error(`${OPENING_OPERATION}: the model reply is not valid JSON: ${String(error)}`)
  }
}

/**
 * Expand the card macros in one composed string and reject a surviving group.
 *
 * A composed opening becomes a logged assistant turn and logged scene entries,
 * and both writers reject an unresolvable `{{` group. Catching it here means
 * the person is told at the picker rather than at the save that follows.
 * @param text - one composed string.
 * @param subject - the names the macros stand for.
 * @param label - the field name, used in the failure message.
 * @returns the expanded text.
 * @throws Error naming the field and the group.
 */
function expanded(text: string, subject: OpeningSubject, label: string): string {
  const value = expandCardMacros(text.trim(), subject.characterName, subject.userName)
  if (value.includes('{{')) {
    // The `includes` above guarantees this pattern matches: it accepts a bare
    // `{{` with nothing after it.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const group = /\{\{[^}]*\}?\}?/.exec(value)![0]
    throw new Error(
      `${OPENING_OPERATION}: the composed \`${label}\` carries an unresolvable "{{" group `
      + `(${JSON.stringify(group)}); opening text must be plain prose`,
    )
  }
  return value
}

/**
 * Parse and validate one model reply into an opening.
 * @param reply - the model's whole text output.
 * @param subject - the names this opening's macros expand to.
 * @param ceilings - the reply-size ceilings this deployment allows.
 * @returns the validated greeting and scene.
 * @throws Error naming the cause for a reply that is not JSON, does not match
 * the expected members, carries a blank greeting or scene field, repeats a
 * scene entry id, exceeds the scene ceiling, or leaves a macro group
 * unresolved.
 */
export function parseOpening(
  reply: string,
  subject: OpeningSubject,
  ceilings: OpeningCeilings,
): ParsedOpening {
  const result = replySchema.safeParse(extractJson(reply))
  if (!result.success) {
    throw new Error(
      `${OPENING_OPERATION}: the model reply does not match the requested JSON: ${JSON.stringify(result.error.issues)}`,
    )
  }
  const parsed = result.data
  const greeting = expanded(parsed.greeting, subject, 'greeting')
  if (greeting.length === 0) {
    throw new Error(`${OPENING_OPERATION}: the model returned an empty greeting`)
  }
  if (parsed.scene.length > ceilings.maxSceneEntries) {
    throw new Error(
      `${OPENING_OPERATION}: maxSceneEntries is ${ceilings.maxSceneEntries} `
      + `but the model returned ${parsed.scene.length} scene entries`,
    )
  }
  const seen = new Set<string>()
  const scene = parsed.scene.map((entry, index) => {
    const id = entry.id.trim()
    if (id.length === 0) {
      throw new Error(`${OPENING_OPERATION}: scene entry ${index + 1} carries no \`id\``)
    }
    if (seen.has(id)) {
      throw new Error(
        `${OPENING_OPERATION}: the model returned two scene entries with the id '${id}'; `
        + 'an entry a second one shadows can never be addressed by `scene_set`',
      )
    }
    seen.add(id)
    const fields = {
      type: expanded(entry.type, subject, `scene '${id}' type`),
      name: expanded(entry.name, subject, `scene '${id}' name`),
      description: expanded(entry.description, subject, `scene '${id}' description`),
    }
    for (const [field, value] of Object.entries(fields)) {
      if (value.length === 0) {
        throw new Error(`${OPENING_OPERATION}: scene entry '${id}' carries an empty \`${field}\``)
      }
    }
    return { id: SceneEntryId(id), ...fields } satisfies SceneEntry
  })
  return { greeting, scene }
}
