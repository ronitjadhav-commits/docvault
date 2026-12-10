-- =============================================================================
-- DocVault server database. Design: docs/design-v3.md (10-12-2026).
--
-- The promise: documents and their details live ONLY in each user's own Google Drive. This database holds nothing
-- about anyone's documents: only who has an account, error reports without document data, and the admin's counts.
--
--   profiles       one row per account (made automatically at sign-up); each user sees and changes only their own
--   error_reports  written only through report_error() (long numbers masked); read only by admins
--   admin_stats()  counts for the admin page (admins only)
--   delete_my_account()  removes the caller's account and everything of theirs on this server
-- =============================================================================

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (display_name is null or length(display_name) <= 80),
  -- the Google account whose Drive keeps this user's DocVault (shown in Settings; used to warn about a wrong account)
  drive_email   text check (drive_email is null or length(drive_email) <= 254),
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.profiles is 'One row per DocVault account. Holds no document data. is_admin opens only the admin page (counts and error reports).';

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)), 80));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- a person may change their own name and Drive account, never the admin flag
create function public.guard_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'An account id cannot change.';
  end if;
  if new.is_admin is distinct from old.is_admin and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    raise exception 'The admin flag can only be changed by the platform owner on the server.';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile();

alter table public.profiles enable row level security;
create policy profiles_own_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_own_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke all on public.profiles from anon;
revoke insert, delete on public.profiles from authenticated;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false) $$;

-- -----------------------------------------------------------------------------
-- error reports: what broke, where, in which version. Never document content: the app sends only the page name and
-- the error text, and long runs of digits (numbers of any kind) are masked here as well.
-- -----------------------------------------------------------------------------
create table public.error_reports (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  user_id      uuid references auth.users (id) on delete cascade,
  page         text not null,
  message      text not null,
  app_version  text,
  browser      text
);
create index error_reports_time_idx on public.error_reports (occurred_at desc);
comment on table public.error_reports is 'App errors for the admin page: page name, cleaned error text, version, browser. No document data.';

alter table public.error_reports enable row level security;
create policy error_reports_admin_select on public.error_reports for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.error_reports from anon, authenticated;

-- "1234 5678 9012" or "Z1234567" → "####"
create function public.mask_numbers(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(coalesce(p, ''), '\m[A-Za-z]{0,5}[0-9][0-9 -]{2,}[0-9][A-Za-z]?\M', '####', 'g') $$;

create function public.report_error(p_page text, p_message text, p_version text default null, p_browser text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  -- at most 30 reports an hour per account (a broken page must not flood the table)
  if (select count(*) from public.error_reports where user_id = auth.uid() and occurred_at > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.error_reports (user_id, page, message, app_version, browser)
  values (
    auth.uid(),
    left(regexp_replace(coalesce(p_page, '?'), '[0-9a-f]{8}-[0-9a-f-]{27,}', ':id', 'gi'), 120),
    left(public.mask_numbers(p_message), 500),
    left(p_version, 40),
    left(p_browser, 160));
end;
$$;
revoke execute on function public.report_error(text, text, text, text) from public, anon;
grant execute on function public.report_error(text, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- admin page: numbers only
-- -----------------------------------------------------------------------------
create function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the platform admin can see this.';
  end if;
  return jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'drive_connected', (select count(*) from public.profiles where drive_email is not null),
    'new_last_7_days', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'errors_last_7_days', (select count(*) from public.error_reports where occurred_at > now() - interval '7 days'),
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object('week', to_char(w, 'DD-MM-YYYY'), 'sign_ups', n) order by w)
      from (select date_trunc('week', created_at) w, count(*) n from public.profiles
            where created_at > now() - interval '8 weeks' group by 1) x), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- -----------------------------------------------------------------------------
-- delete my account: the login, the profile and the error reports go (the documents are in the user's own Drive;
-- the app asks before it moves that folder to the Drive bin)
-- -----------------------------------------------------------------------------
create function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- -----------------------------------------------------------------------------
-- Exactly what the app may reach (the project does not open new tables to the API by itself): nothing for signed-out
-- visitors; for a signed-in person their own profile row (the row rules above) and the functions they call.
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.error_reports to authenticated;
grant execute on function public.is_admin() to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_profile() from public, anon, authenticated;
revoke execute on function public.mask_numbers(text) from public, anon;
