# Naego: Security

Naego handles real financial records and login credentials for a small, known set of users. This document covers the threat model, the ASVS level 1 checklist mapped to where it is enforced in code, secrets handling, and the accessibility checklist.

**Last updated:** 2026-12-11

## 1. Threat model (STRIDE)

| Threat | Scenario | Mitigation |
| --- | --- | --- |
| Spoofing | Someone signs in as another user | Argon2id password hashes; account lockout after 5 failed attempts (AUTH-3); sign-in rate limit per IP |
| Spoofing | A stolen refresh token is replayed after rotation | Reuse detection revokes the whole refresh token chain (see `docs/FLOWS.md` §2) |
| Tampering | A viewer edits a transaction directly via the API | `requireFundMember` only grants read for Viewer role; all writes require `requireAdmin` |
| Tampering | Two admins edit the same transaction at once, one silently overwrites the other | Optimistic concurrency: `version` + `If-Match`, 409 on conflict |
| Repudiation | An admin denies having deleted a transaction | Append-only `AuditLog` with before/after JSON, actor, IP, request id; app DB role cannot UPDATE/DELETE it |
| Information disclosure | A viewer reads a fund they are not a member of, via a guessed URL or direct API call | `requireFundMember(fundId)` is checked in the handler itself, not only hidden in the UI; a non-member gets 403 or 404, never fund data |
| Information disclosure | Receipts (private financial documents) are reachable by anyone with the link | Vercel Blob files are private; the app issues short-lived signed URLs, never public blob URLs |
| Denial of service | Repeated failed sign-ins used to lock out a legitimate admin | Rate limit is per IP, not per account; lockout duration is short (15 min); see open question in ADR if this needs revisiting at scale |
| Elevation of privilege | The last admin demotes themselves, leaving no admin | Last-admin guard blocks this at the API layer, not just in the UI |

## 2. OWASP ASVS level 1 checklist

| Control | Where enforced |
| --- | --- |
| V2.1 Password security: hashed with a memory-hard function | Argon2id, `@node-rs/argon2`, in `lib/auth/` |
| V2.2 Rate limiting on authentication | `SignInAttempt` table, checked before password verification, in `/auth/login` |
| V3.2 Session tokens are random, unguessable | `jose` JWT signed with a server-only secret; refresh token is a random value, only its hash is stored |
| V3.3 Session invalidation on logout | `/auth/logout` revokes the refresh token chain |
| V4.1 Access control enforced server-side, not just hidden in UI | `requireAdmin` / `requireFundMember` at the top of every handler and server action, independent of what the UI shows |
| V5.1 Input validation on all inputs | Zod schemas in `lib/schemas/`, shared by forms and API handlers |
| V5.3 Output encoding prevents injection | React's default escaping; no `dangerouslySetInnerHTML` with user content |
| V7.1 Errors do not leak internals | `handleError` strips `detail` from 500 responses in production |
| V8.1 Sensitive data not cached | `Cache-Control: no-store` on authenticated API responses |
| V9.1 Transport security | Vercel terminates TLS; cookies are `Secure` |
| V12.1 File upload restrictions | Receipt uploads to Vercel Blob are type- and size-limited, stored privately, and keyed by an opaque id, not the original filename |
| V14.2 No sensitive data in logs | pino logger never logs passwords, tokens, or raw request bodies for auth endpoints |

## 3. Secrets

| Secret | Where it lives | Notes |
| --- | --- | --- |
| `DATABASE_URL` (pooled) | Vercel env var | runtime queries |
| `DATABASE_URL_UNPOOLED` (direct) | Vercel env var | migrations only, used by `prisma migrate deploy` in the build step |
| `JWT_SECRET` | Vercel env var | signs access and refresh tokens; rotating it invalidates all sessions, see `docs/RUNBOOK.md` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Vercel env var, used once by `seed.ts` | the first admin account; change the password after first sign-in |
| `CRON_SECRET` | Vercel env var | checked by `/api/cron/cleanup` against the `Authorization` header Vercel Cron sends |
| `BLOB_READ_WRITE_TOKEN` | Set automatically by the Vercel Blob integration | |

No secret is ever committed to the repository; `.env.local` is gitignored. Local development uses a `.env.local` pointing at a personal Neon branch, never production.

## 4. Cookies

`naego_access` and `naego_refresh` are both `HttpOnly`, `Secure`, `SameSite=Strict`, scoped to the app's own path. `SameSite=Strict` is acceptable because Naego has no flows that start from a cross-site link (no "sign in with Naego" redirects, no email magic links in v1).

## 5. Audit guarantees

- Every write and its `AuditLog` row commit in the same `$transaction` (see ADR 0006): there is no way for a write to succeed without an audit row, or vice versa.
- The `naego_app` database role has only `SELECT` and `INSERT` on `AuditLog` (see `docs/DATA-MODEL.md` §6); `UPDATE` and `DELETE` are revoked at the database level, so even a bug or a compromised application process cannot alter or erase history.
- `docs/TESTING.md` lists an integration test that asserts this grant directly, by attempting an `UPDATE` as `naego_app` and expecting Postgres to reject it, independent of whether application code ever tries to do so.

## 6. Accessibility (WCAG 2.1 AA)

| Requirement | How it's met |
| --- | --- |
| Colour is not the only signal | Chart legends pair colour with a label; status badges (locked, archived, settled) carry text, not just colour |
| Keyboard navigation | shadcn/ui (Radix) components ship focus management and keyboard support by default; charts are reachable via the "view as table" toggle, which is a real `<table>` |
| Text alternatives for charts | Every chart has a "view as table" toggle (see `docs/UI.md` §5) |
| Contrast | Tailwind theme tokens chosen to meet 4.5:1 for body text, 3:1 for large text |
| Form labels and errors | react-hook-form + shadcn/ui `Form` components associate labels, descriptions and error text with their inputs via `aria-describedby` |
| Focus order and visible focus | Default browser focus order preserved; no `outline: none` without a replacement focus style |
