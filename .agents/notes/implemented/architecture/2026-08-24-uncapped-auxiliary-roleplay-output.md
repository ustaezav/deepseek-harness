# Agent Note: Auxiliary roleplay calls send no output-token cap

Status: implemented

English | [中文](2026-08-24-uncapped-auxiliary-roleplay-output.zh.md)

## Problem

The memory-extraction call sent `maxTokens: 4096`, and the extraction path rejects a truncated reply outright — a proposal cut off mid-JSON is not parsed, not salvaged, and not retried.

Those two facts do not combine well. A long roleplay produces a long span to summarise, and the reply carries `summaries`, `promises`, `achievements`, and `cardEdits` together. When that reply crossed the cap, the person got a failure, the deployment paid for every token generated up to the cut, and the only remedy was to edit a bundle config nobody browsing the library can see. The cap could not make the call cheaper — it could only make it fail after spending.

The cap was also a required config field, so no deployment could express "do not cap this".

The opening-compose row had the same cap at 2048 and the same rejection of a truncated reply, so the same failure was reachable there on any card whose description and memories asked for a long opening.

## Decision

**`maxOutputTokens` is optional on the extraction row, and the shipped web bundle omits it.** Omitted, no `maxTokens` reaches the provider and the provider's own ceiling is the only limit on the reply.

**Absent, not a sentinel.** `GenerateOptions.maxTokens` is optional, and a provider reads a missing one as its own ceiling. No number this side could pick means that, so the field is spread in conditionally rather than set to zero or to some large constant.

**The logged `maxTokens` is optional to match.** `roleplay/memory-request` records the exact request that was dispatched, so a request that carried no cap must log no cap. Recording a number that was never sent would break the reconstructability rule the event exists to satisfy.

**The other three bounds stay.** `timeoutMs` (120s) bounds the call end to end, `maxInputBytes` (400KB) bounds the replayed span with the oldest messages dropped first, and `maxProposedEntries` (12) bounds what the parser will accept out of any one array. The output cap was the only one of the four whose failure mode was "pay in full, deliver nothing".

**The opening-compose row is uncapped too.** It shipped capped at 2048 on the reasoning that its input is a card and its memories rather than a whole conversation, so its reply length is far more predictable. The reasoning was sound and the conclusion still wrong: the compose path rejects a truncated reply exactly as extraction does, so its cap had the same failure mode of spending the call and delivering nothing. `maxSceneEntries` bounds the shape of what a valid reply may carry, not how many tokens a model spends reaching it.

## Alternatives considered

**Raising the cap to a larger number.** Rejected: it moves the cliff rather than removing it, and any number picked here is a guess about a conversation length nobody has seen yet. The failure mode is unchanged — it just happens less often, which makes it harder to diagnose when it does.

**Parsing a truncated reply best-effort.** Rejected: a proposal is presented to a person as a set of checkboxes they accept or reject. Half a proposal, with no marker saying which half is missing, is worse than a named failure — it invites accepting an incomplete summary as a complete one.

**Retrying with a larger cap on `max-tokens`.** Rejected: it doubles the spend on exactly the calls that were already the most expensive, and the retry can hit the same wall.

**Keeping the field required and mounting a sentinel like `0`.** Rejected: `z.number().int().min(1)` correctly refuses it, and weakening the schema to admit a magic number would put the meaning of `0` in a comment instead of in the type.

## Consequences

**A long extraction now costs what it costs.** The deployment pays for the full reply rather than paying for a truncated one and getting nothing. That is the trade, and on any call that previously succeeded the spend is unchanged.

**The provider's ceiling is now the failure boundary.** `max-tokens` can still come back — every provider caps output somewhere — so the `finishError` case and its rejection stay. Its message no longer names `maxOutputTokens`, because the field it named may not be set.

**Deployments that want a cap can still set one.** The field is optional, not removed. A deployment on a metered plan can pin it, and the row's comment says what omitting it means.

## Testing

`memory-extract.spec.ts` and `opening.spec.ts` each cover both arms: a configured row still sends and logs its cap, and a row configuring none sends no `maxTokens` at all and logs none — asserted as the absence of the property rather than a falsy value, since a zero would be a different request. The truncation rejection keeps its test under the reworded message.

The test harness spells `maxOutputTokens` out in its overrides type so a spec can pass it explicitly as `undefined`; under `exactOptionalPropertyTypes` that is otherwise unassignable, and a destructuring default would silently turn it back into the default.
