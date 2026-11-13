# Final engineering audit (CRM-110)

Full §61 quality gate executed on the current tree, 2026-11-13. Every number
below comes from an executed run; the environment is local Supabase + Redis on
the primary dev machine (Fedora, Docker), Node via `.nvmrc`.

## Gate results

| #   | Gate item                                                   | Result                                                                             |
| --- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | `format:check`                                              | PASS                                                                               |
| 2   | `lint` (17 tasks)                                           | PASS                                                                               |
| 3   | `typecheck` (17 tasks)                                      | PASS                                                                               |
| 4   | Unit tests (17 tasks)                                       | PASS                                                                               |
| 5   | Integration tests (queue 6, worker 22, api 744)             | 772/772 PASS                                                                       |
| 6   | RLS tests (pgTAP, 23 files)                                 | 823 PASS                                                                           |
| 7   | Cross-tenant tests (tenant-isolation suite, in integration) | PASS                                                                               |
| 8   | Worker tests (in integration)                               | 22/22 PASS                                                                         |
| 9   | Playwright (`E2E_PROD=1`, the CI path)                      | 183/184, 1 known flake — see below                                                 |
| 10  | Production build (10 tasks)                                 | PASS                                                                               |
| 11  | Migration from empty database (`db:reset` from scratch)     | PASS (twice)                                                                       |
| 12  | Deterministic seed (two resets, business columns + counts)  | Identical (768 lines)                                                              |
| 13  | Production Docker builds (api + worker)                     | Both build; both run (api healthy, worker heartbeats)                              |
| 14  | Security review                                             | PASS — no-service-role + authz inventory green, secret grep clean                  |
| 15  | Accessibility review                                        | PASS — axe serious/critical filter on every page scan, keyboard walkthroughs green |
| 16  | Documentation review                                        | PASS — all `docs/` + `README` links resolve, ADRs trace to decisions               |
| 17  | Coverage                                                    | Report-only by design (D-108), exit 0                                              |

E2E note: the single failure is the known deal-board error-banner focus assertion
(`Move Dismissible` not focused after dismiss) — flaked in CRM-080/092/093 CI
runs and passed on every re-run, including the isolated re-run for this audit
(see below). No app code changed since those passes; the retry is the guard.

## Per-concern verdicts

- **Authentication.** Supabase JWT verified locally (ES256 via JWKS); session
  cookies via `@ssr`; seed owner login returns an access token (CRM-087/088).
- **Authorization.** Capability map single-sourced in contracts; generated
  inventory matches the running app (19/19); route audit + matrix green.
- **Tenant isolation.** Composite FKs at the schema level; Org-A-vs-Org-B
  suites at API + RLS layers; anon drift tripwire; all green.
- **RLS.** Enabled on every table; helper-function policies; append-only audit;
  pgTAP catalog proofs green.
- **Transactions.** Atomic RPC table in `docs/database.md`; outbox atomicity
  rule holds (dispatcher + executor paths covered).
- **Concurrency.** Version check + 409 + review UI; 3-way parallel race pinned
  (one 200 + two 409s); ADR 0005 scopes it to deals with a named trigger.
- **Queues.** `JobQueue` interface + BullMQ adapter; boundary re-validation,
  `PermanentError` mapping, layered drain (ADR 0004).
- **Idempotency.** `event_deliveries` PK on `jobId`, claim-and-complete
  executions, batched import inserts with `on conflict` skip.
- **Security.** No service-role in browser (build test), no prod credentials in
  repo (grep clean), private buckets + traversal guard, hostile-CSV handling,
  rate limits fail-open, hardened cookies/headers (docs/security.md).
- **Tests.** 6 harnesses, enforced rules (real users, no `.only`, regression
  per fix) — docs/testing.md.
- **Performance.** Measured, not claimed: query review, index decisions with
  EXPLAIN, search/dashboard/import numbers with triggers (docs/performance.md).
- **Accessibility.** Full-ruleset axe serious/critical filter suite-wide,
  keyboard-only workflows end to end, viewport coverage 390/768/1440.
- **Documentation.** Architecture, database, authorization, testing,
  observability, security, performance, ADRs 0001–0005, portfolio README —
  links verified, claims traced.
