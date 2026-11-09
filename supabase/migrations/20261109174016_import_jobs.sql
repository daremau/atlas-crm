-- CSV import jobs (CRM-040, D-081). One row per upload; the worker owns every transition after
-- creation. The API inserts as the caller (RLS), uploads to the `crm-imports` bucket at
-- `storage_path`, and enqueues `import.contacts`. `storage_path` is generated, so a client can
-- never choose where its object lands, and the only client-writable columns are the organization
-- and the display filename. No update/delete grants: progress is the worker's (service role) and
-- a failed start goes through `fail_import_job` below.

create table public.import_jobs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  filename         text not null check (char_length(btrim(filename)) between 1 and 200),
  storage_path     text generated always as (
    organization_id::text || '/imports/' || id::text || '/source.csv'
  ) stored,
  status           text not null default 'PENDING'
    check (status in ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  total_rows       integer check (total_rows is null or total_rows >= 0),
  processed_rows   integer not null default 0 check (processed_rows >= 0),
  successful_rows  integer not null default 0 check (successful_rows >= 0),
  failed_rows      integer not null default 0 check (failed_rows >= 0),
  reject_path      text check (
    reject_path is null
    or (char_length(reject_path) between 1 and 512
        and reject_path like organization_id::text || '/imports/' || id::text || '/%')
  ),
  error            text check (error is null or char_length(error) between 1 and 2000),
  created_at       timestamptz not null default now(),
  started_at       timestamptz,
  completed_at     timestamptz,
  constraint import_jobs_org_id_key unique (organization_id, id)
);

create index import_jobs_org_created_idx
  on public.import_jobs (organization_id, created_at desc, id desc);

alter table public.import_jobs enable row level security;

revoke all on public.import_jobs from anon, authenticated;
grant select on public.import_jobs to authenticated;
-- `id`, `storage_path`, `created_by`, status, counters and timestamps are server-owned.
grant insert (organization_id, filename) on public.import_jobs to authenticated;

create policy import_jobs_select_member on public.import_jobs
  for select to authenticated
  using (private.is_org_member(organization_id));

-- `created_by` defaults to auth.uid(); pinning it in the check means an authenticated client can
-- never attribute an import to another user even if the column were granted in future.
create policy import_jobs_insert_member on public.import_jobs
  for insert to authenticated
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid()));

-- Marks a job the API could not start (Storage upload or queue publish failed) as FAILED, in
-- place of a PENDING row with no file and no job. Definer because clients have no update grant
-- (the worker writes progress with the service role). Authorizes itself: member (else NOT_FOUND,
-- hiding the organization), creator only, and it only ever leaves PENDING. Idempotent for a job
-- already in another state: returns the row unchanged.
create or replace function public.fail_import_job(
  p_org_id    uuid,
  p_import_id uuid,
  p_error     text
)
returns public.import_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.import_jobs;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if not private.is_org_member(p_org_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  select * into v_job
  from public.import_jobs
  where organization_id = p_org_id
    and id = p_import_id
  for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_job.created_by is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_job.status <> 'PENDING' then
    return v_job;
  end if;

  update public.import_jobs
  set status = 'FAILED',
      error = left(coalesce(nullif(btrim(p_error), ''), 'The import could not be started'), 2000),
      completed_at = now()
  where id = v_job.id
  returning * into v_job;

  return v_job;
end;
$$;

revoke execute on function public.fail_import_job(uuid, uuid, text) from public, anon;
grant execute on function public.fail_import_job(uuid, uuid, text) to authenticated;
