# Naego

Naego is a web app for tracking money several people pay into one shared account. It keeps one auditable ledger per fund, separates the core pot from money that's already earmarked (like rent parked in the account), tracks who owes whom, and turns all of it into a dashboard: balance, contribution share, trends, interest, and outstanding debts, computed straight from the ledger so it can never disagree with it.

**Last updated:** 2026-12-11

> **Screenshot placeholder:** a dashboard screenshot goes here once the UI exists (after Phase 2 PR 6). See `docs/UI.md` §3 for a text wireframe in the meantime.

## Status

Phase 1 (documentation and plan) is complete. Phase 2 (implementation) has not started yet; see `docs/PLAN.md` for the PR-by-PR order.

## Quick start

Once Phase 2 PR 1 (the skeleton) lands, this will work:

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Requires a Neon PostgreSQL branch (see `docs/DEPLOYMENT.md`) and the environment variables below in `.env.local`.

## Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Run the app locally |
| `pnpm build` | Production build (`prisma migrate deploy && next build` in CI/Vercel) |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:integration` | Integration tests against a Testcontainers Postgres |
| `pnpm test:e2e` | Playwright end-to-end tests |
| `pnpm db:migrate` | Apply Prisma migrations locally |
| `pnpm db:seed` | Run `prisma/seed.ts` |

## Environment variables

See `docs/DEPLOYMENT.md` §3 for the full table. The essentials for local development:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled Neon connection string, runtime |
| `DATABASE_URL_UNPOOLED` | Direct Neon connection string, migrations |
| `JWT_SECRET` | Signs access/refresh tokens |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seeds the first admin user |
| `CRON_SECRET` | Protects `/api/cron/cleanup` |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob, set automatically by the integration |

## Documentation

| Doc | Covers |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | Product requirements, roles, domain rules, requirement IDs, open questions |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System context, runtime topology, deployment topology, module map, cross-cutting concerns |
| [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) | ER diagram, per-table reference, constraints, roles/grants, formulas, the analytics query |
| [`docs/API.md`](docs/API.md) + [`docs/api/openapi.yaml`](docs/api/openapi.yaml) | API conventions, every endpoint, the OpenAPI contract |
| [`docs/FLOWS.md`](docs/FLOWS.md) | Sequence diagrams for every flow that matters, plus state diagrams |
| [`docs/UI.md`](docs/UI.md) | Sitemap, screen list, dashboard wireframe, empty/error states |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model, ASVS checklist, secrets, cookies, accessibility |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Environments, Vercel + Neon setup, env vars, cron, backups, free-tier cost |
| [`docs/TESTING.md`](docs/TESTING.md) | Test pyramid, Testcontainers, seed fixtures, acceptance checks |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | Common operational tasks |
| [`docs/adr/`](docs/adr/) | Architecture decision records |
| [`docs/PLAN.md`](docs/PLAN.md) | The PR-by-PR implementation plan |
