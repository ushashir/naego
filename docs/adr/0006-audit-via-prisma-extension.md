# ADR 0006: Audit logging via an explicit same-transaction helper

This records why Naego's audit trail is written by an explicit `recordAudit()` call inside each handler's own transaction, rather than by a Prisma client extension that intercepts every mutating query automatically.

**Last updated:** 2026-12-11

## Status

Accepted. Supersedes the original plan of a fully-automatic Prisma client extension; see "What was tried first" below.

## Context

LOG-1 requires every create, update, delete, restore, role change, and setting change to be logged, with before/after JSON, and the write and its audit row must commit in the same transaction. If each route handler were responsible for remembering to log its own action, a missed call in one handler (now, or in a future PR) would silently create a gap in the audit trail, and that gap would likely go unnoticed until someone needed the history that wasn't there. A fully-automatic client extension, attached once, would remove that risk entirely.

## What was tried first

PR 2's first attempt was exactly that: a Prisma client extension (`query.$allModels.$allOperations`) that would intercept create/update/delete on audited models, capture before/after state, and insert the `AuditLog` row itself, using `Prisma.getExtensionContext(this)` to reach the `AuditLog` model from inside the extension and keep the insert on the same connection as the triggering write.

Verified by hand against a real Postgres instance before committing to it: inside `query.$allModels.$allOperations`, neither `this` nor `Prisma.getExtensionContext(this)` exposes sibling model delegates (`Object.keys(this)` is just `['0']`, an internal implementation detail of how Prisma stores the operation handlers). The alternative, a client reference closed over from `Prisma.defineExtension((client) => ...)`, does expose other models, but is not transaction-scoped: in a test where the triggering write ran inside `prisma.$transaction(tx => ...)` and the transaction was then aborted, the main row rolled back but the audit row, inserted through the closed-over client, did not. That is precisely the gap ADR 0006 exists to close, so this approach was rejected rather than shipped and discovered broken later.

## Decision

`lib/db/audit.ts` exports `recordAudit(tx, { model, kind, entityId, before, after })`. A route handler or server action calls it explicitly, inside its own `prisma.$transaction(async (tx) => { ...write using tx...; await recordAudit(tx, {...}) })`, passing the same `tx` handle it just wrote with. Because `recordAudit` is a plain function call on that handle rather than a nested call through a different client, the insert is trivially on the same connection and the same transaction as the write; this was confirmed the same way, by aborting a transaction containing both calls and checking neither row survived.

`recordAudit` also exports `classifyAction()`, which tells a soft delete or restore (both implemented as a plain `update()` per `docs/FLOWS.md` §5) apart from a normal edit, by comparing `deletedAt` before and after, so callers don't have to work that out themselves.

## Consequences

- The transactional guarantee is simple to reason about and is exactly what was tested: same `tx`, sequential calls, nothing cleverer.
- Unlike the original plan, remembering to call `recordAudit()` is now the handler author's responsibility, not automatic. This is mitigated, not eliminated: `docs/TESTING.md`'s integration tests assert an `AuditLog` row exists after each write path exercised, so a missing call fails CI rather than going unnoticed; a future PR could add a lint rule or a thin wrapper per resource (e.g. `createTransaction()` in `lib/`) that always calls both, if the number of call sites makes that worth it.
- Soft delete's read-side filtering stays a real Prisma client extension (`lib/db/soft-delete-extension.ts`), because that one only rewrites `where` on the same model, with no cross-model call involved, and was verified to work correctly for that narrower case.
