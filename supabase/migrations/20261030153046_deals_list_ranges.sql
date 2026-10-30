-- Deal range filters (CRM-031, D-074): `list_deals` gains value and expected-close-date
-- bounds. Adding parameters changes the signature, which would leave the old 14-argument
-- overload callable beside the new one, so the old signature is dropped first and the grants
-- are re-issued for the new one. Rows with a null value/close date never satisfy a bound.
-- `value`/`expected_close_date` range indexes already exist (`deals_org_value_idx`,
-- `deals_org_close_date_idx`).

drop function if exists public.list_deals(uuid, integer, text, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, text, text);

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
  p_q               text default null,
  p_min_value       numeric default null,
  p_max_value       numeric default null,
  p_close_from      date default null,
  p_close_to        date default null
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
     or (p_after_id is null) <> (p_after_value is null)
     or (p_min_value is not null and p_max_value is not null and p_min_value > p_max_value)
     or (p_close_from is not null and p_close_to is not null and p_close_from > p_close_to) then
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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
        and (p_min_value is null or d.value >= p_min_value)
        and (p_max_value is null or d.value <= p_max_value)
        and (p_close_from is null or d.expected_close_date >= p_close_from)
        and (p_close_to is null or d.expected_close_date <= p_close_to)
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

revoke execute on function public.list_deals(uuid, integer, text, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, text, text, numeric, numeric, date, date)
  from public, anon;
grant execute on function public.list_deals(uuid, integer, text, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, text, text, numeric, numeric, date, date)
  to authenticated;
