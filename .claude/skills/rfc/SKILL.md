---
name: rfc
description: Write a technical design (RFC) with options considered and a decision, from a PRD, ADR, debt note or problem statement. Use when the user types /rfc or asks to design how something should be built.
argument-hint: "<PRD/ADR/debt path or ID, or a problem statement>"
---

# /rfc

Goal: an RFC saved under `docs/rfc/`, following `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`).

1. Resolve the argument. A path or ID (PRD-0003, ADR-0005, DEBT-0006) must point to an existing
   file under `docs/prd/`, `docs/adr/` or `docs/debt/`. Other text is the problem statement. If
   the argument is empty, ask the user for one or the other.
2. Check the source:
   - status Draft: tell the user and ask whether to continue (an ADR should normally be Approved);
   - status Superseded: point to its `superseded_by` document and ask which to use;
   - open questions that block the design: list them and ask before continuing.
3. Spawn the `rfc-writer` agent with a brief that contains:
   - "Mode: RFC", the source path and its type, or the problem statement quoted;
   - any constraints the user stated in this conversation (deadlines, technologies to use or avoid);
   - "Follow doc-standards.md. Study the codebase, compare at least two options, decide, and
     save to docs/rfc/ using the shared number sequence. Report the path, the ID, the decision
     and open questions."
4. If the agent asks the user to choose between options, present the trade-off to the user and
   resume the agent with the answer.
5. Read the saved RFC. Check the frontmatter and `links.source`, the source's `related` entry,
   that it covers the source's acceptance criteria (or the ADR decision, or the debt fix
   outline), and that the cited files exist. Tell the user the path and the decision. Suggest
   `/review <path>`, then `/doc-status <ID> Approved` and `/plan <path>`.
