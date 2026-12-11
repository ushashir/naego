# ADR 0006: Audit logging via a Prisma client extension

This records why Naego's audit trail is written by a Prisma client extension that wraps every mutating query, rather than by each route handler calling an audit-log function by hand.

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

LOG-1 requires every create, update, delete, restore, role change, and setting change to be logged, with before/after JSON, and ADR requires the write and its audit row to commit in the same transaction. If each route handler were responsible for remembering to log its own action, a missed call in one handler (now, or in a future PR) would silently create a gap in the audit trail, and that gap would likely go unnoticed until someone needed the history that wasn't there.

## Decision

A Prisma client extension (`lib/db.ts`) intercepts mutating operations on audited models. For each one, it captures the before state (fetching the row first when the operation needs it, e.g. for an update or delete), runs the actual write, and inserts the corresponding `AuditLog` row, all inside the same `$transaction` the handler opened. Route handlers call normal Prisma methods; they do not call a separate "log this" function.

## Consequences

- Logging cannot be forgotten for a new mutation path, because it is not a separate step the handler author has to remember; it is attached to the write itself.
- The extension needs to know the current actor (user id, request id, IP, user agent) for each call; this is threaded through via `lib/http/withRequestId` and the authenticated session, set on a per-request Prisma client instance rather than a global, so concurrent requests cannot cross-contaminate each other's audit context.
- Soft delete (ADR-adjacent, see `docs/DATA-MODEL.md` §5) is implemented as the same kind of extension, and the two compose: a soft delete is logged as a `Transaction.delete` audit action even though, at the SQL level, it is an `UPDATE`, because the extension layer is what defines "this counts as a delete," not the raw SQL verb.
