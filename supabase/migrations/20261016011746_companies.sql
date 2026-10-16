-- Companies (CRM-016): the first domain CRUD table. Contacts, deals and tasks copy these patterns.
--
-- D-043: domain tables take DIRECT writes under RLS (membership/auth tables stay RPC-only, D-029,
--        because self-granting is the risk there). Safety comes from three layers:
--        per-command RLS policies, COLUMN-level grants (clients can never write id,
--        version or timestamps; organization_id is insert-only), and composite FKs.
-- D-044: optimistic concurrency. `version` is bumped by a trigger; the API updates
--        `where id = $1 and version = $expected` and answers 409 when zero rows match.
-- D-010: `unique (organization_id, id)` is the parent key contacts and deals will reference.

create extension if not exists pg_trgm with schema extensions;

-- Generic version bump for every mutable domain table. Attach with a BEFORE UPDATE trigger.
-- Not security definer; trigger functions are not execute-checked at fire time (see D-019).
create or replace function private.bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;

revoke execute on function private.bump_version() from public, anon, authenticated;

create table public.companies (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  owner_id        uuid,
  name            text not null check (char_length(btrim(name)) between 1 and 200),
  -- Normalised by the API (lowercase hostname, no scheme or "www."); the check is the backstop.
  domain          text check (domain is null or (
                    char_length(domain) <= 253 and domain = lower(domain)
                    and domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')),
  website         text check (website is null or (char_length(website) <= 2048 and website ~ '^https?://')),
  phone           text check (phone is null or char_length(phone) between 3 and 50),
  industry        text check (industry is null or char_length(btrim(industry)) between 1 and 100),
  description     text check (description is null or char_length(description) <= 5000),
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz,
  constraint companies_org_id_key unique (organization_id, id),
  -- The owner must be a member of the same organization. Removing the member clears only
  -- owner_id (column list needs PG15+), never organization_id.
  constraint companies_owner_fkey foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id)
);

-- Sort indexes for the three orderings (each ends in id for the keyset tie-break).
create index companies_org_name_idx       on public.companies (organization_id, name, id);
create index companies_org_created_at_idx on public.companies (organization_id, created_at desc, id desc);
create index companies_org_updated_at_idx on public.companies (organization_id, updated_at desc, id desc);
create index companies_org_owner_idx      on public.companies (organization_id, owner_id);
create index companies_org_industry_idx   on public.companies (organization_id, industry);
-- One ACTIVE company per domain per organization; archived duplicates do not block.
create unique index companies_org_domain_active_key
  on public.companies (organization_id, domain)
  where domain is not null and archived_at is null;
-- Substring search (`q`) on name.
create index companies_name_trgm_idx on public.companies using gin (name extensions.gin_trgm_ops);

create trigger companies_set_updated_at
  before update on public.companies
  for each row execute function private.set_updated_at();
create trigger companies_bump_version
  before update on public.companies
  for each row execute function private.bump_version();

alter table public.companies enable row level security;

-- Grants: read everything, write only the user-editable columns. `id`, `version`, `created_at`
-- and `updated_at` are never client-writable; `organization_id` is insert-only (no update grant),
-- so a row can never be moved to another tenant. There is no delete grant: archive instead.
revoke all on public.companies from anon, authenticated;
grant select on public.companies to authenticated;
grant insert (organization_id, owner_id, name, domain, website, phone, industry, description)
  on public.companies to authenticated;
grant update (owner_id, name, domain, website, phone, industry, description, archived_at)
  on public.companies to authenticated;

-- Policies. Every role currently holds companies.read and companies.write (authz.ts), so plain
-- membership is the right predicate. IF THE CAPABILITY MAP EVER RESTRICTS companies.write, these
-- insert/update policies must switch to private.has_org_role(...) (see the DB-mirror tripwire in
-- packages/contracts/src/authz.test.ts). No delete policy: companies are archived, not deleted.
create policy companies_select_member on public.companies
  for select to authenticated
  using (private.is_org_member(organization_id));

create policy companies_insert_member on public.companies
  for insert to authenticated
  with check (private.is_org_member(organization_id));

create policy companies_update_member on public.companies
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));

-- Keyset-paginated, filterable listing (security invoker: RLS applies).
-- Sorting is chosen by SIX STATIC BRANCHES (sort x dir), never by building SQL from input, so
-- every ordering is plain SQL the planner can match to an index and there is nothing to inject.
-- Timestamps travel as text in the cursor and are cast here, which keeps full microsecond
-- precision (a JS Date would truncate to milliseconds and skip or repeat rows).
-- `p_after_value` is the previous page's last sort value (name or timestamp text) and
-- `p_after_id` its id; both null means the first page.
create or replace function public.list_companies(
  p_org_id          uuid,
  p_limit           integer,
  p_sort            text default 'name',
  p_dir             text default 'asc',
  p_after_value     text default null,
  p_after_id        uuid default null,
  p_owner_id        uuid default null,
  p_industry        text default null,
  p_archived        text default 'active',
  p_q               text default null
)
returns setof public.companies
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
     or (p_after_id is null) <> (p_after_value is null) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- Escape LIKE metacharacters exactly once, here: backslash first, then % and _.
  if p_q is not null and btrim(p_q) <> '' then
    v_pattern := '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if p_sort = 'name' and p_dir = 'asc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.name, c.id) > (p_after_value, p_after_id))
      order by c.name asc, c.id asc
      limit v_limit;
  elsif p_sort = 'name' and p_dir = 'desc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.name, c.id) < (p_after_value, p_after_id))
      order by c.name desc, c.id desc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'asc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.created_at, c.id) > (p_after_value::timestamptz, p_after_id))
      order by c.created_at asc, c.id asc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'desc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.created_at, c.id) < (p_after_value::timestamptz, p_after_id))
      order by c.created_at desc, c.id desc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'asc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.updated_at, c.id) > (p_after_value::timestamptz, p_after_id))
      order by c.updated_at asc, c.id asc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'desc' then
    return query
      select c.* from public.companies c
      where c.organization_id = p_org_id
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_industry is null or c.industry = p_industry)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.name ilike v_pattern)
        and (p_after_id is null or (c.updated_at, c.id) < (p_after_value::timestamptz, p_after_id))
      order by c.updated_at desc, c.id desc
      limit v_limit;
  else
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

end;
$$;

revoke execute on function public.list_companies(uuid, integer, text, text, text, uuid, uuid, text, text, text)
  from public, anon;
grant execute on function public.list_companies(uuid, integer, text, text, text, uuid, uuid, text, text, text)
  to authenticated;
