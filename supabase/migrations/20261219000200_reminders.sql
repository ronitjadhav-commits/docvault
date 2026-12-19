-- =============================================================================
-- Expiry reminders (opt-in, "dates only"). Design: docs/step-2-design.md section 1 (approved 19-12-2026).
--
-- The server learns only THAT a user has something expiring on a date, never what or whose: the app sends a list of
-- dates with a count ("2 on 05-01-2027"), no ids, names, types or numbers. Nothing is kept unless the user turns
-- reminders on; turning them off removes everything here at once.
--
--   reminder_settings  on/off, how many days before, phone and/or email, the user's time zone
--   reminder_dates     expiry date + how many documents expire that day (replaced as a whole by the app)
--   push_devices       phones / browsers that get notifications (Web Push address and keys)
--   reminders_sent     server only: which reminder step was already sent, so none is sent twice
--
-- The function "send-reminders" (supabase/functions) runs every hour; a user gets their reminders on the first run
-- after 9:00 in their own time zone.
-- =============================================================================

create table public.reminder_settings (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  enabled       boolean not null default false,
  days_before   int[] not null default '{30,7,1,0}'
                check (cardinality(days_before) between 1 and 6 and days_before <@ array[30, 15, 7, 3, 1, 0]),
  by_push       boolean not null default true,
  by_email      boolean not null default true,
  time_zone     text not null default 'Asia/Kolkata' check (length(time_zone) between 1 and 64),
  last_test_at  timestamptz,
  updated_at    timestamptz not null default now(),
  check (not enabled or by_push or by_email)
);
comment on table public.reminder_settings is 'Expiry reminders: on/off, days before, phone/email, time zone. No document data.';

create table public.reminder_dates (
  user_id     uuid not null references auth.users (id) on delete cascade,
  expires_on  date not null,
  how_many    int not null check (how_many between 1 and 999),
  primary key (user_id, expires_on)
);
comment on table public.reminder_dates is 'Expiry dates only (with how many documents expire that day). No names, types, numbers or ids.';

create table public.push_devices (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  endpoint      text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh        text not null check (length(p256dh) between 80 and 100),
  auth          text not null check (length(auth) between 16 and 40),
  device        text check (device is null or length(device) <= 60),
  failures      int not null default 0,
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz
);
create index push_devices_user_idx on public.push_devices (user_id);
comment on table public.push_devices is 'Phones / browsers that turned on reminder notifications (Web Push). Each user sees only their own.';

create table public.reminders_sent (
  user_id      uuid not null references auth.users (id) on delete cascade,
  expires_on   date not null,
  days_before  int not null,
  sent_at      timestamptz not null default now(),
  primary key (user_id, expires_on, days_before)
);
comment on table public.reminders_sent is 'Server only: reminder steps already sent (so none is sent twice).';

alter table public.reminder_settings enable row level security;
alter table public.reminder_dates enable row level security;
alter table public.push_devices enable row level security;
alter table public.reminders_sent enable row level security;
create policy reminder_settings_own on public.reminder_settings for select to authenticated using (user_id = auth.uid());
create policy reminder_dates_own on public.reminder_dates for select to authenticated using (user_id = auth.uid());
create policy push_devices_own on public.push_devices for select to authenticated using (user_id = auth.uid());

revoke all on public.reminder_settings, public.reminder_dates, public.push_devices, public.reminders_sent from public, anon, authenticated;
-- a signed-in person may look at their own rows; every change goes through the functions below
grant select on public.reminder_settings, public.reminder_dates, public.push_devices to authenticated;
grant all on public.reminder_settings, public.reminder_dates, public.push_devices, public.reminders_sent to service_role;

-- -----------------------------------------------------------------------------
-- the app: settings
-- -----------------------------------------------------------------------------
create function public.reminder_settings_get()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', coalesce(s.enabled, false),
    'days_before', to_jsonb(coalesce(s.days_before, '{30,7,1,0}'::int[])),
    'by_push', coalesce(s.by_push, true),
    'by_email', coalesce(s.by_email, true),
    'time_zone', coalesce(s.time_zone, 'Asia/Kolkata'),
    'devices', (select count(*) from public.push_devices d where d.user_id = auth.uid()),
    'dates', (select count(*) from public.reminder_dates r where r.user_id = auth.uid()))
  from (select auth.uid() as uid) me
  left join public.reminder_settings s on s.user_id = me.uid
  where me.uid is not null
$$;

create function public.reminder_settings_save(p_enabled boolean, p_days_before jsonb, p_by_push boolean, p_by_email boolean, p_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := coalesce(nullif(trim(p_time_zone), ''), 'Asia/Kolkata');
  days int[];
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  begin
    perform now() at time zone tz;
  exception when others then
    tz := 'Asia/Kolkata';
  end;
  if jsonb_typeof(p_days_before) is distinct from 'array' or jsonb_array_length(p_days_before) > 6 then
    raise exception 'Choose when to be reminded.';
  end if;
  begin
    days := (select coalesce(array_agg(distinct x.d order by x.d desc), '{}') from (select v::int as d from jsonb_array_elements_text(p_days_before) v) x);
  exception when others then
    raise exception 'Choose when to be reminded.';
  end;
  if p_enabled and not (coalesce(p_by_push, false) or coalesce(p_by_email, false)) then
    raise exception 'Choose phone notification, email or both.';
  end if;
  if cardinality(days) = 0 or not (days <@ array[30, 15, 7, 3, 1, 0]) then
    raise exception 'Choose when to be reminded.';
  end if;
  insert into public.reminder_settings (user_id, enabled, days_before, by_push, by_email, time_zone)
  values (auth.uid(), coalesce(p_enabled, false), days, coalesce(p_by_push, false), coalesce(p_by_email, false), tz)
  on conflict (user_id) do update set
    enabled = excluded.enabled, days_before = excluded.days_before, by_push = excluded.by_push,
    by_email = excluded.by_email, time_zone = excluded.time_zone, updated_at = now();
  if not coalesce(p_enabled, false) then
    -- off: nothing about this user's dates or devices stays on the server
    delete from public.reminder_dates where user_id = auth.uid();
    delete from public.push_devices where user_id = auth.uid();
    delete from public.reminders_sent where user_id = auth.uid();
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- the app: the dates. p_dates = [{"d":"2027-01-05","n":2}, …], replaces everything saved before. Returns how many
-- dates are kept. Does nothing (and keeps nothing) while reminders are off.
-- -----------------------------------------------------------------------------
create function public.reminder_dates_save(p_dates jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept int;
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  if jsonb_typeof(p_dates) is distinct from 'array' or jsonb_array_length(p_dates) > 1000 then
    raise exception 'Too many dates.';
  end if;
  delete from public.reminder_dates where user_id = auth.uid();
  if not exists (select 1 from public.reminder_settings where user_id = auth.uid() and enabled) then
    return 0;
  end if;
  insert into public.reminder_dates (user_id, expires_on, how_many)
  select auth.uid(), x.d, least(sum(x.n), 999)
  from (
    select (e ->> 'd')::date as d, least(greatest(coalesce((e ->> 'n')::int, 1), 1), 999) as n
    from jsonb_array_elements(p_dates) e
  ) x
  where x.d between current_date - 1 and current_date + 36500
  group by x.d;
  get diagnostics kept = row_count;
  return kept;
end;
$$;

-- -----------------------------------------------------------------------------
-- the app: this phone / browser
-- -----------------------------------------------------------------------------
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.';
  end if;
  insert into public.push_devices (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 60))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    device = excluded.device, failures = 0;
  -- at most 10 devices per account: the oldest go
  delete from public.push_devices where id in (
    select id from public.push_devices where user_id = auth.uid() order by created_at desc offset 10);
end;
$$;

create function public.push_unsubscribe(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_devices where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- -----------------------------------------------------------------------------
-- keys: the Web Push keys (made by the function the first time it is needed) and the key of the hourly run, all in
-- the Vault. Only the public key is given to the app.
-- -----------------------------------------------------------------------------
create function public.push_secret(p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if p_name not in ('vapid_public_key', 'vapid_private_key', 'reminders_run_key') then
    raise exception 'Unknown reminder setting %', p_name;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 order by created_at desc limit 1' into v using p_name;
  return nullif(v, '');
end;
$$;

create function public.push_save_keys(p_public text, p_private text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- saved once: changing the keys would stop every phone's notifications
  if public.push_secret('vapid_public_key') is not null then
    return;
  end if;
  perform vault.create_secret(p_public, 'vapid_public_key', 'DocVault reminders: Web Push public key');
  perform vault.create_secret(p_private, 'vapid_private_key', 'DocVault reminders: Web Push private key');
end;
$$;

create function public.push_public_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select case when auth.uid() is not null then public.push_secret('vapid_public_key') end $$;

-- -----------------------------------------------------------------------------
-- the function: what is due now. A step is due on the first run after 9:00 in the user's time zone on the day that is
-- exactly that many days before the date, and not sent yet. Old rows are cleared on the way.
-- -----------------------------------------------------------------------------
create function public.reminders_due(p_now timestamptz default now())
returns table (user_id uuid, email text, by_push boolean, by_email boolean, local_day date, expires_on date, how_many int, days_before int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.reminder_dates d where d.expires_on < (p_now at time zone 'UTC')::date - 2;
  delete from public.reminders_sent r where r.expires_on < (p_now at time zone 'UTC')::date - 2;
  return query
  select s.user_id, u.email::text, s.by_push, s.by_email, l.day, d.expires_on, d.how_many, (d.expires_on - l.day)::int
  from public.reminder_settings s
  join auth.users u on u.id = s.user_id
  cross join lateral (select (p_now at time zone s.time_zone) as at, (p_now at time zone s.time_zone)::date as day) l
  join public.reminder_dates d on d.user_id = s.user_id
  where s.enabled
    and extract(hour from l.at) >= 9
    and (d.expires_on - l.day) = any (s.days_before)
    and not exists (select 1 from public.reminders_sent r
                    where r.user_id = s.user_id and r.expires_on = d.expires_on and r.days_before = (d.expires_on - l.day))
  order by s.user_id, d.expires_on;
end;
$$;

-- the function: a test message for the signed-in user, at most one a minute. Returns where to send it.
create function public.reminder_test_start(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.reminder_settings;
begin
  select * into s from public.reminder_settings where user_id = p_user;
  if not found or not s.enabled then
    return jsonb_build_object('ok', false, 'error', 'Turn reminders on first.');
  end if;
  if s.last_test_at > now() - interval '1 minute' then
    return jsonb_build_object('ok', false, 'error', 'Please wait a minute before sending another test.');
  end if;
  update public.reminder_settings set last_test_at = now() where user_id = p_user;
  return jsonb_build_object('ok', true, 'by_push', s.by_push, 'by_email', s.by_email,
    'email', (select u.email from auth.users u where u.id = p_user));
end;
$$;

-- -----------------------------------------------------------------------------
-- who may call what
-- -----------------------------------------------------------------------------
revoke execute on function public.reminder_settings_get() from public, anon;
revoke execute on function public.reminder_settings_save(boolean, jsonb, boolean, boolean, text) from public, anon;
revoke execute on function public.reminder_dates_save(jsonb) from public, anon;
revoke execute on function public.push_subscribe(text, text, text, text) from public, anon;
revoke execute on function public.push_unsubscribe(text) from public, anon;
revoke execute on function public.push_public_key() from public, anon;
grant execute on function public.reminder_settings_get() to authenticated;
grant execute on function public.reminder_settings_save(boolean, jsonb, boolean, boolean, text) to authenticated;
grant execute on function public.reminder_dates_save(jsonb) to authenticated;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated;
grant execute on function public.push_public_key() to authenticated;

revoke execute on function public.push_secret(text) from public, anon, authenticated;
revoke execute on function public.push_save_keys(text, text) from public, anon, authenticated;
revoke execute on function public.reminders_due(timestamptz) from public, anon, authenticated;
revoke execute on function public.reminder_test_start(uuid) from public, anon, authenticated;
grant execute on function public.push_secret(text) to service_role;
grant execute on function public.push_save_keys(text, text) to service_role;
grant execute on function public.reminders_due(timestamptz) to service_role;
grant execute on function public.reminder_test_start(uuid) to service_role;
