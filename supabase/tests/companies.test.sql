begin;
select plan(61);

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
select public.create_organization('Org X', 'org-x-companies');
select public.create_organization('Org W', 'org-w-companies');
select public.create_organization('Org V', 'org-v-companies');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-companies');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-companies'), true);
select set_config('test.org_w', (select id::text from public.organizations where slug = 'org-w-companies'), true);
select set_config('test.org_v', (select id::text from public.organizations where slug = 'org-v-companies'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-companies'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER'),
  (current_setting('test.org_v')::uuid, '00000000-0000-0000-0000-0000000000b2', 'SALES_REP');

-- Structure
select is((select relrowsecurity from pg_class where oid = 'public.companies'::regclass), true, 'RLS is enabled on companies');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'companies'), array['INSERT', 'SELECT', 'UPDATE'], 'exactly select, insert and update policies exist (no delete: archive only)');
select is(has_function_privilege('anon', 'public.list_companies(uuid,integer,text,text,text,uuid,uuid,text,text,text)', 'execute'), false, 'anon cannot execute list_companies');
select is(has_function_privilege('authenticated', 'private.bump_version()', 'execute'), false, 'authenticated cannot execute bump_version directly');

-- Create under RLS
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into public.companies (organization_id, owner_id, name, domain, industry) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Acme', 'acme.com', 'Software')$$, 'a member inserts a company');
select is((select version from public.companies where name = 'Acme'), 1, 'version starts at 1');

-- Version bump and server-owned columns
update public.companies set name = 'Acme Inc' where name = 'Acme';
select is((select version from public.companies where name = 'Acme Inc'), 2, 'an update bumps version to 2');
update public.companies set description = 'x' where name = 'Acme Inc';
select is((select version from public.companies where name = 'Acme Inc'), 3, 'every update bumps version');
select throws_ok($$update public.companies set version = 99 where name = 'Acme Inc'$$, '42501', 'permission denied for table companies', 'version is not client-writable (update)');
select throws_ok($$update public.companies set id = gen_random_uuid() where name = 'Acme Inc'$$, '42501', 'permission denied for table companies', 'id is not client-writable (update)');
select throws_ok($$update public.companies set organization_id = current_setting('test.org_w')::uuid where name = 'Acme Inc'$$, '42501', 'permission denied for table companies', 'organization_id cannot be changed (a row cannot move tenants)');
select throws_ok($$update public.companies set created_at = now() where name = 'Acme Inc'$$, '42501', 'permission denied for table companies', 'created_at is not client-writable');
select throws_ok($$update public.companies set updated_at = now() where name = 'Acme Inc'$$, '42501', 'permission denied for table companies', 'updated_at is not client-writable');
select throws_ok($$insert into public.companies (organization_id, name, version) values (current_setting('test.org_x')::uuid, 'V', 50)$$, '42501', 'permission denied for table companies', 'version is not client-writable (insert)');
select throws_ok($$insert into public.companies (id, organization_id, name) values (gen_random_uuid(), current_setting('test.org_x')::uuid, 'I')$$, '42501', 'permission denied for table companies', 'id is not client-writable (insert)');
select throws_ok($$delete from public.companies$$, '42501', 'permission denied for table companies', 'delete is not granted');

-- Constraints
select throws_ok($$insert into public.companies (organization_id, name) values (current_setting('test.org_x')::uuid, '   ')$$, '23514', null, 'a blank name is refused');
select throws_ok($$insert into public.companies (organization_id, name, domain) values (current_setting('test.org_x')::uuid, 'D', 'ACME.com')$$, '23514', null, 'an uppercase domain is refused');
select throws_ok($$insert into public.companies (organization_id, name, domain) values (current_setting('test.org_x')::uuid, 'D', 'https://acme.com')$$, '23514', null, 'a domain with a scheme is refused');
select throws_ok($$insert into public.companies (organization_id, name, website) values (current_setting('test.org_x')::uuid, 'D', 'ftp://acme.com')$$, '23514', null, 'a non-http website is refused');

-- Owner must be a member of the same organization
select throws_ok($$insert into public.companies (organization_id, owner_id, name) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', 'Stranger-owned')$$, '23503', null, 'an owner from another organization violates the composite FK');
select lives_ok($$insert into public.companies (organization_id, owner_id, name) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'B-owned')$$, 'a member of the organization can own a company');
select lives_ok($$insert into public.companies (organization_id, owner_id, name) values (current_setting('test.org_x')::uuid, null, 'Unowned')$$, 'owner may be null');
reset role;
delete from public.organization_members where organization_id = current_setting('test.org_x')::uuid and user_id = '00000000-0000-0000-0000-0000000000b2';
select is((select owner_id from public.companies where name = 'B-owned'), null, 'removing the owner''s membership clears owner_id');
select is((select organization_id from public.companies where name = 'B-owned'), current_setting('test.org_x')::uuid, '...and leaves organization_id intact');

-- Domain uniqueness among ACTIVE companies
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$insert into public.companies (organization_id, name, domain) values (current_setting('test.org_x')::uuid, 'Dup', 'acme.com')$$, '23505', null, 'a second active company with the same domain is refused');
update public.companies set archived_at = now() where name = 'Acme Inc';
select lives_ok($$insert into public.companies (organization_id, name, domain) values (current_setting('test.org_x')::uuid, 'Dup', 'acme.com')$$, 'an archived company does not block the domain');
select throws_ok($$update public.companies set archived_at = null where name = 'Acme Inc'$$, '23505', null, 'unarchiving into a taken domain is refused');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select lives_ok($$insert into public.companies (organization_id, name, domain) values (current_setting('test.org_y')::uuid, 'Elsewhere', 'acme.com')$$, 'the same domain in another organization is fine');

-- Cross-tenant: C (org Y only) versus org X
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*) from public.companies where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'C cannot read X companies');
select is((select count(*) from public.companies where organization_id = current_setting('test.org_y')::uuid), 1::bigint, 'positive control: C reads Y companies');
with u as (update public.companies set name = 'Hijacked' where organization_id = current_setting('test.org_x')::uuid returning 1) select is((select count(*) from u), 0::bigint, 'C updates 0 rows in X');
select throws_ok($$insert into public.companies (organization_id, name) values (current_setting('test.org_x')::uuid, 'Planted')$$, '42501', null, 'C cannot insert into X (RLS with check)');
select throws_ok($$update public.companies set organization_id = current_setting('test.org_x')::uuid where organization_id = current_setting('test.org_y')::uuid$$, '42501', null, 'C cannot move a Y company into X');
select is((select count(*) from public.list_companies(current_setting('test.org_x')::uuid, 50)), 0::bigint, 'list_companies for X as C is empty');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.companies where name = 'Hijacked' or name = 'Planted'), 0::bigint, 'nothing in X changed');
select is((select count(*) from public.list_companies(current_setting('test.org_x')::uuid, 50, p_archived => 'all')), 4::bigint, 'positive control: A lists X (all): Acme Inc, B-owned, Unowned, Dup');

-- Sorting fixtures (org W): ties on name, created_at and updated_at force the id tie-break.
reset role;
insert into public.companies (id, organization_id, name, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000001', current_setting('test.org_w')::uuid, 'Beta',  '2026-01-03 00:00:00.000001+00', '2026-02-01 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000002', current_setting('test.org_w')::uuid, 'Alpha', '2026-01-01 00:00:00+00',        '2026-02-05 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000003', current_setting('test.org_w')::uuid, 'Beta',  '2026-01-03 00:00:00.000001+00', '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000004', current_setting('test.org_w')::uuid, 'Gamma', '2026-01-02 00:00:00+00',        '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000005', current_setting('test.org_w')::uuid, 'Beta',  '2026-01-05 00:00:00+00',        '2026-02-02 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000006', current_setting('test.org_w')::uuid, 'Delta', '2026-01-04 00:00:00+00',        '2026-02-04 00:00:00+00');

-- Walks every page (size 2) the way the API does and returns the ids as short numbers. Runs as the
-- superuser: list_companies filters on organization_id itself, and RLS is tested separately.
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
    for r in select * from public.list_companies(current_setting('test.org_w')::uuid, 2, p_sort, p_dir, v_val, v_id) loop
      v_n := v_n + 1;
      v_ids := v_ids || ltrim(right(r.id::text, 2), '0');
      v_id := r.id;
      v_val := case p_sort when 'name' then r.name when 'created_at' then r.created_at::text else r.updated_at::text end;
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
select is((select count(*) from public.list_companies(current_setting('test.org_w')::uuid, 0)), 1::bigint, 'a limit below 1 is raised to 1');
select throws_ok($$select * from public.list_companies(current_setting('test.org_w')::uuid, 5, 'name; drop table companies', 'asc')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown sort is refused');
select throws_ok($$select * from public.list_companies(current_setting('test.org_w')::uuid, 5, 'name', 'sideways')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown direction is refused');
select throws_ok($$select * from public.list_companies(current_setting('test.org_w')::uuid, 5, p_archived => 'maybe')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown archived filter is refused');
select throws_ok($$select * from public.list_companies(current_setting('test.org_w')::uuid, 5, p_after_value => 'Beta')$$, 'P0001', 'VALIDATION_FAILED', 'a cursor value without an id is refused');

-- Filters and search (org V)
insert into public.companies (organization_id, owner_id, name, industry, archived_at) values
  (current_setting('test.org_v')::uuid, null, '100% Pure', null, null),
  (current_setting('test.org_v')::uuid, null, 'A_B Co', null, null),
  (current_setting('test.org_v')::uuid, null, 'AxB Co', null, null),
  (current_setting('test.org_v')::uuid, null, 'back\slash', null, null),
  (current_setting('test.org_v')::uuid, '00000000-0000-0000-0000-0000000000b2', 'Plain', 'SaaS', null),
  (current_setting('test.org_v')::uuid, null, 'Old Co', 'SaaS', now());
select is((select array_agg(name order by name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => '%')), array['100% Pure'], 'q = % matches the literal percent sign only');
select is((select array_agg(name order by name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => '_')), array['A_B Co'], 'q = _ matches the literal underscore only');
select is((select array_agg(name order by name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => 'a_b')), array['A_B Co'], 'q is case-insensitive and _ is not a wildcard');
select is((select array_agg(name order by name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => '\')), array['back\slash'], 'q = backslash is literal');
select is((select array_agg(name order by name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => 'PURE')), array['100% Pure'], 'q matches substrings case-insensitively');
select is((select count(*) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_q => '   ')), 5::bigint, 'a blank q is ignored');
select is((select count(*) from public.list_companies(current_setting('test.org_v')::uuid, 50)), 5::bigint, 'archived = active is the default');
select is((select array_agg(name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_archived => 'archived')), array['Old Co'], 'archived = archived');
select is((select count(*) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_archived => 'all')), 6::bigint, 'archived = all');
select is((select array_agg(name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_owner_id => '00000000-0000-0000-0000-0000000000b2')), array['Plain'], 'owner filter');
select is((select array_agg(name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_industry => 'SaaS')), array['Plain'], 'industry filter (active only)');
select is((select array_agg(name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_industry => 'saas')), array['Plain'], 'industry filter is case-insensitive');
select is((select array_agg(name) from public.list_companies(current_setting('test.org_v')::uuid, 50, p_industry => 'SAAS')), array['Plain'], 'industry filter is case-insensitive (upper)');

select * from finish();
rollback;
