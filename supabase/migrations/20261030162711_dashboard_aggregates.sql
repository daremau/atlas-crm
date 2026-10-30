-- Dashboard aggregates (CRM-032, D-075): one security-invoker function returning a single
-- row of scalars plus `jsonb` groups, so `GET /organizations/:orgId/dashboard` is one round
-- trip. RLS applies to every inner select as the caller. Month boundaries are UTC
-- (`AT TIME ZONE 'UTC'`; `date_trunc` on `timestamptz` would use the session zone). Money leaves
-- SQL as text with exactly two decimals (D-053: `round(..., 2)::text`, empty sums are '0.00');
-- rows with a null value or close date never satisfy a bound. Timestamps travel as
-- `YYYY-MM-DDTHH24:MI:SS.USZ` text so the wire format is deterministic. Active records only.

create or replace function public.get_dashboard(p_org_id uuid)
returns table (
  open_value         text,
  won_revenue        text,
  closing_this_month integer,
  overdue_tasks      integer,
  deals_by_stage     jsonb,
  revenue_by_month   jsonb,
  recent_deals       jsonb,
  tasks_due_soon     jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select coalesce(round(sum(d.value), 2)::text, '0.00')
       from public.deals d
       join public.pipeline_stages s
         on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      where d.organization_id = p_org_id
        and d.archived_at is null
        and s.type = 'OPEN'),
    (select coalesce(round(sum(d.value), 2)::text, '0.00')
       from public.deals d
       join public.pipeline_stages s
         on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      where d.organization_id = p_org_id
        and d.archived_at is null
        and s.type = 'WON'),
    (select count(*)::integer
       from public.deals d
       join public.pipeline_stages s
         on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
      where d.organization_id = p_org_id
        and d.archived_at is null
        and s.type = 'OPEN'
        and d.expected_close_date >= date_trunc('month', (now() at time zone 'UTC'))::date
        and d.expected_close_date < (date_trunc('month', (now() at time zone 'UTC')) + interval '1 month')::date),
    (select count(*)::integer
       from public.tasks t
      where t.organization_id = p_org_id
        and t.archived_at is null
        and t.status = 'OPEN'
        and t.due_at < now()),
    (select coalesce(
       (select jsonb_agg(
                 jsonb_build_object('stageId', g.id, 'stageName', g.name, 'count', g.count)
                 order by g.position)
          from (select s.id as id, s.name as name, s.position as position,
                       count(d.id)::integer as count
                  from public.pipeline_stages s
                  left join public.deals d
                    on d.organization_id = s.organization_id
                   and d.pipeline_stage_id = s.id
                   and d.archived_at is null
                 where s.organization_id = p_org_id
                   and s.pipeline_id = (
                         select p.id from public.pipelines p
                          where p.organization_id = p_org_id and p.is_default)
                 group by s.id, s.name, s.position) g),
       '[]'::jsonb)),
    (select coalesce(
       (select jsonb_agg(row order by row.month) from (
          select to_char(m.month, 'YYYY-MM') as month,
                 coalesce(round(sum(d.value), 2)::text, '0.00') as revenue
            from (select (date_trunc('month', (now() at time zone 'UTC'))::date
                          - (n || ' months')::interval)::date as month
                    from generate_series(0, 5) n) m
            left join public.deals d
              on d.organization_id = p_org_id
             and d.archived_at is null
             and date_trunc('month', d.closed_at at time zone 'UTC')::date = m.month
             and d.pipeline_stage_id in (
                   select s.id from public.pipeline_stages s
                    where s.organization_id = p_org_id and s.type = 'WON')
           group by m.month) row),
       '[]'::jsonb)),
    (select coalesce(
       (select jsonb_agg(row) from (
          select d.id as id,
                 d.name as name,
                 d.value::text as value,
                 d.currency as currency,
                 s.name as "stageName",
                 to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt"
            from public.deals d
            join public.pipeline_stages s
              on s.organization_id = d.organization_id and s.id = d.pipeline_stage_id
           where d.organization_id = p_org_id
             and d.archived_at is null
           order by d.updated_at desc, d.id desc
           limit 5) row),
       '[]'::jsonb)),
    (select coalesce(
       (select jsonb_agg(row) from (
          select t.id as id,
                 t.title as title,
                 to_char(t.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "dueAt",
                 pf.display_name as "assigneeName"
            from public.tasks t
            left join public.organization_members m
              on m.organization_id = t.organization_id and m.user_id = t.assigned_to
            left join public.profiles pf on pf.id = t.assigned_to
           where t.organization_id = p_org_id
             and t.archived_at is null
             and t.status = 'OPEN'
             and t.due_at >= now()
             and t.due_at <= now() + interval '7 days'
           order by t.due_at asc, t.id asc
           limit 5) row),
       '[]'::jsonb))
$$;

revoke execute on function public.get_dashboard(uuid) from public, anon;
grant execute on function public.get_dashboard(uuid) to authenticated;
