# E2E accessibility matrix (CRM-074)

Plan §48 requires automated checks for keyboard navigation, dialogs, forms, focus
trapping, labels, color contrast, pipeline interaction and tables, with axe on the
important pages. Axe runs the full ruleset everywhere (no `disableRules`); each scan
asserts zero `serious`/`critical` violations. Keyboard tests drive the UI with `Tab`,
`Enter`/`Space`, `Escape` and arrows only — no clicks on the exercised control.

## Page axe scans

| Page / state                                   | Owning spec                              |
| ---------------------------------------------- | ---------------------------------------- |
| Sign-in (clean + error alert)                  | `auth.spec.ts`                           |
| Sign-up (clean + field errors)                 | `auth.spec.ts`                           |
| Onboarding org form (clean + field errors)     | `organizations.spec.ts`                  |
| Dashboard                                      | `dashboard.spec.ts`                      |
| Companies / contacts / deals / tasks lists     | `companies/contacts/deals/tasks.spec.ts` |
| Company / contact / deal / task detail + forms | same domain specs                        |
| Deals board + open Move menu                   | `deal-board.spec.ts`                     |
| Deal conflict review panel                     | `deal-conflict.spec.ts`                  |
| Filters (deals list)                           | `filters.spec.ts` + `companies.spec.ts`  |
| Imports + reject report                        | `imports.spec.ts`                        |
| Members + remove dialog                        | `members.spec.ts`                        |
| Invite flow + revoke dialog                    | `invitations.spec.ts`                    |
| Automations                                    | `automations.spec.ts`                    |
| Search                                         | `search.spec.ts`                         |
| Audit log                                      | `audit.spec.ts`                          |
| Activity timeline                              | `activity-timeline.spec.ts`              |

`security-headers.spec.ts` asserts headers only (no UI — nothing to scan);
`membership-recovery.spec.ts` lands on `/app` (dashboard scan) and `/onboarding`
(form scan). Degraded states (empty, error, loading) are scanned inline in the domain
specs that render them, not as separate tests.

## Interaction coverage

| Plan §48 item        | Owning test                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard navigation  | tasks create+complete keyboard-only; companies sort headers; board Move menu; card lift/move/drop; combobox selection; switcher; review-panel buttons |
| Dialogs              | members remove dialog; invitations revoke dialog (axe + keyboard trap/Escape/focus-return); delete/archive confirms in domain specs                   |
| Focus trapping       | members remove dialog; invitations revoke dialog (`Tab` cycles stay inside `[role=alertdialog]`)                                                      |
| Focus return         | board error banner → card Move button; members/invitations dialogs → invoking control                                                                 |
| Forms + labels       | auth + onboarding validation errors (`aria-invalid`, `aria-describedby`, error text); every form submits by label                                     |
| Color contrast       | enforced by the axe serious/critical filter on every scan above                                                                                       |
| Pipeline interaction | board columns render deals in the right stages; keyboard Move menu; keyboard lift/move/drop                                                           |
| Tables               | sortable headers (`aria-sort` + URL), pagination cursors, row counts — mouse and keyboard                                                             |

## Running it

```bash
pnpm test:e2e                      # dev servers, local default
E2E_PROD=1 pnpm test:e2e           # production builds, the CI path (build first)
```

Full-stack E2E needs local Supabase + Redis (`pnpm infra:start`). CI runs the whole
directory in the `e2e` job with one CI-only retry for cold-start flakes; a genuine
bug fails the retry deterministically.
