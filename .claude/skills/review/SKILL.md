---
name: review
description: Review a design document (PRD, RFC, ADR or debt note) or a code change. Picks the doc-reviewer or code-reviewer agent from the argument, then hands the findings off or posts them on the PR. Use when the user types /review or asks for a review of a document, diff, branch or commit.
argument-hint: "<docs/... path or doc ID | branch | commit range | empty for working diff>"
---

# /review

Pick the reviewer from the argument:

| Argument | Reviewer | Scope |
|----------|----------|-------|
| A path under `docs/`, a doc ID (PRD-0003, RFC-0004, ADR-0005, DEBT-0006) or any `.md` design document | `doc-reviewer` | that document, against `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`) |
| A branch name | `code-reviewer` | `git diff <base>...<branch>` |
| A commit or range (`abc123`, `main..HEAD`) | `code-reviewer` | those commits |
| A source file or folder path | `code-reviewer` | uncommitted changes in that path |
| Empty | `code-reviewer` | working tree and staged changes |

If the argument is ambiguous, ask the user.

## Steps

Both reviewers are read-only (Read, Glob and Grep only); they cannot run git or edit files. You
gather what they need, their findings go to an agent that can edit, and you post any PR comments.

1. Determine the reviewer and the scope. For code, find the base branch (usually `main`) and
   confirm the diff is not empty.
2. For code, gather the diff before spawning. Write the output of the matching command to
   `.claude/work/review/<scope-slug>.diff` (or the session scratchpad): `git diff <base>...<branch>`,
   `git diff <range>`, `git diff HEAD -- <path>`, or `git diff HEAD` for the working tree (staged
   and unstaged). Write the changed-file list (`git diff --name-only` with the same arguments,
   plus untracked new files from `git status --short`, which the diff leaves out) to
   `.claude/work/review/<scope-slug>-files.txt`. For a branch or range, also save
   `git log --oneline <range>` so the reviewer sees the commit messages. Note whether the head is
   checked out, since the files on disk show the head only when it is.
3. If the change belongs to an RFC (a matching `.claude/work/<RFC-ID>/` folder, or the branch
   name says so), include the RFC path in the brief.
4. Spawn the chosen agent with a brief that contains the scope, any related RFC or PRD, and
   "Report only verified findings, ranked by severity, and number them." For code, add the diff,
   file-list and log paths, the base and head, and whether the head is checked out. For a
   document, add "Review against doc-standards.md."
5. Check the most severe findings yourself (open the cited lines, confirm the problem) before
   passing them on. Drop or mark any you cannot confirm.
6. Tell the user the verdict and the numbered findings, noting which ones you checked. Do not
   apply fixes yourself. End by asking how the user wants the findings delivered; they may pick
   both:
   - **Hand off** the findings the user picks:
     - document findings: `/revise <path>` with this report;
     - code findings on RFC work: `/amend <RFC-ID>` with the chosen findings as the feedback, so
       the executor records them as an amendment in `state.md`;
     - code findings on a small standalone change: `/quick` with the chosen findings.
   - **Post on the PR** (step 7), when the target is a PR, a branch with an open PR, or a
     document that is in an open PR. Find the PR with `gh pr view <branch>` or
     `gh pr list --head <branch>`.
7. Post on the PR only when the user chooses it. You (the coordinator) post; the reviewer agents
   stay read-only. **Posting goes out under the user's name.**
   - Ask for the format: inline comments on the relevant lines, or one consolidated comment.
   - Draft every comment to a scratchpad file with a Bash heredoc and show the user the exact
     text. Post only after the user confirms the content. Choosing a format is not approval of
     the content.
   - Post only actionable findings. Lead each comment with what needs to change, then why it
     matters and the fix direction. No notes about the review itself (omitted items, "the full
     review"). No relative markdown links; use backticked `path/to/file.ts:42`.
   - Inline: one review with event `COMMENT`, each comment on a line inside the diff (`path`,
     `line`, `side: RIGHT`, `commit_id` set to the PR head):
     `gh api repos/<owner>/<repo>/pulls/<N>/reviews --method POST --input <review.json>`.
     A finding on a line outside the diff goes in the review body or a separate comment.
   - Consolidated: `gh pr comment <N> --repo <owner>/<repo> --body-file <draft.md>`.
   - Never approve, request changes as a formal review state, resolve threads, merge or push
     unless the user explicitly asks.
   - Report the URLs of the posted comments.
