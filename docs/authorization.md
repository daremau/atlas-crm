# Authorization (CRM-055)

Every API endpoint, the guard on it, the capability it requires, and the roles that hold it —
reviewed endpoint by endpoint in CRM-055. The route table below is **generated** from the running
app (`discoverRoutes` + `rolesWith`), so it cannot rot: `authz-inventory.test.ts` regenerates it
and diffs against this file. Regenerate after changing routes or capabilities with:

`UPDATE_AUTHZ_INVENTORY=1 pnpm --filter @atlas/api exec vitest run src/organizations/membership/authz-inventory.test.ts`

Enforcement layers: global `AuthGuard` (JWT) → `OrganizationMembershipGuard` (non-members get
`404`, D-025) → `CapabilityGuard` (`@RequireCapability`, fails closed) → service checks on the
loaded record for `*.own` pairs (`canWriteOwned`, D-054/D-069) → RLS repeating the rule. The
capability map itself lives in exactly one place (`packages/contracts/src/authz.ts`); a lint rule
rejects role literals anywhere else. Row-level detail is in [`security/rls-audit.md`](security/rls-audit.md).

## Review notes

- `organization.read` guards pipelines, search, dashboard and `/me`: read-only or member-wide
  data where every role is intentionally admitted.
- `imports.*` and `activities.*` are held by every role, mirroring `companies.*`/`contacts.*`:
  small teams import and log together; per-record ownership still applies where the model has it.
- `*.write.own` routes admit `*.write.all` **or** `*.write.own` at the guard and enforce ownership
  in the service on the loaded record (403 otherwise); RLS repeats it. Covered per role and per
  record in the authz matrix, including rep-vs-colleague rows.
- Non-org routes: `/docs`, `/health/live` and `/health/ready` are public; `/me`, org list/create and invitation
  preview/accept are auth-without-org (invitees are not members yet — the preview reveals only a
  few fields to the token holder). Nothing else answers without membership.
- `members.manage_owners` is enforced in SQL + UI gating, never on a route (see below).
- Web BFF handlers under `/app/api/…` are read-only, validate `orgId`, and call the API
  server-side with the session token (D-049); they add no authorization surface of their own.

## Findings

- **F-055-1 — dead capability removed.** `organization.manage` sat in the map for OWNER/ADMIN
  with no route requiring it and no service checking it. Removed from `CAPABILITIES` and the
  matrix table; `/me` builds its list dynamically so nothing else changed. The new
  "every capability is routed or listed" test would have caught it.

<!-- BEGIN GENERATED INVENTORY: do not edit by hand. Regenerate: UPDATE_AUTHZ_INVENTORY=1 pnpm --filter @atlas/api exec vitest run src/organizations/membership/authz-inventory.test.ts -->

| Route                                                       | Access            | Capability           | Roles                            |
| ----------------------------------------------------------- | ----------------- | -------------------- | -------------------------------- |
| `DELETE /organizations/:orgId/automations/:ruleId`          | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `DELETE /organizations/:orgId/invitations/:invitationId`    | auth + membership | `members.manage`     | OWNER, ADMIN                     |
| `DELETE /organizations/:orgId/members/:userId`              | auth + membership | `members.manage`     | OWNER, ADMIN                     |
| `GET /docs`                                                 | public            | —                    | —                                |
| `GET /health/live`                                          | public            | —                    | —                                |
| `GET /health/ready`                                         | public            | —                    | —                                |
| `GET /me`                                                   | auth (no org)     | —                    | —                                |
| `GET /organizations`                                        | auth (no org)     | —                    | —                                |
| `GET /organizations/:orgId`                                 | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/activities`                      | auth + membership | `activities.read`    | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/audit-events`                    | auth + membership | `audit.read`         | OWNER, ADMIN, MANAGER            |
| `GET /organizations/:orgId/automations`                     | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `GET /organizations/:orgId/automations/:ruleId`             | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `GET /organizations/:orgId/companies`                       | auth + membership | `companies.read`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/companies/:companyId`            | auth + membership | `companies.read`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/contacts`                        | auth + membership | `contacts.read`      | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/contacts/:contactId`             | auth + membership | `contacts.read`      | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/dashboard`                       | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/deals`                           | auth + membership | `deals.read.all`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/deals/:dealId`                   | auth + membership | `deals.read.all`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/imports`                         | auth + membership | `imports.read`       | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/imports/:importId`               | auth + membership | `imports.read`       | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/imports/:importId/reject-report` | auth + membership | `imports.read`       | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/invitations`                     | auth + membership | `members.manage`     | OWNER, ADMIN                     |
| `GET /organizations/:orgId/me`                              | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/members`                         | auth + membership | `members.read`       | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/pipelines`                       | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/pipelines/:pipelineId`           | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/search`                          | auth + membership | `organization.read`  | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/tasks`                           | auth + membership | `tasks.read.all`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `GET /organizations/:orgId/tasks/:taskId`                   | auth + membership | `tasks.read.all`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `PATCH /organizations/:orgId/automations/:ruleId`           | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `PATCH /organizations/:orgId/companies/:companyId`          | auth + membership | `companies.write`    | OWNER, ADMIN, MANAGER, SALES_REP |
| `PATCH /organizations/:orgId/contacts/:contactId`           | auth + membership | `contacts.write`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `PATCH /organizations/:orgId/deals/:dealId`                 | auth + membership | `deals.write.all     | deals.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `PATCH /organizations/:orgId/members/:userId`               | auth + membership | `members.manage`     | OWNER, ADMIN                     |
| `PATCH /organizations/:orgId/tasks/:taskId`                 | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /invitations/accept`                                  | auth (no org)     | —                    | —                                |
| `POST /invitations/preview`                                 | auth (no org)     | —                    | —                                |
| `POST /organizations`                                       | auth (no org)     | —                    | —                                |
| `POST /organizations/:orgId/activities`                     | auth + membership | `activities.write`   | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/automations`                    | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `POST /organizations/:orgId/automations/:ruleId/disable`    | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `POST /organizations/:orgId/automations/:ruleId/enable`     | auth + membership | `automations.manage` | OWNER, ADMIN                     |
| `POST /organizations/:orgId/companies`                      | auth + membership | `companies.write`    | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/companies/:companyId/archive`   | auth + membership | `companies.write`    | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/companies/:companyId/unarchive` | auth + membership | `companies.write`    | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/contacts`                       | auth + membership | `contacts.write`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/contacts/:contactId/archive`    | auth + membership | `contacts.write`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/contacts/:contactId/unarchive`  | auth + membership | `contacts.write`     | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/deals`                          | auth + membership | `deals.write.all     | deals.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/deals/:dealId/archive`          | auth + membership | `deals.write.all     | deals.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/deals/:dealId/move`             | auth + membership | `deals.write.all     | deals.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/deals/:dealId/unarchive`        | auth + membership | `deals.write.all     | deals.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/imports`                        | auth + membership | `imports.write`      | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/invitations`                    | auth + membership | `members.manage`     | OWNER, ADMIN                     |
| `POST /organizations/:orgId/tasks`                          | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/tasks/:taskId/archive`          | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/tasks/:taskId/complete`         | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/tasks/:taskId/reopen`           | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |
| `POST /organizations/:orgId/tasks/:taskId/unarchive`        | auth + membership | `tasks.write.all     | tasks.write.own`                 | OWNER, ADMIN, MANAGER, SALES_REP |

Capabilities enforced in service logic rather than on a route:

| Capability              | Enforced by                                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `members.manage_owners` | `private.authorize_member_change` in SQL (only an OWNER grants, revokes or removes ownership; last-owner lock) with `canManageMember` for UI gating; pinned by the DB-mirror tripwire in `authz.test.ts` |

<!-- END GENERATED INVENTORY -->

See also: [`security.md`](security.md) (threat model, coverage map), [`security/rls-audit.md`](security/rls-audit.md) (per-table RLS).
