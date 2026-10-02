# Contributing to Atlas CRM

The full rules live in [AGENTS.md](AGENTS.md). This file is the short version for people opening a PR. If the two disagree, AGENTS.md wins.

Before starting, read [AGENTS.md](AGENTS.md), then [PROGRESS.md](PROGRESS.md) (current state and decisions). The specification is [docs/implementation-plan.md](docs/implementation-plan.md).

## Workflow

Work is tracked as GitHub issues in `daremau/atlas-crm`. Issue **#N is CRM-N** (for example #24 is CRM-024). See [AGENTS.md §2](AGENTS.md) for the roles.

1. The supervisor posts an implementation plan as a comment on the issue.
2. Branch from an up-to-date `main`, named `crm-NNN-short-slug`:

   ```bash
   git checkout main && git pull
   git checkout -b crm-024-stage-move
   ```

3. Implement the plan. If you must deviate, make the smallest sensible choice and list it under **Deviations** in the PR.
4. Update the docs and [PROGRESS.md](PROGRESS.md) (tick the issue, update **Next**) in the same commit that completes the issue.
5. Open a PR whose body contains `Closes #N`. Never push directly to `main`.
6. Review, then a squash merge by the supervisor. Authors do not merge their own PRs.

## Commit conventions

Conventional Commits, scoped by area, with the issue ID in the subject ([AGENTS.md §12](AGENTS.md)):

```text
feat(deals): add transactional stage move RPC (CRM-024)
```

Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`, `perf`, `build`. Never commit `.env*` files (except `.env.example`) or secrets.

## Before opening a PR

Run the minimum verification set from [AGENTS.md §5](AGENTS.md):

```bash
pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build
```

Also run `pnpm format:check`. Add `pnpm test:integration` for changes touching migrations, RLS, RPC functions, repositories, guards, or the worker.

Today `pnpm test:unit` and `pnpm test:integration` do not exist yet (they arrive with CRM-006 and CRM-015). Until then, run the commands that do exist: `pnpm lint && pnpm typecheck && pnpm build && pnpm format:check`. The status of every command is in the AGENTS.md §5 table.

## Pull request body

The template in [.github/pull_request_template.md](.github/pull_request_template.md) is filled in automatically. Its sections:

- **Summary**: what changed and why. Include `Closes #N`.
- **Verification**: the commands you ran and their results. Say what you could not run.
- **Deviations**: where you departed from the plan, and why.
- **Open questions**: anything the reviewer needs to decide.

## Definition of done and prohibited shortcuts

- Definition of done: [AGENTS.md §13](AGENTS.md)
- Prohibited shortcuts: [AGENTS.md §14](AGENTS.md)

An issue is not complete until every applicable item is verified. Never remove, skip, or weaken a failing test to make CI green.
