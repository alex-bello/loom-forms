# Support desk: a loom-forms sample app

A small support desk that uses loom-forms the way an ordinary app would. The [playground](../playground) shows every option on one screen; this app shows the plain path instead:

1. Form definitions are stored on a server.
2. A requester fills in the latest version.
3. The server checks the answers again against that exact version.
4. The server stores them.
5. Staff read each ticket against the version it was filed with, and triage it with a second form.

It is a React client (Vite, React Router) and a Node server (Hono, SQLite), in one package.

> **Status:** complete (step 4 of 4). #37 added the requester flow; #38 a custom field type (severity) and the staff screens; #39 the admin form editor; #40 versions and migrations: Refund request has a second version, and staff can see a ticket as filed or migrated to the latest version. Since then, the Application security scan request (#65) shows the newer library features: cross-field rules, a slider, two custom components, remote search and file uploads. See [Try the scan flow](#try-the-scan-flow).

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

- **Data:** the database is `apps/support-desk/data/support-desk.db`, whichever folder you start from (set `SUPPORT_DESK_DB` to use another file). On first start it is filled with five request forms, review forms for two of them (`access-request-review`, `scan-request-review`) and a few tickets. `dev` and `start` share it by default.
- **Starting over:** stop the server, then run `pnpm --filter support-desk reset`, which deletes `data/`. It doesn't touch a `SUPPORT_DESK_DB` file elsewhere; delete that yourself.
- **After pulling a new step:** seeds are applied only to an empty database. If your database was created by an earlier step (for example, its Bug report has no Severity field, its Refund request has no version 2, it has no `refund-request-wizard` form, or it has no `access-request-review` or `scan-request` form), run `reset` to get the new seed. A database made before review forms still opens without a reset: the two nullable `review_form_id` and `review_version` columns are added on start, and its tickets read as triaged with the fixed triage form. Only the new seed form needs a `reset`. The `users` table is created, and filled if empty, on start; the review form's version 3 (the **Approved by** field) needs a `reset`.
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
| Form-level `columns` and per-field `span`, rendered with your own utility CSS: Tailwind v4 `grid-cols-*` and `col-span-*` classes in edit and display modes, through custom layout components passed as `<Form components>`. Bug report is a 3-column form (Summary and Severity across 3, Product beside App version) and Access request has 2 columns (an existing database needs a `reset` to get them) | New request → Bug report or Access request; a Bug report ticket | [src/client/formLayout.tsx](src/client/formLayout.tsx), [formLayout.test.tsx](src/client/formLayout.test.tsx), [src/shared/seed/bug-report.json](src/shared/seed/bug-report.json) |
| Conditional fields (`showIf`): hidden fields are not validated or submitted | Refund request | [src/shared/seed/refund-request.json](src/shared/seed/refund-request.json) |
| A wizard with a conditional step: `layout: "wizard"` and `kind: "step"` groups, one of them with a `showIf`. A requester sees one step at a time with Next, Back and a step indicator; the damage step appears only when the reason is “Arrived damaged”. After the last step, Next shows a review of every answer, one section per visible step with an Edit button in its header; Edit opens that step, and its Next returns to the review (through the damage step first if the edit revealed it), where Submit files the request. The server uses the same core, so a hidden step's required fields are never asked for and anything sent for them is dropped. Seeded as its own form, so Refund request and its versions are unchanged (an existing database needs a `reset` to get it) | New request → Refund request (guided) | [src/shared/seed/refund-request-wizard.json](src/shared/seed/refund-request-wizard.json), [src/server/app.test.ts](src/server/app.test.ts), [src/client/wizard.test.tsx](src/client/wizard.test.tsx), [src/client/WizardReview.tsx](src/client/WizardReview.tsx) |
| Validating again on the server: `getSubmittedValues`, `validateForm`, `coreRegistry` | `POST /api/tickets` | [src/server/values.ts](src/server/values.ts), [tickets.ts](src/server/tickets.ts) |
| Recording the version answers were collected with | Tickets store `definitionVersion` | [src/server/tickets.ts](src/server/tickets.ts) |
| Showing server-side errors, including repeat items ("Step 2: Description") | When the server rejects a request | [src/client/ErrorSummary.tsx](src/client/ErrorSummary.tsx) |
| Retrying a submission (network failures and 5xx only), with the answers kept | When the server can't be reached | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx) |
| Read-only view of stored answers: `<Form mode="display">` | The confirmation after filing; ticket detail | [src/client/pages/FillRequest.tsx](src/client/pages/FillRequest.tsx), [TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| A custom field type, written once: the core rules (`FieldTypeCore`: `toText`, `validate`, `propsSchema`) shared by browser and server, plus React `Edit` and `Display` | Severity on the Bug report and in triage | [src/shared/severity.ts](src/shared/severity.ts), [src/client/fields/severity.tsx](src/client/fields/severity.tsx) |
| Registering it on both sides: `defaultRegistry.with(…)` and `coreRegistry.with(…)` | Every form, and every server check | [src/client/registry.ts](src/client/registry.ts), [src/server/registry.ts](src/server/registry.ts) |
| Every version is kept, and each ticket records the one it was filed with (`definitionVersion`) | Ticket list (**Form version**) and detail | [src/server/tickets.ts](src/server/tickets.ts), [src/shared/tickets.ts](src/shared/tickets.ts) |
| Showing answers against the version they were given for: `loadSubmissionDefinition` | Ticket detail, original view | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| A version that carries `migrations`: `rename` (`orderNumber` → `order.number`) and `mapValues` (reason `damaged` → `damaged-in-transit`), saved after version 1 through the store | Refund request, version 2 | [src/shared/seed/refund-request.v2.json](src/shared/seed/refund-request.v2.json), [src/server/seed.ts](src/server/seed.ts) |
| Carrying a ticket forward for display only: `migrateSubmission(store, ticket)`, rendered with the latest definition and never saved. A gap in the version history (`corrupt`) or a version that is no longer stored shows an inline error, and the original view keeps working | Ticket detail, **Show migrated to latest** (ticket #2 is on version 1) | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx), [src/client/versions.test.tsx](src/client/versions.test.tsx) |
| Telling staff a ticket predates the current form | The “Submitted on version 1. The form is now version 2.” note, and “v1 of 2” in the ticket list | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx), [pages/TicketList.tsx](src/client/pages/TicketList.tsx) |
| Markdown output: `renderMarkdown(definition, values, registry, { title: true })`, of whichever view is showing | **Copy as markdown** on ticket detail | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx) |
| A second form that drives app logic: the fixed triage form, or a per-form review form (`<form>-review`) that replaces it, whose Status answer is what the list filters on | Ticket detail, ticket list, Admin → Forms | [src/shared/triage.json](src/shared/triage.json), [src/server/tickets.ts](src/server/tickets.ts) |
| Application security scan request: a URL checked with a `pattern` rule and two selects, filed by a requester | New request → Application security scan request | [src/shared/seed/scan-request.json](src/shared/seed/scan-request.json) |
| Its review form: a cross-field rule guarded by `if` (a scan cannot end before it started), a `slider` `number` with `integer: true` and `min`/`max`, and a `Pass` option gated on `score >= settings.passThreshold` with a `disabledMessage`. The server re-runs all three in `cleanAndValidate`, so a hand-built request gets the same message | Ticket detail for a scan request, as staff | [src/shared/seed/scan-request-review.json](src/shared/seed/scan-request-review.json), [src/server/app.test.ts](src/server/app.test.ts) |
| Authoring forms visually: `<FormBuilder definition onChange registry>`, with the app's own field types (severity) in the palette and their settings generated from `propsSchema` | Admin → Forms → a form, or New form | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx), [registry.ts](src/client/registry.ts) |
| A custom type with a searchable dropdown, `searchable-select`: a text box filters a fixed list of `props.options` (`{ value, label }`), after the ARIA 1.2 combobox pattern with a list popup (arrow keys, Home and End, Enter to choose, Escape to close, an announced result count). Typing never stores text: only an option's `value` is stored, and an emptied box clears the choice. The same core rules run on the server (`validate` refuses a value that is not an option). Review form version 2 adds `scanModel` | Ticket detail for a scan request, as staff: **Scan model** | [src/client/Combobox.tsx](src/client/Combobox.tsx), [src/client/fields/searchableSelect.tsx](src/client/fields/searchableSelect.tsx), [src/shared/searchableSelect.ts](src/shared/searchableSelect.ts) |
| A remote-search custom type, `user-picker`: `useAsyncSearch` (about 300 ms debounce, stale replies ignored, the chosen user kept when a search fails) over `GET /api/users?q=` (staff and admins only, `LIKE` wildcards escaped, 10 results, `{ id, name }` only). Only the id is stored; the name is looked up to show it with `GET /api/users/:id` (staff and admins; `Unknown user (id)` if gone). The `users` table is a seeded demo directory of 12 names. The server checks the id exists after `validateForm` (`checkReferences`). Review form version 3 adds `approvedBy`, shown and required only when the outcome is Pass (a hidden value is not stored) | Ticket detail for a scan request, Outcome Pass, as staff | [src/client/fields/userPicker.tsx](src/client/fields/userPicker.tsx), [src/shared/userPicker.ts](src/shared/userPicker.ts), [src/server/users.ts](src/server/users.ts), [src/server/values.ts](src/server/values.ts) |
| File uploads: `<LoomFormsProvider upload>` with an `XMLHttpRequest` uploader (progress, and abort through the signal), so every `file` field uploads on its own as soon as a file is chosen. `POST /api/files` (any role) has its own size limit (5 MiB, or `SUPPORT_DESK_MAX_FILE_BYTES`) apart from the 1 MiB limit of the rest of the API, and refuses any type not on its allow list (images, PDF, plain text, CSV). It stores a sanitised name (no path, no control characters, at most 120 characters) and answers with `{ id, name, size, type }` | Admin → Forms → add **File upload** to a form; fill that form as a requester | [src/client/upload.ts](src/client/upload.ts), [src/server/files.ts](src/server/files.ts), [src/server/app.ts](src/server/app.ts) |
| Checking a file reference on the server: `file` is in `VALUE_SHAPES`, and after `validateForm` every reference must point at a stored file, and the client's `name`, `size` and `type` are replaced by the stored ones (then the field's own `accept` and size rules run again on those) | `POST /api/tickets` with a file answer | [src/server/values.ts](src/server/values.ts), [src/server/files.test.ts](src/server/files.test.ts) |
| Serving a file safely: `GET /api/files/:id` (staff and admins) sends `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `application/octet-stream` unless the type is on the allow list. The ticket detail lists attachments as download links (the click fetches with the role header, then saves the file under its stored name) | Ticket detail, **Attachments** | [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx), [src/client/files.test.tsx](src/client/files.test.tsx) |
| Saving a definition as a new immutable version: `store.save(definition, { expectedVersion })`, then reading the history with `store.listVersions` | **Save** and Version history in the editor | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx) |
| Not overwriting a colleague's edit: `expectedVersion` (the version this edit started from, or `null` for a new form) and the `conflict` `StorageError`, which keeps your edits, offers **Reload latest** and **Copy my JSON**, and writes nothing | Save while someone else saved first (open the same form in two tabs) | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx), [src/client/admin.test.tsx](src/client/admin.test.tsx) |
| Checking a definition before saving: `parseFormDef` and `checkDefinition(def, registry)`; errors block **Save**, warnings are only shown. The server's `invalid` (422) issues are listed too | Definition problems in the editor | [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx) |
| Listing stored forms: `store.list()` | Admin → Forms | [src/client/pages/FormList.tsx](src/client/pages/FormList.tsx) |
| Role checks on the client and the server | Role menu; `/tickets` as a requester | [src/client/role.tsx](src/client/role.tsx), [src/server/roles.ts](src/server/roles.ts) |

## Try the scan flow

The Application security scan request, from filing to review, in the browser (start from a fresh database: `pnpm --filter support-desk reset`, which erases all demo tickets and uploads, then `pnpm --filter support-desk dev` and open http://localhost:5174; or point `SUPPORT_DESK_DB` at a scratch file instead of resetting). Switch roles with the role switcher in the header:

1. As **Requester**, open **New request → Application security scan request**, fill in the name, a full `http://` or `https://` URL and a scan type, and submit. A URL such as `ftp://x` is refused with "Use a full http:// or https:// address".
2. Switch to **Staff** and open the ticket from **Tickets**. The **review** form below the answers is the per-form review (`scan-request-review`, version 3).
3. Set **Status**, **Assignee**, **Scan started** and **Scan ended** (an end before the start is refused: "The scan cannot end before it started"), type in **Scan model** to filter the list and choose a model, and move the **Score** slider.
4. **Pass** is disabled with its reason while the score is below 70 (`settings.passThreshold`). If the browser lets it through, the server refuses it with the same message, "Pass needs a score of at least 70", as the Outcome field error (422 `fieldErrors` on `PUT /api/tickets/:id/triage`).
5. At 70 or more, choose **Pass**: **Approved by** appears and is required. Type part of a name; one request to `GET /api/users?q=` follows when you pause. Choose a user and **Save review**. After a reload the box shows the user's name; the stored value is the id.
6. Choose **Failed** or **Exempted** instead: **Approved by** disappears, and saving does not store it, even if a hand-built request sends one.
7. As **Requester**, `PUT /api/tickets/:id/triage` and `GET /api/users` answer 403 (`This needs the staff role`).
8. As **Admin**, open **Admin → Forms → Application security scan request**, add **File upload**, and **Save** (version 2). As Requester, fill in the form: the file uploads as soon as it is chosen, and the ticket shows its name and size. Staff see it under **Attachments**.

`reset` deletes only `data/`; a `SUPPORT_DESK_DB` file elsewhere is yours to delete.

## Read the code in this order

1. [src/shared/seed/](src/shared/seed): the request forms as plain JSON definitions. Compare `refund-request.json` with `refund-request.v2.json` to see what a version and its `migrations` look like.
2. [src/server/sqliteStore.ts](src/server/sqliteStore.ts): the `StorageAdapter`, the one piece you write to keep definitions in your own database. Then [app.ts](src/server/app.ts), which serves it with `createContractHandler`.
3. [src/client/pages/NewRequest.tsx](src/client/pages/NewRequest.tsx) and [FillRequest.tsx](src/client/pages/FillRequest.tsx): reading the latest version over HTTP and rendering it with `<Form>`.
4. [src/server/values.ts](src/server/values.ts) and [tickets.ts](src/server/tickets.ts): checking the answers again on the server, against the exact version the browser rendered, and storing that version with them.
5. [src/shared/severity.ts](src/shared/severity.ts) and [src/client/fields/severity.tsx](src/client/fields/severity.tsx): one custom field type, with its rules shared by browser and server.
6. [src/client/pages/TicketDetail.tsx](src/client/pages/TicketDetail.tsx): showing a ticket against its own version, then migrated to the latest.
7. [src/client/pages/FormEditor.tsx](src/client/pages/FormEditor.tsx): authoring a new version with `<FormBuilder>` and saving it with `expectedVersion`.

Each client test file runs the real server app, so the tests read as worked examples of the same paths.

### What the server checks, and why

Never trust what the browser sends. [`cleanAndValidate`](src/server/values.ts) runs on every submission against the exact form version the requester saw:

1. **`getSubmittedValues`** drops hidden fields and groups, as `<Form>` does before `onSubmit`.
2. **Item counts are capped.** A repeating group with more items than the library reads (`MAX_REPEAT_ITEMS`, 100) is refused rather than cut short.
3. **Unknown keys are dropped.** The values are rebuilt from the definition's own value paths (`locateValues`), including inside repeat items, so a client can't store extra data.
4. **Value types are checked.** The built-in text, paragraph and checkbox types have no `validate`, so `validateForm` alone would accept `{ "summary": 42 }`. A field type the server has no check for is refused, so a custom type can't be added without one. The date types are in `VALUE_SHAPES` too: a date and a datetime are a string (or `null`), a date range an object with exactly `start` and `end`. An empty answer is `null`, never `""`: the library counts `""` as empty and skips its own checks, so the server refuses `""` for a date, a datetime, either end of a range and a select (as it does for `severity`) rather than store it. The built-in controls already report `null` when cleared, so only a hand-built request is affected; a select option whose value is `""` can't be submitted. Only after that shape check does the library's own `validate` look at the format, the order of a range and its `props.min` / `props.max`, so a malformed or hostile answer is refused as the wrong type before any rule reads it.
5. **`validateForm`** applies the definition's own rules, the same ones the browser applied.
6. **References are checked.** A `user-picker` id must belong to a user. A `file` reference must point at a stored file, and the `name`, `size` and `type` the client sent are replaced by the stored ones before the rules run once more, so a field's `accept` and size limit apply to the real file, not to a claim.

The endpoint also accepts only `application/json`. That forces a CORS preflight for requests from other sites, which this server never answers, so a page elsewhere can't file tickets through a visitor's browser.

Triage (`PUT /api/tickets/:id/triage`) goes through the same steps, against the latest version of the ticket's review form if its form `X` has one (stored under the ID `X-review`), else the fixed [triage definition](src/shared/triage.json). The ticket records which (`reviewForm: { id, version }`, or `null` for the triage form). The last save wins: two staff saving at once don't see each other's changes.

Review forms: IDs ending in `-review` are reserved. The new-form page refuses them, the form list shows them in their own group, and the ticket API refuses to file a ticket against one. Every review form must carry a `status` select with the values `open`, `in-progress` and `closed`, because the ticket list filters on the `status` answer; the form editor reports a review form without it as an error. Tickets triaged before a review form existed keep their triage values until they are saved again.

Errors come back as `422 { error, message, fieldErrors }`, keyed by value path such as `steps[1].description`. Other refusals are `400` (not the expected shape), `404` (no such form version), `413` (body over 1 MB; over 5 MiB for a file) and `415` (not JSON, or a file of a type that isn't accepted), each as `{ error, message }`.

## Tailwind

The client uses Tailwind CSS v4 (`tailwindcss` and `@tailwindcss/vite`, dev dependencies pinned to an exact version). `src/client/tailwind.css` is one line, `@import "tailwindcss"`, imported in `main.tsx` before the library and app styles; the plugin is in `vite.config.ts` only (the Vitest config doesn't need it).

- **Why:** to show how an app renders a form's `columns` and a field's `span` with its own utility CSS. The existing pages keep their handwritten `app.css`; nothing was converted.
- **The layout module:** [src/client/formLayout.tsx](src/client/formLayout.tsx) exports `formLayoutComponents`, passed as `components` to the four `<Form>` call sites (the fill page, the confirmation, the ticket view and the triage form). It is not given to `LoomFormsProvider`, so the form builder in the admin editor keeps the library's look. Edit mode and display mode both use it: a grid in a `@container`, with `col-span-*` on each field.
- **No built class names.** Tailwind finds classes by scanning source text, so `` `col-span-${n}` `` never reaches the stylesheet. The module keeps two lookup maps of full literal class strings, indexed by a number clamped to 1–4, so a definition can't select a class that isn't listed.
- **Narrow screens:** the maps use the `@min-[30rem]:` container-query variant, so one column below 30rem of the form's width, the same rule the library's own stylesheet uses.
- **The reset:** Tailwind's reset is included, as it is in a real adopter's app. The few things it changed in the existing pages (heading sizes and margins, paragraph and list spacing, link underlines, the browser look of form controls, `box-sizing` on `.app-main`) are put back at the top of `app.css`.
- **Seeds:** Bug report and Access request are edited in place to use `columns`. Seeds are applied only to an empty database, so run `pnpm --filter support-desk reset` to see them.

## Layout

```
src/shared/   roles, ticket types, severity.ts, searchableSelect.ts, userPicker.ts (the custom types' core rules), triage form, seed form definitions (JSON)
src/server/   db.ts, sqliteStore.ts, values.ts, tickets.ts, files.ts, users.ts, roles.ts, seed.ts,
              app.ts (the Hono app), devServer.ts (Vite plugin), main.ts (production)
src/client/   main.tsx, tailwind.css, formLayout.tsx (Tailwind layout components), App.tsx, api.ts, upload.ts, registry.ts, role.tsx, ErrorSummary.tsx, Combobox.tsx,
              fields/ (severity.tsx, searchableSelect.tsx, userPicker.tsx),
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

- Roles are a demo: they come from a header (see above), not from authentication.
- Triage is last-write-wins: two staff saving the same ticket don't see each other's changes. Only form definitions use `expectedVersion`.
- There's no pagination or search: the ticket list returns every ticket, filtered only by status.
- The migrated view is display only. Nothing stores migrated values, and there is no bulk migration or way to author `migrations` in the editor besides the JSON box.
- Uploaded files are kept whole in the database and never deleted: there is no virus scan, no chunked or resumable upload, no cloud storage and no cleanup of files no ticket points at. Any role may upload, so anyone can fill the disk; a real app would limit that. Only staff and admins can download. The download link works through a click (the role header can't be sent by a plain link), not by opening it in a new tab.
- Server code is not hot-reloaded in `dev`.
- Database changes outside the seed need `reset`, except the review-form columns, which `openDatabase` adds to an older database with a guarded `ALTER TABLE`. There is no general migration system.

## More about loom-forms

- [Root README](../../README.md): the whole API, including [submissions and migrations](../../README.md#submissions-and-migrations).
- [Package READMEs](../../packages): [`@loom-forms/core`](../../packages/core/README.md), [`@loom-forms/react`](../../packages/react/README.md) and [`@loom-forms/builder`](../../packages/builder/README.md).
- [Storage over HTTP](../../docs/storage-http-contract.md), the contract this app's `/api/forms` follows.
- [Custom field types](../../docs/custom-field-types.md), [accessibility](../../docs/accessibility.md), [theming](../../docs/theming.md) and [translations](../../docs/i18n.md).
- [The design](../../docs/form-library-design.md) and the playground, [apps/playground](../playground), which shows every option on one screen.
