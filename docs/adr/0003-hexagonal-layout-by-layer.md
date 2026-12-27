---
id: ADR-0003
title: Hexagonal layout organized by layer
status: Approved
created: 2026-12-27
updated: 2026-12-27
links:
  source:
  related: []
  supersedes:
  superseded_by:
---

# ADR-0003: Hexagonal layout organized by layer

## Context

The service for PRD-0001 needs a code structure before the first feature is written. We want a clean architecture in which business rules do not depend on the web framework or on outside systems, and in which the direction of dependencies is simple enough to check automatically.

The service has one outside system, the card management system (CMS), reached through a stub, and its behavior depends on time (changes stay pending for up to 60 seconds). Both need to be replaceable in tests by fakes and a controllable clock.

## Options considered

- Flat Express app, where routes call the CMS directly: fewest files, but CMS handling, card ownership checks and the rule about only reporting confirmed changes mix with HTTP code and cannot be tested without the server.
- Folders by feature (for example `cards/lock`, `cards/controls`): keeps a feature's files together, but both features share one CMS adapter and one card model, so shared code ends up in a common folder anyway, and the dependency rule is harder to state and to lint.
- Hexagonal (ports and adapters) by layer: business rules sit behind small interfaces ("ports") that outside code implements ("adapters"), so the CMS stub can be swapped for a real client or a test fake behind one port, and the dependency rule is a single lint check; the cost is more files and one layer of indirection.

## Decision

We organize the code as a hexagonal layout by layer, with dependencies pointing inward to `src/domain` and only `src/main.ts` wiring the layers together.

- `src/domain` holds business rules, models and ports (for example `src/domain/ports/clock.ts`).
- `src/entrypoints` holds the HTTP adapter: the Express app, middleware, routes and request-shape parsing (`src/entrypoints/http/`).
- `src/infrastructure` holds the port implementations: the CMS client or stub, the clock (`src/infrastructure/clock/system-clock.ts`) and storage.
- Dependencies run `entrypoints -> domain <- infrastructure`. `src/main.ts` is the composition root, the one place that creates the adapters and connects them to the domain.
- Dependencies are wired by hand in `src/main.ts` and passed in through constructors and `createApp`; there is no DI container. At this size the wiring fits in one readable file and the type checker catches a missing dependency.

`src/domain` never imports Express, `entrypoints` or `infrastructure`. ESLint enforces this with `no-restricted-imports` on `src/domain/**` in `eslint.config.js`; four deliberate bad imports each failed lint when checked. No test enforces it.

This layout lets the business rules be unit-tested without Express, lets the CMS stub be replaced behind one port, and keeps the dependency rule to one lint check.

## Consequences

- Easier: domain rules are tested with fake adapters and a fake clock, without a server; the CMS stub can be replaced by a real client without touching the domain or routes; a later feature such as Virtual Card is added as a new use case and adapter.
- Harder: a small app carries more files and one layer of indirection; each new external dependency needs a port; adding a feature touches three folders.
- Follow-up: none beyond keeping the lint rule in place as new folders are added.
