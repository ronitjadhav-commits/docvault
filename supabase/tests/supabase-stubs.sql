-- Minimal stand-ins for the parts of Supabase that the migrations depend on,
-- so they can be verified in an embedded Postgres (PGlite) without Docker.
-- NOT used on a real Supabase project.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text,
  raw_user_meta_data  jsonb default '{}'::jsonb
);
-- Same definition as Supabase: works with the legacy per-claim setting and with
-- PostgREST's request.jwt.claims JSON.
create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
-- Same as Supabase: the claims of the signed-in person's token (aal = aal2 after a 2-step code)
create function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
-- 2-step factors (Supabase keeps them here; status 'verified' once the first code was entered)
create table auth.mfa_factors (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  friendly_name  text,
  factor_type    text not null default 'totp',
  status         text not null default 'unverified',
  secret         text,
  created_at     timestamptz not null default now()
);
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to public;
grant execute on function auth.jwt() to public;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid
);
alter table storage.objects enable row level security;
-- Supabase: folder parts of the object path, excluding the file name
create function storage.foldername(name text) returns text[]
language sql immutable
as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant execute on function storage.foldername(text) to public;

-- Supabase grants these by default on objects created in public
grant usage on schema public to anon, authenticated, service_role;
-- like a project made with "Grant API access to new tables automatically" OFF: tables are not opened by default
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Supabase Vault (encrypted secrets): plain-text stand-in with the same names
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text, created_at timestamptz not null default now());
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret, description, created_at from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '')
returns uuid language sql as $$ insert into vault.secrets (name, secret, description) values (new_name, new_secret, new_description) returning id $$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null)
returns void language sql as $$ update vault.secrets set secret = coalesce(new_secret, secret) where id = secret_id $$;
