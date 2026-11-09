-- Private CSV import bucket (CRM-039). The bucket lives in a migration, not the dashboard, so every
-- environment gets the same object store. Objects are stored at
-- `<organization_id>/imports/<import_id>/<filename>` (plan section 29); the first path segment is
-- the tenant, and only members of that organization may read or write under it. The worker writes
-- reject reports and clears imports with the service role, which bypasses RLS by design (D-009).
--
-- The API validates size, extension and content before it uploads (CRM-040) and the worker streams
-- (CRM-041). The bucket limit and MIME allow-list here are defence in depth: Storage refuses the
-- obvious even if a caller reaches it directly with a user token.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'crm-imports',
  'crm-imports',
  false,
  10485760, -- 10 MiB
  array['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Extracts the tenant from an object's first path segment. A malformed segment returns null
-- instead of raising: a policy that casts directly would turn a bad path into 22P02 (an error
-- rather than a denial), and `private.is_org_member(null)` is false.
create or replace function private.storage_org_id(p_name text)
returns uuid
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  if split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return split_part(p_name, '/', 1)::uuid;
  end if;
  return null;
end;
$$;

revoke execute on function private.storage_org_id(text) from public, anon;
grant execute on function private.storage_org_id(text) to authenticated;

-- Upload and download only. Objects are immutable for clients: no update, and no delete (cleanup
-- is a service-role operation), matching the append-only treatment of audit data.
create policy crm_imports_select_member on storage.objects
  for select to authenticated
  using (bucket_id = 'crm-imports' and private.is_org_member(private.storage_org_id(name)));

create policy crm_imports_insert_member on storage.objects
  for insert to authenticated
  with check (bucket_id = 'crm-imports' and private.is_org_member(private.storage_org_id(name)));
