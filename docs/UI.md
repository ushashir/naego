# Naego: UI

This document maps Naego's screens, what each is for, its main components, and its empty and error states. Visual design uses shadcn/ui components on Tailwind; charts are Apache ECharts via `echarts-for-react`.

**Last updated:** 2026-12-11

## 1. Sitemap

```mermaid
flowchart TD
  Login["/login"] --> Home["/ (home)"]
  Home --> FundDash["/funds/:id (dashboard)"]
  Home --> AdminUsers["/admin/users"]
  Home --> AdminLog["/admin/activity"]

  FundDash --> Ledger["/funds/:id/ledger"]
  FundDash --> Earmarks["/funds/:id/earmarks"]
  FundDash --> Earmark["/funds/:id/earmarks/:earmarkId"]
  FundDash --> Obligations["/funds/:id/obligations"]
  FundDash --> Settings["/funds/:id/settings"]
  Ledger --> TxnHistory["transaction history tab"]

  AdminUsers --> ChangePassword["/account/change-password"]
```

## 2. Screens

| Screen | Purpose | Main components |
| --- | --- | --- |
| `/login` | Sign in; shows lockout message if locked | Form (email, password), error banner |
| `/account/change-password` | Forced on first sign-in (AUTH-4) and available any time (AUTH-6) | Form, "sign out of all sessions" action |
| `/` (home) | List every fund the user can see, with balance and last activity | Fund cards/table, "new fund" button (Admin) |
| `/funds/:id` (dashboard) | KPI row, charts, contributor table, insights; the fund's main screen | KPI row, CH-1..CH-7 charts, contributor TanStack Table, insights strip |
| `/funds/:id/ledger` | Full transaction list: filter, sort, paginate, running balance | TanStack Table, filter bar, quick-add row, receipt viewer |
| `/funds/:id/earmarks` | List of earmarks with progress | Cards with progress bars |
| `/funds/:id/earmarks/:earmarkId` | One earmark's deposits, releases, balance, progress, due date | Mini ledger, progress bar |
| `/funds/:id/obligations` | Open and settled obligations, net position per contributor | Table, settle action |
| `/funds/:id/settings` | Fund fields, members, categories, feature toggles (Admin) | Form, member list with add/remove |
| `/admin/users` | Create, promote, demote, deactivate users (Admin) | Table, create-user dialog |
| `/admin/activity` | Activity log with filters; a per-transaction tab reuses this list, scoped to one entity | Table, filter bar |

## 3. Dashboard wireframe

```
┌──────────────────────────────────────────────────────────────────┐
│ Naego   Axa Mansard Savings ▾                      Bunmi ▾ (You) │
├──────────────────────────────────────────────────────────────────┤
│ [Account balance]  [Core pot]  [Contributed]  [Interest ▲yield]  │
│ [Parked in earmarks (n)]        [Open obligations: to fund | between] │
├──────────────────────────────────────────────────────────────────┤
│  Cumulative balance (CH-1)          │  Monthly contributions (CH-2) │
│  ╱▔▔▔╲___╱▔▔▔▔▔                     │  ▇▇ ▇▇ ▇▇ ▇▇ ▇▇ ▇▇  ┄ target  │
├──────────────────────────────────────┴───────────────────────────┤
│  Share of contributions (CH-3)       │  Cumulative by contributor (CH-4) │
│  ◔ pie                               │  two rising lines                 │
├────────────────────────────────────────────────────────────────────┤
│  Insights: "Bunmi contributed 64% of the core pot." "November was   │
│  the highest month at 835k." "Typed total and computed total differ │
│  by 5k." [view as table]                                            │
├────────────────────────────────────────────────────────────────────┤
│  Contributor            Total     Share  Count  Avg   Last   Owes/Owed │
│  ● Bunmi               2,311k     64.2%    8   289k   Dec 31    —      │
│  ● Usha                1,290k     35.8%    9   143k   Oct 31  owes 140k│
└────────────────────────────────────────────────────────────────────┘
```

For a `SharedWallet` fund, "Spending by category" (CH-7) and "Monthly contributions" swap priority: spending leads, contributions move down, matching the style note in `docs/PRD.md` §6.1.

## 4. Empty and error states

| Situation | What's shown |
| --- | --- |
| A new fund with no transactions | KPI row shows zero everywhere; charts show "No transactions yet" with an "Add a transaction" button (Admin) instead of an empty chart. |
| A viewer with no fund memberships | Home page shows "You don't have access to any funds yet. Ask an admin to add you." |
| Ledger filter matches nothing | Table shows "No transactions match these filters" with a "Clear filters" link. |
| Analytics endpoint errors (e.g. 500) | KPI row and charts show a retry state, not a blank page; the rest of the page (fund name, nav) still renders. |
| A 403 from any API call | Toast: "You don't have access to this." No stack trace or internal detail shown. |
| A 409 on save (stale version) | Inline banner: "This record changed since you loaded it." with a "Reload" button that re-fetches and keeps the user's unsaved text in a draft, where practical. |
| CSV import dry run with errors | Row-level table: line number, status, message; only valid rows are selectable for commit. |
| Earmark close attempted with a nonzero balance (EAR-3) | Dialog: "This earmark still has {amount} in it. Release it before closing." |

## 5. Accessibility

Every chart has a "view as table" toggle next to it, which renders the same series as an actual `<table>` with headers, for screen readers and for anyone who prefers numbers to a chart. Colour is never the only signal: contributor colours in charts are paired with a label or pattern, and status (locked, archived, settled) is shown with text or an icon, not colour alone. Forms use labelled inputs and visible focus states from shadcn/ui's defaults. Full checklist in `docs/SECURITY.md` §6 (WCAG 2.1 AA mapping).
