# Naego: Deployment

Naego deploys as one Next.js app on Vercel, with Neon PostgreSQL (via the Vercel Marketplace integration) and Vercel Blob for receipts. This document covers environments, setup steps, environment variables, the cron job, backups, and the cost envelope on free tiers.

**Last updated:** 2026-12-11

## 1. Environments

| Environment | Where | Database | Notes |
| --- | --- | --- | --- |
| Local | Developer's machine, `pnpm dev` | A personal Neon branch (free tier) | `.env.local`, never production credentials |
| Preview | Vercel preview deployment per pull request | An ephemeral Neon branch, created from production by the Neon Vercel integration, deleted when the PR closes | Lets a reviewer click through a real, isolated database |
| Production | Vercel production deployment, `main` branch | Neon production branch | Deploys only after CI is green on `main` |

## 2. Vercel + Neon Marketplace setup

1. Create the Vercel project from the GitHub repository (Vercel Git integration): every push to a PR branch gets a preview URL, every push to `main` redeploys production.
2. From the Vercel project's Storage tab, add **Neon** from the Marketplace. This provisions a Neon project linked to the Vercel project and injects `DATABASE_URL` (pooled, for runtime) and a direct connection string (for migrations) as environment variables automatically.
3. Enable the Neon integration's "Create a branch for each preview deployment" option, so PRs get an isolated database without a manual step.
4. From the Vercel project's Storage tab, add **Vercel Blob**, private by default. This injects `BLOB_READ_WRITE_TOKEN`.
5. Add the remaining environment variables (below) in Vercel's project settings, for Production and Preview separately where values differ (e.g. `ADMIN_EMAIL`).
6. Set the build command to `prisma migrate deploy && next build` (see §4), and the install command to `pnpm install`.
7. After the first successful deploy (so the tables exist), run `psql "$DATABASE_URL_UNPOOLED" -f prisma/grants.sql` once to create the `naego_app`/`naego_migrator` roles and their grants (`docs/DATA-MODEL.md` §6). Then set a password for `naego_app` and rebuild `DATABASE_URL` (the pooled one) to connect as that role instead of Neon's default owner role, so the running app genuinely can't do more than `naego_app` is granted; see `docs/RUNBOOK.md`. Re-run `grants.sql` (it's idempotent) after any migration that adds a new table, so that table gets the same narrow treatment as the others.
8. Add Vercel Cron via `vercel.json` (see §5); no separate setup step is needed beyond committing that file.

## 3. Environment variables

| Variable | Required in | Example | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | all | `postgres://...-pooler.neon.tech/...` | pooled, runtime queries |
| `DATABASE_URL_UNPOOLED` | all | `postgres://...neon.tech/...` | direct, migrations only |
| `JWT_SECRET` | all | random 32+ byte value | sign/verify access and refresh tokens |
| `ADMIN_EMAIL` | first deploy / seed | `admin@example.com` | seeds the first admin user |
| `ADMIN_PASSWORD` | first deploy / seed | (temporary, strong) | changed on first sign-in (`mustChangePassword`) |
| `CRON_SECRET` | all | random value | checked against Vercel Cron's request |
| `BLOB_READ_WRITE_TOKEN` | all | set by the Blob integration | |
| `SEED_RENT_EARMARK` | local/seed only | `true` | seed data flag, see `docs/DATA-MODEL.md` §9 |
| `NODE_ENV` | set by Vercel | `production` | |

## 4. Migrations in the build

The Vercel build command is:

```
prisma migrate deploy && next build
```

`prisma migrate deploy` applies any pending migration using `DATABASE_URL_UNPOOLED`, before `next build` compiles the app. This means a schema change and the code that depends on it always ship together, and a build fails loudly if a migration fails, instead of shipping code against a database that hasn't caught up.

## 5. Cron

```json
{
  "crons": [
    { "path": "/api/cron/cleanup", "schedule": "0 2 * * *" }
  ]
}
```

Vercel Cron on the Hobby plan runs **at most once a day**, which is why cleanup (expiring `IdempotencyKey` rows past 24h, pruning old `SignInAttempt` rows) is batched into a single daily job rather than something more frequent. The handler checks the `Authorization` header against `CRON_SECRET` and rejects any other caller with 401.

## 6. Backups and restore drill

- Neon's point-in-time restore window (7 days on the free tier) covers accidental data loss within that window; restoring creates a new branch at the chosen time, which is then promoted.
- A weekly GitHub Actions workflow (`.github/workflows/backup.yml`, Sundays 04:00 UTC, plus manual `workflow_dispatch`) runs `pg_dump` against the production database and uploads the dump as a workflow artifact, kept for 14 days, as a second, longer-lived copy outside Neon itself. Requires a GitHub repository secret `DATABASE_BACKUP_URL`: Neon's own read-only role's connection string (create a read-only role in Neon's console rather than reusing `naego_app`, so a compromised Actions run can't write).
- **Restore drill** (run this after setting up backups, and periodically after): restore the latest `pg_dump` artifact into a scratch Neon branch, run `pnpm db:migrate` against it to confirm the dump is on a schema migrations can still apply to, and spot-check a fund's computed balance against a known value. Document the result in `docs/RUNBOOK.md`'s "restore from backup" entry each time it's run.

## 7. Cost on free tiers

| Resource | Free tier limit | Naego's usage |
| --- | --- | --- |
| Vercel Hobby | 100 GB-hours of function execution/month, cron once/day | Low-traffic app for a handful of users; well within limits |
| Neon Free | 0.5 GB storage, 1 compute unit, branches auto-suspend when idle | A few thousand ledger rows is well under 0.5 GB; auto-suspend means a cold start of a second or two after idle, acceptable for this use case |
| Vercel Blob | 1 GB storage, 10 GB bandwidth/month (approximate, check current Vercel pricing) | Receipt images/PDFs for a modest number of transactions |

If usage grows past these limits (more funds, more users, more receipts), the first upgrade to consider is Neon's paid tier for more storage and to avoid auto-suspend latency; the app code does not change either way.
