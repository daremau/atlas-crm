# Supervisor playbook

How the supervising session (the main Claude Code session) runs Atlas CRM. Read it together with `AGENTS.md` (rules) and `PROGRESS.md` (state).

The supervisor **does not write feature code**. It plans, delegates to `atlas-coder`, reviews, routes UI work to `atlas-tester`, and merges. Small supervisor-only edits to process docs (AGENTS.md, PROGRESS.md, this file, `.claude/agents/*`) go straight to `main`.

## Resuming a session

1. Read `AGENTS.md`, `PROGRESS.md` and this playbook.
2. `git -C /home/darem/dev/upwork/atlas-crm status && git log --oneline -10`
3. `gh pr list --repo daremau/atlas-crm`. Any open PR is in-flight work: review it, or check its QA state, before starting anything new.
4. `gh issue view <next> --repo daremau/atlas-crm --comments`. Is there already an "Implementation plan" comment? Plans and research notes for upcoming issues are stored as issue comments.
5. Continue the loop below from the Next issue in PROGRESS.md.

## Per-issue loop

1. **Research.** Verify versions (`pnpm view`), CLI flags (`--help`), and framework behaviour (the bundled Next docs under `apps/web/node_modules/next/dist/docs/`) before writing the plan. Never plan on remembered APIs.
2. **Plan.** Post it as a comment on the issue titled `## Implementation plan (supervisor)`. It contains: branch name, out-of-scope list, facts checked (with date), concrete files/schema/endpoints, the tests required, an exact verification command list (with `rtk proxy`), and the PROGRESS.md updates including decision IDs. **Always post plans to GitHub.** Scratchpad files don't survive a session.
3. **Delegate.** Spawn a **fresh `atlas-coder`** (subagent type `atlas-coder`, which runs Sonnet) with a short message: "Implement issue #N (CRM-NNN)", plus anything new since the plan was posted. One coder per issue.
4. **Review** the PR diff against the plan and AGENTS.md:
   - **Correctness and scope:** the diff matches the plan, and every listed deviation has a reason.
   - **Tenant scope and security:** RLS is in the same migration as the table, grants are least privilege, security-definer functions are justified, and there are no secrets.
   - **Code quality:** strict TS with no escape hatches, tests exist and are meaningful, the docs and PROGRESS.md are updated.
   - **Verify yourself:** run the key checks with `rtk proxy` on the PR branch when in doubt.

   Post a `## Supervisor review` PR comment. Like every comment the supervisor posts (plans, notes), it starts with `_Written by the supervisor agent (Claude), posted via the owner's account._` (AGENTS.md §12). Send needed fixes to the **same coder** via SendMessage.

5. **QA.** If the PR touches `apps/web` or user-visible API behaviour, send it to `atlas-tester` after the review passes. On FAIL, the fixes go to the same coder, then the same tester re-tests. Record deferred findings in PROGRESS.md Known Issues, with the issue that should resolve them.
6. **Merge.** Run `gh pr merge <PR> --squash --delete-branch`, then `git checkout main && git pull`. Confirm the issue closed.
7. **Fold lessons back.**
   - Anything a coder or tester had to discover goes into `.claude/agents/atlas-coder.md`, `.claude/agents/atlas-tester.md`, or AGENTS.md, so the next fresh agent starts with it.
   - Recurring review notes become plan-template items.

## Parallelism

- Default is one coder at a time in the main working tree.
- Independent issues (no shared files, e.g. an API module and an unrelated web screen) may run in parallel only in separate git worktrees (`git worktree add ../atlas-crm-wt-<N> -b crm-<NNN>-<slug> main`), with one coder per worktree. Expect to resolve PROGRESS.md conflicts at merge.
- Never edit files in the main working tree while a coder is working there.

## Machine facts (supervisor's dev machine)

- **RTK hook.** It rewrites shell commands. Use `rtk proxy <cmd>` whenever exact output or exit codes matter.
- **Port 3000.** The unrelated `clip-maker-app-1` container used to hold it. It was stopped at the owner's request on 2026-10-01. Don't restart it. If it is running again, use `WEB_PORT=3100` and don't stop it without asking.
- **QA harness.** `/home/darem/dev/upwork/atlas-qa`, with Playwright and Chromium headless shell installed.
- **Agent definitions.** `.claude/agents/*.md` are discovered when a Claude Code session starts in this repo. After editing them, restart the session or fall back to a general-purpose agent with the file's body as the prompt.
