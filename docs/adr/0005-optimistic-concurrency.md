# ADR 0005: Optimistic concurrency on deals

Status: Accepted (mechanism since the deals domain; races pinned by CRM-072).

## Context

Deals are edited from list views, detail pages, the board and automations —
often with two writers on the same record (owner + manager, user + automation).
Pessimistic locking would serialize an interactive UI around database locks;
last-write-wins would silently discard someone's pipeline change. The conflict
needs to surface to the user with both versions visible, not to either writer
invisibly.

## Decision

One integer `version` per deal (default 1). Every mutating write checks
`where id = $1 and version = $expected` in the same statement that bumps it;
a mismatch returns 409 `VERSION_CONFLICT` and writes nothing (AGENTS.md §7).
The move RPC checks archived state before the version, so a move issued after
an archive wins `DEAL_ARCHIVED` instead of a misleading version error.

- Losers are never merged automatically: the UI shows the review panel with
  what changed, and the user applies their edits on top of the latest version
  or discards them (CRM-023 QA F1; `deal-conflict` e2e pins the keyboard flow).
- The 3-way parallel PATCH race proves the rule: exactly one 200 + two 409s,
  a single version bump, winner's data only — counts and consistency asserted,
  never which writer wins (D-113).
- The version column stays deal-scoped: deals are the only entity with
  multi-surface concurrent writes worth the machinery. Other entities use
  ownership/capability checks, not versions.

## Consequences

- No lost updates, no locks held across user think-time; conflicts resolve
  explicitly by the person who can judge them.
- Clients must send `expectedVersion` and handle 409 as a normal outcome (review
  UI), not an error to retry blindly — retrying the same version fails the
  same way.
- Cost: one column plus one predicate per mutating deal statement; a small
  review UI to maintain.
- Trigger to extend (named, not scheduled): another entity growing genuine
  multi-writer conflicts with silent-loss risk — then it gets its own version
  column and 409 path, not a shared framework.
- Rejected: pessimistic locking (locks across interactive sessions),
  last-write-wins (silent loss), compare-and-swap on every table (machinery
  without the multi-writer evidence).
