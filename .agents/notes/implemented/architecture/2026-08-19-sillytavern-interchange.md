# Agent Note: SillyTavern card and world-info interchange

Status: implemented

English | [中文](2026-08-19-sillytavern-interchange.zh.md)

## Problem

A roleplay library nobody can get their existing characters into is a library nobody uses. The community's characters live as SillyTavern V2 and V3 cards — JSON, or a PNG with the card in a text chunk — and its lore lives as world-info JSON. Reading those formats is easy; reading them *without quietly dropping half the file* is the actual problem, because both specs are extensible and every real card carries fields this harness has never heard of.

## Decision

`@deepseek-ai/dsh-roleplay-character-sillytavern` is a Provider over the library's Definition: a pure codec plus the `@Remote` verbs the browser calls. The library does not learn that this format exists, so a second format arrives later as a second package over the same records rather than as another branch inside the store.

**Everything unmodeled is kept, at the position it came from.** A `data` member the harness does not map goes to `extensions.dsh_roleplay.unmapped`; `data.extensions` members pass through untouched; the source `spec` and `spec_version` are remembered so a V3 card leaves as V3 with its `character_book`, `assets`, and `nickname` back at the top of `data`. Field-by-field assertions pass while silently dropping unknown data, so every test ends in a round-trip comparison against the document itself — which is what makes "no data loss" a property rather than a claim.

**`initialScene` travels the other way through the same convention.** SillyTavern has no equivalent, so export writes it under `extensions.dsh_roleplay.initialScene`. Every tool in this ecosystem carries unknown `extensions` members through untouched — exactly what this codec relies on in the other direction — so a card can visit another editor and come home with its opening scene. A foreign card has no such key and imports with an empty one.

**Identity is resolved by a callback, not a parameter.** The formats carry none, so `parseCard(document, mintId)` calls `mintId(name)` only when the document has no stored id. A card this library exported returns to its own record; a foreign card takes a free identity derived from its name, walking `stem`, `stem-2`, `stem-3` past anything already stored. Re-importing an edited export is therefore an update, and importing someone else's card of the same name is a second row — never a silent overwrite of work nobody asked to replace.

**The Remotes live on this package's own service, not on `ctx.characterLibrary`.** The plan put them on the library service; that would invert the dependency, since the codec must know what a card is and the library must not know what a format is.

**PNG handling is three small dependencies.** `png-chunks-extract`, `png-chunks-encode`, and `png-chunk-text` are maintained and MIT, and hand-rolling this would mean owning a CRC implementation and its tests for nothing. They are CommonJS with no bundled types, so the package carries ambient declarations stating exactly the surface it calls.

**Bytes cross the wire base64-encoded.** The Typert boundary is JSON and cannot carry a byte array. The browser encodes a picked file and decodes an export, through helpers that now live in `dsh-client-ui-primitives` beside `writeClipboard` — the existing home for a Cordis-free browser side effect.

## Alternatives considered

**Normalising unknown fields into a flat `extensions` bag.** Rejected: export could then no longer tell a member that came from `data.extensions` from one that came from the top of `data`, so a round-trip would move fields even while keeping their values. The two are kept distinguishable instead.

**Always exporting V2**, the spec every reader understands. Rejected for imported cards: a V3 card would come back with `character_book` and `assets` buried inside `extensions`, which is lossless in content but wrong in shape for the next V3 reader. Cards authored here still leave as V2, because they have no other spec to claim.

**Minting identities with `crypto.randomUUID`**, as the library page does for records a person creates. Rejected: a name-derived identity makes the storage key legible and makes the "same card twice" case visible, and the uniqueness walk covers the collision a UUID was avoiding.

**A drag-and-drop target on the library page.** Rejected: a character card and a world-info file are both `.json`, so a drop would have to guess which tab it belongs to. The file picker states the tab by construction.

**Reading a V3 card's embedded `character_book` into a library lorebook.** Deferred here and since shipped: [a card's embedded lorebook becomes a library record](2026-08-19-card-embedded-lorebook-import.md) owns that decision, including the identity and the card-to-book link this note lacked.

## Consequences

An import is one file at a time. A partial failure over a folder would leave a library in a state nobody asked for, and nothing here can roll one back.

A PNG export needs a PNG avatar. A card without one fails loud and is told to export JSON, rather than being handed a portrait this harness invented — which is the same discipline the scene re-seed follows.

The fixtures are built to the published V2 and V3 specifications rather than taken from a real export. They exercise the documented shapes; a tool that writes something the spec does not describe is not covered, and the risk assessment for this work called real exports the authority. That gap is real and is recorded in the package's limitations.

## Testing

`packages/roleplay/character-sillytavern/tests/codec.spec.ts` drives the pure functions over the four fixtures and ends every case in a round-trip comparison. `interchange.spec.ts` drives the Remotes over a real library on real storage, because which identity an import lands under is a library property and not a codec one. `packages/client/ui-roleplay-library/tests/library-page.client.spec.tsx` covers the picker deciding `json` versus `png` from the filename, the lorebook taking its name from the file, a refused import naming what the Host said, and PNG export being offered only for a row with an avatar.

## Related

- [Roleplay scene state](2026-08-18-roleplay-scene-state.md) owns `initialScene`, the one field this codec has to invent a home for.
