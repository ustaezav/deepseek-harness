# @deepseek-ai/dsh-client-ui-roleplay-library

English | [中文](README.zh.md)

The browser half of the character library: an entry at the sidebar foot that opens a full-frame page for authoring character cards and lorebooks, over the `characterLibrary` Host Remote.

This is the surface that makes the roleplay feature usable without editing a file. Everything a card carries is editable here — including its opening scene, and including a read-only view of the fields an import preserved.

## Registrations

| Registration | Slot | Declared by |
|---|---|---|
| `LibraryLauncher` — opens the page | `sidebar.footer.action` | `dsh-client-ui-sidebar` |
| `LibraryOverlay` — the page | `shell.overlay` | `dsh-client-ui-layout` |
| `PinnedSection` — pinned characters | `sidebar.sections` | `dsh-client-ui-sidebar` |

Every target slot belongs to another package, so each goes through `ctx.slots.inject(name, …)`: apply order is unconstrained and a business service is not a declaration barrier. The entry and the page share one store handle, which is the entire reason the open state is a store rather than component state — the entry writes it and the page reads it.

## Pinned characters

A pinned card gets a row in the sidebar above the session list; clicking it plays that card in the current session. The whole selection is replaced on write, so the current one is read first and only `characterId` changes — a pin click that sent the card alone would silently discard the lorebooks, skills, and instruction override chosen in the selection panel. With no current session the row writes nothing: the sidebar has no notice surface, and there is nothing to write to.

The pin set is a browser preference, not model-visible state. It changes no request and appends to no session log, so it lives in neither the session log nor the `roleplay` storage domain — it is the snapshot store's own localStorage arm, which needs no host namespace and disables itself rather than failing when storage is unavailable. Because it is per browser, it cannot observe a deletion made elsewhere: a pinned id that no longer resolves to a card contributes no row rather than an unclickable ghost.

## Playing a card, and choosing the opening

Play on a card in the gallery asks which opening the session should start from before recording anything: the card's own `first_mes`, any entry of its `alternate_greetings` — a field stored and round-tripped since the codec landed and read by nothing until now — or one composed from the card, its memories, and an optional instruction. Starting on the card's own greeting is the default, so Play then Start behaves exactly as a single click did before.

The picker lives here rather than in the roleplay selection panel, and that is the whole reason it works. The panel is a session-scoped view: no session, no tab, and by the time a session exists the card is already playing and its greeting is already spoken. Play is the one moment an opening can still be chosen.

The session is resolved *before* the picker opens, because composing is session-scoped — the compose call appends its request record to a session, and a card a person clicked has none until the play begins. Abandoning the picker leaves that session as `sessionToPlayIn` found it, blank and reusable, so cancelling costs nothing but the compose records already written.

A composed opening is previewed and editable in place, and an edit keeps its composed origin. The card and alternate options are read-only: an edited alternate is neither the card's text nor a composed one, and recording it under card provenance would be false. Standing copy above the preview says what accepting grants — the text becomes words the character has already spoken, which the model then treats as its own turn.

The pinned sidebar rail is deliberately **not** part of this. It stays a single click that starts on the card's own opening, because a quick-launch rail that opens a modal is no longer a quick launch.

## Browsing the library

The characters tab is a gallery of portraits, not a list of names. A card carries an image its author drew, and a person looking for someone to play recognises the face before they read the name; a 32px thumbnail beside a row of buttons wasted the one thing these records have that most records do not. The portrait and the name are a single control, because a person aims at whichever of the two their eye landed on. A card with no portrait stands on its first grapheme rather than a broken image or an invented silhouette.

Lorebooks keep a list. They carry no image, so a tile would be a large empty rectangle above a name.

Each record offers Play as a permanent control and everything else behind an overflow: edit, duplicate, pin, both exports, and delete. Six buttons per record put a destructive action in the same rank as duplicate and made every row two lines tall. Only one record's overflow is open at a time, so a verb is never ambiguous about which record it addresses.

Search narrows by name, case-folded, matching anywhere in the name. It is deliberately not ranked: a library is browsed by the name a person already remembers, and a ranking nobody asked for would bury an exact match under a fuzzy one. A search that matches nothing says so with the query in it, rather than showing the empty-library sentence, which would read as data loss.

The editor takes a right column only while a record is being edited; otherwise the records own the full width and the gallery reflows to more tiles. The empty column says it is waiting for a pick, because an unexplained blank half-page reads as something that failed to load.

## State channels

- **Store** (`createLibraryStore`) — open/closed, the active tab, the record being edited, and any pending deletion. Editing state has to survive a remount of the page component.
- **Local component state** — the record lists themselves. The page is their only reader and re-reads them after every successful write.
- **Injected callbacks** — every read and write, resolved from `ctx.remote.characterLibrary` in the apply closure. The generated face wraps each reply in the carrier envelope; the injected wrappers unwrap it into a value or a rejection, so the page has one failure path.

Records are business data and stay out of the store by the layering rule: the object layer owns them, and a store would make the browser a second authority over data the Host validates.

## Reload behaviour

The page has no URL and does not survive a reload — `shell.overlay` is a layer, not a route. Closing the page discards every draft for the same reason: keeping one alive would promise a persistence this surface cannot deliver. Nothing here stores "was open".

## Import and export

The page is where a SillyTavern card or world-info file enters the library and where a stored record leaves it. Picking a file reads its bytes, base64-encodes them, and hands them to `ctx.remote.characterCodec`; the Host owns the format, the identity, and the validation. An export comes back the same way and is handed to the browser's download manager as a blob, through the anchor-with-`download` mechanism the Session export path uses.

A file arrives three ways: the picker, a drop anywhere on the page, or a paste. All three land on the same Host import, so the only thing that differs is how the bytes were handed over.

Which reader a dropped file gets is decided by the tab a person is looking at, which is what makes a drop target workable at all — a character card and a world-info file are both `.json`, and the open tab is the only unambiguous statement of intent available at drop time. The drag highlight covers the whole page rather than a bordered box, because the whole page is the target.

A paste takes a file when the clipboard holds one and JSON text when it does not. Text that does not open with `{` or `[` is ignored rather than reported: a person pastes into an open page by accident, and an error notice for that would train them to ignore real ones. What counts as a *valid* card stays the Host's judgement — the browser only decides whether the text is worth handing over. Pasted text carries no filename, so a pasted lorebook takes a translated stand-in name.

PNG export is offered only for a card whose row carries an avatar: a card with no image has nothing to embed the card in, and this harness will not invent a portrait to fill the gap.

## Model Experience

None, as this package is the browser half of a human authoring surface: it registers no tool, prompt, or session event, and a card reaches a model only once a session selects it.

#### KV Cache effect

Independent: nothing this package renders or writes enters a model request. Editing a card that a live session already selected changes what that session's prompt row renders on its next assembly, and the cache consequence belongs to that row.

## Known Limitations and Deferred Work

- **A composed opening is not kept anywhere** — it belongs to the session that recorded it. There is no history of attempts, nothing writes `alternate_greetings`, and composing again replaces the held draft.
- **Composing needs a configured route and a key** — the opening-compose row's `provider`/`model` pair is required config, because the call runs on a session that has sent nothing and has no routed request to reuse. Without it the deployment fails at load rather than at the click.

- **One file at a time** — the picker, a drop, and a paste each take a single card or world-info file, because a partial failure over a folder would leave the library in a state nobody asked for.
- **The page is not a route** — it cannot be linked to, and a reload closes it. The shell declares no routing surface to restore into, and a half-implemented route would be worse than none.
- **`extensions` is visible but not editable** — the point of those fields is that they survive a round trip untouched, which hand-editing would defeat. A card that needs one changed has to be edited outside this tool.
- **Avatars are pasted as `data:` URIs** — there is no file picker, so an avatar arrives as text a person supplies.
- **No concurrent-edit story** — a save writes the whole record. Two browsers editing one card race, and the last write wins.
