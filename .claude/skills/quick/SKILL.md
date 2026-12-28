---
name: quick
description: Make a small, well-understood change without the PRD, RFC and plan steps, still with tests. Limited to about five files with no new abstractions or data migrations. Use when the user types /quick or asks for a small fix or tweak that does not need a design.
argument-hint: "<what to change> [--commit] [--log]"
---

# /quick

Goal: a small change, tested, with no design documents and no work folder.

1. **Check the limit.** The quick path is for changes that:
   - touch about five files or fewer, tests included;
   - add no new abstraction (no new module, base class, shared helper or service);
   - include no data migration and no change to a public contract or schema;
   - need no design choice between options.
   If the request goes past any of these, say which one and suggest the full workflow
   (`/rfc`, then `/plan`). Continue only if the user still wants the quick path.
2. Find the files involved and the project's test command for a single file.
3. Spawn the `executor` agent with a brief that contains:
   - the change, stated as a single task, and the files you expect it to touch;
   - "No plan file. Do not create a state file.";
   - "Add or update tests for the change, following the existing test style. Run the tests for
     the touched files.";
   - "Stop and report if the change needs more than five files, a new abstraction or a data
     migration.";
   - "Commits allowed: yes" only if `--commit` was given or the user said so; otherwise "no".
4. Check the result: read the diff, confirm it stays within the limit, confirm a test covers the
   change, and confirm the test output shows it passing.
5. If `--log` was given, or the user asks, add one line to `.claude/work/quick-log.md`
   (create it if needed):
   `- <YYYY-MM-DD> | <change in a few words> | <files> | <commit hash or "uncommitted">`
   The log is a local note; do not commit it unless the user asks.
6. Tell the user what changed, the test result, and whether it was committed.
