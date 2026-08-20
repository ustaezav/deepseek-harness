# @deepseek-ai/dsh-roleplay-character-sillytavern

English | [中文](README.zh.md)

Read and write the formats the roleplay community already uses: SillyTavern V2 and V3 character cards, as JSON or as a PNG carrying the card in a text chunk, and world-info lorebooks as JSON.

The codec is pure — documents and bytes in, records out, and back — so its one real claim is testable without a running library. That claim is that a card survives the trip: a field this harness has never heard of goes in, and the same field comes out, at the position it came from.

## What round-trips, and how

Every card is an envelope (`spec`, `spec_version`, `data`) around a field set this harness models almost exactly, because the library's own record was named after it. The mapping is therefore near-identity, and the interesting part is what happens to everything else:

| In the document | In the library record |
| --- | --- |
| A modeled `data` field | The record field of the same name |
| Any other `data` member | `extensions.dsh_roleplay.unmapped`, verbatim |
| `data.extensions` members | `extensions`, verbatim |
| `spec` and `spec_version` | `extensions.dsh_roleplay`, so export re-emits the same spec |
| `data.character_book` | A library lorebook, plus `extensions.dsh_roleplay.lorebookId` naming it |

Export reverses each row exactly. A card that arrived as V3 leaves as V3 with its `character_book`, `assets`, and `nickname` back at the top of `data`; a card authored in this harness leaves as V2, the spec every reader understands.

`initialScene` is the one field going the other way: SillyTavern has no equivalent, so export writes it under `extensions.dsh_roleplay.initialScene`. Every tool in this ecosystem carries unknown `extensions` members through untouched — that convention is exactly what this codec relies on in the other direction — so a card can visit another editor and come back with its opening scene intact. A foreign card has no such key and imports with an empty opening scene.

## The embedded lorebook

A card may carry its own lorebook as `data.character_book`, whose `entries` is an array rather than the index-keyed object a standalone world-info file uses. Import stores it as an ordinary library lorebook and writes its identity onto the card, which is what makes its entries selectable for a session; the lorebook identity follows the same free-identity walk the card's does, so a card coming home updates its book instead of adding another.

Export writes the library's copy of that lorebook back into `data.character_book`, so a book edited after import leaves in the state the library holds. A card whose linked lorebook has been deleted still exports the copy it arrived with, which is kept in `unmapped` — the alternative would silently drop a book from a card that plainly had one.

## Identity

The formats carry no library identity. `parseCard` therefore takes a `mintId` callback and calls it only when the document has none, so a card this library exported returns to its own record while a foreign card takes a fresh identity derived from its name. That is what makes re-importing an edited export an update rather than a duplicate, and importing someone else's card of the same name a second row rather than an overwrite.

## PNG cards

A PNG card is an ordinary image whose card JSON rides base64-encoded in a `tEXt` chunk — `chara` for V2, `ccv3` for V3. Import keeps the whole file as the card's avatar, so an imported card still looks like itself and can be written back to a PNG later. Export replaces any existing card chunk rather than adding a second, and inserts it immediately before `IEND`.

A card with no PNG avatar cannot be exported this way. It fails loud and says to export JSON instead, rather than being handed a portrait this harness invented.

Chunk handling is `png-chunks-extract`, `png-chunks-encode`, and `png-chunk-text`. They are small and maintained, and doing it here would mean owning a CRC implementation and its tests for nothing.

## World info

The standalone world-info export is `{ entries: { "0": …, "1": … } }` — an object keyed by decimal index, not an array, and not the same shape as a card's embedded `character_book.entries`, which the V2 spec declares as an array. Entries are read in `insertion_order`, then numeric index, which is the order the format's own readers apply; each entry returns to the index it arrived under. `enable` and `enabled` are both accepted on the way in, because an export from either surface lands in the same reader.

## Failure

Every rejection names what was wrong and imports nothing: an unrecognised `spec` value quoted back, a `data` that is not an object, a card with no name, a payload that is not base64 or not JSON, a PNG with no card chunk, and a world info whose `entries` is not an index-keyed object.

## Model Experience

None, as this package registers no tool and no prompt contribution; an imported card reaches a model only once a session selects it, through the roleplay prompt row.

#### KV Cache effect

Independent: importing or exporting sends nothing to a model. A card a session later selects changes that session's persona, and that cache consequence belongs to the prompt consumer.

## Known Limitations and Deferred Work

- **The fixtures are built to the published specifications, not taken from a real export.** They exercise the documented shapes; a tool that writes something the spec does not describe is not covered.
- **A card links to one embedded lorebook, not several.** The format names a single `character_book`, so that is what import stores and what the card records; a card cannot carry a second book, and linking a card to a lorebook imported separately is not offered.
- **V1 cards are rejected.** A card with no `spec` field is not read; the failure names the specs that are.
- **No batch import.** One file at a time, because a partial failure over a folder would leave a library in a state nobody asked for.
- **PNG export needs a PNG avatar.** A card whose avatar is a JPEG data URI can only be exported as JSON.
