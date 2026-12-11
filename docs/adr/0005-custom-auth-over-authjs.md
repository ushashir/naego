# ADR 0005: Custom auth over Auth.js

This records why Naego implements its own auth (JWT + Argon2id + rotating refresh tokens) instead of using Auth.js (NextAuth) or a hosted auth provider.

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

Naego's sign-in model is deliberately narrow: email + password only, accounts created by an admin (no self-service sign-up, AUTH-4), a specific lockout policy (AUTH-3), and refresh-token reuse detection that revokes a whole token chain. There are no social logins and no magic-link email flow in v1. Auth.js is built around a wide range of providers and session strategies that Naego does not use, and reuse-chain revocation is not a built-in pattern there.

## Decision

Implement auth directly: `jose` for signing/verifying JWTs, `@node-rs/argon2` for password hashing, a `RefreshToken` table with hash-only storage and rotation, and small helpers (`requireAdmin`, `requireFundMember`) that every handler calls explicitly.

## Consequences

- Full control over the exact lockout, rotation, and reuse-detection behaviour the product spec asks for, with no library abstraction to work around.
- The team owns the correctness of this code; `docs/SECURITY.md` and `docs/TESTING.md`'s acceptance checks (stale-token reuse revokes the chain, lockout after 5 attempts) exist specifically because this is now Naego's responsibility, not a library's.
- Adding a new sign-in method later (e.g. a social login) is more work than it would be with Auth.js, since there's no provider abstraction already in place. This is accepted as unlikely in v1's scope (self-service sign-up is explicitly a non-goal).
