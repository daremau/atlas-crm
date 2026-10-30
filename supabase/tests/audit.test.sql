begin;
select plan(22);

-- CRM-033 (D-076): append-only audit with trigger coverage for direct writes and extended RPCs.
-- Fixtures: org X (A owner, B manager), invitee F (f@example.com, confirmed), org Y (C owner).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('00000000-0000-0000-0000-0000000000f6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-audit');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-audit');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-audit'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-audit'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER');
-- A superuser insert audits with a null actor (no caller to attribute): clear the stale jwt
-- claims first, or auth.uid() still names the last act_as user.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c001', current_setting('test.org_x')::uuid, 'Seed Co');
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.won_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Won'), true);

-- Append-only: no update or delete, for anyone (D-004 acceptance criterion).
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$update public.audit_events set action = 'x'$$, '42501', 'permission denied for table audit_events', 'clients cannot update audit rows');
select throws_ok($$delete from public.audit_events$$, '42501', 'permission denied for table audit_events', 'clients cannot delete audit rows');

-- Company lifecycle through the trigger.
insert into public.companies (organization_id, name, industry) values
  (current_setting('test.org_x')::uuid, 'Acme', 'SaaS');
select set_config('test.co_acme', (select id::text from public.companies where organization_id = current_setting('test.org_x')::uuid and name = 'Acme'), true);
select results_eq(
  $$select entity_type, action, actor_id, after_data->>'name', after_data->>'industry', before_data is null from public.audit_events where entity_id = current_setting('test.co_acme')::uuid$$,
  $$values ('company'::text, 'company.created'::text, '00000000-0000-0000-0000-0000000000a1'::uuid, 'Acme'::text, 'SaaS'::text, true)$$,
  'company.created carries the actor and the after snapshot');
update public.companies set name = 'Acme Inc' where id = current_setting('test.co_acme')::uuid;
select results_eq(
  $$select action, before_data->>'name', after_data->>'name' from public.audit_events where entity_id = current_setting('test.co_acme')::uuid and action = 'company.updated'$$,
  $$values ('company.updated'::text, 'Acme'::text, 'Acme Inc'::text)$$,
  'company.updated carries before and after');
update public.companies set name = 'Acme Inc' where id = current_setting('test.co_acme')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.co_acme')::uuid), 2, 'a no-op update writes no audit row');
update public.companies set archived_at = now() where id = current_setting('test.co_acme')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.co_acme')::uuid and action = 'company.archived'), 1, 'archiving writes company.archived');
update public.companies set archived_at = null where id = current_setting('test.co_acme')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.co_acme')::uuid and action = 'company.unarchived'), 1, 'unarchiving writes company.unarchived');

-- Contact lifecycle.
insert into public.contacts (organization_id, first_name, last_name, email) values
  (current_setting('test.org_x')::uuid, 'Ann', 'Lee', 'ann@example.com');
select set_config('test.ct_ann', (select id::text from public.contacts where organization_id = current_setting('test.org_x')::uuid and normalized_email = 'ann@example.com'), true);
select results_eq(
  $$select entity_type, action, after_data->>'firstName', after_data->>'email' from public.audit_events where entity_id = current_setting('test.ct_ann')::uuid$$,
  $$values ('contact'::text, 'contact.created'::text, 'Ann'::text, 'ann@example.com'::text)$$,
  'contact.created carries the name and email snapshot');
update public.contacts set job_title = 'CEO' where id = current_setting('test.ct_ann')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.ct_ann')::uuid and action = 'contact.updated'), 0, 'untracked columns (job_title) do not audit');

-- Deal lifecycle. The move RPC audits the stage change, so the trigger must not duplicate it.
insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Big', 1250.50, 'USD');
select set_config('test.deal_big', (select id::text from public.deals where organization_id = current_setting('test.org_x')::uuid and name = 'Big'), true);
select results_eq(
  $$select entity_type, action, after_data->>'name', after_data->>'value' from public.audit_events where entity_id = current_setting('test.deal_big')::uuid$$,
  $$values ('deal'::text, 'deal.created'::text, 'Big'::text, '1250.50'::text)$$,
  'deal.created carries the exact amount text');
update public.deals set description = 'Renewal' where id = current_setting('test.deal_big')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.deal_big')::uuid and action = 'deal.updated'), 0, 'untracked columns (description) do not audit');
update public.deals set name = 'Bigger' where id = current_setting('test.deal_big')::uuid;
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.deal_big')::uuid and action = 'deal.updated'), 1, 'a tracked change writes deal.updated');
select public.move_deal_to_stage(current_setting('test.org_x')::uuid, current_setting('test.deal_big')::uuid, current_setting('test.won_x')::uuid, 3);
select is((select count(*)::int from public.audit_events where entity_id = current_setting('test.deal_big')::uuid), 3, 'a stage move adds only its own row: created, updated, stage_changed (no trigger duplicate)');

-- Member lifecycle through the extended RPCs.
select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'ADMIN');
select results_eq(
  $$select entity_type, action, actor_id, before_data->>'role', after_data->>'role' from public.audit_events where entity_id = '00000000-0000-0000-0000-0000000000b2'$$,
  $$values ('member'::text, 'member.role_changed'::text, '00000000-0000-0000-0000-0000000000a1'::uuid, 'MANAGER'::text, 'ADMIN'::text)$$,
  'member.role_changed carries the actor and both roles');
select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2');
select results_eq(
  $$select action, before_data->>'role', after_data is null from public.audit_events where entity_id = '00000000-0000-0000-0000-0000000000b2' and action = 'member.removed'$$,
  $$values ('member.removed'::text, 'ADMIN'::text, true)$$,
  'member.removed ends with a null after snapshot');

-- Invitation lifecycle.
select public.create_invitation(current_setting('test.org_x')::uuid, 'g@example.com', 'MANAGER', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
select results_eq(
  $$select entity_type, action, after_data->>'email', after_data->>'role', before_data is null from public.audit_events where entity_type = 'invitation' and after_data->>'email' = 'g@example.com'$$,
  $$values ('invitation'::text, 'invitation.created'::text, 'g@example.com'::text, 'MANAGER'::text, true)$$,
  'invitation.created carries the address and role');
select set_config('test.inv_g', (select id::text from public.organization_invitations where email = 'g@example.com'), true);
select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_g')::uuid);
select results_eq(
  $$select action, before_data->>'email', after_data is null from public.audit_events where entity_id = current_setting('test.inv_g')::uuid and action = 'invitation.revoked'$$,
  $$values ('invitation.revoked'::text, 'g@example.com'::text, true)$$,
  'invitation.revoked ends with a null after snapshot');
select public.create_invitation(current_setting('test.org_x')::uuid, 'f@example.com', 'SALES_REP', 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f6');
select public.accept_invitation('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select results_eq(
  $$select action, before_data->>'email', after_data->>'role' from public.audit_events where entity_type = 'invitation' and after_data->>'email' = 'f@example.com' and action = 'invitation.accepted'$$,
  $$values ('invitation.accepted'::text, 'f@example.com'::text, 'SALES_REP'::text)$$,
  'invitation.accepted carries the address and role');

-- Organization creation audits itself.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org Z', 'org-z-audit');
select results_eq(
  $$select entity_type, action, after_data->>'name', after_data->>'slug', before_data is null from public.audit_events where entity_type = 'organization' and after_data->>'slug' = 'org-z-audit'$$,
  $$values ('organization'::text, 'organization.created'::text, 'Org Z'::text, 'org-z-audit'::text, true)$$,
  'organization.created carries the name and slug');

-- Actor attribution: the superuser seed row has no actor; member writes name theirs.
select is((select actor_id is null from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000c001'), true, 'a superuser write audits with a null actor');

-- Tenant isolation on reads.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.audit_events where organization_id = current_setting('test.org_x')::uuid), 0, 'another organization sees none of X''s audit rows');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select cmp_ok((select count(*)::int from public.audit_events where organization_id = current_setting('test.org_x')::uuid), '>', 0, 'the org''s own audit rows are readable');

select * from finish();
rollback;
