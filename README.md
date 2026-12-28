# Daniel James Rodriguez — SE Practical — WC Bank Cards

This repository, `wc-bank.card-update.inator`, is the backend for WC Bank card lock/unlock and spending controls, built against a CMS stub that is slow, sometimes silent, and applies changes up to a minute late. Node.js, Express and TypeScript; in-memory storage; no UI. Scope is lock/unlock and spending controls only.

The full reasoning is in the [PRD](docs/prd/0001-card-lock-and-spending-controls.md) (what and why), the [RFC](docs/rfc/0004-card-lock-and-controls-service.md) (design, options and risks) and the ADRs on [TypeScript 6](docs/adr/0002-typescript-6-for-type-aware-linting.md) and the [hexagonal layout](docs/adr/0003-hexagonal-layout-by-layer.md).

## Run it and run the tests

Requires Node.js 22.18 or later.

```sh
npm install                  # dependencies are pinned exactly
npm run dev                  # start on port 3000, reload on change
npm run build && npm start   # or: compile to dist/ and run the compiled server
npm run check                # type check, lint, format check and tests (the CI-equivalent check)
npm test                     # tests only
```

`GET /health` returns 200 once the server is up. The tests need no running server and no real waiting: the stub's delays run under fake timers.

On Windows PowerShell 5.1, `curl` is an alias for `Invoke-WebRequest`, so use `curl.exe` there (see the examples below).

### What the tests cover, and why

The tests go deepest where a mistake would mislead a customer, expose data or move money wrongly. In order of the harm a failure would cause:

- **Nothing is reported as applied before the CMS says APPLIED, and a timeout answers `unknown`, never "failed".** This is the brief's core rule: never tell the customer something untrue (`test/domain/card-service.*.test.ts`, `test/domain/settle.test.ts`).
- **A timed-out change is settled by reading the CMS, never resent.** A resend could undo a later change. One end-to-end test drives a silent CMS and checks that only one lock is ever sent (`test/integration/stub-end-to-end.test.ts`).
- **Another customer's card answers exactly like a missing card**, with the same status and message, and the CMS is never called (`test/entrypoints/http/cards.test.ts`, `test/domain/card-service.*.test.ts`).
- **No response or log line contains a CMS reference or an unmasked card number.** One test drives every endpoint and searches everything it captured (`test/integration/no-leaks.test.ts`).
- **Limits are exact.** `"2500.50"` becomes 250050 centavos and shows back unchanged; numbers, a third decimal, ₱0 and amounts over the card's maximum are refused (`test/domain/money.test.ts`, `test/entrypoints/http/parse-controls.test.ts`).
- **Requests on the same card run one at a time**, so two simultaneous locks send one lock, and a queued unlock decides on the state the lock before it left (`test/domain/card-queue.test.ts`, `test/domain/card-service.lock.test.ts`).
- **The stub behaves as the brief describes:** 1 to 3 seconds per call, silent calls, and pending changes applied later. Every other test relies on it (`test/infrastructure/cms/cms-stub.test.ts`).

### Settings

All settings are optional environment variables, read in [src/config.ts](src/config.ts). An invalid value stops the server at startup with a message naming the setting.

| Variable                      | Default | Meaning                                                                      |
| ----------------------------- | ------- | ---------------------------------------------------------------------------- |
| `PORT`                        | `3000`  | Port the server listens on                                                   |
| `CMS_TIMEOUT_MS`              | `5000`  | How long the service waits for the CMS before treating the call as no answer |
| `DELAYED_AFTER_MS`            | `60000` | How long a pending change waits before it is shown as `delayed`              |
| `CMS_STUB_MIN_LATENCY_MS`     | `1000`  | Shortest stub response time                                                  |
| `CMS_STUB_MAX_LATENCY_MS`     | `3000`  | Longest stub response time                                                   |
| `CMS_STUB_NO_ANSWER_RATE`     | `0.1`   | Share of stub calls that never answer, from 0 to 1                           |
| `CMS_STUB_MAX_APPLY_DELAY_MS` | `60000` | Longest time before an accepted change becomes APPLIED                       |

For a demo without silent failures, set `CMS_STUB_NO_ANSWER_RATE=0`. To see the unknown outcome every time, set it to `1` (a shorter `CMS_TIMEOUT_MS`, such as `2000`, makes that quicker).

```sh
CMS_STUB_NO_ANSWER_RATE=0 npm run dev                      # Git Bash, macOS, Linux
```

```powershell
$env:CMS_STUB_NO_ANSWER_RATE = "0"; npm run dev            # PowerShell
```

### Project layout

```
src/
  domain/          business rules and ports; plain TypeScript
  entrypoints/     adapters that receive requests (HTTP via Express)
  infrastructure/  adapters that implement domain ports (clock, CMS stub and client, logging, storage, seed data)
  config.ts        settings read from the environment
  main.ts          wires infrastructure into the entrypoints and starts the server
```

Dependencies point inward: `entrypoints -> domain <- infrastructure`. The domain never imports Express or anything from `entrypoints/` or `infrastructure/`, and lint enforces it. Only `main.ts` knows all three layers.

## API

| Endpoint                      | Body                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /cards/:cardId`          | none                                                                                                             |
| `POST /cards/:cardId/lock`    | none                                                                                                             |
| `POST /cards/:cardId/unlock`  | none                                                                                                             |
| `PUT /cards/:cardId/controls` | `{ "online": bool, "overseas": bool, "atm": bool, "perTransactionLimit": "2500.50" or null }`, all four required |

**Sign-in.** Every card request needs an `x-customer-id` header. It stands in for the authenticated customer ID the brief says requests arrive with; real authentication is out of scope. Without it the answer is 401. A card that belongs to another customer answers exactly like a card that does not exist (404).

**Seeded data** ([src/infrastructure/seed.ts](src/infrastructure/seed.ts)). Data lives in memory and resets on restart.

| Customer   | Card ID    | Type   | Last four | Bank status | Lock     | Controls at start                           | Card maximum |
| ---------- | ---------- | ------ | --------- | ----------- | -------- | ------------------------------------------- | ------------ |
| `cust-001` | `card-001` | credit | 4242      | active      | unlocked | all on, no limit                            | ₱50,000.00   |
| `cust-001` | `card-002` | debit  | 7531      | active      | unlocked | online on, overseas off, ATM off, ₱5,000.00 | ₱20,000.00   |
| `cust-001` | `card-003` | credit | 8642      | active      | locked   | all on, no limit                            | ₱30,000.00   |
| `cust-002` | `card-101` | credit | 9753      | blocked     | unlocked | all on, no limit                            | ₱50,000.00   |
| `cust-002` | `card-102` | credit | 3197      | expired     | unlocked | all on, no limit                            | ₱50,000.00   |
| `cust-002` | `card-103` | debit  | 6428      | canceled    | unlocked | all on, no limit                            | ₱50,000.00   |

**Examples** (Git Bash, macOS, Linux; on PowerShell 5.1 write `curl.exe` and escape the quotes inside the JSON body as `\"`):

```sh
curl -i http://localhost:3000/cards/card-001 -H "x-customer-id: cust-001"
curl -i -X POST http://localhost:3000/cards/card-001/lock -H "x-customer-id: cust-001"
curl -i -X POST http://localhost:3000/cards/card-003/unlock -H "x-customer-id: cust-001"
curl -i -X PUT http://localhost:3000/cards/card-001/controls -H "x-customer-id: cust-001" \
  -H "content-type: application/json" \
  -d '{"online":true,"overseas":false,"atm":true,"perTransactionLimit":"2500.50"}'
```

```powershell
curl.exe -i -X PUT http://localhost:3000/cards/card-001/controls -H "x-customer-id: cust-001" -H "content-type: application/json" -d '{\"online\":true,\"overseas\":false,\"atm\":true,\"perTransactionLimit\":\"2500.50\"}'
```

Each card request reads the card from the CMS first, so expect 1 to 3 seconds per call, and up to about 10 seconds when the CMS does not answer.

### Response shape

A view answers 200 with the card. What the CMS has confirmed and what is still in progress are kept apart, so a pending value can never be read as the current one. This is a lock answered 202 from a run against the stub (abridged):

```json
{
  "change": {
    "kind": "lock",
    "state": "pending",
    "message": "Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then."
  },
  "card": {
    "id": "card-001",
    "type": "credit",
    "maskedNumber": "**** **** **** 4242",
    "maxPerTransactionLimit": "50000.00",
    "canBeChanged": true,
    "fresh": true,
    "confirmedAt": "2026-12-28T02:07:00.666Z",
    "confirmed": {
      "lock": "unlocked",
      "bankStatus": "active",
      "controls": { "online": true, "overseas": true, "atm": true, "perTransactionLimit": null }
    },
    "changes": [{ "kind": "lock", "state": "pending", "requestedAt": "2026-12-28T02:07:00.666Z", "message": "..." }]
  }
}
```

- `confirmed` holds the values the CMS reports as applied: `lock` (`locked` or `unlocked`, set by the customer) and `bankStatus` (`active`, `blocked`, `expired` or `canceled`, set by the bank) are separate, so an unlock can never lift a bank block.
- `changes` lists every change not yet in effect. `state` is `pending`, `delayed` (pending longer than `DELAYED_AFTER_MS`) or `unknown` (sent, and the CMS never answered). A controls change also carries `requested`, the four values asked for.
- `fresh` is `false` when the CMS did not answer this request's read. Then `confirmed` holds the last confirmed values (or `null` if there are none), `confirmedAt` says when, and a top-level `notice` explains it, for example: "We could not reach the card system just now. The values shown were last confirmed on 2026-12-28 at 10:07 Philippine time. Any changes shown are as last known."
- `canBeChanged` is `false` for a card with a bank status other than `active`, and `null` when nothing has been confirmed yet.
- Limits are peso strings with exactly two decimals (`"2500.50"`); `null` means no limit. A request must send the limit as a string with at most two decimals, at least `"1.00"` and at most the card's maximum; a JSON number, `"0"`, a sign or a third decimal is refused.
- A lock, unlock or controls change answers `{ "change": { "kind", "state", "message" }, "card": <view>, "notice"? }`, where `change.state` is `applied`, `pending`, `delayed` or `unknown`.

### Status codes

| Status | When                                                                                                                | Error `code`                 |
| ------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 200    | A view; a change the CMS reports APPLIED; a lock on a card already locked (or an unlock on a card already unlocked) |                              |
| 202    | A change accepted but not yet in effect, already in progress, or with an unknown outcome                            |                              |
| 400    | Invalid body or limit; `field` names the input                                                                      | `invalid_request`            |
| 401    | No `x-customer-id` header                                                                                           | `not_signed_in`              |
| 404    | Missing card, or another customer's card                                                                            | `card_not_found`             |
| 409    | Card blocked, expired or canceled                                                                                   | `card_not_changeable`        |
| 409    | An unlock while a lock is pending, or a controls change while another is pending                                    | `change_in_progress`         |
| 409    | An earlier change's outcome is still unknown and the CMS did not answer the read                                    | `earlier_change_unconfirmed` |
| 409    | The CMS refused the change for another reason                                                                       | `change_rejected`            |
| 500    | Unexpected error                                                                                                    | `internal_error`             |

Errors from the card routes look like `{"error":{"code":"invalid_request","message":"Per-transaction limit cannot be more than ₱20,000.00 for this card.","field":"perTransactionLimit"}}`. Every error body has a `code` and a `message`, including those the framework produces: malformed JSON answers 400 `invalid_request`, an oversized body 413 `body_too_large`, an unsupported character encoding 415 `unsupported_encoding`, any other unreadable request 400 `invalid_request`, and an unknown route 404 `not_found`.

### How this differs from the brief's suggested shape, and why

- **202 for changes not yet in effect.** The CMS may apply an accepted change up to a minute later, so only an APPLIED change answers 200, and a client cannot mistake "accepted" for "done".
- **The view separates confirmed values from changes in progress**, and the lock state from the bank's own status, so a pending lock never looks like a locked card.
- **Changes return the card view** with the outcome, so the app needs no second call.
- **The limit is a peso string, not a number.** A JSON number such as `1.15` is already inexact once parsed. `null` is an explicit "no limit".
- **`PUT /controls` requires all four controls.** It is a full replacement, so the request equals what the CMS is asked to hold.
- **Two additions:** the `x-customer-id` header carries the customer ID the brief says arrives with each request, and errors carry a fixed `code` so the app can react without parsing text.

## Key decisions and trade-offs

Details in the RFC's [Decision](docs/rfc/0004-card-lock-and-controls-service.md#decision) and [Design](docs/rfc/0004-card-lock-and-controls-service.md#design) sections.

- **Every request starts by reading the card from the CMS**, so every state shown and every refusal rests on what the CMS holds now. Trade-off: each request pays a CMS call of 1 to 3 seconds, and a change makes two. A background poller was rejected: nothing is pushed to the customer, so its freshness would go unseen.
- **A timeout means the outcome is unknown, not failed.** After `CMS_TIMEOUT_MS` (5 seconds) the change is recorded as `unknown` and answered 202. It is never resent; the next read settles it by comparing the requested value with what the CMS reports. Trade-off: an identical change made through another bank channel can be credited to ours in the logs, and a lost change that reaches the CMS late is seen only on a later read. CMS request keys would close both gaps ([Risks](docs/rfc/0004-card-lock-and-controls-service.md#risks)).
- **A change is reported as applied only when the CMS says APPLIED.** Until then the customer reads "usually takes effect within about a minute", then "taking longer than usual" after `DELAYED_AFTER_MS`. Trade-off: the customer is not told "your card is locked" at once.
- **A lock is always accepted**, even while another change is pending or unknown, because stopping a misplaced card matters most. Other changes get a 409 while an earlier change is unconfirmed. Trade-off: the customer may have to retry an unlock or a controls change.
- **One request at a time per card**, in arrival order, so two simultaneous locks send one lock; different cards never wait for each other. Trade-off: a request can wait behind others on the same card, and the queue works only within one process.
- **Money is whole centavos in an integer**, parsed from the peso string by a strict pattern, so no step rounds ([Money](docs/rfc/0004-card-lock-and-controls-service.md#money-srcdomainmoneyts)). Trade-off: clients must send a string.
- **Card data and the CMS reference stay inside.** Only the last four digits are stored and shown (`**** **** **** 4242`), the CMS reference never leaves the card record and the CMS adapter, and another customer's card answers with the same bytes as a missing one. A test searches every response and log line for a CMS reference or an unmasked number.

## What I left out and what I would do next

Left out on purpose:

- **Virtual Card.** Showing a card number, expiry and CVV needs its own security design, such as step-up verification at reveal.
- **Installment Conversion.** Eligible purchases and terms are not yet defined, and interest disclosure is likely needed.
- **Notifications** (owned by another bank team), a UI, the real CMS, and a card list endpoint (the app is assumed to know its card IDs).

Next, with more time:

- Persistent storage, and coordination across several instances.
- Real authentication in place of the `x-customer-id` header.
- Request logging, metrics and alerts on the CMS no-answer rate and response times.
- CMS request keys, once the vendor confirms them, so a timed-out change is matched exactly and can be resent safely.
- Contract tests against the vendor's test environment for the stub's assumptions.

Known gaps:

- A connection error after a change was sent answers 500 "Something went wrong". It should be reported as unknown, since the change may have reached the CMS.

## Questions for the Product Owner or Tech Lead

1. **(Product Owner)** When a lock got no answer and a later read shows it never reached the CMS, the card simply shows as unlocked, with no message. Should the customer be told once? The customer may still believe a misplaced card is locked.
2. **(Product Owner)** What are the per-transaction limit rules for credit and debit cards: minimum, maximum, where the per-card maximum comes from, and what ₱0 means? The build assumes ₱1.00 up to a per-card maximum with two decimals, refuses ₱0, and allows "no limit".
3. **(Product Owner)** Does unlocking need a one-time PIN or other step-up verification? If so, the unlock request changes shape.
4. **(Tech Lead)** Does the real CMS accept a request key or return a change ID? Without one, a timed-out change can only be matched by value and never resent safely.
5. **(Tech Lead, with the vendor)** Does a newer pending change replace an older one of the same kind, and does a change equal to the current value cancel a pending one? The lock-while-unlock-pending rule depends on it.
6. **(Tech Lead)** Which conventions should match the shared Cards APIs, such as the error body?
7. **(Tech Lead)** Who owns performance and security testing, which the brief says "has not yet been agreed"? And what load must the CMS and this service handle?

## AI usage notes

The only AI tool was **Claude**, through Claude Code, with a custom set of agents and skills in [.claude/](.claude/), one agent per job: writing, planning, executing, reviewing and verifying.

**What it generated:** drafts of the PRD, RFC and ADRs, the implementation plan, the code and tests (380 tests in 22 files), and the reviews.

**How the output was checked:**

- Before planning, a check of each RFC claim against the code caught a contradiction: the RFC had the CMS client log the card ID but gave it only the CMS reference, which must never be logged.
- After each phase `npm run check` had to pass, and in several phases a rule was broken on purpose to confirm a test fails. The finished change went to a panel of independent review agents, so no agent reviewed its own work.
- The service was run locally against the stub with real delays and silence, including a real no-answer that a later read settled.

**Two examples:**

1. **Bug found by the review panel.** A card ID with broken percent-encoding (`/cards/%E0%A4%A`) answered 500, because Express fails to decode it before any card-route code runs; a separate skeptic agent tried to disprove each must-fix candidate and downgraded the others to small revisions or notes. The review fixes added a handler that answers the standard 404 (or 401 without sign-in), the same as a missing card. Six tests were confirmed to fail without the handler, and the live run shows the 404.
2. **Something I removed.** Before writing this up I had Claude score the work against the brief's rubric. One recent addition, a per-request HTTP log line, was production polish the brief does not ask for. I decided to remove it and stop adding code, and spent the time on this write-up instead.

**Where I stepped in most: the documents.** I made few manual changes to the code; my own checking went into the PRD and the RFC. I reviewed the PRD against the brief and the RFC against the PRD, and steered both when they drifted:

- Early PRD drafts treated the Cards Tribe and the CMS as real teams and services with behavior they could look up. I corrected the drafts to work from the brief's scenario, where both exist only as described there.
- An early PRD draft also pointed to how other banks handle card locks, such as BPI's instant lock, as a model. I removed that, because the brief is explicit that the CMS is a third-party system whose delay is outside our control, so an instant lock is not something this service can promise.

## How I would operate

**Shared codebase.** Working with another team on the same release train, I would prioritize learning who owns what and reading the existing APIs and screens. I would do my best to keep my changes additive and deliver them in several small pull requests, so they stay digestible for both AI and human reviewers. I would immediately request test cards and accounts for development testing, and set up a local stub so I am not blocked whenever the shared SIT environment is down. The existing regression suite is mostly manual, so I would automate the Cards journeys this work touches.

**Unclear story, slow Product Owner.** As in the PRD and the RFC here, I write each open point down as a numbered assumption with a sensible default, build on it so it is easy to change (all customer wording sits in one file), and send the Product Owner a short list of specific questions, each with my proposed answer, so a reply can be a "yes". Anything touching money or what the customer is told stays provisional until confirmed. I personally lean toward iterative development, so open questions do not have to be closed before development starts. I develop deliberately, knowing that the answers might change the implementation in progress.

**Quality Engineers from the start.** I would share Given/When/Then acceptance criteria before building and ask the Quality Engineers to challenge them, especially the slow, silent and pending cases, which the configurable stub reproduces on demand. I would hand over each feature with my own test results, so every documented acceptance criterion is already covered and defects come only from cases the criteria did not foresee. In week one I would also raise performance and security testing, whose owner has not yet been agreed.

**"Always update instantly."** I would say plainly that the app cannot show a change as done before the CMS has applied it: telling a customer a lost card is locked when it is not is the failure the bank's own expectations rule out. What we can offer instead: show the request at once as accepted with an honest "usually within a minute" message, as this service does; have the app refresh while a change is pending; and tell the customer the moment the lock applies, through a background follow-up kept in an outbox on our side, or a webhook if the CMS vendor offers one. Either way the follow-up only rechecks the CMS and never resends the change. I would bring these options with their costs and let the Product Owner choose.
