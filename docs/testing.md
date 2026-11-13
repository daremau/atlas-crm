# Testing

Six harnesses, each catching what the others cannot. Rules first, commands
after — every command below was executed while writing this.

## Layers

| Layer            | Where                                                                                                                       | Tool                                      | Runs against                                                          | Catches                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit             | `*.test.ts` next to the code                                                                                                | Vitest (`pnpm test:unit`, 17 turbo tasks) | Nothing external (mocks at the boundary)                              | Domain logic, schemas, permissions helpers, money guards                                                                                    |
| DB               | `supabase/tests/*.test.sql` (23 files, 823 tests)                                                                           | pgTAP (`pnpm db:test`)                    | Local Supabase DB                                                     | Constraints, triggers, RLS policies, RPC behavior, catalog tripwires (RLS on every table, no bare `auth.uid()`, pinned `search_path`)       |
| Integration      | `apps/api/test/*.int.test.ts` (40 files, 744 tests), `apps/worker`, `@atlas/queue`                                          | Vitest (`pnpm test:integration`)          | Local Supabase + Redis, real signed-in users                          | Repositories, guards, services, outbox/dispatcher, worker jobs, tenant isolation both via API and direct RLS                                |
| Tenant isolation | `apps/api/test/tenant-isolation/` (+ `README.md`)                                                                           | Vitest, same command                      | Local Supabase, Org A vs Org B users                                  | Cross-tenant reads/writes/deletes at both layers, anon drift over all tables                                                                |
| E2E              | `apps/web/tests/e2e/` (19 files)                                                                                            | Playwright (`pnpm test:e2e`)              | Full local stack; `E2E_PROD=1` serves production builds (the CI path) | User journeys, validation/empty/loading/error states, axe serious/critical, keyboard-only flows, responsive viewports, console errors + 5xx |
| Contract / guard | `loading-states.test.ts` (auto-discovers every `loading.tsx`), `no-service-role.test.ts`, `authz-inventory` + `route-audit` | Vitest                                    | Source tree / running app                                             | Loading-fallback consistency, service-role key in browser code (build failure), route↔capability drift (rewrites the doc region)            |

## Rules (enforced, not suggested)

- RLS tests use **real users signed in through local Supabase Auth** with
  publishable-key clients — the production path, not mocks (`packages/testing`
  helpers).
- Deterministic and independent: no ordering dependencies, no reliance on demo
  seed data (e2e/integration create their own orgs; only demo walkthroughs use
  the seed).
- Never commit `.only`/`.skip`. Never delete or weaken a failing test to make
  CI green — fix the code, or fix the test with the reason in the commit.
- Every bug fix ships with a regression test; every tenant table/endpoint
  ships with cross-tenant tests in the same issue.

## Commands

```bash
pnpm install            # workspace install
pnpm infra:start        # Supabase local + Redis (needed for everything below)
pnpm env:local          # per-app .env files from local Supabase
pnpm db:reset           # recreate DB from migrations + deterministic seed
pnpm db:test            # pgTAP suites
pnpm db:lint            # SQL function lint (warnings fail)
pnpm test:unit          # Vitest unit suites (17 tasks)
pnpm test:integration   # API + worker + queue integration (needs infra)
pnpm test:e2e           # Playwright, dev servers (needs infra)
E2E_PROD=1 pnpm test:e2e  # CI path: production builds first
pnpm test:coverage      # V8 report (text + HTML), report-only, no thresholds
pnpm lint && pnpm typecheck && pnpm build   # minimum bar before every commit
```

CI (`e2e` job) runs the full Playwright suite with one CI-only retry for
cold-start flakes; a genuine bug fails the retry deterministically. Coverage is
report-only by design (D-108).
