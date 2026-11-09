-- Batch persistence for CSV imports (CRM-044, D-085).
--
-- One call per 500-row batch: resolve/company-create by case-insensitive name among ACTIVE
-- companies, insert the contacts in one statement, and advance the job's successful counter — all
-- in a single transaction. `on conflict` against the contacts' partial unique index makes a
-- retried batch a no-op for rows that were already inserted; the returned `skipped` count covers
-- both retries and duplicates that raced in after the worker's pre-check.
--
-- Service-role only (D-009): the caller passes the envelope's organization and import id, the
-- function verifies the job belongs to that organization, and every statement is scoped by
-- `p_org_id`. Imports require an email (D-085), so the conflict target always exists.

create or replace function public.insert_import_contacts(
  p_org_id    uuid,
  p_import_id uuid,
  p_rows      jsonb
)
returns table (inserted integer, skipped integer)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_inserted integer;
  v_skipped  integer;
begin
  if not exists (
    select 1
    from public.import_jobs j
    where j.organization_id = p_org_id
      and j.id = p_import_id
  ) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  with input as (
    select x.first_name, x.last_name, x.email, x.phone, x.job_title, x.company_name
    from jsonb_to_recordset(p_rows) as x(
      first_name   text,
      last_name    text,
      email        text,
      phone        text,
      job_title    text,
      company_name text
    )
  ),
  wanted as (
    -- One company per case-insensitive name in this batch.
    select distinct on (lower(btrim(i.company_name)))
      btrim(i.company_name) as name
    from input i
    where i.company_name is not null
      and btrim(i.company_name) <> ''
    order by lower(btrim(i.company_name)), btrim(i.company_name)
  ),
  resolved as (
    select
      w.name,
      (
        select c.id
        from public.companies c
        where c.organization_id = p_org_id
          and c.archived_at is null
          and lower(c.name) = lower(w.name)
        order by c.created_at, c.id
        limit 1
      ) as company_id
    from wanted w
  ),
  created as (
    insert into public.companies (organization_id, name)
    select p_org_id, r.name
    from resolved r
    where r.company_id is null
    returning id, name
  ),
  companies_now as (
    select
      r.name,
      coalesce(
        r.company_id,
        (select c.id from created c where lower(c.name) = lower(r.name) limit 1)
      ) as company_id
    from resolved r
  ),
  ins as (
    insert into public.contacts (
      organization_id, company_id, first_name, last_name, email, phone, job_title
    )
    select
      p_org_id,
      cn.company_id,
      i.first_name,
      i.last_name,
      lower(btrim(i.email)),
      i.phone,
      i.job_title
    from input i
    left join companies_now cn
      on i.company_name is not null
      and btrim(i.company_name) <> ''
      and lower(cn.name) = lower(btrim(i.company_name))
    where i.email is not null
      and btrim(i.email) <> ''
    on conflict (organization_id, normalized_email)
      where normalized_email is not null and archived_at is null
      do nothing
    returning 1
  ),
  updated as (
    update public.import_jobs j
    set successful_rows = j.successful_rows + (select count(*) from ins)
    where j.organization_id = p_org_id
      and j.id = p_import_id
    returning 1
  )
  select
    (select count(*) from ins)::integer,
    (select count(*) from input)::integer - (select count(*) from ins)::integer
  into v_inserted, v_skipped;

  return query select v_inserted, v_skipped;
end;
$$;

revoke execute on function public.insert_import_contacts(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.insert_import_contacts(uuid, uuid, jsonb) to service_role;
