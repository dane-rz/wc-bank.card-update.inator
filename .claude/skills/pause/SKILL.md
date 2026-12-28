---
name: pause
description: Stop RFC work cleanly by writing resume notes to the state file and listing uncommitted files. Local only; never pushes or opens a PR. Use when the user types /pause, or says they need to stop and continue later.
argument-hint: "<RFC-ID>"
---

# /pause

Goal: a "Resume notes" section in `.claude/work/<RFC-ID>/state.md` that lets a new session pick
up exactly where this one stopped. This is a short bookkeeping step, so the coordinator does it
directly.

1. Resolve the RFC id. If an executor or fixer for this work is still running, wait for it to
   report or stop it, so the notes describe a quiet working tree.
2. Gather the facts:
   - `state.md`: the current step and the first unticked task;
   - `git status --short` and `git diff --stat`: what is changed but not committed;
   - this conversation: what was being attempted, decisions not yet recorded, anything the user
     still has to answer.
3. Write or replace the "Resume notes" section at the end of `state.md`, dated now:
   - **Stopped at:** phase or amendment, and task;
   - **Half-done:** what is partly written, and in which files;
   - **Next step:** the first concrete action on resume;
   - **Blocking:** anything waiting on the user or someone else, or "nothing";
   - **Uncommitted files:** every path from `git status --short` that belongs to this work.
   Also record any unrecorded decisions or departures in their sections, and update
   "Last updated".
4. Commits: only if "Commits allowed: yes" for this work and the touched tests pass. Then make
   one commit with explicit paths and a message that marks it as paused work, and note the hash.
   Otherwise commit nothing. Never push, open a PR, or use `git stash`.
5. Tell the user where work stopped, the next step, any blocker, the uncommitted files, whether
   anything was committed, and that `/execute <RFC-ID>` resumes from these notes.
