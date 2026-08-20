/**
 * The library store. Its declared actions are the complete mutation API, so
 * these tests pin the transitions that decide what a person sees after a
 * gesture — particularly that closing the page abandons every draft rather
 * than promising a persistence this surface does not have.
 */
import { describe, expect, it } from 'vitest'
import { createLibraryStore } from '../src/client/store.ts'
import { blankCharacter, blankLorebook } from '../src/client/drafts.ts'

const card = blankCharacter('mira', 'Mira')
const book = blankLorebook('harbour', 'Harbour')

function store() {
  return createLibraryStore().create()
}

describe('library store', () => {
  it('starts closed on the character tab with nothing being edited', () => {
    const state = store().getSnapshot()
    expect(state).toEqual({
      open: false,
      tab: 'characters',
      characterDraft: null,
      lorebookDraft: null,
      pendingDelete: null,
    })
  })

  it('opens and closes the page', () => {
    const handle = store()
    handle.actions.open()
    expect(handle.getSnapshot().open).toBe(true)
    handle.actions.close()
    expect(handle.getSnapshot().open).toBe(false)
  })

  it('abandons every draft and pending deletion when the page closes', () => {
    const handle = store()
    handle.actions.open()
    handle.actions.editCharacter(card)
    handle.actions.requestDelete({ kind: 'characters', id: 'mira', name: 'Mira' })
    handle.actions.close()
    const state = handle.getSnapshot()
    expect(state.characterDraft).toBeNull()
    expect(state.pendingDelete).toBeNull()
  })

  it('drops the open draft when the tab changes, so an editor never outlives its list', () => {
    const handle = store()
    handle.actions.editCharacter(card)
    handle.actions.setTab('lorebooks')
    expect(handle.getSnapshot().characterDraft).toBeNull()
    expect(handle.getSnapshot().tab).toBe('lorebooks')
  })

  it('keeps at most one editor open at a time', () => {
    const handle = store()
    handle.actions.editCharacter(card)
    handle.actions.editLorebook(book)
    expect(handle.getSnapshot().characterDraft).toBeNull()
    expect(handle.getSnapshot().lorebookDraft).toEqual(book)
    handle.actions.editCharacter(card)
    expect(handle.getSnapshot().lorebookDraft).toBeNull()
  })

  it('patches only the named fields of the open draft', () => {
    const handle = store()
    handle.actions.editCharacter(card)
    handle.actions.patchCharacter({ name: 'Mira Vell' })
    expect(handle.getSnapshot().characterDraft).toEqual({ ...card, name: 'Mira Vell' })
  })

  it('ignores a patch with no draft open rather than inventing one', () => {
    const handle = store()
    handle.actions.patchCharacter({ name: 'Mira Vell' })
    handle.actions.patchLorebook({ name: 'Harbour' })
    expect(handle.getSnapshot().characterDraft).toBeNull()
    expect(handle.getSnapshot().lorebookDraft).toBeNull()
  })

  it('patches a lorebook draft and closes it on demand', () => {
    const handle = store()
    handle.actions.editLorebook(book)
    handle.actions.patchLorebook({ description: 'Ports and tides.' })
    expect(handle.getSnapshot().lorebookDraft?.description).toBe('Ports and tides.')
    handle.actions.closeLorebook()
    expect(handle.getSnapshot().lorebookDraft).toBeNull()
  })

  it('closes a character draft on demand', () => {
    const handle = store()
    handle.actions.editCharacter(card)
    handle.actions.closeCharacter()
    expect(handle.getSnapshot().characterDraft).toBeNull()
  })

  it('holds a pending deletion until it is confirmed or cancelled', () => {
    const handle = store()
    const pending = { kind: 'characters', id: 'mira', name: 'Mira' } as const
    handle.actions.requestDelete(pending)
    expect(handle.getSnapshot().pendingDelete).toEqual(pending)
    handle.actions.cancelDelete()
    expect(handle.getSnapshot().pendingDelete).toBeNull()
  })
})
