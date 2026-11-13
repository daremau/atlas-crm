-- Deterministic demo dataset (CRM-087, D-128). Runs on every `pnpm seed` / `pnpm db:reset`.
--
-- Determinism: there is NO randomness here at all. Fixed UUIDs for users/org, and every
-- generated row derives its id from md5('atlas-seed-<kind>-<n>') via pg_temp.seed_id().
-- Timestamps are now()-relative (demo dates must stay current: "closing this month" only
-- works with fresh dates), so byte-identical output across runs is NOT the bar — identical
-- business data is. Verify with: reset twice, dump every table minus *_at columns, diff.
--
-- Local-only demo accounts (CRM-089 documents these; never production credentials):
--   owner@atlas.local / admin@atlas.local / manager@atlas.local / rep@atlas.local
--   password for all four: Demo1234!
-- Contents: 1 org, 4 users, 25 companies, 120 contacts, 60 deals (10 per stage),
-- 50 tasks, 200 activities, ~80 audit events, 2 automation rules.

-- Deterministic UUID from a stable key. Version/variant bits are fixed, not random.
create function pg_temp.seed_id(key text) returns uuid
language sql immutable as $$
  select (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 13, 3)
    || '-8' || substr(h, 17, 3) || '-' || substr(h, 20, 12))::uuid
  from (select md5('atlas-seed-' || key) as h) s
$$;

-- 4 demo users. The profiles trigger fires per row (display_name from the email local part).
-- GoTrue scans token columns into non-nullable strings: NULLs break sign-in
-- ("converting NULL to string is unsupported"), so seed them as ''.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
  phone_change, phone_change_token, reauthentication_token,
  raw_user_meta_data, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'owner@atlas.local',
   crypt('Demo1234!', gen_salt('bf')), now(), '', '', '', '', '', '', '', '', '{}', now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'admin@atlas.local',
   crypt('Demo1234!', gen_salt('bf')), now(), '', '', '', '', '', '', '', '', '{}', now(), now()),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'manager@atlas.local',
   crypt('Demo1234!', gen_salt('bf')), now(), '', '', '', '', '', '', '', '', '{}', now(), now()),
  ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rep@atlas.local',
   crypt('Demo1234!', gen_salt('bf')), now(), '', '', '', '', '', '', '', '', '{}', now(), now());

-- Demo org + memberships (one of each role).
insert into public.organizations (id, name, slug, created_by, created_at, updated_at)
values ('55555555-5555-4555-8555-555555555555', 'Atlas Demo', 'atlas-demo',
  '11111111-1111-4111-8111-111111111111', now(), now());

insert into public.organization_members (organization_id, user_id, role, created_at)
values
  ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', 'OWNER', now()),
  ('55555555-5555-4555-8555-555555555555', '22222222-2222-4222-8222-222222222222', 'ADMIN', now()),
  ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', 'MANAGER', now()),
  ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', 'SALES_REP', now());

-- Default pipeline + 6 stages (Lead..Negotiation OPEN, Won, Lost). Inserted directly with
-- fixed ids (instead of private.create_default_pipeline, whose gen_random_uuid() would
-- differ every reset); the deferred pipelines trigger still sees its one default pipeline.
insert into public.pipelines (id, organization_id, name, is_default, created_at, updated_at)
values ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555',
  'Sales pipeline', true, now(), now());

insert into public.pipeline_stages (id, organization_id, pipeline_id, name, position, type, created_at, updated_at)
values
  ('66666666-6666-4666-8666-666666666661', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Lead', 0, 'OPEN', now(), now()),
  ('66666666-6666-4666-8666-666666666662', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Qualified', 1, 'OPEN', now(), now()),
  ('66666666-6666-4666-8666-666666666663', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Proposal', 2, 'OPEN', now(), now()),
  ('66666666-6666-4666-8666-666666666664', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Negotiation', 3, 'OPEN', now(), now()),
  ('66666666-6666-4666-8666-666666666665', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Won', 4, 'WON', now(), now()),
  ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666', 'Lost', 5, 'LOST', now(), now());

-- 25 companies: adjective + noun combos, valid lowercase domains.
insert into public.companies (id, organization_id, name, domain, website, industry, owner_id, created_at, updated_at)
select pg_temp.seed_id('company-' || g),
  '55555555-5555-4555-8555-555555555555',
  adj || ' ' || noun,
  'demo-' || adj_slug || '-' || noun_slug || '.example.com',
  'https://demo-' || adj_slug || '-' || noun_slug || '.example.com',
  industry,
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  now() - ((25 - g) || ' days')::interval,
  now() - ((25 - g) || ' days')::interval
from generate_series(1, 25) g
cross join lateral (
  select (array['Acme','Globex','Initech','Umbrella','Hooli','Stark','Wayne','Massive','Cyberdyne','Tyrell'])[1 + ((g - 1) % 10)] as adj,
    (array['Labs','Systems','Industries','Dynamics','Solutions','Works','Ventures','Collective'])[1 + (((g - 1) / 4) % 8)] as noun,
    (array['acme','globex','initech','umbrella','hooli','stark','wayne','massive','cyberdyne','tyrell'])[1 + ((g - 1) % 10)] as adj_slug,
    (array['labs','systems','industries','dynamics','solutions','works','ventures','collective'])[1 + (((g - 1) / 4) % 8)] as noun_slug,
    (array['Software','Manufacturing','Retail','Finance','Healthcare'])[1 + ((g - 1) % 5)] as industry
) names;

-- 120 contacts: 12 first x 10 last names, round-robin company + owner.
insert into public.contacts (id, organization_id, company_id, first_name, last_name, email, job_title, owner_id, created_at, updated_at)
select pg_temp.seed_id('contact-' || g),
  '55555555-5555-4555-8555-555555555555',
  pg_temp.seed_id('company-' || (1 + ((g - 1) % 25))),
  first, last,
  lower(first) || '.' || lower(last) || ((g - 1) / 120 + 1) || '@example.com',
  job,
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  now() - ((120 - g) || ' days')::interval,
  now() - ((120 - g) || ' days')::interval
from generate_series(1, 120) g
cross join lateral (
  select (array['Ada','Grace','Alan','Katherine','Linus','Margaret','Dennis','Barbara','Tim','Frances','Edsger','Anita'])[1 + ((g - 1) % 12)] as first,
    (array['Lovelace','Hopper','Turing','Johnson','Torvalds','Hamilton','Ritchie','Liskov','Berners-Lee','Allen'])[1 + (((g - 1) / 12) % 10)] as last,
    (array['Engineer','Manager','Director','Founder','Analyst','Designer'])[1 + ((g - 1) % 6)] as job
) names;

-- 60 deals: funnel-shaped (18/14/11/8/5/4), plausible company-based names,
-- stage-weighted values, near-present closes for open stages.
insert into public.deals (id, organization_id, pipeline_id, pipeline_stage_id, company_id,
  primary_contact_id, owner_id, name, value, currency, expected_close_date, closed_at, created_at, updated_at)
select pg_temp.seed_id('deal-' || g),
  '55555555-5555-4555-8555-555555555555',
  '66666666-6666-4666-8666-666666666666',
  ('66666666-6666-4666-8666-66666666666' || (stage_pos + 1))::uuid,
  pg_temp.seed_id('company-' || (1 + ((g - 1) % 25))),
  pg_temp.seed_id('contact-' || (1 + ((g - 1) % 120))),
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  co.name || ' — ' || motion,
  ((stage_pos * 9000) + ((g * 1379) % 18000) + 3000)::numeric(14,2),
  'USD',
  case when stage_pos >= 4
    then (now() - (((g * 3) % 30) || ' days')::interval)::date
    else (now() + ((((g * 7) % 45) - 10) || ' days')::interval)::date end,
  case when stage_pos >= 4 then now() - (((g * 3) % 60) || ' days')::interval end,
  now() - ((90 - g) || ' days')::interval,
  now() - ((90 - g) || ' days')::interval
from generate_series(1, 60) g
cross join lateral (
  select case when g <= 18 then 0 when g <= 32 then 1 when g <= 43 then 2
    when g <= 51 then 3 when g <= 56 then 4 else 5 end as stage_pos,
    (array['Platform renewal','Enterprise rollout','Pilot expansion','Support contract',
      'Migration project','License upgrade','Onboarding package','Annual renewal'])[1 + ((g - 1) % 8)] as motion
) shape
join public.companies co on co.id = pg_temp.seed_id('company-' || (1 + ((g - 1) % 25)))
  and co.organization_id = '55555555-5555-4555-8555-555555555555';

-- 50 tasks: every third completed, priorities cycle, links spread across deals/contacts.
insert into public.tasks (id, organization_id, deal_id, contact_id, assigned_to, created_by,
  title, priority, status, due_at, completed_at, created_at, updated_at)
select pg_temp.seed_id('task-' || g),
  '55555555-5555-4555-8555-555555555555',
  case when g % 2 = 0 then pg_temp.seed_id('deal-' || (1 + ((g - 1) % 60))) end,
  case when g % 2 = 1 then pg_temp.seed_id('contact-' || (1 + ((g - 1) % 120))) end,
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  '11111111-1111-4111-8111-111111111111',
  task_title,
  (array['LOW','MEDIUM','HIGH'])[1 + ((g - 1) % 3)],
  case when g % 3 = 0 then 'COMPLETED' else 'OPEN' end,
  now() + ((((g * 5) % 45) - 15) || ' days')::interval,
  case when g % 3 = 0 then now() - (((g * 2) % 20) || ' days')::interval end,
  now() - ((50 - g) || ' days')::interval,
  now() - ((50 - g) || ' days')::interval
from generate_series(1, 50) g
cross join lateral (
  select case
    when g % 2 = 1 then
      (array['Call back','Follow up with','Prepare demo for','Review contract with','Check in on','Send proposal to'])[1 + ((g - 1) % 6)]
      || ' ' || c.first_name || ' ' || c.last_name
    else
      (array['Follow up: ','Prepare: ','Review: ','Check in: ','Call about: ','Proposal for: '])[1 + ((g - 1) % 6)]
      || d.name
  end as task_title
  from (select 1) x
  left join public.contacts c on c.id = pg_temp.seed_id('contact-' || (1 + ((g - 1) % 120)))
  left join public.deals d on d.id = pg_temp.seed_id('deal-' || (1 + ((g - 1) % 60)))
) t;

-- 200 activities: types cycle, targets round-robin across deals/contacts/companies.
insert into public.activities (id, organization_id, deal_id, contact_id, company_id, actor_id,
  type, body, occurred_at, created_at)
select pg_temp.seed_id('activity-' || g),
  '55555555-5555-4555-8555-555555555555',
  case when g % 3 = 0 then pg_temp.seed_id('deal-' || (1 + ((g - 1) % 60))) end,
  case when g % 3 = 1 then pg_temp.seed_id('contact-' || (1 + ((g - 1) % 120))) end,
  case when g % 3 = 2 then pg_temp.seed_id('company-' || (1 + ((g - 1) % 25))) end,
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  (array['NOTE','CALL','MEETING','EMAIL'])[1 + ((g - 1) % 4)],
  'Demo ' || lower((array['NOTE','CALL','MEETING','EMAIL'])[1 + ((g - 1) % 4)]) || ' #' || g,
  now() - (((g * 11) % 90) || ' days')::interval,
  now() - (((g * 11) % 90) || ' days')::interval
from generate_series(1, 200) g;

-- Audit history mirroring the writes (append-only; entity types cover deal, task,
-- company, contact, member, invitation and organization).
-- Names come from the deals table so they can never drift from the seed above.
insert into public.audit_events (id, organization_id, actor_id, entity_type, entity_id,
  action, after_data, created_at)
select pg_temp.seed_id('audit-created-' || g),
  '55555555-5555-4555-8555-555555555555',
  '11111111-1111-4111-8111-111111111111',
  'deal',
  d.id,
  'deal.created',
  jsonb_build_object('name', d.name),
  d.created_at
from generate_series(1, 60) g
join public.deals d on d.id = pg_temp.seed_id('deal-' || g);

insert into public.audit_events (id, organization_id, actor_id, entity_type, entity_id,
  action, before_data, after_data, created_at)
select pg_temp.seed_id('audit-updated-' || g),
  '55555555-5555-4555-8555-555555555555',
  case (g % 4)
    when 0 then '11111111-1111-4111-8111-111111111111'
    when 1 then '22222222-2222-4222-8222-222222222222'
    when 2 then '33333333-3333-4333-8333-333333333333'
    else '44444444-4444-4444-8444-444444444444'::uuid end::uuid,
  'deal',
  d.id,
  'deal.updated',
  jsonb_build_object('name', d.name),
  jsonb_build_object('name', d.name || ' (revised)'),
  now() - ((20 - (g % 20)) || ' days')::interval
from generate_series(1, 20) g
join public.deals d on d.id = pg_temp.seed_id('deal-' || g);

-- 2 automation rules: one enabled, one disabled (payload shapes mirror automations.int.test.ts).
insert into public.automation_rules (id, organization_id, name, enabled, conditions, actions,
  created_by, created_at, updated_at)
values
  (pg_temp.seed_id('rule-1'), '55555555-5555-4555-8555-555555555555',
   'Review big deals in Proposal', true,
   '[{"field":"value","operator":"gt","value":"20000"}]',
   '[{"type":"create_task","title":"Review the deal"}]',
   '11111111-1111-4111-8111-111111111111', now(), now()),
  (pg_temp.seed_id('rule-2'), '55555555-5555-4555-8555-555555555555',
   'Nudge stale negotiations', false,
   '[{"field":"value","operator":"gt","value":"5000"}]',
   '[{"type":"create_task","title":"Check in on the deal"}]',
   '22222222-2222-4222-8222-222222222222', now(), now());
