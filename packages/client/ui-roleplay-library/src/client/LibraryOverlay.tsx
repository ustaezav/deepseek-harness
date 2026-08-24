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
import clsx from 'clsx'
import {
  Button, IconCloseOutline16, IconDownloadOutline16, IconPlusOutline16, IconSearchOutline16,
  Input, RiskConfirmation, base64FromBytes, bytesFromBase64, downloadBlob,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { CharacterCard, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'
import { CardGrid } from './CardGrid.tsx'
import { CharacterEditor } from './CharacterEditor.tsx'
import { LorebookEditor } from './LorebookEditor.tsx'
import { RecordList } from './RecordList.tsx'
import type { RecordActions as Verbs, RecordRow } from './records.ts'
import { payloadFromTransfer } from './import-sources.ts'
import {
  blankCharacter,
  blankLorebook,
  characterDraft,
  duplicateCharacter,
  duplicateLorebook,
} from './drafts.ts'
import type { LibraryOverlayProps } from './slots.ts'
import { chosenOpening, OpeningPicker } from './OpeningPicker.tsx'
import type { CardOpenings, OpeningChoice, SessionOpening } from './opening-slots.ts'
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
    newId, usePins, togglePin,
    beginPlay, composeOpening, commitPlay, cancelPlay,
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
  // The card whose opening is being chosen. The play it belongs to is held in
  // the apply closure; this is only what the modal draws.
  const [opening, setOpening] = useState<CharacterCard | null>(null)
  const [choice, setChoice] = useState<OpeningChoice>({ kind: 'card' })
  const [draft, setDraft] = useState<SessionOpening | null>(null)
  const [composing, setComposing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [composeFailure, setComposeFailure] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // Drag events fire for every child the pointer crosses, so the highlight
  // follows a depth count rather than the last enter/leave it happened to see.
  const [dropping, setDropping] = useState(false)
  const dragDepth = useRef(0)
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

  /**
   * Read one dropped or pasted document into the library. Text has no filename
   * to read a format or a lorebook name from, so it is always JSON and takes a
   * translated stand-in name.
   */
  const importText = (text: string): void => {
    void run(async () => {
      const base64 = base64FromBytes(new TextEncoder().encode(text))
      if (tab === 'lorebooks') await importLorebook(base64, t('import.pasted'))
      else await importCard(base64, 'json')
    }, 'error.import')
  }

  /** Take whatever a drop or a paste carried, if it carried anything usable. */
  const importTransfer = (data: DataTransfer | null): void => {
    const payload = payloadFromTransfer(data)
    if (payload === undefined) return
    if (payload.kind === 'file') importPicked(payload.file)
    else importText(payload.text)
  }

  // The paste listener is on the document because the library page holds no
  // focus of its own: a person pastes a card with the page merely open.
  useEffect(() => {
    if (!open) return
    const onPaste = (event: ClipboardEvent) => { importTransfer(event.clipboardData) }
    document.addEventListener('paste', onPaste)
    return () => { document.removeEventListener('paste', onPaste) }
  })

  if (!open) return null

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

  // Search is a plain name contains, case-folded. A library is browsed by the
  // name a person remembers, and anything cleverer would rank matches nobody
  // asked to have ranked.
  const needle = query.trim().toLocaleLowerCase()
  const matching = (rows: readonly RecordRow[]): RecordRow[] => needle.length === 0
    ? [...rows]
    : rows.filter(row => row.title.toLocaleLowerCase().includes(needle))

  const emptyFor = (key: 'list.empty.characters' | 'list.empty.lorebooks'): string =>
    needle.length === 0 ? t(key) : t('list.empty.search', { query: query.trim() })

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

  const characterVerbs: Verbs = {
    onEdit: (id) => {
      const card = characters.find(candidate => candidate.id === id)
      if (card !== undefined) actions.editCharacter(characterDraft(card))
    },
    onDuplicate: (id) => {
      const card = characters.find(candidate => candidate.id === id)
      if (card === undefined) return
      void run(() => putCharacter(duplicateCharacter(card, newId(), COPY_SUFFIX)), 'error.save')
    },
    onDelete: (id) => { requestDelete('characters', id) },
    onExport: exportRecord,
    onPlay: (id) => {
      const card = characters.find(candidate => candidate.id === id)
      if (card === undefined) return
      void run(async () => {
        // The session is resolved before the picker opens because composing
        // appends its request to one. A card with no session to play in plays
        // nothing, exactly as before.
        if (!await beginPlay(id)) return
        setChoice({ kind: 'card' })
        setDraft(null)
        setComposeFailure(null)
        setOpening(card)
      }, 'error.play')
    },
    pinned,
    onTogglePin: togglePin,
  }

  const lorebookVerbs: Verbs = {
    onEdit: (id) => {
      const book = lorebooks.find(candidate => candidate.id === id)
      if (book !== undefined) actions.editLorebook(book)
    },
    onDuplicate: (id) => {
      const book = lorebooks.find(candidate => candidate.id === id)
      if (book === undefined) return
      void run(() => putLorebook(duplicateLorebook(book, newId(), COPY_SUFFIX)), 'error.save')
    },
    onDelete: (id) => { requestDelete('lorebooks', id) },
    onExport: exportRecord,
  }

  const editing = characterDraftState !== null || lorebookDraftState !== null

  return (
    <section
      className={css.page}
      aria-label={t('page.title')}
      onDragEnter={(event) => {
        if (payloadFromTransfer(event.dataTransfer) === undefined && event.dataTransfer.items.length === 0) return
        dragDepth.current += 1
        setDropping(true)
      }}
      onDragOver={(event) => { event.preventDefault() }}
      onDragLeave={() => {
        dragDepth.current -= 1
        if (dragDepth.current <= 0) {
          dragDepth.current = 0
          setDropping(false)
        }
      }}
      onDrop={(event) => {
        event.preventDefault()
        dragDepth.current = 0
        setDropping(false)
        importTransfer(event.dataTransfer)
      }}
    >
      {dropping && (
        <div className={css.dropVeil} aria-hidden="true">
          <span className={css.dropHint}>
            <IconDownloadOutline16 />
            {t('drop.hint')}
          </span>
        </div>
      )}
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
        <Button
          size="sm"
          aria-label={t('page.close')}
          icon={<IconCloseOutline16 />}
          onClick={() => { actions.close() }}
        />
      </header>

      {failure !== null && <p className={css.failure} role="alert">{failure}</p>}

      <div className={clsx(css.panes, editing && css.panesEditing)}>
        <div className={css.listPane}>
          <div className={css.listActions}>
            <Input
              className={css.search as string}
              type="search"
              icon={<IconSearchOutline16 />}
              aria-label={t('search.label')}
              placeholder={t('search.placeholder')}
              value={query}
              onChange={(event) => { setQuery(event.target.value) }}
            />
            <Button
              variant="outline"
              size="sm"
              icon={<IconPlusOutline16 />}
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
              <CardGrid
                rows={matching(characterRows)}
                emptyText={emptyFor('list.empty.characters')}
                selectedId={characterDraftState?.id ?? null}
                t={t}
                verbs={characterVerbs}
              />
            )
            : (
              <RecordList
                rows={matching(lorebookRows)}
                emptyText={emptyFor('list.empty.lorebooks')}
                selectedId={lorebookDraftState?.id ?? null}
                t={t}
                verbs={lorebookVerbs}
              />
            )}
        </div>

        <div className={css.editorPane}>
          {!editing && (
            <p className={css.editorEmpty}>
              {t(tab === 'characters' ? 'editor.empty.characters' : 'editor.empty.lorebooks')}
            </p>
          )}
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

      {opening !== null && (
        <OpeningPicker
          openings={openingsOf(opening)}
          draft={draft}
          choice={choice}
          composing={composing}
          starting={starting}
          failure={composeFailure}
          t={t}
          onChoose={setChoice}
          onCompose={(instruction) => {
            setComposeFailure(null)
            setComposing(true)
            const typed = instruction.trim()
            void (async () => {
              try {
                setDraft(await composeOpening(typed.length === 0 ? undefined : typed))
              } catch (error) {
                setComposeFailure(t('opening.failure.compose', { message: reason(error) }))
              } finally {
                setComposing(false)
              }
            })()
          }}
          onEdit={setDraft}
          onAccept={() => {
            setStarting(true)
            void (async () => {
              try {
                await commitPlay(chosenOpening(choice, openingsOf(opening), draft, opening.id))
                setOpening(null)
                actions.close()
              } catch (error) {
                setFailure(t('error.play', { message: reason(error) }))
              } finally {
                setStarting(false)
              }
            })()
          }}
          onCancel={() => {
            cancelPlay()
            setOpening(null)
          }}
        />
      )}
    </section>
  )
}

/**
 * The openings one card carries, reduced to what the picker renders.
 * @param card - the card about to be played.
 * @returns its own greeting and its alternates, in card order.
 */
function openingsOf(card: CharacterCard): CardOpenings {
  return { greeting: card.first_mes, alternates: card.alternate_greetings }
}
