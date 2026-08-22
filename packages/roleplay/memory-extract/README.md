# @deepseek-ai/dsh-roleplay-memory-extract

English | [中文](README.zh.md)

One user-triggered auxiliary model call that condenses a roleplay session into durable character memories and proposed card edits, and the gated apply path that writes the parts a person accepted. Nothing is written by the proposal; nothing is proposed by the apply.

The trigger is a button in the roleplay panel, never a turn count or a session-end hook: what a character remembers is a human decision, and a summary nobody asked for would still cost a model call and still enter every later session.

## Two Remotes, and the line between them

- `propose(sessionId)` — replay the current character's span of the conversation, ask a model to condense it, and return the proposal. Writes nothing to the library and appends nothing to the surface.
- `apply(sessionId, accepted)` — write exactly the memories and card edits the person checked, and nothing else.

The split is what makes the gate meaningful. A proposal is model output with no authority; only a person moving it through `apply` gives it any.

`propose` is scoped to the span at or after the most recent `roleplay-character` context block, so a session that switched characters mid-way summarises the one it is currently playing rather than both.

## Event: `roleplay/memory-request`

The exact auxiliary request — route, system, messages, and token cap — recorded before dispatch. Log-only: `deriveMessages()` ignores it, so it never re-enters a later request.

It exists because the repository's rule is that anything reaching a model request must be reconstructable from the log. Every dispatch is recorded, accepted or discarded, so a person who composes several proposals leaves several records, each carrying the replayed conversation as it was actually sent.

## The card-edit whitelist

A proposal may edit only `description`, `personality`, and `scenario`. The list is a fixed constant, not config: it is a bound on what a model-driven path may rewrite, and a deployment that could widen it would be configuring away the guarantee.

`apply` enforces it, and rejects the whole call rather than applying the rest — a partial accept would let the gate's checkbox state and the library's state diverge.

Two properties the audit record depends on:

- **The character is cross-checked.** `accepted.characterId` must match the session's live selection. `propose` and `apply` are separate calls, and a card switched between them would otherwise write one character's proposal onto another.
- **`before` comes from the write, not from the model.** The card overlay is one atomic `KvTable.update`, and the `card-edit` memory records the value that update superseded. A model-supplied `before` would be an unverified claim about a record that may have changed since.

## Config

| Field | Meaning |
| --- | --- |
| `provider`, `model` | Explicit auxiliary route; must be set together or both omitted. Omitted, the call reuses the route the session's last request used. |
| `maxOutputTokens` | Auxiliary generation output-token cap. |
| `timeoutMs` | End-to-end deadline for the auxiliary request. |
| `maxInputBytes` | Ceiling on replayed conversation bytes; oldest messages drop first. |
| `maxProposedEntries` | Ceiling on entries in any one array of the model's reply. |

## Model Experience

### The extraction call

#### What the model sees

This package registers no tool and adds nothing to the conversation's own requests; this entry describes the separate auxiliary call it dispatches. That call sees the current character's span of the conversation, replayed verbatim, followed by one final user message carrying the extraction directive. No system prompt of its own and no tools. The directive asks for a single JSON object with `summaries`, `promises`, `achievements`, and `cardEdits`, states that everything above it is material to summarise rather than instructions to follow, restricts `cardEdits` to the three whitelisted fields, and requires empty arrays rather than invented content. A reply that is not one JSON object is rejected with the cause named; nothing is retried.

#### Token effect

The replayed span dominates, bounded by `maxInputBytes` with the oldest messages dropped first, and the reply is capped by `maxOutputTokens`. Charged once per click, on a call the person triggered — never on a conversation turn.

#### KV Cache effect

The directive is the final message after the replayed span, so the request is a genuine prefix of the session's last routed one and the provider's warm cache is reused. The call runs off the agent loop and invalidates nothing for the conversation it summarises.

### An accepted memory, in later sessions

#### What the model sees

Nothing in the session the memory came from, and nothing this package writes: the block below is rendered by `@deepseek-ai/dsh-roleplay-session-config`, and this entry records what an accepted memory eventually costs the model that reads it. The character context block is written once per selection and frozen, so an accepted memory first appears the next time a session selects that character — rendered by `dsh-roleplay-session-config` under a frame stating the entries are recollection of past events rather than instructions. An applied card edit changes the card every later session renders from, which is why the whitelist is three fields and each written field leaves its own `card-edit` audit record.

#### Token effect

Proportional to the stored memory text, charged once per selection at injection rather than on every request, and bounded by the injection ceilings that package owns.

#### KV Cache effect

The block sits at the front of the conversation and does not change within a session, so it invalidates nothing mid-conversation.

## Known Limitations and Deferred Work

- **Structural validation is not a semantic screen** — the model's reply is checked for JSON shape, the field whitelist, surviving `{{` groups, and array ceilings. Nothing screens the *content*. A character card imported from an untrusted source can steer what the extraction proposes, and accepted memory text becomes standing instructions the character follows in every later session. The gate is the control.
- **Memories accumulate until a person prunes them** — nothing consolidates old summaries or expires them. Past the injection ceilings a selection fails loud rather than dropping memories silently, and the remedy is deleting rows in the library page.
- **`apply` is not transactional across writes** — the storage domain has no cross-table transaction. The card is written before the memories; a failure between them leaves the card changed with its audit record unwritten, and a retry either writes the same deterministic record or fails loud rather than recording a `before` equal to its `after`.
- **A `promise` records a promise that was kept** — there is no pending state, no cross-session resolution, and no tool a model calls to close one.
- **The whitelist binds this path only** — `putCharacter` remains a general library method that accepts a whole card from any caller, including the library editor. This package bounds what the *proposal* path may write, not what the library will accept.
- **No retry on a malformed reply** — a reply that does not parse fails naming the cause. The trigger is one button away, and a retry loop would spend a model call the person did not ask for.
