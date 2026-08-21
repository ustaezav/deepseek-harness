/**
 * The library page: a full-frame surface over the shell with the record list
 * on the left and the editor on the right.
 *
 * It renders nothing while closed. The overlay layer is click-through by
 * design, so the page opts back into pointer events only when it is showing —
 * otherwise a closed library would swallow clicks meant for the app beneath.
 *
 * Records are read here, in local state, because this component is their only
 * reader and they are re-read after every successful write. Nothing about the
 * library survives a reload: the overlay is not a route, and pretending
 * otherwise would promise a restore the shell cannot perform.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button, RiskConfirmation, base64FromBytes, bytesFromBase64, downloadBlob,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { CharacterCard, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'
import { CharacterEditor } from './CharacterEditor.tsx'
import { LorebookEditor } from './LorebookEditor.tsx'
import { RecordList, type RecordRow } from './RecordList.tsx'
import {
  blankCharacter,
  blankLorebook,
  characterDraft,
  duplicateCharacter,
  duplicateLorebook,
} from './drafts.ts'
import type { LibraryOverlayProps } from './slots.ts'
import css from './LibraryOverlay.module.css'

/** Suffix marking a duplicated record, so two rows are never indistinguishable. */
const COPY_SUFFIX = ' (2)'

/**
 * The message a failed operation shows. A wire failure has no translated
 * form, so the Host's own sentence is carried through inside a translated
 * frame rather than replaced by a generic apology.
 * @param error - whatever the rejected promise carried.
 * @returns a readable single line.
 */
function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Render the character library page. */
export function LibraryOverlay(props: LibraryOverlayProps) {
  const {
    t, useStore, actions,
    listCharacters, putCharacter, deleteCharacter,
    listLorebooks, putLorebook, deleteLorebook,
    listMemories, deleteMemory, memoryCeilings,
    importCard, exportCard, importLorebook, exportLorebook,
    newId, usePins, togglePin, playCharacter,
  } = props
  const pinned = usePins(value => value)
  const open = useStore(state => state.open)
  const tab = useStore(state => state.tab)
  const characterDraftState = useStore(state => state.characterDraft)
  const lorebookDraftState = useStore(state => state.lorebookDraft)
  const pendingDelete = useStore(state => state.pendingDelete)

  const [characters, setCharacters] = useState<CharacterCard[]>([])
  const [lorebooks, setLorebooks] = useState<Lorebook[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const filePicker = useRef<HTMLInputElement | null>(null)

  const reload = useCallback(async () => {
    try {
      const [nextCharacters, nextLorebooks] = await Promise.all([listCharacters(), listLorebooks()])
      setCharacters(nextCharacters)
      setLorebooks(nextLorebooks)
      setFailure(null)
    } catch (error) {
      setFailure(t('error.load', { message: reason(error) }))
    }
  }, [listCharacters, listLorebooks, t])

  useEffect(() => {
    if (open) void reload()
  }, [open, reload])

  if (!open) return null

  const run = async (
    operation: () => Promise<unknown>,
    failureKey: 'error.save' | 'error.delete' | 'error.import' | 'error.export' | 'error.play',
  ) => {
    setBusy(true)
    try {
      await operation()
      await reload()
      setFailure(null)
    } catch (error) {
      setFailure(t(failureKey, { message: reason(error) }))
    } finally {
      setBusy(false)
    }
  }

  /**
   * Read one picked file into the library. The file's own extension decides
   * which reader the Host uses; a lorebook takes its display name from the
   * filename, because the world-info format carries none.
   */
  const importPicked = (file: File): void => {
    void run(async () => {
      const base64 = base64FromBytes(new Uint8Array(await file.arrayBuffer()))
      const stem = file.name.replace(/\.[^.]+$/, '')
      if (tab === 'lorebooks') await importLorebook(base64, stem)
      else await importCard(base64, file.name.toLowerCase().endsWith('.png') ? 'png' : 'json')
    }, 'error.import')
  }

  /** Write one record out and hand the bytes to the browser's download manager. */
  const exportRecord = (id: string, format: 'json' | 'png'): void => {
    void run(async () => {
      const file = tab === 'lorebooks' ? await exportLorebook(id) : await exportCard(id, format)
      downloadBlob(bytesFromBase64(file.base64), file.filename, file.mediaType)
    }, 'error.export')
  }

  const characterRows: RecordRow[] = characters.map(card => ({
    id: card.id,
    title: card.name,
    subtitle: t('list.updatedAt', { time: new Date(card.updatedAt).toLocaleString() }),
    ...card.avatar === undefined ? {} : { avatar: card.avatar },
  }))
  const lorebookRows: RecordRow[] = lorebooks.map(book => ({
    id: book.id,
    title: book.name,
    subtitle: t('list.entryCount', { n: book.entries.length }),
  }))

  const requestDelete = (kind: 'characters' | 'lorebooks', id: string): void => {
    const rows = kind === 'characters' ? characterRows : lorebookRows
    const row = rows.find(candidate => candidate.id === id)
    if (row === undefined) return
    setAcknowledged(false)
    actions.requestDelete({ kind, id, name: row.title })
  }

  const confirmDelete = (): void => {
    if (pendingDelete === null) return
    const { kind, id } = pendingDelete
    actions.cancelDelete()
    void run(
      () => kind === 'characters' ? deleteCharacter(id) : deleteLorebook(id),
      'error.delete',
    )
  }

  return (
    <section className={css.page} aria-label={t('page.title')}>
      <header className={css.header}>
        <h2 className={css.heading}>{t('page.title')}</h2>
        <nav className={css.tabs}>
          <Button
            variant={tab === 'characters' ? 'primary' : 'ghost'}
            size="sm"
            aria-pressed={tab === 'characters'}
            onClick={() => { actions.setTab('characters') }}
          >
            {t('tab.characters')}
          </Button>
          <Button
            variant={tab === 'lorebooks' ? 'primary' : 'ghost'}
            size="sm"
            aria-pressed={tab === 'lorebooks'}
            onClick={() => { actions.setTab('lorebooks') }}
          >
            {t('tab.lorebooks')}
          </Button>
        </nav>
        <Button size="sm" aria-label={t('page.close')} onClick={() => { actions.close() }}>✕</Button>
      </header>

      {failure !== null && <p className={css.failure} role="alert">{failure}</p>}

      <div className={css.panes}>
        <div className={css.listPane}>
          <div className={css.listActions}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (tab === 'characters') actions.editCharacter(blankCharacter(newId(), t('character.new')))
                else actions.editLorebook(blankLorebook(newId(), t('lorebook.new')))
              }}
            >
              {t('action.create')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => { filePicker.current?.click() }}
            >
              {t('action.import')}
            </Button>
            <input
              ref={filePicker}
              className={css.filePicker}
              type="file"
              accept={tab === 'characters' ? '.json,.png' : '.json'}
              aria-label={t('action.import')}
              onChange={(event) => {
                const file = event.target.files?.[0]
                // Clearing the value lets the same file be picked twice in a
                // row; without it the second pick fires no change event.
                event.target.value = ''
                if (file !== undefined) importPicked(file)
              }}
            />
          </div>
          {tab === 'characters'
            ? (
              <RecordList
                rows={characterRows}
                emptyText={t('list.empty.characters')}
                t={t}
                onEdit={(id) => {
                  const card = characters.find(candidate => candidate.id === id)
                  if (card !== undefined) actions.editCharacter(characterDraft(card))
                }}
                onDuplicate={(id) => {
                  const card = characters.find(candidate => candidate.id === id)
                  if (card === undefined) return
                  void run(
                    () => putCharacter(duplicateCharacter(card, newId(), COPY_SUFFIX)),
                    'error.save',
                  )
                }}
                onExport={exportRecord}
                onPlay={(id) => {
                  void run(async () => {
                    await playCharacter(id)
                    actions.close()
                  }, 'error.play')
                }}
                pinned={pinned}
                onTogglePin={togglePin}
                onDelete={(id) => { requestDelete('characters', id) }}
              />
            )
            : (
              <RecordList
                rows={lorebookRows}
                emptyText={t('list.empty.lorebooks')}
                t={t}
                onEdit={(id) => {
                  const book = lorebooks.find(candidate => candidate.id === id)
                  if (book !== undefined) actions.editLorebook(book)
                }}
                onDuplicate={(id) => {
                  const book = lorebooks.find(candidate => candidate.id === id)
                  if (book === undefined) return
                  void run(
                    () => putLorebook(duplicateLorebook(book, newId(), COPY_SUFFIX)),
                    'error.save',
                  )
                }}
                onExport={exportRecord}
                onDelete={(id) => { requestDelete('lorebooks', id) }}
              />
            )}
        </div>

        <div className={css.editorPane}>
          {characterDraftState !== null && (
            <CharacterEditor
              draft={characterDraftState}
              t={t}
              newId={newId}
              saving={busy}
              onPatch={(patch) => { actions.patchCharacter(patch) }}
              onSave={() => {
                void run(() => putCharacter(characterDraftState), 'error.save')
                  .then(() => { actions.closeCharacter() })
              }}
              onCancel={() => { actions.closeCharacter() }}
              memories={{ listMemories, deleteMemory, memoryCeilings }}
            />
          )}
          {lorebookDraftState !== null && (
            <LorebookEditor
              draft={lorebookDraftState}
              t={t}
              newId={newId}
              saving={busy}
              onPatch={(patch) => { actions.patchLorebook(patch) }}
              onSave={() => {
                void run(() => putLorebook(lorebookDraftState), 'error.save')
                  .then(() => { actions.closeLorebook() })
              }}
              onCancel={() => { actions.closeLorebook() }}
            />
          )}
        </div>
      </div>

      <RiskConfirmation
        open={pendingDelete !== null}
        title={t(pendingDelete?.kind === 'lorebooks'
          ? 'delete.lorebook.title'
          : 'delete.character.title')}
        description={t(
          pendingDelete?.kind === 'lorebooks'
            ? 'delete.lorebook.description'
            : 'delete.character.description',
          { name: pendingDelete?.name ?? '' },
        )}
        acknowledgeLabel={t('delete.acknowledge')}
        cancelLabel={t('action.cancel')}
        confirmLabel={t('delete.confirm')}
        acknowledged={acknowledged}
        onAcknowledgedChange={setAcknowledged}
        onCancel={() => { actions.cancelDelete() }}
        onConfirm={confirmDelete}
      />
    </section>
  )
}
