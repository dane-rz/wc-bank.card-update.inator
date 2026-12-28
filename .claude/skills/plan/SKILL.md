---
name: plan
description: Turn an approved RFC into a phased implementation plan saved under .claude/work/, after checking the RFC's claims against the current code. Use when the user types /plan or asks to plan or break down an RFC.
argument-hint: "<docs/rfc/NNNN-...md | RFC-NNNN>"
---

# /plan

Goal: `.claude/work/<RFC-ID>/plan.md`, for example `.claude/work/RFC-0004/plan.md`.

1. Resolve the argument to an RFC file under `docs/rfc/`. Accept a path, a number ("4") or an
   id ("RFC-0004"). If nothing matches, list the RFCs and ask.
2. Read the RFC frontmatter `status`. If it is not `Approved`, tell the user the current status
   and ask whether to plan anyway. Stop until they answer.
3. If a plan already exists for this RFC, ask whether to replace it or revise it.
4. Spawn the `planner` agent with a brief that contains:
   - the RFC path and the plan path to write;
   - "The user agreed to plan despite status <status>" if that applies;
   - any constraints from this conversation (phases to split or combine, areas to avoid);
   - "Report the plan path, the phases in one line each, every 'Ask the user' row from the Plan
     versus code table, uncovered acceptance criteria and risks."
5. Check the plan before showing it:
   - every acceptance criterion is mapped;
   - named files exist or are marked new, and every task names a pattern file that exists;
   - spot-check at least two Plan versus code rows, including any marked "Follow the code",
     by opening the cited lines.
6. Show the user, in this order:
   - the "Ask the user" rows and any other material disagreement between the RFC and the code,
     each with a recommended resolution. These must be settled before `/execute`. If a
     resolution changes the design, suggest revising the RFC first;
   - the phase list.
   Record the user's answers in the plan's Resolution column. Then ask them to approve the plan
   and whether the executor may commit after each green phase.
