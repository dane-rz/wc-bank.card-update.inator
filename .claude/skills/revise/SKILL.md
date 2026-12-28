---
name: revise
description: Work through review feedback on a PRD, RFC, ADR or debt note - pasted text, a /review report or open pull request review comments - by proposing fix, answer, park or reject per item, then applying the approved ones. Use when the user types /revise or asks to address review comments on a document.
argument-hint: "<doc path or ID> [pasted feedback | review report path | PR number or URL]"
---

# /revise

Goal: the document updated for the feedback the user approved, still reading as the current
plan, with a per-item report. Never post replies, commit or push unless the user asks.

## 1. Collect the feedback

Resolve the document (path or ID). Then take the feedback from the second argument:

| Source | How to read it |
|--------|----------------|
| Pasted text | Split it into separate points. |
| A `/review` report (path or in this conversation) | Use its numbered findings. |
| A pull request number or URL | `gh pr view <pr> --comments` for general comments, and `gh api repos/{owner}/{repo}/pulls/<pr>/comments` for line comments. Keep only unresolved comments on this document. |

If there is no second argument, ask where the feedback is. Give every item a number and keep
its author and quoted text.

## 2. Propose dispositions

Read the document and its `source` and `related` documents. Group the items by the document
section they concern, and propose one disposition per item:

- **fix**: the point is right; say the edit in one line.
- **answer**: the document is already right or the point is a question; draft a short reply
  that leads with the verdict.
- **park**: valid but not decidable now; it goes to Open questions with an owner.
- **reject**: out of scope or wrong; give a one-line reason (and say if it is final or provisional).

Check a reviewer's factual claim about the code or a related document before agreeing with it.
Show the grouped list to the user and wait. Apply only what they approve or amend.

## 3. Apply

Spawn the writer for the document's type (`prd-writer` for a PRD, `rfc-writer` for an RFC, ADR
or debt note) with a brief that contains: "Mode: Revise", the document path, the approved fix and
park items with their numbers, and "Follow doc-standards.md. The document must read as the
current plan: no 'changed from', 'instead of' or 'no longer' wording. Set `updated` to today.
Report what changed per item."

## 4. Check and report

Read the diff of the document. Confirm every approved fix and park item landed, nothing else
changed, `updated` is today, and no history narration crept in. Then report per item: number,
disposition, and what changed or the drafted reply or reason. Leave drafted replies for the
user to post. If the edits are large, suggest `/review <path>` again.

Commit only when the user asks. When committing, stage explicit paths only (read
`git status --short` first); never use `git add -A` or `git add .`, and never use `git stash`.
