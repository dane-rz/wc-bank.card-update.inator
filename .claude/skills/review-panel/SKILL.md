---
name: review-panel
argument-hint: "<PR link | PR number | branch; blank reviews the working diff>"
description: Review a PR, branch, or working diff with independent agents, one per lens (overengineering, correctness, convention adherence, general logic), scaled to the diff size, followed by an integration pass and a skeptic pass that tries to disprove every must-fix. Consolidates verified findings into one prioritized list. Also handles re-reviews, checking only earlier findings and new commits, for up to three rounds. Use when the user says "/review-panel", pastes a PR link and asks for a review, asks whether revisions addressed earlier comments, or asks for a multi-lens or multi-agent review. Choose this over /review (one code-reviewer agent) when the change is large or risky, or when re-reviewing against earlier feedback; use /review for small diffs and design documents.
---

# review-panel

Independent reviewers, one per lens, then an integration pass, a skeptic pass, and one
consolidated verdict. The value comes from **lens isolation**: each agent reports only its lens
and is told the other lenses are covered. That keeps reports from overlapping, and it makes it a
real signal when two lenses land on the same code anyway.

The argument is the target: a PR number, a PR URL, a branch name, or nothing (the working diff).

**Nothing is posted automatically.** Findings are drafted and shown; posting needs the user's
explicit approval of the content (Step 9).

## Step 1: Check for prior review first

Before capturing a diff, find out whether this PR has already been reviewed, by you in an
earlier session, by the user, or by anyone else:

```bash
gh api repos/<owner>/<repo>/pulls/<N>/reviews --jq '.[]|{user:.user.login,state:.state,at:.submitted_at}'
gh api repos/<owner>/<repo>/issues/<N>/comments --jq '.[]|{user:.user.login,at:.created_at,body:(.body|.[0:200])}'
```

If there is prior feedback, or the user's phrasing implies it ("revisions are in", "check if the
issues were fixed", "ready to merge?"), go to **Re-review mode** below. Otherwise continue.

## Step 2: Capture the diff and size it

```bash
gh pr view <N> --json title,body,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles,commits
gh pr diff <N> > <scratchpad>/pr<N>.diff
gh pr diff <N> --name-only
```

For a branch or the working tree, write `git diff <base>...HEAD` (usually `main`) or `git diff`
to the same scratchpad file.

If tooling misbehaves, work around it rather than stopping. `gh` may sit outside `PATH`
(`/usr/local/bin/gh`, `/opt/homebrew/bin/gh`). If `git` or `python3` fails (on macOS a broken
command-line-tools shim shows an `xcrun` error), use `node`, `awk` or `perl`, drive the review
from `gh pr diff` alone, and tell the user.

If the branch is not checked out, the PR's new files are **not** on disk; the working tree is
another branch. Say so in every agent prompt, or agents will review stale files.

Count changed lines (additions plus deletions, excluding lockfiles and generated files) and pick
a tier:

| Tier | Size | Panel |
|------|------|-------|
| Small | under about 150 lines and 5 files | Review it yourself, or two agents: correctness, and one combined agent for the other three lenses. No integration pass unless more than one layer changed. |
| Medium | up to about 800 lines or 20 files | Four lens agents over the whole diff, then integration and skeptic passes. |
| Large | above that | Split files into batches of about 3 to 6 related files (or about 400 lines). Each batch gets only the lenses its files need (Step 4). Run batches in parallel, a few at a time, then integration and skeptic passes. |

Tell the user which tier you chose and why.

## Step 3: Discover project context

- `CLAUDE.md` at the repo root and any nested ones covering changed paths: the conventions authority.
- Docs it points to (testing, architecture), and the design doc behind the change. If the
  branch belongs to an RFC in this kit, read `docs/rfc/...` and `.claude/work/<RFC-ID>/plan.md`
  and `state.md`, including its "Departures from the plan" section.
- Available agent types. If a project expert maps onto a lens, use it as that lens's
  `subagent_type`; otherwise use `general-purpose` with the lens prompt. The `code-reviewer`
  agent mixes correctness and conventions, so it does not keep a lens isolated.

If there is no `CLAUDE.md`, tell the conventions agent to derive conventions from surrounding
code, and say in the report that this lens had no written standard.

## Step 4: Map files to lenses

Write a short file map before launching anything. Each file gets only the lenses it needs:

| File kind | Lenses |
|-----------|--------|
| Business logic, services, handlers | correctness, logic, overengineering, conventions |
| Data access, schema, migrations | correctness, logic; flag for integration (data and deploy) |
| UI components and pages | logic (states), correctness, conventions |
| Tests | overengineering (test bloat), correctness (does it test the risk) |
| Config, CI, deploy, environment | correctness; flag for integration (deploy safety) |
| Docs | conventions only |
| Lockfiles, generated code | skip, unless the change is unexpected |

In the Small and Medium tiers the map tells each lens agent where to spend its effort. In the
Large tier it decides which agents each batch gets.

## Step 5: Launch the per-file passes

All agents in one message, backgrounded, never chained, never shown each other's output.
Use `model: "sonnet"` for convention adherence; other lenses use the default model.

Every prompt gets this preamble:

- "You are read-only: do not edit, create or delete any file, and do not commit, stash or
  check out anything. Report findings only." The integration and skeptic agents (Steps 6 and 7)
  get the same line;
- the diff file path, its line count, "read it in chunks", and the files or batch in scope;
- whether git works, and that PR files exist only in the diff if the branch is not checked out;
- that on-disk files are still the right baseline for comparison;
- the lens, stated as the only thing to report, and the other lenses named as covered;
- "Cite file and line and quote the code.";
- "No filler: if you find 3 real things, report 3.";
- "Say plainly what is well built.";
- "Mark a problem as design-level if the design doc itself is wrong or silent, rather than the
  code departing from it.";
- **the precedent rule:**

  > Before reporting anything, check how the repository already does this. Find the sibling
  > feature, the comparable page, the same test file before this PR. **If the PR matches
  > established precedent, it is not a finding; say you checked and cleared it.** If the file is
  > modified rather than new, check whether the pattern predates this PR; a pre-existing pattern
  > the PR merely extends is not this PR's defect.

  This is the highest-value line in the skill. Most false findings die here.

### The four lenses

**Overengineering:** abstractions with one caller, premature generalization, logic an existing
helper or dependency already provides, branches that cannot fire, dead code and unused exports,
test bloat. Rank by how much simplification each buys; say when something looks heavy but is
justified. Before calling a test tautological, read the pre-PR version of that test file.

**Correctness:** defects that produce wrong behavior. Point it at the risky machinery: optimistic
updates and rollback, cache invalidation, concurrent requests, error mapping, permission checks,
effects with wrong dependencies, stale state. Require a concrete failure scenario for each
(inputs or actions, then the wrong result), and mark each CONFIRMED or PLAUSIBLE. Ask it to trace
the transport layer (what does the fetch wrapper return for an empty body?) rather than trust
declared types.

**Convention adherence:** hold the diff to `CLAUDE.md` section by section with the precedent
rule. Require a "not violations" section listing what it checked and cleared, with the precedent
compared. Without it this lens produces the most false positives.

**General logic:** the design-level pass within its files. Do the layers fit together? Which
states are unhandled (loading, empty, error, concurrent edit, partial permission)? Is anything
security-relevant enforced only on the client? Are the tests testing the real risk? Check the
sibling feature before claiming something is missing.

Each agent returns a short verdict and findings with title, location, evidence, scenario (for
correctness), and a recommended direction.

As each report lands, summarize it for the user as the agent's claims, not yet verified, and say
which agents are still running. Never predict a pending agent's results.

## Step 6: Integration pass

After the per-file passes finish, run **one** agent over the whole diff with the file map. It
looks only across files, not within them:

- **One rule, two implementations:** the same validation, limit, rounding or permission written
  differently in two places (for example the server and the form, or two services).
- **Data across files:** a field renamed, retyped or made optional in one place but not where it
  is produced, stored or displayed; units or formats that change between layers.
- **Backward compatibility:** existing callers, stored data, queued jobs, cached values or older
  clients that the new shape breaks.
- **Missing pieces:** a new route without a permission entry, a new field without a migration, a
  new setting without a default, a new error without handling in the caller.
- **Deploy safety:** order of rollout between services, migrations that lock or fail on existing
  rows, flags or environment values that must exist first, rollback path.

Give it the per-file findings as a list of locations only, so it does not re-report them.

## Step 7: Skeptic pass

Collect every candidate must-fix (from the lenses and the integration pass) and give them to one
fresh agent whose only job is to **disprove** each. For each, it looks for the guard, caller,
test, constraint or precedent that makes the problem impossible or harmless. A finding stays
must-fix only if all three hold:

1. it breaks with realistic data or usage, not a contrived input;
2. it causes real harm (wrong money or data, a security gap, a crash, a broken contract, a
   blocked user);
3. the author would not catch it on a first run of the feature.

A finding that fails the test is downgraded (to a small revision or a note) or dropped, with the
reason. Do not run the skeptic on optional items; Step 8 verifies those.

## Step 8: Consolidate and verify

One prioritized list, not reports stapled together.

- **Convergence is the strongest signal.** When independent lenses land on the same code, say so
  and rank it first.
- **Merge duplicates** into the sharpest framing ("this is a bug" plus "this is unnecessary").
- **Group by what the user does next:** must-fix before merge, small revisions, judgment calls,
  and **belongs to the design doc** (problems where the RFC or PRD is wrong or silent; these are
  not the PR author's defect and go to the doc, for example with `/revise`).
- **Surface disagreements** rather than averaging them.

**Verify every finding yourself** against the code at the PR head (`git show <headSha>:<path>`),
not the agent's quote:

1. Read the cited lines and confirm they say what the agent claims.
2. Test the claim, not just the location: find the guard that makes a branch dead, read the whole
   test file before agreeing coverage is missing, read the suggested helper before agreeing it
   fits, grep the callers of a "single-use" abstraction, open the spec line for "the spec
   requires".
3. Run the precedent check yourself.
4. Give a verdict: Holds, Partly holds (reframe), or Dropped, with one line of evidence. Facts
   that hold but describe a taste call are dropped.

Open the report with what is solid, then the groups. Say that each item was verified, which
tier and passes ran, and what was dropped and why, including what the skeptic downgraded.

## Step 9: Offer delivery

Ask how the user wants it: inline PR comments, one consolidated comment, fixes applied locally,
or a walk-through in the terminal. **Posting goes out under the user's name.** Draft to a
scratchpad file, show it, and post only after the user confirms the content. Choosing a format
is not approval of the content.

```bash
gh pr comment <N> --repo <owner>/<repo> --body-file <draft.md>
```

Writing the comment for the author, who was not part of the review:

- **Verdict first,** with the count ("Requesting changes: one fix before merge, four small
  revisions"), then a few lines on what is solid.
- **Group by what the author does next,** numbered continuously. Design-doc items go last,
  labeled as not a fix for this PR.
- **Say the problem, the impact and the direction, not the code:** location, what is wrong, why
  it matters (a numbered failure sequence or a timing table for a race), and the fix direction in
  a sentence, pointing at the precedent to follow or the rule that applies. No replacement
  snippets.
- **Scope a should-fix honestly:** if it cannot trigger until a later PR lands, say both.
- **Hedge follow-ups:** "I'd suggest adding a note to ...", not "I'll add ...".
- No notes about the review itself (omitted items, "the full review").

Split different kinds of feedback into separate comments. Two mechanics:

- **No relative markdown links;** they resolve against the default branch and 404. Use backticked
  `path/to/file.ts:42`.
- **A formatting hook may reflow code blocks** in a draft written with `Write`. Write drafts with
  a Bash heredoc and check quoted code matches the file.

---

## Re-review mode

The deliverable is an item-by-item verdict on what was raised, then a merge-readiness call.
**Look only at earlier findings and new commits;** do not re-review code that was already
reviewed and has not changed.

**Round cap: three.** Count earlier review rounds on this PR (state.md "Review rounds" if the
kit's work folder exists, otherwise the PR's review history). On the third round, report what is
still open and recommend settling it in conversation with the author rather than another round.

1. **Recover what was raised.** Pull the earlier comments in full; they are the checklist.
2. **Diff the delta, not the PR.** Compare content, not commit hashes, since branches get rebased:

   ```bash
   gh pr diff <N> > <scratchpad>/pr<N>-v2.diff
   diff <scratchpad>/pr<N>.diff <scratchpad>/pr<N>-v2.diff > <scratchpad>/pr<N>-delta.txt
   ```

3. **Verify each item against the code.** Read the hunk; never accept a commit message as evidence.
4. **Review new machinery in the delta properly.** A fix often adds a helper or effect that has
   never been reviewed; read it for correctness. Run the skeptic test on anything you would call
   must-fix.
5. **Check the fixes came with tests.** A behavioral fix without a test is half done.
6. **Validate at the PR head in a throwaway worktree,** which never touches the user's checkout:

   ```bash
   git fetch origin <headRef>
   git worktree add <scratchpad>/wt<N> <headSha>
   ln -sfn <repo>/node_modules <scratchpad>/wt<N>/node_modules
   cd <scratchpad>/wt<N> && <type check> && <lint> && <tests for affected paths>
   git worktree remove <scratchpad>/wt<N> --force
   ```

   Use the project's own commands. The `node_modules` link applies only to Node projects.
   Remove the worktree afterward and confirm the user's branch is unchanged.
7. **Check merge readiness:** `gh pr checks <N>` and
   `gh pr view <N> --json reviewDecision,mergeable,mergeStateStatus`. A blocked state is usually an
   open thread or a requested-changes review (often the user's own, which only they can update);
   read the branch rules before claiming re-approval is needed.
8. **Report as a table:** one row per raised item, Fixed, Partly or Not addressed, with evidence;
   then validation results; then the merge-readiness call. Note residual behavior changes as
   non-blocking.

Scale honestly: a delta of about 100 lines needs no fresh agents. Verify it directly and say so.
Relaunch the panel only if the revision is large or reworks the design.

## Notes

- Keep the user's triage. If they rule a finding out of scope, it stays closed.
- When the user pushes back on a finding, check before conceding or defending, and report what
  you find, including when it means your finding was wrong.
