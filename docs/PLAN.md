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

**Scope:** `Fund` and `Contributor` CRUD (handlers + server actions + UI), archive, `FundMember` grants, fund settings (`settings` jsonb), home page listing visible funds, `/funds/:id/settings` page.

**Files touched:** `app/api/v1/funds/*`, `app/(app)/funds/[fundId]/settings/`, `app/(app)/page.tsx` (home), `lib/schemas/fund.ts`, `lib/schemas/contributor.ts`.

**Tests:** integration tests for fund CRUD + archive + `If-Match` concurrency; FundMember grant/revoke; a Viewer with no membership gets 403 on a fund they don't belong to. Playwright: admin creates a fund and a contributor end to end.

**Docs:** none expected beyond what PR 1–2 already cover, unless the real `settings` shape differs from the draft in `docs/DATA-MODEL.md`.

**Requirement IDs:** FND-1 through FND-6.

## PR 5: Ledger

**Scope:** `Transaction` CRUD with `Idempotency-Key` support, optimistic concurrency (`version`/`If-Match`), soft delete + restore, the TXN-7 validation rules (future date, overdraft), the ledger table UI (filter, sort, paginate, running balance), quick-add with the "100k" parser.

**Files touched:** `app/api/v1/funds/[fundId]/transactions/*`, `app/(app)/funds/[fundId]/ledger/`, `lib/schemas/transaction.ts`, `lib/money.ts`, `lib/http/withIdempotency.ts`.

**Tests:** integration tests for the full `docs/FLOWS.md` §3–5 sequences (create with idempotency replay, edit with a stale version returning 409, soft delete then restore); unit tests for `lib/money.ts` including the "100k" shortcut; Playwright: create a transaction and see it in the ledger with the correct running balance.

**Docs:** none expected beyond confirming `docs/FLOWS.md` matches.

**Requirement IDs:** TXN-1 through TXN-5, TXN-7.

## PR 6: Analytics

**Scope:** the analytics `$queryRaw` and its CTEs (`docs/DATA-MODEL.md` §8), `GET /funds/{id}/analytics`, the dashboard UI (KPI row, CH-1 through CH-5, contributor table, insights strip), the home page's per-fund balance/last-activity summary.

**Files touched:** `lib/analytics/*`, `app/api/v1/funds/[fundId]/analytics/*`, `app/(app)/funds/[fundId]/page.tsx` (dashboard), `components/charts/*`.

**Tests:** integration tests against the seeded funds asserting the exact KPI numbers from `docs/PRD.md` §10 / the acceptance checks in `docs/TESTING.md` §4 (Axa's 3,601k/74k/3,675k/5k; Providus's 28,980 closing balance); a performance test asserting the analytics query stays under budget at a seeded volume approximating 10,000 rows (generated fixture data, not the two small demo funds, since those alone won't reach that volume). Playwright: dashboard renders the KPI row and at least one chart's "view as table" toggle.

**Docs:** none expected; this PR is where the acceptance checks in `docs/TESTING.md` actually start passing for real, rather than being aspirational.

**Requirement IDs:** the dashboard spec in `docs/PRD.md` §8 in full (not individually ID'd), RPT groundwork (the analytics response is what RPT-1's CSV export will reuse in PR 9).

## PR 7: Users, roles, activity log

**Scope:** `/admin/users` (create, promote, demote, deactivate, last-admin guard), `/admin/activity` log page with filters, a per-transaction history tab reusing the same list scoped to one entity.

**Files touched:** `app/api/v1/users/*`, `app/(app)/admin/users/`, `app/api/v1/audit-logs/*`, `app/(app)/admin/activity/`.

**Tests:** integration test for the last-admin guard (attempt to demote/deactivate the only remaining admin, expect 409 or 400); integration test that a Viewer's `GET /audit-logs` only returns their own actions, while an Admin's returns everyone's.

**Docs:** none expected.

**Requirement IDs:** AUTH-5, LOG-2, LOG-4.

## PR 8: Earmarks, obligations, reconciliation

**Scope:** `Earmark` CRUD and page (EAR-1/EAR-2), close-requires-zero-balance (EAR-3), CH-6; `Obligation` CRUD, settlement (OBL-1/OBL-2), net position (OBL-3); `Reconciliation` (RPT-3); CH-7 (spending by category) for SharedWallet funds.

**Files touched:** `app/api/v1/funds/[fundId]/earmarks/*`, `app/api/v1/funds/[fundId]/obligations/*`, `app/api/v1/funds/[fundId]/reconciliations/*`, corresponding `app/(app)/funds/[fundId]/earmarks/`, `.../obligations/`, `lib/analytics/` extended for CH-6/CH-7.

**Tests:** integration tests for `docs/FLOWS.md` §8–9 (reconciliation snapshot, settlement against the remaining balance, over-settlement rejected); EAR-3's zero-balance guard. This PR is also where the `SEED_RENT_EARMARK`-flagged seed data (Axa's "Usha's rent" earmark and its obligation) becomes visible in the UI for the first time; re-run the Axa acceptance numbers with the flag in each position to confirm which one the real statement matches, and record the answer in `docs/PRD.md` §10's open question 2.

**Docs:** `docs/PRD.md` §10 open questions 1, 2, 4 revisited with real numbers once this PR can display them; update from "open" to "resolved" if the answer becomes clear.

**Requirement IDs:** EAR-1 through EAR-3, OBL-1 through OBL-3, RPT-3.

## PR 9: Import, export, receipts

**Scope:** CSV import with dry run (`docs/FLOWS.md` §6), CSV export (RPT-1) reusing the same filters as the ledger list, Vercel Blob receipt upload/download wired into the transaction form.

**Files touched:** `app/api/v1/funds/[fundId]/transactions/import/*`, `.../export/*`, `lib/blob.ts` (or similar), ledger UI updated with an upload control and a receipt viewer.

**Tests:** integration tests for dry-run vs. commit (duplicate detection, row-level errors, that a committed import only writes rows marked `ok`); a test that an export's CSV, summed, matches the analytics endpoint's `totalContributed` for the same filters (so the two can never silently disagree).

**Docs:** none expected.

**Requirement IDs:** TXN-6, RPT-1.

## PR 10: Polish

**Scope:** accessibility pass against `docs/SECURITY.md` §6 and `docs/UI.md` §5 (chart-as-table toggles, focus states, contrast check); dark mode; empty/error states from `docs/UI.md` §4; the daily cron cleanup job (`/api/cron/cleanup`, expiring idempotency keys and old sign-in attempts); the weekly backup GitHub Actions workflow (`docs/DEPLOYMENT.md` §6); a final pass over every doc for accuracy against the shipped code.

**Files touched:** `app/api/cron/cleanup/`, `.github/workflows/backup.yml`, scattered UI components for empty/error states and dark mode tokens.

**Tests:** a test that the cron handler rejects a request without the correct `CRON_SECRET`; a test that it actually deletes expired `IdempotencyKey`/old `SignInAttempt` rows and leaves unexpired ones.

**Docs:** every file in `docs/` gets a final read-through; `docs/RUNBOOK.md`'s backup-drill table gets its first real entry once the drill in `docs/DEPLOYMENT.md` §6 is run against this PR's new backup workflow.

**Requirement IDs:** TXN-8 is explicitly out of scope even here (P2); everything else non-functional from `docs/PRD.md` §9 that hadn't already landed incidentally in earlier PRs.
