# Performance — query review (CRM-075)

Audit of repositories, services, workers and web data fetching for N+1, unbounded
and duplicate queries, plus the one fix it produced. Index review is CRM-076;
search/dashboard optimization is CRM-077/078.

## Finding F-075-1: duplicate `GET deal` per detail page load — fixed

`apps/web/app/app/deals/[dealId]/page.tsx` fetches the deal in both
`generateMetadata` and the page body. `getDeal` was the only shared fetcher NOT
wrapped in React `cache()` (`getOrganizationContext`, `getCurrentMembership`,
`listPipelines`, `listOrganizations` all are), and `lib/api/request.ts` sets
`cache: "no-store"`, so `cache()` is the only dedup layer. Every deal page load
issued the identical `GET /api/v1/organizations/:orgId/deals/:dealId` twice.

Fix: `getDeal` is now `cache()`-wrapped (`apps/web/features/deals/api.ts`),
following the neighbouring convention. Measured through the API access log with
dev servers running (sign up → create org → create deal → load deal page):

- before: 2 identical `GET .../deals/:id` per page load;
- after: 1 (related lists — activities, tasks — were single bounded queries in both runs).

`cache()` only dedupes inside a request scope, so no unit test can pin this —
the e2e regression run below is the guard. Convention going forward: every
single-record getter in `features/*/api.ts` must be `cache()`-wrapped (mutations
never are).

## Reviewed, no change

- **All API lists are bounded.** Limit+1 keyset pagination (`companies`, `contacts`,
  `deals`, `tasks`, `activities`, `audit`, `organizations`) or RPC `p_limit`
  (`members`, `invitations`, pipelines); outbox claims clamp to 1–1000 per tick
  (CRM-068). No unbounded `select`.
- **Aggregates run in SQL.** Dashboard is one `get_dashboard(org)` RPC; money sums
  and counts never cross the wire as row lists (D-053). Global search is three
  parallel, individually limited selects merged in memory.
- **No N+1 in services.** Each request issues one list query; detail views embed
  links via joins (`SELECT_WITH_JOINS`) or single-query RPCs (`list_members`
  joins `profiles`). Read-then-write pairs (ownership check → write) are
  necessary authorization, not N+1: they run once per request, never per row.
- **Worker writes are batched and bounded.** Imports parse in 500-row batches with
  one insert per batch and one `IN` duplicate lookup per batch; automation sweeps
  settle executions bounded per event; the dispatcher claims at most 100 rows per
  tick and publishes sequentially (backpressure, not fan-out).
- **Web layout/page sharing holds.** `getOrganizationContext`,
  `getCurrentMembership`, `listPipelines` and `listOrganizations` are
  `cache()`-wrapped, so layout + page + metadata share one call each. Detail
  fetches that are independent run in `Promise.all` (deal/company/contact pages,
  search fan-out); sequential awaits are genuinely dependent (context → record).
- **Board fan-out is accepted.** The pipeline board issues 6 parallel bounded
  (`COLUMN_LIMIT=50`) per-stage queries — one latency hit, and per-column
  newest-50 semantics a single unfiltered query could not preserve without
  over-fetching. Not N+1 (stage count is fixed, each query bounded).

## Conventions (enforced by review, not by lint)

1. Single-record web getters: `cache()`-wrapped. Mutations: never.
2. Every list endpoint: keyset pagination with a server-enforced maximum page size.
3. Aggregates in SQL; no full-table pulls into JS (dashboards, search).
4. One list query per request in services; enrichment via joins, not per-row lookups.
