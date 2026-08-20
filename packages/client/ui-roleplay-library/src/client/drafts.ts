/**
 * Draft construction: the blank records a Create action starts from, the copy
 * a Duplicate action starts from, and the projection of a stored record back
 * into an editable draft.
 *
 * Kept apart from the components so the rules a duplicate follows — a fresh
 * id, a marked name, everything else carried including the fields this tool
 * does not interpret — are stated once and testable without rendering.
 */
import type {
  CharacterCard,
  CharacterCardInput,
  Lorebook,
} from '@deepseek-ai/dsh-roleplay-character/types'

/**
 * A blank character card, ready to type into.
 * @param id - the new card's identity.
 * @param name - the starting display name.
 * @returns the blank draft.
 */
export function blankCharacter(id: string, name: string): CharacterCardInput {
  return {
    id: id as CharacterCardInput['id'],
    name,
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    alternate_greetings: [],
    tags: [],
    creator: '',
    character_version: '1',
    initialScene: [],
    extensions: {},
  }
}

/**
 * A blank lorebook, ready to type into.
 * @param id - the new lorebook's identity.
 * @param name - the starting display name.
 * @returns the blank draft.
 */
export function blankLorebook(id: string, name: string): Lorebook {
  return {
    id: id as Lorebook['id'],
    name,
    description: '',
    entries: [],
    extensions: {},
  }
}

/**
 * Project a stored card into an editable draft: the record minus the two
 * timestamps, which the Host owns and a caller cannot set.
 * @param card - the stored card.
 * @returns the draft the editor works on.
 */
export function characterDraft(card: CharacterCard): CharacterCardInput {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...draft } = card
  return draft
}

/**
 * Copy one card under a fresh id. Every other field is carried, `extensions`
 * included — a duplicate that quietly dropped the fields an import preserved
 * would be the one place this feature loses data.
 * @param card - the card being duplicated.
 * @param id - the new card's id.
 * @param suffix - appended to the name so the copy is distinguishable.
 * @returns the duplicate as an editable draft.
 */
export function duplicateCharacter(
  card: CharacterCard,
  id: string,
  suffix: string,
): CharacterCardInput {
  return { ...characterDraft(card), id: id as CharacterCardInput['id'], name: `${card.name}${suffix}` }
}

/**
 * Copy one lorebook under a fresh id, entry ids included: entry ids are
 * unique within their own book, so a copy needs no re-minting.
 * @param lorebook - the lorebook being duplicated.
 * @param id - the new lorebook's id.
 * @param suffix - appended to the name so the copy is distinguishable.
 * @returns the duplicate, ready to save.
 */
export function duplicateLorebook(lorebook: Lorebook, id: string, suffix: string): Lorebook {
  return { ...lorebook, id: id as Lorebook['id'], name: `${lorebook.name}${suffix}` }
}
