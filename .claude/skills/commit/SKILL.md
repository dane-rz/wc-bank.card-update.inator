---
name: commit
description: Group uncommitted changes into logical commits with Conventional Commits messages, show the grouping and messages for approval, then commit. Pushes only when the user asks. Use when the user types /commit or asks to commit, split or write commit messages for their changes.
argument-hint: "[paths or a note on what the changes are for]"
---

# /commit

Goal: the working changes committed as a few logical commits with Conventional Commits messages
the user approved. Never push, amend a pushed commit or open a PR unless the user asks.

## 1. Read the changes and the house style

- Run `git -C <repo> status --short`, `git -C <repo> diff HEAD` (or `git diff --cached` plus
  `git diff` on a repository with no commits yet) and `git -C <repo> log --oneline -15`.
- If the argument names paths, limit the commits to those paths.
- Look for the project's own commit rules: a commitlint config, `CONTRIBUTING.md`, the project
  `CLAUDE.md` or a PR template. They win over this skill.
- Reuse the scopes already in the log; invent a new scope only when none fits.

## 2. Group and draft

Split the changes into commits that each make sense alone: docs apart from code, one feature or
fix per commit, tooling apart from behavior. Keep a lockfile with the manifest change it belongs
to. For each commit, draft:

- **Header:** `type(scope): subject`.
  - Types: `feat` (a user-visible capability), `fix` (a defect), `docs`, `test`, `refactor` (no
    behavior change), `perf`, `build` (dependencies, build config), `ci`, `chore` (setup and
    upkeep), `style` (formatting only), `revert`.
  - Scope: optional, lowercase kebab-case (`card-management`, not `card management`), naming the
    area of the code or product.
  - Subject: imperative, lowercase first word, no period, at most 72 characters for the header.
  - Breaking change: `!` after the type or scope, plus a `BREAKING CHANGE:` footer saying what
    callers must change.
- **Body:** what changed and why, in plain words, wrapped at 72 characters. Name the effect, not
  the mechanics. Skip the body only for a change the header fully explains.
- **Footers:** issue links as `Related to #N` or `Part of #N` (never Closes/Fixes/Resolves), then
  any attribution lines the session instructions require.

Leave out of every commit: secrets (`.env`, credentials, keys), local settings, build output and
files the user keeps untracked on purpose. If an untracked file's status is unclear, ask.

## 3. Show and wait

Show each commit in order: the full message in a code block and its file list. Point out choices
the user may want to change (a type or scope that could go either way, the commit order). Wait
for approval; apply any edits the user asks for and show the changed messages again.

## 4. Commit

- If the commits contain code, run the project's CI-equivalent check first. If it fails, stop
  and report; do not commit broken code.
- Stage explicit paths only: never `git add -A`, `git add .` or `git stash`. Write each message to
  a scratch file and commit with `git -C <repo> commit -F <file>`.
- Never use `--no-verify`. If a hook fails, fix the cause or report it.
- Amend only commits that are not pushed, and only when the user asks.
- Afterward run `git -C <repo> log --oneline` and `git -C <repo> status --short`.

## 5. Report, and push only on request

Report each commit's hash and header, and what is left uncommitted. Push only when the user asks
in this conversation: run `git push --dry-run` first, show the result, then push. Approval to
commit is not approval to push.
