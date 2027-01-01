-- 0011: profile fields saved per person, and agency settings every member inherits.
--
--   * profiles gains call_sign, phone and prefs (this person's own choices,
--     such as units and map area), so a profile follows the person to any
--     device instead of living on one. The "own profile" policy from 0001
--     already limits writes to your own row.
--   * agency_settings holds one record per agency: the agency's name for
--     public messages, county, watch area, Operational Period, and the other
--     agency-wide settings. Every member reads it and uses it as their
--     default; only the agency's admins (and platform admins) change it.

alter table public.profiles add column if not exists call_sign text not null default ''
  check (length(call_sign) <= 20);
alter table public.profiles add column if not exists phone text not null default ''
  check (length(phone) <= 30);
alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb
  check (jsonb_typeof(prefs) = 'object' and length(prefs::text) <= 20000);
alter table public.profiles drop constraint if exists profiles_display_name_len;
alter table public.profiles add constraint profiles_display_name_len check (length(display_name) <= 120 and length(title) <= 120);

create table if not exists public.agency_settings (
  agency_id uuid primary key references public.agencies(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object' and length(settings::text) <= 60000),
  created_by uuid, updated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

drop trigger if exists stamp on public.agency_settings;
create trigger stamp before insert or update on public.agency_settings for each row execute function private.stamp2();
drop trigger if exists audit on public.agency_settings;
create trigger audit after insert or update or delete on public.agency_settings for each row execute function private.audit();

alter table public.agency_settings enable row level security;
revoke all on public.agency_settings from anon, authenticated;
grant select, insert, update on public.agency_settings to authenticated;

-- Staff members read (partners do not: my_agencies() leaves them out); admins change.
drop policy if exists "members see" on public.agency_settings;
create policy "members see" on public.agency_settings for select to authenticated using (
  agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy if exists "admins add" on public.agency_settings;
create policy "admins add" on public.agency_settings for insert to authenticated with check (
  agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
drop policy if exists "admins change" on public.agency_settings;
create policy "admins change" on public.agency_settings for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));

-- ── shared devices ──────────────────────────────────────────────────
-- An agency admin can name a computer, laptop or tablet (EOC Computer 1,
-- Command Post Laptop) and let anyone use it
-- without signing in. The computer keeps a random token; the server keeps
-- only its SHA-256. Each use (a typed name, not verified, on an incident) is
-- reported so the agency's admins can invite that person. Both tables are
-- private: every read and write goes through the functions below.
create table if not exists private.shared_devices (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  token_hash text not null unique,
  created_by uuid, created_at timestamptz not null default now(),
  last_seen_at timestamptz, revoked_at timestamptz, revoked_by uuid
);
create table if not exists private.shared_device_uses (
  id bigint generated always as identity primary key,
  device_id uuid not null references private.shared_devices(id) on delete cascade,
  agency_id uuid not null references public.agencies(id) on delete cascade,
  typed_name text not null check (length(btrim(typed_name)) between 1 and 80),
  name_key text not null,
  incident text not null default '' check (length(incident) <= 120),
  typed_agency text not null default '' check (length(typed_agency) <= 80),
  typed_title text not null default '' check (length(typed_title) <= 80),
  typed_email text not null default '' check (length(typed_email) <= 120),
  typed_phone text not null default '' check (length(typed_phone) <= 30),
  first_at timestamptz not null default now(), last_at timestamptz not null default now(),
  reports integer not null default 1,
  invited_at timestamptz, dismissed_at timestamptz, handled_by uuid,
  unique (device_id, name_key, incident)
);
revoke all on private.shared_devices, private.shared_device_uses from public, anon, authenticated;

-- private.token_hash(t) is from 0009.
create or replace function private.is_agency_admin(agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select agency in (select private.my_agencies(array['admin'])) or private.is_platform_admin();
$$;

-- Admin: name this computer and get its token (shown once, kept on the computer).
create or replace function public.shared_device_register(agency uuid, device_name text) returns table (id uuid, token text, name text)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare t text := private.new_token(); n text := btrim(coalesce(device_name, '')); r private.shared_devices;
begin
  if not private.is_agency_admin(agency) then raise exception 'Only an admin of this agency can set up a shared device'; end if;
  if length(n) < 1 or length(n) > 60 then raise exception 'Give the device a name of 1 to 60 characters'; end if;
  if (select count(*) from private.shared_devices d where d.agency_id = agency and d.revoked_at is null) >= 50 then raise exception 'This agency already has 50 shared devices'; end if;
  insert into private.shared_devices (agency_id, name, token_hash, created_by) values (agency, n, private.token_hash(t), auth.uid()) returning * into r;
  insert into public.audit_log (agency_id, user_id, tbl, row_id, action, changes)
    values (agency, auth.uid(), 'shared_devices', r.id::text, 'INSERT', jsonb_build_object('name', n));
  return query select r.id, t, r.name;
end $$;

-- Anyone holding a token: is this computer still a shared device, and whose?
create or replace function public.shared_device_check(token text) returns table (id uuid, name text, agency_id uuid, agency_name text, active boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare d private.shared_devices;
begin
  select * into d from private.shared_devices s where s.token_hash = private.token_hash(token);
  if not found then return query select null::uuid, ''::text, null::uuid, ''::text, false; return; end if;
  if d.revoked_at is null then update private.shared_devices s set last_seen_at = now() where s.id = d.id; end if;
  return query select d.id, d.name, d.agency_id, a.name, (d.revoked_at is null and a.status = 'active')
    from public.agencies a where a.id = d.agency_id;
end $$;

-- Anyone holding a token: a typed name worked on an incident on this computer.
create or replace function public.shared_device_report(token text, typed_name text, incident text default '', typed_agency text default '', typed_title text default '', typed_email text default '', typed_phone text default '') returns boolean
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare d private.shared_devices; n text := btrim(coalesce(typed_name, '')); i text := left(btrim(coalesce(incident, '')), 120);
  ag text := left(btrim(coalesce(typed_agency, '')), 80); ti text := left(btrim(coalesce(typed_title, '')), 80);
  em text := left(btrim(coalesce(typed_email, '')), 120); ph text := left(btrim(coalesce(typed_phone, '')), 30);
begin
  select * into d from private.shared_devices s where s.token_hash = private.token_hash(token) and s.revoked_at is null;
  if not found or length(n) < 1 or length(n) > 80 then return false; end if;
  -- A device cannot flood the list: at most 200 new names or incidents a day.
  if (select count(*) from private.shared_device_uses u where u.device_id = d.id and u.first_at > now() - interval '1 day') >= 200
     and not exists (select 1 from private.shared_device_uses u where u.device_id = d.id and u.name_key = lower(n) and u.incident = i) then return false; end if;
  insert into private.shared_device_uses (device_id, agency_id, typed_name, name_key, incident, typed_agency, typed_title, typed_email, typed_phone)
    values (d.id, d.agency_id, n, lower(n), i, ag, ti, em, ph)
    on conflict (device_id, name_key, incident) do update set last_at = now(), reports = private.shared_device_uses.reports + 1, typed_name = excluded.typed_name,
      typed_agency = coalesce(nullif(excluded.typed_agency, ''), private.shared_device_uses.typed_agency), typed_title = coalesce(nullif(excluded.typed_title, ''), private.shared_device_uses.typed_title),
      typed_email = coalesce(nullif(excluded.typed_email, ''), private.shared_device_uses.typed_email), typed_phone = coalesce(nullif(excluded.typed_phone, ''), private.shared_device_uses.typed_phone);
  update private.shared_devices s set last_seen_at = now() where s.id = d.id;
  return true;
end $$;

-- Admin: this agency's shared devices.
create or replace function public.shared_devices_list(agency uuid) returns table (id uuid, name text, created_at timestamptz, last_seen_at timestamptz, revoked_at timestamptz, open_uses bigint)
language sql stable security definer set search_path = '' as $$
  select d.id, d.name, d.created_at, d.last_seen_at, d.revoked_at,
    (select count(*) from private.shared_device_uses u where u.device_id = d.id and u.invited_at is null and u.dismissed_at is null)
  from private.shared_devices d where d.agency_id = agency and private.is_agency_admin(agency) order by d.revoked_at nulls first, d.name;
$$;
-- Admin: who used a shared device without an account and has not been handled yet.
create or replace function public.shared_device_uses_list(agency uuid, include_handled boolean default false) returns table (id bigint, device_name text, typed_name text, typed_agency text, typed_title text, typed_email text, typed_phone text, incident text, first_at timestamptz, last_at timestamptz, reports integer, invited_at timestamptz, dismissed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.id, d.name, u.typed_name, u.typed_agency, u.typed_title, u.typed_email, u.typed_phone, u.incident, u.first_at, u.last_at, u.reports, u.invited_at, u.dismissed_at
  from private.shared_device_uses u join private.shared_devices d on d.id = u.device_id
  where u.agency_id = agency and private.is_agency_admin(agency) and (include_handled or (u.invited_at is null and u.dismissed_at is null))
  order by u.last_at desc limit 200;
$$;
-- Admin: mark a use invited or dismissed.
create or replace function public.shared_device_use_handle(use_id bigint, how text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare a uuid;
begin
  select u.agency_id into a from private.shared_device_uses u where u.id = use_id;
  if a is null or not private.is_agency_admin(a) then raise exception 'Only an admin of this agency can do that'; end if;
  if how = 'invited' then update private.shared_device_uses set invited_at = now(), handled_by = auth.uid() where id = use_id;
  elsif how = 'dismissed' then update private.shared_device_uses set dismissed_at = now(), handled_by = auth.uid() where id = use_id;
  else raise exception 'Unknown action'; end if;
  return true;
end $$;
-- Admin: stop a device working without sign-in. Its token stops working at once.
create or replace function public.shared_device_revoke(device uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare a uuid;
begin
  select d.agency_id into a from private.shared_devices d where d.id = device;
  if a is null or not private.is_agency_admin(a) then raise exception 'Only an admin of this agency can do that'; end if;
  update private.shared_devices set revoked_at = now(), revoked_by = auth.uid() where id = device and revoked_at is null;
  insert into public.audit_log (agency_id, user_id, tbl, row_id, action, changes)
    values (a, auth.uid(), 'shared_devices', device::text, 'UPDATE', jsonb_build_object('revoked', true));
  return true;
end $$;

revoke all on function public.shared_device_register(uuid, text), public.shared_device_check(text), public.shared_device_report(text, text, text, text, text, text, text),
  public.shared_devices_list(uuid), public.shared_device_uses_list(uuid, boolean), public.shared_device_use_handle(bigint, text), public.shared_device_revoke(uuid) from public;
grant execute on function public.shared_device_check(text), public.shared_device_report(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.shared_device_register(uuid, text), public.shared_devices_list(uuid), public.shared_device_uses_list(uuid, boolean),
  public.shared_device_use_handle(bigint, text), public.shared_device_revoke(uuid) to authenticated;
-- Supabase grants new functions to anon by default: the admin functions are for signed-in accounts only.
revoke execute on function public.shared_device_register(uuid, text), public.shared_devices_list(uuid), public.shared_device_uses_list(uuid, boolean),
  public.shared_device_use_handle(bigint, text), public.shared_device_revoke(uuid), private.is_agency_admin(uuid) from anon;
