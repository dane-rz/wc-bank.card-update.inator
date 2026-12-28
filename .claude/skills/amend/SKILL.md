---
name: amend
description: Address PR review comments or other feedback on finished or in-progress RFC work as a numbered amendment on the same branch, with tests and drafted replies. Never pushes. Use when the user types /amend, or asks to address review comments on code from an RFC.
argument-hint: "<RFC-ID> <PR number or link | pasted feedback>"
---

# /amend

Goal: an "Amendment N" section in `.claude/work/<RFC-ID>/state.md`, worked by the executor as an
extra phase, plus draft PR replies. Nothing is pushed or posted.

1. **Resolve the work.** Find `.claude/work/<RFC-ID>/` with its plan and state file. If there is
   no state file, stop: this skill is for work that `/execute` started. Check that the current
   branch matches the state file's branch; if not, ask before going on.
2. **Collect the feedback.** If given a PR number or link, read the review comments with `gh`
   (inline comments and review bodies), skipping resolved threads and comments already answered
   by an earlier amendment. If given pasted text, split it into separate points.
3. **Sort each comment:**
   - **Code change:** becomes a lettered task.
   - **Question only:** no task; draft an answer.
   - **Design change:** the RFC does not cover it. No task; recommend revising the RFC first and
     draft a reply that says so.
   - **Decline:** you recommend not changing anything; draft a reply with the reason.
4. **Write the amendment.** N is one more than the last amendment in `state.md`. Append the
   section in the state file format, dated today, with a matching entry under "Review rounds".
   Each task `N.a`, `N.b` quotes the comment it answers and its link or file and line. Show the
   user the task list and the sorting, and wait for approval before any code changes.
5. **Decide commits.** Use the state file's "Commits allowed" value unless the user says
   otherwise in this conversation. Commit only if allowed.
6. **Run it.** Spawn the `executor` with: the plan and state paths, "Amendment mode: run
   Amendment N", "Commits allowed: yes|no", and "Same branch. Never push, never use git stash.
   Re-run the tests for every touched file and the build or type check. Draft replies to
   .claude/work/<RFC-ID>/replies-amendment-N.md. Report which comment each change answers."
7. **Verify.** Read `state.md` (every task ticked or explained), `git diff --stat` or the commit
   (files match the tasks), and the test output. Read the replies file: each reply leads with
   its verdict, matches what the code now does, and contains no notes about the review process.
8. **Report.** For each comment: the task, what changed and where, and the drafted reply. List
   comments that need a design decision. Remind the user that nothing was pushed or posted; ask
   whether to push and post replies, and do neither without an explicit yes. Leave review
   threads unresolved until the PR is approved.
