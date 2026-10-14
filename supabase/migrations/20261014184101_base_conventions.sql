-- Non-exposed schema for RLS helpers and internal functions (AGENTS.md section 7).
-- It is deliberately absent from [api] schemas in supabase/config.toml, so PostgREST never serves it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- RLS policies run as the calling role, so authenticated needs usage to reach helper functions
-- that later issues add. Usage alone exposes nothing over HTTP.
grant usage on schema private to authenticated, service_role;

-- Shared updated_at trigger function; attach with a before-update trigger on each table.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
