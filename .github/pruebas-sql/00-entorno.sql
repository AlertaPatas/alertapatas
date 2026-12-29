-- Base de datos vacía que imita lo que Supabase da hecho (roles, auth, storage, cron, net…), para
-- poder aplicar todas las migraciones y probarlas en un PostgreSQL local. Nunca en un proyecto real.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role supabase_auth_admin nologin; create role supabase_admin nologin; end if; end $$;
grant usage on schema public to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
create schema auth; grant usage on schema auth to anon,authenticated,service_role;
create table auth.users(id uuid primary key default gen_random_uuid(),email text,email_confirmed_at timestamptz,new_email text,email_change text,is_anonymous boolean not null default false,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now(),last_sign_in_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,created_at timestamptz,updated_at timestamptz,refreshed_at timestamp);
grant all on auth.users to supabase_auth_admin;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
create function auth.email() returns text language sql stable as $$ select auth.jwt()->>'email' $$;
create schema extensions; create extension pgcrypto schema extensions;
create schema storage; grant usage on schema storage to anon,authenticated,service_role;
create table storage.buckets(id text primary key,name text,public boolean default false,file_size_limit bigint,allowed_mime_types text[],owner uuid,created_at timestamptz default now());
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
alter table storage.objects enable row level security; grant all on storage.objects to anon,authenticated,service_role;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create schema net; create function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
create schema cron; create table cron.job(jobid serial,jobname text,schedule text,command text);
create function cron.schedule(n text,s text,c text) returns bigint language plpgsql as $$ begin delete from cron.job where jobname=n; insert into cron.job(jobname,schedule,command) values(n,s,c); return 1; end $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname=n; select true $$;
create schema vault; create table vault.secrets(id uuid default gen_random_uuid(),name text,secret text); create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
create function vault.create_secret(s text,n text default null,d text default '') returns uuid language sql as $$ insert into vault.secrets(name,secret) values(n,s) returning id $$;
create publication supabase_realtime;
