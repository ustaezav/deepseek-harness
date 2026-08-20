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

## State channels

- **Store** (`createLibraryStore`) — open/closed, the active tab, the record being edited, and any pending deletion. Editing state has to survive a remount of the page component.
- **Local component state** — the record lists themselves. The page is their only reader and re-reads them after every successful write.
- **Injected callbacks** — every read and write, resolved from `ctx.remote.characterLibrary` in the apply closure. The generated face wraps each reply in the carrier envelope; the injected wrappers unwrap it into a value or a rejection, so the page has one failure path.

Records are business data and stay out of the store by the layering rule: the object layer owns them, and a store would make the browser a second authority over data the Host validates.

## Reload behaviour

The page has no URL and does not survive a reload — `shell.overlay` is a layer, not a route. Closing the page discards every draft for the same reason: keeping one alive would promise a persistence this surface cannot deliver. Nothing here stores "was open".

## Import and export

The page is where a SillyTavern card or world-info file enters the library and where a stored record leaves it. Picking a file reads its bytes, base64-encodes them, and hands them to `ctx.remote.characterCodec`; the Host owns the format, the identity, and the validation. An export comes back the same way and is handed to the browser's download manager as a blob, through the anchor-with-`download` mechanism the Session export path uses.

The file picker is the only way in. A drop target would have to guess which tab a dropped file belongs to, and a character card and a world-info file are both `.json`.

PNG export is offered only for a card whose row carries an avatar: a card with no image has nothing to embed the card in, and this harness will not invent a portrait to fill the gap.

## Model Experience

None, as this package is the browser half of a human authoring surface: it registers no tool, prompt, or session event, and a card reaches a model only once a session selects it.

#### KV Cache effect

Independent: nothing this package renders or writes enters a model request. Editing a card that a live session already selected changes what that session's prompt row renders on its next assembly, and the cache consequence belongs to that row.

## Known Limitations and Deferred Work

- **One file at a time** — the picker takes a single card or world-info file per import, because a partial failure over a folder would leave the library in a state nobody asked for.
- **The page is not a route** — it cannot be linked to, and a reload closes it. The shell declares no routing surface to restore into, and a half-implemented route would be worse than none.
- **`extensions` is visible but not editable** — the point of those fields is that they survive a round trip untouched, which hand-editing would defeat. A card that needs one changed has to be edited outside this tool.
- **Avatars are pasted as `data:` URIs** — there is no file picker, so an avatar arrives as text a person supplies.
- **No concurrent-edit story** — a save writes the whole record. Two browsers editing one card race, and the last write wins.
