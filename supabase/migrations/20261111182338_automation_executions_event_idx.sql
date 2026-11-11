-- Executor sweep support (CRM-054, F-054-4): the worker claims pending executions per event
-- (`where organization_id = $1 and event_id = $2 and status = 'PENDING'`). The existing
-- `(organization_id, rule_id, created_at)` index does not cover the `event_id` equality, so the
-- sweep would scan the organization's executions; this index makes it a direct lookup.
create index automation_executions_org_event_idx
  on public.automation_executions (organization_id, event_id);
