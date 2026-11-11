begin;
select plan(25);

-- Storage policies for the private CSV bucket (CRM-039). Fixtures mirror the other pgTAP suites:
-- org X (A owner, B manager), org Y (C owner, outsider to X). `set local role authenticated` plus
-- request.jwt.claims is exactly what the Storage API sets on the request connection.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'storage-a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'storage-b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'storage-c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Storage Org X', 'storage-org-x');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Storage Org Y', 'storage-org-y');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'storage-org-x'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'storage-org-y'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER');

-- Bucket configuration
select is(
  (select public from storage.buckets where id = 'crm-imports'),
  false,
  'the crm-imports bucket exists and is private'
);
select is(
  (select file_size_limit from storage.buckets where id = 'crm-imports'),
  10485760::bigint,
  'the bucket caps each object at 10 MiB'
);
select is(
  (select allowed_mime_types from storage.buckets where id = 'crm-imports'),
  array['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain']::text[],
  'the bucket only accepts CSV-ish content types'
);

-- Policies: one per command, authenticated only, bucket-scoped, with check on insert.
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'crm_imports_%'),
  2::bigint,
  'exactly two policies guard the bucket (select and insert)'
);
select is(
  (select array_agg(cmd::text order by cmd) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'crm_imports_%'),
  array['INSERT', 'SELECT'],
  'clients get no update or delete policy'
);
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'crm_imports_%'
     and roles = array['authenticated']::name[]),
  2::bigint,
  'both policies apply to authenticated only'
);
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'crm_imports_%'
     and coalesce(qual, '') || ' ' || coalesce(with_check, '') like '%bucket_id = ''crm-imports''%'),
  2::bigint,
  'both policies are scoped to the crm-imports bucket'
);
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname = 'crm_imports_insert_member'
     and with_check is not null),
  1::bigint,
  'the insert policy has a with check expression'
);

-- Path helper
select is(
  private.storage_org_id(current_setting('test.org_x') || '/imports/11111111-1111-1111-1111-111111111111/contacts.csv'),
  current_setting('test.org_x')::uuid,
  'storage_org_id reads the tenant from the first path segment'
);
select is(private.storage_org_id('not-a-uuid/imports/x/contacts.csv'), null, 'a malformed tenant segment returns null');
select is(private.storage_org_id(''), null, 'an empty name returns null');
select is(has_function_privilege('anon', 'private.storage_org_id(text)', 'execute'), false, 'anon cannot execute storage_org_id');
select is(has_function_privilege('authenticated', 'private.storage_org_id(text)', 'execute'), true, 'authenticated can execute storage_org_id');

-- Members upload and read under their own organization.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select lives_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crm-imports', %L)$$,
    current_setting('test.org_x') || '/imports/11111111-1111-1111-1111-111111111111/contacts.csv'),
  'a member inserts an object under their own organization'
);
select is(
  (select count(*) from storage.objects
   where bucket_id = 'crm-imports' and name like current_setting('test.org_x') || '/%'),
  1::bigint,
  'positive control: the member reads their own object'
);

-- Outsider C (org Y only) cannot see or write org X's objects.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is(
  (select count(*) from storage.objects where bucket_id = 'crm-imports'),
  0::bigint,
  'an outsider reads no objects'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crm-imports', %L)$$,
    current_setting('test.org_x') || '/imports/22222222-2222-2222-2222-222222222222/planted.csv'),
  '42501',
  null,
  'an outsider cannot insert under another organization (RLS with check)'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('crm-imports', 'not-a-uuid/imports/x/contacts.csv')$$,
  '42501',
  null,
  'a malformed tenant segment is a denial, not a cast error'
);
select lives_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crm-imports', %L)$$,
    current_setting('test.org_y') || '/imports/33333333-3333-3333-3333-333333333333/own.csv'),
  'positive control: the outsider uploads under their own organization'
);

-- Uploads are immutable and deletions go through the Storage API only.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
with u as (
  update storage.objects set name = name || '.bak'
  where bucket_id = 'crm-imports'
  returning 1
) select is((select count(*) from u), 0::bigint, 'clients cannot update objects (no update policy)');
select throws_ok(
  $$delete from storage.objects where bucket_id = 'crm-imports'$$,
  '42501',
  'Direct deletion from storage tables is not allowed. Use the Storage API instead.',
  'direct deletion is refused by Storage itself'
);

-- CRM-058 (D-099): traversal in later segments stays contained — the policy keys on the first
-- segment, so a `/../` cannot escape the uploader's tenant at rest.
select lives_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crm-imports', %L)$$,
    current_setting('test.org_x') || '/imports/44444444-4444-4444-4444-444444444444/../../' ||
    current_setting('test.org_y') || '/imports/44444444-4444-4444-4444-444444444444/evil.csv'),
  'a member stores a dotted path under their own first segment'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is(
  (select count(*) from storage.objects
    where bucket_id = 'crm-imports' and name not like current_setting('test.org_y') || '/%'),
  0::bigint,
  'nothing outside the outsider tenant is visible, dotted name included'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is(
  (select count(*) from storage.objects
    where bucket_id = 'crm-imports' and name like '%evil.csv'
      and name like current_setting('test.org_x') || '/%'),
  1::bigint,
  'the dotted name stays under the uploader tenant prefix'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');

-- The same name cannot be stored twice: uniqueness backs immutability at rest.
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crm-imports', %L)$$,
    current_setting('test.org_x') || '/imports/11111111-1111-1111-1111-111111111111/contacts.csv'),
  '23505',
  'duplicate key value violates unique constraint "objects_bucket_id_name_version_key"',
  're-inserting an existing name conflicts instead of overwriting'
);

select * from finish();
rollback;
