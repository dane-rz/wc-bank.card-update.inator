---
name: finalize
description: Local gate before a PR. Runs the CI-equivalent checks after the last edit, confirms every phase and amendment is done, and drafts a PR description. Never pushes or opens a PR unless the user asks. Use when the user types /finalize or asks whether RFC work is ready for a PR.
argument-hint: "<RFC-ID>"
---

# /finalize

Goal: proof that the work passes the same checks CI runs, a complete state file, and a draft at
`.claude/work/<RFC-ID>/pr-description.md`. Nothing leaves the machine.

1. Resolve the RFC id and read `.claude/work/<RFC-ID>/plan.md` and `state.md`. If any phase or
   amendment is not done, or "Open issues" lists a blocker, report it and stop unless the user
   says to go on.
2. Confirm no edits are still in progress (no running executor or fixer). The checks must run
   after the last edit; if anything changes later, run this skill again.
3. Spawn the `verifier` in gate mode with: the RFC, plan and state paths; the base branch; any
   issue number the RFC frontmatter, the state file or this conversation names; and "Run the
   CI-equivalent build or type check, lint and full test suite, in that order. Check state.md
   for unfinished phases, amendments and blockers. Check git status and git stash list. Draft
   .claude/work/<RFC-ID>/pr-description.md."
4. Verify the result:
   - the commands match what CI runs (open the CI config or the plan's Commands line), and their
     output shows a pass; rerun any whose output is missing;
   - the draft has a summary, changes by phase and amendment, testing done and open questions,
     and uses "Related to #N", never "Closes", "Fixes" or "Resolves";
   - the changes listed match `git log` for the branch.
5. Show the user:
   - the gate result: each command with pass or fail, state file completeness, stray changes;
   - `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD`;
   - the PR description path and its summary.
6. **Stop.** Do not push and do not open the PR. If the user explicitly asks in this
   conversation, run the push as a dry run first, then for real, then open the PR with the
   draft as the body and `--assignee @me`.
7. Suggest `/doc-status <RFC-ID> Implemented` once the PR merges. Do not run it.

If any check fails, report the failure and the likely fix (an extra executor phase, `/amend`, or
`/verify --fix`), and do not draft the description until the gate is green.
