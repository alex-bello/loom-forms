# Storage HTTP contract

The REST contract a backend implements so that `createHttpStore` from `@loom-forms/core` can store form definitions in it. It is the same `StorageAdapter` behavior as the in-memory and localStorage stores: an **immutable version history** per form, with optimistic concurrency on save.

The executable reference is `createContractHandler(store)` in [`packages/core/src/contract.ts`](../packages/core/src/contract.ts), and [`packages/core/src/http.test.ts`](../packages/core/src/http.test.ts) checks every row below. A backend in another language (for example the .NET service) can port those tests.

## Conventions

- `{base}` is the URL the host passes as `baseUrl`, for example `https://example.com/api`. Every route below is relative to it.
- All request and response bodies are JSON (`Content-Type: application/json`). The client sends `Accept: application/json` on every request.
- `{id}` is the form ID, URL-encoded as one path segment (`encodeURIComponent`): `a/b c` is sent as `a%2Fb%20c`. The server must decode it before looking the form up, and must not treat an encoded `/` as a path separator. IDs `.` and `..` cannot be carried in a URL, so the client rejects them with `invalid` before sending.
- `{version}` is a positive integer in decimal, without leading zeros.
- A **definition** is a loom-forms `FormDef` as JSON (it may set form-level `columns`, 1–4; a backend that validates definitions with an older schema rejects it). Its `id` equals the form's ID and its `version` equals the version it is stored as.
- Times (`updatedAt`, `savedAt`) are ISO 8601 strings in UTC.

## Routes

| Request | Success | Errors |
| --- | --- | --- |
| `GET {base}/forms` | `200` `[{ id, title?, latestVersion, updatedAt }]`, sorted by `id` | |
| `GET {base}/forms/{id}` | `200` the latest definition | `404` no such form |
| `GET {base}/forms/{id}/versions` | `200` `[{ version, savedAt }]`, ascending by `version` | `404` no such form |
| `GET {base}/forms/{id}/versions/{version}` | `200` that definition | `404` no such form or version |
| `POST {base}/forms/{id}/versions` | `201` the stored definition, with its assigned `version` | `409` conflict, `422` invalid, `400` malformed body |

A wrong method on a known route answers `405` with an `Allow` header. An unknown route answers `404`.

### Saving a version

```http
POST {base}/forms/event/versions
Content-Type: application/json

{ "expectedVersion": 2, "definition": { "id": "event", "version": 2, "title": "Event", "fields": [] } }
```

- `expectedVersion` is the version the edit started from: the latest version when it was loaded, or `null` for a new form.
- If the latest stored version is not `expectedVersion`, the server answers `409` and stores nothing. This covers three cases:
  - a stale version;
  - `null` when the form already exists;
  - a number when the form does not exist.
- Otherwise the server stores the definition as version `expectedVersion + 1` (1 for a new form), **whatever the definition's own `version` says**, and answers `201` with the stored definition. A `Location` header pointing at the new version is recommended.
- The definition is validated with the loom-forms definition schema (`parseFormDef`, or the JSON Schema from `formDefJsonSchema()`). If it is invalid, or its `id` differs from `{id}`, the server answers `422`.
- The version check comes before validation. A stale save of an invalid definition answers `409`.

> **Atomicity is required.** The version check and the write must be a single atomic operation. Use a transaction with a unique `(formId, version)` key, or a conditional insert. Two concurrent saves with the same `expectedVersion` must result in exactly one `201` and one `409`. A check followed by a separate write is not enough.

Stored versions are never changed or deleted through this contract.

## Bodies

```jsonc
// 409 Conflict
{ "error": "conflict", "message": "\"event\" is at version 3, not 2; reload before saving", "actualVersion": 3 }
// actualVersion is the latest stored version, or null if the form does not exist.

// 422 Unprocessable Content
{
  "error": "invalid",
  "message": "\"event\" is not a valid definition",
  "issues": [{ "path": "fields[0].id", "message": "Field id must be …", "severity": "error" }]
}
// path uses the loom-forms issue format and is relative to the definition ("" is its root). severity defaults to "error".

// 400, 404, 405, 500
{ "error": "not-found", "message": "No form \"event\"" }
```

`message` is for people and may change. Clients rely on the status and on `actualVersion` and `issues`.

## Error mapping in the client

| Response | `createHttpStore` result |
| --- | --- |
| `404` on `GET /forms/{id}` or `/versions/{version}` | `load` resolves to `undefined` (not an error) |
| `404` on `GET /forms/{id}/versions` | `listVersions` resolves to `[]` |
| `409` | `StorageError` `conflict`, with `actualVersion` from the body |
| `422` | `StorageError` `invalid`, with `issues` from the body |
| `2xx` whose body is not JSON, fails `parseFormDef`, or holds another form or version | `StorageError` `corrupt` |
| `2xx` list with an unexpected shape, or versions out of order | `StorageError` `corrupt` |
| Network failure, `5xx`, or any other status (including `404` on `GET /forms`) | `StorageError` `unavailable`, with `status` when there was a response and the original error as `cause` |

- **Malformed error bodies:** for a `409` or `422` with a malformed body, the code still follows the status. Only the detail is lost: `actualVersion` is `undefined`, and `issues` is `[]`.
- **Validation on both sides:** the server validates what it stores, and the client validates every definition it receives.
- **Cancellation:** an aborted request (`signal`) rejects with the signal's reason, normally an `AbortError`, not a `StorageError`.

## Host requirements

These belong to the host, not the library:

- **Authentication and authorization.** `createHttpStore({ headers })` sends whatever headers the host supplies, for example `async () => ({ Authorization: \`Bearer ${await getToken()}\` })`. The function runs once per request. The library never stores or logs header values.
- **CORS**, when `{base}` is on another origin than the page. Allow `GET`, `POST`, and the `Content-Type` and `Authorization` request headers, and answer preflight requests.
- **Limits.** Cap request body size and rate-limit writes. Definitions are small (kilobytes).
- **Error details.** Do not return stack traces or storage errors to the client. Log them on the server and answer `500`.

## Future extensions

- **Pagination of `GET /forms`:** an optional `cursor` query parameter, with the response becoming `{ items, nextCursor }` behind a content negotiation or version bump. The current contract returns every form.
- Deleting or archiving forms is not part of the contract.
