---
name: adr
description: Record one technical or product decision as a short ADR (context, options, decision, consequences) under docs/adr/. Use when the user types /adr or asks to record, log or document a decision.
argument-hint: "<the decision, or the question being decided>"
---

# /adr

Goal: a short decision record saved under `docs/adr/`, following `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`).

1. Take the argument as the decision. If it is empty, ask what was decided.
2. Make sure the decision is settled. If the user is still choosing, offer `/rfc` for a full
   comparison, or ask for the choice. Collect the options that were considered and why the
   chosen one won, from this conversation or by asking (two or three questions at most).
3. Spawn the `rfc-writer` agent with a brief that contains:
   - "Mode: ADR", the decision in one sentence, the options with their trade-offs, and any
     source document ID or files that show the context;
   - "Follow doc-standards.md. Save to docs/adr/ using the shared number sequence. Report the
     path and the ID."
4. Read the saved file. Check the frontmatter, the number, the source's `related` entry if any,
   and that the decision matches what the user said. Tell the user the path. Suggest
   `/doc-status <ID> Approved` once the decision is accepted, and `/rfc <ID>` if it needs a design.
