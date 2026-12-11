# ADR 0002: Neon PostgreSQL over a file store

This records why Naego's data lives in Neon PostgreSQL rather than a simpler file-based store (SQLite, a JSON file, a spreadsheet-backed store).

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

The data is a financial ledger: it needs transactions (so a write and its audit row commit together, or neither does), constraints (so a bad transaction type shape is rejected by the database, not just by application code), and a query engine capable of the analytics in `docs/DATA-MODEL.md` §8 (grouping, window functions, generated date series) without pulling every row into memory in TypeScript.

## Decision

Use Neon PostgreSQL, provisioned through the Vercel Marketplace integration, accessed through Prisma with `@prisma/adapter-neon`. Neon's serverless driver works over HTTP/WebSockets, which fits Vercel Functions better than a traditional long-lived TCP pool would.

## Consequences

- Full SQL available for the analytics query (`$queryRaw` with CTEs), CHECK constraints for the transaction-type rules, and real transactions (`$transaction`) for the audit-log guarantee.
- Database branching (one per PR preview, see `docs/DEPLOYMENT.md`) comes for free with Neon, which a file store would not offer.
- Adds a network dependency for every request that touches data, and a free-tier compute auto-suspend that can add latency after idle (acceptable for this app's traffic).
- If a future requirement calls for an embedded, zero-infrastructure store instead, the build prompt names Turso/libSQL as the documented fallback: swap the adapter and datasource, keep everything else.
