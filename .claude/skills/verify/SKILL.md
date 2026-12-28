---
name: verify
description: Check an implementation against its RFC's acceptance criteria and report pass or fail with evidence. With --fix, send each failed criterion to a narrowly limited fixer, then re-check it. Use when the user types /verify or asks whether an RFC is done or meets its criteria.
argument-hint: "<RFC-ID> [--fix] [--save]"
---

# /verify

Goal: a criterion-by-criterion verdict with evidence. Without `--fix`, nothing is changed.

1. Resolve the RFC from the argument (path, number or id). Find its plan and state file under
   `.claude/work/<RFC-ID>/` if they exist.
2. Spawn the `verifier` agent with a brief that contains:
   - the RFC path, and the plan and state paths if present;
   - the base branch or commit range to compare against, if known;
   - "For each Fail, name the likely cause and the one or two files involved.";
   - "Save the report to .claude/work/<RFC-ID>/verification.md" only if `--save` was given.
3. Spot-check the report: pick at least one Pass and every Fail, and confirm the cited file,
   line or test result yourself.
4. Without `--fix`, stop here: tell the user the overall verdict, the failures and unverified
   criteria, and what you spot-checked. Offer `/verify <RFC-ID> --fix`, or a follow-up phase or
   amendment (`/amend`) run by the executor, for the failures, so every fix is recorded in the
   RFC's `state.md`. Do not send RFC failures through `/quick`; it keeps no state file.

## With --fix

The verifier never edits. For each confirmed Fail, one at a time:

1. Spawn the `fixer` agent with: the RFC id and criterion text, the verifier's evidence and
   likely cause, the files involved, the single-file test command, and "At most two files; no
   design changes, new dependencies or weaker tests; no commits and no git stash. Escalate if
   the fix needs more."
2. If the fixer escalates, mark the criterion **Escalated** and move on.
3. If it reports a fix, check `git diff --stat` (two files or fewer, none outside the criterion's
   area) and read the diff for weakened tests. Then spawn the `verifier` in re-check mode for
   that criterion only. Mark it **Fixed** only if the re-check passes; otherwise **Escalated**.

Fixes run one after another, not in parallel, so two fixers never edit the same file.

Afterward, if `state.md` exists, add a dated round under "Review rounds" (source: /verify --fix)
listing each criterion as Fixed or Escalated with the files changed, and add any fix that
departs from the plan to the "Departures from the plan" section. Fixes stay uncommitted.

Tell the user: a table of every failed criterion with Fixed or Escalated, the files changed,
what you checked, and for each escalation what the fuller fix involves (suggest `/amend`, an
extra executor phase, or an RFC revision when the cause is in the design). When everything
passes, suggest `/review-panel` on the diff, then `/finalize <RFC-ID>`.
