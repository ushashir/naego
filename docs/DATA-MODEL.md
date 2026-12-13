# Naego: Data Model

Naego's entire state lives in Neon PostgreSQL. Balances are never stored; every balance shown in the app is computed from `Transaction` rows at query time. This document covers the schema, the constraints that enforce the transaction-type rules from `docs/PRD.md` §6.3, database roles, and the analytics query.

**Last updated:** 2026-12-11

## 1. Entity-relationship diagram

```mermaid
erDiagram
  USER ||--o{ REFRESH_TOKEN : has
  USER ||--o{ FUND_MEMBER : "viewer of"
  USER ||--o{ CONTRIBUTOR : "linked to"
  FUND ||--o{ FUND_MEMBER : has
  FUND ||--o{ CONTRIBUTOR : has
  FUND ||--o{ EARMARK : has
  FUND ||--o{ TRANSACTION : has
  FUND ||--o{ OBLIGATION : has
  FUND ||--o{ RECONCILIATION : has
  CONTRIBUTOR ||--o{ EARMARK : owns
  CONTRIBUTOR ||--o{ TRANSACTION : "party to"
  EARMARK ||--o{ TRANSACTION : "deposits/releases"
  TRANSACTION ||--o{ OBLIGATION_SETTLEMENT : "settles via"
  OBLIGATION ||--o{ OBLIGATION_SETTLEMENT : "settled by"
  CONTRIBUTOR ||--o{ OBLIGATION : "debtor/creditor"

  USER {
    uuid id
    citext email
    text passwordHash
    text role
    bool isActive
    bool mustChangePassword
    int failedAttempts
    timestamptz lockedUntil
    timestamptz lastLoginAt
  }
  REFRESH_TOKEN {
    uuid id
    uuid userId
    text tokenHash
    timestamptz expiresAt
    timestamptz revokedAt
    uuid replacedById
  }
  FUND {
    uuid id
    text name
    text institution
    char currency
    text style
    date startDate
    text status
    jsonb settings
    int version
  }
  FUND_MEMBER {
    uuid fundId
    uuid userId
  }
  CONTRIBUTOR {
    uuid id
    uuid fundId
    text displayName
    uuid userId
    text color
    bigint monthlyTarget
    bool isActive
  }
  EARMARK {
    uuid id
    uuid fundId
    uuid ownerContributorId
    text name
    bigint targetAmount
    date dueDate
    text status
  }
  TRANSACTION {
    uuid id
    uuid fundId
    text type
    bigint amount
    text direction
    date valueDate
    bool dateApproximate
    uuid contributorId
    uuid earmarkId
    text category
    text note
    text reference
    text attachmentKey
    int version
  }
  OBLIGATION {
    uuid id
    uuid fundId
    uuid debtorContributorId
    uuid creditorContributorId
    bigint amount
    text reason
    date incurredOn
    date dueDate
    text status
  }
  OBLIGATION_SETTLEMENT {
    uuid obligationId
    uuid transactionId
    bigint amount
  }
  RECONCILIATION {
    uuid id
    uuid fundId
    date asOfDate
    bigint statementBalance
    bigint computedBalance
    bigint difference
    text note
  }
  AUDIT_LOG {
    uuid id
    timestamptz occurredAt
    uuid actorUserId
    text action
    text entityType
    uuid entityId
    uuid fundId
    jsonb beforeJson
    jsonb afterJson
    text ip
    text userAgent
    text requestId
  }
  IDEMPOTENCY_KEY {
    text key
    uuid userId
    text requestHash
    jsonb responseJson
    timestamptz expiresAt
  }
  SIGN_IN_ATTEMPT {
    text ip
    timestamptz attemptedAt
  }
```

`AuditLog`, `IdempotencyKey` and `SignInAttempt` have no FK relationships drawn above because they intentionally reference entities loosely (by id, not by a Prisma relation) so that deleting or archiving a fund never cascades into the audit trail.

## 2. Common columns

Every table has `id` (UUIDv7, sortable by creation time), `createdAt`, `createdBy`, `updatedAt`, `updatedBy`. Soft-deletable tables (`Fund`, `Contributor`, `Earmark`, `Transaction`, `Obligation`) additionally have `deletedAt`, `deletedBy`, `deleteReason`. A Prisma client extension (`lib/db.ts`) adds `deletedAt: null` to every `where` automatically, so a deleted row never appears unless a query explicitly asks for it with `withDeleted()`.

## 3. Per-table reference

### User

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| email | citext | no | unique, case-insensitive |
| passwordHash | text | no | Argon2id |
| role | text | no | `Admin` \| `Viewer` |
| isActive | bool | no | default true |
| mustChangePassword | bool | no | default true for admin-created users |
| failedAttempts | int | no | default 0 |
| lockedUntil | timestamptz | yes | null unless locked |
| lastLoginAt | timestamptz | yes | |

Index: unique on `email`.

### RefreshToken

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| userId | uuid | no | FK → User |
| tokenHash | text | no | SHA-256 of the raw token; raw token never stored |
| expiresAt | timestamptz | no | issuedAt + 7 days |
| revokedAt | timestamptz | yes | set on logout or reuse detection |
| replacedById | uuid | yes | FK → RefreshToken, set on rotation |

Index: on `userId`; on `tokenHash`.

### Fund

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| name | text | no | |
| institution | text | yes | e.g. bank name |
| description | text | yes | free text, shown on the fund's overview page |
| currency | char(3) | no | ISO 4217, default `NGN` |
| style | text | no | `PooledSavings` \| `SharedWallet` |
| startDate | date | no | |
| status | text | no | `Active` \| `Archived` |
| settings | jsonb | no | `{ allowEarmarks, allowObligations, attributeInterest, allowOverdraft, categories[] }` |
| version | int | no | optimistic lock, default 1 |

### FundMember

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| userId | uuid | no | FK → User |

Unique on `(fundId, userId)`.

### Contributor

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| displayName | text | no | |
| userId | uuid | yes | FK → User, optional link |
| color | text | no | hex, for charts |
| monthlyTarget | bigint | yes | kobo |
| isActive | bool | no | default true |

Unique on `(fundId, displayName)`.

`isActive` and the generic soft delete (`deletedAt`, shared with every soft-deletable table, see section 5) cover two different situations, decided while building PR 4: `isActive = false` is a normal, reversible lifecycle event (someone stopped contributing but their past transactions still show, attributed to them, in the ledger and in historical analytics); `deletedAt` set is for undoing a mistake (a duplicate or wrongly-created row), which hides the contributor the same way any other soft-deleted row is hidden. A contributor edit (`PUT`) can toggle `isActive`; `DELETE` sets `deletedAt`.

### Earmark

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| ownerContributorId | uuid | no | FK → Contributor |
| name | text | no | |
| targetAmount | bigint | yes | kobo |
| dueDate | date | yes | |
| status | text | no | `Open` \| `Closed` |

### Transaction

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| type | text | no | see §4 |
| amount | bigint | no | kobo, CHECK `amount > 0` |
| direction | text | yes | `Credit` \| `Debit`, required for Adjustment only |
| valueDate | date | no | CHECK not in the future |
| dateApproximate | bool | no | default false; true for seed data entered at month level |
| contributorId | uuid | yes | FK → Contributor |
| earmarkId | uuid | yes | FK → Earmark |
| category | text | yes | free text from the fund's `settings.categories` |
| note | text | yes | |
| reference | text | yes | bank reference, if any |
| attachmentKey | text | yes | Vercel Blob key for a receipt |
| version | int | no | optimistic lock, default 1 |

Indexes: `(fundId, valueDate)` for the ledger view and running balance; `(fundId, contributorId)` for per-contributor analytics.

### Obligation

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| debtorContributorId | uuid | no | FK → Contributor |
| creditorContributorId | uuid | yes | FK → Contributor; null means the fund itself is the creditor |
| amount | bigint | no | kobo |
| reason | text | no | |
| incurredOn | date | no | |
| dueDate | date | yes | |
| status | text | no | `Open` \| `PartiallySettled` \| `Settled` |

### ObligationSettlement

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| obligationId | uuid | no | FK → Obligation |
| transactionId | uuid | no | FK → Transaction |
| amount | bigint | no | kobo, ≤ the obligation's remaining balance |

### Reconciliation

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| fundId | uuid | no | FK → Fund |
| asOfDate | date | no | |
| statementBalance | bigint | no | kobo, as typed from the bank statement |
| computedBalance | bigint | no | kobo, snapshot of the computed balance at save time |
| difference | bigint | no | `statementBalance - computedBalance` |
| note | text | yes | |

### AuditLog

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| occurredAt | timestamptz | no | UTC |
| actorUserId | uuid | yes | null for an unauthenticated failed sign-in |
| action | text | no | e.g. `Transaction.create`, `User.roleChange` |
| entityType | text | no | |
| entityId | uuid | yes | null for actions with no single entity, e.g. sign-in |
| fundId | uuid | yes | |
| beforeJson | jsonb | yes | null on create |
| afterJson | jsonb | yes | null on delete |
| ip | text | yes | |
| userAgent | text | yes | |
| requestId | text | no | |

Index: `(fundId, occurredAt)`; `(actorUserId, occurredAt)`.

### IdempotencyKey

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| key | text | no | primary key, the header value |
| userId | uuid | no | |
| requestHash | text | no | hash of method + path + body, to detect a key reused with a different request |
| responseJson | jsonb | no | the stored response to replay |
| expiresAt | timestamptz | no | createdAt + 24h |

### SignInAttempt

| Column | Type | Null? | Notes |
| --- | --- | --- | --- |
| ip | text | no | |
| attemptedAt | timestamptz | no | |

Index: `(ip, attemptedAt)`, used to count attempts in the last minute for rate limiting.

## 4. Transaction-type CHECK rules

Enforced both in Zod (`lib/schemas/transaction.ts`) and in a SQL migration as a single CHECK constraint, so a direct SQL write (e.g. from a script) cannot violate the same rule a form submission would be blocked on:

```sql
ALTER TABLE "Transaction" ADD CONSTRAINT transaction_type_shape CHECK (
  (type = 'OpeningBalance' AND "contributorId" IS NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Contribution' AND "contributorId" IS NOT NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Interest' AND "contributorId" IS NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Withdrawal' AND "earmarkId" IS NULL AND category IS NOT NULL AND direction IS NULL)
  OR (type = 'EarmarkDeposit' AND "contributorId" IS NOT NULL AND "earmarkId" IS NOT NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'EarmarkRelease' AND "earmarkId" IS NOT NULL AND direction IS NULL)
  OR (type = 'Adjustment' AND direction IS NOT NULL)
);

ALTER TABLE "Transaction" ADD CONSTRAINT transaction_amount_positive CHECK (amount > 0);
ALTER TABLE "Transaction" ADD CONSTRAINT transaction_value_date_not_future CHECK ("valueDate" <= CURRENT_DATE);
```

The "balance cannot go below zero" rule (TXN-7) and the "earmark must be at zero to close" rule (EAR-3) are not expressible as a row-level CHECK, because they depend on the sum of other rows. Those are enforced in the application layer, inside the same `$transaction` as the write, by computing the relevant balance with `FOR UPDATE`-equivalent locking (a `SELECT ... FOR UPDATE` on the fund row) before the insert commits.

## 5. Soft delete

A Prisma client extension (`lib/db/soft-delete-extension.ts`) intercepts every operation that takes a `where` on a soft-deletable model, and merges `deletedAt: null` into it, unless the caller's `where` already names `deletedAt` explicitly. A soft delete or restore is not a separate operation the extension recognizes; it is a plain `update()` the handler calls directly, setting (delete) or clearing (restore) `deletedAt`/`deletedBy`/`deleteReason`, exactly as shown in `docs/FLOWS.md` §5. To read a soft-deleted row (e.g. to restore it), the caller's `where` includes `deletedAt: { not: null }`, which is itself the explicit filter that makes the extension leave that query alone.

## 6. Database roles and grants

Two Postgres roles:

- `naego_app`: used by the running application (both runtime queries and, implicitly, anything run through Prisma at request time).
- `naego_migrator`: used only by `prisma migrate deploy` during the Vercel build step, and by a developer running migrations locally against their Neon branch.

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO naego_app;
REVOKE UPDATE, DELETE ON "AuditLog" FROM naego_app;
GRANT SELECT, INSERT ON "AuditLog" TO naego_app;

GRANT ALL ON ALL TABLES IN SCHEMA public TO naego_migrator;
GRANT ALL ON SCHEMA public TO naego_migrator;
```

`naego_app` can never UPDATE or DELETE a row in `AuditLog`, even if application code has a bug or is compromised: the guarantee lives in the database grant, not in code review. See `docs/SECURITY.md` §4 and acceptance check in `docs/TESTING.md`.

## 7. Balance and share formulas

Core balance for a fund, as of a date $d$:

$$
B_{core}(d) = O + \sum_{c \in C(d)} c.amount + \sum_{i \in I(d)} i.amount - \sum_{w \in W(d)} w.amount + \sum_{a \in A(d)} \text{sign}(a) \cdot a.amount
$$

where $O$ is the opening balance, $C$, $I$, $W$, $A$ are the sets of Contribution, Interest, Withdrawal and Adjustment transactions with `valueDate <= d`, and $\text{sign}(a)$ is $+1$ for `direction = Credit` and $-1$ for `direction = Debit`.

Earmark balance for earmark $b$, as of $d$:

$$
B_{earmark}(b, d) = \sum_{dep \in D(b, d)} dep.amount - \sum_{rel \in R(b, d)} rel.amount
$$

Account balance:

$$
B_{account}(d) = B_{core}(d) + \sum_{b \in \text{Earmarks}} B_{earmark}(b, d)
$$

Contributor share, excluding interest and earmarks:

$$
\text{share}(k) = \frac{\sum_{c \in C, c.contributorId = k} c.amount}{\sum_{c \in C} c.amount}
$$

Attributed interest (optional, `settings.attributeInterest = true`): for each interest transaction $i$, split $i.amount$ across contributors in proportion to their share of total contributions with `valueDate <= i.valueDate`, so a late joiner is not retroactively credited for interest earned before they contributed.

## 8. Analytics query, step by step

`GET /api/v1/funds/{id}/analytics` (`lib/analytics/query.ts`) resolves `from`/`to` query params to an actual date range (defaulting to the fund's `startDate` through today), then fetches every `Transaction`, `Contributor`, `Earmark`, `Obligation` and `Reconciliation` row for the fund with a handful of plain Prisma calls (one `findMany`/`findMany` each, no raw SQL), all inside one `db.$transaction([...], { isolationLevel: "RepeatableRead" })`. That isolation level is what gives the "one consistent snapshot" guarantee: every one of those queries sees the database exactly as it stood at the start of the transaction, so the KPI row, every chart and the contributor table can never disagree with each other even if a write commits concurrently.

Phase 1 of this project sketched this as one `$queryRaw` built from nine CTEs instead. That was replaced, while building PR 6, with the design above, which gives the same per-request consistency guarantee through Postgres's own transaction isolation rather than by construction of a single query, is far simpler to get right, and is fully unit-testable without a database (see below). The CTE-by-CTE breakdown below is kept as a map of what each step of the computation does; read "CTE" as "a step of the pure function," not literal SQL.

1. **Window** — `from`/`to` resolved to actual dates.
2. **Running core/account balance** — walking every non-deleted transaction in `valueDate` order once, tracking a running core-balance total (Opening + Contribution + Interest − Withdrawal ± Adjustment) and a running per-earmark total; this produces CH-1's cumulative-balance series and, from its last value, the KPI row's core pot and account balance.
3. **Earmark balances** — the running per-earmark totals above, for the KPI row and CH-6.
4. **By contributor** — for each `Contributor`, their Contribution rows' sum, count, average (rounded to the nearest kobo, not truncated), largest/smallest with dates, and last payment date, for the contributor table.
5. **Months with no payment** — every `Contributor`'s months-paid are built into one `contributorId -> month -> sum` map in a single pass (not, as an earlier version did, by re-filtering each contributor's rows once per month in the window — that measured ~280ms on its own at 10,000 rows, see `tests/integration/analytics-perf.test.ts`), then diffed against every month in the window.
6. **By month** — the same map, read off directly for CH-2 and accumulated for CH-4, instead of a second pass over the transactions.
7. **By category** — grouped Withdrawal sum per category, for CH-7 (SharedWallet funds).
8. **Open obligations** — the *remaining* balance (`amount` minus the sum of its `ObligationSettlement` rows, not the full `amount`, once PR 8 made partial settlement possible) of every obligation not `Settled`, summed by whether `creditorContributorId` is null (owed to the fund) or not (owed between contributors), for the KPI row, the contributor table's owes/owed columns, and OBL-3.
9. **Attributed interest** (only when `settings.attributeInterest` is true) — for each Interest transaction, each contributor's share of total contributions as of that transaction's `valueDate`, times the interest amount, summed per contributor.

`lib/analytics/compute.ts` is the pure function doing all of this; `lib/analytics/query.ts` is the only part that touches the database. The insights strip (§8 of `docs/PRD.md`) is generated in TypeScript from this same computed response, not a second query, so it can never disagree with the numbers next to it. The home page's per-fund balance and last-activity date (`lib/analytics/summary.ts`) is a separate, cheaper calculation (it doesn't need the charts or the contributor table), since the home page runs it once per visible fund.

## 9. Seed data flags

`prisma/seed.ts` reads two environment-style flags so the seed can be re-run with different assumptions without editing the script:

- `SEED_RENT_EARMARK` (default `true`): whether the "Usha's rent" earmark deposits and release (§7 of the build prompt) are seeded as additional transactions on top of the monthly contribution table, or left out because they are suspected to already be included in it. See `docs/PRD.md` §10, open question 2.
- `SEED_PROVIDUS_UNITS`: fixed at `naira` (not `thousands`), confirmed directly rather than guessed; see `docs/PRD.md` §10.
