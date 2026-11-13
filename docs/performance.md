# Performance — query review (CRM-075) + index review (CRM-076)

## CRM-075: findings + fix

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

## CRM-076: index review (EXPLAIN ANALYZE)

Dataset (ad-hoc, never committed — #87 owns the real seed): 2 orgs × 5k deals, 200
contacts/companies and 2k tasks per org, generated with `generate_series` after `ANALYZE`.
All queries below run as an org member, so RLS applies exactly as in production. The one
structural gap the audit found (`list_deals(p_pipeline_id)` with no `(organization_id,
pipeline_id)` index) was measured rather than assumed.

| #        | Query                                                      | Plan shape (5k rows/org)                                                  | Verdict                                                     |
| -------- | ---------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Q1       | deals by pipeline, `created_at desc`, limit 51             | org-prefix index scan + 5000× `pipelines_pkey` probes; 82ms / 57k buffers | Finding F-076-1 (no schema change — see below)              |
| Q2       | deals by stage (board column), `updated_at desc`, limit 51 | stage bitmap + nested loop; 10ms / 5k buffers                             | OK                                                          |
| Q3       | deals value range                                          | `deals_org_value_idx` index-only scan; 41ms pre-ANALYZE                   | OK (stale-stats number; index used)                         |
| Q4       | contacts trigram search                                    | bitmap on org prefix; 2.4ms                                               | OK                                                          |
| Q5       | tasks open by due                                          | 1.6ms                                                                     | OK                                                          |
| Q6       | `get_dashboard` aggregate                                  | 71k buffers / 125ms                                                       | Recorded for CRM-078 (optimization mandate, not this issue) |
| Q7       | `find_import_duplicates` inner query                       | bitmap heap scan, 20 buffers                                              | OK                                                          |
| R3/R4/R5 | activities-by-deal, audit-by-org, contacts-by-name keysets | index(-only) scans, 0.3–0.7ms                                             | OK                                                          |
| R1/R6    | pipeline filter without RLS (superuser control)            | new index picked, 0.115ms                                                 | Proves the access path; RLS is what defeats it              |

### F-076-1: pipeline-filtered deal list misplanned under RLS — documented, not indexed

The `pipelines_pkey` probe costs 7 buffers and runs once per candidate deal row
(5000 probes = 35k buffers) because the planner believes the query matches ~2 rows:
per-row RLS policy quals (`private.is_org_member(organization_id)`, stable function
of a column) get default selectivity, and the RPC's `p_x is null or col = p_x`
OR-pattern compounds it — even with literal values and fresh stats (extended
statistics tried, no plan change). A tested `(organization_id, pipeline_id,
created_at desc, id desc)` index is optimal in the no-RLS path (0.115ms) but never
chosen under RLS, so shipping it would be pure write amplification. No migration.

Revisit trigger: multi-pipeline orgs (today exactly one default pipeline exists —
the filter is nearly vacuous, which is why this stays a finding and not a fix),
or a CRM-078 RPC restructure (e.g. drive from the 1-row pipelines side). If RLS
estimation ever improves, re-measure Q1 before assuming the index.

### Conventions (reaffirmed)

Every filter/sort path has a tenant-leading index; keysets match their ORDER BY
exactly (verified R3/R4/R5 above). New query shapes must arrive with their EXPLAIN,
measured as a member (RLS on), or the index does not land.

## CRM-077: search benchmark (measure → optimize → re-measure)

Environment: local Supabase + API on this laptop (Fedora, Docker), 2 orgs with
10.2k contacts / 2.2k companies / 5k deals each after `ANALYZE`, measured as an org
member (RLS on, exactly like production). Ad-hoc `generate_series` data, wiped with
`pnpm db:reset` afterwards — #87 still owns the committed seed.

| #   | Query (limit 10, repository-exact)                           | Plan shape                                                          | Time                   |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------- | ---------------------- |
| S1  | companies 1-char (`%e%`)                                     | `companies_org_name_idx` ordered scan, early stop                   | 0.3 ms                 |
| S2  | companies typical (`%acme%`, 200/2200 match)                 | org-prefix bitmap + filter + top-N sort                             | 19.9 ms                |
| S3  | contacts name (`%hopp%`)                                     | org-prefix path, 10 rows out                                        | 2.7 ms                 |
| S4  | contacts email (`%acme-corp%`, ~3600 match — synthetic skew) | org-prefix bitmap over 10.2k rows + filter + sort                   | 65.7 ms                |
| S5  | contacts 1-char (`%a%`)                                      | ordered scan, early stop                                            | 0.2 ms                 |
| S6  | deals typical (`%perf deal a 1%`, 0 match)                   | org-prefix bitmap, 5k rows filtered                                 | 31.6 ms                |
| S7  | contacts no-match                                            | org-prefix bitmap over 10.2k rows                                   | 61.3 ms                |
| S8  | selective trigram, member vs superuser                       | member: org bitmap + sort, 67 ms / superuser: ordered scan, 0.26 ms | estimates, not indexes |

End to end (`GET /search`, member JWT, warmed): typical `q=hopp` ≈ 57 ms,
1-char `q=a` ≈ 14 ms — JWT verification and three parallel selects dominate at
this scale, not the table access.

Verdict: no change. The trigram GINs exist and are valid (the no-RLS control
uses ordered/unique btrees where they fit the sort), but under RLS the planner
underestimates matches by orders of magnitude (same `is_org_member`
mechanism as F-076-1) and prefers scan-the-org-prefix + filter + sort. At
10k rows/org the worst single select is 67 ms and end-to-end stays under
100 ms — no user-facing breach, so no product change (e.g. a minimum query
length) and no index churn: every needed index already exists. Trigger for
action: 100k+ rows/org or measured search p95 > 500 ms — then the work is
estimate repair (CRM-078 territory), not more indexes.

## CRM-078: dashboard breakdown (analyze, optimize only if justified, re-measure)

Environment: same as CRM-077 (local Supabase, 2 orgs × 5k deals + 2k tasks after
`ANALYZE`, member RLS context), wiped with `pnpm db:reset` afterwards.

| #   | Scalar subquery                                       | Plan shape                                            | Time    |
| --- | ----------------------------------------------------- | ----------------------------------------------------- | ------- |
| D0  | whole `get_dashboard` RPC                             | 8 scalars, one round trip                             | 80.4 ms |
| D1  | open pipeline value (`sum`)                           | bitmap on `(org, stage)` + nested loop, 834 rows/loop | 18.1 ms |
| D2  | closing-this-month count                              | same shape, date-bounded                              | 5.8 ms  |
| D3  | overdue tasks count                                   | 3.7 ms                                                | 3.7 ms  |
| D4  | deals by stage (left join, 6 groups)                  | bitmap + nested loop, 833 rows/stage                  | 28.8 ms |
| D5  | revenue by month (6 buckets, `date_trunc(closed_at)`) | 5.7 ms                                                | 5.7 ms  |
| D6  | recent deals (limit 5)                                | 0.2 ms                                                | 0.2 ms  |
| D7  | tasks due soon (limit 5)                              | 0.3 ms                                                | 0.3 ms  |

Verdict: no change. Every subquery uses its index (`deals_org_stage_idx`,
task status/due, keyset orderings); row estimates read 6× low (the same RLS
`is_org_member` selectivity effect as F-076-1/F-077) but the plan shapes are
already optimal, so there is nothing to fix at this scale — combining the
OPEN-stage scans would save one pass over the same rows at the cost of a less
auditable query, and materialization would trade freshness for a sub-second
dashboard. Trigger for action: dashboard p95 > 500 ms or 100k+ rows/org.

## CRM-079: import stress test (10 MiB CSV, true path)

Environment: this laptop (Fedora, 16 vCPU, 16 GiB RAM), Node v24.15.0, local
Supabase (Docker) + Redis, API + worker dev servers. CSV generated deterministically
(`random.seed(79)`; one-off script, not committed): 10,485,599 bytes (< 10 MiB cap),
231,394 rows, all valid. Path: API multipart upload → Storage → BullMQ → worker
streaming handler (500-row batches) → completion poll.

| Measure                               | Value                                         |
| ------------------------------------- | --------------------------------------------- |
| File                                  | 10,485,599 bytes, 231,394 rows                |
| Upload (`POST /imports`, 201)         | 150 ms                                        |
| End to end (upload → COMPLETED poll)  | 35.2 s (~6,600 rows/s sustained, no slowdown) |
| Result                                | `COMPLETED`, 231,394 successful, 0 failed     |
| Worker peak RSS (VmHWM)               | 354 MB                                        |
| API peak RSS (VmHWM)                  | 248 MB                                        |
| Small-file control (10k rows, 0.4 MB) | 3.1 s, worker HWM unmoved                     |

Verdict: no change. Memory is batch-bounded, not file-bound — a 23× smaller file
did not move the worker high-water mark, and throughput holds flat across
456 batches (progress logs every 500 rows, reject report only on failures).
A first run with 7,653 rejects turned out to be a generator bug (space in
synthesized emails: `yann.von neumann24@…`), which usefully proved the reject
path at volume (report written, run still COMPLETED). Trigger for action:
p95 import duration regression or OOM-class peaks on the same 10 MiB shape.
