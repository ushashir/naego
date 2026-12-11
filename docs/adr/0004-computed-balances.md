# ADR 0004: Balances are computed, never stored

This records why Naego never persists a balance column anywhere, and instead computes every balance from `Transaction` rows at query time.

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

A stored balance (on `Fund`, `Contributor`, or `Earmark`) would need to be kept in lockstep with every create, edit, delete, and restore of every transaction that touches it, including the historical edits and soft-delete/restore flows required by TXN-2 and TXN-3. Any missed update path is a silent, hard-to-detect bug: the dashboard would show a number that no longer matches the ledger.

## Decision

No balance is ever stored. `docs/DATA-MODEL.md` §7 defines core balance, earmark balance, account balance, and contributor share as formulas over `Transaction` (and `ObligationSettlement`) rows. The analytics endpoint and the ledger's running-balance column both compute these at query time, from the same underlying rows.

## Consequences

- The dashboard, the ledger, and a CSV export can never drift from each other or from the ledger itself, because there is nothing to drift: there is one source of truth (the rows) and any number of views over it.
- A new transaction, an edit, a soft delete, or a restore are each a single-table write with no secondary balance update to keep correct, which is also what makes TXN-2/TXN-3 safe to implement without a reconciliation job.
- The cost is computation at read time instead of write time. `docs/PRD.md` §9 sets a performance target (analytics under 300ms p95 at 10,000 entries) precisely because this trade was made; `docs/DATA-MODEL.md` §8's indexes (`(fundId, valueDate)`, `(fundId, contributorId)`) exist to keep that query fast without needing a cache or a stored aggregate.
- If a future fund's row count outgrows what this query can do fast enough, the next step is a materialized view refreshed by the daily cron, not a stored, independently-updated balance column; that preserves "balances derive from the ledger" while adding a cache in front of it.
