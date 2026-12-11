# Naego: Architecture

Naego is one Next.js application deployed on Vercel. There is no separate backend service and nothing runs in a container in production. Pages, the REST API, server actions and the daily cron job are all Vercel Functions built from the same codebase. This document covers system context, runtime topology, deployment, the module map, and the concerns that cut across every feature (auth, audit, idempotency, errors, logging).

**Last updated:** 2026-12-11

## 1. System context

```mermaid
C4Context
  title Naego: system context

  Person(admin, "Admin", "Creates funds, enters transactions, manages users")
  Person(viewer, "Viewer", "Reads dashboards and ledgers for their funds")

  System(naego, "Naego", "Next.js app on Vercel: pages, API, server actions, cron")

  System_Ext(neon, "Neon PostgreSQL", "Ledger, users, audit log")
  System_Ext(blob, "Vercel Blob", "Private receipt files")
  System_Ext(github, "GitHub", "Source, CI, preview/production deploys via Vercel")

  Rel(admin, naego, "Uses, HTTPS")
  Rel(viewer, naego, "Uses, HTTPS")
  Rel(naego, neon, "Reads/writes, Prisma over pooled TCP")
  Rel(naego, blob, "Uploads/downloads receipts")
  Rel(github, naego, "Builds and deploys")
```

## 2. Container / runtime topology

```mermaid
flowchart TB
  subgraph Browser
    UI["React 19 client components<br/>(charts, tables, forms)"]
  end

  subgraph Vercel["Vercel (Edge Network + Functions)"]
    CDN["Static assets, cached pages"]
    Pages["App Router pages & layouts<br/>(server components)"]
    API["Route handlers<br/>app/api/v1/**"]
    Actions["Server actions<br/>(Naego's own forms)"]
    Cron["Cron function<br/>/api/cron/cleanup, once a day"]
  end

  subgraph Neon["Neon PostgreSQL"]
    Pooled["Pooled endpoint<br/>(runtime queries)"]
    Direct["Direct endpoint<br/>(migrations only)"]
  end

  Blob["Vercel Blob<br/>(private receipts)"]

  UI -->|fetch /api/v1/*| API
  UI -->|form submit| Actions
  Browser -->|navigation| CDN
  Browser -->|navigation| Pages

  API --> Pooled
  Actions --> Pooled
  Cron --> Pooled
  API --> Blob
  Actions --> Blob

  Pages -.->|first load, server-rendered| Pooled
```

All of "Pages", "API", "Actions" and "Cron" are the same Next.js build; the boxes separate them by role, not by deployment unit. Everything in the Vercel box is stateless between requests: all state lives in Neon or Blob.

## 3. Deployment topology

```mermaid
flowchart LR
  Dev["Developer push / PR"] --> GH["GitHub repo"]
  GH --> Actions["GitHub Actions<br/>lint, typecheck, unit + integration tests"]
  GH --> VercelGit["Vercel Git integration"]

  VercelGit -->|PR branch| Preview["Preview deployment"]
  VercelGit -->|main branch| Prod["Production deployment"]

  Preview --> NeonPreview["Neon branch<br/>(per-PR database branch)"]
  Prod --> NeonProd["Neon production branch"]

  Actions -.->|status check, must pass| VercelGit
```

- Every pull request gets its own Vercel preview URL and, via the Neon Vercel integration, its own ephemeral Neon database branch, created from production and torn down when the PR closes.
- Production deploys only from `main`, after CI is green.
- The Vercel build command runs `prisma migrate deploy && next build`, so schema migrations always land before the new code that depends on them (see `docs/DEPLOYMENT.md`).

## 4. Module / folder map

```
app/
  (auth)/login/            sign-in screen
  (auth)/account/change-password/  forced-on-first-login and voluntary password change
  (app)/                   signed-in area: home, funds, admin
  (app)/funds/[fundId]/    ledger, dashboard, earmarks, obligations, settings
  (app)/admin/             users, activity log
  api/v1/                  REST route handlers (one folder per resource)
  api/cron/cleanup/        daily job: expire idempotency keys, old sign-in attempts
lib/
  db.ts                    Prisma client: Neon adapter + soft-delete extension
  db/                       soft-delete-extension.ts, audit.ts (recordAudit, recordRawAudit), audit-context.ts
  auth/                    access-token.ts (Edge-safe), tokens.ts (adds node:crypto refresh-token helpers), password.ts, session.ts (requireAdmin, requireFundMember), rate-limit.ts, lockout.ts, cookie-names.ts
  schemas/                 Zod schemas, shared by forms and handlers
  analytics/               analytics SQL + response mapping
  money.ts                 kobo parse/format, "100k" shortcut parser
  http/                    handleError (Problem Details), withApiHandler (request id + audit context + error handling), withRequestId (health checks only), withIdempotency
components/                UI and chart components (shadcn/ui, ECharts wrappers)
prisma/                    schema.prisma, migrations, seed.ts
tests/                     unit, integration, e2e
docs/                      this documentation
middleware.ts              redirects signed-out users only; never authorizes
vercel.json                cron schedule
```

`middleware.ts` only decides "is there a valid session cookie at all" and redirects to `/login` if not. It never makes a role or fund-membership decision; that happens in `requireAdmin()` / `requireFundMember()` inside each handler and server action, close to the data it protects. This split keeps authorization logic in one place per resource instead of spread across routing config.

## 5. Cross-cutting concerns

### 5.1 Authentication and authorization

Custom JWT auth (`jose`), Argon2id password hashes (`@node-rs/argon2`), a rotating refresh token in an HttpOnly cookie. See `docs/SECURITY.md` and `docs/FLOWS.md` for the sign-in, refresh-rotation and lockout sequences, and ADR 0005 for why this is custom rather than Auth.js.

Every handler and server action starts with `requireAdmin()` or `requireFundMember(fundId)`, both in `lib/auth/session.ts`. These throw a typed error that `handleError` turns into a 401 or 403 Problem Details response. `mustChangePassword` is carried as a claim in the access token itself (not looked up from the database), so `middleware.ts` can redirect to `/account/change-password` without a database round trip on every navigation.

`lib/auth/tokens.ts` splits its Edge-compatible half (`signAccessToken`/`verifyAccessToken`, built only on `jose`) into `lib/auth/access-token.ts`, which `middleware.ts` imports directly; `tokens.ts` itself re-exports those and adds the refresh-token helpers, which need `node:crypto` and so cannot run on the Edge runtime. Importing the combined module from `middleware.ts` fails the build (a real webpack error hit while building this), which is why the split exists. The two cookie names are themselves split out again into `lib/auth/cookie-names.ts`, with no other imports, so `middleware.ts` does not have to pull in `session.ts`'s dependency on `lib/db.ts` (Prisma) just to read a constant.

Signing out (`POST /auth/logout`) revokes every refresh token the user currently holds, i.e. signs them out everywhere; v1 has no separate "this device only" logout.

### 5.2 Audit logging

`lib/db/audit.ts` exports `recordAudit(tx, ...)`. A route handler or server action calls it explicitly, passing the same `tx` handle it just wrote with, inside its own `prisma.$transaction(async (tx) => { ...; await recordAudit(tx, ...) })`, so the write and its audit row either both commit or neither does. A fully-automatic client extension was tried first and rejected after testing showed it could not guarantee that same-transaction behavior; see ADR 0006 and `docs/DATA-MODEL.md` §6.

### 5.3 Idempotency

`withIdempotency` (in `lib/http/`) wraps POST handlers that create resources. It reads the `Idempotency-Key` header, looks up `IdempotencyKey` for that key + user, and if found replays the stored response instead of re-running the handler. Otherwise it runs the handler, stores the response, and returns it. Keys expire after 24 hours (cleaned up by the daily cron job).

### 5.4 Errors

One `handleError` wrapper, used by every route handler, catches thrown errors and maps them to an RFC 7807 Problem Details JSON body: validation errors (Zod) to 400, auth errors to 401/403, not-found to 404, version conflicts to 409, everything else to 500 with the detail stripped in production.

### 5.5 Logging and observability

pino, JSON output. `withRequestId` (in `lib/http/`) generates or forwards a request id, attaches it to the pino child logger for that request, and includes it in every audit log row and error response, so a single request can be traced across logs, audit entries and error reports. `/api/v1/health/live` checks the process is up; `/api/v1/health/ready` additionally checks the database connection.

### 5.6 Money

All money is `BigInt` minor units (kobo). `lib/money.ts` is the only place that parses or formats it: parsing user input (including the "100k" shortcut), formatting for display, and converting to/from the string representation used in JSON (`BigInt` does not serialize natively). No other module does arithmetic on money as a JS `number`.
