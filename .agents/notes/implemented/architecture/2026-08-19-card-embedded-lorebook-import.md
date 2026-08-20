# Agent Note: A card's embedded lorebook becomes a library record

Status: implemented

English | [中文](2026-08-19-card-embedded-lorebook-import.zh.md)

## Problem

A SillyTavern card may carry its own lorebook as `data.character_book`. The [interchange codec](2026-08-19-sillytavern-interchange.md) carried that member verbatim and nothing more, so importing a card with lore left the lore unreachable: it sat inside `extensions.dsh_roleplay.unmapped`, invisible to the library's lorebook tab and unselectable for a session. The two obstacles named there were a second identity to mint and a card-to-book link the library did not model.

Solving it naively duplicates data. A book both stored as a library record and kept verbatim inside the card drifts the moment someone edits one of them, and export then has to pick a winner without saying so.

## Decision

**Import stores the embedded book as an ordinary lorebook and records which one on the card.** `parseCharacterBook` reads the array-shaped `character_book.entries` through the same entry parser the index-keyed standalone file uses, so an entry means the same thing in both containers. The identity walks the same free-identity sequence a card's does, seeded from the card's name — a card coming home updates its own book rather than adding another. The link lives at `extensions.dsh_roleplay.lorebookId`, which the codec carries across a round-trip like every other member of that key.

**Export writes the library's copy back.** `serializeCard(card, book)` replaces `data.character_book` with the linked lorebook's current state, so a book edited after import leaves in the state the library holds rather than the state it arrived in. The service resolves the link; the codec stays pure and takes the book as an argument.

**The arrival copy stays in `unmapped` as the fallback.** When a card names a lorebook the library no longer holds, export emits the copy the card came with. The redundancy is deliberate: the alternative is silently shipping a card whose book vanished because someone tidied the lorebook tab.

**`parseCard` alone still round-trips.** Called without a book the codec reproduces the arrival copy exactly, so the pure layer's losslessness claim is unchanged and testable without a library.

## Consequences

A card and its book are now two records with one directed link, and only the card end is stored. Deleting the lorebook is not blocked and leaves the card naming a record that is gone; the fallback above is what makes that survivable rather than lossy.

The link is single-valued because the format is: `character_book` names one book. A card cannot carry several, and there is no way to link a card to a lorebook that was imported separately.

Selecting a card does not select its book. The lorebook becomes available to a session's selection like any other; nothing auto-selects it, because a card's lore being present in the library is a different statement from a person choosing to inject it.

## Alternatives considered

**Materializing the book and dropping it from the card.** Rejected: it makes `parseCard`/`serializeCard` lossy on their own, and the pure codec's one real claim is that it is not.

**Keeping the verbatim copy authoritative and treating the library record as a read-only view.** Rejected: a lorebook that cannot be edited after import is barely worth importing, and the library offers no way to express read-only records.

**Storing the reverse link on the lorebook instead.** Rejected: export starts from a card and needs the book, so a card-to-book link is one lookup and a book-to-card link is a scan.

## Testing

`packages/roleplay/character-sillytavern/tests/codec.spec.ts` pins the pure half: the array container, the book-level members the harness does not model, the link surviving a card round-trip, and the arrival copy standing when export is given no book. `tests/interchange.spec.ts` pins the service half against a real library on real storage — the lorebook a V3 import creates, that a V2 card creates none, that an edit to the book leaves with the card, that a card coming home updates one book rather than two, the identity walk past a name already taken, and the fallback after the lorebook is deleted.
