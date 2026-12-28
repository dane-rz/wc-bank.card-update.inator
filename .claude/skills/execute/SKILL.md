---
name: execute
description: Implement a planned RFC one phase at a time, or resume paused work from its state file and resume notes. Use when the user types /execute, or asks to build, implement, continue or resume an RFC.
argument-hint: "<RFC-ID> [--phase N] [--commit]"
---

# /execute

Goal: the next phase of `.claude/work/<RFC-ID>/plan.md` implemented, tested and recorded in
`.claude/work/<RFC-ID>/state.md`.

1. Resolve the RFC id from the argument. If it is empty, list folders under `.claude/work/`
   that have a plan, and pick the one whose state file shows unfinished work; ask if there is
   more than one.
2. If there is no plan, stop and suggest `/plan` first. If the plan's Plan versus code table has
   an "Ask the user" row with no recorded answer, settle it with the user before continuing.
3. Decide whether commits are allowed: yes if the argument includes `--commit`, the state file
   already says "Commits allowed: yes", or the user has said so in this conversation; otherwise
   no. Never assume yes.
4. If `state.md` exists, this is a resume. Read it. If it has "Resume notes", tell the user where
   work stopped, what is half-done, the next step and any blocker. Compare its uncommitted-file
   list with `git status --short` and report any difference before going on.
5. Spawn the `executor` agent with a brief that contains:
   - the plan path and state file path;
   - which phase to run (the `--phase` value, or the next unfinished one), and "Start from the
     Resume notes" if they exist;
   - "Commits allowed: yes" or "Commits allowed: no";
   - "Never use git stash. Run one phase, then stop and report, including decisions made,
     departures from the plan and areas to look at closely."
6. When the agent reports, verify it before telling the user:
   - read `state.md` and confirm the phase is marked as the agent says, and that each departure
     it reports appears in the "Departures from the plan" section;
   - look at `git status` and `git diff --stat` (or the commit) to confirm the changed files
     match the plan;
   - rerun the phase's test command if the report's test output is missing or unclear.
7. Tell the user what was done, what you verified, the decisions, departures and "look closely"
   areas, any open issues, and ask whether to continue with the next phase. After the last
   phase, suggest `/verify <RFC-ID>`. If the user needs to stop, suggest `/pause <RFC-ID>`.
