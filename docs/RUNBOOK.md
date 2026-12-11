# Naego: Runbook

Step-by-step instructions for the operational tasks an admin or maintainer of a live Naego deployment will actually need. Written for someone who has read `docs/DEPLOYMENT.md` but doesn't have the rest of the codebase memorized.

**Last updated:** 2026-12-11

## Create a user

1. Sign in as an Admin, go to `/admin/users`, "Create user".
2. Enter email, display name, role. Naego generates a temporary password and shows it once (it is not retrievable afterward).
3. Give the temporary password to the person out of band (not email, since there's no email integration in v1). They must change it on first sign-in (`mustChangePassword`).
4. If they should see a specific fund, add them from that fund's `/funds/:id/settings` page, or `/admin/users` if a bulk view is added later. See FND-4.

## Reset a password

There is no self-service reset (AUTH-7 is P2, not built in v1). To reset:

1. Sign in as an Admin, go to `/admin/users`, find the user, "Reset password".
2. This generates a new temporary password and sets `mustChangePassword = true`, exactly like creating a user.
3. Give the new temporary password to the person out of band.

## Reconcile a month

1. Get the real statement balance for the fund, as of a specific date, from the bank.
2. Go to `/funds/:id/settings` (or wherever RPT-3's entry point lives) and open "Reconciliation".
3. Enter the `asOfDate` and the statement balance. Naego computes the ledger's balance as of that date and shows the difference.
4. If the difference is nonzero, check for a missing or wrongly dated transaction before saving; if the difference is a known, accepted discrepancy (as with Axa's 5k), save it anyway with a note explaining it, so the dashboard's insight strip can surface it instead of hiding it.

## Restore a deleted transaction

1. Go to the fund's ledger. Deleted transactions are hidden by default.
2. Open the transaction's history (or a "show deleted" filter, if the ledger UI exposes one) and find the deleted row.
3. Use "Restore". This clears `deletedAt`/`deletedBy`/`deleteReason` and logs a `Transaction.restore` audit entry; it does not create a new transaction, so its original `createdAt` and id are preserved.
4. Double check it now appears correctly in the dashboard and ledger totals.

## Rotate secrets

- **`JWT_SECRET`**: rotating this invalidates every signed-in session immediately (every access and refresh token fails verification). Do this only when necessary (suspected leak), and warn users they'll need to sign in again. Set the new value in Vercel, redeploy.
- **`CRON_SECRET`**: rotate any time; update the value in Vercel. The next cron run picks it up. No user impact.
- **`DATABASE_URL` / `DATABASE_URL_UNPOOLED`**: only change these if rotating the Neon password itself (via the Neon dashboard or the Vercel Marketplace integration's own rotation flow); update both Vercel env vars together, since migrations use the unpooled one and runtime uses the pooled one.
- **`naego_app`'s own password** (set once, per `docs/DEPLOYMENT.md` §2 step 7, not a Vercel env var by that name): `ALTER ROLE naego_app WITH PASSWORD '<new password>';` against the database, then update `DATABASE_URL` in Vercel to that new password and redeploy. Rotate this if it's ever suspected to have leaked; it only grants what `prisma/grants.sql` grants (no access to `AuditLog` beyond insert/select), so a leak here is far less serious than a leak of the migrator credentials.
- **`ADMIN_PASSWORD`**: only used once, by the seed script, to create the first admin. After that, change the admin's password through the normal change-password flow, not by changing this env var (changing it after the fact has no effect on an existing user).

## Restore from backup

1. Identify the restore point: within Neon's point-in-time window (see `docs/DEPLOYMENT.md` §6), use Neon's own restore-to-branch feature instead of this flow, it's faster and exact to the second.
2. Outside that window, find the most recent weekly `pg_dump` GitHub Actions artifact (kept 14 days).
3. Create a new, empty Neon branch. Restore the dump into it with `pg_restore` (or `psql` if it's a plain-text dump).
4. Run `pnpm db:migrate` against that branch to confirm it's current with the schema (a dump taken before a later migration will need that migration applied).
5. Spot-check: pick a fund, call its analytics endpoint against this branch, and compare the computed balance to a value you know is right (e.g. from `docs/PRD.md` §10's seeded totals, if this is the demo data; otherwise from the last reconciliation snapshot).
6. Only once verified, repoint the production `DATABASE_URL`/`DATABASE_URL_UNPOOLED` at the restored branch (or promote it, per Neon's branch-promotion flow) and redeploy.
7. Record the drill (or real restore) here: date, reason, restore point used, and the spot-check result.

| Date | Reason | Restore point | Spot-check result |
| --- | --- | --- | --- |
| _(none yet)_ | | | |
