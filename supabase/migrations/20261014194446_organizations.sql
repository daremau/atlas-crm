-- Organizations and memberships (CRM-011): the first tenant tables.
-- Every later tenant table copies the patterns set here: RLS helpers in the private schema,
-- least-privilege grants, no direct writes, and RPCs that raise stable domain error codes.

create table public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  slug       text not null
             check (char_length(slug) between 3 and 48 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_slug_key unique (slug)
);

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function private.set_updated_at();

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- References profiles (not auth.users) so CRM-012 can embed display names.
  user_id         uuid not null references public.profiles (id) on delete cascade,
  -- Mirrored as ROLES in packages/contracts/src/index.ts; keep the two lists identical.
  role            text not null check (role in ('OWNER', 'ADMIN', 'MANAGER', 'SALES_REP')),
  created_at      timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_members_user_id_idx on public.organization_members (user_id);

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

-- RLS helpers. They live in the non-exposed private schema and are security definer so that a
-- policy on organization_members can ask "is the caller a member?" without recursing into its own
-- policies. `(select auth.uid())` is evaluated once per statement, not per row.
create or replace function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.has_org_role(p_org_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

revoke execute on function private.is_org_member(uuid) from public, anon;
revoke execute on function private.has_org_role(uuid, text[]) from public, anon;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.has_org_role(uuid, text[]) to authenticated;

-- Least privilege: read-only for signed-in users. All writes go through RPCs, because a direct
-- insert into organization_members would let a user add themselves to any organization.
revoke all on public.organizations from anon, authenticated;
revoke all on public.organization_members from anon, authenticated;
grant select on public.organizations to authenticated;
grant select on public.organization_members to authenticated;

create policy organizations_select_member on public.organizations
  for select to authenticated
  using (private.is_org_member(id));

-- CRM-012 widens this to co-members.
create policy organization_members_select_own on public.organization_members
  for select to authenticated
  using (user_id = (select auth.uid()));
-- No insert/update/delete policies or grants on either table (see above).

-- Atomic organization creation (D-002).
-- Security definer is unavoidable: callers deliberately have no insert rights on either table.
-- The function authenticates the caller itself (auth.uid()) and only ever makes the caller the
-- OWNER of the organization it creates; it accepts no user id or role from the client.
create or replace function public.create_organization(p_name text, p_slug text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_org        public.organizations;
  v_constraint text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  begin
    insert into public.organizations (name, slug, created_by)
    values (btrim(p_name), lower(btrim(p_slug)), v_uid)
    returning * into v_org;

    insert into public.organization_members (organization_id, user_id, role)
    values (v_org.id, v_uid, 'OWNER');

    -- CRM-020: default pipeline + stages here (D-002)
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'organizations_slug_key' then
        raise exception 'ORGANIZATION_SLUG_TAKEN' using errcode = 'P0001';
      end if;
      raise;
    when check_violation or not_null_violation then
      raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end;

  return v_org;
end;
$$;

revoke execute on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
