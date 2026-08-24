# Agent Note: Character library gallery, and import by drop or paste

Status: implemented

English | [中文](2026-08-24-character-library-gallery-and-transfer-import.zh.md)

## Problem

The character library displayed cards the way it displayed lorebooks: a row of text in a 240–320px pane, with the card's portrait shrunk to a 32px thumbnail beside six buttons. A character card is the one record in this harness that carries an image its author drew, and the surface for browsing them showed that image smaller than the buttons next to it.

The six buttons were their own problem. `Play`, `Pin`, `Duplicate`, `Export JSON`, `Export PNG`, and `Delete` all sat at the same rank on every row, and the action strip carried `flex-basis: 100%`, so every record was two lines tall whether or not anyone was looking at it. A destructive action sat inline with duplicate, distinguished only by its label.

Three smaller gaps compounded it. There was no search, so a library past roughly fifteen cards was a scroll hunt. Nothing marked which record the editor was holding, so the two panes could disagree with no way to tell. The right pane was blank until a record was picked, which reads as something that failed to load rather than a surface waiting for input.

The library also had exactly one way in. [The README stated the reason](../../../../packages/client/ui-roleplay-library/README.md): a drop target would have to guess which tab a dropped file belonged to, and a character card and a world-info file are both `.json`.

## Decision

**The characters tab is a gallery; the lorebooks tab stays a list.** A tile is the card's portrait at a 2:3 aspect with the name and age beneath it. Lorebooks carry no image, so a tile for one would be a large empty rectangle above a name, and the honest form there is still a row. This is the one place the two tabs deliberately diverge, and the divergence follows from what the records are.

**The portrait and the name are one control.** A person aims at whichever of the two their eye landed on, so both open the card. The button carries an `aria-label` naming the record, which keeps the accessible name stable while the visible content is a picture plus two lines of text.

**A card with no portrait stands on its first grapheme.** Not a broken image, and not an invented silhouette — the harness does not draw a face for a record whose author supplied none. The split is by grapheme rather than code point because a name can open with an emoji, a flag, or a base letter carrying combining marks, each of which is one character to the person who typed it and several to a bare spread.

**Play stays a permanent control; every other verb moves behind an overflow menu.** Play is the only thing done often enough to earn standing chrome. The overflow lets `Delete` be a danger row rather than a sixth identical button, and collapses the record to one line. The owning surface holds which row's menu is open, so only one is ever open and a verb is never ambiguous about which record it addresses.

**Search is an unranked, case-folded substring match on the name.** A library is browsed by the name a person already remembers. Ranking would bury an exact match under a fuzzy one, and nobody asked for a relevance ordering over their own records. A search matching nothing names the query rather than showing the empty-library sentence, which would read as data loss.

**A file arrives three ways, and the open tab decides which reader gets it.** The picker, a drop anywhere on the page, and a paste all land on the same Host import. The tab a person is looking at is the unambiguous statement of intent that the README correctly said a bare drop target lacks — the objection was to guessing, and the open tab means nothing is guessed.

**A paste of prose is ignored, not reported.** The browser checks only whether text opens with `{` or `[`. What counts as a *valid* card stays the Host's judgement, and a second opinion in the browser would let the two disagree. Text failing even that check is someone pasting into an open page by accident; an error notice for it would train them to ignore real ones.

**Every surface moves onto the `--dsw-alias-*` tokens and the shipped icon set.** The library's own sheets are theme-aware throughout, and `♟` and `✕` become `IconUserOutline16` and `IconCloseOutline16`.

## Package topology

`records.ts` holds `RecordRow`, the `RecordActions` verb set, and the two projections both surfaces need. It exists because the gallery and the list agree on what a record is without either knowing about character cards or lorebooks, and because the gallery importing that type from the list would be the wrong dependency direction.

`RecordActions.tsx` is the Play control and the overflow, shared by both surfaces. Its menu portals: both surfaces scroll inside themselves, and an in-place list would be cropped by that.

`import-sources.ts` decides what a transfer carried. It is a pure function of the transfer object so a drop's meaning is testable without a browser drag, and one function serves both events because a drop and a paste answer the question identically.

## Alternatives considered

**A gallery for both tabs.** Rejected: symmetry between the tabs is worth less than each tab matching its own records, and a lorebook tile would be a name in a large empty box.

**Keeping the refined two-pane list.** Rejected as the primary layout after the trade-off was put to the repository owner, who chose the gallery. It remains what the lorebooks tab is.

**The editor as a modal over a full-width gallery.** Rejected: editing a card while looking at the library is a side-by-side task, and a modal would have made the gallery wider at the cost of the comparison.

**Parsing pasted JSON in the browser to decide whether it is a card.** Rejected: it duplicates the Host's validation, and the two would drift. The first-character check answers the only question the browser needs — is this worth handing over.

**A dedicated drop target rather than the whole page.** Rejected: the whole page is the target, so a bordered box would be a smaller thing to aim at that also lies about what accepts a drop. The drag highlight covers the page for the same reason.

**Rebinding the scrollbar elevation tokens so the drop chip could keep `--dsw-alias-bg-layer-2`.** Rejected: the [scrollbar contract](../../../../packages/client/ui-theme/tests/scrollbar-styles.client.spec.ts) is file-level, and the chip never scrolls. Rebinding the panes that *do* scroll would have claimed an elevation they do not sit on. The chip takes `layer-1`, and the blurred veil is what lifts it off the page.

## Consequences

**A verb costs one more click.** Duplicate, pin, export, and delete are all behind the overflow now. That is the trade for a record that fits on one line and a delete that does not sit beside duplicate. Play, the common case, did not move.

**Tests reach the moved verbs the way a person does.** Every spec that clicked a row button now opens that record's overflow first, addressed by the record's own name. The specs were changed with the behavior rather than around it.

**The open tab is now load-bearing for imports.** A person on the characters tab who drops a world-info file gets it read as a card and refused by the Host. The failure is legible — the Host's own sentence appears on the page — but it is a failure the picker's `accept` filter used to prevent.

**Dropping the `flex-basis: 100%` action strip changes every record's height.** A library that filled the pane before now shows more records in the same space, which is the point, and is also a visual change to a surface nobody asked to have changed.

## Testing

`card-grid.client.spec.tsx` and the rewritten `record-list.client.spec.tsx` cover both surfaces: the portrait opening its own card, the initial standing in for a missing one, Play staying permanent, the overflow addressing the record that opened it, and one menu open at a time. `import-sources.client.spec.ts` covers what a transfer is taken to have carried, including the prose case that must be ignored. `library-page.client.spec.tsx` covers search narrowing and its empty state, the editor's empty pane per tab, the drag highlight surviving a pointer crossing child elements, a dropped file importing, pasted JSON importing, pasted prose importing nothing, and the paste listener going with the render that closes the page.

## Deferred

- **No multi-file drop.** A drop takes the first file only, for the reason the picker takes one: a partial failure over a folder leaves the library in a state nobody asked for.
- **No drag-to-reorder and no manual ordering.** The gallery is in Host order.
- **The gallery is not virtualised.** Every card renders. A library large enough for that to matter is larger than this surface has seen.
