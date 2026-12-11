# ADR 0007: Global roles (Admin/Viewer) in v1, not per-fund roles

This records why Naego v1 has two global roles rather than a role scoped to each fund.

**Last updated:** 2026-12-11

## Status

Accepted. Open to revisiting; see `docs/PRD.md` §10, open question 5.

## Context

A per-fund role model (e.g. someone who is an admin of Fund A but only a viewer of Fund B) is more flexible, but it is also more to design and test correctly, and the two funds being seeded for this build (Axa Mansard Savings, Providus Bank Savings) are both administered by the same one or two people. `FundMember` already exists to grant a *viewer's* access to specific funds (FND-4); the open question is only whether write access should also be scoped per fund.

## Decision

Keep two global roles, Admin and Viewer, for v1. Admin can write to every fund; Viewer can read only the funds they are a `FundMember` of. Fund-scoped admin rights are out of scope for v1.

## Consequences

- Simpler authorization code: `requireAdmin()` is a single role check, with no fund id involved, and `requireFundMember(fundId)` only needs to additionally allow any Admin through.
- If a future fund set needs someone who can administer one fund but not another, this ADR's decision needs revisiting: likely by adding a per-`FundMember` role field (e.g. `Viewer` | `Editor`) rather than reworking the whole model, since `FundMember` already scopes access per fund per user.
- Until then, every admin effectively has full write access to every fund, which is acceptable because, in practice, the people holding Admin accounts are the same people who already have signing authority over every seeded fund.
