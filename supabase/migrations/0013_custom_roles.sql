-- 0013: three kinds of account, and custom roles an agency admin defines.
--
--   Developer     sees and changes everything in every agency (unchanged:
--                 private.is_platform_admin() passes every rule).
--   Agency Admin  everything for the agency, including who belongs and what
--                 each user may do (memberships.role = 'admin').
--   Agency User   what the admin allows, area by area (memberships.role =
--                 'editor' or 'viewer'). Without a custom role an 'editor'
--                 user may change every area and a 'viewer' user may view
--                 every area. With a custom role, the role decides each area:
--                 none, view or edit.
--
-- The areas: incidents, resources (inventory and sharing), people (personnel
-- and readiness), equipment, facilities, wildland, damage. Each table's rules
-- now ask for the area the table belongs to, so a custom role is enforced by
-- the server, not only by what the screens show. Partners (another agency's
-- staff) are unchanged.

create table if not exists public.agency_roles (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  perms jsonb not null default '{}'::jsonb check (jsonb_typeof(perms) = 'object' and length(perms::text) <= 2000),
  home text not null default 'member' check (home in ('member','fm','em','admin')),
  created_by uuid, updated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (agency_id, name)
);
drop trigger if exists stamp on public.agency_roles;
create trigger stamp before insert or update on public.agency_roles for each row execute function private.stamp2();
drop trigger if exists audit on public.agency_roles;
create trigger audit after insert or update or delete on public.agency_roles for each row execute function private.audit();

-- Only known areas and levels.
create or replace function private.check_role_perms() returns trigger
language plpgsql set search_path = '' as $$
declare k text; v text;
begin
  for k, v in select * from jsonb_each_text(new.perms) loop
    if k not in ('incidents','resources','people','equipment','facilities','wildland','damage') then raise exception 'Unknown area: %', k; end if;
    if v not in ('none','view','edit') then raise exception 'Unknown level for %: %', k, v; end if;
  end loop;
  new.name := btrim(new.name);
  return new;
end $$;
drop trigger if exists check_perms on public.agency_roles;
create trigger check_perms before insert or update on public.agency_roles for each row execute function private.check_role_perms();

alter table public.memberships add column if not exists custom_role_id uuid references public.agency_roles(id) on delete set null;
-- A custom role belongs to one agency: it can only be given to that agency's users.
create or replace function private.check_custom_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.custom_role_id is not null then
    if not exists (select 1 from public.agency_roles r where r.id = new.custom_role_id and r.agency_id = new.agency_id) then
      raise exception 'That role belongs to another agency';
    end if;
    if new.role not in ('editor','viewer') then new.custom_role_id := null; end if;   -- admins and partners have no custom role
  end if;
  return new;
end $$;
drop trigger if exists check_custom_role on public.memberships;
create trigger check_custom_role before insert or update on public.memberships for each row execute function private.check_custom_role();

-- Deleting a role never widens access: its users drop to view only until an admin picks again.
create or replace function private.role_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.memberships set role = 'viewer', custom_role_id = null where custom_role_id = old.id and role = 'editor';
  return old;
end $$;
drop trigger if exists role_removed on public.agency_roles;
create trigger role_removed before delete on public.agency_roles for each row execute function private.role_removed();

alter table public.agency_roles enable row level security;
revoke all on public.agency_roles from anon, authenticated;
grant select, insert, update, delete on public.agency_roles to authenticated;
drop policy if exists "members see roles" on public.agency_roles;
create policy "members see roles" on public.agency_roles for select to authenticated using (
  agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy if exists "admins add roles" on public.agency_roles;
create policy "admins add roles" on public.agency_roles for insert to authenticated with check (
  agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
drop policy if exists "admins change roles" on public.agency_roles;
create policy "admins change roles" on public.agency_roles for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
drop policy if exists "admins remove roles" on public.agency_roles;
create policy "admins remove roles" on public.agency_roles for delete to authenticated using (
  agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));

-- The level an agency user has in an area.
create or replace function private.area_level(base_role text, custom uuid, area text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when base_role = 'admin' then 'edit'
    when base_role not in ('editor','viewer') then 'none'
    when custom is not null then coalesce((select r.perms ->> area from public.agency_roles r where r.id = custom), 'none')
    when base_role = 'editor' then 'edit'
    else 'view' end;
$$;

-- Like private.my_agencies(roles), for one area: 'admin' in roles passes admins;
-- 'editor' passes users who may edit the area; 'viewer' passes users who may view it;
-- 'partner' passes partners.
create or replace function private.my_agencies_in(area text, roles text[] default array['admin','editor','viewer']) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.agency_id from public.memberships m join public.agencies a on a.id = m.agency_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and a.status = 'active' and (
    (m.role = 'admin' and 'admin' = any(roles))
    or (m.role = 'partner' and 'partner' = any(roles))
    or (m.role in ('editor','viewer') and (
      ('editor' = any(roles) and private.area_level(m.role, m.custom_role_id, area) = 'edit')
      or ('viewer' = any(roles) and private.area_level(m.role, m.custom_role_id, area) in ('view','edit')))));
$$;
revoke all on function private.area_level(text, uuid, text), private.my_agencies_in(text, text[]), private.check_custom_role(), private.check_role_perms(), private.role_removed() from public, anon;
grant execute on function private.area_level(text, uuid, text), private.my_agencies_in(text, text[]) to authenticated;

-- Each table's rules ask for its area. Rules are rebuilt from their current
-- text with private.my_agencies(...) replaced by private.my_agencies_in('<area>', ...).
do $$
declare
  m jsonb := '{"incident_records":"incidents","aars":"incidents","corrective_actions":"incidents","meetings":"incidents","plans":"incidents",
    "public_reports":"incidents","partner_posts":"incidents","partner_requests":"incidents","public_intake":"incidents",
    "resources":"resources","bulletins":"resources","bulletin_reads":"resources",
    "people":"people","qual_defs":"people","readiness_rules":"people","shifts":"people","trainings":"people","callouts":"people","volunteer_hours":"people",
    "inspect_plans":"equipment","inspections":"equipment","repairs":"equipment","supplies":"equipment","supply_moves":"equipment","custody":"equipment",
    "facilities":"facilities",
    "wf_departments":"wildland","wf_daily_status":"wildland","wf_morning":"wildland","wf_settings":"wildland",
    "structures":"damage"}';
  p record; q text; w text; ar text; sql text;
begin
  for p in select * from pg_policies where schemaname = 'public' and m ? tablename
      and (coalesce(qual, '') like '%private.my_agencies(%' or coalesce(with_check, '') like '%private.my_agencies(%') loop
    ar := m ->> p.tablename;
    q := regexp_replace(regexp_replace(p.qual, 'private\.my_agencies\(\)', format('private.my_agencies_in(%L)', ar), 'g'),
                        'private\.my_agencies\((ARRAY\[)', format('private.my_agencies_in(%L, \1', ar), 'g');
    w := regexp_replace(regexp_replace(p.with_check, 'private\.my_agencies\(\)', format('private.my_agencies_in(%L)', ar), 'g'),
                        'private\.my_agencies\((ARRAY\[)', format('private.my_agencies_in(%L, \1', ar), 'g');
    sql := format('drop policy %I on public.%I', p.policyname, p.tablename);
    execute sql;
    sql := format('create policy %I on public.%I as %s for %s to %s', p.policyname, p.tablename, p.permissive, p.cmd, array_to_string(p.roles, ', '))
      || case when q is not null then format(' using (%s)', q) else '' end
      || case when w is not null then format(' with check (%s)', w) else '' end;
    execute sql;
  end loop;
end $$;

-- Functions that check roles in their own code ask for their area too
-- (my_person and linked_agencies stay agency-wide: your own record, and the agreements).
do $$
declare
  f jsonb := '{"public.bulletin_readers":"resources","private.can_read_bulletin":"resources","public.recipient_reads":"resources","private.can_see":"resources",
    "public.checkin_training":"people","public.respond_callout":"people","public.structures_import":"damage",
    "public.wf_disable_link":"wildland","public.wf_rotate_link":"wildland","private.wf_status_fill":"wildland"}';
  k text; ar text; o oid; d text;
begin
  for k, ar in select * from jsonb_each_text(f) loop
    for o in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = k loop
      d := pg_get_functiondef(o);
      d := regexp_replace(d, 'private\.my_agencies\(\)', format('private.my_agencies_in(%L)', ar), 'g');
      d := regexp_replace(d, 'private\.my_agencies\((array\[)', format('private.my_agencies_in(%L, \1', ar), 'gi');
      execute d;
    end loop;
  end loop;
end $$;

-- Functions that check roles themselves.
create or replace function public.records_push(agency uuid, rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (agency in (select private.my_agencies_in('incidents', array['admin','editor'])) or private.is_platform_admin()) then
    raise exception 'Your role does not allow changing incident records for this agency';
  end if;
  return private.records_apply(agency, rows, '', '');
end $$;
create or replace function public.records_pull(agency uuid, since timestamptz default null, after_col text default '', after_id text default '', lim integer default 500)
returns table (col text, id text, data jsonb, deleted_at timestamptz, updated_at timestamptz, device_name text, typed_by text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (agency in (select private.my_agencies_in('incidents')) or private.is_platform_admin()) then raise exception 'Your role does not include incident records for this agency'; end if;
  return query select * from private.records_since(agency, since, after_col, after_id, lim);
end $$;

-- The Members list and the account check carry the custom role.
drop function if exists public.agency_members(uuid);
create function public.agency_members(agency uuid) returns table (user_id uuid, email text, display_name text, title text, role text, status text, created_at timestamptz, custom_role_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email, p.display_name, p.title, m.role, m.status, m.created_at, m.custom_role_id
  from public.memberships m join auth.users u on u.id = m.user_id left join public.profiles p on p.user_id = m.user_id
  where m.agency_id = agency and (agency in (select private.my_agencies(array['admin'])) or private.is_platform_admin());
$$;
revoke execute on function public.agency_members(uuid) from anon, public;
grant execute on function public.agency_members(uuid) to authenticated;

create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'email', (select u.email from auth.users u where u.id = auth.uid()),
    'developer', private.is_developer_account(),
    'aal', coalesce(auth.jwt() ->> 'aal', ''),
    'developer_ready', private.is_platform_admin(),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('agency_id', a.id, 'name', a.name, 'kind', a.kind, 'county', a.county, 'state', a.state,
        'agency_status', a.status, 'role', m.role, 'status', m.status,
        'custom_role', case when r.id is null then null else jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms, 'home', r.home) end) order by a.name)
      from public.memberships m join public.agencies a on a.id = m.agency_id left join public.agency_roles r on r.id = m.custom_role_id
      where m.user_id = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null;
$$;
