# Naego: API

Naego's REST API is same-origin JSON under `/api/v1`, used by Naego's own browser client. There is no public API key and no CORS configuration, because nothing outside the app itself is meant to call it. The full machine-readable contract is `docs/api/openapi.yaml`, generated from the Zod schemas in `lib/schemas/` with `zod-openapi` so the documentation can never drift from the validation that actually runs.

**Last updated:** 2026-12-11

## 1. Conventions

### Versioning

The path prefix `/api/v1` is the version. A breaking change ships as `/api/v2`; `v1` keeps working until every client (there is only one: Naego's own frontend) has moved off it. In practice, because frontend and API deploy together, this is mostly a formality that keeps the door open.

### Auth

A request is authenticated by an access token, read from an HttpOnly cookie (`naego_access`), checked and decoded by `jose` in `lib/auth/session.ts`. There is no `Authorization` header in normal use. `POST /auth/refresh` reads the refresh cookie (`naego_refresh`) instead. See `docs/FLOWS.md` for the full sign-in and refresh sequence.

### Pagination

List endpoints take `?page=&pageSize=&sort=` (`sort` is a field name, optionally prefixed with `-` for descending) and return:

```json
{ "items": [ /* ... */ ], "total": 134, "page": 1, "pageSize": 20 }
```

### Money

Every amount is a string of digits representing minor units (kobo), never a JSON number, so large values never lose precision to floating point:

```json
{ "amount": "15000000" }
```

`15000000` kobo = ₦150,000. `lib/money.ts` is the only formatter; the API never sends a pre-formatted display string.

### Optimistic concurrency

`PUT` requests that update a versioned resource (`Fund`, `Transaction`) must send `If-Match: "<version>"`. If the stored version has moved on, the API returns `409 Conflict` with a Problem Details body naming the current version, and the client is expected to re-fetch and retry.

### Idempotency

`POST` requests that create a resource may send `Idempotency-Key: <opaque string>`. A replay with the same key and the same request body returns the original response without creating a second row. A replay with the same key and a *different* body returns `409 Conflict`.

### Errors

Every error is an RFC 7807 Problem Details JSON body, `Content-Type: application/problem+json`:

```json
{
  "type": "https://naego.app/problems/validation-error",
  "title": "Validation failed",
  "status": 400,
  "detail": "amount must be a positive integer string",
  "errors": [{ "path": "amount", "message": "must be a positive integer string" }],
  "requestId": "01JABCXYZEXAMPLE"
}
```

| Status | When |
| --- | --- |
| 400 | Zod validation failure |
| 401 | No valid session |
| 403 | Authenticated, but not authorized for this fund or action |
| 404 | Resource not found (or soft-deleted, or outside the caller's visible funds) |
| 409 | Version conflict, idempotency key reused with a different body, or a business rule like "earmark must be zero to close" |
| 500 | Unhandled error; `detail` is omitted in production |

## 2. Endpoints

### Auth

| Method & path | Role | Notes |
| --- | --- | --- |
| `POST /auth/login` | public | `{ email, password }` → sets cookies, returns `{ user }` |
| `POST /auth/refresh` | any (refresh cookie) | rotates the refresh token, returns a new access cookie |
| `POST /auth/logout` | any | revokes the current refresh token chain |
| `POST /auth/change-password` | any | `{ currentPassword, newPassword }`; clears `mustChangePassword` |

### Users

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /users` | Admin | paginated |
| `POST /users` | Admin | `{ email, temporaryPassword, role }` → `mustChangePassword: true`; the admin sets and shares the temporary password themselves (no email delivery in v1, AUTH-7 is P2) |
| `PATCH /users/{id}` | Admin | role, `isActive`; blocked by the last-admin guard |

### Funds

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /funds` | any | admins see all; viewers see only funds they are a member of |
| `POST /funds` | Admin | create |
| `PUT /funds/{id}` | Admin | requires `If-Match` |
| `POST /funds/{id}/archive` | Admin | sets `status = Archived` |
| `GET /funds/{id}/members`, `POST .../members`, `DELETE .../members/{userId}` | Admin | viewer access grants |
| `GET /funds/{id}/contributors`, `POST`, `PUT`, `DELETE .../{cid}` | member read, Admin write | |

### Ledger

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /funds/{id}/transactions` | member | filters: `from`, `to`, `contributorId`, `type`, `earmarkId`, `minAmount`, `maxAmount` |
| `POST /funds/{id}/transactions` | Admin | `Idempotency-Key` honoured |
| `PUT /funds/{id}/transactions/{tid}` | Admin | requires `If-Match` |
| `DELETE /funds/{id}/transactions/{tid}` | Admin | `{ reason }` body; soft delete |
| `POST /funds/{id}/transactions/{tid}/restore` | Admin | |
| `POST /funds/{id}/transactions/import?dryRun=true\|false` | Admin | CSV body (`Content-Type: text/csv`); dry run (the default) returns row-level errors and duplicate warnings without writing |
| `GET /funds/{id}/transactions/export` | member | CSV, same filters as the list endpoint, so an export can never disagree with the UI it came from |
| `POST /funds/{id}/transactions/{tid}/receipt` | Admin | `multipart/form-data`, field `file`, 10 MB limit; replaces any existing receipt |
| `GET /funds/{id}/transactions/{tid}/receipt` | member | streams the file; the real Blob URL is never exposed to the client |
| `DELETE /funds/{id}/transactions/{tid}/receipt` | Admin | |

### Earmarks and obligations

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /funds/{id}/earmarks`, `POST`, `PUT` | member read, Admin write | list includes each earmark's current `balance` |
| `POST /funds/{id}/earmarks/{eid}/close` | Admin | EAR-3: 409 unless deposits minus releases net to zero |
| `GET /funds/{id}/obligations`, `POST` | member read, Admin write | list includes each obligation's `settledAmount`/`remainingAmount`; no `PUT` in v1, only create and settle (OBL-1/OBL-2 don't call for editing one after creation) |
| `POST /funds/{id}/obligations/{oid}/settlements` | Admin | `{ transactionId, amount }`; 409 past the obligation's own amount |

### Analytics and reconciliation

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /funds/{id}/analytics` | member | `?from=&to=&contributorId=`; see `docs/DATA-MODEL.md` §8 |
| `POST /funds/{id}/reconciliations` | Admin | `{ asOfDate, statementBalance, note }` |

### Activity log and health

| Method & path | Role | Notes |
| --- | --- | --- |
| `GET /audit-logs` | Admin sees all, Viewer sees own actions only | filters: `fundId`, `entityType`, `actorUserId`, `from`, `to` |
| `GET /health/live` | public | process up |
| `GET /health/ready` | public | process up and database reachable |

## 3. Example: create a transaction

Request:

```http
POST /api/v1/funds/3f2c.../transactions HTTP/1.1
Content-Type: application/json
Idempotency-Key: 8f14e45f-ceea-4...

{
  "type": "Contribution",
  "amount": "11000000",
  "valueDate": "2026-04-30",
  "contributorId": "a1b2...",
  "note": "April contribution"
}
```

Response, `201 Created`:

```json
{
  "id": "0a1b2c3d-...",
  "fundId": "3f2c...",
  "type": "Contribution",
  "amount": "11000000",
  "valueDate": "2026-04-30",
  "contributorId": "a1b2...",
  "note": "April contribution",
  "version": 1,
  "createdAt": "2026-12-11T10:02:00.000Z"
}
```

Replaying the same request with the same `Idempotency-Key` returns the same `201` body (not a new row) rather than creating a duplicate contribution.

See `docs/api/openapi.yaml` for every request/response schema and every endpoint's full error list.
