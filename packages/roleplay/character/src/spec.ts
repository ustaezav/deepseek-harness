/**
 * Durable storage-domain declaration for the character library: one `roleplay`
 * domain with a table of character cards, a table of lorebooks, and a table of
 * character memories, each keyed by its own record id.
 * @module @deepseek-ai/dsh-roleplay-character/src/spec
 */

import { z } from 'zod'
import type { JsonValue } from '@deepseek-ai/dsh-session/types'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { sceneEntrySchema } from '@deepseek-ai/dsh-roleplay-scene'
import { CharacterId, LorebookEntryId, LorebookId, MemoryId } from './brand.ts'
import type { CharacterCard, CharacterMemory, Lorebook, LorebookEntry } from './types.ts'

const nonNegativeSafeInteger = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

/**
 * Unknown-field passthrough: any JSON value under any key. It is deliberately
 * not narrowed further — surviving data this package cannot interpret is the
 * whole point — but it is JSON, because these records cross the durable and
 * the Remote boundary.
 */
export const extensionFieldsSchema: z.ZodType<Readonly<Record<string, JsonValue>>> = z.record(
  z.string(),
  z.json(),
)

/**
 * Runtime schema for one stored character card.
 * Zod infers transformed branded fields structurally, so it cannot name the
 * public interface even though every branded output is created below.
 */
export const characterCardSchema = z.object({
  id: z.string().min(1).transform(value => CharacterId(value)),
  name: z.string().min(1),
  description: z.string(),
  personality: z.string(),
  scenario: z.string(),
  first_mes: z.string(),
  mes_example: z.string(),
  system_prompt: z.string().optional(),
  post_history_instructions: z.string().optional(),
  alternate_greetings: z.array(z.string()),
  tags: z.array(z.string()),
  creator: z.string(),
  character_version: z.string(),
  avatar: z.string().optional(),
  initialScene: z.array(sceneEntrySchema),
  extensions: extensionFieldsSchema,
  createdAt: nonNegativeSafeInteger,
  updatedAt: nonNegativeSafeInteger,
}).refine(card => card.updatedAt >= card.createdAt, {
  path: ['updatedAt'],
  message: 'character card updatedAt must not precede createdAt',
}).superRefine((card, ctx) => {
  const ids = new Set<string>()
  card.initialScene.forEach((entry, index) => {
    if (ids.has(entry.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['initialScene', index, 'id'],
        message: `duplicate opening-scene entry id '${entry.id}'`,
      })
    }
    ids.add(entry.id)
  })
}) as unknown as z.ZodType<CharacterCard>

/** Runtime schema for one keyword-triggered lorebook entry. */
export const lorebookEntrySchema = z.object({
  id: z.string().min(1).transform(value => LorebookEntryId(value)),
  keys: z.array(z.string()),
  content: z.string(),
  enabled: z.boolean(),
  insertionOrder: z.number().int(),
  extensions: extensionFieldsSchema,
}) as unknown as z.ZodType<LorebookEntry>

/**
 * Runtime schema for one stored lorebook. Duplicate entry ids would make an
 * entry unaddressable from the editor, so they reject at the durable boundary.
 */
export const lorebookSchema = z.object({
  id: z.string().min(1).transform(value => LorebookId(value)),
  name: z.string().min(1),
  description: z.string(),
  entries: z.array(lorebookEntrySchema),
  extensions: extensionFieldsSchema,
}).superRefine((lorebook, ctx) => {
  const ids = new Set<string>()
  lorebook.entries.forEach((entry, index) => {
    if (ids.has(entry.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries', index, 'id'],
        message: `duplicate lorebook entry id '${entry.id}'`,
      })
    }
    ids.add(entry.id)
  })
}) as unknown as z.ZodType<Lorebook>


/** Members every memory arm shares; `createdAt` is the store's, not a caller's. */
const memoryBaseShape = {
  id: z.string().min(1).transform(value => MemoryId(value)),
  characterId: z.string().min(1).transform(value => CharacterId(value)),
  createdAt: nonNegativeSafeInteger,
}

/** The three card fields the memory-extraction path may write. */
export const editableCardFieldSchema = z.enum(['description', 'personality', 'scenario'])

/**
 * Runtime schema for one stored character memory.
 *
 * A discriminated union on `kind`, and each arm is STRICT: a `summary`
 * carrying `before` is rejected as an unknown member rather than stripped.
 * The arms differ only in which members they carry, so a stripping parse would
 * accept a record built from the wrong arm and store it silently. Unlike a
 * character card, a memory has no `extensions` passthrough — nothing here
 * needs to survive a field this package does not understand.
 */
export const characterMemorySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...memoryBaseShape,
    kind: z.literal('summary'),
    title: z.string().min(1),
    content: z.string().min(1),
  }),
  z.strictObject({
    ...memoryBaseShape,
    kind: z.literal('promise'),
    title: z.string().min(1),
    content: z.string().min(1),
  }),
  z.strictObject({
    ...memoryBaseShape,
    kind: z.literal('achievement'),
    title: z.string().min(1),
    content: z.string().min(1),
  }),
  z.strictObject({
    ...memoryBaseShape,
    kind: z.literal('card-edit'),
    field: editableCardFieldSchema,
    before: z.string(),
    after: z.string().min(1),
  }),
]) as unknown as z.ZodType<CharacterMemory>

/**
 * One record per character card, per lorebook, and per character memory, each
 * keyed by its own id.
 *
 * `version` stays `0`. A table added to this spec materializes on the next
 * open in both backends — SQLite issues `CREATE TABLE IF NOT EXISTS` for every
 * descriptor table, and JSON loads an absent table as an empty map — while a
 * bump would make every card and lorebook written before it unreadable.
 */
export const roleplayDomainSpec = defineDomain({
  name: 'roleplay',
  version: 0,
  tables: {
    characters: domainTable<CharacterId, CharacterCard>(characterCardSchema),
    lorebooks: domainTable<LorebookId, Lorebook>(lorebookSchema),
    memories: domainTable<MemoryId, CharacterMemory>(characterMemorySchema),
  },
})
