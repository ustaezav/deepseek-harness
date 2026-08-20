/**
 * Draft construction rules. Duplication is the interesting one: a copy that
 * quietly dropped `extensions` would be the single place this feature loses
 * the data the record model exists to preserve.
 */
import { describe, expect, it } from 'vitest'
import type { CharacterCard, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import {
  blankCharacter,
  blankLorebook,
  characterDraft,
  duplicateCharacter,
  duplicateLorebook,
} from '../src/client/drafts.ts'

const scene = (id: string): SceneEntry => ({
  id: id as SceneEntry['id'],
  type: 'location',
  name: 'Harbour',
  description: '',
})

function storedCard(overrides: Partial<CharacterCard> = {}): CharacterCard {
  return {
    id: 'mira' as CharacterCard['id'],
    name: 'Mira',
    description: 'A harbour navigator.',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    alternate_greetings: [],
    tags: ['sailor'],
    creator: '',
    character_version: '1',
    initialScene: [scene('a')],
    extensions: { depth_prompt: { depth: 4 } },
    createdAt: 10,
    updatedAt: 20,
    ...overrides,
  }
}

function storedLorebook(): Lorebook {
  return {
    id: 'harbour' as Lorebook['id'],
    name: 'Harbour',
    description: '',
    entries: [{
      id: 'tide' as Lorebook['entries'][number]['id'],
      keys: ['tide'],
      content: 'The tide turns at dusk.',
      enabled: true,
      insertionOrder: 0,
      extensions: {},
    }],
    extensions: {},
  }
}

describe('blank drafts', () => {
  it('starts a character with the supplied id and name and nothing else filled', () => {
    const draft = blankCharacter('new-id', 'New character')
    expect(draft.id).toBe('new-id')
    expect(draft.name).toBe('New character')
    expect(draft.initialScene).toEqual([])
    expect(draft.extensions).toEqual({})
  })

  it('starts a lorebook with no entries', () => {
    const draft = blankLorebook('new-id', 'New lorebook')
    expect(draft.id).toBe('new-id')
    expect(draft.name).toBe('New lorebook')
    expect(draft.entries).toEqual([])
  })
})

describe('editing a stored record', () => {
  it('drops the two timestamps the Host owns, so an edit cannot backdate a card', () => {
    const draft = characterDraft(storedCard())
    expect(draft).not.toHaveProperty('createdAt')
    expect(draft).not.toHaveProperty('updatedAt')
    expect(draft.name).toBe('Mira')
  })
})

describe('duplication', () => {
  it('carries every field including the ones this tool does not interpret', () => {
    const copy = duplicateCharacter(storedCard(), 'copy-id', ' (2)')
    expect(copy.extensions).toEqual({ depth_prompt: { depth: 4 } })
    expect(copy.initialScene).toEqual([scene('a')])
    expect(copy.tags).toEqual(['sailor'])
  })

  it('takes the fresh id and a distinguishable name', () => {
    const copy = duplicateCharacter(storedCard(), 'copy-id', ' (2)')
    expect(copy.id).toBe('copy-id')
    expect(copy.name).toBe('Mira (2)')
  })

  it('copies a lorebook with its entries, whose ids are unique within the book already', () => {
    const copy = duplicateLorebook(storedLorebook(), 'copy-id', ' (2)')
    expect(copy.id).toBe('copy-id')
    expect(copy.name).toBe('Harbour (2)')
    expect(copy.entries.map(entry => entry.id)).toEqual(['tide'])
  })
})
