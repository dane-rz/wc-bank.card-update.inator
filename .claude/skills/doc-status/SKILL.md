---
name: doc-status
description: Change the status of a PRD, RFC, ADR or debt note, validating the transition and keeping supersede links consistent. Use when the user types /doc-status or asks to approve, implement or supersede a document.
argument-hint: "<path or ID> <Draft|Approved|Implemented|Superseded> [by <newer path or ID>]"
---

# /doc-status

Goal: a valid status change recorded in the document's frontmatter. The lifecycles and rules are
in `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`) under "Statuses". This is a small frontmatter edit, so do
it directly instead of spawning an agent.

1. Resolve the document from a path or an ID (RFC-0004 is `docs/rfc/0004-*.md`). If nothing or
   more than one file matches, list the candidates and ask.
2. Read its frontmatter. If the block is missing or malformed, report that and stop.
3. Validate the transition for the document's type:
   - allowed: the next step in its lifecycle, and any state to Superseded;
   - ask first: Approved back to Draft, or skipping a step (Draft to Implemented);
   - refuse: leaving Superseded, Implemented to anything but Superseded, and Implemented for an ADR.
   Say why when you refuse.
4. For Approved, warn (do not block) if the document still has open questions.
5. For Superseded:
   - require the newer document ("by <path or ID>"); ask for it if missing, and confirm it exists;
   - set the old document's `superseded_by` and the new document's `supersedes`;
   - search `docs/` for every other document whose `links` mention the old ID, and list them
     with their status. Do not edit them; the user decides whether they should point to the
     new document.
6. Write the new `status`, set `updated` to today on every document you changed, and leave the
   body untouched.
7. Report each document changed with its old and new values, and any linked documents found.
   Do not commit unless the user asks. When committing, stage explicit paths only (read
   `git status --short` first); never use `git add -A` or `git add .`, and never use `git stash`.
