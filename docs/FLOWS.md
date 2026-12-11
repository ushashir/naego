# Naego: Flows

This document shows, as sequence diagrams, how a request moves through Naego for the flows where the order of operations matters: auth, writes that must stay consistent, and the import/reconciliation/settlement flows. It also shows the authorization decision as a flowchart, and the lifecycle of entities that move through states.

**Last updated:** 2026-12-11

## 1. Sign-in and lockout

The rate limit is checked by IP before anything else, and every call
records one `SignInAttempt`, regardless of whether the email turns out
to exist: counting only the "user not found" case, as an earlier draft
of this diagram did, would do nothing to stop someone from
brute-forcing many different email addresses from one IP.

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: /auth/login
  participant DB as Postgres

  B->>R: POST { email, password }
  R->>DB: INSERT SignInAttempt (ip)
  R->>DB: SELECT recent SignInAttempt count for this IP (last 1 min)
  alt over rate limit
    R-->>B: 429 Problem Details
  else under rate limit
    R->>DB: SELECT User WHERE email = ?
    alt user not found or inactive
      R->>DB: INSERT AuditLog (action=SignIn.failure, entityId=null)
      R-->>B: 401 Problem Details (generic "incorrect email or password")
    else user found
      alt lockedUntil in the future
        R->>DB: INSERT AuditLog (action=SignIn.failure)
        R-->>B: 401 "account locked" Problem Details
      else not locked
        R->>R: argon2.verify(password, passwordHash)
        alt wrong password
          R->>DB: UPDATE User SET failedAttempts += 1 (lockedUntil set if >= 5), INSERT AuditLog (action=SignIn.failure), same transaction
          R-->>B: 401 Problem Details (generic)
        else correct password
          R->>DB: UPDATE User SET failedAttempts = 0, lastLoginAt = now(); INSERT RefreshToken; INSERT AuditLog (action=SignIn.success, actorUserId=user.id), same transaction
          R-->>B: 200 { user }, Set-Cookie naego_access, naego_refresh
        end
      end
    end
  end
```

## 2. Refresh rotation and reuse detection

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: /auth/refresh
  participant DB as Postgres

  B->>R: POST (naego_refresh cookie)
  R->>DB: SELECT RefreshToken WHERE tokenHash = hash(cookie)
  alt not found
    R-->>B: 401, clears cookies
  else found and revokedAt IS NOT NULL
    note over R,DB: the token was already rotated away: this is a reuse\nof an old token, a sign the refresh cookie was stolen
    R->>DB: UPDATE RefreshToken SET revokedAt = now() WHERE userId = ? AND revokedAt IS NULL; INSERT AuditLog (action=RefreshToken.reuseDetected), same transaction
    note over R,DB: revokes the whole chain, not just this token
    R-->>B: 401, clears cookies
  else found, revokedAt IS NULL, but expiresAt has passed
    R-->>B: 401, clears cookies
  else found, not revoked, not expired
    R->>DB: SELECT User WHERE id = RefreshToken.userId
    R->>DB: INSERT RefreshToken (new); UPDATE old SET revokedAt = now(), replacedById = new.id, same transaction
    R-->>B: 200, Set-Cookie naego_access (new), naego_refresh (new)
  end
```

## 3. Create a transaction

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: POST .../transactions
  participant Z as Zod schema
  participant DB as Postgres

  B->>R: POST { type, amount, valueDate, ... }, Idempotency-Key
  R->>R: requireFundMember(fundId) with Admin role
  R->>DB: SELECT IdempotencyKey WHERE key = ?
  alt key found, same request body
    R-->>B: replay stored response, 201
  else key found, different request body
    R-->>B: 409 Problem Details
  else key not found
    R->>Z: parse body
    alt invalid
      R-->>B: 400 Problem Details
    else valid
      R->>DB: BEGIN $transaction
      R->>DB: SELECT Fund FOR UPDATE (lock for balance check)
      R->>DB: compute current balance (core or earmark, per type)
      alt would go below zero and overdraft not allowed
        R->>DB: ROLLBACK
        R-->>B: 409 Problem Details
      else allowed
        R->>DB: INSERT Transaction
        R->>DB: INSERT AuditLog (action=Transaction.create)
        R->>DB: INSERT IdempotencyKey (key, responseJson)
        R->>DB: COMMIT
        R-->>B: 201 { transaction }
      end
    end
  end
```

The balance check, the insert, and the audit row are one `$transaction`: either all three commit or none do, so the ledger and its audit trail can never disagree.

## 4. Edit with optimistic concurrency

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: PUT .../transactions/{tid}
  participant DB as Postgres

  B->>R: PUT { ...fields }, If-Match: "3"
  R->>DB: BEGIN $transaction
  R->>DB: SELECT Transaction WHERE id = ? (for beforeJson)
  R->>DB: UPDATE Transaction SET ..., version = version + 1\n  WHERE id = ? AND version = 3
  alt 0 rows updated
    R->>DB: ROLLBACK
    R->>DB: SELECT current version
    R-->>B: 409 Problem Details { currentVersion }
  else 1 row updated
    R->>DB: INSERT AuditLog (action=Transaction.update, beforeJson, afterJson)
    R->>DB: COMMIT
    R-->>B: 200 { transaction }
  end
```

## 5. Soft delete and restore

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler
  participant DB as Postgres

  B->>R: DELETE .../transactions/{tid} { reason }
  R->>DB: BEGIN $transaction
  R->>DB: UPDATE Transaction SET deletedAt = now(), deletedBy, deleteReason
  R->>DB: INSERT AuditLog (action=Transaction.delete)
  R->>DB: COMMIT
  R-->>B: 204

  B->>R: POST .../transactions/{tid}/restore
  R->>DB: BEGIN $transaction
  R->>DB: UPDATE Transaction SET deletedAt = NULL, deletedBy = NULL, deleteReason = NULL
  R->>DB: INSERT AuditLog (action=Transaction.restore)
  R->>DB: COMMIT
  R-->>B: 200 { transaction }
```

A soft-deleted row is excluded from every balance and analytics computation automatically, because the Prisma extension adds `deletedAt: null` to every read (see `docs/DATA-MODEL.md` §5), so no analytics query needs to remember to filter it out.

## 6. CSV import: dry run then commit

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: POST .../transactions/import
  participant DB as Postgres

  B->>R: POST ?dryRun=true, CSV body
  R->>R: parse rows, validate each against the Zod schema
  loop each row
    R->>DB: check (fundId, contributorId, amount, valueDate) for an existing match
  end
  R-->>B: 200 { rows: [{ line, status: ok|duplicate|error, message }] }\nNo writes happened.

  B->>R: POST ?dryRun=false, same CSV body
  R->>DB: BEGIN $transaction
  loop each row with status = ok
    R->>DB: INSERT Transaction
    R->>DB: INSERT AuditLog (action=Transaction.import)
  end
  R->>DB: COMMIT
  R-->>B: 200 { imported: n, skipped: m }
```

Rows already flagged `duplicate` or `error` in the dry run are skipped on commit, so a user can fix only the bad rows and resubmit the same file.

## 7. Analytics request

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: GET .../analytics
  participant DB as Postgres

  B->>R: GET ?from=&to=&contributorId=
  R->>R: requireFundMember(fundId)
  R->>DB: one $queryRaw with CTEs (see docs/DATA-MODEL.md section 8)
  DB-->>R: KPI rows, chart series, contributor rows, in one result set
  R->>R: map rows to AnalyticsResponse shape (lib/schemas/analytics.ts)
  R->>R: derive insights strip from the same mapped response
  R-->>B: 200 { kpis, charts, contributors, insights }
```

## 8. Reconciliation

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: POST .../reconciliations
  participant DB as Postgres

  B->>R: POST { asOfDate, statementBalance, note }
  R->>DB: compute computedBalance as of asOfDate (same formula as analytics)
  R->>DB: BEGIN $transaction
  R->>DB: INSERT Reconciliation { statementBalance, computedBalance, difference }
  R->>DB: INSERT AuditLog (action=Reconciliation.create)
  R->>DB: COMMIT
  R-->>B: 201 { reconciliation }
```

## 9. Obligation settlement

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route handler: POST .../obligations/{oid}/settlements
  participant DB as Postgres

  B->>R: POST { transactionId, amount }
  R->>DB: SELECT Obligation FOR UPDATE
  R->>DB: sum existing ObligationSettlement rows for this obligation
  alt amount > obligation.amount - alreadySettled
    R-->>B: 400 Problem Details "exceeds remaining balance"
  else within remaining balance
    R->>DB: BEGIN $transaction
    R->>DB: INSERT ObligationSettlement
    R->>DB: UPDATE Obligation SET status = PartiallySettled | Settled
    R->>DB: INSERT AuditLog (action=Obligation.settle)
    R->>DB: COMMIT
    R-->>B: 200 { obligation }
  end
```

## 10. Authorization decision

```mermaid
flowchart TD
  Start["Request reaches a route handler or server action"] --> HasSession{Valid session cookie?}
  HasSession -- No --> R401["401 Unauthorized"]
  HasSession -- Yes --> NeedsAdmin{Handler calls requireAdmin?}
  NeedsAdmin -- Yes --> IsAdmin{role = Admin?}
  IsAdmin -- No --> R403a["403 Forbidden"]
  IsAdmin -- Yes --> Proceed["Run handler logic"]
  NeedsAdmin -- No --> NeedsMember{Handler calls requireFundMember(fundId)?}
  NeedsMember -- Yes --> IsAdminOrMember{role = Admin OR FundMember row exists?}
  IsAdminOrMember -- No --> R403b["403 Forbidden"]
  IsAdminOrMember -- Yes --> Proceed
  NeedsMember -- No --> Proceed
```

`middleware.ts` sits before all of this and only answers "is there a session cookie at all"; it redirects to `/login` if not, but every box after "HasSession" above runs inside the route handler or server action itself, never in middleware.

## 11. State diagrams

### Obligation

```mermaid
stateDiagram-v2
  [*] --> Open: created
  Open --> PartiallySettled: settlement amount < remaining
  Open --> Settled: settlement amount = full remaining
  PartiallySettled --> PartiallySettled: another partial settlement
  PartiallySettled --> Settled: remaining balance reaches zero
  Settled --> [*]
```

### Earmark

```mermaid
stateDiagram-v2
  [*] --> Open: created
  Open --> Open: deposits and releases
  Open --> Closed: close requested, balance = 0 (EAR-3)
  Closed --> [*]
```

### Fund

```mermaid
stateDiagram-v2
  [*] --> Active: created
  Active --> Archived: archive (FND-2)
  Archived --> Active: unarchive
  Archived --> [*]
```

### User

```mermaid
stateDiagram-v2
  [*] --> MustChangePassword: created by Admin (AUTH-4)
  MustChangePassword --> Active: first sign-in password change
  Active --> Locked: 5 failed sign-ins (AUTH-3)
  Locked --> Active: 15 minutes elapse, or Admin reactivates
  Active --> Deactivated: Admin deactivates (AUTH-5)
  Deactivated --> Active: Admin reactivates
  Active --> [*]
```
