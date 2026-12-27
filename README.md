# wc-bank.card-update.inator

Backend for WC Bank card lock/unlock and spending controls, built against a CMS stub. Node.js, Express and TypeScript; in-memory storage; no UI.

## Getting started

Requires Node.js 22.12 or later.

```sh
npm install
npm run dev
npm run check
npm run build && npm start
```

`npm run dev` starts the server with reload on change. `npm run check` runs the type check, lint, format check and tests; it is the same check CI runs. The server listens on `PORT` (default 3000); `GET /health` returns 200. Requests identify the customer with an `x-customer-id` header, which stands in for real sign-in (authentication is out of scope).

## Layers

```
src/
  domain/          business rules and ports; plain TypeScript
  entrypoints/     adapters that receive requests (HTTP via Express)
  infrastructure/  adapters that implement domain ports (clock, CMS, storage)
  config.ts        settings read from the environment
  main.ts          wires infrastructure into the entrypoints and starts the server
```

Dependencies point inward: `entrypoints -> domain <- infrastructure`. The domain never imports Express or anything from `entrypoints/` or `infrastructure/`. Only `main.ts` knows all three layers.
