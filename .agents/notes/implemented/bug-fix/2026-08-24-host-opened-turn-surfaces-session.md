# Agent Note: A turn the Host opens on its own surfaces its session

Status: implemented

English | [中文](2026-08-24-host-opened-turn-surfaces-session.zh.md)

## Problem

The Host calls a session blank while its log holds no `turn/start`, and the session list hides blank sessions so an untouched New Session never accumulates rows. The browser keeps its own mirror of that bit, lowered by the two signals a client can observe for itself: its own accepted first prompt, and the first `running` frame.

Playing a character card produces neither. The card selection seeds the character's greeting as a complete turn — `turn/start` through `turn/end` — appended by the Host inside the selection call, with no prompt from this client and no running turn behind it. The Host's bit falls and the browser's stays raised, so the played session is visible only while it is the selected one, vanishes from the sidebar the moment a person opens another session, and reappears on the next reload when the list baseline is read again.

## Decision

`Session` lowers its blank mirror when a `turn/start` reaches its window, through both ingest paths: the installed history page and the live append. That is the Host's own criterion rather than a second one, so the two sides agree on every path that opens a turn, including one that never routes through this client's composer.

The flip runs through `observeTurnStart`, which also clears the pending-turn marker both paths already cleared and fires `onEngaged` at most once. The manager mirrors that callback into its list row, so a played session surfaces in the sidebar as the greeting lands rather than at the next reload. `onEngaged` therefore names the first turn on a blank session, not only the first accepted prompt.

`handleBlank` refuses a stale `blank: true` once a turn has been observed, alongside the send and running guards it already carried. A summary read before the Host folded the seeded turn would otherwise re-hide a session whose own window proves it has run.

## Alternatives considered

**Stop counting a seeded greeting as engagement.** The opposite repair: keep the session blank, hidden, and reusable until a person sends the first message, matching what an abandoned play looks like today. Rejected because the greeting is real logged content a model reads as its own prior words, and because blank-session reuse would then hand the next play a session already holding another card's greeting — `greetingTurn` refuses to speak a second one, so that card would open in silence. Making the ghost honest needs a greeting reseed on reuse, which is a larger change than agreeing with the Host.

**Give the roleplay library a `markEngaged` verb on the sessions face.** Rejected because it puts one caller's knowledge into a cross-package contract and fixes only the path someone remembered to call it from. The window already carries the fact.

**Lower the bit from the roleplay selection response instead of the log.** Rejected for the same reason: the response proves a selection was recorded, while `turn/start` proves a turn exists, and only the second is what blankness means.

## Consequences

- A play surfaces its session in the sidebar immediately and keeps it there; an abandoned play leaves a listed session holding the greeting it spoke.
- Blankness now has one definition on both sides, so a future Host-opened turn needs no further client work to be visible.
- The client mirror is monotone against a stale summary in one more case; it still never raises the bit on its own.

## Testing

`packages/client/runtime/tests/session.client.spec.ts` covers the three paths that changed: a turn installed with the history page lowers the bit and fires `onEngaged`, a turn streaming into an already-open blank session does the same, and a later `blank: true` summary does not re-hide a session whose window holds a turn.
