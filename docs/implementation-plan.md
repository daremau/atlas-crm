# Atlas CRM

## Complete Engineering Implementation Plan

> This is the original product/engineering specification. It is the source of truth for **scope**.
> Process rules, binding sequencing adjustments, and recorded decisions live in `AGENTS.md` and `PROGRESS.md`.

**Purpose:** Build a production-style multi-tenant B2B CRM that serves as a serious software-engineering portfolio project.

The objective is not to reproduce Salesforce.

The objective is to create a sufficiently rich business application that demonstrates:

- frontend engineering
- backend architecture
- relational database design
- authentication
- authorization
- multi-tenancy
- PostgreSQL
- transactional behavior
- concurrency control
- asynchronous processing
- event-driven design
- search
- observability
- security
- testing
- CI/CD
- deployment
- documentation
- engineering decision-making

---

# 1. PRODUCT GOAL

Atlas CRM will allow small B2B sales teams to:

- create organizations
- invite team members
- assign roles
- manage companies
- manage contacts
- manage sales deals
- move deals through sales pipelines
- create tasks
- record calls, meetings, emails, and notes
- search CRM records
- import contacts through CSV
- view pipeline analytics
- configure simple workflow automation
- inspect audit history

The application should feel like a small real SaaS product rather than a tutorial CRUD application.

---

# 2. NON-GOALS

Do not initially implement:

- full email inbox
- calendar synchronization
- SMS
- WhatsApp
- invoicing
- accounting
- custom report builders
- arbitrary custom fields
- AI assistants
- microservices
- Kubernetes
- event sourcing
- GraphQL
- mobile applications
- multi-region infrastructure

These can become future extensions.

---

# 3. FINAL TECHNOLOGY STACK

## Runtime

```text
Node.js 24 LTS
TypeScript
pnpm
```

Use strict TypeScript.

No routine use of:

```text
any
@ts-ignore
eslint-disable
```

---

## Monorepo

```text
pnpm workspaces
Turborepo
```

Applications:

```text
apps/web
apps/api
apps/worker
```

Shared packages:

```text
packages/config
packages/contracts
packages/database-types
packages/logger
packages/testing
packages/typescript-config
packages/eslint-config
```

---

# 4. FRONTEND STACK

```text
Next.js 16.3.x
React 19
TypeScript

Tailwind CSS 4.3
shadcn/ui
Base UI primitives

TanStack Query
TanStack Table

React Hook Form
Zod

dnd-kit

Recharts

date-fns
```

Use the current patched 16.3.x release rather than hard-coding an older vulnerable patch.

---

# 5. BACKEND STACK

```text
NestJS 12
TypeScript
REST
OpenAPI
Zod
Pino
OpenTelemetry
```

NestJS is the application boundary.

The browser must not contain the CRM's core business rules.

---

# 6. SUPABASE STACK

Use Supabase for:

```text
PostgreSQL
Authentication
Storage
Row Level Security
local development tooling
database migrations
generated database types
```

Do not treat Supabase itself as the backend application.

The architecture remains:

```text
Browser
   ↓
Next.js
   ↓
NestJS
   ↓
Supabase/PostgreSQL
```

---

# 7. DATABASE ACCESS STRATEGY

Do not introduce Prisma initially.

Use:

```text
Supabase JavaScript/server client
Supabase generated TypeScript database types
SQL migrations
PostgreSQL functions where transactions are required
```

Why:

The application is intentionally using Supabase.

Using Supabase's authenticated database API allows PostgreSQL RLS to operate using the actual authenticated user's JWT.

Introducing an ORM using a privileged direct database connection would complicate RLS considerably and could accidentally bypass the main database security layer.

For complex transactional operations, use carefully designed PostgreSQL functions invoked through RPC.

Examples:

```text
move_deal_to_stage()
complete_task()
accept_invitation()
```

These functions represent atomic domain operations, not random application logic dumped into SQL.

NestJS remains responsible for:

```text
API orchestration
validation
authorization
domain rules
error translation
workflow coordination
logging
observability
```

PostgreSQL functions are responsible for operations requiring atomic multi-table writes.

---

# 8. AUTHENTICATION

Use:

```text
Supabase Auth
```

Initial authentication:

```text
email + password
```

Optional later:

```text
GitHub OAuth
Google OAuth
magic links
MFA
```

Do not add social login until email/password works correctly.

---

# 9. AUTHENTICATION FLOW

Architecture:

```text
                 Supabase Auth
                       │
                       │
               issues JWT/session
                       │
                       ▼
Browser ───────────► Next.js
                       │
                       │ Bearer JWT
                       ▼
                 NestJS API
                       │
                       ├── verify authentication
                       ├── determine user
                       ├── determine organization
                       └── build user-scoped DB client
                                │
                                ▼
                         Supabase/Postgres
                                │
                                ▼
                               RLS
```

Next.js uses the server-side Supabase integration suitable for SSR/session cookies.

NestJS receives authenticated user context and performs server-side authorization.

---

# 10. MULTI-TENANCY

Atlas is organization based.

Example:

```text
Alice
├── Acme Corporation
└── Startup XYZ

Bob
└── Acme Corporation
```

A user can belong to multiple organizations.

Every organization-owned entity contains:

```text
organization_id
```

Examples:

```text
companies.organization_id
contacts.organization_id
deals.organization_id
tasks.organization_id
activities.organization_id
audit_events.organization_id
```

---

# 11. ORGANIZATION CONTEXT

Every authenticated API request to CRM resources operates within an organization.

Use something like:

```http
X-Organization-ID: ...
```

or encode organization selection in the route.

Preferred:

```text
/api/v1/organizations/:organizationId/...
```

Example:

```text
/api/v1/organizations/org_123/deals
```

NestJS verifies that the user belongs to that organization.

Never trust the organization identifier merely because the browser supplied it.

---

# 12. TENANT SECURITY

Use two complementary controls.

Application authorization:

```text
NestJS
   ↓
membership validation
   ↓
RBAC
```

Database authorization:

```text
PostgreSQL
   ↓
Row Level Security
```

Therefore:

```text
HTTP request
     ↓
Authentication
     ↓
Organization membership
     ↓
RBAC
     ↓
Database operation
     ↓
RLS
```

Cross-tenant isolation must have dedicated automated tests.

---

# 13. ROLE MODEL

Roles:

```text
OWNER
ADMIN
MANAGER
SALES_REP
```

Do not scatter code such as:

```ts
if (role === "ADMIN")
```

everywhere.

Use capabilities.

Example:

```text
organization.manage
members.manage
companies.read
companies.write
contacts.read
contacts.write
deals.read.all
deals.read.own
deals.write.all
deals.write.own
tasks.read.all
tasks.write.all
audit.read
automations.manage
```

Map roles to capabilities centrally.

---

# 14. SYSTEM ARCHITECTURE

```text
                         ┌────────────────────┐
                         │      Browser       │
                         └─────────┬──────────┘
                                   │
                                   │ HTTPS
                                   ▼
                         ┌────────────────────┐
                         │      Next.js       │
                         │                    │
                         │ React              │
                         │ Server Components  │
                         │ Client Components  │
                         │ TanStack Query     │
                         │ Forms / Tables     │
                         └─────────┬──────────┘
                                   │
                                   │ REST
                                   ▼
                    ┌────────────────────────────┐
                    │         NestJS API         │
                    │                            │
                    │ Authentication             │
                    │ Organization Context       │
                    │ RBAC                       │
                    │ Validation                 │
                    │ Application Services       │
                    │ Domain Logic               │
                    │ Logging                    │
                    │ OpenTelemetry              │
                    └─────────────┬──────────────┘
                                  │
                    user-scoped Supabase client
                                  │
                                  ▼
                ┌─────────────────────────────────┐
                │             SUPABASE            │
                │                                 │
                │ PostgreSQL                      │
                │ ├─ RLS                          │
                │ ├─ indexes                      │
                │ ├─ functions                    │
                │ ├─ outbox                       │
                │ └─ full-text search             │
                │                                 │
                │ Supabase Auth                   │
                │                                 │
                │ Supabase Storage                │
                └───────────────┬─────────────────┘
                                │
                                │ jobs/events
                                ▼
                     ┌──────────────────────┐
                     │       Redis          │
                     │       BullMQ         │
                     └──────────┬───────────┘
                                │
                                ▼
                     ┌──────────────────────┐
                     │     Node Worker      │
                     │                      │
                     │ CSV Imports          │
                     │ Automation           │
                     │ Domain Events        │
                     │ Maintenance          │
                     └──────────────────────┘
```

---

# 15. WHY REDIS/BULLMQ INSTEAD OF SUPABASE QUEUES

Use an abstraction:

```ts
interface JobQueue {
  publish(...)
  consume(...)
}
```

Initial implementation:

```text
BullMQ + Redis
```

This gives the worker infrastructure a mature standalone queue.

Later:

```text
Supabase Queues / pgmq
```

can replace the queue adapter without redesigning the domain.

This also creates a valuable portfolio discussion around dependency boundaries.

---

# 16. MONOREPO STRUCTURE

```text
atlas-crm/
│
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── tests/
│   │
│   ├── api/
│   │   └── src/
│   │       ├── auth/
│   │       ├── organizations/
│   │       ├── companies/
│   │       ├── contacts/
│   │       ├── pipelines/
│   │       ├── deals/
│   │       ├── tasks/
│   │       ├── activities/
│   │       ├── search/
│   │       ├── dashboard/
│   │       ├── imports/
│   │       ├── automation/
│   │       ├── audit/
│   │       ├── outbox/
│   │       ├── health/
│   │       └── common/
│   │
│   └── worker/
│       └── src/
│           ├── jobs/
│           ├── events/
│           ├── imports/
│           └── automation/
│
├── packages/
│   ├── contracts/
│   ├── database-types/
│   ├── config/
│   ├── logger/
│   ├── testing/
│   ├── eslint-config/
│   └── typescript-config/
│
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── config.toml
│
├── docs/
│   ├── architecture.md
│   ├── database.md
│   ├── security.md
│   ├── authorization.md
│   ├── testing.md
│   ├── performance.md
│   ├── deployment.md
│   ├── observability.md
│   └── adr/
│
├── infrastructure/
│   ├── docker/
│   ├── otel/
│   └── monitoring/
│
├── .github/
│   └── workflows/
│
├── AGENTS.md
├── PROGRESS.md
├── README.md
├── docker-compose.yml
├── pnpm-workspace.yaml
└── turbo.json
```

---

# 17. MAIN DATABASE MODEL

## profiles

```text
id              uuid PK → auth.users
display_name
avatar_url
created_at
updated_at
```

## organizations

```text
id
name
slug
created_by
created_at
updated_at
```

## organization_members

```text
organization_id
user_id
role
created_at

PK:
organization_id + user_id
```

## organization_invitations

```text
id
organization_id
email
role
token_hash
invited_by
expires_at
accepted_at
created_at
```

## companies

```text
id
organization_id
owner_id
name
domain
website
phone
industry
description
created_at
updated_at
archived_at
```

## contacts

```text
id
organization_id
company_id
owner_id
first_name
last_name
email
normalized_email
phone
job_title
notes
created_at
updated_at
archived_at
```

## pipelines

```text
id
organization_id
name
is_default
created_at
updated_at
```

## pipeline_stages

```text
id
organization_id
pipeline_id
name
position
type
created_at
updated_at
```

Type:

```text
OPEN
WON
LOST
```

## deals

```text
id
organization_id
company_id
primary_contact_id
owner_id
pipeline_id
pipeline_stage_id
name
description
value
currency
expected_close_date
closed_at
version
created_at
updated_at
archived_at
```

Use:

```text
NUMERIC
```

for money.

Never use floating point.

## deal_stage_history

```text
id
organization_id
deal_id
from_stage_id
to_stage_id
actor_id
created_at
```

## activities

```text
id
organization_id
company_id
contact_id
deal_id
actor_id
type
body
occurred_at
created_at
```

Activity types:

```text
NOTE
CALL
MEETING
EMAIL
SYSTEM
```

## tasks

```text
id
organization_id
company_id
contact_id
deal_id
assigned_to
created_by
title
description
priority
status
due_at
completed_at
created_at
updated_at
```

## audit_events

```text
id
organization_id
actor_id
entity_type
entity_id
action
before_data jsonb
after_data jsonb
metadata jsonb
created_at
```

## import_jobs

```text
id
organization_id
created_by
storage_path
filename
status
total_rows
processed_rows
successful_rows
failed_rows
reject_path
error
created_at
started_at
completed_at
```

## automation_rules

```text
id
organization_id
name
enabled
trigger_type
conditions jsonb
actions jsonb
created_by
created_at
updated_at
```

## automation_executions

```text
id
organization_id
rule_id
event_id
status
error
created_at
completed_at
```

Unique:

```text
(rule_id, event_id)
```

## outbox_events

```text
id
organization_id
aggregate_type
aggregate_id
event_type
payload jsonb
created_at
published_at
attempts
last_error
```

---

# 18. DATABASE CONVENTIONS

Every primary key:

```text
uuid
```

Every timestamp:

```text
timestamptz
```

Every organization-owned entity:

```text
organization_id NOT NULL
```

Add:

```text
foreign keys
unique constraints
check constraints
indexes
```

Do not rely only on application validation.

---

# 19. IMPORTANT INDEXES

Examples:

```text
organization_members(user_id, organization_id)

companies(organization_id, name)

contacts(organization_id, normalized_email)

contacts(organization_id, company_id)

deals(organization_id, pipeline_stage_id)

deals(organization_id, owner_id)

deals(organization_id, expected_close_date)

tasks(organization_id, assigned_to, status)

tasks(organization_id, due_at)

activities(organization_id, deal_id, occurred_at DESC)

audit_events(organization_id, created_at DESC)

outbox_events(published_at, created_at)
```

Search-specific indexes will be added later after examining actual queries.

---

# 20. RLS

Enable RLS on every tenant table.

Policies must validate organization membership.

Conceptually:

```sql
EXISTS (
    SELECT 1
    FROM organization_members membership
    WHERE membership.organization_id = row.organization_id
      AND membership.user_id = auth.uid()
)
```

More sensitive tables add role/capability restrictions.

RLS must be tested independently.

---

# 21. API DESIGN

Base:

```text
/api/v1
```

Examples:

```text
GET    /organizations
POST   /organizations

GET    /organizations/:orgId/companies
POST   /organizations/:orgId/companies
GET    /organizations/:orgId/companies/:id
PATCH  /organizations/:orgId/companies/:id

GET    /organizations/:orgId/contacts
POST   /organizations/:orgId/contacts

GET    /organizations/:orgId/deals
POST   /organizations/:orgId/deals

POST   /organizations/:orgId/deals/:id/move

GET    /organizations/:orgId/tasks

GET    /organizations/:orgId/search

GET    /organizations/:orgId/dashboard

POST   /organizations/:orgId/imports

GET    /organizations/:orgId/audit-events

GET    /health/live
GET    /health/ready
```

---

# 22. API ERROR FORMAT

Use Problem Details.

Example:

```json
{
  "type": "https://atlas.local/problems/version-conflict",
  "title": "Version conflict",
  "status": 409,
  "detail": "The deal has been changed by another user.",
  "code": "DEAL_VERSION_CONFLICT",
  "requestId": "req_123"
}
```

All errors should have stable application codes.

---

# 23. DEAL STAGE TRANSITION

This should be one of the project's flagship engineering flows.

User drags:

```text
Qualified
    ↓
Proposal
```

Execute:

```text
moveDealToStage
      │
      ├─ validate authenticated user
      ├─ verify organization membership
      ├─ authorize operation
      ├─ validate destination stage
      ├─ validate expected deal version
      │
      ▼
PostgreSQL transaction/RPC
      │
      ├─ update deal
      ├─ increment version
      ├─ insert stage history
      ├─ insert SYSTEM activity
      ├─ insert audit event
      └─ insert outbox event
      │
      ▼
commit
```

Either everything succeeds or nothing changes.

---

# 24. OPTIMISTIC CONCURRENCY

Deals contain:

```text
version integer NOT NULL DEFAULT 1
```

Frontend supplies:

```text
expectedVersion
```

Transition/update checks:

```text
WHERE id = ...
AND version = expectedVersion
```

If update count is zero because the version changed:

```text
409 Conflict
```

Frontend informs the user:

```text
This deal changed since you opened it.
Review the latest version before saving again.
```

Do not silently overwrite another user's edits.

---

# 25. ACTIVITY TIMELINE

Deal page:

```text
Acme Enterprise Contract
$35,000

Timeline

14:05
Alice moved deal
Qualified → Proposal

12:30
Bob added note
"Customer requested revised pricing"

Yesterday
Alice logged meeting
```

Timeline reads from:

```text
activities
deal_stage_history
```

or a suitable unified read model.

---

# 26. PIPELINE UI

Main screen:

```text
LEAD       QUALIFIED       PROPOSAL       NEGOTIATION       WON

Acme       Globex          Wayne          Hooli             Stark
$8k        $15k            $35k           $42k              $60k

Nova       Umbrella
$12k       $28k
```

Use dnd-kit.

Use optimistic interaction, but server remains authoritative.

On failure:

```text
rollback optimistic movement
display useful error
```

---

# 27. GLOBAL SEARCH

Search:

```text
companies
contacts
deals
```

Example:

```text
⌘K

Acme
────────────────

Companies
Acme Corporation

Contacts
Alice Smith
Acme Corporation

Deals
Acme Enterprise Renewal
```

Implement PostgreSQL-backed search.

Do not retrieve all entities and filter them in JavaScript.

---

# 28. DASHBOARD

Dashboard cards:

```text
Open Pipeline Value

Won Revenue

Deals Closing This Month

Overdue Tasks
```

Charts:

```text
Deals by Stage

Revenue by Month
```

Lists:

```text
Recently Updated Deals

Tasks Due Soon
```

All aggregates should happen server/database-side.

---

# 29. CSV IMPORT

User uploads:

```text
contacts.csv
```

Required architecture:

```text
Browser
   │
   ▼
NestJS
   │
   ├─ validate file
   ├─ create import record
   ├─ upload to Supabase Storage
   └─ enqueue BullMQ job
              │
              ▼
            Redis
              │
              ▼
           Worker
              │
              ├─ stream CSV
              ├─ normalize rows
              ├─ validate rows
              ├─ detect duplicates
              ├─ batch insert
              ├─ update progress
              └─ generate rejects CSV
```

Never read an entire large CSV into memory.

---

# 30. IMPORT CSV FORMAT

Support:

```text
first_name
last_name
email
phone
job_title
company_name
```

Allow documented aliases such as:

```text
firstname
firstName
first name
```

Normalize input.

---

# 31. DUPLICATES

Initial rule:

If:

```text
organization_id
+
normalized_email
```

already exists:

```text
skip row
```

Record:

```text
duplicate email
```

in reject report.

Do not silently overwrite existing contacts during V1.

---

# 32. CSV SECURITY

Prevent:

```text
huge uploads
incorrect MIME/file type
path injection
formula injection
memory exhaustion
```

Generated CSV values beginning with spreadsheet formula characters must be escaped appropriately.

---

# 33. BACKGROUND JOBS

Queues:

```text
imports
domain-events
maintenance
```

Jobs must contain:

```text
jobId
requestId
organizationId
type
payload
createdAt
```

Worker requirements:

```text
retry
exponential backoff
graceful shutdown
structured logs
metrics
idempotency
```

---

# 34. TRANSACTIONAL OUTBOX

Important business events are written to:

```text
outbox_events
```

inside the same transaction as the business mutation.

Example:

```text
BEGIN

UPDATE deals ...

INSERT deal_stage_history ...

INSERT activities ...

INSERT audit_events ...

INSERT outbox_events (
    event_type = 'deal.stage_changed'
)

COMMIT
```

A dispatcher later publishes the event to the queue.

---

# 35. WHY THE OUTBOX EXISTS

Avoid:

```text
Database commit
       ↓
application crashes
       ↓
queue publish never happens
```

With an outbox:

```text
Database transaction
       ↓
business change + event stored atomically
       ↓
dispatcher eventually publishes event
```

Consumers must still be idempotent.

---

# 36. AUTOMATION ENGINE

Initial automation:

```text
WHEN
deal stage changes

IF
stage = Proposal
AND
deal value > $20,000

THEN
create task:
"Manager review required"
```

Pipeline:

```text
Deal Change
    ↓
Outbox Event
    ↓
Queue
    ↓
Worker
    ↓
Automation Rules
    ↓
Conditions
    ↓
Actions
```

Do not build an arbitrary scripting system.

---

# 37. AUTOMATION IDEMPOTENCY

Store:

```text
automation_execution
```

Unique constraint:

```text
rule_id + event_id
```

If worker retries:

```text
same event
+
same rule
=
no duplicate task
```

---

# 38. FRONTEND ROUTES

```text
/
 /sign-in
 /sign-up

/app
/app/dashboard

/app/companies
/app/companies/[companyId]

/app/contacts
/app/contacts/[contactId]

/app/deals
/app/deals/[dealId]

/app/pipeline

/app/tasks

/app/imports
/app/imports/[importId]

/app/automations

/app/audit

/app/settings
/app/settings/general
/app/settings/members
```

---

# 39. UI REQUIREMENTS

Every substantial screen needs:

```text
loading state
empty state
error state
success feedback
responsive layout
keyboard accessibility
visible focus state
form validation
destructive confirmation
```

Do not ship functional-but-unpolished developer UI.

---

# 40. OBSERVABILITY

Use:

```text
Pino → logs

OpenTelemetry → traces

OpenTelemetry → metrics
```

Every API request receives:

```text
requestId
```

Return:

```text
X-Request-ID
```

Propagate it into:

```text
HTTP request
database operation
outbox event
queue job
worker operation
```

---

# 41. STRUCTURED LOGGING

Example:

```json
{
  "level": "info",
  "requestId": "req_123",
  "userId": "user_123",
  "organizationId": "org_123",
  "operation": "deal.move",
  "dealId": "deal_123",
  "fromStage": "qualified",
  "toStage": "proposal",
  "durationMs": 51
}
```

Never log:

```text
password
JWT
refresh token
service role key
secret
```

---

# 42. METRICS

Record:

```text
HTTP request count
HTTP response duration
HTTP errors

worker jobs started
worker jobs completed
worker jobs failed
worker duration

CSV rows processed

outbox unpublished event count

automation execution failures
```

---

# 43. HEALTH CHECKS

```text
GET /health/live
```

means:

```text
process alive
```

```text
GET /health/ready
```

checks critical dependencies:

```text
Supabase/Postgres
Redis
```

---

# 44. TESTING STACK

Use:

```text
Vitest
Playwright
Supabase local development environment
Docker/Testcontainers where useful
```

Testing pyramid:

```text
              E2E
             /   \
        Integration
       /           \
        Unit Tests
```

---

# 45. UNIT TESTS

Test domain behavior including:

```text
permissions
stage transition rules
automation predicates
CSV normalization
error mapping
idempotency
deal concurrency rules
```

---

# 46. INTEGRATION TESTS

Test against real infrastructure wherever practical.

Examples:

```text
API → Supabase/Postgres

API → RLS

Worker → Redis

Worker → database
```

Critical security tests:

```text
Org A user cannot read Org B company

Org A user cannot read Org B contact

Org A user cannot read Org B deal

Org A user cannot modify Org B deal

Sales rep cannot perform manager-only operation
```

---

# 47. E2E TESTS

Playwright must cover at least:

```text
sign up

create organization

create company

create contact

create deal

move deal across pipeline

verify timeline event

create task

complete task

global search

upload CSV

observe import result

create automation

trigger automation

verify generated task
```

---

# 48. ACCESSIBILITY TESTING

Test:

```text
keyboard navigation
dialogs
forms
focus trapping
labels
color contrast
pipeline interaction
tables
```

Add axe checks to important pages where practical.

---

# 49. CI/CD

GitHub Actions pipeline:

```text
Pull Request
      │
      ├── install
      ├── format check
      ├── lint
      ├── typecheck
      ├── unit tests
      ├── integration tests
      ├── build
      └── Playwright
```

Main branch:

```text
all checks
    ↓
build production images
    ↓
deploy
    ↓
smoke tests
```

---

# 50. PRODUCTION DEPLOYMENT

Recommended simple deployment:

```text
Web
→ Vercel

API
→ Railway / Fly.io / Render / container host

Worker
→ same container platform as API

Supabase
→ managed Supabase

Redis
→ managed Redis
```

The architecture should remain platform-neutral.

Do not tightly couple application logic to Vercel, Railway, or another host.

---

# 51. SECRETS

Production secrets belong in deployment environment configuration.

Examples:

```text
SUPABASE_URL

SUPABASE_PUBLISHABLE_KEY

SUPABASE_SERVICE_ROLE_KEY

SUPABASE_DATABASE_URL

REDIS_URL

OTEL_EXPORTER_OTLP_ENDPOINT
```

Never commit them.

Provide:

```text
.env.example
```

with descriptions.

---

# 52. BUILD PHASES

## PHASE 0 — Engineering Foundation

### CRM-001 Repository bootstrap

Create:

```text
Git repository
pnpm workspace
Turborepo
Node version
TypeScript strict configuration
ESLint
formatting
.editorconfig
.gitignore
```

Acceptance:

```text
pnpm install
pnpm lint
pnpm typecheck
pnpm build
```

all work.

---

### CRM-002 Project documentation foundation

Create:

```text
README.md
AGENTS.md
PROGRESS.md
CONTRIBUTING.md
```

`AGENTS.md` tells autonomous coding agents:

```text
architecture
commands
coding conventions
testing expectations
definition of done
```

---

### CRM-003 Scaffold applications

Create:

```text
apps/web
apps/api
apps/worker
```

Verify they run independently.

---

### CRM-004 Local infrastructure

Configure:

```text
Supabase CLI
Redis
Docker Compose
```

One command should start local dependencies.

---

### CRM-005 Environment validation

Build typed configuration.

Applications fail immediately when required variables are missing.

---

### CRM-006 Initial CI

Run:

```text
format
lint
typecheck
unit tests
build
```

---

# PHASE 1 — Database and Authentication

### CRM-007 Supabase database setup

Configure:

```text
local Supabase
migration system
seed system
database type generation
```

---

### CRM-008 Profiles

Create:

```text
profiles
```

linking to:

```text
auth.users
```

---

### CRM-009 Authentication UI

Implement:

```text
sign up
sign in
sign out
session handling
protected routes
```

---

### CRM-010 NestJS authentication

Nest API must:

```text
extract JWT
validate authentication
create request user context
return 401 appropriately
```

---

### CRM-011 Organizations

Implement:

```text
create organization
list organizations
select organization
```

---

### CRM-012 Memberships

Implement:

```text
organization_members
roles
membership APIs
```

---

### CRM-013 Invitations

Implement:

```text
create invitation
accept invitation
expiration
role assignment
```

---

### CRM-014 RBAC

Implement central:

```text
permissions
role mappings
NestJS guards
```

---

### CRM-015 RLS foundation

Add RLS to all current organization tables.

Add cross-tenant tests.

---

# PHASE 2 — CRM CORE

### CRM-016 Companies database/API

Implement:

```text
create
read
update
archive
list
pagination
sort
filter
```

---

### CRM-017 Companies UI

Implement:

```text
table
create form
edit form
detail page
```

---

### CRM-018 Contacts database/API

Implement contact domain.

---

### CRM-019 Contacts UI

Implement:

```text
contact table
detail
company relation
owner relation
```

---

### CRM-020 Pipelines

Create:

```text
pipelines
pipeline_stages
```

Seed:

```text
Lead
Qualified
Proposal
Negotiation
Won
Lost
```

---

### CRM-021 Deals database/API

Implement deals.

---

### CRM-022 Deals UI

Implement:

```text
deal table
deal creation
deal editing
deal detail
```

---

### CRM-023 Pipeline board

Build drag-and-drop Kanban.

---

### CRM-024 Transactional stage change

Implement atomic operation:

```text
deal update
history
activity
audit
outbox
```

---

### CRM-025 Optimistic concurrency

Implement:

```text
version
expectedVersion
409 conflict
frontend conflict handling
```

---

# PHASE 3 — PRODUCT WORKFLOWS

### CRM-026 Activities

Implement:

```text
notes
calls
meetings
email records
system events
```

---

### CRM-027 Activity timeline

Display unified timeline on:

```text
company
contact
deal
```

---

### CRM-028 Tasks

Implement:

```text
create
assign
priority
due date
status
complete
```

---

### CRM-029 Task UI

Implement:

```text
My Tasks
Overdue
Due Soon
Completed
```

---

### CRM-030 Global search

Search:

```text
companies
contacts
deals
```

---

### CRM-031 Filtering

Support:

```text
owner
pipeline
stage
company
value range
date range
```

---

### CRM-032 Dashboard

Implement CRM analytics.

---

# PHASE 4 — AUDIT AND EVENTS

### CRM-033 Audit infrastructure

Create append-only audit records for important mutations.

---

### CRM-034 Audit UI

Implement filters:

```text
actor
entity
action
date
```

---

### CRM-035 Transactional outbox

Implement:

```text
outbox_events
dispatcher
publishing states
retry behavior
```

---

### CRM-036 Redis/BullMQ

Configure:

```text
queues
job contracts
retry
backoff
graceful shutdown
```

---

### CRM-037 Worker application

Implement standalone worker process.

---

### CRM-038 Domain event consumer

Initial event:

```text
deal.stage_changed
```

---

# PHASE 5 — CSV IMPORT

### CRM-039 Supabase Storage

Create private:

```text
crm-imports
```

bucket.

Implement secure upload/download rules.

---

### CRM-040 Import API

Create:

```text
POST /imports
GET /imports/:id
```

---

### CRM-041 Streaming CSV parser

Worker streams CSV.

---

### CRM-042 Contact validation

Validate each row independently.

---

### CRM-043 Duplicate handling

Use organization-scoped normalized email.

---

### CRM-044 Batch persistence

Avoid one database request per row.

---

### CRM-045 Import progress

Update:

```text
processed
successful
failed
```

---

### CRM-046 Reject report

Generate:

```text
rejected-rows.csv
```

and place it in Storage.

---

### CRM-047 Import UI

Implement upload/progress/result screens.

---

# PHASE 6 — AUTOMATIONS

### CRM-048 Automation model

Implement:

```text
trigger
conditions
actions
```

---

### CRM-049 Automation API

CRUD automation rules.

---

### CRM-050 Automation UI

Allow managers/admins to configure simple automation.

---

### CRM-051 Automation evaluator

Consume:

```text
deal.stage_changed
```

---

### CRM-052 Automation idempotency

Use:

```text
automation_executions
```

unique event/rule constraint.

---

### CRM-053 Create-task action

Complete first production automation workflow.

---

# PHASE 7 — SECURITY

### CRM-054 Full RLS audit

Review every table.

---

### CRM-055 Authorization audit

Review every endpoint.

---

### CRM-056 Rate limits

Protect:

```text
authentication
search
imports
expensive reporting
```

---

### CRM-057 HTTP hardening

Add:

```text
CORS
security headers
request size limits
safe error responses
```

---

### CRM-058 Storage security

Test cross-tenant Storage access.

---

### CRM-059 CSV security

Test:

```text
oversized file
malformed CSV
formula injection
invalid encoding
```

---

### CRM-060 Security documentation

Write:

```text
docs/security.md
```

Threats:

```text
IDOR
cross-tenant access
session theft
credential stuffing
CSRF
XSS
malicious uploads
mass assignment
secret leakage
```

---

# PHASE 8 — OBSERVABILITY

### CRM-061 Request IDs

Add correlation IDs everywhere.

---

### CRM-062 Pino logging

Structured JSON logs.

---

### CRM-063 OpenTelemetry

Instrument:

```text
HTTP
worker
queue
important domain operations
```

---

### CRM-064 Metrics

Expose system/application metrics.

---

### CRM-065 Health checks

Implement liveness/readiness.

---

### CRM-066 Observability local environment

Provide optional:

```text
OpenTelemetry Collector
Prometheus
Grafana
Jaeger/Tempo
```

---

# PHASE 9 — TESTING

### CRM-067 Unit test completion

Target meaningful domain coverage.

---

### CRM-068 Database integration tests

Test migrations, functions, RLS, constraints.

---

### CRM-069 API integration tests

Test API against real local services.

---

### CRM-070 Worker integration tests

Test queue processing.

---

### CRM-071 Tenant isolation suite

Dedicated suite designed to attack tenant boundaries.

---

### CRM-072 Concurrent update tests

Run simultaneous deal changes.

Verify:

```text
one succeeds
one receives conflict
data remains correct
```

---

### CRM-073 Playwright E2E

Implement primary business journeys.

---

### CRM-074 Accessibility tests

Add automated accessibility checks.

---

# PHASE 10 — PERFORMANCE

### CRM-075 Query review

Find:

```text
N+1
unbounded queries
duplicate requests
```

---

### CRM-076 Index review

Use:

```text
EXPLAIN ANALYZE
```

on significant queries.

---

### CRM-077 Search optimization

Benchmark realistic seeded datasets.

---

### CRM-078 Dashboard optimization

Analyze aggregation queries.

---

### CRM-079 Import stress test

Test large CSV.

Record:

```text
environment
file size
row count
memory
runtime
```

Do not invent benchmarks.

---

# PHASE 11 — UX POLISH

### CRM-080 Application navigation

Finish:

```text
sidebar
top bar
organization switcher
user menu
breadcrumbs
```

---

### CRM-081 Loading states

Implement skeletons appropriately.

---

### CRM-082 Empty states

Design useful empty states.

---

### CRM-083 Error states

Make failures understandable.

---

### CRM-084 Responsive pass

Validate tablet/mobile layouts.

---

### CRM-085 Keyboard pass

Ensure major workflows work without mouse.

---

### CRM-086 Visual consistency

Standardize:

```text
spacing
typography
buttons
dialogs
tables
forms
cards
status badges
```

---

# PHASE 12 — DEMO DATA

### CRM-087 Deterministic seed

Generate:

```text
1 demo organization
4 users
25 companies
120 contacts
60 deals
50 tasks
200 activities
audit events
automation rules
```

---

### CRM-088 Realistic deal distribution

Populate every pipeline stage.

---

### CRM-089 Demo credentials

Document local-development-only accounts.

Example:

```text
owner@atlas.local
manager@atlas.local
rep@atlas.local
```

Never hardcode production credentials.

---

# PHASE 13 — DOCUMENTATION

### CRM-090 Architecture documentation

Write:

```text
docs/architecture.md
```

Include Mermaid diagrams.

---

### CRM-091 Database documentation

Explain:

```text
relationships
RLS
indexes
constraints
transactions
```

---

### CRM-092 Authorization documentation

Document roles/capabilities.

---

### CRM-093 Outbox ADR

Explain why the transactional outbox exists.

---

### CRM-094 Modular monolith ADR

Explain why microservices were rejected.

---

### CRM-095 Supabase ADR

Explain:

```text
why Supabase
why NestJS still exists
why direct browser CRUD was rejected
```

---

### CRM-096 Queue ADR

Explain why queue implementation is abstracted.

---

### CRM-097 Concurrency ADR

Explain optimistic concurrency.

---

### CRM-098 Testing documentation

Explain testing strategy.

---

### CRM-099 Deployment documentation

Document deployment from zero.

---

# PHASE 14 — CI/CD AND DEPLOYMENT

### CRM-100 Final CI

Required checks:

```text
format
lint
typecheck
unit
integration
E2E
build
```

---

### CRM-101 Production Dockerfile API

Multi-stage production image.

---

### CRM-102 Production Dockerfile Worker

Multi-stage image.

---

### CRM-103 Deployment configuration

Deploy:

```text
Next.js
NestJS
Worker
Supabase
Redis
```

---

### CRM-104 Database migration deployment

Migrations execute safely before application rollout.

---

### CRM-105 Production smoke test

Test:

```text
health
authentication
dashboard
create deal
pipeline
worker
```

---

# PHASE 15 — PORTFOLIO FINISH

### CRM-106 Screenshots

Capture polished:

```text
dashboard
pipeline
deal detail
import
automation
audit log
```

---

### CRM-107 Architecture diagram

Produce clean diagram for README.

---

### CRM-108 Final README

Structure:

```text
Atlas CRM

Demo

Screenshots

Engineering Highlights

Architecture

Tech Stack

Local Setup

Database Design

Multi-Tenancy

Security

Async Processing

Testing

Observability

Deployment

Tradeoffs

Future Work
```

---

### CRM-109 Repository cleanup

Remove:

```text
dead code
debug output
unused dependencies
temporary scripts
unresolved TODOs
```

---

### CRM-110 Final engineering audit

Review every major concern:

```text
authentication
authorization
tenant isolation
RLS
transactions
concurrency
queues
idempotency
security
tests
performance
accessibility
documentation
```

---

# 53. MILESTONES

## M0 — Foundation

Issues:

```text
CRM-001 → CRM-015
```

Result:

```text
monorepo
Supabase
authentication
organizations
RBAC
RLS
CI foundation
```

---

## M1 — Functional CRM

Issues:

```text
CRM-016 → CRM-032
```

Result:

```text
companies
contacts
deals
pipeline
activities
tasks
search
dashboard
```

This is the first usable product.

---

## M2 — Engineering Depth

Issues:

```text
CRM-033 → CRM-060
```

Result:

```text
audit
outbox
workers
CSV import
automation
security
```

This is where the application becomes an engineering portfolio project rather than CRUD.

---

## M3 — Production Quality

Issues:

```text
CRM-061 → CRM-105
```

Result:

```text
observability
testing
performance
UX
documentation
CI/CD
deployment
```

---

## M4 — Portfolio Release

Issues:

```text
CRM-106 → CRM-110
```

Result:

```text
polished repository
live demo
screenshots
architecture documentation
final engineering audit
```

---

# 54. DEFINITION OF DONE FOR EVERY ISSUE

An issue is not finished merely because code exists.

Relevant issues require:

```text
implementation complete

input validation

authorization

tenant scope

RLS where applicable

error handling

tests

loading/error UI where applicable

structured logging where applicable

documentation updated

lint passes

typecheck passes

tests pass

build passes
```

No required TODO placeholders.

---

# 55. AGENT DEVELOPMENT RULES

An autonomous coding agent should work according to this loop:

```text
Read AGENTS.md

Read PROGRESS.md

Inspect repository

Select next unblocked issue

Implement smallest coherent change

Run relevant tests

Run lint

Run typecheck

Update documentation

Update PROGRESS.md

Create coherent Git commit

Continue automatically
```

Do not ask whether to proceed after every issue.

Only require human input for genuine external blockers such as:

```text
cloud credentials
DNS
billing
OAuth secrets
repository permissions
```

---

# 56. PROGRESS.md FORMAT

Maintain:

```text
# Atlas CRM Progress

## Current milestone

M1

## In Progress

CRM-024 Transactional deal stage transition

## Completed

CRM-001
CRM-002
...

## Blocked

None

## Next

CRM-025 Optimistic concurrency

## Architectural Decisions

...

## Known Issues

...
```

This allows a new agent session to continue without relying on previous chat context.

---

# 57. AGENTS.md

`AGENTS.md` should contain:

```text
product goal

architecture

repository structure

commands

database conventions

security requirements

tenant-isolation rules

testing expectations

code conventions

commit conventions

definition of done

prohibited shortcuts
```

Explicitly tell agents:

```text
Never remove failing tests to make CI green.

Never bypass authorization for convenience.

Never use service-role Supabase credentials in browser code.

Never disable RLS to fix an application bug.

Never silently swallow failures.

Never introduce cross-tenant queries.

Never commit secrets.

Never call an issue complete without verification.
```

---

# 58. FINAL LOCAL DEVELOPMENT EXPERIENCE

Target:

```bash
git clone ...
cd atlas-crm

pnpm install

pnpm infra:start

pnpm db:reset

pnpm dev
```

Then:

```text
http://localhost:3000
```

should provide a functioning demo CRM.

---

# 59. REQUIRED ROOT COMMANDS

Provide consistent commands roughly equivalent to:

```text
pnpm dev

pnpm build

pnpm lint

pnpm typecheck

pnpm test

pnpm test:unit

pnpm test:integration

pnpm test:e2e

pnpm db:start

pnpm db:stop

pnpm db:reset

pnpm db:migrate

pnpm db:types

pnpm seed

pnpm infra:start

pnpm infra:stop
```

---

# 60. FINAL ACCEPTANCE SCENARIO

A reviewer should be able to:

```text
Sign in

Create an organization

Invite another user

Change their role

Create a company

Create a contact

Create a deal

Assign the deal

Move it:
Qualified → Proposal

Observe:
deal version increment
stage history
activity entry
audit event
outbox event

Open the deal in two browsers

Edit from browser A

Attempt stale update from browser B

Receive 409 conflict

Create tasks

Complete tasks

Search contacts/companies/deals

Filter deals

View dashboard metrics

Upload CSV

Watch asynchronous progress

View rejected rows

Create automation:

WHEN:
deal enters Proposal

IF:
value > $20,000

THEN:
create Manager Review task

Trigger that rule

Observe task creation

Inspect audit history

Inspect logs

Follow request ID

Inspect traces

Run tests

Run build
```

---

# 61. FINAL QUALITY GATE

Before release, all must succeed:

```text
format check

lint

TypeScript

unit tests

integration tests

RLS tests

cross-tenant tests

worker tests

Playwright

production build

database migration from empty database

deterministic seed

production Docker builds

security review

accessibility review

documentation review
```

---

# 62. FINAL PORTFOLIO STORY

When complete, Atlas CRM should let its author explain:

**Multi-tenancy**

How application authorization and PostgreSQL RLS isolate organizations.

**Concurrency**

How optimistic locking prevents silent overwrites.

**Transactions**

How stage transitions update several tables atomically.

**Async systems**

How CSV processing occurs outside HTTP requests.

**Reliability**

How retries and idempotency make workers safe.

**Distributed consistency**

Why the transactional outbox prevents lost domain events.

**Database engineering**

Why PostgreSQL constraints, indexes, RLS, functions, and query plans are used.

**Security**

How authentication, RBAC, RLS, validation, rate limits, secure Storage, and tenant tests work together.

**Observability**

How request IDs, logs, traces, and metrics help diagnose failures.

**Testing**

Why unit, integration, RLS, worker, and browser tests cover different failure classes.

**Architecture**

Why a modular monolith was preferable to unnecessary microservices.

That engineering story is the actual portfolio product.

The CRM is the environment in which those skills are demonstrated.
