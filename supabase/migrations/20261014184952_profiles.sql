-- Profiles: one row per auth user, created by a trigger on auth.users (CRM-008).
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  avatar_url   text check (avatar_url is null or avatar_url ~ '^https://'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

alter table public.profiles enable row level security;

-- Least privilege: anon gets nothing; authenticated may only update the two user-editable columns.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
-- No insert/delete policies: rows are created by the auth trigger and removed by FK cascade.

-- Security definer is unavoidable here: the inserting role (supabase_auth_admin) has no rights on
-- public.profiles. The function takes no caller input beyond the new auth.users row.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    -- Truncate so an over-long name never makes sign-up fail on the check constraint.
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(btrim(split_part(new.email, '@', 1)), ''),
        'User'
      ),
      100
    )
  );
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Hardening: Postgres grants execute to public by default. Trigger functions are not checked for
-- execute at fire time, so revoking is safe and stops direct calls.
revoke execute on function private.set_updated_at() from public, anon, authenticated;
