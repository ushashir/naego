# ADR 0003: Money as BigInt minor units (kobo)

This records why every monetary amount in Naego is stored and computed as a `BigInt` count of minor units, never a floating-point number.

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

Naego sums and compares money constantly: balances, shares, obligation remainders. IEEE 754 floating point (JavaScript's `number`) cannot represent most decimal fractions exactly, so repeated addition of amounts like 0.1 accumulates visible error, which is unacceptable for a ledger that people reconcile against a bank statement down to the naira.

## Decision

Every amount is a `BigInt` count of minor units (kobo: 1 naira = 100 kobo). Postgres stores it as `bigint`. It is never converted to a JS `number` for arithmetic. Over JSON, it is sent as a decimal string (`"15000000"`), since `JSON.stringify` cannot serialize a `BigInt` natively and large values could otherwise lose precision if coerced to `number`. `lib/money.ts` is the single place that parses user input (including the "100k" shortcut) and formats a value for display; no other module does money arithmetic.

## Consequences

- Every sum, comparison, and the analytics SQL itself is exact; there is no floating-point drift to explain to a user reconciling against a statement.
- Every API schema, form input, and chart data point must go through `lib/money.ts`'s conversions; a shortcut that reads `amount` as a plain JS number anywhere is a bug, and this should be caught by TypeScript's type for money fields (a branded type or `bigint`, not `number`) plus a lint rule if one proves necessary.
- Charting libraries (ECharts) take numbers, not BigInts, so chart data is converted to `number` only at the last step, for display, after all arithmetic is done in BigInt.
