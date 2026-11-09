-- Outbox dispatcher (CRM-035, D-077): due/dead columns plus the claim function.
--
-- `next_attempt_at` schedules retries with exponential backoff (computed in SQL, the single
-- source: `least(2 ^ attempts * 1s, 1h)`); `failed_at` marks the dead state once attempts reach
-- 10, after which a row is never polled again. Existing unpublished rows default to due now, so
-- nothing written before this migration is stranded. The partial index keeps the poll cheap.
-- `claim_outbox_events` is SECURITY INVOKER (no privilege change: it runs as the service-role
-- caller, which already bypasses RLS) with a pinned `search_path`, executable by `service_role`
-- only — the same shape as the outbox service-role policies. Concurrent dispatchers never
-- double-claim: rows lock with `FOR UPDATE SKIP LOCKED`.

alter table public.outbox_events
  add column next_attempt_at timestamptz not null default now(),
  add column failed_at timestamptz;

create index outbox_events_dispatch_idx
  on public.outbox_events (created_at, id)
  where published_at is null and failed_at is null;

create or replace function public.claim_outbox_events(p_limit integer)
returns setof public.outbox_events
language sql
-- Volatile: it locks rows. STABLE functions cannot use FOR UPDATE.
volatile
security invoker
set search_path = ''
as $$
  select o.*
  from public.outbox_events o
  where o.published_at is null
    and o.failed_at is null
    and o.next_attempt_at <= now()
  order by o.created_at, o.id
  limit least(greatest(p_limit, 1), 1000)
  for update skip locked
$$;

revoke execute on function public.claim_outbox_events(integer) from public, anon, authenticated;
grant execute on function public.claim_outbox_events(integer) to service_role;

-- Records one failed delivery attempt: bumps the counter, remembers the error, backs the next
-- attempt off exponentially (`least(2 ^ attempts * 1s, 1h)` on the new count) and marks the row
-- dead at 10 attempts, after which the claim above never returns it. Single statement, so a
-- crash between claim and mark cannot strand a row: it stays due and is reclaimed.
create or replace function public.fail_outbox_event(p_id uuid, p_error text)
returns setof public.outbox_events
language sql
security invoker
set search_path = ''
as $$
  update public.outbox_events o
  set attempts = o.attempts + 1,
      last_error = p_error,
      next_attempt_at = now() + least(((2 ^ o.attempts) || ' seconds')::interval, interval '1 hour'),
      failed_at = case when o.attempts + 1 >= 10 then now() end
  where o.id = p_id
  returning o.*;
$$;

revoke execute on function public.fail_outbox_event(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_outbox_event(uuid, text) to service_role;
