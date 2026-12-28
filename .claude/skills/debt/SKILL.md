---
name: debt
description: Write a short debt note (current state, cost of leaving it, fix outline, impact and effort priority) under docs/debt/. Use when the user types /debt or asks to record a shortcut, workaround or tech debt to pay off later.
argument-hint: "<the shortcut or problem, optionally with file paths>"
---

# /debt

Goal: a short debt note saved under `docs/debt/`, following `doc-standards.md` (`.claude/docs-kit/` in the project, else `~/.claude/docs-kit/`).

1. Take the argument as the shortcut to record. If it is empty, ask what it is and where it lives.
2. If the user has not said what leaving it costs, ask once. Do not design the fix here.
3. Spawn the `rfc-writer` agent with a brief that contains:
   - "Mode: debt", the description, any paths the user named, and any stated cost or deadline;
   - "Follow doc-standards.md. Find where it lives in the code, score impact and effort, and
     save to docs/debt/ using the shared number sequence. Report the path, the ID and the
     priority score."
4. Read the saved file. Check the frontmatter, the number, that the cited paths exist and that
   the priority is computed as the rulebook says. Tell the user the path and the score. Suggest
   `/doc-status <ID> Approved` once it is scheduled, and `/rfc <ID>` when it is time to design
   the fix.
