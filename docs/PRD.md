# Naego: Product Requirements Document

Naego is a web app that records money several people pay into one shared account, and turns those records into clear analytics: who paid what, who owes whom, and how the pot has grown over time. This document is the source of truth for scope, roles, domain rules and requirement priorities.

**Last updated:** 2026-12-11

## 1. Overview

A household, a group of friends, or a small group of coworkers often pool money into one bank account: savings, a joint project, a shared subscription pot. Today that pooling is tracked in chat messages and mental arithmetic. Naego gives it one ledger per pot ("fund"), with a dashboard that answers "where does the money stand, and who put in what" without anyone doing the arithmetic by hand.

## 2. Goals

1. Support any number of contribution funds, each with its own contributors, currency and rules, set up without code changes.
2. Provide one auditable ledger per fund (deposits, withdrawals, interest, adjustments) with full CRUD and an activity log.
3. Keep the core pot separate from earmarked money (money inside the account that is already spoken for, such as rent parked there) so analytics never mix the two.
4. Track who owes whom inside a fund.
5. Give a dashboard that shows, at a glance: total balance, each person's contribution and share, largest and smallest payments, monthly trend, interest earned, and outstanding debts.

## 3. Non-goals (v1)

- Moving real money, or integrating with a bank API.
- A native mobile app (responsive web is enough).
- Converting between currencies inside a single fund.
- Self-service sign-up. Accounts are created by an admin.

## 4. Success criteria

- A new fund with contributors, a handful of transactions and a dashboard can be set up by an admin with no engineering help.
- The dashboard's numbers always match a manual sum of the ledger, because they are computed from the same rows, not stored separately.
- Every change to money or to a user's access is traceable to who did it and when.
- The app runs entirely on Vercel's Hobby tier and Neon's free tier for a fund of this size (a few thousand ledger rows).

## 5. Roles

Naego has two global roles in v1: **Admin** and **Viewer**.

| Capability | Admin | Viewer |
| --- | --- | --- |
| Sign in | Yes | Yes |
| View funds, ledgers, dashboards | All funds | Only funds they are a member of |
| Export CSV | Yes | Yes, for funds they are a member of |
| Create/edit/archive funds, manage contributors, create/edit/delete transactions | Yes | No |
| Manage users, roles, passwords | Yes | No |
| Activity log | All entries | Their own actions only |

The last active admin cannot demote or deactivate themselves. This stops a fund from being accidentally locked with no admin.

A **contributor** (a person named in a fund's ledger, e.g. "Bunmi") is a different thing from a **user** (a login account). A contributor may optionally be linked to a user, so that user sees the ledger with their own name highlighted, but a contributor does not need a login at all (someone can be tracked in the ledger without ever signing in).

## 6. Domain concepts

### 6.1 Fund

A fund is one pot of money: a bank account, a savings plan, a shared wallet. It has a currency, a start date, a style, and settings (does it allow earmarks, obligations, overdraft, which expense categories it uses).

Fund **style** is either:
- **PooledSavings**: a group saving together, interest-bearing, few withdrawal categories. Dashboard leads with contribution share and growth.
- **SharedWallet**: a day-to-day shared account with regular withdrawals by category. Dashboard leads with spending by category.

Style only changes which dashboard widgets are shown first and which transaction types the entry form defaults to. It does not change the data model.

### 6.2 Core pot vs. earmarks

The **core pot** is the fund's general-purpose balance: contributions, interest, and withdrawals against it. An **earmark** is money that sits inside the same bank account but is already spoken for (for example, a contributor's rent money parked there until it's paid out). Earmark money is never counted in the core pot's balance or in any contributor's share of the core pot; it is tracked and reported on separately, so the dashboard's "what we've actually saved" numbers are never inflated by money that was only passing through.

### 6.3 Transaction types

| Type | Contributor | Earmark | Category | Effect |
| --- | --- | --- | --- | --- |
| OpeningBalance | No | No | No | core + |
| Contribution | Required | No | No | core + (counts toward share) |
| Interest | No | No | No | core + (belongs to no one) |
| Withdrawal | Optional (who it was spent for) | No | Required | core − |
| EarmarkDeposit | Required | Required | No | earmark + |
| EarmarkRelease | Optional | Required | Optional | earmark − |
| Adjustment | Optional | Optional | No | + or − via `direction`, reason required |

These rules are enforced in two places: Zod schemas at the API boundary, and Postgres CHECK constraints at the database, so a bug in application code cannot corrupt the ledger. See `docs/DATA-MODEL.md` for the exact constraints.

### 6.4 Formulas

- Core balance = Opening + ΣContributions + ΣInterest − ΣWithdrawals ± ΣAdjustments
- Earmark balance(b) = ΣDeposits(b) − ΣReleases(b)
- Account balance = Core balance + Σ Earmark balances
- Contributor share = their contributions ÷ all contributions (interest and earmarks excluded)
- Optionally, per fund: interest is attributed pro rata by each contributor's share as of the interest's value date, instead of staying an unattributed line. See `docs/DATA-MODEL.md` §7 for the SQL.

### 6.5 Obligations

An obligation is a debt inside a fund: one contributor owes another contributor, or owes the fund itself, for a specific reason (e.g. "Usha owes the fund 140k for rent money fronted from the core pot"). Obligations are settled by linking them to one or more transactions and move through Open → PartiallySettled → Settled.

## 7. Functional requirements

P0 = demo-ready, P1 = v1 complete, P2 = later. IDs are referenced from PRs in `docs/PLAN.md` and from tests in `docs/TESTING.md`.

### Auth

| ID | Priority | Requirement |
| --- | --- | --- |
| AUTH-1 | P0 | Email + password sign-in, Argon2id password hashes. |
| AUTH-2 | P0 | Access JWT, 15 min lifetime; rotating refresh token, 7 days, in an HttpOnly/Secure/SameSite=Strict cookie. Reuse of a rotated token revokes the whole token chain. |
| AUTH-3 | P1 | Lock the account for 15 minutes after 5 failed sign-in attempts. |
| AUTH-4 | P0 | Admin creates users with a temporary password; the user must change it on first sign-in. |
| AUTH-5 | P0 | Admin can promote, demote, deactivate and reactivate users, subject to the last-admin guard. |
| AUTH-6 | P1 | A user can change their own password and sign out of all sessions. |
| AUTH-7 | P2 | Password reset by email. |

### Funds and contributors

| ID | Priority | Requirement |
| --- | --- | --- |
| FND-1 | P0 | Create a fund: name, institution, currency (default NGN), style, start date, opening balance, description. |
| FND-2 | P0 | Edit a fund, or archive it (archived = read-only, hidden by default from lists). |
| FND-3 | P0 | Contributors have a display name, an optional linked user, an optional monthly target, and a chart colour. |
| FND-4 | P1 | Admin grants viewers access to specific funds. |
| FND-5 | P1 | Fund settings: allow earmarks, allow obligations, attribute interest, expense categories. |
| FND-6 | P0 | The same user can be a contributor in several funds. |

### Ledger

| ID | Priority | Requirement |
| --- | --- | --- |
| TXN-1 | P0 | Create a transaction with the fields in §6.3: amount > 0 in minor units, value date, note, reference, optional receipt. |
| TXN-2 | P0 | Edit a transaction; the previous values are kept in the audit log; requires an `If-Match` version header. |
| TXN-3 | P0 | Soft delete with a reason; excluded from totals; restorable. |
| TXN-4 | P0 | Ledger view: filter by date range, contributor, type, earmark, amount; sort; paginate; running balance column. |
| TXN-5 | P1 | Quick-add: contributor + amount + date in one row; "100k" parses to 100,000. |
| TXN-6 | P1 | CSV import with a dry-run preview, row-level errors, and duplicate detection (fund, contributor, amount, date). |
| TXN-7 | P0 | Validation: value date cannot be in the future; a Withdrawal or EarmarkRelease cannot take a balance below zero unless the fund allows overdraft. |
| TXN-8 | P2 | Month lock after reconciliation; a locked month accepts only Adjustments. |

### Earmarks and obligations

| ID | Priority | Requirement |
| --- | --- | --- |
| EAR-1 | P0 | Earmark has a name, an owner contributor, an optional target amount and due date. |
| EAR-2 | P0 | Earmark page shows deposits, releases, balance, progress, and days to the due date. |
| EAR-3 | P1 | Closing an earmark requires its balance to be zero. |
| OBL-1 | P0 | Obligation has a debtor, a creditor (a contributor, or the fund itself), an amount, a reason, a date, and an optional due date. |
| OBL-2 | P1 | Settle an obligation by linking it to one or more transactions; status moves Open → PartiallySettled → Settled. |
| OBL-3 | P1 | Net position per contributor, per fund, and across all their funds. |

### Activity log

| ID | Priority | Requirement |
| --- | --- | --- |
| LOG-1 | P0 | Log every sign-in attempt (success and failure) and every create, update, delete, restore, role change and setting change. |
| LOG-2 | P0 | Each entry records occurredAt (UTC), actor, action, entity type + id, fund id, before/after JSON, IP, user agent, request id. |
| LOG-3 | P0 | The log is append-only: the application's database role has INSERT and SELECT only on the AuditLog table, never UPDATE or DELETE. |
| LOG-4 | P1 | A log page with filters, plus a per-transaction history tab. |

### Reporting

| ID | Priority | Requirement |
| --- | --- | --- |
| RPT-1 | P1 | CSV export for any date range. |
| RPT-2 | P2 | Monthly statement PDF. |
| RPT-3 | P1 | Reconciliation: enter the bank's stated balance for a date, see the difference against the computed balance, save a snapshot. |

## 8. Dashboard spec

One endpoint, `GET /api/v1/funds/{id}/analytics?from=&to=&contributorId=`, computes everything server-side, so the UI and any CSV export always agree with each other. The home page lists every fund the signed-in user can see, with its balance and last activity date.

- **KPI row:** account balance, core pot, total contributed, interest earned (plus effective yield = interest ÷ average core balance), amount parked in earmarks (plus count), open obligations (to the fund vs. between contributors).
- **Charts:** cumulative balance (core and account lines, interest as dots); monthly contributions by contributor (grouped bars with a target line); share of contributions; cumulative contribution by contributor; payment size distribution; earmark progress; spending by category (SharedWallet funds).
- **Contributor table:** total, share %, count, average, largest and smallest payment (amount + date), last payment date, months with no payment, attributed interest, owes / is owed. Clicking a row filters the ledger to that contributor.
- **Insights strip:** plain-language callouts generated from the same numbers, e.g. "Bunmi contributed 64% of the core pot", "November was the highest month at 835k", "Typed total and computed total differ by 5k".
- Every chart has a "view as table" toggle, and colour is never the only signal (see `docs/UI.md` and `docs/SECURITY.md` for the accessibility checklist).

## 9. Non-functional requirements

See `docs/ARCHITECTURE.md`, `docs/SECURITY.md` and `docs/TESTING.md` for how each of these is met:

- Consistency: every write and its audit row commit in one database transaction.
- Concurrency: optimistic locking via a `version` column; a stale update returns 409.
- Idempotency: `Idempotency-Key` header on POST requests; the key and its response are stored for 24 hours.
- Performance: analytics under 300ms p95 at 10,000 ledger entries; ledger page under 200ms.
- Security: OWASP ASVS level 1; same-origin API, no CORS; sign-in rate-limited to 10/min per IP.
- Authorization: `requireAdmin()` or `requireFundMember(fundId)` at the top of every handler and server action; middleware only redirects, it never authorizes.
- Errors: RFC 7807 Problem Details via one `handleError` wrapper.
- Time: stored in UTC; value dates are plain dates; displayed in Africa/Lagos.
- Accessibility: WCAG 2.1 AA.
- Testing: over 80% line coverage on `lib/`, plus integration tests against a real Postgres instance.
- Backups: Neon's point-in-time restore window, plus a weekly `pg_dump` kept for 14 days.

## 10. Open questions

These are tracked here rather than resolved up front, because resolving them changes only seed data or a dashboard caption, not the architecture. Each is also recorded as an ADR or a seed flag where it affects code.

1. **Which Axa Mansard total is right:** the typed total of 3,680k, or the computed total of 3,675k from the monthly table? Resolved for seeding purposes by entering both and letting the Reconciliation feature (RPT-3) show the 5k difference, which is itself a demo of that feature.
2. **Is the rent money (Oct 310k, Nov 600k) inside the Axa monthly entries above, or on top of them?** As seeded (PR 8, `SEED_RENT_EARMARK` default `true`): on top of them. Usha's October Contribution row is the full 400k and November's is the full 135k from the original monthly table, unchanged; the 310k and 600k rent deposits are separate `EarmarkDeposit` transactions. This is what makes Usha's seeded total match the monthly table exactly (1,290k, 35.8% share), which is the acceptance check in `docs/TESTING.md`. That match is evidence this reading is consistent with the numbers given, not confirmation against the real bank statement (not available here); if a real statement later shows Usha's October deposit was only 90k core plus 310k rent (i.e. the rent was carved out of the 400k, not on top of it), this flag and the Contribution amount both need revisiting together.
3. **What do the chat fragments "450-70-70", "375 + 55k = 430k" and "430k + 470k = 900k" mean?** Not enough context to seed. Left out of v1 seed data; if the user supplies `data/axa-mansard.csv` with the 31 individual rows, these are expected to resolve themselves.
4. **Should interest be attributed by share, or stay a joint, unattributed line?** Both are supported (`attributeInterest` fund setting, FND-5); Axa is seeded with it off by default, matching "interest earned" as a single KPI line in the demo.
5. **Should roles be per-fund rather than global?** Out of scope for v1 (see ADR 0007); global Admin/Viewer is simpler and fits the two seeded funds. Revisit if a future fund set needs an admin who is not a global admin.

Resolved during Phase 1 planning: Providus Bank Savings' amounts (opening balance 82,140, income 20,240, withdrawals) are in plain naira, not thousands, unlike every other fund in the seed data. This was confirmed directly rather than guessed, because the closing-balance acceptance check (₦28,980) only works out at that scale.
