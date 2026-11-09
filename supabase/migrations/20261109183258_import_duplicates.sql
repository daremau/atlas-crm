-- Duplicate detection for CSV imports (CRM-043, D-084).
--
-- The worker streams rows in batches of 500 and asks one question per batch instead of querying
-- per row. "Duplicate" follows D-048 exactly: the same organization plus the same normalized
-- email among ACTIVE contacts; an archived contact does not block a new import. The function is
-- security invoker and executable by service_role only (D-009); the caller passes the envelope's
-- organization id, and this function never widens that scope.

create or replace function public.find_import_duplicates(p_org_id uuid, p_emails text[])
returns table (normalized_email text)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct c.normalized_email
  from public.contacts c
  where c.organization_id = p_org_id
    and c.archived_at is null
    and c.normalized_email = any (p_emails);
$$;

revoke execute on function public.find_import_duplicates(uuid, text[]) from public, anon, authenticated;
grant execute on function public.find_import_duplicates(uuid, text[]) to service_role;
