-- Deals (CRM-021): the first table with money, a pipeline stage and own-vs-all write rules.
-- Copies the companies/contacts conventions (D-043 to D-046, D-048) and records D-052 to D-054.
--
-- D-052: stage and pipeline are NOT editable through UPDATE. pipeline_id, pipeline_stage_id and
--   closed_at have no update grant; the stage will change only through CRM-024's move RPC, so every
--   move gets history, audit and outbox rows. Create may set the initial pipeline and stage.
--   closed_at is maintained by private.deals_set_closed_at (WON/LOST stage => now(), OPEN => null).
--   deals_stage_fkey (organization_id, pipeline_id, pipeline_stage_id) guarantees that the stage
--   belongs to the deal's pipeline in the same organization.
-- D-053: money. value numeric(14,2) >= 0, currency char(3) A-Z. PostgREST returns numeric as a JSON
--   number (a float in JS), so reads use value::text and list_deals returns value as text. The API
--   never converts money to a JS number.
-- D-054: own vs all. Every member reads deals; OWNER/ADMIN/MANAGER (deals.write.all) write any
--   deal, SALES_REP (deals.write.own) only deals they own. The policies below mirror
--   packages/contracts/src/authz.ts. IF THE CAPABILITY MAP CHANGES who holds deals.write.all, the
--   deals_insert_own_or_all and deals_update_own_or_all policies must change with it (tripwire in
--   packages/contracts/src/authz.test.ts).

-- Parent key for the stage-in-pipeline foreign key (the primary key alone is not enough: a
-- composite FK needs a unique constraint covering exactly its referenced columns).
alter table public.pipeline_stages
  add constraint pipeline_stages_org_pipeline_id_key unique (organization_id, pipeline_id, id);

create table public.deals (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  company_id         uuid,
  primary_contact_id uuid,
  owner_id           uuid,
  pipeline_id        uuid not null,
  pipeline_stage_id  uuid not null,
  name               text not null check (char_length(btrim(name)) between 1 and 200),
  description        text check (description is null or char_length(description) <= 10000),
  value              numeric(14,2) not null default 0 check (value >= 0),
  currency           char(3) not null check (currency ~ '^[A-Z]{3}$'),
  expected_close_date date,
  closed_at          timestamptz,
  version            integer not null default 1,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  archived_at        timestamptz,
  constraint deals_org_id_key unique (organization_id, id),
  constraint deals_company_fkey foreign key (organization_id, company_id)
    references public.companies (organization_id, id) on delete set null (company_id),
  constraint deals_primary_contact_fkey foreign key (organization_id, primary_contact_id)
    references public.contacts (organization_id, id) on delete set null (primary_contact_id),
  constraint deals_owner_fkey foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id),
  constraint deals_pipeline_fkey foreign key (organization_id, pipeline_id)
    references public.pipelines (organization_id, id) on delete restrict,
  -- Stages are never deleted today (no delete grant, D-050); restrict keeps it that way.
  constraint deals_stage_fkey foreign key (organization_id, pipeline_id, pipeline_stage_id)
    references public.pipeline_stages (organization_id, pipeline_id, id) on delete restrict
);

create index deals_org_stage_idx        on public.deals (organization_id, pipeline_stage_id);
create index deals_org_owner_idx        on public.deals (organization_id, owner_id);
create index deals_org_close_date_idx   on public.deals (organization_id, expected_close_date);
create index deals_org_company_idx      on public.deals (organization_id, company_id);
create index deals_org_contact_idx      on public.deals (organization_id, primary_contact_id);
create index deals_org_name_idx         on public.deals (organization_id, name, id);
create index deals_org_created_at_idx   on public.deals (organization_id, created_at desc, id desc);
create index deals_org_updated_at_idx   on public.deals (organization_id, updated_at desc, id desc);
create index deals_org_value_idx        on public.deals (organization_id, value, id);
-- Substring search (`q`) on name.
create index deals_name_trgm_idx on public.deals using gin (name extensions.gin_trgm_ops);

-- closed_at follows the stage type (D-052). Not security definer: it runs as the writer, who can
-- read the stage rows of their own organization (and the move RPC is security invoker too).
create or replace function private.deals_set_closed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_type text;
begin
  if tg_op = 'UPDATE' and new.pipeline_stage_id is not distinct from old.pipeline_stage_id then
    return new;
  end if;

  select s.type into v_type
  from public.pipeline_stages s
  where s.organization_id = new.organization_id and s.id = new.pipeline_stage_id;

  if v_type in ('WON', 'LOST') then
    new.closed_at := now();
  else
    new.closed_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.deals_set_closed_at() from public, anon, authenticated;

create trigger deals_set_updated_at
  before update on public.deals
  for each row execute function private.set_updated_at();
create trigger deals_bump_version
  before update on public.deals
  for each row execute function private.bump_version();
create trigger deals_set_closed_at
  before insert or update of pipeline_stage_id on public.deals
  for each row execute function private.deals_set_closed_at();

alter table public.deals enable row level security;

-- Grants: read everything, write only user-editable columns. pipeline_id, pipeline_stage_id and
-- closed_at are insert-only or server-only (D-052); id, version and timestamps are never writable;
-- organization_id is insert-only. No delete grant: archive instead.
revoke all on public.deals from anon, authenticated;
grant select on public.deals to authenticated;
grant insert (organization_id, company_id, primary_contact_id, owner_id, pipeline_id, pipeline_stage_id,
              name, description, value, currency, expected_close_date)
  on public.deals to authenticated;
grant update (company_id, primary_contact_id, owner_id, name, description, value, currency,
              expected_close_date, archived_at)
  on public.deals to authenticated;

-- Policies (D-054). A write needs membership AND (a write-all role OR owning the deal). The update
-- policy checks the OLD row in `using` and the NEW row in `with check`, so a rep can neither edit a
-- colleague's deal nor take one over by setting owner_id to themselves. No delete policy.
create policy deals_select_member on public.deals
  for select to authenticated
  using (private.is_org_member(organization_id));

create policy deals_insert_own_or_all on public.deals
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or owner_id = (select auth.uid()))
  );

create policy deals_update_own_or_all on public.deals
  for update to authenticated
  using (
    private.is_org_member(organization_id)
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or owner_id = (select auth.uid()))
  )
  with check (
    private.is_org_member(organization_id)
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or owner_id = (select auth.uid()))
  );

-- Keyset-paginated, filterable listing (security invoker: RLS applies, also to the joins).
-- Eight STATIC branches (sort x dir), never SQL built from input; see list_companies (D-046).
-- `value` is returned as text and the cursor value is cast back to numeric here (D-053).
create or replace function public.list_deals(
  p_org_id          uuid,
  p_limit           integer,
  p_sort            text default 'created_at',
  p_dir             text default 'desc',
  p_after_value     text default null,
  p_after_id        uuid default null,
  p_pipeline_id     uuid default null,
  p_stage_id        uuid default null,
  p_status          text default 'all',
  p_owner_id        uuid default null,
  p_company_id      uuid default null,
  p_contact_id      uuid default null,
  p_archived        text default 'active',
  p_q               text default null
)
returns table (
  id                  uuid,
  organization_id     uuid,
  company_id          uuid,
  primary_contact_id  uuid,
  owner_id            uuid,
  pipeline_id         uuid,
  pipeline_stage_id   uuid,
  name                text,
  description         text,
  value               text,
  currency            text,
  expected_close_date date,
  closed_at           timestamptz,
  version             integer,
  created_at          timestamptz,
  updated_at          timestamptz,
  archived_at         timestamptz,
  company_name        text,
  company_archived_at timestamptz,
  contact_full_name   text,
  contact_archived_at timestamptz,
  pipeline_name       text,
  stage_name          text,
  stage_type          text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit   integer := least(greatest(p_limit, 1), 101);
  v_pattern text;
begin
  if p_archived not in ('active', 'archived', 'all')
     or p_status not in ('open', 'won', 'lost', 'all')
     or (p_after_id is null) <> (p_after_value is null) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- Escape LIKE metacharacters exactly once, here: backslash first, then % and _.
  if p_q is not null and btrim(p_q) <> '' then
    v_pattern := '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if p_sort = 'name' and p_dir = 'asc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.name, d.id) > (p_after_value, p_after_id))
      order by d.name asc, d.id asc
      limit v_limit;
  elsif p_sort = 'name' and p_dir = 'desc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.name, d.id) < (p_after_value, p_after_id))
      order by d.name desc, d.id desc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'asc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.created_at, d.id) > (p_after_value::timestamptz, p_after_id))
      order by d.created_at asc, d.id asc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'desc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.created_at, d.id) < (p_after_value::timestamptz, p_after_id))
      order by d.created_at desc, d.id desc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'asc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.updated_at, d.id) > (p_after_value::timestamptz, p_after_id))
      order by d.updated_at asc, d.id asc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'desc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.updated_at, d.id) < (p_after_value::timestamptz, p_after_id))
      order by d.updated_at desc, d.id desc
      limit v_limit;
  elsif p_sort = 'value' and p_dir = 'asc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.value, d.id) > (p_after_value::numeric, p_after_id))
      order by d.value asc, d.id asc
      limit v_limit;
  elsif p_sort = 'value' and p_dir = 'desc' then
    return query
      select d.id, d.organization_id, d.company_id, d.primary_contact_id, d.owner_id, d.pipeline_id,
             d.pipeline_stage_id, d.name, d.description, d.value::text, d.currency::text,
             d.expected_close_date, d.closed_at, d.version, d.created_at, d.updated_at, d.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, p.name, s.name, s.type
      from public.deals d
      join public.pipelines p
        on p.organization_id = d.organization_id and p.id = d.pipeline_id
      join public.pipeline_stages s
        on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      left join public.companies co
        on co.organization_id = d.organization_id and co.id = d.company_id
      left join public.contacts ct
        on ct.organization_id = d.organization_id and ct.id = d.primary_contact_id
      where d.organization_id = p_org_id
        and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
        and (p_stage_id is null or d.pipeline_stage_id = p_stage_id)
        and (p_status = 'all' or s.type = upper(p_status))
        and (p_owner_id is null or d.owner_id = p_owner_id)
        and (p_company_id is null or d.company_id = p_company_id)
        and (p_contact_id is null or d.primary_contact_id = p_contact_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and d.archived_at is null)
             or (p_archived = 'archived' and d.archived_at is not null))
        and (v_pattern is null or d.name ilike v_pattern)
        and (p_after_id is null or (d.value, d.id) < (p_after_value::numeric, p_after_id))
      order by d.value desc, d.id desc
      limit v_limit;
  else
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.list_deals(uuid, integer, text, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, text, text)
  from public, anon;
grant execute on function public.list_deals(uuid, integer, text, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, text, text)
  to authenticated;
