# Naego: Testing

Naego's tests are organized as a pyramid: many fast unit tests, fewer integration tests against a real Postgres instance, and a handful of end-to-end tests that drive the browser. This document covers what each layer is responsible for, how Testcontainers is wired up, seed fixtures, and the acceptance checks from the product spec, turned into concrete tests.

**Last updated:** 2026-12-11

## 1. Test pyramid

```mermaid
flowchart TD
  E2E["End-to-end (Playwright)<br/>sign-in, create a transaction, see it on the dashboard"]
  Integration["Integration (Vitest + Testcontainers Postgres)<br/>route handlers, Prisma extensions, SQL analytics query, DB grants"]
  Unit["Unit (Vitest)<br/>lib/money.ts, Zod schemas, pure formula functions, insight text generation"]

  Unit --> Integration --> E2E
```

| Layer | Tool | What it covers | What it does not cover |
| --- | --- | --- | --- |
| Unit | Vitest | `lib/money.ts` (parse/format/"100k" shortcut), Zod schema edge cases, balance/share formula functions in isolation, insight-text generation | Anything that touches a real database or a real HTTP request |
| Integration | Vitest + Testcontainers PostgreSQL | Route handlers end to end against a real Postgres (migrations applied, seed fixtures loaded); the Prisma soft-delete extension and the `recordAudit()` helper; the analytics `$queryRaw`; the `naego_app` role's grants (e.g. that it cannot `UPDATE` `AuditLog`) | Browser rendering, visual layout |
| E2E | Playwright | The golden paths a user actually clicks through: sign in, create a transaction, see the dashboard update, hit a 403 as a viewer, see a 409 on a stale edit | Exhaustive business-rule edge cases (covered at the integration layer instead, where it's cheaper to set up) |

## 2. Testcontainers setup

Integration tests spin up a throwaway `postgres:16` container per test run (not per test, to keep runs fast), run `prisma migrate deploy` against it, then run the SQL in `prisma/grants.sql` to create the `naego_app` / `naego_migrator` roles with the real grants from `docs/DATA-MODEL.md` §6, so the tests exercise the same permission boundary production has, not a superuser connection. Each test file truncates the tables it touches in an `afterEach`, rather than recreating the container, to keep the suite fast.

This runs in CI (GitHub Actions has Docker available on its runners) and locally if the developer has Docker installed; `pnpm test:integration` skips with a clear message if Docker is unavailable, rather than failing confusingly.

`lib/db.ts`'s Neon adapter cannot reach this container (confirmed by hand while building PR 3: it speaks Neon's own WebSocket proxy protocol, not plain Postgres wire protocol, and fails with a network error against anything else), so integration tests use a plain, unadapted `PrismaClient` (`tests/integration/helpers.ts`'s `createTestClient()`) instead of importing `lib/db.ts`'s client. For auth, this means the tests call the same `lib/auth/*` and `lib/db/audit.ts` functions the route handlers call, with the same sequence of Prisma operations, rather than sending an HTTP request to `/api/v1/auth/*` itself; the route handlers' own HTTP plumbing (cookies, request parsing, status codes) is checked by hand against a real Neon branch instead, following this project's own design (`docs/README.md`'s quick start runs even local dev against Neon, never a local database).

`lib/funds/*` (PR 4 onward) takes its database client and the caller's session as explicit parameters instead of reaching for `lib/db.ts`'s singleton or calling `requireAdmin()`/`requireFundMember()` itself, specifically so it can be exercised this way: a test passes `tests/integration/helpers.ts`'s `createExtendedTestClient()` (the same plain client, with the soft-delete extension applied and cast back to `PrismaClient`, matching what `lib/db.ts`'s own `db` export does for the real app) and a hand-constructed `AccessTokenPayload`, with no `next/headers` cookie or live Next.js request involved at all. Use `createExtendedTestClient()` rather than `createTestClient()` whenever the code under test relies on soft delete's automatic `deletedAt: null` filtering; use the plain one when a test wants to see raw, unfiltered rows (as `tests/integration/soft-delete.test.ts` does, to test the extension itself).

## 3. Seed fixtures

`prisma/seed.ts` (the same script used for a real demo deploy) doubles as the integration test fixture: tests call it against the Testcontainers database to get the two seeded funds (Axa Mansard Savings, Providus Bank Savings) from `docs/PRD.md` §10 / the build spec's §7, with known, hand-checked totals. Using the same script for tests and demo data means a bug in the seed script is caught by tests immediately, instead of only being noticed when someone looks at the demo.

## 4. Acceptance checks

Each of these, from the product spec, is one or more automated tests:

| Check | Test |
| --- | --- |
| Seeded Axa dashboard shows total contributed 3,601k, interest 74k, core pot 3,675k, reconciliation difference 5k | Integration test: seed, call `GET /funds/{axaId}/analytics`, assert the KPI values |
| Seeded Providus closing balance is 28,980 | Integration test: seed, call analytics, assert `corePot` (Providus has no earmarks) equals 2,898,000 kobo |
| Editing a transaction with a stale version returns 409 | Integration test: update once, then attempt a second update with the original `If-Match` value |
| Replaying a POST with the same `Idempotency-Key` creates one row | Integration test: POST twice with the same key and body, assert one row in the database and identical response bodies |
| A viewer cannot read a fund they are not a member of | Integration test: create a viewer with no `FundMember` row, call `GET /funds/{id}` and `GET /funds/{id}/analytics`, assert 403 |
| Every write appears in the audit log with before/after JSON; the app role cannot UPDATE or DELETE audit rows | Integration test: perform a write, assert a matching `AuditLog` row; separately, attempt a raw `UPDATE "AuditLog" ...` as `naego_app` and assert Postgres raises a permission error |
| A reused refresh token revokes the chain | Integration test (`tests/integration/auth.test.ts`): build a two-link chain of RefreshToken rows exactly as `/auth/refresh` would, present the already-revoked first link, assert the whole chain ends up revoked and a `RefreshToken.reuseDetected` audit row is written |
| Fresh clone → `pnpm install && pnpm db:migrate && pnpm db:seed && pnpm dev` works against a Neon dev branch | CI workflow job, run on a schedule and on changes to `prisma/`, against a real (free tier) Neon branch created for this purpose |

## 5. Coverage

`pnpm test:coverage` enforces over 80% line coverage on `lib/` in CI; a PR that drops below the threshold fails the build. UI components are not held to this threshold directly, since their correctness is better caught by E2E tests than by coverage percentage.
