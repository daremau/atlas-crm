-- Memberships (CRM-012): co-member visibility, member listing, role change and removal.
-- Authorization mirrors ROLE_CAPABILITIES in packages/contracts/src/authz.ts (members.manage,
-- members.manage_owners). Keep the two in sync.

-- 1. Co-members can see each other's memberships (was: own row only).
drop policy organization_members_select_own on public.organization_members;
create policy organization_members_select_member on public.organization_members
  for select to authenticated
  using (private.is_org_member(organization_id));

-- Owner counting and role filters.
create index organization_members_org_role_idx on public.organization_members (organization_id, role);

-- 2. Profiles of co-members (deferred from CRM-008). Security definer so the policy on profiles
-- can read organization_members without recursing into its policies; it only answers a boolean
-- about the caller's own memberships.
create or replace function private.shares_org_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs on theirs.organization_id = mine.organization_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

revoke execute on function private.shares_org_with(uuid) from public, anon;
grant execute on function private.shares_org_with(uuid) to authenticated;

create policy profiles_select_co_member on public.profiles
  for select to authenticated
  using (private.shares_org_with(id));

-- 3. Keyset-paginated member listing. Security invoker: RLS decides what the caller sees. A SQL
-- function (instead of a PostgREST embed) keeps the (display_name, user_id) keyset comparison in
-- one place, because PostgREST cannot order or filter the parent by an embedded column.
create or replace function public.list_members(
  p_org_id     uuid,
  p_limit      integer,
  p_after_name text default null,
  p_after_id   uuid default null
)
returns table (
  user_id      uuid,
  display_name text,
  avatar_url   text,
  role         text,
  joined_at    timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.user_id, p.display_name, p.avatar_url, m.role, m.created_at
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org_id
    and (p_after_name is null or (p.display_name, m.user_id) > (p_after_name, p_after_id))
  order by p.display_name, m.user_id
  limit least(greatest(p_limit, 1), 101);
$$;

revoke execute on function public.list_members(uuid, integer, text, uuid) from public, anon;
grant execute on function public.list_members(uuid, integer, text, uuid) to authenticated;

-- 4. Shared authorization for role changes and removals. Returns the target's current role.
-- Security definer: callers have no write grants (D-029) and the helper must read memberships of
-- the organization, and lock owner rows, regardless of RLS. It authenticates the caller itself.
create or replace function private.authorize_member_change(
  p_org_id   uuid,
  p_user_id  uuid,
  p_new_role text  -- null for removal
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_caller_role  text;
  v_target_role  text;
  v_owner_count  integer;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select m.role into v_caller_role
  from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = v_uid;
  if v_caller_role is null then
    -- Non-members learn nothing about the organization (D-025).
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_caller_role not in ('OWNER', 'ADMIN') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_new_role is not null and p_new_role not in ('OWNER', 'ADMIN', 'MANAGER', 'SALES_REP') then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- Serialize every ownership change in this organization (D-034). Without the lock, two owners
  -- demoting each other concurrently would each see "another owner exists" and leave zero.
  -- Ordered by user_id so concurrent callers lock in the same order (no deadlock).
  perform 1
  from public.organization_members m
  where m.organization_id = p_org_id and m.role = 'OWNER'
  order by m.user_id
  for update;

  -- Re-read under the lock: the caller's role may have changed while we waited.
  select m.role into v_caller_role
  from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = v_uid;
  if v_caller_role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_caller_role not in ('OWNER', 'ADMIN') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select m.role into v_target_role
  from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = p_user_id;
  if v_target_role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Only owners grant, revoke or remove ownership.
  if (v_target_role = 'OWNER' or p_new_role = 'OWNER') and v_caller_role <> 'OWNER' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- The organization must keep at least one owner.
  if v_target_role = 'OWNER' and p_new_role is distinct from 'OWNER' then
    select count(*) into v_owner_count
    from public.organization_members m
    where m.organization_id = p_org_id and m.role = 'OWNER';
    if v_owner_count <= 1 then
      raise exception 'LAST_OWNER' using errcode = 'P0001';
    end if;
  end if;

  return v_target_role;
end;
$$;

-- Only the security-definer RPCs below call this helper, and they run as the function owner, so no
-- client role needs execute on it (least privilege).
revoke execute on function private.authorize_member_change(uuid, uuid, text) from public, anon, authenticated;

-- 5. Role change. Security definer for the same reason as the helper (no direct write grants).
create or replace function public.change_member_role(p_org_id uuid, p_user_id uuid, p_role text)
returns public.organization_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.organization_members;
begin
  perform private.authorize_member_change(p_org_id, p_user_id, p_role);

  update public.organization_members m
  set role = p_role
  where m.organization_id = p_org_id and m.user_id = p_user_id
  returning m.* into v_row;

  return v_row;
end;
$$;

create or replace function public.remove_member(p_org_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.authorize_member_change(p_org_id, p_user_id, null);

  delete from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = p_user_id;
end;
$$;

revoke execute on function public.change_member_role(uuid, uuid, text) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.change_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
