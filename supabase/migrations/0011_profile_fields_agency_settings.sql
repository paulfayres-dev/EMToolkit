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
