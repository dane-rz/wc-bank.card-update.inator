---
id: RFC-0004
title: Card lock/unlock and spending controls service
status: Approved
created: 2026-12-27
updated: 2026-12-28
links:
  source: PRD-0001
  related: []
  supersedes:
  superseded_by:
---

# RFC-0004: Card lock/unlock and spending controls service

## Summary

The service gains four card endpoints (view, lock, unlock, set spending controls) and a CMS stub that is slow, sometimes silent, and applies changes up to a minute late. The service keeps a record of each change whose outcome it does not yet know and learns that change's real state only by reading the card back from the CMS. It therefore never reports a change as in effect before the CMS does, and never reports a timeout as a failure. The design covers every requirement and acceptance criterion of PRD-0001.

## Context

What exists today:

- `src/main.ts` wires `createApp` (`src/entrypoints/http/app.ts`) with `SystemClock`. The app parses JSON bodies, serves `GET /health`, answers unknown routes with a 404, and ends with `errorHandler`.
- `src/entrypoints/http/middleware/authenticated-customer.ts` reads the `x-customer-id` header (a stand-in for real sign-in), answers 401 when it is missing, and exposes `customerIdOf(res)`. No route uses it yet.
- `src/entrypoints/http/middleware/error-handler.ts` maps each `DomainError` kind to a status (not_found 404, validation 400, conflict 409, unavailable 503) and sends the error's own `message` to the client. It already handles malformed JSON and oversized bodies, and logs unexpected errors with `console.error` before answering 500.
- `src/domain/errors.ts` defines `DomainError` and its four kinds; `src/domain/ports/clock.ts` defines `Clock.now()`; `src/config.ts` reads only `PORT`.
- There is no card model, CMS port, storage or test yet. Vitest runs `test/**/*.test.ts` (`vitest.config.ts`).

Constraints: the hexagonal layout of ADR-0003 (domain rules and ports in `src/domain`, Express in `src/entrypoints`, port implementations in `src/infrastructure`, wiring by hand in `src/main.ts`); TypeScript 6.0.3 (ADR-0002); Express 5.3.0 and no new runtime dependencies; in-memory storage; the CMS behavior in the brief (each call takes 1 to 3 seconds, about 1 in 10 calls never answers, a change is reported PENDING and then APPLIED within 60 seconds, and the CMS uses its own card reference).

Terms used below:

- *CMS reference*: the CMS's own identifier for a card. Only the card record and the CMS adapter hold it.
- *Read-back*: reading the card from the CMS to learn what it actually holds.
- *Open change*: a change to the card's lock state or controls whose final state is not yet known. It is either *pending* (the CMS reports it PENDING, whether or not the service sent it) or *unknown* (the service sent it and the CMS never answered).
- *Last confirmed values*: the lock state, bank-side status and controls from the most recent successful read-back, with the time of that read (`confirmedAt`).

## Options considered

### 1. How the service learns that a change is applied

- **Option A: read back on demand.** The service reads the card from the CMS at the start of every request on that card (view or change) and updates its open changes from what the CMS reports. Simple, no timers, and the state shown is never older than the request. Cost: every request pays one CMS call (1 to 3 seconds, sometimes no answer).
- **Option B: background poller.** A timer reads every card with an open change every few seconds. Views could answer from memory without waiting on the CMS. Cost: more CMS calls (each with the same 1-in-10 silence), a timer that tests must drive, and memory that can still be seconds out of date, so a view still cannot claim "applied" without reading. Nothing is pushed to the customer (notifications are a PRD non-goal), so the poller's extra freshness is never seen.
- **Option C: both.** All the costs of A and B, for the same visible result as A.

### 2. Whether a change request reads back first

- **Option A: always read back before acting.** Every lock, unlock or controls change starts with a read-back. The "already locked" answer (FR-15) and the bank-side refusal (FR-28) rest on what the CMS holds now. Cost: a change makes two CMS calls, so its worst case is two client timeouts.
- **Option B: read back only when an open change exists.** The minimum FR-10 requires, and one CMS call fewer for most changes. Cost: "already locked" would come from memory; if the card was unlocked through another bank channel since the last read, the customer is told the card is locked when it is not, which is the failure the brief warns against.

### 3. Two requests for the same card at the same time

- **Option A: one request at a time per card.** Requests for the same card run in arrival order; different cards never wait for each other. Every decision is made against the state left by the previous request, so two simultaneous locks send one lock. Cost: a request waits for every request queued ahead of it on the same card; each of those is bounded (two client timeouts), so the wait is bounded but grows with the length of the queue. Works only within one process.
- **Option B: claim a slot before the first CMS call.** A request writes an "in flight" record before calling the CMS, and later requests apply the overlap rules to it. No waiting. Cost: every read-back must skip in-flight records, and a read that started before a write but finished after it can wrongly close the new change; the interleavings are hard to test and easy to get wrong.

### 4. Where customer wording for errors lives

- **Option A: domain errors carry customer-safe messages** and the error handler sends them verbatim, as it does today. Fewest moving parts. Cost: any interpolated value (a CMS reference, a card number) goes straight to the client; "not yours" and "missing" can drift apart in wording; customer copy, which the Product Owner will change, is spread across business rules.
- **Option B: domain errors carry a fixed reason; the HTTP layer maps each reason to fixed wording.** The domain error's message becomes internal text for logs. Not-found wording is identical by construction (one reason, one message), nothing the domain builds can reach the client, and all customer copy sits in one file. Cost: a new error reason touches two files.

### 5. API format of the per-transaction limit

- **Option A: decimal string in pesos**, for example `"2500.50"`, with `null` for no limit. Parsed with a strict pattern straight into whole centavos (₱1.00 = 100 centavos), so the value is exact and "more than two decimal places" can be detected. Cost: clients must send a string, not a number.
- **Option B: JSON number in pesos**, for example `2500.5`. Natural for clients, but the number is already a binary fraction once JSON is parsed: `1.15 * 100` evaluates to `114.99999999999999`, so a valid ₱1.15 would fail a two-decimal check, and extra digits cannot be detected reliably.
- **Option C: integer centavos**, for example `250050`. Exact, but the PRD states limits in pesos with up to two decimals, and an API consumer that sends pesos by mistake sets a limit one hundred times smaller without any error.

### 6. How a timed-out change is matched on read-back

- **Option A: match by value.** The service compares the value it requested with the CMS's applied and pending values for that kind of change. Works even when the request got no answer at all.
- **Option B: match by a change ID the CMS returns.** Exact attribution, but a request that gets no answer never receives an ID, so value matching is needed for the timeout case anyway.

## Decision

- Read back on demand (1A) and always before a change (2A). Together they make one rule: every request on a card starts by asking the CMS what it holds. That rule is what keeps the answers truthful; the poller buys nothing the customer can see.
- One request at a time per card (3A), because correctness under overlap matters more here than shaving seconds off a rare simultaneous request, and the single-process limit matches an in-memory build.
- Fixed reasons mapped to wording in the HTTP layer (4B), because it closes the leak path in today's error handler and makes the not-found response identical by construction.
- Limits as decimal strings in pesos, `null` for no limit (5A), because it is the only option that is exact, detects extra decimals, and matches how the PRD states limits.
- Match read-backs by value (6A), because it is the only option that resolves a change that got no answer.

## Design

### Domain model (`src/domain`)

- **Card record**: app card ID, owning customer ID, CMS reference, card type (credit or debit), last four digits, and the per-card maximum limit the bank holds. The service never stores the full card number, so it cannot leak one. Card records are seeded and read-only.
- **Card state**: two independent fields, because a customer lock and a bank action are different things and an unlock must never lift a bank block (FR-29).
  - Lock: `locked` or `unlocked`, set by the customer.
  - Bank-side status: `active`, `blocked`, `expired` or `canceled`, set by the bank. Any value other than `active` means the card cannot be changed (FR-28).
- **Controls**: online, overseas and ATM, each on or off, plus a per-transaction limit that is either a whole number of centavos or "no limit". Controls are separate from the lock, so a lock or unlock never touches them (FR-17).
- **Change record** (one per open change): the kind (status change or controls change), the requested value (target lock state, or the full set of four controls), the state (`pending` or `unknown`), the time the service requested it (when the service sent it) and the accepted time (when known).
- **Delayed** is derived, never stored: a pending change is delayed when the clock shows more than the configured threshold (60 seconds) since it was accepted (FR-7). The accepted time is the CMS's own accepted time when the read-back reports one; otherwise it is the earliest request or acceptance time the service held for that kind of change before the read. When neither is known (for example, a change made through another bank channel), the accepted time is the time the service first saw that pending value in a read-back, kept while later read-backs report the same pending value, so such a change also becomes delayed once the threshold passes.
- A card keeps at most one open record per kind of change (status, controls): the pending value the last successful read-back reported for that kind, or a change the service sent since that read, whichever is newer. Sending a new lock or unlock replaces the earlier status record, whether that record was pending or unknown. Settled changes are logged and removed from the card. A change is recorded only after the CMS call ends, so a rejected or invalid request leaves no trace in local state.
- Each card also keeps its last confirmed values, empty until the first successful read-back.
- Storage port: the card repository looks a card up by customer ID and card ID together. A card that does not exist and a card owned by someone else both come back as "no card", so both produce the same 404 (FR-4, NFR-1). In-memory implementation in `src/infrastructure/storage/`.

### CMS port (`src/domain/ports/cms.ts`) and adapters (`src/infrastructure/cms/`)

The port has three operations, each taking a CMS reference:

- Read the card: bank-side status, applied lock state, applied controls, and for each kind any pending value, with the time the CMS accepted it where the CMS reports one.
- Request a lock state (`locked` or `unlocked`).
- Request controls (all four values; a full replacement).

Every operation returns one of three results, never an exception for expected outcomes: *answered* (with the card state, or with the change accepted as PENDING or APPLIED), *rejected* (the CMS said no, with a reason: the card's bank-side status, or another reason), or *no answer*. The port contract also states that a new change of one kind replaces a pending change of the same kind, and that a change equal to the applied value is APPLIED at once: with nothing pending it simply confirms the value, and sent while a change of the same kind is pending it cancels that pending change.

Two infrastructure pieces implement it:

- **CMS stub**: stands in for the vendor system. Each call waits 1 to 3 seconds; about 1 in 10 calls never answers. When a change call never answers, the stub decides at random whether it had already taken the change, so both "accepted, answer lost" and "never received" occur and read-back has real work to do. An accepted change becomes APPLIED at a random moment up to 60 seconds later; the stub works this out from the clock when it is read, with no timers. A change on a card whose bank-side status is not `active` is rejected with the bank-side status reason. The stub follows the port contract for overlapping changes: a new change replaces a pending one of the same kind, and a change equal to the applied value is APPLIED at once and cancels any pending change of that kind. Randomness comes from an injected random-number source and time from the existing Clock port, so tests can script every outcome; delays use timers, which Vitest's fake timers control.
- **CMS client**: implements the port in front of the stub (and later a real CMS). It enforces the client timeout, turns a call that runs past it into *no answer*, ignores anything that arrives later, and logs every call. The default timeout is 5 seconds: longer than the slowest normal answer (3 seconds), so a slow answer is never cut off, and short enough that a change request with its read-back ends within about 10 seconds. It is configurable in `src/config.ts`.

A *no answer* to a change is never retried by the service. The next read-back settles it.

### Card service (`src/domain/card-service.ts`)

Four use cases: view card, lock, unlock, update controls. Each runs inside the card's queue (one request at a time per card, a promise chain keyed by card ID inside the domain, no library) and starts with a read-back.

**Settling open changes after a successful read-back.** The read-back is the only source of what is pending; the service's own records matter only for changes that got no answer. For each kind (status, controls):

1. The service's open record of that kind, if any, is compared by value with what the CMS reports: its value pending at the CMS, the change is pending; its value applied and nothing of that kind pending, the change is applied; otherwise it did not take effect (never received, or replaced). A record whose change is applied or did not take effect is logged as settled and removed.
2. Any pending value the CMS reports for that kind becomes the card's open change of that kind, whether or not the service sent it, with its accepted time as the delayed rule sets out. The view therefore lists every open change, including one made through another bank channel. This covers a lock that got no answer while an unlock was pending, when the lock never reached the CMS: the lock did not take effect and the pending unlock is the open change.

A successful read-back therefore leaves no change unknown. In the decision rules below, "pending" and "open" describe the card's changes after settling against this request's read-back, or the records the card already holds when the read gets no answer. Only a read-back with no answer leaves a change unknown; a change sent after such a read still replaces the open record of its kind, so a lock sent while an unlock or an earlier lock is unknown leaves a single record for the newest lock.

**Bank-side status check**, shared by lock, unlock and controls: use the bank-side status from this read-back; when the read gets no answer, use the last confirmed bank-side status; when there are no confirmed values, send the change and let the CMS reject it (see Result of a sent change). A status other than `active` refuses the change, and nothing is sent.

**Decision rules for a change**, after the read-back:

Lock:

1. The bank-side status check refuses: refuse, nothing sent.
2. A lock is pending: answer "already in progress", nothing sent (FR-30).
3. The read succeeded, the card is locked and no status change is open: answer "already in effect", nothing sent (FR-15).
4. Otherwise send the lock, including while an unlock is pending or any change is unknown (FR-11, FR-26); its result is handled as in Result of a sent change. If an unlock is pending while the card is still locked at the CMS, the CMS cancels the unlock and reports the lock APPLIED at once.

Unlock:

1. The bank-side status check refuses: refuse.
2. The read got no answer and any change is unknown: refuse with "earlier change still being confirmed", nothing sent (FR-11).
3. A lock is pending: refuse with "lock still being applied" (FR-27).
4. An unlock is pending: "already in progress" (FR-30).
5. The read succeeded, the card is unlocked and no status change is open: "already in effect" (FR-15).
6. Otherwise send the unlock.

Rule 2 runs before rule 4, so when an unlock is pending, another change is unknown and the read gets no answer, a repeated unlock is refused with "earlier change still being confirmed" and not answered as already in progress: FR-11 governs over FR-30 in that case.

Update controls:

1. Limit rules that need no card data run first: ₱0 is refused and anything below ₱1.00 is refused (FR-21, FR-23).
2. The bank-side status check refuses: refuse.
3. The read got no answer and any change is unknown: refuse with "earlier change still being confirmed".
4. A controls change is pending: refuse with "change already in progress" (FR-27).
5. Limit above the card's maximum: refuse (FR-21).
6. Otherwise send the controls, whether or not the card is locked (FR-16, FR-25).

"Already in effect" is decided only from a successful read; when the read gets no answer, the change is sent, so a stale memory never produces "your card is locked". This includes a card last confirmed locked with nothing open: a lock whose read-back gets no answer is sent and ends as unknown, because AC-15 requires each change to end as unknown when the CMS does not answer; the "nothing sent" rule of FR-15 and AC-16 applies only after a successful read.

**Result of a sent change:** APPLIED removes any open record of that kind and is reported through `change.state` `applied`; when the card already has last confirmed values, the applied value replaces that kind's value in them, and `confirmedAt` stays the time of the last successful read-back. Only a successful read-back creates the confirmed values or moves `confirmedAt`. PENDING stores a pending record and *no answer* stores an unknown record, each replacing any open record of that kind. *Rejected* stores nothing, leaves any earlier record as it is, and refuses with `card_not_changeable` when the CMS gives the bank-side status as its reason, otherwise with `change_rejected`. The use case returns the outcome together with the card's current view.

### Money (`src/domain/money.ts`)

- Amounts are whole centavos in a plain integer, within the safe-integer range; no step multiplies or divides by a fraction.
- The HTTP adapter parses the limit string with a strict pattern (digits, optionally a point and one or two digits, bounded length) straight into centavos; a sign, a third decimal, a JSON number or any other type is refused there with a message (FR-24). The domain enforces the business rules: not ₱0, at least ₱1.00, at most the card's maximum.
- Output always has two decimals (`"2500.50"`), built from integer division and remainder (FR-20, NFR-4).

### HTTP contract (`src/entrypoints/http/routes/cards.ts`)

All routes sit behind `authenticatedCustomer`. The card ID is not format-checked; any unknown value is a 404.

| Endpoint | Body |
|---|---|
| `GET /cards/:cardId` | none |
| `POST /cards/:cardId/lock` | none |
| `POST /cards/:cardId/unlock` | none |
| `PUT /cards/:cardId/controls` | `{ "online": bool, "overseas": bool, "atm": bool, "perTransactionLimit": "2500.50" or null }`, all four required |

A view returns 200 for any card the customer owns. Confirmed values and open changes live in separate parts of the response, so a pending value can never be read as the current one (FR-2):

```json
{
  "card": {
    "id": "card-001",
    "type": "credit",
    "maskedNumber": "**** **** **** 4242",
    "maxPerTransactionLimit": "50000.00",
    "canBeChanged": true,
    "fresh": true,
    "confirmedAt": "2026-12-27T09:00:00.000Z",
    "confirmed": {
      "lock": "unlocked",
      "bankStatus": "active",
      "controls": { "online": true, "overseas": false, "atm": true, "perTransactionLimit": "5000.00" }
    },
    "changes": [
      { "kind": "lock", "state": "pending", "requestedAt": "2026-12-27T09:00:00.000Z",
        "message": "Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then." }
    ]
  }
}
```

- `changes[].kind` is `lock`, `unlock` or `controls` (a controls change also carries `requested`, the four values asked for); `state` is `pending`, `delayed` or `unknown`. The list holds every open change; `requestedAt` is `null` for a change the service did not send.
- `fresh` and `confirmedAt` cover both the confirmed values and the open changes: `fresh` says whether this request's read-back succeeded, and `confirmedAt` is the time of the last successful read-back (`null` if there has been none).
- `canBeChanged` follows the shared bank-side status check: `true` when the bank-side status is `active` and `false` otherwise, using this read-back's status or, when the read gets no answer, the last confirmed one; it is `null` (unknown) when there are no confirmed values.
- When the read-back gets no answer, `fresh` is `false`, `confirmed` holds the last confirmed values (or is `null` if there are none), open changes still appear (an unknown lock shows as `unknown`, AC-12), and a top-level `notice` says the card system could not be reached, when the values shown were last confirmed, and that the change states shown are the last known ones (FR-5).

A change returns `{ "change": { "kind", "state", "message" }, "card": <view as above> }`:

| Outcome | Status | `change.state` |
|---|---|---|
| Applied, or already in effect | 200 | `applied` |
| Lock while an unlock is pending and the card is still locked at the CMS | 200 | `applied` |
| Accepted but not yet in effect, or already in progress | 202 | `pending` or `delayed` |
| No answer from the CMS | 202 | `unknown` |

A no-answer outcome is a 202 because the change may well have been made; the app must present it as unconfirmed, never as failed (FR-9). A lock that comes back APPLIED while an unlock was open says the unlock request was canceled only when this request's read-back showed that unlock pending at the CMS; otherwise it says only that the card is locked.

Errors from the card routes use `{ "error": { "code", "message", "field"? } }`; `field` is set for validation errors:

| Case | Status | `code` | Example message |
|---|---|---|---|
| Invalid body or limit | 400 | `invalid_request` | "Per-transaction limit must be at least ₱1.00." |
| No customer header | 401 | `not_signed_in` | "Please sign in to continue." |
| Missing card or another customer's card | 404 | `card_not_found` | "We could not find that card." |
| Bank-side status, found by the service or given by the CMS as its reason | 409 | `card_not_changeable` | For a blocked card: "This card is blocked and cannot be changed. Please contact WC Bank." |
| CMS rejected the change for another reason | 409 | `change_rejected` | "The card system did not accept this change. Your card is unchanged." |
| Same kind already pending | 409 | `change_in_progress` | "Your lock is still being applied. You can unlock the card once it takes effect." |
| Earlier change unresolved | 409 | `earlier_change_unconfirmed` | "We are still confirming an earlier change to this card. Please try again in a minute." |
| Unexpected error | 500 | `internal_error` | "Something went wrong. Please try again later." |

Validation messages name fields by their labels ("Online transactions", "Overseas transactions", "ATM withdrawals", "Per-transaction limit"). Lock wording says new transactions are blocked and never that all charges stop (FR-18); a controls change on a locked card is described as saved and active once the card is unlocked (FR-16). All wording is provisional until the Product Owner confirms it (PRD-0001 open questions).

### Error messages

`DomainError` gains a fixed `reason` (for example `card_not_found`, `limit_zero`, `limit_above_maximum`, `lock_in_progress`, `earlier_change_unconfirmed`), alongside its kind. A single wording table in the HTTP layer maps each reason to its status, code and message, and the change-outcome messages (by kind, state, and whether the card is locked) live beside it. The error handler sends only the mapped wording, never `err.message`; a reason missing from the table falls back to the 500 message and is logged. The `card_not_changeable` message is chosen by bank-side status, with one text each for a blocked, an expired and a canceled card, so an expired or canceled card is never described as blocked; each text is provisional until the Product Owner confirms it. The one value a message may include is the card's own maximum limit, formatted from centavos. The 401 body and the errors the framework produces (an unreadable, oversized or wrongly encoded body, an unknown route) carry a `code` too, so every error body has the same shape.

### Logging

A small Logger port in the domain, implemented with `console` as one JSON object per line. Logged: every CMS call (operation, app card ID, duration, result), each no-answer, each change recorded as unknown, and each settlement (from which state to which, and why). Unexpected errors keep the existing handler's log. Never logged: card numbers (the service holds only the last four digits), CMS references, request bodies.

### Seed data (`src/infrastructure/seed.ts`)

One typed list of fixtures, each giving a card record and the stub's starting state for it. `src/main.ts` loads it into the repository and the stub. It covers two customers, one with a credit and a debit card, a card with overseas and ATM off and a ₱5,000.00 limit, a customer-locked card, and blocked, expired and canceled cards. Tests build their own fixtures through the same loader.

### Wiring and configuration

`AppDeps` in `src/entrypoints/http/app.ts` gains the card service; `src/main.ts` builds the clock, random source, stub, CMS client, repository, logger and service, and passes them in. `src/config.ts` gains the CMS client timeout, the delayed threshold, and the stub's timing and no-answer rate, so a demo can switch silence off.

### Test approach

- Domain tests run the card service against a scripted fake CMS and a fake clock: the overlap rules, settling by read-back, delayed, and the money rules, with no server and no waiting.
- Stub tests use a scripted random source, the fake clock and Vitest fake timers to check latency, both kinds of silence, and PENDING turning into APPLIED, deterministically.
- HTTP tests use supertest against `createApp` with fakes to check the contract, the status codes, identical 404 bodies, the limit parsing, and that no response or log line contains a CMS reference or an unmasked card number.
- Each PRD-0001 acceptance criterion maps to at least one test.

## Migration and rollback

This is a new service with no stored data, so there is nothing to migrate. The work changes no existing shared Cards API, since it only adds new routes under `/cards` and a `code` field on the service's own error bodies. `/health` is unchanged. Error responses carry only the mapped wording, never the domain error's internal text; no client relies on that text yet. Rollback is reverting the change; memory holds no data to undo.

## Risks

- The per-card queue works within one process only: acceptable for an in-memory build; running several instances needs CMS-side request keys or a shared lock (open question).
- Value matching can credit our timed-out change with an identical change made through another channel: the card is still shown as the CMS holds it, so the customer is told the truth; only attribution in the logs can be wrong.
- The real CMS may not cancel a pending change when a change equal to the applied value arrives, which the lock-during-unlock rule relies on, or may not replace a pending change with a newer one of the same kind: both rules sit in one place in the port contract and the stub; confirm with the vendor (open question).
- A request can take up to two client timeouts, plus the time of every request queued ahead of it on the same card, so the wait grows with the queue: each request in the queue is bounded, so every request still ends with a defined outcome.
- A change that got no answer may still reach the CMS after a read-back has closed it as "did not take effect", so a change decided before the next successful read-back rests on an outdated basis: that read-back reports the late change as pending, so the view shows it and the decision rules treat it like any pending change; CMS request keys or change IDs would close the gap (open question).
- After a read-back with no answer, an unlock or controls change sent under the "otherwise send" rules can, when it equals the applied value, cancel a pending change the service did not know about (for example, an unlock that cancels a lock made through another channel and still pending), which is what the rule against unlocking while a lock is pending exists to prevent: the next successful read-back shows the card as the CMS holds it; CMS request keys or change IDs would close the gap (open question).
- A no-answer read on a card never read before leaves no confirmed values to show: the view says so and shows `confirmed: null` instead of guessing.

## Acceptance criteria

- AC-1: Every PRD-0001 acceptance criterion (AC-1 to AC-33) is covered by at least one automated test, and `npm run check` passes.
- AC-2: Given a fake CMS that answers a lock with PENDING, when the customer locks, then the response is 202 with `change.state` `pending` and `card.confirmed.lock` `unlocked`.
- AC-3: Given a fake CMS that never answers a lock, when the customer locks, then the response is 202 with `change.state` `unknown` within the read-back time plus one client timeout, and a later read-back that finds the lock sends no second lock.
- AC-4: Given a fake CMS that answers every call and two lock requests on the same unlocked card at the same moment, when both finish, then the CMS received exactly one lock.
- AC-5: Given a missing card ID and another customer's card ID, when each is viewed, locked, unlocked or changed, then the status and body are identical in all cases.
- AC-6: Given a controls body with `perTransactionLimit` `"2500.50"`, when it is accepted, then the CMS receives 250050 centavos and the view shows `"2500.50"`; the number `2500.5` is refused with 400.
- AC-7: Given the test suite's responses and captured log lines, when they are searched, then no CMS reference and no card number other than the masked form appears.
- AC-8: Given a domain error whose internal message contains a CMS reference, when it reaches the error handler, then the response carries only the mapped wording.
- AC-9: Given a scripted random source and fake timers, when the stub tests run twice, then they produce the same results and take no real waiting time.
- AC-10: Given `src/domain`, when `npm run lint` runs, then no domain file imports Express, `entrypoints` or `infrastructure`.

## Open questions

- Does the real CMS accept a request key or return a change ID, so a resent change cannot apply twice, a timed-out change can be matched exactly, and a timed-out change that arrives after a read-back closed it can be recognized? (Tech Lead)
- Does the real CMS replace a pending change with a newer one of the same kind, does it apply a change equal to the current value at once, and does such a change cancel a pending change of the same kind (a lock sent while an unlock is pending on a card that is still locked)? (Tech Lead, with the vendor)
- What client timeout does the vendor's service level support, and is 5 seconds acceptable for the app's own request timeout? (Tech Lead)
- Will the service run as more than one instance, which would need coordination beyond the in-process queue? (Tech Lead)
- Where does the app get a customer's card IDs (the service has no list endpoint), and are they the same IDs the existing shared Cards APIs use? (Tech Lead)
- Suggestion: Virtual Card and Installment Conversion could reuse the card record, ownership lookup, queue and error table; nothing is built for them now.
- Suggestion: should a view tell the customer once that an earlier unknown change turned out not to take effect, instead of only showing the card as the CMS holds it? (Product Owner)
- Two overlap cases follow one PRD-0001 rule over another: a lock on a card last confirmed locked, with nothing open and a read-back that gets no answer, is sent and ends as unknown (AC-15 over FR-15 and AC-16); and a repeated unlock while an unlock is pending, another change is unknown and the read gets no answer, is refused as an earlier change still being confirmed (FR-11 over FR-30). Are these the intended outcomes? (Product Owner)
- The wording, limit rules, bank-side status and unlock verification questions in PRD-0001 remain open and affect the message table and the limit checks. Whether unlocking needs a one-time PIN or other step-up verification would, if yes, change the unlock contract, for example a verification field in the request or a two-step flow. (Product Owner)
