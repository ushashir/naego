# Naego: PR-by-PR plan

This is the implementation order for Phase 2. Each PR is built, tested, and reviewed on its own, in this order; PRs 1 to 6 are the demo-ready core (dashboard-ready, no earmarks/obligations/import yet). After each PR: run lint, type-check and tests, update the docs it touched, summarize what changed, and wait for approval before starting the next one.

**Last updated:** 2026-12-11

## Definition of done, every PR

- CI is green (lint, type-check, unit tests, integration tests where applicable).
- New code is covered by tests at the layer in `docs/TESTING.md` that fits it.
- Docs touched by this PR are updated, including diagrams if a flow or table changed.
- A preview deployment works (once PR 1 establishes the Vercel/Neon pipeline).
- No secrets are committed.
- The PR description lists the requirement IDs it covers.

## PR 1: Skeleton

**Scope:** Next.js (App Router) + TypeScript strict, Tailwind + shadcn/ui installed, ESLint/Prettier, Vitest configured, Playwright configured (no specs yet beyond a smoke test), GitHub Actions CI (lint, typecheck, unit tests), Vercel project linked, Neon connected via the Marketplace integration, Prisma initialized (empty schema), health endpoints (`/api/v1/health/live`, `/api/v1/health/ready`), pino logger with request id (`lib/http/withRequestId`), the `handleError` Problem Details wrapper.

**Files touched:** repo root config files, `app/api/v1/health/*`, `lib/http/*`, `prisma/schema.prisma` (minimal), `.github/workflows/ci.yml`, `vercel.json` (placeholder).

**Tests:** unit test for `handleError`'s status mapping; a smoke Playwright test that the home page responds.

**Docs:** `docs/ARCHITECTURE.md` §5.4/5.5 confirmed accurate against the real code; `docs/DEPLOYMENT.md` §2 setup steps followed and corrected if anything in Vercel's UI has changed.

**Requirement IDs:** none directly; this is the foundation the rest build on.

## PR 2: Schema and seed

**Scope:** full `prisma/schema.prisma` per `docs/DATA-MODEL.md`; a SQL migration adding the CHECK constraints from §4; `prisma/grants.sql` creating `naego_app`/`naego_migrator` with the grants from §6; the soft-delete Prisma extension and the `recordAudit()` helper (ADR 0006); `prisma/seed.ts` implementing the two seeded funds from `docs/PRD.md` §10, behind the `SEED_RENT_EARMARK` flag.

**Files touched:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/grants.sql`, `prisma/seed.ts`, `lib/db.ts`.

**Tests:** integration tests (Testcontainers) for: each transaction-type CHECK constraint (one test per type, asserting a malformed row is rejected); the soft-delete extension hides deleted rows from a default query and shows them when the caller's `where` names `deletedAt` explicitly; `recordAudit()` writes a row for a create/update/delete, and rolls back together with the write when the surrounding transaction aborts; the `naego_app` role cannot `UPDATE`/`DELETE` `AuditLog`.

**Docs:** `docs/DATA-MODEL.md` kept in sync with the actual migration SQL if anything had to change during implementation.

**Requirement IDs:** LOG-3 (grants), the data-shape half of TXN-1/TXN-3 (constraints and soft delete exist, though no API yet).

## PR 3: Auth

**Scope:** `/login`, `/account/change-password`; `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/change-password` route handlers; refresh rotation and reuse detection; lockout after 5 failed attempts; sign-in rate limiting (`SignInAttempt`); first-login forced password change; `middleware.ts` (redirect-only); `requireAdmin`/`requireFundMember` in `lib/auth/`; sign-in success/failure audit logging. `/auth/logout` signs out of every session the user has (AUTH-6), not just the current one. `mustChangePassword` travels as an access-token claim so middleware can act on it without a database call. `withApiHandler` (`lib/http/`) combines request-id generation, audit-context setup (from the access cookie, best effort), and `handleError`, for every authenticated route handler from here on.

**Files touched:** `app/(auth)/login/`, `app/(auth)/account/change-password/`, `app/api/v1/auth/*`, `lib/auth/*`, `lib/http/with-api-handler.ts`, `lib/schemas/auth.ts`, `middleware.ts`, `components/ui/{button,input,label}.tsx`.

**Tests:** integration tests for the sequences in `docs/FLOWS.md` §1–2 (wrong password, lockout, success, refresh rotation, reuse detection revokes the chain, rate limiting), calling the same `lib/auth/*` + `lib/db/audit.ts` functions the route handlers call rather than the HTTP routes themselves: `lib/db.ts`'s Neon adapter cannot reach the Testcontainers database (confirmed by hand), so there is no way to exercise the actual route handler modules against a real Postgres instance without a live Neon branch; see `docs/TESTING.md` §2. Unit tests for the Argon2id wrapper and JWT sign/verify/expiry. A handful of Playwright e2e checks cover what doesn't need a database (middleware's redirect, client-side validation, the server-error banner).

**Docs:** `docs/FLOWS.md` §1–2 corrected to match the implemented order (the rate limit is checked, and every attempt recorded, before the user lookup, not after); `docs/ARCHITECTURE.md` §4/§5.1 updated for the `access-token.ts`/`tokens.ts`/`cookie-names.ts` split (Edge runtime compatibility: importing the combined module from `middleware.ts` failed the build); `docs/TESTING.md` §2 and its acceptance-check table updated for how auth is actually tested.

**Requirement IDs:** AUTH-1, AUTH-2, AUTH-3, AUTH-4, AUTH-6, LOG-1 (sign-in half).

## PR 4: Funds and contributors

**Scope:** `Fund` and `Contributor` CRUD (handlers + server actions + UI), archive, `FundMember` grants (plus a `listGrantableViewers` lookup for the settings UI), fund settings (`settings` jsonb), home page listing visible funds, `/funds/:id` overview, `/funds/:id/settings` page.

Added a `Fund.description` column (migration `20261213153244_add_fund_description`): FND-1 calls for it but it was missing from both `prisma/schema.prisma` and `docs/DATA-MODEL.md` since Phase 1. Also clarified, in `docs/DATA-MODEL.md`, the distinction between `Contributor.isActive` (reversible: stopped contributing, history stays attributed) and `deletedAt` (undoing a mistake, hidden like any soft-deleted row).

Introduced a shared service layer, `lib/funds/{funds,contributors,members}.ts`, called identically by the REST route handlers under `app/api/v1/funds/*` and by the server actions in `app/(app)/funds/actions.ts`, so authorization, validation, and audit logic aren't duplicated between the two surfaces. Each function takes `db: PrismaClient` and the caller's already-resolved `session: AccessTokenPayload` as explicit parameters, rather than importing `lib/db.ts`'s singleton or calling `requireAdmin()`/`requireFundMember()` internally: those depend on `next/headers`' `cookies()`, which only works inside a real Next.js request, so a route handler, server action, or page resolves the session first (as it already has to, to decide what to call) and passes it in. The non-admin fund-membership check itself was split out of `lib/auth/session.ts`'s `requireFundMember` into a parameterized `lib/auth/fund-access.ts#assertFundAccess(db, session, fundId)` for the same reason, and `lib/db.ts` now also exports `db`, the same client as `prisma` but cast to the plain (unextended) `PrismaClient` type, so this parameter type can accept either the real Neon-backed, soft-delete-extended app client or a test's own plain client without fighting Prisma's extended-client generic-method contravariance (the same issue `lib/db/audit.ts`'s `AuditLogWriter` and `lib/auth/rate-limit.ts`'s `SignInAttemptStore` worked around locally; this casts once, at the client, instead). `withApiHandler` became generic over route params (`withApiHandler<{ fundId: string }>(...)`), awaiting Next.js 15's async route params and threading them into the handler's context; its second parameter had to stay required, not optional, or Next's generated `.next/types` route checking rejects it.

**Files touched:** `prisma/schema.prisma` + new migration; `lib/db.ts`; `lib/auth/session.ts`, `lib/auth/fund-access.ts` (new); `lib/money.ts`, `lib/schemas/money.ts` (new); `lib/schemas/fund.ts`, `lib/schemas/contributor.ts` (new); `lib/funds/*` (new service layer); `lib/http/json-response.ts`, `lib/http/pagination.ts`, `lib/http/if-match.ts`, `lib/http/with-server-action.ts` (new), `lib/http/with-api-handler.ts` (made generic over params); `app/api/v1/funds/*` (new route handlers); `app/(app)/funds/actions.ts`, `app/(app)/funds/new/*`, `app/(app)/funds/[fundId]/*` (new pages); `app/page.tsx` (rewritten); `components/sign-out-button.tsx`, `app/not-found.tsx` (new).

**Tests:** `tests/integration/funds.test.ts` (15 tests): fund create/update/archive with `If-Match` version conflict (409) and success paths, a viewer with no `FundMember` row getting 403 (not 404) from `getFund`, FundMember grant/revoke including the duplicate-grant conflict, contributor create (including the duplicate-displayName conflict), the `isActive`-toggle-vs-soft-delete distinction, and an audit row on create. Runs against Testcontainers Postgres via `tests/integration/helpers.ts`'s new `createExtendedTestClient()` (the plain `createTestClient()` plus the soft-delete extension, cast back to `PrismaClient` the same way `lib/db.ts#db` is, needed because `lib/funds/contributors.ts#listContributors` relies on that extension's automatic `deletedAt: null` filtering). `tests/e2e/funds.spec.ts`: a signed-out visitor hitting `/funds/new` is redirected to `/login?next=...`. The full "admin creates a fund and a contributor end to end" flow from the original plan needs a live Neon branch to exercise (sign-in itself needs one; `lib/db.ts`'s Neon adapter can't reach a local or Testcontainers Postgres instance, confirmed in PR 3) and so isn't covered here, matching `tests/e2e/login.spec.ts`'s existing limitation.

**Docs:** `docs/DATA-MODEL.md` (the `description` column and the `isActive`/`deletedAt` note), `docs/api/openapi.yaml` (the `description` field).

**Requirement IDs:** FND-1 through FND-6.

## PR 5: Ledger

**Scope:** `Transaction` CRUD with `Idempotency-Key` support, optimistic concurrency (`version`/`If-Match`), soft delete + restore, the TXN-7 validation rules (future date via Zod, enforced again by the existing DB CHECK; overdraft via an explicit balance check), the ledger table UI (filter, running balance; sort and pagination are supported by the service and API but the UI only exposes a date-range and contributor filter for now), quick-add with the "100k"/"1.5m" shortcut parser.

**Files touched:** `lib/schemas/transaction.ts` (new; a `superRefine` mirroring the `transaction_type_shape` CHECK constraint so a bad shape is a 400, not a raw constraint-violation 500); `lib/funds/transactions.ts` (new service layer, same `db`/`session`-as-parameters shape as PR 4's `lib/funds/*`); `lib/http/idempotency.ts` (new: `hashRequestBody`, the 24h TTL); `lib/money.ts` (added `parseMoneyShortcut`); `app/api/v1/funds/[fundId]/transactions/*` (new route handlers); `app/(app)/funds/[fundId]/ledger/*` (new page, quick-add form, server actions).

Idempotency-Key handling: an upfront `db.idempotencyKey.findUnique` (outside any transaction) replays a sequential repeat of the same key+body, or 409s a repeat with a different body; a concurrent race (two requests with the same key committing at once) is caught by the `IdempotencyKey` table's own primary key rejecting the second insert, which rolls back that whole `$transaction` (including its `Transaction` insert), after which the loser re-fetches and returns the winner's already-committed response — so a replay, sequential or concurrent, always produces exactly one `Transaction` row. The overdraft check (TXN-7) takes a `SELECT ... FOR UPDATE` row lock on the `Fund` row first (a raw query, needing an explicit `::uuid` cast on the parameter or Postgres rejects it as `uuid = text`), then sums the fund's own existing transactions for its current balance; it reruns on update as well as create, since an edit can just as easily push a withdrawal above the available balance, but not on delete or restore, which only ever move the balance back toward where it was.

The ledger's running-balance column is computed over every non-deleted transaction in the fund, in chronological order, once, before any filter is applied, since a filter narrows which rows are shown without changing the balance each row actually had (like a bank statement). Fine at a single fund's real volume; the 10,000-row performance budget in `docs/PRD.md` is for PR 6's analytics query, not this page.

**Deviations from the original plan:** the ledger table is a plain HTML `<table>`, not TanStack Table (not yet a dependency; added if a later PR's UI genuinely needs client-side sorting/virtualization, which this page's filter-via-URL-params design doesn't). Quick-add only offers `OpeningBalance`/`Contribution`/`Interest`/`Withdrawal`/`Adjustment`; `EarmarkDeposit`/`EarmarkRelease` need an earmark picker that doesn't exist until PR 8 adds `Earmark` CRUD. The API and service layer fully support earmark transactions already (and are tested); only this UI's quick-add form defers them.

**Tests:** `tests/integration/transactions.test.ts` (10 tests): create with an audit row, sequential idempotency replay producing one row, a reused key with a different body rejected, the overdraft guard rejecting and then (with `allowOverdraft`) allowing a withdrawal, update with a matching vs. a stale version (409), soft delete excluding a transaction from the ledger then restore bringing it back (404 restoring something never deleted), and the running-balance computation across Contribution/Interest/Withdrawal/Adjustment and confirming EarmarkDeposit doesn't move it. `tests/unit/money.test.ts` (13 tests, new): `parseMoneyInput`, `parseMoneyShortcut` ("100k", "1.5m", case and spacing), `formatKobo`, the kobo JSON round-trip. `tests/e2e/funds.spec.ts`: a signed-out visitor hitting a fund's ledger is redirected to login (the full "create a transaction, see it in the ledger" flow needs a live Neon branch, as established in PR 3).

**Docs:** none beyond this entry; `docs/FLOWS.md` §3–5 already matched what got built, down to the `FOR UPDATE` lock and the transaction boundaries.

**Requirement IDs:** TXN-1 through TXN-5, TXN-7.

## PR 6: Analytics

**Scope:** `GET /funds/{id}/analytics`, the dashboard UI (KPI row, contributor table, insights strip, and CH-1 through CH-7's underlying data), the home page's per-fund balance/last-activity summary.

**Files touched:** `lib/analytics/types.ts`, `lib/analytics/compute.ts` (new: a pure, synchronous, unit-testable-without-a-database function), `lib/analytics/query.ts` (new: the database fetch + call into `compute.ts`), `lib/analytics/summary.ts` (new: the home page's lightweight per-fund figure), `lib/schemas/analytics.ts`, `app/api/v1/funds/[fundId]/analytics/route.ts`, `app/(app)/funds/[fundId]/page.tsx` (rewritten as the dashboard), `app/page.tsx` (home page balance/last-activity), `prisma/seed.ts` (its two fund-seeding functions now take `db` as a parameter and are exported, so `tests/integration/analytics.test.ts` can run the exact same fixtures against the test database instead of duplicating them).

**Deviation from the original plan:** `docs/DATA-MODEL.md` §8 (Phase 1) described one `$queryRaw` built from nine SQL CTEs. What's actually built instead: a handful of plain Prisma `findMany`/`aggregate` calls (one per table, no raw SQL), all inside one `$transaction` at `RepeatableRead` isolation, feeding a pure TypeScript function that does the aggregation. This still gives the documented guarantee, a single consistent snapshot that the KPI row, every chart, and the contributor table are all computed from, but via Postgres's own transaction isolation rather than by construction of one query; it's dramatically simpler to write correctly and to unit-test, and comfortably meets the performance budget (see below) at the 10,000-row volume that was the actual reason CTEs were suggested in the first place. `docs/DATA-MODEL.md` §8 has been rewritten to describe this.

The dashboard renders CH-1 through CH-7's data as plain HTML tables rather than Apache ECharts visuals (not yet a dependency; the data every chart needs is in the API response either way, so wiring in real charts later doesn't change the backend). Given that, there is no separate "view as table" toggle: the table is the only view. The analytics query's `contributorId` filter scopes the contributor table, `paymentSizes`, and the monthly series to one contributor; the KPI row stays fund-wide, matching how a drill-down naturally reads.

**A real bug caught by the performance test:** the first version of the monthly-contributions computation re-filtered each contributor's full contribution list once per month in the window (`contributors x months x their-rows`), recomputing a date-to-string conversion inside the hot loop; at 10,000 rows this measured ~280ms on its own, over budget on its own before the database round trip was even counted. Fixed by building a `contributor -> month -> sum` map in one pass first; the same computation then measured ~36ms. `tests/integration/analytics-perf.test.ts` (generated fixture data, not the two small demo funds, which never reach that volume) keeps this from regressing silently.

**Tests:** `tests/integration/analytics.test.ts` (3 tests): the exact seeded Axa numbers (contributed 3,601k, interest 74k, core pot 3,675k, the rent earmark's 375k balance, the reconciliation-difference insight), the exact seeded Providus closing balance (₦28,980) and its category/obligation figures, and the `contributorId` scoping behavior. `tests/integration/analytics-perf.test.ts`: ~10,000 generated rows, asserting under 300ms. `tests/e2e/funds.spec.ts`: a signed-out visitor hitting a fund's dashboard is redirected to login (as established in PR 3, the full rendered-dashboard flow needs a live Neon branch).

**Docs:** `docs/DATA-MODEL.md` §8 rewritten to describe the `$transaction` + TypeScript-aggregation design in place of the original CTE sketch.

**Requirement IDs:** the dashboard spec in `docs/PRD.md` §8 in full (not individually ID'd), RPT groundwork (the analytics response is what RPT-1's CSV export will reuse in PR 9).

## PR 7: Users, roles, activity log

**Scope:** `GET,POST /users` and `PATCH /users/{id}` (create with a temporary password, promote, demote, deactivate, reactivate, last-admin guard), `/admin/users` UI; `GET /audit-logs` and the `/admin/activity` log page with filters; a per-transaction history tab reusing the same list scoped to one entity.

**Files touched:** `lib/schemas/user.ts`, `lib/users/users.ts`, `app/api/v1/users/route.ts`, `app/api/v1/users/[userId]/route.ts`, `app/(app)/admin/users/*`, `lib/schemas/audit-log.ts`, `lib/audit/query.ts`, `app/api/v1/audit-logs/route.ts`, `app/(app)/admin/activity/page.tsx`, `app/(app)/funds/[fundId]/ledger/[transactionId]/history/page.tsx` (new), `app/(app)/funds/[fundId]/ledger/ledger-table.tsx` (added a "History" link per row), `app/page.tsx` (nav links to the new admin pages).

**The last-admin guard, as actually built:** `docs/PRD.md` section 5 says "the last active admin cannot demote or deactivate themselves." Read literally, that would still let one admin deactivate a *different* admin down to zero, which defeats the guard's own stated purpose ("stops a fund from being accidentally locked with no admin"). `updateUser` in `lib/users/users.ts` instead blocks any change, by anyone, that would bring the active-admin count to zero, checked by counting active admins excluding the one being changed.

**A design choice that's also a security property:** `createUser`/`updateUser` never let a password hash reach an `AuditLog` row, even hashed; a `scrubPassword` helper strips it from both the before and after snapshot before `recordAudit` is called.

**Tests:** `tests/integration/users.test.ts` (7 tests): create with `mustChangePassword` set and the hash absent from its own audit row, duplicate email rejected, creation by a non-admin rejected, demoting or deactivating the only admin rejected, demoting an admin allowed once a second admin exists, promote + list. `tests/integration/audit-logs.test.ts` (2 tests): an admin sees every actor's rows; a viewer only ever sees their own, even when they explicitly ask for another user's `actorUserId` in the filter. `tests/e2e`: signed-out redirects for `/admin/users` and `/admin/activity`, matching the established pattern.

**Requirement IDs:** AUTH-4, AUTH-5, LOG-2, LOG-4.

## PR 8: Earmarks, obligations, reconciliation

**Scope:** `Earmark` CRUD and page (EAR-1/EAR-2), close-requires-zero-balance (EAR-3); `Obligation` CRUD, settlement (OBL-1/OBL-2), net position (OBL-3); `Reconciliation` (RPT-3). CH-6 and CH-7 were already built in PR 6 (they only needed earmark/category data that already existed by then); this PR's own addition to analytics is fixing the KPI row's and the contributor table's open-obligation figures to subtract what's already been settled.

**Files touched:** `lib/schemas/earmark.ts`, `lib/schemas/obligation.ts`, `lib/schemas/reconciliation.ts`, `lib/funds/earmarks.ts`, `lib/funds/obligations.ts`, `lib/funds/reconciliations.ts`, `app/api/v1/funds/[fundId]/earmarks/*`, `app/api/v1/funds/[fundId]/obligations/*`, `app/api/v1/funds/[fundId]/reconciliations/*`, `app/(app)/funds/[fundId]/earmarks/`, `.../obligations/`, `.../reconciliation/`, `lib/http/errors.ts` (added `ValidationError`, a 400 for a business rule Zod's shape validation can't express), `lib/analytics/types.ts` and `compute.ts` (obligation `settledAmount`).

**A real bug this PR's own data exposed:** before `ObligationSettlement` existed, "open obligations" in the analytics KPI row and the contributor table's owes/owed columns used an obligation's full `amount` for anything not `Settled`. Once partial settlement is possible, that's wrong: a `PartiallySettled` obligation has *some* of its amount already paid off, so the open balance should be `amount - settledAmount`, not the full amount. Fixed in `lib/analytics/compute.ts` (a `remaining()` helper) and `lib/analytics/query.ts` (fetches each obligation's settlements and sums them).

**OBL-3's "across funds," as actually built:** the per-fund net position (`lib/funds/obligations.ts#netPositionByContributor`) is a straightforward per-contributor sum of unsettled obligations within one fund. A true cross-fund rollup needs a stable identity for "the same person" across funds, which only exists for a contributor linked to a user account (`Contributor.userId`), and even then, summing a signed-in user's own linked contributor rows across every fund they can see was judged more complexity than the spec's "track who owes whom inside a fund" goal (section 4.1) calls for in v1. Left undone; noted here rather than silently dropped.

**EAR-3, as actually built:** `closeEarmark` recomputes the earmark's deposit-minus-release balance itself from the ledger before closing, the same way `assertNoOverdraft` (PR 5) never trusts a client-supplied balance.

**RPT-3, as actually built:** `createReconciliation` computes the fund's **core pot** as of the given date, not core-plus-earmarks. This matches the one reconciliation `prisma/seed.ts` already seeds for Axa (statement 3,680k vs. computed 3,675k, both core-pot figures); see `docs/PRD.md` section 10's open question 2 for the reasoning.

**Tests:** `tests/integration/earmarks.test.ts` (4 tests): create, reject non-admin, reject closing with a non-zero balance, allow closing once deposits and releases net to zero. `tests/integration/obligations.test.ts` (5 tests): create, reject debtor === creditor, partial settlement moving status Open → PartiallySettled → Settled, reject over-settlement, and net position computed from the *remaining* balance. `tests/integration/reconciliations.test.ts` (2 tests): computed balance matches a known ledger, and only transactions up to the given date count. `tests/e2e`: signed-out redirects for the three new pages.

**Docs:** `docs/PRD.md` section 10's open question 2 revisited (resolved as "on top of," matching what's seeded, with an honest caveat that this isn't verified against a real bank statement); `docs/DATA-MODEL.md` section 8 updated for the obligation `settledAmount` fix.

**Requirement IDs:** EAR-1 through EAR-3, OBL-1 through OBL-3, RPT-3.

## PR 9: Import, export, receipts

**Scope:** CSV import with dry run (`docs/FLOWS.md` §6), CSV export (RPT-1) reusing the same filters and the same `listTransactions` call as the ledger list, Vercel Blob receipt upload/download wired into the ledger.

**Files touched:** `lib/csv.ts` (new: a minimal RFC 4180 reader/writer), `lib/funds/import.ts`, `lib/funds/export.ts`, `lib/blob.ts`, `lib/funds/transactions.ts` (`setTransactionReceipt`), `app/api/v1/funds/[fundId]/transactions/import/route.ts`, `.../export/route.ts`, `.../[transactionId]/receipt/route.ts`, `app/(app)/funds/[fundId]/ledger/import-panel.tsx` (new), `ledger-table.tsx` (a Receipt column with upload/view).

**Why a hand-written CSV reader/writer, not a dependency:** a plain `line.split(",")` breaks the moment a note or reason contains a comma, and this is genuinely little code to get right once (quoted fields, embedded commas/newlines, escaped `""`), covered by 10 unit tests (`tests/unit/csv.test.ts`) including a round-trip test.

**CSV import, as actually built:** every row goes through the exact same `CreateTransactionSchema` a normal `POST` uses, after resolving a `contributorName` column against the fund's contributors and parsing `amount` with the same `parseMoneyShortcut` the quick-add form uses ("100k" means ₦100,000, not 100,000 kobo - consistent with every other money input in the app, never raw kobo in a human-facing CSV). Duplicate detection (fund + contributor + amount + date) checks both the existing ledger and earlier rows in the same file. `commitImport` re-parses from the raw CSV text rather than trusting a client-supplied preview back, so a dry run can never go stale by the time it's committed; it writes only a row marked `ok` and not a duplicate, each through the real `createTransaction` (same overdraft and audit guarantees as a normal API call).

**Receipts, as actually built:** "private" turned out not to be a `@vercel/blob` access flag (`put()` only offers `access: "public"` at the storage layer) - privacy here comes from the application layer instead: a `Transaction.attachmentKey` stores only the blob's pathname, and the real Blob URL is never given to the browser. Upload and download both go through our own authenticated route handler (`requireAdmin`/`requireUser` + `assertFundAccess`, same as everywhere else), which talks to Blob server-side with `BLOB_READ_WRITE_TOKEN` and streams the file through. Re-uploading a receipt deletes the old blob first.

**A real test-isolation bug this PR's new test files exposed:** `tests/integration/analytics-perf.test.ts` created its fixture admin with a hardcoded email and only cleaned up in `afterAll`, implicitly depending on being the first integration test file Vitest happens to run. Adding `tests/integration/import-export.test.ts` and `tests/integration/receipts.test.ts` (which, like every other integration test file, truncate at the *start* of their own tests) changed that implicit ordering enough to produce a real, reproducible unique-constraint failure. Fixed by giving `analytics-perf.test.ts` the same self-contained `truncateAll()` at the start of its own test that every other file already has, rather than relying on run order.

**Tests:** `tests/unit/csv.test.ts` (10 tests). `tests/integration/import-export.test.ts` (4 tests): dry-run preview reports row-level errors and duplicates without writing anything; commit writes only `ok`, non-duplicate rows; a missing required column is rejected; an export's amount column, summed, matches `getAnalytics`'s `totalContributed` for the same fund (so the two can never silently disagree). `tests/integration/receipts.test.ts` (2 tests): the key-naming helper, and that setting/clearing `attachmentKey` is itself audited. No automated test exercises the real Vercel Blob network calls (`put`/`head`/`del`) themselves; that needs a real `BLOB_READ_WRITE_TOKEN` against an actual deployment, consistent with PR 3's note about login needing a real Neon branch.

**Docs:** none needed; `docs/DEPLOYMENT.md` already documented `BLOB_READ_WRITE_TOKEN` in Phase 1.

**Requirement IDs:** TXN-6, RPT-1.

## PR 10: Polish

**Scope:** daily cron cleanup job (`/api/cron/cleanup`, expiring idempotency keys and old sign-in attempts) plus its `vercel.json` schedule; weekly backup GitHub Actions workflow; an accessibility and empty-state audit; automatic dark mode; a final pass over every doc for accuracy against the shipped code.

**Files touched:** `lib/cron/cleanup.ts` (new), `app/api/cron/cleanup/route.ts` (new), `vercel.json` (added the `crons` block), `.github/workflows/backup.yml` (new), `app/globals.css` (dark mode).

**Cron cleanup, as built:** the logic lives in `lib/cron/cleanup.ts#runCleanup(db, now)`, a plain function taking the client and clock as parameters (same testable-service pattern as every other `lib/*` module in this project), so the integration test doesn't need a running Vercel Function. The route is a thin wrapper: check `Authorization: Bearer <CRON_SECRET>`, 401 on mismatch, otherwise call `runCleanup` and log the counts. `IdempotencyKey` rows are pruned past their own stored `expiresAt`; `SignInAttempt` rows have no stored expiry, so anything older than a day is pruned - the rate limiter itself (`lib/auth/rate-limit.ts`) never looks back further than 60 seconds, so nothing that old is ever still relevant to a live check.

**A real test-isolation bug this PR's new test file exposed (the same shape as PR 9's):** `tests/integration/analytics-perf.test.ts` already had this fixed in PR 9; no new instance here, since `tests/integration/cron-cleanup.test.ts` follows the same "truncate at the start of each test" convention from the start.

**Accessibility and empty states:** audited against `docs/SECURITY.md` and `docs/UI.md`'s empty-state list; every list-rendering component already null-checked for an empty state and every interactive element already kept a visible `focus-visible` ring (grepped for `outline-none` without a paired `focus-visible:ring` and found none) from the shadcn/ui primitives set up in PR 1, so no code changes were needed there. The "view chart as table" requirement (`docs/PRD.md`'s dashboard spec) doesn't apply: PR 6 built the dashboard as data tables directly rather than as charts rendered from `echarts-for-react`, a deviation from the original stack table already noted when PR 6 shipped - there is no chart to toggle away from.

**Dark mode:** no toggle control; `app/globals.css` already had `.dark`-class CSS variables from the PR 1 shadcn/ui setup but nothing ever applied the class. Simplest option that satisfies the requirement: a `@media (prefers-color-scheme: dark)` block applies the same values to `:root` automatically, following the OS setting with no JS and no persisted preference, rather than building a switch. `.dark` itself is left in place for a possible future manual override.

**Tests:** `tests/unit/cron-cleanup-auth.test.ts` (2 tests): rejects a request with no `Authorization` header, and one with the wrong secret. `tests/integration/cron-cleanup.test.ts` (2 tests): deletes expired `IdempotencyKey` rows and leaves unexpired ones; deletes `SignInAttempt` rows older than a day and leaves recent ones.

**Docs:** `docs/DEPLOYMENT.md` §6 names the actual workflow file, its schedule, and the `DATABASE_BACKUP_URL` GitHub secret it needs (a Neon read-only role, not `naego_app`, so a compromised Actions run can't write). Every other doc re-read against the shipped code; no further corrections needed beyond what each PR already updated as it shipped. `docs/RUNBOOK.md`'s backup-drill table still has no real entry, since actually running the drill needs a live Neon project and a populated `DATABASE_BACKUP_URL` secret, neither of which exist in this sandbox; the table is ready for whoever runs the first real drill to fill in.

**Requirement IDs:** TXN-8 stays explicitly out of scope (P2); everything else non-functional from `docs/PRD.md` §9 that hadn't already landed incidentally in earlier PRs.
