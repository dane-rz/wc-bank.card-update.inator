---
name: prd
description: Write a Product Requirements Document (what and why) by interviewing the user. Use when the user types /prd, or asks to write, draft or start a PRD for a feature or problem.
argument-hint: "<feature or problem, or a path to notes>"
---

# /prd

Goal: a PRD saved under `docs/prd/`, following `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`).

1. Take the argument as the topic. If it is empty, ask the user what the PRD is about.
2. Size check first. State the outcome in one sentence. If it needs "and also", spans more than
   one release, or looks like more than about three RFCs, propose a split into smaller PRDs and
   ask which one to write first.
3. Run the interview in this conversation, since the user is here. Ask three to five focused
   questions at a time about the problem, users, desired outcome, non-goals, constraints and
   known edge cases. Stop when the answers cover every section of a PRD.
4. Spawn the `prd-writer` agent with a brief that contains:
   - the topic, the agreed one-sentence outcome, and any files or notes the user pointed to;
   - the source document ID, if the PRD comes from one;
   - the interview answers, summarized as facts;
   - "Follow doc-standards.md. Save to docs/prd/ using the shared number sequence. Report the
     path, the ID and open questions."
5. If the agent returns questions or a split proposal instead of a document, ask the user, then
   resume the agent with the answers.
6. Read the saved file. Check the frontmatter, the number (no clash with any `docs/` folder),
   the source's `related` entry if there is a source, and the content against what the user
   said. Tell the user the path, the summary and the open questions. Suggest `/review <path>`,
   then `/doc-status <ID> Approved` before `/rfc`.
