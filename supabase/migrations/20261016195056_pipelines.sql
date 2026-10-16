-- Pipelines and ordered stages (CRM-020).
--
-- D-050: pipelines and stages are READ-ONLY for clients. `select` through RLS only: no write grants
--   and no write policies, like a lookup table. The only writer is create_organization (D-002) via
--   private.create_default_pipeline. A future management feature adds RPCs/grants and a `version`
--   column (D-044) at the same time; until then a version column would be dead weight.
-- D-051: exactly one default pipeline per organization, enforced in the database:
--   * at most one: partial unique index pipelines_one_default_per_org;
--   * at least one: a deferred constraint trigger checked at commit.
-- D-010: unique (organization_id, id) on both tables is the parent key deals will reference.

create table public.pipelines (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 100),
  is_default      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint pipelines_org_id_key unique (organization_id, id)
);

create unique index pipelines_one_default_per_org
  on public.pipelines (organization_id) where is_default;
create index pipelines_org_name_idx on public.pipelines (organization_id, name, id);

create trigger pipelines_set_updated_at
  before update on public.pipelines
  for each row execute function private.set_updated_at();

create table public.pipeline_stages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  pipeline_id     uuid not null,
  name            text not null check (char_length(btrim(name)) between 1 and 100),
  position        integer not null check (position >= 0),
  -- Mirrored as STAGE_TYPES in packages/contracts/src/pipeline.ts; keep the two lists identical.
  type            text not null check (type in ('OPEN', 'WON', 'LOST')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint pipeline_stages_org_id_key unique (organization_id, id),
  -- A stage can never belong to another tenant's pipeline.
  constraint pipeline_stages_pipeline_fkey foreign key (organization_id, pipeline_id)
    references public.pipelines (organization_id, id) on delete cascade,
  -- Deferred so a future reorder can swap positions inside one transaction.
  constraint pipeline_stages_position_key unique (pipeline_id, position) deferrable initially deferred
);

create unique index pipeline_stages_pipeline_name_key
  on public.pipeline_stages (pipeline_id, lower(name));
create index pipeline_stages_org_pipeline_position_idx
  on public.pipeline_stages (organization_id, pipeline_id, position);

create trigger pipeline_stages_set_updated_at
  before update on public.pipeline_stages
  for each row execute function private.set_updated_at();

alter table public.pipelines enable row level security;
alter table public.pipeline_stages enable row level security;

revoke all on public.pipelines from anon, authenticated;
revoke all on public.pipeline_stages from anon, authenticated;
grant select on public.pipelines to authenticated;
grant select on public.pipeline_stages to authenticated;

create policy pipelines_select_member on public.pipelines
  for select to authenticated
  using (private.is_org_member(organization_id));
create policy pipeline_stages_select_member on public.pipeline_stages
  for select to authenticated
  using (private.is_org_member(organization_id));
-- No insert/update/delete policies or grants (D-050).

-- Default pipeline + stages (D-002). NOT security definer: it is only called from the definer
-- create_organization and from the backfill below, which both run as the table owner.
create or replace function private.create_default_pipeline(p_org_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_pipeline_id uuid;
begin
  insert into public.pipelines (organization_id, name, is_default)
  values (p_org_id, 'Sales pipeline', true)
  returning id into v_pipeline_id;

  insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type)
  values
    (p_org_id, v_pipeline_id, 'Lead',        0, 'OPEN'),
    (p_org_id, v_pipeline_id, 'Qualified',   1, 'OPEN'),
    (p_org_id, v_pipeline_id, 'Proposal',    2, 'OPEN'),
    (p_org_id, v_pipeline_id, 'Negotiation', 3, 'OPEN'),
    (p_org_id, v_pipeline_id, 'Won',         4, 'WON'),
    (p_org_id, v_pipeline_id, 'Lost',        5, 'LOST');

  return v_pipeline_id;
end;
$$;

revoke all on function private.create_default_pipeline(uuid) from public, anon, authenticated;

-- "At least one default pipeline" (D-051): checked at commit, so create_organization can insert the
-- organization first and its pipeline second. Passes when the organization no longer exists
-- (cascade delete).
-- Security definer: the deferred check runs at commit as whichever role is committing, and must
-- see the organization and its pipelines regardless of that role's RLS. Otherwise an org the
-- committer cannot see would pass silently. It reads only; it is not executable by any client role.
create or replace function private.assert_org_has_default_pipeline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
begin
  if tg_table_name = 'organizations' then
    v_org_id := new.id;
  else
    v_org_id := old.organization_id;
  end if;

  if exists (select 1 from public.organizations o where o.id = v_org_id)
     and not exists (
       select 1 from public.pipelines p where p.organization_id = v_org_id and p.is_default
     ) then
    raise exception 'DEFAULT_PIPELINE_REQUIRED' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

revoke all on function private.assert_org_has_default_pipeline() from public, anon, authenticated;

create constraint trigger organizations_require_default_pipeline
  after insert on public.organizations
  deferrable initially deferred
  for each row execute function private.assert_org_has_default_pipeline();

create constraint trigger pipelines_require_default_pipeline
  after update of is_default, organization_id or delete on public.pipelines
  deferrable initially deferred
  for each row execute function private.assert_org_has_default_pipeline();

-- Backfill: organizations created before this migration (idempotent: skips those that have one).
do $$
declare
  v_org record;
begin
  for v_org in
    select o.id from public.organizations o
    where not exists (
      select 1 from public.pipelines p where p.organization_id = o.id and p.is_default
    )
  loop
    perform private.create_default_pipeline(v_org.id);
  end loop;
end;
$$;

-- Redefined from 20261014194446_organizations.sql (never edit a committed migration). Behaviour,
-- error codes and security are unchanged; the only difference is the default pipeline (D-002).
-- Security definer is unavoidable: callers deliberately have no insert rights on any of these
-- tables. The function authenticates the caller itself (auth.uid()) and only ever makes the caller
-- the OWNER of the organization it creates; it accepts no user id or role from the client.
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

  return v_org;
end;
$$;

revoke execute on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
