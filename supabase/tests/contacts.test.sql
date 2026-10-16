begin;
select plan(69);

-- Fixtures: org X (A owner, B manager), org Y (C owner, outsider to X), org W (A; sort fixtures),
-- org V (A, B; filter and search fixtures).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-contacts');
select public.create_organization('Org W', 'org-w-contacts');
select public.create_organization('Org V', 'org-v-contacts');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-contacts');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-contacts'), true);
select set_config('test.org_w', (select id::text from public.organizations where slug = 'org-w-contacts'), true);
select set_config('test.org_v', (select id::text from public.organizations where slug = 'org-v-contacts'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-contacts'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER'),
  (current_setting('test.org_v')::uuid, '00000000-0000-0000-0000-0000000000b2', 'SALES_REP');
-- Companies: one in X, one in Y.
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0a1', current_setting('test.org_x')::uuid, 'Acme X'),
  ('00000000-0000-0000-0000-00000000c0b1', current_setting('test.org_y')::uuid, 'Bolt Y');

-- Structure
select is((select relrowsecurity from pg_class where oid = 'public.contacts'::regclass), true, 'RLS is enabled on contacts');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'contacts'), array['INSERT', 'SELECT', 'UPDATE'], 'exactly select, insert and update policies exist (no delete: archive only)');
select is(has_function_privilege('anon', 'public.list_contacts(uuid,integer,text,text,text,uuid,uuid,uuid,text,text)', 'execute'), false, 'anon cannot execute list_contacts');

-- Create under RLS
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into public.contacts (organization_id, owner_id, company_id, first_name, last_name, email) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000c0a1', 'Ann', 'Lee', 'Ann@X.com')$$, 'a member inserts a contact');
select is((select version from public.contacts where last_name = 'Lee'), 1, 'version starts at 1');
select is((select full_name from public.contacts where last_name = 'Lee'), 'Ann Lee', 'full_name is computed');
select is((select normalized_email from public.contacts where last_name = 'Lee'), 'ann@x.com', 'normalized_email is lower(btrim(email))');
select is((select email from public.contacts where last_name = 'Lee'), 'Ann@X.com', 'email keeps what was written (the API trims)');

-- Version bump and server-owned columns
update public.contacts set job_title = 'CTO' where last_name = 'Lee';
select is((select version from public.contacts where last_name = 'Lee'), 2, 'an update bumps version');
select throws_ok($$update public.contacts set version = 99 where last_name = 'Lee'$$, '42501', 'permission denied for table contacts', 'version is not client-writable');
select throws_ok($$update public.contacts set id = gen_random_uuid() where last_name = 'Lee'$$, '42501', 'permission denied for table contacts', 'id is not client-writable');
select throws_ok($$update public.contacts set organization_id = current_setting('test.org_w')::uuid where last_name = 'Lee'$$, '42501', 'permission denied for table contacts', 'organization_id cannot be changed');
select throws_ok($$update public.contacts set full_name = 'Hacked' where last_name = 'Lee'$$, '428C9', null, 'full_name is not client-writable (update)');
select throws_ok($$update public.contacts set normalized_email = 'x@y.zz' where last_name = 'Lee'$$, '428C9', null, 'normalized_email is not client-writable (update)');
select throws_ok($$update public.contacts set created_at = now() where last_name = 'Lee'$$, '42501', 'permission denied for table contacts', 'created_at is not client-writable');
select throws_ok($$update public.contacts set updated_at = now() where last_name = 'Lee'$$, '42501', 'permission denied for table contacts', 'updated_at is not client-writable');
select throws_ok($$insert into public.contacts (organization_id, first_name, normalized_email) values (current_setting('test.org_x')::uuid, 'N', 'n@x.com')$$, '428C9', null, 'normalized_email is not client-writable (insert)');
select throws_ok($$insert into public.contacts (organization_id, first_name, full_name) values (current_setting('test.org_x')::uuid, 'N', 'Full')$$, '428C9', null, 'full_name is not client-writable (insert)');
select throws_ok($$insert into public.contacts (organization_id, first_name, version) values (current_setting('test.org_x')::uuid, 'V', 50)$$, '42501', 'permission denied for table contacts', 'version is not client-writable (insert)');
select throws_ok($$insert into public.contacts (id, organization_id, first_name) values (gen_random_uuid(), current_setting('test.org_x')::uuid, 'I')$$, '42501', 'permission denied for table contacts', 'id is not client-writable (insert)');
select throws_ok($$delete from public.contacts$$, '42501', 'permission denied for table contacts', 'delete is not granted');

-- Constraints
select throws_ok($$insert into public.contacts (organization_id) values (current_setting('test.org_x')::uuid)$$, '23514', null, 'a contact without any name is refused');
select throws_ok($$insert into public.contacts (organization_id, first_name, last_name) values (current_setting('test.org_x')::uuid, '  ', '')$$, '23514', null, 'blank first and last names are refused');
select lives_ok($$insert into public.contacts (organization_id, last_name) values (current_setting('test.org_x')::uuid, 'Solo')$$, 'a last name alone is enough');
select is((select full_name from public.contacts where last_name = 'Solo'), 'Solo', 'full_name has no stray space with one name');
select throws_ok($$insert into public.contacts (organization_id, first_name, email) values (current_setting('test.org_x')::uuid, 'E', 'not-an-email')$$, '23514', null, 'a malformed email is refused');

-- Company link: another organization's company and a nonexistent one fail identically
select throws_ok($$insert into public.contacts (organization_id, first_name, company_id) values (current_setting('test.org_x')::uuid, 'Link', '00000000-0000-0000-0000-00000000c0b1')$$, '23503', null, 'another organization''s company violates the composite FK');
select throws_ok($$insert into public.contacts (organization_id, first_name, company_id) values (current_setting('test.org_x')::uuid, 'Link', gen_random_uuid())$$, '23503', null, 'a nonexistent company violates the same FK');
select throws_ok($$update public.contacts set company_id = '00000000-0000-0000-0000-00000000c0b1' where last_name = 'Lee'$$, '23503', null, 'updating to another organization''s company is refused');

-- Owner must be a member of the same organization
select throws_ok($$insert into public.contacts (organization_id, owner_id, first_name) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', 'Stranger-owned')$$, '23503', null, 'an owner from another organization violates the composite FK');
select lives_ok($$insert into public.contacts (organization_id, owner_id, first_name) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'B-owned')$$, 'a member can own a contact');

-- Email uniqueness among ACTIVE contacts, case-insensitive
select throws_ok($$insert into public.contacts (organization_id, first_name, email) values (current_setting('test.org_x')::uuid, 'Dup', 'ann@x.COM')$$, '23505', null, 'a second active contact with the same email (any case) is refused');
update public.contacts set archived_at = now() where last_name = 'Lee';
select lives_ok($$insert into public.contacts (organization_id, first_name, email) values (current_setting('test.org_x')::uuid, 'Dup', 'ann@x.com')$$, 'an archived contact does not block the email');
select throws_ok($$update public.contacts set archived_at = null where last_name = 'Lee'$$, '23505', null, 'unarchiving into a taken email is refused');
select lives_ok($$insert into public.contacts (organization_id, first_name) values (current_setting('test.org_x')::uuid, 'NoMail1'), (current_setting('test.org_x')::uuid, 'NoMail2')$$, 'several contacts without an email are fine');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select lives_ok($$insert into public.contacts (organization_id, first_name, email) values (current_setting('test.org_y')::uuid, 'Elsewhere', 'ann@x.com')$$, 'the same email in another organization is fine');

-- Cross-tenant: C (org Y only) versus org X
select is((select count(*) from public.contacts where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'C cannot read X contacts');
select is((select count(*) from public.contacts where organization_id = current_setting('test.org_y')::uuid), 1::bigint, 'positive control: C reads Y contacts');
with u as (update public.contacts set first_name = 'Hijacked' where organization_id = current_setting('test.org_x')::uuid returning 1) select is((select count(*) from u), 0::bigint, 'C updates 0 rows in X');
select throws_ok($$insert into public.contacts (organization_id, first_name) values (current_setting('test.org_x')::uuid, 'Planted')$$, '42501', null, 'C cannot insert into X (RLS with check)');
select throws_ok($$update public.contacts set organization_id = current_setting('test.org_x')::uuid where organization_id = current_setting('test.org_y')::uuid$$, '42501', null, 'C cannot move a Y contact into X');
select is((select count(*) from public.list_contacts(current_setting('test.org_x')::uuid, 50)), 0::bigint, 'list_contacts for X as C is empty');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.contacts where first_name = 'Hijacked' or first_name = 'Planted'), 0::bigint, 'nothing in X changed');
select is((select count(*) from public.list_contacts(current_setting('test.org_x')::uuid, 50, p_archived => 'all')), 6::bigint, 'positive control: A lists X (all)');
select is((select company_name from public.list_contacts(current_setting('test.org_x')::uuid, 50, p_archived => 'all') where last_name = 'Lee'), 'Acme X', 'list_contacts joins the company name');

-- Deleting a company unlinks its contacts; removing a member unowns theirs (superuser)
reset role;
delete from public.companies where id = '00000000-0000-0000-0000-00000000c0a1';
select is((select company_id from public.contacts where last_name = 'Lee'), null, 'deleting a company clears company_id');
select is((select organization_id from public.contacts where last_name = 'Lee'), current_setting('test.org_x')::uuid, '...and leaves organization_id intact');
delete from public.organization_members where organization_id = current_setting('test.org_x')::uuid and user_id = '00000000-0000-0000-0000-0000000000b2';
select is((select owner_id from public.contacts where first_name = 'B-owned'), null, 'removing the owner''s membership clears owner_id');

-- Sorting fixtures (org W): ties on name, created_at and updated_at force the id tie-break.
insert into public.contacts (id, organization_id, first_name, last_name, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000001', current_setting('test.org_w')::uuid, 'Beta',  null, '2026-01-03 00:00:00.000001+00', '2026-02-01 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000002', current_setting('test.org_w')::uuid, 'Alpha', null, '2026-01-01 00:00:00+00',        '2026-02-05 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000003', current_setting('test.org_w')::uuid, 'Beta',  null, '2026-01-03 00:00:00.000001+00', '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000004', current_setting('test.org_w')::uuid, 'Gamma', null, '2026-01-02 00:00:00+00',        '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000005', current_setting('test.org_w')::uuid, 'Beta',  null, '2026-01-05 00:00:00+00',        '2026-02-02 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000006', current_setting('test.org_w')::uuid, 'Delta', null, '2026-01-04 00:00:00+00',        '2026-02-04 00:00:00+00');

create function pg_temp.walk(p_sort text, p_dir text) returns text language plpgsql as $$
declare
  v_ids text := '';
  v_val text;
  v_id uuid;
  v_n integer;
  r record;
begin
  loop
    v_n := 0;
    for r in select * from public.list_contacts(current_setting('test.org_w')::uuid, 2, p_sort, p_dir, v_val, v_id) loop
      v_n := v_n + 1;
      v_ids := v_ids || ltrim(right(r.id::text, 2), '0');
      v_id := r.id;
      v_val := case p_sort when 'name' then r.full_name when 'created_at' then r.created_at::text else r.updated_at::text end;
    end loop;
    exit when v_n = 0;
  end loop;
  return v_ids;
end;
$$;
select is(pg_temp.walk('name', 'asc'),        '213564', 'name asc, id asc walks every row once');
select is(pg_temp.walk('name', 'desc'),       '465312', 'name desc, id desc');
select is(pg_temp.walk('created_at', 'asc'),  '241365', 'created_at asc (microsecond tie broken by id)');
select is(pg_temp.walk('created_at', 'desc'), '563142', 'created_at desc');
select is(pg_temp.walk('updated_at', 'asc'),  '153462', 'updated_at asc');
select is(pg_temp.walk('updated_at', 'desc'), '264351', 'updated_at desc');
select is((select count(*) from public.list_contacts(current_setting('test.org_w')::uuid, 0)), 1::bigint, 'a limit below 1 is raised to 1');
select throws_ok($$select * from public.list_contacts(current_setting('test.org_w')::uuid, 5, 'name; drop table contacts', 'asc')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown sort is refused');
select throws_ok($$select * from public.list_contacts(current_setting('test.org_w')::uuid, 5, 'name', 'sideways')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown direction is refused');
select throws_ok($$select * from public.list_contacts(current_setting('test.org_w')::uuid, 5, p_archived => 'maybe')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown archived filter is refused');
select throws_ok($$select * from public.list_contacts(current_setting('test.org_w')::uuid, 5, p_after_value => 'Beta')$$, 'P0001', 'VALIDATION_FAILED', 'a cursor value without an id is refused');

-- Filters and search (org V)
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0c1', current_setting('test.org_v')::uuid, 'Acme V');
insert into public.contacts (organization_id, owner_id, company_id, first_name, last_name, email, archived_at) values
  (current_setting('test.org_v')::uuid, null, null, '100% Pure', null, null, null),
  (current_setting('test.org_v')::uuid, null, null, 'A_B', 'Co', null, null),
  (current_setting('test.org_v')::uuid, null, null, 'AxB', 'Co', null, null),
  (current_setting('test.org_v')::uuid, null, null, 'back\slash', null, null, null),
  (current_setting('test.org_v')::uuid, '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000c0c1', 'Plain', 'Person', 'Plain.Person@Mail.example', null),
  (current_setting('test.org_v')::uuid, null, null, 'Old', 'Contact', null, now());
select is((select array_agg(full_name order by full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => '%')), array['100% Pure'], 'q = % matches the literal percent sign only');
select is((select array_agg(full_name order by full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => '_')), array['A_B Co'], 'q = _ matches the literal underscore only');
select is((select array_agg(full_name order by full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => '\')), array['back\slash'], 'q = backslash is literal');
select is((select array_agg(full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => 'PERSON')), array['Plain Person'], 'q matches the name case-insensitively');
select is((select array_agg(full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => 'mail.EXAMPLE')), array['Plain Person'], 'q matches the email too');
select is((select count(*) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_q => '   ')), 5::bigint, 'a blank q is ignored');
select is((select array_agg(full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_archived => 'archived')), array['Old Contact'], 'archived = archived');
select is((select count(*) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_archived => 'all')), 6::bigint, 'archived = all');
select is((select array_agg(full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_owner_id => '00000000-0000-0000-0000-0000000000b2')), array['Plain Person'], 'owner filter');
select is((select array_agg(full_name) from public.list_contacts(current_setting('test.org_v')::uuid, 50, p_company_id => '00000000-0000-0000-0000-00000000c0c1')), array['Plain Person'], 'company filter');

select * from finish();
rollback;
