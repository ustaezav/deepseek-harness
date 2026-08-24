/**
 * The parser is the trust boundary between model-authored JSON and durable
 * storage, so these tests pin what it refuses rather than only what it accepts.
 */

import { describe, expect, it } from 'vitest'
import { parseProposal } from '../src/parse.ts'
import type { ProposalSubject } from '../src/parse.ts'

const SUBJECT: ProposalSubject = {
  characterId: 'mira',
  characterName: 'Mira',
  userName: 'Ren',
  fields: {
    description: 'A harbour navigator.',
    personality: 'Terse, dry.',
    scenario: 'A storm is coming in.',
  },
}

const CEILINGS = { maxProposedEntries: 3 }

function parse(reply: string, ceilings = CEILINGS) {
  return parseProposal(reply, SUBJECT, ceilings)
}

describe('parseProposal', () => {
  it('reads an empty object as a proposal with nothing in it', () => {
    expect(parse('{}')).toEqual({ characterId: 'mira', memories: [], cardEdits: [] })
  })

  it('maps each reply array onto its memory kind, in section order', () => {
    const proposal = parse(JSON.stringify({
      achievements: [{ title: 'Trust', content: 'Earned it.' }],
      promises: [{ title: 'Pendant', content: 'Returned it.' }],
      summaries: [{ title: 'Harbour', content: 'Waited it out.' }],
    }))
    expect(proposal.memories.map(memory => memory.kind))
      .toEqual(['summary', 'promise', 'achievement'])
  })

  it('recovers the object from a fenced reply, because models fence despite the rule', () => {
    const proposal = parse('```json\n{"summaries":[{"title":"A","content":"B"}]}\n```')
    expect(proposal.memories).toHaveLength(1)
  })

  it('rejects a reply with no JSON object at all', () => {
    expect(() => parse('I could not find anything worth remembering.'))
      .toThrow(/contains no JSON object/u)
  })

  it('rejects a reply whose object is not valid JSON', () => {
    expect(() => parse('{ "summaries": [ }')).toThrow(/is not valid JSON/u)
  })

  it('rejects an entry with an empty title', () => {
    expect(() => parse(JSON.stringify({ summaries: [{ title: '  ', content: 'B' }] })))
      .toThrow(/does not match the requested JSON/u)
  })

  it('rejects an entry carrying a member the reply format does not define', () => {
    expect(() => parse(JSON.stringify({ summaries: [{ title: 'A', content: 'B', weight: 3 }] })))
      .toThrow(/does not match the requested JSON/u)
  })

  it('rejects a card edit naming a fourth field', () => {
    expect(() => parse(JSON.stringify({
      cardEdits: [{ field: 'first_mes', after: 'Hello.', reason: 'why' }],
    }))).toThrow(/does not match the requested JSON/u)
  })

  it('rejects two edits to one field, which no single apply could write', () => {
    expect(() => parse(JSON.stringify({
      cardEdits: [
        { field: 'personality', after: 'A', reason: 'one' },
        { field: 'personality', after: 'B', reason: 'two' },
      ],
    }))).toThrow(/proposed two edits to `personality`/u)
  })

  it('rejects an array past the ceiling, naming both the ceiling and the count', () => {
    expect(() => parse(JSON.stringify({
      summaries: Array.from({ length: 4 }, (_, index) => ({ title: `T${index}`, content: 'B' })),
    }))).toThrow(/maxProposedEntries is 3 but the model returned 4 entries in `summaries`/u)
  })

  it('rejects a cardEdits array past the ceiling', () => {
    expect(() => parse(
      JSON.stringify({
        cardEdits: [
          { field: 'description', after: 'A', reason: 'r' },
          { field: 'personality', after: 'B', reason: 'r' },
        ],
      }),
      { maxProposedEntries: 1 },
    )).toThrow(/maxProposedEntries is 1 but the model returned 2 entries in `cardEdits`/u)
  })

  it('expands the card macros the model wrote, so no raw macro reaches storage', () => {
    const proposal = parse(JSON.stringify({
      summaries: [{ title: '{{char}} and {{user}}', content: '{{ user }} owes {{ char }}.' }],
    }))
    expect(proposal.memories[0]).toMatchObject({
      title: 'Mira and Ren',
      content: 'Ren owes Mira.',
    })
  })

  it('rejects a group nothing can expand, naming the field', () => {
    expect(() => parse(JSON.stringify({
      summaries: [{ title: 'A', content: 'Beside {{persona}}.' }],
    }))).toThrow(/`summaries content` carries an unresolvable "\{\{" group/u)
  })

  it('rejects an unresolvable group in a proposed card edit too', () => {
    expect(() => parse(JSON.stringify({
      cardEdits: [{ field: 'scenario', after: 'Beside {{persona}}.', reason: 'r' }],
    }))).toThrow(/`cardEdits scenario` carries an unresolvable "\{\{" group/u)
  })

  it('fills a proposed edit before from the stored card', () => {
    const proposal = parse(JSON.stringify({
      cardEdits: [{ field: 'personality', after: 'Guarded.', reason: 'She opened up.' }],
    }))
    expect(proposal.cardEdits[0]).toEqual({
      field: 'personality',
      before: 'Terse, dry.',
      after: 'Guarded.',
      reason: 'She opened up.',
    })
  })

  it('refuses a model-supplied before rather than quietly ignoring it', () => {
    // A `before` from the model is an unverified claim about a record that may
    // have changed since the proposal. Rejecting it is stronger than dropping
    // it: nothing downstream has to remember that the member is untrustworthy.
    expect(() => parse(JSON.stringify({
      cardEdits: [{ field: 'personality', after: 'Guarded.', reason: 'r', before: 'a lie' }],
    }))).toThrow(/Unrecognized key: \\"before\\"/u)
  })

  it('carries the character it was generated about', () => {
    expect(parse('{}').characterId).toBe('mira')
  })
})
