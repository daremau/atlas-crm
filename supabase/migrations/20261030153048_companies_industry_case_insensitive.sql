-- Case-insensitive exact industry match (CRM-031): the companies industry filter was an
-- exact, case-sensitive match ("Exact name" in the UI). The signature is unchanged, so `create
-- or replace` suffices and the grants are untouched. A `lower(industry)` index backs the new
-- predicate.

create index if not exists companies_org_industry_lower_idx
  on public.companies (organization_id, lower(industry));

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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
        and (p_industry is null or lower(c.industry) = lower(p_industry))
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
