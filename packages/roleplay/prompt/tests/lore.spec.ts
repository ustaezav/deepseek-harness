/**
 * What a lorebook injects and what it refuses to: which keys count as a match
 * under each mode, which entries a request may not silently drop, and the
 * order several lorebooks merge into.
 */

import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Message } from '@deepseek-ai/dsh-llm'
import { LorebookEntryId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import type { Lorebook, LorebookEntry } from '@deepseek-ai/dsh-roleplay-character'
import {
  collectLore,
  enforceCeilings,
  LORE_HEADER,
  matchesKey,
  renderLore,
  scanText,
  selectEntries,
} from '../src/lore.ts'

function entry(overrides: Partial<LorebookEntry> = {}): LorebookEntry {
  return {
    id: LorebookEntryId('e1'),
    keys: ['harbour'],
    content: 'The harbour freezes in winter.',
    enabled: true,
    insertionOrder: 0,
    extensions: {},
    ...overrides,
  }
}

function book(name: string, entries: LorebookEntry[]): Lorebook {
  return { id: LorebookId(name), name, description: '', entries, extensions: {} }
}

function userText(text: string): Message {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

describe('matchesKey', () => {
  it('matches regardless of the case either side was written in', () => {
    expect(matchesKey('We sailed into the Harbour.', 'harbour', 'word')).toBe(true)
    expect(matchesKey('we sailed into the harbour.', 'HARBOUR', 'word')).toBe(true)
  })

  it('refuses a word-mode key that is only part of a longer word', () => {
    expect(matchesKey('Bartholomew waved.', 'art', 'word')).toBe(false)
    expect(matchesKey('Bartholomew waved.', 'art', 'substring')).toBe(true)
  })

  it('keeps looking after a rejected occurrence rather than giving up on the key', () => {
    expect(matchesKey('Bartholomew reached the art gallery.', 'art', 'word')).toBe(true)
  })

  it('treats a letter of any script as part of a word, not as a boundary', () => {
    expect(matchesKey('café-au-lait', 'af', 'word')).toBe(false)
  })

  it('matches a key with no whitespace boundary only under substring mode', () => {
    expect(matchesKey('他走进港口。', '港口', 'word')).toBe(false)
    expect(matchesKey('他走进港口。', '港口', 'substring')).toBe(true)
  })

  it('never matches an empty key, which would otherwise match everything', () => {
    expect(matchesKey('anything at all', '', 'substring')).toBe(false)
  })
})

describe('scanText', () => {
  it('reads only the trailing messages the depth allows', () => {
    const messages = [userText('one'), userText('two'), userText('three')]

    expect(scanText(messages, 2)).toBe('two\nthree')
  })

  it('reads the whole history when it is shorter than the depth', () => {
    expect(scanText([userText('one')], 8)).toBe('one')
  })

  it('reads nothing at depth zero, rather than the whole history', () => {
    expect(scanText([userText('one')], 0)).toBe('')
  })

  it('ignores content that is not conversation text', () => {
    const mixed: Message = createUserMessage({
      content: [{ type: 'reasoning', text: 'harbour' }, { type: 'text', text: 'spoken' }],
      source: { kind: 'user' },
    })

    expect(scanText([mixed], 4)).toBe('spoken')
  })
})

describe('selectEntries', () => {
  it('selects an entry any one of whose keys occurs', () => {
    const entries = [entry({ keys: ['dock', 'harbour'] })]

    expect(selectEntries(entries, 'the dock was empty', { matchMode: 'word' })).toHaveLength(1)
  })

  it('never selects a disabled entry, however well its key matches', () => {
    const entries = [entry({ enabled: false })]

    expect(selectEntries(entries, 'the harbour', { matchMode: 'word' })).toEqual([])
  })

  it('orders the selection by insertionOrder, not by the order authored', () => {
    const entries = [
      entry({ id: LorebookEntryId('late'), insertionOrder: 10 }),
      entry({ id: LorebookEntryId('early'), insertionOrder: -5 }),
    ]

    expect(selectEntries(entries, 'the harbour', { matchMode: 'word' }).map(item => item.id))
      .toEqual(['early', 'late'])
  })
})

describe('collectLore', () => {
  it('interleaves two lorebooks on one insertionOrder scale', () => {
    const first = book('first', [entry({ id: LorebookEntryId('a'), insertionOrder: 0 })])
    const second = book('second', [entry({ id: LorebookEntryId('b'), insertionOrder: -1 })])

    expect(collectLore([first, second], 'the harbour', { matchMode: 'word' })
      .map(item => item.lorebookName)).toEqual(['second', 'first'])
  })

  it('carries the owning lorebook with each entry so a ceiling error can name it', () => {
    const selected = collectLore([book('atlas', [entry()])], 'the harbour', { matchMode: 'word' })

    expect(selected.map(item => item.lorebookName)).toEqual(['atlas'])
  })
})

describe('enforceCeilings', () => {
  const selected = collectLore(
    [book('atlas', [
      entry({ id: LorebookEntryId('a'), insertionOrder: 0 }),
      entry({ id: LorebookEntryId('b'), insertionOrder: 1 }),
    ])],
    'the harbour',
    { matchMode: 'word' },
  )

  it('accepts a selection that sits exactly on both ceilings', () => {
    expect(() => { enforceCeilings(selected, { maxInjectedEntries: 2, maxInjectedChars: 60 }) })
      .not.toThrow()
  })

  it('names the entry ceiling and the lorebook rather than dropping an entry', () => {
    expect(() => { enforceCeilings(selected, { maxInjectedEntries: 1, maxInjectedChars: 4000 }) })
      .toThrow(/maxInjectedEntries is 1 but 2 entries matched, from lorebook\(s\): atlas/)
  })

  it('names the character ceiling and the lorebook rather than truncating', () => {
    expect(() => { enforceCeilings(selected, { maxInjectedEntries: 8, maxInjectedChars: 10 }) })
      .toThrow(/maxInjectedChars is 10 but 60 characters matched, from lorebook\(s\): atlas/)
  })
})

describe('renderLore', () => {
  const selected = collectLore([book('atlas', [entry()])], 'the harbour', { matchMode: 'word' })

  it('labels the block so the model reads lore as material, not as instruction', () => {
    expect(renderLore(selected, 'Mira', 'Ren'))
      .toBe(`${LORE_HEADER}\n\nThe harbour freezes in winter.`)
  })

  it('renders nothing at all when nothing was selected', () => {
    expect(renderLore([], 'Mira', 'Ren')).toBe('')
  })

  it('renders nothing when every selected entry is empty', () => {
    const empty = collectLore([book('atlas', [entry({ content: '  ' })])], 'the harbour', {
      matchMode: 'word',
    })

    expect(renderLore(empty, 'Mira', 'Ren')).toBe('')
  })

  it('expands the card macros a foreign lorebook was written with', () => {
    const macro = collectLore(
      [book('atlas', [entry({ content: '{{char}} owes {{user}} a boat.' })])],
      'the harbour',
      { matchMode: 'word' },
    )

    expect(renderLore(macro, 'Mira', 'Ren')).toContain('Mira owes Ren a boat.')
  })

  it('leaves {{char}} standing when no card supplies a name, so the failure is reported', () => {
    const macro = collectLore(
      [book('atlas', [entry({ content: '{{char}} owes {{user}} a boat.' })])],
      'the harbour',
      { matchMode: 'word' },
    )

    expect(renderLore(macro, null, 'Ren')).toContain('{{char}} owes Ren a boat.')
  })
})
