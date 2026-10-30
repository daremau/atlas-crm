-- Audit coverage (CRM-033, D-076): every important mutation leaves an append-only row in
-- the same transaction, and `GET /organizations/:orgId/audit-events` reads them back.
--
-- Writes come from two places, both atomic with the mutation:
-- 1. `private.audit_write()`, a SECURITY DEFINER trigger helper behind AFTER INSERT/UPDATE
--    triggers on companies, contacts and deals. Definer because clients have no write grant on
--    `audit_events` and must never gain one (they could forge history); the outer statement's
--    RLS already authorized the mutation, and the helper only records `auth.uid()` plus OLD/NEW
--    whitelists. No DELETE trigger (cascade deletes need no history).
--    Skips: deal updates that change `pipeline_stage_id` (the move RPC audits those atomically,
--    D-057 — no duplicates) and updates whose whitelisted snapshot is identical (no-op saves
--    stay quiet). `version`/timestamps are not business data and stay out of the snapshots.
-- 2. The security-definer RPCs below, extended in place (same signatures, same errors): member,
--    invitation and organization lifecycle events.
-- Snapshots hold identity, ownership, money and lifecycle columns — the important
-- mutations — not prose or contact details (website, phone, description, job_title and notes stay
-- out to keep the log signal-rich). Same visibility as the record itself, so no new PII surface.

-- The entity vocabulary grows: deal and task were CRM-024/028.
alter table public.audit_events
  drop constraint audit_events_entity_type_check,
  add constraint audit_events_entity_type_check check (
    entity_type in ('deal', 'task', 'company', 'contact', 'member', 'invitation', 'organization'));

-- The action filter on the read API.
create index audit_events_org_action_idx
  on public.audit_events (organization_id, action, created_at desc, id desc);

create or replace function private.audit_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := (select auth.uid());
  v_entity   text;
  v_action   text;
  v_before   jsonb;
  v_after    jsonb;
  v_old_snap jsonb;
  v_new_snap jsonb;
begin
  if TG_TABLE_NAME = 'companies' then
    v_entity := 'company';
    v_old_snap := case when TG_OP = 'INSERT' then null else jsonb_build_object(
      'name', OLD.name, 'domain', OLD.domain, 'industry', OLD.industry,
      'ownerId', OLD.owner_id, 'archivedAt', OLD.archived_at) end;
    v_new_snap := jsonb_build_object(
      'name', NEW.name, 'domain', NEW.domain, 'industry', NEW.industry,
      'ownerId', NEW.owner_id, 'archivedAt', NEW.archived_at);
  elsif TG_TABLE_NAME = 'contacts' then
    v_entity := 'contact';
    v_old_snap := case when TG_OP = 'INSERT' then null else jsonb_build_object(
      'companyId', OLD.company_id, 'ownerId', OLD.owner_id,
      'firstName', OLD.first_name, 'lastName', OLD.last_name, 'email', OLD.email,
      'archivedAt', OLD.archived_at) end;
    v_new_snap := jsonb_build_object(
      'companyId', NEW.company_id, 'ownerId', NEW.owner_id,
      'firstName', NEW.first_name, 'lastName', NEW.last_name, 'email', NEW.email,
      'archivedAt', NEW.archived_at);
  elsif TG_TABLE_NAME = 'deals' then
    v_entity := 'deal';
    v_old_snap := case when TG_OP = 'INSERT' then null else jsonb_build_object(
      'companyId', OLD.company_id, 'primaryContactId', OLD.primary_contact_id,
      'ownerId', OLD.owner_id, 'name', OLD.name,
      'value', OLD.value::text, 'currency', OLD.currency,
      'expectedCloseDate', OLD.expected_close_date,
      'archivedAt', OLD.archived_at) end;
    v_new_snap := jsonb_build_object(
      'companyId', NEW.company_id, 'primaryContactId', NEW.primary_contact_id,
      'ownerId', NEW.owner_id, 'name', NEW.name,
      'value', NEW.value::text, 'currency', NEW.currency,
      'expectedCloseDate', NEW.expected_close_date,
      'archivedAt', NEW.archived_at);
  else
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  if TG_OP = 'INSERT' then
    v_action := v_entity || '.created';
    v_before := null;
    v_after := v_new_snap;
  else
    -- Stage moves are audited atomically by move_deal_to_stage (D-057): skip them here so a move
    -- never writes two audit rows. Nested IFs (not one AND chain): SQL does not short-circuit,
    -- and OLD has no pipeline_stage_id on the other tables.
    if TG_TABLE_NAME = 'deals' then
      if OLD.pipeline_stage_id is distinct from NEW.pipeline_stage_id then
        return NEW;
      end if;
    end if;
    if v_old_snap = v_new_snap then
      return NEW;
    end if;
    if OLD.archived_at is null and NEW.archived_at is not null then
      v_action := v_entity || '.archived';
    elsif OLD.archived_at is not null and NEW.archived_at is null then
      v_action := v_entity || '.unarchived';
    else
      v_action := v_entity || '.updated';
    end if;
    v_before := v_old_snap;
    v_after := v_new_snap;
  end if;

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (NEW.organization_id, v_actor, v_entity, NEW.id, v_action, v_before, v_after);
  return NEW;
end;
$$;

-- Trigger functions are not execute-checked at fire time (D-019); the revoke documents that no
-- client role may call the helper directly.
revoke execute on function private.audit_write() from public, anon, authenticated;

create trigger companies_audit_write
  after insert or update on public.companies
  for each row execute function private.audit_write();
create trigger contacts_audit_write
  after insert or update on public.contacts
  for each row execute function private.audit_write();
create trigger deals_audit_write
  after insert or update on public.deals
  for each row execute function private.audit_write();

-- ---------------------------------------------------------------------------------------------
-- Member lifecycle: the shared helper returns the target's previous role; the callers audit it.
-- ---------------------------------------------------------------------------------------------
create or replace function public.change_member_role(p_org_id uuid, p_user_id uuid, p_role text)
returns public.organization_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.organization_members;
  v_old_role text;
begin
  select private.authorize_member_change(p_org_id, p_user_id, p_role) into v_old_role;

  update public.organization_members m
  set role = p_role
  where m.organization_id = p_org_id and m.user_id = p_user_id
  returning m.* into v_row;

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (p_org_id, (select auth.uid()), 'member', p_user_id, 'member.role_changed',
     jsonb_build_object('role', v_old_role), jsonb_build_object('role', p_role));

  return v_row;
end;
$$;

create or replace function public.remove_member(p_org_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_role text;
begin
  select private.authorize_member_change(p_org_id, p_user_id, null) into v_old_role;

  delete from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = p_user_id;

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (p_org_id, (select auth.uid()), 'member', p_user_id, 'member.removed',
     jsonb_build_object('role', v_old_role), null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Invitation lifecycle. Snapshots carry the address and role (both manager-visible already).
-- ---------------------------------------------------------------------------------------------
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

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (p_org_id, v_uid, 'invitation', v_row.id, 'invitation.created',
     null, jsonb_build_object('email', v_email, 'role', p_role));

  return v_row;
end;
$$;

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

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (p_org_id, v_uid, 'invitation', v_inv.id, 'invitation.revoked',
     jsonb_build_object('email', v_inv.email, 'role', v_inv.role), null);
end;
$$;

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

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (v_inv.organization_id, v_uid, 'invitation', v_inv.id, 'invitation.accepted',
     jsonb_build_object('email', v_inv.email, 'role', v_inv.role),
     jsonb_build_object('email', v_inv.email, 'role', v_inv.role));

  return query select v_inv.organization_id, v_inv.role;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Organization creation audits itself (the creator's OWNER membership is part of the same row set
-- and needs no separate event).
-- ---------------------------------------------------------------------------------------------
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

    perform private.create_default_pipeline(v_org.id);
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

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data)
  values
    (v_org.id, v_uid, 'organization', v_org.id, 'organization.created',
     null, jsonb_build_object('name', v_org.name, 'slug', v_org.slug));

  return v_org;
end;
$$;
