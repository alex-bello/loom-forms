# Support desk: a loom-forms sample app

A small support desk that uses loom-forms the way an ordinary app would. The [playground](../playground) shows every option on one screen; this app shows the plain path instead:

1. Form definitions are stored on a server.
2. A requester fills in the latest version.
3. The server checks the answers again against that exact version.
4. The server stores them.

It is a React client (Vite, React Router) and a Node server (Hono, SQLite), in one package.

> **Status:** step 1 of 4 (#37): the requester flow. Staff screens, a custom field type, the admin form editor and versions and migrations follow in #38–#40.

## Running it

You need **Node 22.13 or later**, for `node:sqlite`. Node 22 prints an `ExperimentalWarning` for it; that's expected.

```bash
pnpm install
pnpm --filter support-desk dev      # http://localhost:5174, client and API, with hot reload for the client
```

```bash
pnpm --filter support-desk build    # dist/client (the page) and dist/server/main.js (the API, loom-forms inlined)
pnpm --filter support-desk start    # one Node process on http://127.0.0.1:3000 (set PORT and HOST to change it)
```

- **Data:** the database is `apps/support-desk/data/support-desk.db`, whichever folder you start from (set `SUPPORT_DESK_DB` to use another file). On first start it is filled with three request forms and a few tickets. `dev` and `start` share it by default.
- **Starting over:** stop the server, then run `pnpm --filter support-desk reset`, which deletes `data/`. It doesn't touch a `SUPPORT_DESK_DB` file elsewhere; delete that yourself.
- **Restarting:** after changing server code, restart `dev`. Only the client reloads by itself.

## Roles are a demo, not security

The server reads the caller's role (`requester`, `staff` or `admin`) from an `X-Demo-Role` header, so the code shows *where* role checks belong. Anyone can send any header. In a real app, take the role from your authentication instead ([src/server/roles.ts](src/server/roles.ts)). For now only saving form definitions needs a role (admin).

Because of that, `start` listens on `127.0.0.1` only, so other machines can't reach it. Setting `HOST=0.0.0.0` shares it with your network, admin rights included.

## Where to look

| loom-forms feature | Where you see it | Code |
| --- | --- | --- |
| Storing definitions in your own database: a `StorageAdapter` with atomic version checks | — | [src/server/sqliteStore.ts](src/server/sqliteStore.ts), [db.ts](src/server/db.ts) |
| Proving the adapter correct with the library's conformance suite | — | [src/server/sqliteStore.test.ts](src/server/sqliteStore.test.ts) |
| Serving definitions over HTTP: `createContractHandler` | `GET /api/forms…` | [src/server/app.ts](src/server/app.ts) |
| Reading them in the browser: `createHttpStore` with per-request headers | New request page | [src/client/api.ts](src/client/api.ts), [pages/NewRequest.tsx](src/client/pages/NewRequest.tsx) |
| Setting field types once: `<LoomFormsProvider>` | Every form | [src/client/App.tsx](src/client/App.tsx), [registry.ts](src/client/registry.ts) |
| Rendering and submitting a definition: `<Form onSubmit>` | Fill in a request | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx) |
| Sections with columns, a repeating group (Steps to reproduce), validation rules | Bug report, Access request | [src/shared/seed/](src/shared/seed) |
| Conditional fields (`showIf`): hidden fields are not validated or submitted | Refund request | [src/shared/seed/refund-request.json](src/shared/seed/refund-request.json) |
| Validating again on the server: `getSubmittedValues`, `validateForm`, `coreRegistry` | `POST /api/tickets` | [src/server/values.ts](src/server/values.ts), [tickets.ts](src/server/tickets.ts) |
| Recording the version answers were collected with | Tickets store `definitionVersion` | [src/server/tickets.ts](src/server/tickets.ts) |
| Showing server-side errors, including repeat items ("Step 2: Description") | When the server rejects a request | [src/client/ErrorSummary.tsx](src/client/ErrorSummary.tsx) |
| Retrying a submission (network failures and 5xx only), with the answers kept | When the server can't be reached | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx) |
| Read-only view of stored answers: `<Form mode="display">` | The confirmation after filing | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx) |

### What the server checks, and why

Never trust what the browser sends. [`cleanAndValidate`](src/server/values.ts) runs on every submission against the exact form version the requester saw:

1. **`getSubmittedValues`** drops hidden fields and groups, as `<Form>` does before `onSubmit`.
2. **Item counts are capped.** A repeating group with more items than the library reads (`MAX_REPEAT_ITEMS`, 100) is refused rather than cut short.
3. **Unknown keys are dropped.** The values are rebuilt from the definition's own value paths (`locateValues`), including inside repeat items, so a client can't store extra data.
4. **Value types are checked.** The built-in text, paragraph and checkbox types have no `validate`, so `validateForm` alone would accept `{ "summary": 42 }`. A field type the server has no check for is refused, so a custom type can't be added without one.
5. **`validateForm`** applies the definition's own rules, the same ones the browser applied.

The endpoint also accepts only `application/json`. That forces a CORS preflight for requests from other sites, which this server never answers, so a page elsewhere can't file tickets through a visitor's browser.

Errors come back as `422 { error, message, fieldErrors }`, keyed by value path such as `steps[1].description`. Other refusals are `400` (not the expected shape), `404` (no such form version), `413` (body over 1 MB) and `415` (not JSON), each as `{ error, message }`.

## Layout

```
src/shared/   roles, ticket types, seed form definitions (JSON)
src/server/   db.ts, sqliteStore.ts, values.ts, tickets.ts, roles.ts, seed.ts,
              app.ts (the Hono app), devServer.ts (Vite plugin), main.ts (production)
src/client/   main.tsx, App.tsx, api.ts, registry.ts, ErrorSummary.tsx, pages/
src/test/     test helpers; client tests run the real server app in-process as `fetch`
```

## Tests

```bash
pnpm --filter support-desk test
```

- **Server tests** run in Node and drive the API with `app.request()` against an in-memory database.
- **Client tests** run in jsdom with Testing Library. They talk to the same server app in-process, so they exercise the real API without a network, and each screen gets an axe check.

## Known simplifications

- Roles come from a header (see above).
- Server code is not hot-reloaded in `dev`.
- There's no pagination or search.
