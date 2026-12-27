---
id: ADR-0002
title: TypeScript 6.0.3 for type-aware linting
status: Approved
created: 2026-12-27
updated: 2026-12-27
links:
  source:
  related: []
  supersedes:
  superseded_by:
---

# ADR-0002: TypeScript 6.0.3 for type-aware linting

## Context

The service for PRD-0001 needs ESLint to read TypeScript, so that it can enforce the rule that keeps `src/domain` free of Express and the outer layers (`eslint.config.js`), and to use type information for its code-quality rules. Both depend on typescript-eslint, which lets ESLint parse `.ts` files, and it does not work with the latest TypeScript release. Checked with npm on 2026-12-27:

- The latest TypeScript release is 7.1.2. TypeScript 7 is a native compiler: its npm package exposes only `version` and `versionMajorMinor` to JavaScript, not the compiler functions (such as `createProgram`) that typescript-eslint calls while linting.
- typescript-eslint 8.77.0, the latest release, and its parser packages accept TypeScript `>=4.8.4 <6.1.0`. Its canary (preview) build accepts the same range.
- typescript-eslint 8.77.0 also lists an optional, experimental `@typescript/native` dependency (TypeScript 7 installed under a second name), which it calls "the experimental tsgo backend". It still requires a normal TypeScript 6 install alongside it. No official documentation for this backend was found (unverified).
- TypeScript 7.1.2 ships no `lib/tsserver.js`, so VS Code's `typescript.tsdk` setting cannot point at it. TypeScript 6.0.3 ships it.

## Options considered

- TypeScript 7.1.2 without type-aware linting: newest compiler, but ESLint cannot parse `.ts` files without typescript-eslint, so lint covers nothing in `src/` and the domain import rule is not enforced.
- TypeScript 7.1.2, plus TypeScript 6.0 for typescript-eslint, plus TypeScript 7 again as `@typescript/native`: keeps the newest compiler and linting, but relies on an undocumented experimental backend and two compilers that can disagree, which is a poor risk under the deadline.
- Prettier only, waiting for a stable typescript-eslint release that supports TypeScript 7: simplest tool setup, but loses linting and the domain import rule until that release exists.
- TypeScript 6.0.3, the latest stable 6.x release: one compiler that typescript-eslint supports, at the cost of TypeScript 7's faster native compiles.

## Decision

We use TypeScript 6.0.3, pinned exactly, so that typescript-eslint 8.77.0 can lint the code with type information.

It is the only option that gives full type-aware linting, including the domain import rule, with one supported compiler. With it in place, `tsconfig.json` is unchanged, `@types/node` 26.6.12 and `@types/express` 5.0.6 stay at the same versions (their `ts6.0` tags point to them), and `npm run check` (type check, lint, format check and tests) passes.

## Consequences

- Easier: `npm run lint` checks all of `src/` with type information and enforces the domain import rule; VS Code can use the project's TypeScript through `typescript.tsdk`, so the editor and `npm run check` report the same errors.
- Harder: compiles do not get TypeScript 7's native speed; at this project's size the difference is not noticeable.
- Follow-up: move to TypeScript 7 when a stable typescript-eslint release accepts it.
