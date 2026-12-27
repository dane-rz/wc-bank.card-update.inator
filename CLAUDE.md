# wc-bank.card-update.inator

Backend for WC Bank card lock/unlock and spending controls, built against a CMS stub. Node.js and Express; in-memory storage; no UI.

## Rules that come from the brief

- **Never tell the customer something untrue.** A change is reported as applied only after the CMS reports it APPLIED. Until then the response says the change is requested or pending.
- **A CMS timeout means the outcome is unknown, not failed.** The CMS may have accepted the change. Resolve it by reading CMS state, not by assuming either way or blindly resending.
- **Nothing changes silently.** If a request fails, the customer gets a readable message and no local state is altered.
- **Every card request is scoped to the authenticated customer.** A card that belongs to someone else is treated as not found.
- **The CMS reference never leaves the service.** The API uses the app's card ID; the mapping to the CMS reference stays internal.
- **Card data stays protected.** Only masked card numbers appear in responses and logs.
- **Money is exact.** Per-transaction limits are Philippine pesos; never use floating-point arithmetic for amounts.
- **Scope is lock/unlock and spending controls only.** Virtual Card and Installment Conversion are out of scope.

## Repository

- Agents, skills and the document rulebook are in `.claude/`. Design documents go in `docs/` (see `.claude/docs-kit/doc-standards.md`).
- `.claude/work/` holds per-session work files and is not committed.

## Commands

- `npm install` installs dependencies (versions are pinned exactly).
- `npm run dev` starts the server with reload on change.
- `npm run check` runs the type check, lint, format check and tests. It is the CI-equivalent command; run it after the last edit before reporting work as done.
- `npm run build` compiles to `dist/`; `npm start` runs the compiled server.
- `npm test` runs the tests only.
- `npm run lint` runs ESLint; `npm run lint:fix` applies its automatic fixes.
- `npm run format` formats the code with Prettier; `npm run format:check` reports files that are not formatted.

## Architecture

- Hexagonal layout: `src/domain` (business rules and ports), `src/entrypoints` (HTTP adapter), `src/infrastructure` (port implementations). Dependencies point inward: `entrypoints -> domain <- infrastructure`; only `src/main.ts` wires all three.
- `src/domain` never imports Express or anything from `entrypoints/` or `infrastructure/`.
- Request-shape checks live in the HTTP adapter as small typed parsing functions; business rules live in the domain.
- The code is ESM with `nodenext` resolution: relative imports end in `.js`.
- No code comments unless they explain a non-obvious reason.
