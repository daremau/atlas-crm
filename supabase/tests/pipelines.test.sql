begin;
select plan(35);

-- Fixtures: org X (A owner, B manager), org Y (C owner).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-pipelines');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-pipelines');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-pipelines'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-pipelines'), true);
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.pipe_y', (select id::text from public.pipelines where organization_id = current_setting('test.org_y')::uuid), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER');

-- Structure
select is((select relrowsecurity from pg_class where oid = 'public.pipelines'::regclass), true, 'RLS is enabled on pipelines');
select is((select relrowsecurity from pg_class where oid = 'public.pipeline_stages'::regclass), true, 'RLS is enabled on pipeline_stages');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'pipelines'), array['SELECT'], 'pipelines has a select policy only');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'pipeline_stages'), array['SELECT'], 'pipeline_stages has a select policy only');
select is(has_function_privilege('authenticated', 'private.create_default_pipeline(uuid)', 'execute'), false, 'authenticated cannot execute create_default_pipeline');
select is(has_function_privilege('anon', 'private.create_default_pipeline(uuid)', 'execute'), false, 'anon cannot execute create_default_pipeline');
select is(has_function_privilege('authenticated', 'private.assert_org_has_default_pipeline()', 'execute'), false, 'authenticated cannot execute the constraint-trigger function');

-- create_organization created the default pipeline and stages in the same transaction
select is((select count(*)::int from public.pipelines where organization_id = current_setting('test.org_x')::uuid), 1, 'create_organization creates exactly one pipeline');
select is((select name || ':' || is_default::text from public.pipelines where id = current_setting('test.pipe_x')::uuid), 'Sales pipeline:true', 'it is the default "Sales pipeline"');
select is(
  (select array_agg(name || ':' || type order by position) from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid),
  array['Lead:OPEN', 'Qualified:OPEN', 'Proposal:OPEN', 'Negotiation:OPEN', 'Won:WON', 'Lost:LOST'],
  'six stages in order with the right types'
);
select is(
  (select array_agg(position order by position) from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid),
  array[0, 1, 2, 3, 4, 5],
  'positions are 0 to 5'
);
select lives_ok($$set constraints all immediate$$, 'the deferred constraints hold for organizations made by create_organization');
set constraints all deferred;

-- At most one default pipeline
select throws_ok(
  $$insert into public.pipelines (organization_id, name, is_default) values (current_setting('test.org_x')::uuid, 'Second', true)$$,
  '23505', null, 'a second default pipeline violates the partial unique index');
select lives_ok(
  $$insert into public.pipelines (organization_id, name, is_default) values (current_setting('test.org_x')::uuid, 'Extra', false)$$,
  'a non-default pipeline is allowed');

-- At least one default pipeline (deferred constraint trigger)
select throws_ok(
  $x$do $y$ begin delete from public.pipelines where id = current_setting('test.pipe_y')::uuid; set constraints all immediate; end $y$$x$,
  'P0001', 'DEFAULT_PIPELINE_REQUIRED', 'deleting the only default pipeline is refused at commit');
select throws_ok(
  $x$do $y$ begin update public.pipelines set is_default = false where id = current_setting('test.pipe_y')::uuid; set constraints all immediate; end $y$$x$,
  'P0001', 'DEFAULT_PIPELINE_REQUIRED', 'un-defaulting the only default pipeline is refused at commit');
select throws_ok(
  $x$do $y$ begin insert into public.organizations (name, slug) values ('Bare', 'bare-org-pipelines'); set constraints all immediate; end $y$$x$,
  'P0001', 'DEFAULT_PIPELINE_REQUIRED', 'an organization inserted without a pipeline is refused at commit');
select lives_ok(
  $x$do $y$ begin delete from public.organizations where id = current_setting('test.org_y')::uuid; set constraints all immediate; end $y$$x$,
  'deleting a whole organization (cascade) is not blocked by the constraint');

-- Backfill helper: an organization created directly gets its pipeline from the helper
-- (a failed SET CONSTRAINTS ALL IMMEDIATE inside a savepoint leaves the mode immediate)
set constraints all deferred;
insert into public.organizations (name, slug) values ('Direct', 'direct-org-pipelines');
select lives_ok(
  $$select private.create_default_pipeline((select id from public.organizations where slug = 'direct-org-pipelines'))$$,
  'the helper creates the default pipeline for an organization that lacks one');
select is((select count(*)::int from public.pipeline_stages s join public.organizations o on o.id = s.organization_id where o.slug = 'direct-org-pipelines'), 6, 'the helper created six stages');
select lives_ok($$set constraints all immediate$$, 'the backfilled organization satisfies the constraint');
set constraints all deferred;

-- Stage constraints
select throws_ok(
  $$insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, 'Another', 0, 'OPEN'); set constraints all immediate$$,
  '23505', null, 'a duplicate stage position is refused');
select throws_ok(
  $$insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, 'LEAD', 9, 'OPEN')$$,
  '23505', null, 'a duplicate stage name is refused case-insensitively');
select throws_ok(
  $$insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, 'Odd', 9, 'MAYBE')$$,
  '23514', null, 'an unknown stage type is refused');
select throws_ok(
  $$insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_y')::uuid, 'Cross', 9, 'OPEN')$$,
  '23503', null, 'a stage cannot reference another tenant''s pipeline');

-- RLS: members read, outsiders do not, nobody writes
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from public.pipelines where organization_id = current_setting('test.org_x')::uuid), 2, 'a member sees their organization''s pipelines');
select is((select count(*)::int from public.pipeline_stages where organization_id = current_setting('test.org_x')::uuid), 6, 'a member sees their organization''s stages');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.pipelines where organization_id = current_setting('test.org_x')::uuid), 0, 'an outsider sees none of org X''s pipelines');
select is((select count(*)::int from public.pipeline_stages where organization_id = current_setting('test.org_x')::uuid), 0, 'an outsider sees none of org X''s stages');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$insert into public.pipelines (organization_id, name) values (current_setting('test.org_x')::uuid, 'Mine')$$, '42501', null, 'authenticated cannot insert pipelines');
select throws_ok($$update public.pipelines set name = 'Hacked'$$, '42501', null, 'authenticated cannot update pipelines');
select throws_ok($$delete from public.pipelines$$, '42501', null, 'authenticated cannot delete pipelines');
select throws_ok($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position, type) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, 'Mine', 9, 'OPEN')$$, '42501', null, 'authenticated cannot insert stages');
select throws_ok($$update public.pipeline_stages set name = 'Hacked'$$, '42501', null, 'authenticated cannot update stages');
select throws_ok($$delete from public.pipeline_stages$$, '42501', null, 'authenticated cannot delete stages');
reset role;

select * from finish();
rollback;
