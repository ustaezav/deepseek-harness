# Agent Note: Lorebook keyword injection

Status: implemented

English | [中文](2026-08-19-roleplay-lorebook-injection.zh.md)

## Problem

A session could already select lorebooks, and the selection replayed correctly, but nothing read it: the entries an author wrote were durable, addressable, and inert. Making them reach the model raises three questions a keyword mechanism cannot dodge — what counts as a match, what happens when too much matches, and what the injection costs on every request that follows.

## Decision

Injection is a second registration on the row that already owns the persona, `@deepseek-ai/dsh-roleplay-prompt`. It contributes a `roleplay:lore` context at order 50 whose text is resolved at each assembly from the last `scanDepth` messages. `ctx.systemPrompt.context()` materializes its output as a sourced runtime-context snapshot in model history, so the model-visible-implies-logged rule is satisfied by construction and no new event is needed.

**The provider is registered for every agent, not only for sessions that selected a lorebook.** The plan said the opposite — register nothing when nothing is selected — and that reading is wrong for a live session: `agent/created` fires once per agent and never again, so a conditional registration would leave a lorebook chosen mid-conversation permanently inert. An empty context contributes nothing to the rendered snapshot, so a session with no lorebook still produces the request it would produce with this row absent. The unconditional registration buys mid-session selection at no cost to the byte-identical guarantee.

**`matchMode` is required config, not a default.** `word` matching is defined by the absence of a Unicode letter, digit, or underscore on either side of the key, which is what stops `art` matching `Bartholomew`. A script that writes without spaces — Chinese, Japanese, Thai — can never satisfy that condition, so a lorebook in one of those scripts would silently never fire under a `word` default. There is no mode that fits both, and a wrong default fails invisibly, so the composition states it.

**Both ceilings fail the assembly instead of trimming to fit.** A truncated lorebook produces a model contradicting its own world with nothing in the transcript to explain why; the error names the ceiling, the count that breached it, and the lorebooks involved, so a person can raise the ceiling or tighten a key. This matches what `maxEntries` already does in the scene package.

**Only `text` content is scanned.** Reasoning is the model's own scratch work rather than conversation, and a tool result is machine output whose incidental vocabulary would trigger lore no one mentioned — a file listing containing the word `harbour` should not summon the harbour lore.

**`insertionOrder` is compared across lorebooks, not within each.** An author who numbers two books on one scale gets the interleaving they wrote; ties keep selection order.

## Consequences

Keyword injection defeats prefix reuse from the snapshot's position onward whenever the matched set changes. That is the mechanism working rather than a defect — a set that never varied would be a static section instead — and it is stated in the README's Model Experience rather than hidden behind an ordering trick that would make the injection stale instead.

Matching is plain keys only. SillyTavern's regex keys, secondary keys, trigger probability, recursive scanning, and group weighting are all absent; an imported entry keeps those fields in `extensions` and they are ignored. Recursive scanning is the one whose absence is most visible to someone arriving from that ecosystem.

The scan re-reads its window on every assembly rather than caching against a message watermark. At realistic sizes the cost is trivial, and if a lorebook ever grew large enough for it to matter the entry ceiling fails first, which is the intended outcome.

`expandCardMacros` moved from a private function in `render.ts` to an exported one, because lore content carries the same `{{char}}` and `{{user}}` conventions card text does. It gained a `null` character-name case that leaves `{{char}}` standing rather than expanding it to nothing: text addressing a character while no card is selected is a broken combination, and the prompt registry's strict interpolation is the right place for it to be reported.

`@deepseek-ai/dsh-roleplay-prompt` gained a peer dependency on `@deepseek-ai/dsh-llm` for the `Message` type the scanner reads.

## Alternatives considered

**A separate package for injection.** The plan's architecture listed the lorebook context under `packages/roleplay/prompt` already, and the two registrations share the same `agent/created` path, the same library, and the same fold. A second package would duplicate all three to own one context.

**Truncating at the ceiling.** Cheaper for the caller and worse for everyone: the failure is silent, arrives as a model inconsistency several turns later, and has no diagnostic pointing back at the lorebook.

**Expanding `{{char}}` to the empty string when no card is selected.** Ships a sentence with a hole in it, which reads as authored text to the model.
