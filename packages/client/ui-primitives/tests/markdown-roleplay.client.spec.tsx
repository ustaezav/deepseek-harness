// @vitest-environment jsdom
// Roleplay render mode: quoted dialogue and emphasised action are decorated
// at the render layer only. The grammars and the plain-text projection never
// see the mode, so the invariants under test are (a) the mode off changes
// nothing, (b) the mode on adds decoration without adding or dropping a
// single character of text, and (c) streaming and settled agree.
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownText, extractMarkdownPlainText } from '@deepseek-ai/dsh-client-ui-primitives'
import { matchDialogueRuns, splitQuoteMarks } from '../src/markdown/roleplay.ts'
import type { QuoteMark } from '../src/markdown/roleplay.ts'

afterEach(cleanup)

const SCENE = [
  '*She looks up from the ledger.* "You are late," she says, "again."',
  '',
  '- "Quoted in a list item," he answers.',
  '- Nothing quoted here.',
  '',
  'A **strong** claim and an *emphasised* one.',
].join('\n')

function renderScene(text: string, roleplay: boolean, streaming = false): HTMLElement {
  const { container } = render(<MarkdownText text={text} roleplay={roleplay} streaming={streaming} />)
  return container
}

function dialogue(container: HTMLElement): string[] {
  return [...container.querySelectorAll('span')].map(span => span.textContent ?? '')
}

describe('splitQuoteMarks', () => {
  it('splits literal runs from the marks between them', () => {
    expect(splitQuoteMarks('say "hi" now')).toEqual([
      'say ', { mark: '"', closer: '"' }, 'hi', { mark: '"', closer: '"' }, ' now',
    ])
  })

  it('emits no empty literal between adjacent marks and reports close-only brackets', () => {
    expect(splitQuoteMarks('「」』')).toEqual([
      { mark: '「', closer: '」' }, { mark: '」', closer: null }, { mark: '』', closer: null },
    ])
  })

  it('leaves text without marks whole, apostrophes included', () => {
    expect(splitQuoteMarks("don't stop")).toEqual(["don't stop"])
  })
})

describe('matchDialogueRuns', () => {
  const mark = (value: string, closer: string | null): QuoteMark => ({ mark: value, closer })

  it('pairs an opener with its closer and ignores non-mark atoms between them', () => {
    expect([...matchDialogueRuns([mark('"', '"'), null, mark('"', '"')])]).toEqual([[0, 2]])
  })

  it('keeps a mark opened inside an open run literal', () => {
    const runs = matchDialogueRuns([mark('"', '"'), mark('「', '」'), mark('"', '"')])
    expect([...runs]).toEqual([[0, 2]])
  })

  it('drops a run left open at the end of the block', () => {
    expect([...matchDialogueRuns([mark('"', '"'), null])]).toEqual([])
  })

  it('never opens on a close-only bracket', () => {
    expect([...matchDialogueRuns([mark('」', null), mark('『', '』'), mark('』', null)])]).toEqual([[1, 2]])
  })
})

describe('MarkdownText roleplay mode off', () => {
  it('decorates nothing and matches the undecorated render', () => {
    const off = renderScene(SCENE, false)
    expect(off.querySelector('span')).toBeNull()
    expect(off.querySelector('strong')?.getAttribute('class')).toBeNull()
    expect(off.querySelector('em')?.getAttribute('class')).toBeNull()
    const { container: bare } = render(<MarkdownText text={SCENE} />)
    expect(bare.innerHTML).toBe(off.innerHTML)
  })
})

describe('MarkdownText roleplay mode on', () => {
  it('wraps each closed quote run and leaves the text intact', () => {
    const on = renderScene(SCENE, true)
    expect(dialogue(on)).toEqual(['"You are late,"', '"again."', '"Quoted in a list item,"'])
    expect(on.textContent).toBe(renderScene(SCENE, false).textContent)
  })

  it('carries a run across the inline nodes inside it', () => {
    const on = renderScene('He said "hello **world**" and left.', true)
    expect(dialogue(on)).toEqual(['"hello world"'])
    expect(on.querySelector('span')?.querySelector('strong')?.textContent).toBe('world')
  })

  it('marks emphasis and strong with the same action class', () => {
    const on = renderScene('A **strong** claim and an *emphasised* one.', true)
    const action = on.querySelector('strong')?.className
    expect(action).toBeTruthy()
    expect(on.querySelector('em')?.className).toBe(action)
  })

  it('treats an apostrophe as text, never as a quote', () => {
    const on = renderScene("She said it doesn't matter.", true)
    expect(on.querySelector('span')).toBeNull()
  })

  it('wraps CJK corner brackets and leaves an unmatched bracket literal', () => {
    const on = renderScene('彼は「行こう」と言った。』', true)
    expect(dialogue(on)).toEqual(['「行こう」'])
    expect(on.textContent).toContain('』')
  })

  it('does not carry a run across a block boundary', () => {
    const on = renderScene('An "open quote\n\nand a later" close.', true)
    expect(on.querySelector('span')).toBeNull()
  })
})

describe('roleplay decoration is render-only', () => {
  it('leaves the plain-text projection untouched', () => {
    const projected = extractMarkdownPlainText(SCENE)
    expect(projected).toContain('"You are late," she says, "again."')
    expect(renderScene(SCENE, true).textContent).toBe(renderScene(SCENE, false).textContent)
  })

  it('renders a settled stream the same way a fresh settled render does', () => {
    const streamed = renderScene(SCENE, true, true)
    expect(streamed.textContent).toBe(renderScene(SCENE, true).textContent)
    expect(dialogue(streamed)).toEqual(dialogue(renderScene(SCENE, true)))
  })

  it('renders an unclosed quote as plain text until its closer arrives', () => {
    const { container, rerender } = render(<MarkdownText text={'He said "hello'} roleplay streaming />)
    expect(container.querySelector('span')).toBeNull()
    expect(container.textContent).toContain('"hello')
    rerender(<MarkdownText text={'He said "hello there"'} roleplay streaming />)
    expect(dialogue(container)).toEqual(['"hello there"'])
  })

  it('rebuilds the streaming cache when the mode is switched mid-message', () => {
    const { container, rerender } = render(<MarkdownText text={'She said "go"'} roleplay={false} streaming />)
    expect(container.querySelector('span')).toBeNull()
    rerender(<MarkdownText text={'She said "go"'} roleplay streaming />)
    expect(dialogue(container)).toEqual(['"go"'])
  })
})
