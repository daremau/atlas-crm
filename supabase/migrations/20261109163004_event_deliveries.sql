-- Consumer-side idempotency (CRM-038, D-079): one row per handled queue delivery, keyed on the
-- outbox id (D-058). BullMQ dedupes only still-pending jobs; the dispatcher's crash window
-- (publish succeeded, mark lost) redelivers completed jobs under the same `jobId`, so the
-- handler records the delivery with an upsert and treats the conflict as "already handled".
-- This is the generic consumer dedupe, distinct from CRM-052's per-rule `automation_execution`.
create table public.event_deliveries (
  job_id          uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_type      text not null check (char_length(event_type) between 1 and 100),
  created_at      timestamptz not null default now()
);

create index event_deliveries_org_idx on public.event_deliveries (organization_id, created_at);

alter table public.event_deliveries enable row level security;
revoke all on public.event_deliveries from anon, authenticated;

-- Clients never see deliveries. The policies exist so the catalog test (every table has a
-- policy) records an explicit decision: only the service role (the worker) reads and writes
-- them (one policy per command: the catalog test forbids FOR ALL).
create policy event_deliveries_service_role_select on public.event_deliveries
  for select to service_role using (true);
create policy event_deliveries_service_role_insert on public.event_deliveries
  for insert to service_role with check (true);
create policy event_deliveries_service_role_update on public.event_deliveries
  for update to service_role using (true) with check (true);
create policy event_deliveries_service_role_delete on public.event_deliveries
  for delete to service_role using (true);
