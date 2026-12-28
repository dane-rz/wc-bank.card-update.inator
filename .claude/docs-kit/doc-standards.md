# Document standards

The single rulebook for PRDs, RFCs, ADRs and debt notes. Writers check a draft against it before
saving; `doc-reviewer` reviews against it. Change a rule here, not in an agent or skill file.

Agents find this file at `.claude/docs-kit/doc-standards.md` in the project, or at
`~/.claude/docs-kit/doc-standards.md` for a user-level install. The project copy wins.

## Files, numbers and IDs

| Type | Folder | ID |
|------|--------|----|
| PRD (what and why) | `docs/prd/` | PRD-NNNN |
| RFC (how) | `docs/rfc/` | RFC-NNNN |
| ADR (one decision) | `docs/adr/` | ADR-NNNN |
| Debt note (a known shortcut to pay off) | `docs/debt/` | DEBT-NNNN |

- File name: `NNNN-short-slug.md`, for example `docs/rfc/0004-search-cache.md`.
- One number sequence covers all four folders, so IDs never collide. The next number is one more
  than the highest NNNN in any of them (start at 0001):

  ```sh
  ls docs/prd docs/rfc docs/adr docs/debt 2>/dev/null | grep -oE '^[0-9]{4}' | sort -n | tail -1
  ```

- Resolve an ID to a file by its number and folder: RFC-0004 is `docs/rfc/0004-*.md`.

## Frontmatter

Every document starts with this block:

```yaml
---
id: RFC-0004
title: Search result cache
status: Draft
created: 2026-01-15
updated: 2026-01-15
links:
  source: PRD-0003
  related: []
  supersedes:
  superseded_by:
---
```

- `source`: the document this one was written from (empty if it started from a problem statement).
- `related`: other documents that link to or depend on this one. When a writer creates a document
  from a source, it adds the new ID to the source's `related` list. That is the only edit a writer
  makes outside the new document.
- `supersedes` / `superseded_by`: set in pairs by `/doc-status` only.
- `updated`: set to today on every edit to the document body or frontmatter.
- The body heading is `# <ID>: <Title>`. Do not repeat status or dates in the body.

## Statuses

| Type | Lifecycle | Meaning of the states |
|------|-----------|-----------------------|
| PRD, RFC | Draft → Approved → Implemented | Approved: ready to build. Implemented: shipped. |
| ADR | Draft → Approved | Approved: the decision is accepted. |
| Debt note | Draft → Approved → Implemented | Approved: scheduled. Implemented: paid off. |

- Any document can move to Superseded from any state, when a newer document replaces it.
- Approved → Draft is allowed to reopen a document for rework; confirm with the user first.
- Superseded is final. Implemented can only move to Superseded.
- Skipping a step (Draft → Implemented) needs the user's explicit confirmation.

## Shared rules (all types)

1. **What versus how.** PRDs and debt notes state the problem, outcome and constraints. Designs,
   contracts, data shapes, status names, retries and error codes belong in an RFC.
2. **Testable acceptance criteria.** Each criterion names an observable result a person or a
   test can check ("Given X, when Y, then Z"). Avoid "fast", "secure", "handles errors" without
   a measure.
3. **The current plan only.** The document reads as if its latest version had always been the
   plan. No "changed from", "instead of", "no longer", "unlike before" or revision notes in the
   body; history belongs in commits and pull request threads.
4. **No invented facts.** Unknowns go in Open questions, each with an owner if known.
5. **One idea per line.** Number requirements and criteria (FR-1, AC-1) so reviews can cite them.
6. **Plain language.** Define a domain term the first time it appears. Cite code by path.
7. **No scope creep.** Ideas the source did not ask for go in Open questions as suggestions.
8. **Consistent with related documents.** Nothing contradicts the source or a `related` document
   unless the document says so and explains why.

## PRD checklist

- The outcome fits in one sentence without "and also".
- It looks like one release and no more than about three RFCs; otherwise it proposes a split.
- The problem and users are concrete: who is affected, how they work around it today.
- Goals and non-goals are both present.
- Every requirement is one testable sentence; every acceptance criterion is observable.
- No implementation detail (endpoints, tables, libraries, code structure).
- Known edge cases and failure states are covered or listed as open questions.
- Success metrics say how we will know it worked.

## RFC checklist

- It covers every requirement and acceptance criterion of its source that it claims to cover.
- When the source is an ADR, the design follows the accepted decision; when it is a debt note,
  the design addresses the fix outline and the stated cost.
- At least two real options, compared on complexity, risk, performance and fit with the code.
  The decision follows from the comparison.
- Cited files, functions and patterns exist.
- Failure handling, data migration, backward compatibility and rollback are addressed, and
  breaking changes are called out.
- It stays at the design level: components, contracts, data shape. Exact timeouts, index choices,
  test names and line-level detail belong to the plan and the code.
- Rejected options appear only under Options considered.
- Acceptance criteria can be verified by a test or a direct check.

## ADR checklist

- Records one decision, small enough to read in two minutes.
- Context says what forced the decision now.
- At least two options considered, each with its main trade-off.
- The decision is stated in one sentence, in the present tense ("We use X for Y").
- Consequences list both what gets easier and what gets harder, plus any follow-up work.

## Debt note checklist

- Current state describes the shortcut and where it lives, with file paths.
- Cost of leaving it is concrete: what breaks, slows down or gets riskier, and when.
- Fix outline gives direction and constraints only; the design goes in an RFC.
- Impact (1-5, 5 = most harm) and effort (1-5, 5 = most work) are justified in one line each.
- Priority = impact × (6 − effort), from 1 to 25; higher means pay it off sooner. Effort is
  inverted so that cheap, high-impact fixes rank first.

## Reviewing against these standards

- Check the shared rules plus the checklist for the document's type, and the frontmatter block.
- Stay at the document's level. For an RFC, that is design, contract, scope and contradictions
  with the code; timeouts, indexes and specific tests belong in code review.
- Verify before reporting: search for a file or function before claiming it is missing.
- Must fix: blocks approval (gap, contradiction, untestable criterion, wrong assumption about the
  code, broken frontmatter). Should fix: improves clarity or reduces risk but does not block.
