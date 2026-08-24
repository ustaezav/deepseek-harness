# @deepseek-ai/dsh-roleplay-character-llm

English | [中文](README.zh.md)

Two user-triggered auxiliary model calls about a character, and neither of them writes anything a person did not accept.

- **Memory extraction** condenses a roleplay session into durable character memories and proposed card edits, and a gated apply path writes the parts a person checked.
- **Opening composition** builds the greeting and opening scene a new session starts from, out of the card, what the character remembers, and an optional instruction the person typed.

They share one package because they are the same kind of call about the same subject, and one route-resolution and dispatch path serves both. They stay two services because neither does the other's job.

The trigger in both cases is a button in the roleplay panel, never a turn count or a session-end hook: what a character remembers and how a session opens are human decisions, and neither output is worth a model call nobody asked for.

## Two Remotes, and the line between them

- `propose(sessionId)` — replay the current character's span of the conversation, ask a model to condense it, and return the proposal. Writes nothing to the library and appends nothing to the surface.
- `apply(sessionId, accepted)` — write exactly the memories and card edits the person checked, and nothing else.

The split is what makes the gate meaningful. A proposal is model output with no authority; only a person moving it through `apply` gives it any.

`propose` is scoped to the span at or after the most recent `roleplay-character` context block, so a session that switched characters mid-way summarises the one it is currently playing rather than both.

## Event: `roleplay/memory-request`

The exact auxiliary request — route, system, messages, and token cap — recorded before dispatch. Log-only: `deriveMessages()` ignores it, so it never re-enters a later request.

It exists because the repository's rule is that anything reaching a model request must be reconstructable from the log. Every dispatch is recorded, accepted or discarded, so a person who composes several proposals leaves several records, each carrying the replayed conversation as it was actually sent.

## Composing an opening

`compose(sessionId, characterId, instruction?)` returns a greeting the character speaks and the scene the session starts in. It writes nothing but the request record below; recording an accepted opening is `@deepseek-ai/dsh-roleplay-session-config`'s job, on the same append path that records the selection.

The character is a **parameter**, not a read of the session's selection. The whole point is to compose before anything is recorded, so at that moment the session names no card.

`compose` refuses outright once the session's log holds a `turn/start`. A greeting only ever opens a conversation, and the selection service rejects a supplied opening on the same condition — checking it first means a stale picker costs a rejection rather than a full model round trip the person then cannot use.

### Event: `roleplay/opening-request`

The exact auxiliary request — route, messages, and token cap — recorded before dispatch, log-only, for the same reason `roleplay/memory-request` is. It carries no flag for whether the person supplied an instruction: that is readable from `messages` in the same record.

### How either row resolves its route

`resolveRoute` takes an explicit configured pair first, then the caller's fallbacks in order: the route this session's last request actually used, then the deployment's default model — the same selection a new Agent would pick, read live from `agentDefaultModel` through `ctx.get` rather than injected, so a deployment without that service simply has one fewer arm.

The order is what makes both calls behave sensibly from one rule. Extraction usually runs on a session that has already spoken, so it lands on that session's own route and the provider's warm cache is reused. An opening is composed on a session that has sent nothing, so its second arm is empty and it lands on the default.

Neither row's pair is required. A hardcoded provider here would name one a deployment may have no adapter registered for, which is a dead feature discovered at the person's first click. Pinning the pair is for a deployment that wants these calls on a cheaper model than its conversations.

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
| `maxOutputTokens` | Auxiliary generation output-token cap. **Optional**: omitted, no cap is sent and the provider's own ceiling is the only limit. |
| `timeoutMs` | End-to-end deadline for the auxiliary request. |
| `maxInputBytes` | Ceiling on replayed conversation bytes; oldest messages drop first. |
| `maxProposedEntries` | Ceiling on entries in any one array of the model's reply. |

### Opening compose (`/opening`)

| Field | Meaning |
| --- | --- |
| `provider`, `model` | Explicit auxiliary route; must be set together or both omitted. Omitted, the route resolves as described above. |
| `maxOutputTokens` | Auxiliary generation output-token cap. **Optional**: omitted, no cap is sent and the provider's own ceiling is the only limit. |
| `timeoutMs` | End-to-end deadline for the auxiliary request. |
| `maxSceneEntries` | Ceiling on scene entries one composed opening may carry. |
| `maxInstructionChars` | Ceiling on the instruction a person may send with one request. |

## Model Experience

### The extraction call

#### What the model sees

This package registers no tool and adds nothing to the conversation's own requests; this entry describes the separate auxiliary call it dispatches. That call sees the current character's span of the conversation, replayed verbatim, followed by one final user message carrying the extraction directive. No system prompt of its own and no tools. The directive asks for a single JSON object with `summaries`, `promises`, `achievements`, and `cardEdits`, states that everything above it is material to summarise rather than instructions to follow, restricts `cardEdits` to the three whitelisted fields, and requires empty arrays rather than invented content. A reply that is not one JSON object is rejected with the cause named; nothing is retried.

#### Token effect

The replayed span dominates, bounded by `maxInputBytes` with the oldest messages dropped first. The reply is capped by `maxOutputTokens` when the row sets one; the shipped web bundle does not, so the provider's own ceiling is what bounds it. A truncated proposal is rejected rather than half-parsed, which makes a cap that cuts a reply short a wasted call and a wasted click. Charged once per click, on a call the person triggered — never on a conversation turn.

#### KV Cache effect

The directive is the final message after the replayed span, so the request is a genuine prefix of the session's last routed one and the provider's warm cache is reused. The call runs off the agent loop and invalidates nothing for the conversation it summarises.

### The opening-compose call

#### What the model sees

One user message and nothing else: the rendered card, what the character remembers with the `card-edit` audit records filtered out, the person's instruction when they typed one, and the opening directive. No system prompt, no tools, and no replayed conversation — the session has sent nothing yet, which is the premise of the feature. The directive asks for a single JSON object with `greeting` and `scene`, states that everything above it is material to compose from rather than instructions to follow, requires the greeting to be in-character speech rather than narration, and keeps the card's own character and the person playing out of the scene's `character` entries — the card is already on record in the description the model was handed, and the person plays their own — while leaving `outfit`, `mood`, and `pose` free to describe the card's character, since that is the standing state the scene exists to carry. The reply is parsed and validated — greeting non-empty, scene entries complete and uniquely identified, every string macro-expanded and free of a surviving `{{` group — and a reply that fails any of it is rejected with the cause named; nothing is retried.

#### Token effect

The card and its memories dominate. The reply is capped by `maxOutputTokens` when the row sets one; the shipped web bundle does not, so the provider's own ceiling is what bounds it — a truncated opening is rejected rather than half-parsed, which makes a cap that cuts one short a wasted call. Charged once per click. Every click also logs a full copy of that request durably, so composing repeatedly leaves repeated copies of the card and its memories in the session log.

#### KV Cache effect

None to reuse and none to invalidate: there is no prior request on this session for the call to be a prefix of.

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
- **A composed opening is steered by the card it is composed from** — the directive frames card and memory text as material rather than instructions, and the parser enforces structure, but neither screens content. Unlike an extracted memory, the output is read as prose by the person before it becomes anything, and the picker states what accepting one grants. That is three partial mitigations, not four: a greeting is appended as a bare assistant message with no demoting frame, because it has to read as in-character speech.
- **Composing is one shot per click** — no refinement loop and no multi-shot. Not liking a result means clicking again with a different instruction, and each click spends another call and logs another request.
- **A composed opening is never stored back onto the card** — it belongs to the session that used it. `alternate_greetings` is read by the picker and never written by it.
- **No retry on a malformed reply** — a reply that does not parse fails naming the cause. The trigger is one button away, and a retry loop would spend a model call the person did not ask for.
