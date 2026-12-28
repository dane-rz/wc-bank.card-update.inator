---
id: PRD-0001
title: Card Lock/Unlock and Spending Controls
status: Approved
created: 2026-12-27
updated: 2026-12-28
links:
  source:
  related: [RFC-0004]
  supersedes:
  superseded_by:
---

# PRD-0001: Card Lock/Unlock and Spending Controls

## Outcome
A WC Bank customer can view, lock/unlock, and change spending controls on a card they own, and the service only ever reports a change as in effect once the CMS confirms it is applied.

## Problem
WC Bank retail customers hold one or more credit or debit cards in the bank's mobile app. The brief presents lock/unlock and spending controls as new features, which suggests that customers cannot today stop a misplaced card from being used through the app, or limit where or how a card is used (online, overseas, at ATMs, or above a set amount per transaction).

The difficulty is that the Cards Management System (CMS), the bank's system of record for card status, controls and limits, is run by a third-party vendor and is slow and not always reliable. A call typically takes 1 to 3 seconds and occasionally times out with no response; the CMS stub in this build makes every call take 1 to 3 seconds and lets about 1 in 10 calls time out. An accepted change can take up to 60 seconds to take effect on card transactions. If the app tells a customer their card is locked before the CMS has actually applied the lock, the customer believes they are protected when they are not. The bank's quality expectations require that what the customer sees matches what the bank's systems will actually do.

This work is the squad's first story. The bank wants the first features in its monthly release at the end of Cycle 3 (about six weeks from the start of Cycle 1).

Source brief: "Software Engineer — Practical Exam — WC Bank Cards" (Appendices A to D).

## Goals
- A customer can see a card's status and spending controls, showing only what the CMS has confirmed, with any pending change shown separately.
- A customer can temporarily lock a misplaced card and unlock it when found.
- A customer can turn online, overseas and ATM transactions on or off per card and set a per-transaction limit in Philippine pesos.
- The customer is never told a change is in effect until the CMS confirms it, and is never told a change failed when its outcome is unknown.
- When something goes wrong, the customer gets an understandable message and nothing is changed silently.
- Existing Cards journeys keep working, including the Cards screens and APIs shared with the Cards Tribe.

## Non-goals
- Virtual Card (request a virtual card and view its card number, expiry and CVV). The brief scopes this first story to card lock/unlock and spending controls. Beyond that, the brief requires sensitive card details to be shown "only to the right customer, at the right moment", which needs its own security design. Likely needs, not stated in the brief: step-up verification at the moment of reveal, and no logging or caching of those details.
- Installment Conversion (convert an eligible past credit card purchase into monthly installments). The brief scopes this first story to card lock/unlock and spending controls. Beyond that, the brief does not yet define which purchases are eligible or what the "available terms" are. A likely need, not stated in the brief: interest disclosure.
- Notifying customers by push or SMS when a change applies. Notifications are owned by another bank team.
- Any user interface. This work is the backend service only.
- Integration with the real CMS. This build talks to a CMS stub that behaves as the brief describes.
- Storage that survives a restart. This build keeps its data in memory.

## Users and scenarios
- Customer who misplaced a card: locks the card from the app, sees that the lock is accepted and expected to take effect within about a minute, and later sees it confirmed as in effect.
- Customer who found the card: unlocks it and gets back exactly the spending controls they had before the lock (assumption A-4).
- Customer who wants tighter control: turns off overseas and ATM use and sets a per-transaction limit on one card without affecting their other cards.
- Customer on a poor CMS response: the CMS does not answer in time; the customer is told the bank could not confirm the change yet, not that it failed, and the service finds out the real outcome before accepting any further change to that card other than a lock.
- Customer whose card the bank has blocked, or that has expired or been canceled: sees the card with its real status and is told it cannot be changed (assumption A-2).

## Assumptions
The brief leaves these points open. This build and its CMS stub follow them until the related open questions are answered.

- A-1 (dependency): The CMS enforces a lock and the confirmed spending controls on transactions. It blocks new transactions on a locked card regardless of its spending controls, and it blocks transactions that a confirmed control disallows: online, overseas or ATM use that is turned off, or an amount above the per-transaction limit. This service does not block transactions itself, so its tests cannot show either.
- A-2: A card can have a *bank-side status*, a state set by the bank rather than the customer, such as blocked, expired or canceled. The customer cannot change such a card, and the stub models these statuses.
- A-3: Locking a card that is already locked, or unlocking a card that is already unlocked, is treated as a request already satisfied, not as an error. Repeating a lock or an unlock that is already pending is treated as a request already in progress, also not an error.
- A-4: The CMS accepts spending-controls changes while a card is locked and keeps them through the lock, so they are active once the card is unlocked; unlocking returns the card to its controls as last set.
- A-5: A per-transaction limit is at least ₱1.00 and no higher than a maximum the bank holds for each card; "no limit" is a separate choice; ₱0 is refused; amounts have at most two decimal places.
- A-6: Changes come in two kinds. A *status change* is a lock or an unlock. A *controls change* is a change to the online, overseas or ATM settings or the per-transaction limit. A lock is accepted even while an earlier change's outcome is unresolved. The rules for overlapping changes under Requirements were chosen by the author and are to be confirmed with the Product Owner.

## Requirements

Terms used below:
- *Confirmed value*: the value the CMS reports as applied to the card.
- *Pending value*: a value the CMS has accepted but not yet reported as applied.
- *Change outcomes*: every change the CMS is asked to make ends in one of three outcomes: accepted but not yet in effect, confirmed in effect, or outcome unknown. Their labels and customer wording are left to the RFC and the Product Owner.

Viewing a card
- FR-1: The system lets a customer view the status and spending controls of a card they own.
- FR-2: The system shows confirmed values as the card's current status and controls, and shows any pending value separately as a change accepted but not yet in effect, never as the current value.
- FR-3: The system shows a card with a bank-side status with its real status (assumption A-2).
- FR-4: The system treats a card that belongs to another customer, or that does not exist, as not found, and gives the same response in both cases.
- FR-5: When the CMS does not answer a read of the card, the system tells the customer the current status could not be retrieved, or marks any value it shows as not freshly confirmed, and never shows such a value as confirmed.

Change outcomes
- FR-6: After the CMS accepts a change, the system reports it as accepted but not yet in effect, and states that it is expected to take effect within about a minute.
- FR-7: When a change is still pending after about a minute, the system shows it as delayed, never as in effect.
- FR-8: The system reports a change as confirmed in effect only after the CMS confirms it is applied.
- FR-9: When the CMS does not respond to a change in time, the system reports the change's outcome as unknown and never reports it as failed.
- FR-10: The system resolves a change whose outcome is unknown by reading the card's state back from the CMS, both before it acts on any further change to that card and when the card is next viewed, and it does not send the change again if the read-back shows the CMS already has it; a lock does not wait for that read-back to succeed (FR-11).
- FR-11: A read-back that itself gets no answer leaves the change unresolved, treated as neither success nor failure: a view shows that change's outcome as unknown, a lock is still accepted and sent to the CMS, and any other further change to the card is not accepted, with a message that the earlier change is still being confirmed.
- FR-12: When a request fails or is rejected, the system gives the customer an understandable message and leaves the card's status and controls unchanged.

Lock and unlock
- FR-13: The system lets a customer lock a card they own, to stop new transactions temporarily (the CMS does the blocking; assumption A-1).
- FR-14: The system lets a customer unlock a card they locked.
- FR-15: When a customer locks a card that is already locked, or unlocks a card that is already unlocked, with no status change pending or unresolved, the system accepts the request and reports the current state without sending a change to the CMS (assumption A-3).
- FR-16: The system accepts a spending-controls change while the card is locked; once the CMS confirms it, the system describes the change as saved and active once the card is unlocked (assumption A-4).
- FR-17: Unlocking returns the card to its spending controls exactly as last set, never to defaults (assumption A-4).
- FR-18: The system's description of a lock says it blocks new transactions and never says that all charges stop.

Spending controls
- FR-19: The system lets a customer turn online, overseas and ATM transactions on or off, each independently, per card.
- FR-20: The system lets a customer set a per-transaction limit in Philippine pesos with at most two decimal places, handled as an exact amount without rounding error (assumption A-5).
- FR-21: The system accepts a per-transaction limit of at least ₱1.00 and no higher than the maximum the bank holds for that card (assumption A-5).
- FR-22: The system offers "no limit" as an explicit choice, distinct from any amount (assumption A-5).
- FR-23: The system rejects a limit of ₱0 with an understandable message (assumption A-5).
- FR-24: The system rejects a limit with more than two decimal places (assumption A-5), a negative amount, or a value that is not a number, with an understandable message.

Overlapping changes (assumption A-6)
- FR-25: A status change and a controls change can be pending on the same card at the same time.
- FR-26: The system always accepts a lock requested while an unlock is pending, and sends it to the CMS at once.
- FR-27: Apart from the cases in FR-26 and FR-30, the system refuses a second change of the same kind while one is pending on the same card, with a message explaining that a change is already in progress. This includes an unlock requested while a lock is pending, which is refused until the lock settles, and a second controls change while one is pending.
- FR-30: When a customer requests a lock while a lock is pending, or an unlock while an unlock is pending, the system treats it as a request already in progress: it accepts the request, sends no new change to the CMS, and reports the pending change (assumption A-3).

Bank-side statuses (assumption A-2)
- FR-28: The system refuses any lock, unlock or spending-controls change on a card with a bank-side status, with a message that the card cannot be changed, and alters nothing.
- FR-29: A customer unlock never lifts a bank-side block.

Non-functional
- NFR-1: Every card request is limited to cards owned by the authenticated customer making it.
- NFR-2: Responses and logs show card numbers only in masked form.
- NFR-3: The service maps the app's card ID to the CMS's own card reference, and customers and API consumers refer to cards only by the app's card ID. The CMS reference never appears in any response; this rule is the author's decision, drawn from the brief's expectation that card details stay protected, not a stated requirement of the brief.
- NFR-4: Money amounts are exact everywhere they are accepted, stored, compared and shown; no step introduces rounding error.
- NFR-5: This work does not change the behavior of existing shared Cards APIs.
- NFR-6: The service stays responsive however slowly the CMS answers, including when it does not answer at all: every request ends in a defined outcome (one of the three change outcomes, a view result as described in FR-5, or a refusal message) rather than an open-ended wait.

## Acceptance criteria
- AC-1: Given a customer owns a card whose confirmed status is active, when they view it, then they see its status and the online, overseas, ATM and per-transaction limit settings the CMS has confirmed.
- AC-2: Given a card with a pending lock, when the customer views it, then the current status is shown as unlocked and the lock is shown separately as accepted but not yet in effect.
- AC-3: Given a card owned by another customer, when a customer views, locks, unlocks or changes its controls, then they get the same not-found response as for a card that does not exist, and the card is not changed.
- AC-4: Given the CMS does not answer a read of the card, when the customer views it, then the response either says the current status could not be retrieved or marks every value shown as not freshly confirmed, and no value is presented as confirmed.
- AC-5: Given an unlocked active card, when the customer locks it and the CMS accepts, then the response says the lock is accepted and expected to take effect within about a minute, and does not say the card is locked.
- AC-6: Given a lock the CMS accepted more than about a minute ago and still reports as pending, when the customer views the card, then the lock is shown as delayed and the card is not shown as locked.
- AC-7: Given a lock the CMS has accepted, when the CMS later reports it applied and the customer views the card, then the card is shown as locked.
- AC-8: Given the CMS does not respond to a lock request, when the request ends, then the customer is told the lock's outcome is unknown, and is not told it failed.
- AC-9: Given a lock whose outcome is unknown, when the customer tries to lock again, then the service reads the card back from the CMS first; if the CMS already has the lock, no second lock is sent and the customer sees the true state.
- AC-10: Given a lock whose outcome is unknown, when the customer tries to unlock the card, then the service reads the card back from the CMS before sending any unlock, and handles the unlock against the state the read-back shows.
- AC-11: Given a lock whose outcome is unknown, when the customer submits a controls change, then the service reads the card back from the CMS before sending the controls change, and handles it against the state the read-back shows.
- AC-12: Given a lock whose outcome is unknown and a CMS that does not answer the read-back, when the customer views the card, then the lock's outcome is shown as unknown, neither as in effect nor as failed.
- AC-13: Given a lock whose outcome is unknown and a CMS that does not answer the read-back, when the customer submits any further change to that card other than a lock, then the change is not accepted, nothing is sent to the CMS, and the customer is told the earlier change is still being confirmed.
- AC-14: Given a request the CMS rejects or a request that fails validation, when the customer submits it, then they get an understandable message and the card's status and controls are the same as before.
- AC-15: Given a card with no unresolved change and a CMS that does not answer, when the customer views the card, locks it, unlocks it or changes its controls, then each request ends in a defined outcome: for the view, the result described in AC-4; for each change, an unknown outcome.
- AC-16: Given a card whose confirmed status is locked, with no status change pending or unresolved, when the customer locks it, then the request is accepted, the response reports the card as locked, and no change is sent to the CMS; the same holds for unlocking a card whose confirmed status is unlocked (assumption A-3).
- AC-17: Given a card with overseas off, ATM off and a ₱5,000.00 limit, when the customer locks and then unlocks it, then after the unlock is confirmed in effect the card has overseas off, ATM off and a ₱5,000.00 limit (assumption A-4).
- AC-18: Given a locked card, when the customer turns online transactions off and the CMS confirms it, then the change is described as saved and active once the card is unlocked, and after unlock the card has online transactions off (assumption A-4).
- AC-19: Given the customer locks a card, when they read the lock description, then it says new transactions are blocked and does not say that all charges stop.
- AC-20: Given an active card, when the customer submits a limit of ₱2,500.50, then the limit is accepted and later shown as exactly ₱2,500.50.
- AC-21: Given an active card, when the customer submits a limit of ₱0.50, ₱10.005, a negative amount or a non-numeric value, then each is rejected with an understandable message and the limit is unchanged (assumption A-5).
- AC-22: Given an active card, when the customer submits a limit of ₱0, then it is rejected with an understandable message and the limit is unchanged (assumption A-5).
- AC-23: Given an active card, when the customer submits a limit above the maximum the bank holds for that card, then it is rejected with a message, and the limit is unchanged (assumption A-5).
- AC-24: Given an active card, when the customer chooses "no limit", then the card is shown with no limit, distinct from any amount (assumption A-5).
- AC-25: Given a pending lock, when the customer changes spending controls, then the controls change is accepted (assumption A-6).
- AC-26: Given a pending controls change, when the customer submits another controls change, then it is refused with a message that a change is already in progress, and the pending change is unaffected (assumption A-6).
- AC-27: Given a pending unlock, when the customer locks the card, then the lock is accepted and sent to the CMS at once (assumption A-6).
- AC-28: Given a pending lock, when the customer tries to unlock, then the unlock is refused with a message that the lock is still being applied (assumption A-6).
- AC-29: Given a card the bank has blocked, or that has expired or been canceled, when the customer views it, then it is shown with its real status (assumption A-2).
- AC-30: Given a card the bank has blocked, or that has expired or been canceled, when the customer tries to lock, unlock or change its controls, then they are told the card cannot be changed and nothing is altered (assumption A-2).
- AC-31: Given any card request, when the response and the service logs are inspected, then the card number appears only in masked form and the CMS card reference does not appear in the response.
- AC-32: Given a change whose outcome is unknown and a CMS that does not answer the read-back, when the customer locks the card, then the lock is accepted and sent to the CMS.
- AC-33: Given a pending lock, when the customer locks the card again, then the request is accepted, no new change is sent to the CMS, and the response reports the lock as accepted but not yet in effect (assumption A-3).

## Success metrics
- The automated tests show no case where the service reports a change as confirmed in effect before the CMS confirmed it.
- The automated tests show no case where a CMS timeout is reported to the customer as a failure.
- The automated tests show every change with an unknown outcome resolved by reading back from the CMS before any further change to that card other than a lock is accepted, with no duplicate change sent.

## Open questions
- Sign-off on the assumptions A-1 to A-6; this build proceeds on them until the Product Owner confirms or corrects them. (Product Owner)
- Customer wording for each of the three change outcomes and for a delayed change, and whether showing a lock as accepted but not yet in effect is acceptable when customers may expect a lock to take effect instantly. (Product Owner)
- What a lock does not block, such as recurring or scheduled charges, and how the lock description should say so. (Product Owner)
- Whether the real CMS accepts spending-controls changes while a card is locked and keeps them through the lock, so they apply once the card is unlocked (assumption A-4). (Product Owner)
- The per-transaction limit rules for credit and debit cards: the minimum, the maximum and where the per-card maximum comes from (credit limit, account cap or another bank rule), what ₱0 means, whether "no limit" is allowed, and how many decimal places are accepted (assumption A-5). (Product Owner)
- Whether the rules for overlapping status and controls changes match how the bank wants them handled (assumption A-6). (Product Owner)
- The full list of bank-side card statuses and the customer message for each (assumption A-2). (Product Owner)
- Whether unlocking needs a one-time PIN or other step-up verification. (Product Owner)
- Whether customers are notified when a change applies, and by which bank team's service. (Product Owner)
