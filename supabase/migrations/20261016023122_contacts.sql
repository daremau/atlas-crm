-- Contacts (CRM-018): copies the companies conventions (D-043 to D-046) and records D-048.
--
-- D-048: email deduplication, company link and name rules.
--   * `normalized_email` is a STORED GENERATED column, lower(btrim(email)); never client-writable.
--     It is unique per organization among ACTIVE contacts only (partial unique index), so an
--     archived duplicate does not block a new contact, and unarchiving into a clash is a 23505.
--   * The company link is the composite FK (organization_id, company_id) -> companies
--     (organization_id, id) with `on delete set null (company_id)`. A company from another
--     organization and a nonexistent one fail the FK identically (the check runs as the table
--     owner), so nothing leaks. Linking to an archived company is allowed.
--   * first_name and last_name are each optional but one must be non-blank; `full_name` is a
--     stored generated column used for display, sorting and search, so the keyset is (value, id).
-- D-010: unique (organization_id, id) is the parent key deals and activities will reference.

create table public.contacts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  company_id       uuid,
  owner_id         uuid,
  first_name       text check (first_name is null or char_length(first_name) <= 100),
  last_name        text check (last_name is null or char_length(last_name) <= 100),
  full_name        text generated always as (btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))) stored,
  email            text check (email is null or (char_length(email) between 3 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  normalized_email text generated always as (lower(btrim(email))) stored,
  phone            text check (phone is null or char_length(phone) between 3 and 50),
  job_title        text check (job_title is null or char_length(btrim(job_title)) between 1 and 150),
  notes            text check (notes is null or char_length(notes) <= 10000),
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  archived_at      timestamptz,
  constraint contacts_org_id_key unique (organization_id, id),
  constraint contacts_name_present check (char_length(btrim(coalesce(first_name, '') || coalesce(last_name, ''))) > 0),
  -- Deleting a company (never done by clients; there is no delete grant) unlinks its contacts and
  -- clears only company_id, never organization_id.
  constraint contacts_company_fkey foreign key (organization_id, company_id)
    references public.companies (organization_id, id) on delete set null (company_id),
  constraint contacts_owner_fkey foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id)
);

-- One ACTIVE contact per normalized email per organization; archived duplicates do not block.
create unique index contacts_org_email_active_key
  on public.contacts (organization_id, normalized_email)
  where normalized_email is not null and archived_at is null;
create index contacts_org_company_idx    on public.contacts (organization_id, company_id);
create index contacts_org_owner_idx      on public.contacts (organization_id, owner_id);
create index contacts_org_name_idx       on public.contacts (organization_id, full_name, id);
create index contacts_org_created_at_idx on public.contacts (organization_id, created_at desc, id desc);
create index contacts_org_updated_at_idx on public.contacts (organization_id, updated_at desc, id desc);
-- Substring search (`q`) on name and email.
create index contacts_full_name_trgm_idx on public.contacts using gin (full_name extensions.gin_trgm_ops);
create index contacts_email_trgm_idx     on public.contacts using gin (normalized_email extensions.gin_trgm_ops);

create trigger contacts_set_updated_at
  before update on public.contacts
  for each row execute function private.set_updated_at();
create trigger contacts_bump_version
  before update on public.contacts
  for each row execute function private.bump_version();

alter table public.contacts enable row level security;

-- Grants: read everything, write only user-editable columns. Generated columns, `id`, `version`
-- and timestamps are never client-writable; `organization_id` is insert-only (no update grant), so
-- a row can never move tenant. No delete grant: archive instead.
revoke all on public.contacts from anon, authenticated;
grant select on public.contacts to authenticated;
grant insert (organization_id, company_id, owner_id, first_name, last_name, email, phone, job_title, notes)
  on public.contacts to authenticated;
grant update (company_id, owner_id, first_name, last_name, email, phone, job_title, notes, archived_at)
  on public.contacts to authenticated;

-- Policies. Every role holds contacts.read and contacts.write (authz.ts), so plain membership is
-- the right predicate. IF THE CAPABILITY MAP EVER RESTRICTS contacts.write, these insert/update
-- policies must switch to private.has_org_role(...) (tripwire in packages/contracts/src/authz.test.ts).
-- No delete policy: contacts are archived, not deleted.
create policy contacts_select_member on public.contacts
  for select to authenticated
  using (private.is_org_member(organization_id));

create policy contacts_insert_member on public.contacts
  for insert to authenticated
  with check (private.is_org_member(organization_id));

create policy contacts_update_member on public.contacts
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));

-- Keyset-paginated, filterable listing (security invoker: RLS applies, also to the companies join).
-- Six STATIC branches (sort x dir), never SQL built from input; see list_companies (D-046).
-- `name` sorts on the generated full_name. Timestamps travel as text and are cast here to keep
-- microsecond precision.
create or replace function public.list_contacts(
  p_org_id          uuid,
  p_limit           integer,
  p_sort            text default 'name',
  p_dir             text default 'asc',
  p_after_value     text default null,
  p_after_id        uuid default null,
  p_company_id      uuid default null,
  p_owner_id        uuid default null,
  p_archived        text default 'active',
  p_q               text default null
)
returns table (
  id                  uuid,
  organization_id     uuid,
  company_id          uuid,
  owner_id            uuid,
  first_name          text,
  last_name           text,
  full_name           text,
  email               text,
  normalized_email    text,
  phone               text,
  job_title           text,
  notes               text,
  version             integer,
  created_at          timestamptz,
  updated_at          timestamptz,
  archived_at         timestamptz,
  company_name        text,
  company_archived_at timestamptz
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
     or (p_after_id is null) <> (p_after_value is null) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- Escape LIKE metacharacters exactly once, here: backslash first, then % and _.
  if p_q is not null and btrim(p_q) <> '' then
    v_pattern := '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if p_sort = 'name' and p_dir = 'asc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.full_name, c.id) > (p_after_value, p_after_id))
      order by c.full_name asc, c.id asc
      limit v_limit;
  elsif p_sort = 'name' and p_dir = 'desc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.full_name, c.id) < (p_after_value, p_after_id))
      order by c.full_name desc, c.id desc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'asc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.created_at, c.id) > (p_after_value::timestamptz, p_after_id))
      order by c.created_at asc, c.id asc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'desc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.created_at, c.id) < (p_after_value::timestamptz, p_after_id))
      order by c.created_at desc, c.id desc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'asc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.updated_at, c.id) > (p_after_value::timestamptz, p_after_id))
      order by c.updated_at asc, c.id asc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'desc' then
    return query
      select c.id, c.organization_id, c.company_id, c.owner_id, c.first_name, c.last_name, c.full_name,
             c.email, c.normalized_email, c.phone, c.job_title, c.notes, c.version, c.created_at,
             c.updated_at, c.archived_at, co.name, co.archived_at
      from public.contacts c
      left join public.companies co
        on co.organization_id = c.organization_id and co.id = c.company_id
      where c.organization_id = p_org_id
        and (p_company_id is null or c.company_id = p_company_id)
        and (p_owner_id is null or c.owner_id = p_owner_id)
        and (p_archived = 'all'
             or (p_archived = 'active' and c.archived_at is null)
             or (p_archived = 'archived' and c.archived_at is not null))
        and (v_pattern is null or c.full_name ilike v_pattern or c.normalized_email ilike v_pattern)
        and (p_after_id is null or (c.updated_at, c.id) < (p_after_value::timestamptz, p_after_id))
      order by c.updated_at desc, c.id desc
      limit v_limit;
  else
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.list_contacts(uuid, integer, text, text, text, uuid, uuid, uuid, text, text)
  from public, anon;
grant execute on function public.list_contacts(uuid, integer, text, text, text, uuid, uuid, uuid, text, text)
  to authenticated;
