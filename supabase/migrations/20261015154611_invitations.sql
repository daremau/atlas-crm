-- Invitations (CRM-013): invite a person by email, let them accept with a single-use token.
-- Authorization mirrors ROLE_CAPABILITIES in packages/contracts/src/authz.ts (members.manage,
-- members.manage_owners). Keep the two in sync.
--
-- The raw token never reaches Postgres: the API sends sha256(token) as lowercase hex (D-036).
-- No client role can select `token_hash`.

create table public.organization_invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email           text not null
                  check (char_length(email) between 3 and 254
                         and email = lower(email)
                         and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Mirrors organization_members.role and ROLES in packages/contracts; keep the lists identical.
  role            text not null check (role in ('OWNER', 'ADMIN', 'MANAGER', 'SALES_REP')),
  token_hash      text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by      uuid references public.profiles (id) on delete set null,
  expires_at      timestamptz not null,
  accepted_at     timestamptz,
  accepted_by     uuid references public.profiles (id) on delete set null,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  check (not (accepted_at is not null and revoked_at is not null))
);

-- One pending invitation per (organization, email).
create unique index organization_invitations_one_pending_idx
  on public.organization_invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

create index organization_invitations_org_created_idx
  on public.organization_invitations (organization_id, created_at desc, id desc);

alter table public.organization_invitations enable row level security;

-- Least privilege: read-only, and only the non-secret columns. `token_hash` is not selectable by
-- any client role. All writes go through the security-definer RPCs below (D-029).
revoke all on public.organization_invitations from anon, authenticated;
grant select (
  id, organization_id, email, role, invited_by, expires_at, accepted_at, accepted_by, revoked_at,
  created_at
) on public.organization_invitations to authenticated;

-- Managers of the organization (members.manage = OWNER, ADMIN; see authz.ts) can read invitations.
create policy organization_invitations_select_managers on public.organization_invitations
  for select to authenticated
  using (private.has_org_role(organization_id, array['OWNER', 'ADMIN']));

-- 1. Create. Security definer because clients have no write grants. It authenticates the caller
-- itself and checks membership and role before touching anything.
create or replace function public.create_invitation(
  p_org_id     uuid,
  p_email      text,
  p_role       text,
  p_token_hash text
)
returns public.organization_invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_validity     constant interval := interval '7 days';  -- how long an invitation stays valid
  c_max_pending  constant integer  := 100;
  v_uid          uuid := (select auth.uid());
  v_caller_role  text;
  v_email        text := lower(btrim(p_email));
  v_pending      integer;
  v_row          public.organization_invitations;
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
  if p_role = 'OWNER' and v_caller_role <> 'OWNER' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_role is null or p_role not in ('OWNER', 'ADMIN', 'MANAGER', 'SALES_REP')
     or v_email is null or char_length(v_email) not between 3 and 254
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.organization_members m
    join auth.users u on u.id = m.user_id
    where m.organization_id = p_org_id and lower(u.email) = v_email
  ) then
    raise exception 'ALREADY_MEMBER' using errcode = 'P0001';
  end if;

  -- An expired invitation can neither be accepted nor re-sent; retire it so the address can be
  -- invited again instead of being blocked by the one-pending-per-email index.
  update public.organization_invitations i
  set revoked_at = now()
  where i.organization_id = p_org_id
    and i.email = v_email
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at <= now();

  select count(*) into v_pending
  from public.organization_invitations i
  where i.organization_id = p_org_id
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
  if v_pending >= c_max_pending then
    raise exception 'INVITATION_LIMIT_REACHED' using errcode = 'P0001';
  end if;

  begin
    insert into public.organization_invitations
      (organization_id, email, role, token_hash, invited_by, expires_at)
    values
      (p_org_id, v_email, p_role, p_token_hash, v_uid, now() + c_validity)
    returning * into v_row;
  exception
    when unique_violation then
      -- Either the pending-per-email index or (practically impossible) a token hash collision.
      raise exception 'INVITATION_ALREADY_PENDING' using errcode = 'P0001';
    when check_violation then
      raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end;

  return v_row;
end;
$$;

-- 2. Revoke. Same caller checks as create; revoking an OWNER invitation needs OWNER.
create or replace function public.revoke_invitation(p_org_id uuid, p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := (select auth.uid());
  v_caller_role text;
  v_inv         public.organization_invitations;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select m.role into v_caller_role
  from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = v_uid;
  if v_caller_role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_caller_role not in ('OWNER', 'ADMIN') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_inv
  from public.organization_invitations i
  where i.id = p_invitation_id and i.organization_id = p_org_id
  for update;
  if not found or v_inv.revoked_at is not null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'INVITATION_ALREADY_USED' using errcode = 'P0001';
  end if;
  if v_inv.role = 'OWNER' and v_caller_role <> 'OWNER' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  update public.organization_invitations i
  set revoked_at = now()
  where i.id = v_inv.id;
end;
$$;

-- 3. Preview. Security definer because the invitee is not a member, so RLS would hide the row. It
-- reveals only these fields and only to someone holding the token. It does not reveal the invited
-- email. An unknown hash returns no row.
create or replace function public.get_invitation_preview(p_token_hash text)
returns table (
  organization_name text,
  role              text,
  inviter_name      text,
  expires_at        timestamptz,
  status            text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.name,
    i.role,
    p.display_name,
    i.expires_at,
    case
      when i.accepted_at is not null then 'accepted'
      when i.revoked_at is not null then 'revoked'
      when i.expires_at <= now() then 'expired'
      else 'pending'
    end
  from public.organization_invitations i
  join public.organizations o on o.id = i.organization_id
  left join public.profiles p on p.id = i.invited_by
  where i.token_hash = p_token_hash
    and (select auth.uid()) is not null;
$$;

-- 4. Accept. Security definer because the invitee is not yet a member. The row lock makes two
-- concurrent accepts of the same token yield exactly one success. Everything happens in one
-- transaction: if the membership insert fails, the invitation stays pending.
create or replace function public.accept_invitation(p_token_hash text)
returns table (organization_id uuid, role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_inv       public.organization_invitations;
  v_email     text;
  v_confirmed timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_inv
  from public.organization_invitations i
  where i.token_hash = p_token_hash
  for update;
  if not found or v_inv.revoked_at is not null then
    raise exception 'INVITATION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'INVITATION_ALREADY_USED' using errcode = 'P0001';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'INVITATION_EXPIRED' using errcode = 'P0001';
  end if;

  -- The caller's own confirmed address, never a client-supplied one (D-037).
  select u.email, u.email_confirmed_at into v_email, v_confirmed
  from auth.users u
  where u.id = v_uid;
  if v_confirmed is null or v_email is null or lower(v_email) <> v_inv.email then
    raise exception 'INVITATION_EMAIL_MISMATCH' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.organization_members m
    where m.organization_id = v_inv.organization_id and m.user_id = v_uid
  ) then
    raise exception 'ALREADY_MEMBER' using errcode = 'P0001';
  end if;

  begin
    insert into public.organization_members (organization_id, user_id, role)
    values (v_inv.organization_id, v_uid, v_inv.role);
  exception
    when unique_violation then
      raise exception 'ALREADY_MEMBER' using errcode = 'P0001';
  end;

  update public.organization_invitations i
  set accepted_at = now(), accepted_by = v_uid
  where i.id = v_inv.id;

  return query select v_inv.organization_id, v_inv.role;
end;
$$;

-- 5. Keyset-paginated listing of pending invitations (security invoker: RLS decides who sees what).
-- A SQL function keeps the (created_at, id) comparison at full microsecond precision in one place.
create or replace function public.list_invitations(
  p_org_id           uuid,
  p_limit            integer,
  p_after_created_at timestamptz default null,
  p_after_id         uuid default null
)
returns table (
  id                uuid,
  email             text,
  role              text,
  invited_by        uuid,
  invited_by_name   text,
  expires_at        timestamptz,
  created_at        timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.email, i.role, i.invited_by, p.display_name, i.expires_at, i.created_at
  from public.organization_invitations i
  left join public.profiles p on p.id = i.invited_by
  where i.organization_id = p_org_id
    and i.accepted_at is null
    and i.revoked_at is null
    and (p_after_created_at is null or (i.created_at, i.id) < (p_after_created_at, p_after_id))
  order by i.created_at desc, i.id desc
  limit least(greatest(p_limit, 1), 101);
$$;

revoke execute on function public.create_invitation(uuid, text, text, text) from public, anon;
revoke execute on function public.revoke_invitation(uuid, uuid) from public, anon;
revoke execute on function public.get_invitation_preview(text) from public, anon;
revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.list_invitations(uuid, integer, timestamptz, uuid) from public, anon;
grant execute on function public.create_invitation(uuid, text, text, text) to authenticated;
grant execute on function public.revoke_invitation(uuid, uuid) to authenticated;
grant execute on function public.get_invitation_preview(text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.list_invitations(uuid, integer, timestamptz, uuid) to authenticated;
