# Support desk: a loom-forms sample app

A small support desk that uses loom-forms the way an ordinary app would. The [playground](../playground) shows every option on one screen; this app shows the plain path instead:

1. Form definitions are stored on a server.
2. A requester fills in the latest version.
3. The server checks the answers again against that exact version.
4. The server stores them.
5. Staff read each ticket against the version it was filed with, and triage it with a second form.

It is a React client (Vite, React Router) and a Node server (Hono, SQLite), in one package.

> **Status:** step 3 of 4. #37 added the requester flow; #38 a custom field type (severity) and the staff screens; #39 adds the admin form editor. Versions and migrations (#40) follow.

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
- **After pulling a new step:** seeds are applied only to an empty database. If your database was created by an earlier step (for example, its Bug report has no Severity field), run `reset` to get the new seed.
- **Restarting:** after changing server code, restart `dev`. Only the client reloads by itself.

## Roles are a demo, not security

Pick a role with the **Role** menu in the header. The browser keeps it in `localStorage` and sends it as an `X-Demo-Role` header on every request, including the library's `createHttpStore`. The server trusts that header, so the code shows *where* role checks belong. Anyone can send any header. In a real app, take the role from your authentication instead ([src/server/roles.ts](src/server/roles.ts), [src/client/role.tsx](src/client/role.tsx)).

| Role | Can |
| --- | --- |
| Requester (default) | File requests. |
| Staff | Also see every ticket and triage it (`/tickets`). |
| Admin | Everything staff can, plus edit forms (`/admin/forms`) and save form definitions. |

A page or API call the current role may not use says which role to switch to (403 from the API).

Because of that, `start` listens on `127.0.0.1` only, so other machines can't reach it. Setting `HOST=0.0.0.0` shares it with your network, admin rights included.

It also answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]` on its own port (and to `HOST`, if you set one), and refuses any other `Host` header with 403. Otherwise a website could use DNS rebinding to point its own name at `127.0.0.1` and call the API from your browser. To reach a shared server under another name or address, list them in `ALLOWED_HOSTS`, comma-separated (for example `HOST=0.0.0.0 ALLOWED_HOSTS=192.168.1.20,desk.lan`). `dev` checks the API too, but only against its fixed list: it answers `localhost`, `127.0.0.1` and `[::1]` on any port and ignores `ALLOWED_HOSTS` (only `start` reads it). To reach the desk under another name, use `start` with `ALLOWED_HOSTS`.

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
| Read-only view of stored answers: `<Form mode="display">` | The confirmation after filing; ticket detail | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx), [TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| A custom field type, written once: the core rules (`FieldTypeCore`: `toText`, `validate`, `propsSchema`) shared by browser and server, plus React `Edit` and `Display` | Severity on the Bug report and in triage | [src/shared/severity.ts](src/shared/severity.ts), [src/client/fields/severity.tsx](src/client/fields/severity.tsx) |
| Registering it on both sides: `defaultRegistry.with(…)` and `coreRegistry.with(…)` | Every form, and every server check | [src/client/registry.ts](src/client/registry.ts), [src/server/registry.ts](src/server/registry.ts) |
| Showing answers against the version they were given for: `loadSubmissionDefinition` | Ticket detail, after an admin changes the form | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| Markdown output: `renderMarkdown(definition, values, registry, { title: true })` | **Copy as markdown** on ticket detail | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| A second, fixed form that drives app logic: triage, whose Status answer is what the list filters on | Ticket detail, ticket list | [src/shared/triage.json](src/shared/triage.json), [src/server/tickets.ts](src/server/tickets.ts) |
| Authoring forms visually: `<FormBuilder definition onChange registry>`, with the app's own field types (severity) in the palette and their settings generated from `propsSchema` | Admin → Forms → a form, or New form | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx), [registry.ts](src/client/registry.ts) |
| Saving a definition as a new immutable version: `store.save(definition, { expectedVersion })`, then reading the history with `store.listVersions` | **Save** and Version history in the editor | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx) |
| Not overwriting a colleague's edit: `expectedVersion` (the version this edit started from, or `null` for a new form) and the `conflict` `StorageError`, which keeps your edits, offers **Reload latest** and **Copy my JSON**, and writes nothing | Save while someone else saved first (open the same form in two tabs) | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx), [src/client/admin.test.tsx](src/client/admin.test.tsx) |
| Checking a definition before saving: `parseFormDef` and `checkDefinition(def, registry)`; errors block **Save**, warnings are only shown. The server's `invalid` (422) issues are listed too | Definition problems in the editor | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx) |
| Listing stored forms: `store.list()` | Admin → Forms | [src/client/pages/FormList.tsx](src/client/pages/FormList.tsx) |
| Role checks on the client and the server | Role menu; `/tickets` as a requester | [src/client/role.tsx](src/client/role.tsx), [src/server/roles.ts](src/server/roles.ts) |

### What the server checks, and why

Never trust what the browser sends. [`cleanAndValidate`](src/server/values.ts) runs on every submission against the exact form version the requester saw:

1. **`getSubmittedValues`** drops hidden fields and groups, as `<Form>` does before `onSubmit`.
2. **Item counts are capped.** A repeating group with more items than the library reads (`MAX_REPEAT_ITEMS`, 100) is refused rather than cut short.
3. **Unknown keys are dropped.** The values are rebuilt from the definition's own value paths (`locateValues`), including inside repeat items, so a client can't store extra data.
4. **Value types are checked.** The built-in text, paragraph and checkbox types have no `validate`, so `validateForm` alone would accept `{ "summary": 42 }`. A field type the server has no check for is refused, so a custom type can't be added without one.
5. **`validateForm`** applies the definition's own rules, the same ones the browser applied.

The endpoint also accepts only `application/json`. That forces a CORS preflight for requests from other sites, which this server never answers, so a page elsewhere can't file tickets through a visitor's browser.

Triage (`PUT /api/tickets/:id/triage`) goes through the same steps, against the fixed [triage definition](src/shared/triage.json). The last save wins: two staff saving at once don't see each other's changes.

Errors come back as `422 { error, message, fieldErrors }`, keyed by value path such as `steps[1].description`. Other refusals are `400` (not the expected shape), `404` (no such form version), `413` (body over 1 MB) and `415` (not JSON), each as `{ error, message }`.

## Layout

```
src/shared/   roles, ticket types, severity.ts (the custom type's core rules), triage form, seed form definitions (JSON)
src/server/   db.ts, sqliteStore.ts, values.ts, tickets.ts, roles.ts, seed.ts,
              app.ts (the Hono app), devServer.ts (Vite plugin), main.ts (production)
src/client/   main.tsx, App.tsx, api.ts, registry.ts, role.tsx, ErrorSummary.tsx, fields/severity.tsx,
              pages/ (requester, staff and admin screens: FormList.tsx, FormEditor.tsx)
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
