-- Wildland readiness: the county fire marshal's office (FMO) morning board.
--
-- What this adds
--   * wf_settings: per agency (the county FMO), the time zone that decides
--     "today" (America/Chicago unless changed), the qualification list
--     departments count staffing by, the morning checklist, the pre-staging
--     locations, and the PAR check interval.
--   * wf_departments: the departments the FMO tracks. Each belongs to the FMO
--     agency (agency_id). A department may get a private check-in link: a
--     random 32-byte key (base64url) goes in the link and only its SHA-256 is
--     stored (private.new_token and private.token_hash from 0009). The FMO
--     makes or replaces the link with wf_rotate_link(), which returns the key
--     once, and turns it off with wf_disable_link(). A department that wants
--     more can be a portal department: its own agency (linked_agency_id),
--     linked to the FMO agency by an active sharing agreement. Its members
--     then see that one department row and post its daily status.
--   * wf_daily_status: what each department has today (units in service, out
--     of service with a reason, or committed; staffing by qualification;
--     available until; a note; the typed name of who sent it). Every
--     submission is a new row, so the history is kept; the latest row of the
--     day for a department is its status. Rows come from the link
--     (wf_submit_checkin, no login), from a portal department's members, or
--     from the FMO entering what a department called in.
--   * wf_morning: the FMO's morning record for a day: the plan category, the
--     checklist with who did each item (typed, not verified), the pre-staging
--     plan, notes.
--
-- Access
--   * Nobody signed out reads any of these tables. The no-login page uses two
--     functions only: wf_checkin_info(key), which answers for that key's
--     department alone, and wf_submit_checkin(key, payload), which checks the
--     key, the fields and rate limits, then writes one status row.
--   * Members of the FMO agency see its departments and statuses; its admins
--     and editors change them. Members of a portal department's agency see and
--     post for that department only, and only while the agreement is active.
--     Any other agency sees nothing. The developer (private.is_platform_admin,
--     MFA verified) sees everything.
--   * The key hash and the sender's address hash are never readable by any
--     signed-in role and are kept out of the audit log.

-- ── helpers ─────────────────────────────────────────────────────────────
-- A time zone name Postgres knows. Declared immutable so a check constraint can use it.
create or replace function private.wf_tz_ok(tz text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if tz is null or length(tz) > 60 then return false; end if;
  perform now() at time zone tz;
  return true;
exception when others then return false;
end $$;

-- ── tables ──────────────────────────────────────────────────────────────
create table if not exists public.wf_settings (
  agency_id uuid primary key references public.agencies(id) on delete cascade,
  tz text not null default 'America/Chicago' check (private.wf_tz_ok(tz)),
  quals jsonb not null default '["FFT2","FFT1","ENGB","ICT5","ICT4","Wildland trained"]'::jsonb
    check (jsonb_typeof(quals) = 'array' and jsonb_array_length(quals) <= 30 and length(quals::text) <= 2000),
  checklist jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object' and length(checklist::text) <= 20000),
  locations jsonb not null default '[]'::jsonb check (jsonb_typeof(locations) = 'array' and jsonb_array_length(locations) <= 60 and length(locations::text) <= 20000),
  par_minutes integer not null default 30 check (par_minutes between 5 and 120),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table if not exists public.wf_departments (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,          -- the county FMO agency that tracks it
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null default 'volunteer' check (kind in ('volunteer','career','combination','esd','state','other_county','other')),
  linked_agency_id uuid references public.agencies(id) on delete set null,             -- a portal department's own agency
  email text not null default '' check (length(email) <= 254),                         -- where the morning request goes (agency data)
  roster jsonb not null default '[]'::jsonb check (jsonb_typeof(roster) = 'array' and jsonb_array_length(roster) <= 80 and length(roster::text) <= 20000),
  sort_order integer not null default 0,
  token_hash text,                                                                     -- sha256 hex of the link key; the key is never stored
  link_enabled boolean not null default false,
  link_rotated_at timestamptz,
  exercise boolean not null default false,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  check (linked_agency_id is null or linked_agency_id <> agency_id)
);
create unique index if not exists wf_departments_token on public.wf_departments (token_hash) where token_hash is not null;
create index if not exists wf_departments_agency on public.wf_departments (agency_id) where deleted_at is null;
create index if not exists wf_departments_linked on public.wf_departments (linked_agency_id) where linked_agency_id is not null;

create table if not exists public.wf_daily_status (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.wf_departments(id) on delete cascade,
  agency_id uuid not null references public.agencies(id) on delete cascade,           -- the FMO agency (copied from the department)
  day date not null,                                                                   -- the county's local date
  units jsonb not null default '[]'::jsonb check (jsonb_typeof(units) = 'array' and jsonb_array_length(units) <= 80 and length(units::text) <= 30000),
  staffing jsonb not null default '{}'::jsonb check (jsonb_typeof(staffing) = 'object' and length(staffing::text) <= 4000),
  available_until time,
  note text not null default '' check (length(note) <= 1000),
  source text not null check (source in ('link','portal','fmo')),
  submitted_name text not null default '' check (length(submitted_name) <= 120),       -- typed, not verified
  submitted_at timestamptz not null default now(),
  exercise boolean not null default false,
  ip_hash text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index if not exists wf_daily_status_day on public.wf_daily_status (agency_id, day, department_id, submitted_at desc) where deleted_at is null;
create index if not exists wf_daily_status_dept on public.wf_daily_status (department_id, submitted_at desc);

create table if not exists public.wf_morning (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  day date not null,
  exercise boolean not null default false,
  danger text not null default '' check (length(danger) <= 40),
  category text not null default '' check (length(category) <= 80),
  checklist jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object' and length(checklist::text) <= 30000),
  prestage jsonb not null default '[]'::jsonb check (jsonb_typeof(prestage) = 'array' and length(prestage::text) <= 30000),
  notes text not null default '' check (length(notes) <= 4000),
  updated_by_name text not null default '' check (length(updated_by_name) <= 120),   -- typed, not verified
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  unique (agency_id, day, exercise)
);

-- Rate limits: link check-ins and link changes.
create table if not exists private.wf_checkin_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  department_id uuid not null,
  ip_hash text not null default ''
);
create index if not exists wf_checkin_events_dept on private.wf_checkin_events (department_id, at);
create index if not exists wf_checkin_events_ip on private.wf_checkin_events (ip_hash, at);
create table if not exists private.wf_link_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  agency_id uuid not null,
  actor uuid not null
);
create index if not exists wf_link_events_agency on private.wf_link_events (agency_id, at);
revoke all on private.wf_checkin_events, private.wf_link_events from public, anon, authenticated;

-- ── more helpers ────────────────────────────────────────────────────────
-- Today in the agency's time zone.
create or replace function private.wf_today(agency uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select s.tz from public.wf_settings s where s.agency_id = agency and s.deleted_at is null), 'America/Chicago'))::date;
$$;
-- Departments of the FMO agencies I belong to (with these roles).
create or replace function private.wf_county_departments(roles text[] default array['admin','editor','viewer']) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select d.id from public.wf_departments d where d.agency_id in (select private.my_agencies(roles));
$$;
-- Portal departments: rows whose linked agency is mine, while that agency and
-- the FMO agency have an active sharing agreement.
create or replace function private.wf_portal_departments(roles text[] default array['admin','editor','viewer']) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select d.id from public.wf_departments d
  where d.deleted_at is null and d.linked_agency_id in (select private.my_agencies(roles))
    and d.agency_id in (select private.linked_agencies());
$$;
-- FMO agencies a portal department of mine reports to (so its members can read the qualification list).
create or replace function private.wf_portal_owners() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select d.agency_id from public.wf_departments d where d.id in (select private.wf_portal_departments());
$$;
revoke execute on function private.wf_tz_ok(text), private.wf_today(uuid), private.wf_county_departments(text[]), private.wf_portal_departments(text[]), private.wf_portal_owners() from public, anon;
grant execute on function private.wf_tz_ok(text), private.wf_today(uuid), private.wf_county_departments(text[]), private.wf_portal_departments(text[]), private.wf_portal_owners() to authenticated;

-- Status rows written by a signed-in person (FMO staff or a portal member):
-- the agency comes from the department, the source from who is writing, and
-- the time is the server's. Rows from wf_submit_checkin (which runs as the
-- function owner) keep what the function set.
-- Runs as the caller (not security definer), so current_user tells a
-- signed-in writer from the check-in function.
create or replace function private.wf_status_fill() returns trigger
language plpgsql set search_path = '' as $$
declare d_agency uuid; d_gone timestamptz; d_ex boolean; today date;
begin
  select x.agency_id, x.deleted_at, x.exercise into d_agency, d_gone, d_ex from public.wf_departments x where x.id = new.department_id;
  if d_agency is null or d_gone is not null then raise exception 'No such department' using errcode = 'P0002'; end if;
  new.agency_id := d_agency;
  if current_user in ('authenticated', 'anon') then
    new.source := case when d_agency in (select private.my_agencies(array['admin','editor'])) or private.is_platform_admin() then 'fmo' else 'portal' end;
    new.submitted_at := clock_timestamp();
    new.ip_hash := '';
    new.exercise := coalesce(new.exercise, false) or d_ex;
    today := private.wf_today(d_agency);
    if new.day is null then new.day := today; end if;
    if new.day < today - 7 or new.day > today + 1 then raise exception 'Status can be entered for the last 7 days or tomorrow only' using errcode = '22023'; end if;
  end if;
  return new;
end $$;
drop trigger if exists wf_status_fill on public.wf_daily_status;
create trigger wf_status_fill before insert on public.wf_daily_status for each row execute function private.wf_status_fill();

-- History stays as it was sent: only the soft-delete mark may change.
create or replace function private.wf_status_frozen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (to_jsonb(new) - 'deleted_at' - 'updated_at' - 'updated_by') is distinct from (to_jsonb(old) - 'deleted_at' - 'updated_at' - 'updated_by') then
    raise exception 'A sent status cannot be changed. Enter a new one instead.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists wf_status_frozen on public.wf_daily_status;
create trigger wf_status_frozen before update on public.wf_daily_status for each row execute function private.wf_status_frozen();

-- ── audit: keep key and address hashes out ──────────────────────────────
-- Same as 0009, plus wf_departments.token_hash and wf_daily_status.ip_hash.
create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end; ch jsonb; aid uuid; dev boolean := false;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', r -> k)) into ch
    from jsonb_object_keys(r) k where (o -> k) is distinct from (r -> k) and k not in ('updated_at','updated_by');
  else ch := r; end if;
  if tg_table_name = 'people' then ch := ch - 'phone' - 'email'; end if;
  if tg_table_name = 'public_reports' then ch := ch - 'callback' - 'photo' - 'ip_hash' - 'describe' - 'address'; end if;
  if tg_table_name = 'public_intake' then ch := ch - 'salt'; end if;
  if tg_table_name = 'invites' then ch := ch - 'token_hash'; end if;
  if tg_table_name = 'wf_departments' then ch := ch - 'token_hash'; end if;
  if tg_table_name = 'wf_daily_status' then ch := ch - 'ip_hash'; end if;
  aid := coalesce((r ->> 'agency_id')::uuid, (r ->> 'agency_a')::uuid, (r ->> 'id')::uuid);
  if auth.uid() is not null and private.is_developer_account() then
    dev := not exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.agency_id = aid and m.status = 'active');
  end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), aid,
          tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), ch, dev);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['wf_settings','wf_departments','wf_daily_status','wf_morning'] loop
    execute format('drop trigger if exists stamp on public.%I', t);
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp2()', t);
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
end $$;

-- ── row level security and grants ───────────────────────────────────────
alter table public.wf_settings enable row level security;
alter table public.wf_departments enable row level security;
alter table public.wf_daily_status enable row level security;
alter table public.wf_morning enable row level security;

-- New tables get every privilege for anon and authenticated by default. Narrow them.
revoke all on public.wf_settings, public.wf_departments, public.wf_daily_status, public.wf_morning from anon, authenticated;
grant select, insert, update on public.wf_settings to authenticated;
grant select (id, agency_id, name, kind, linked_agency_id, email, roster, sort_order, link_enabled, link_rotated_at, exercise, created_by, updated_by, created_at, updated_at, deleted_at)
  on public.wf_departments to authenticated;
grant insert (id, agency_id, name, kind, linked_agency_id, email, roster, sort_order, exercise) on public.wf_departments to authenticated;
grant update (name, kind, linked_agency_id, email, roster, sort_order, exercise, deleted_at) on public.wf_departments to authenticated;
grant select (id, department_id, agency_id, day, units, staffing, available_until, note, source, submitted_name, submitted_at, exercise, created_by, updated_by, created_at, updated_at, deleted_at)
  on public.wf_daily_status to authenticated;
grant insert (id, department_id, day, units, staffing, available_until, note, submitted_name, exercise) on public.wf_daily_status to authenticated;
grant update (deleted_at) on public.wf_daily_status to authenticated;
grant select, insert, update on public.wf_morning to authenticated;

-- wf_settings: FMO members read; portal members read their FMO's (for the qualification list); admins and editors change.
drop policy if exists "members see" on public.wf_settings;
create policy "members see" on public.wf_settings for select to authenticated using (
  agency_id in (select private.my_agencies()) or agency_id in (select private.wf_portal_owners()) or (select private.is_platform_admin()));
drop policy if exists "editors add" on public.wf_settings;
create policy "editors add" on public.wf_settings for insert to authenticated with check (
  agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy if exists "editors change" on public.wf_settings;
create policy "editors change" on public.wf_settings for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));

-- wf_departments: FMO members, and members of the department's own portal agency (that row only).
-- A portal link can only point at an agency the FMO agency has an active agreement with.
drop policy if exists "members see" on public.wf_departments;
create policy "members see" on public.wf_departments for select to authenticated using (
  agency_id in (select private.my_agencies()) or id in (select private.wf_portal_departments()) or (select private.is_platform_admin()));
drop policy if exists "editors add" on public.wf_departments;
create policy "editors add" on public.wf_departments for insert to authenticated with check (
  (agency_id in (select private.my_agencies(array['admin','editor'])) and (linked_agency_id is null or linked_agency_id in (select private.linked_agencies())))
  or (select private.is_platform_admin()));
drop policy if exists "editors change" on public.wf_departments;
create policy "editors change" on public.wf_departments for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check ((agency_id in (select private.my_agencies(array['admin','editor'])) and (linked_agency_id is null or linked_agency_id in (select private.linked_agencies())))
    or (select private.is_platform_admin()));

-- wf_daily_status: FMO members read all of theirs; portal members read and post their own department's.
drop policy if exists "members see" on public.wf_daily_status;
create policy "members see" on public.wf_daily_status for select to authenticated using (
  agency_id in (select private.my_agencies()) or department_id in (select private.wf_portal_departments()) or (select private.is_platform_admin()));
drop policy if exists "editors and portal post" on public.wf_daily_status;
create policy "editors and portal post" on public.wf_daily_status for insert to authenticated with check (
  department_id in (select private.wf_county_departments(array['admin','editor'])) or department_id in (select private.wf_portal_departments(array['admin','editor']))
  or (select private.is_platform_admin()));
drop policy if exists "editors remove" on public.wf_daily_status;
create policy "editors remove" on public.wf_daily_status for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));

-- wf_morning: FMO members read; admins and editors change.
drop policy if exists "members see" on public.wf_morning;
create policy "members see" on public.wf_morning for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy if exists "editors add" on public.wf_morning;
create policy "editors add" on public.wf_morning for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy if exists "editors change" on public.wf_morning;
create policy "editors change" on public.wf_morning for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));

-- ── functions the app calls ─────────────────────────────────────────────
-- Make or replace a department's check-in link. Returns the key once; only
-- its hash is kept, so the old link stops working. FMO admins and editors,
-- or the developer. 100 link changes per agency per day.
create or replace function public.wf_rotate_link(dept uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); d public.wf_departments; tok text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into d from public.wf_departments x where x.id = dept for update;
  if not found or not (d.agency_id in (select private.my_agencies(array['admin','editor'])) or private.is_platform_admin()) then
    raise exception 'No such department' using errcode = 'P0002';
  end if;
  if d.deleted_at is not null then raise exception 'This department was removed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.agencies a where a.id = d.agency_id and a.status = 'active') then raise exception 'This agency is suspended' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('emt-wflink:' || d.agency_id::text, 0));
  if (select count(*) from private.wf_link_events e where e.agency_id = d.agency_id and e.at > now() - interval '1 day') >= 100 then
    raise exception 'This agency has changed 100 check-in links in the last day. Try again tomorrow.' using errcode = 'P0001';
  end if;
  tok := private.new_token();
  update public.wf_departments x set token_hash = private.token_hash(tok), link_enabled = true, link_rotated_at = now() where x.id = d.id returning * into d;
  insert into private.wf_link_events (agency_id, actor) values (d.agency_id, me);
  return jsonb_build_object('department_id', d.id, 'department', d.name, 'token', tok, 'rotated_at', d.link_rotated_at);
end $$;

-- Turn a department's link off. The link then says it is not working until the FMO makes a new one.
create or replace function public.wf_disable_link(dept uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare d public.wf_departments;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into d from public.wf_departments x where x.id = dept for update;
  if not found or not (d.agency_id in (select private.my_agencies(array['admin','editor'])) or private.is_platform_admin()) then
    raise exception 'No such department' using errcode = 'P0002';
  end if;
  update public.wf_departments x set link_enabled = false where x.id = d.id;
end $$;

-- What the no-login check-in page may show to whoever holds a key: that
-- department's name, kind and saved units, the county agency's name, the
-- qualification list, today's date there, and what it already sent today.
-- Nothing about any other department. An unknown key says only 'unknown'.
create or replace function public.wf_checkin_info(key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.wf_departments; a public.agencies; last public.wf_daily_status; today date; q jsonb;
begin
  if key is null or length(key) < 20 or length(key) > 200 then return jsonb_build_object('state', 'unknown'); end if;
  select * into d from public.wf_departments x where x.token_hash = private.token_hash(key) and x.deleted_at is null;
  if not found then return jsonb_build_object('state', 'unknown'); end if;
  select * into a from public.agencies x where x.id = d.agency_id;
  if not d.link_enabled or a.status <> 'active' then return jsonb_build_object('state', 'off'); end if;
  today := private.wf_today(d.agency_id);
  q := coalesce((select s.quals from public.wf_settings s where s.agency_id = d.agency_id and s.deleted_at is null), '["FFT2","FFT1","ENGB","ICT5","ICT4","Wildland trained"]'::jsonb);
  select * into last from public.wf_daily_status x where x.department_id = d.id and x.day = today and x.deleted_at is null order by x.submitted_at desc limit 1;
  return jsonb_build_object('state', 'valid', 'department', d.name, 'kind', d.kind, 'county', a.name, 'day', today, 'roster', d.roster,
    'quals', q, 'exercise', d.exercise,
    'today', case when last.id is null then null else jsonb_build_object('units', last.units, 'staffing', last.staffing,
      'available_until', coalesce(to_char(last.available_until, 'HH24:MI'), ''), 'note', last.note, 'submitted_at', last.submitted_at) end);
end $$;

-- A department's daily check-in through its link (no login). Checks the key,
-- every field, and rate limits (12 an hour per department, 30 an hour from
-- one address), then writes one row. Sending again the same day adds a new
-- row that becomes the day's status; the earlier rows stay as history.
-- Units marked "added" that are not on the saved list are added to it.
create or replace function public.wf_submit_checkin(key text, payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  d public.wf_departments; today date; fwd text; h text; n integer; u jsonb; units jsonb := '[]'::jsonb; added jsonb := '[]'::jsonb;
  st jsonb := '{}'::jsonb; ql jsonb := '{}'::jsonb; k text; v jsonb; avail time; nm text; nt text; rec public.wf_daily_status; s text;
begin
  if key is null or length(key) < 20 or length(key) > 200 then raise exception 'This check-in link is not working. Ask the fire marshal''s office for a new one.' using errcode = 'P0002'; end if;
  select * into d from public.wf_departments x where x.token_hash = private.token_hash(key) and x.deleted_at is null for update;
  if not found or not d.link_enabled or not exists (select 1 from public.agencies a where a.id = d.agency_id and a.status = 'active') then
    raise exception 'This check-in link is not working. Ask the fire marshal''s office for a new one.' using errcode = 'P0002';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' or length(payload::text) > 40000 then raise exception 'The check-in could not be read' using errcode = '22023'; end if;
  if coalesce(payload ->> 'website', '') <> '' then raise exception 'Check-in not accepted' using errcode = '22023'; end if;   -- hidden field people never see

  -- units
  if payload ? 'units' and jsonb_typeof(payload -> 'units') <> 'array' then raise exception 'The unit list could not be read' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(payload -> 'units', '[]'::jsonb)) > 80 then raise exception 'Send at most 80 units' using errcode = '22023'; end if;
  for u in select * from jsonb_array_elements(coalesce(payload -> 'units', '[]'::jsonb)) loop
    if jsonb_typeof(u) <> 'object' then raise exception 'The unit list could not be read' using errcode = '22023'; end if;
    if length(trim(coalesce(u ->> 'unit', ''))) not between 1 and 40 then raise exception 'Each unit needs a name of 40 characters or less' using errcode = '22023'; end if;
    s := coalesce(u ->> 'status', '');
    if s not in ('in_service','out_of_service','committed') then raise exception 'Unknown unit status for %', left(u ->> 'unit', 40) using errcode = '22023'; end if;
    if length(coalesce(u ->> 'kind', '')) > 40 or length(coalesce(u ->> 'type', '')) > 40 or length(coalesce(u ->> 'reason', '')) > 200 then
      raise exception 'One of the unit answers is too long' using errcode = '22023';
    end if;
    units := units || jsonb_build_array(jsonb_build_object('unit', trim(u ->> 'unit'), 'kind', coalesce(u ->> 'kind', ''), 'type', coalesce(u ->> 'type', ''),
      'status', s, 'reason', case when s = 'out_of_service' then trim(coalesce(u ->> 'reason', '')) else '' end));
    if coalesce(u ->> 'added', '') = 'true' and not exists (select 1 from jsonb_array_elements(d.roster) r where lower(r ->> 'unit') = lower(trim(u ->> 'unit'))) then
      added := added || jsonb_build_array(jsonb_build_object('unit', trim(u ->> 'unit'), 'kind', coalesce(u ->> 'kind', ''), 'type', coalesce(u ->> 'type', ''), 'addedByLink', true));
    end if;
  end loop;

  -- staffing: people available now, and counts by qualification
  if payload ? 'staffing' and jsonb_typeof(payload -> 'staffing') <> 'object' then raise exception 'The staffing answers could not be read' using errcode = '22023'; end if;
  v := payload -> 'staffing' -> 'available';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 999 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then
      raise exception 'People available must be a whole number from 0 to 999' using errcode = '22023';
    end if;
    st := st || jsonb_build_object('available', (v #>> '{}')::integer);
  end if;
  if payload -> 'staffing' ? 'quals' then
    if jsonb_typeof(payload -> 'staffing' -> 'quals') <> 'object' then raise exception 'The qualification counts could not be read' using errcode = '22023'; end if;
    for k, v in select * from jsonb_each(payload -> 'staffing' -> 'quals') loop
      if length(k) not between 1 and 40 then raise exception 'A qualification name is too long' using errcode = '22023'; end if;
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 999 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then
        raise exception 'Qualification counts must be whole numbers from 0 to 999' using errcode = '22023';
      end if;
      ql := ql || jsonb_build_object(k, (v #>> '{}')::integer);
    end loop;
    if (select count(*) from jsonb_object_keys(ql)) > 30 then raise exception 'Send at most 30 qualification counts' using errcode = '22023'; end if;
    st := st || jsonb_build_object('quals', ql);
  end if;

  s := trim(coalesce(payload ->> 'available_until', ''));
  if s = '' then avail := null;
  elsif s ~ '^([01][0-9]|2[0-3]):?[0-5][0-9]$' then avail := (left(s, 2) || ':' || right(s, 2))::time;
  else raise exception 'Available until must be a time like 18:00' using errcode = '22023'; end if;
  nt := trim(coalesce(payload ->> 'note', ''));
  if length(nt) > 1000 then raise exception 'The note is too long (1,000 characters at most)' using errcode = '22023'; end if;
  nm := trim(coalesce(payload ->> 'name', ''));
  if length(nm) < 2 or length(nm) > 120 then raise exception 'Type your name (2 to 120 characters)' using errcode = '22023'; end if;

  -- rate limits
  fwd := trim(coalesce(split_part(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1), ''));
  h := case when fwd = '' then '' else private.token_hash('wf|' || fwd) end;
  perform pg_advisory_xact_lock(hashtextextended('emt-wfcheckin:' || d.id::text, 0));
  select count(*) into n from private.wf_checkin_events e where e.department_id = d.id and e.at > now() - interval '1 hour';
  if n >= 12 then raise exception 'This department has checked in 12 times in the last hour. Try again later.' using errcode = 'P0001'; end if;
  if h <> '' then
    select count(*) into n from private.wf_checkin_events e where e.ip_hash = h and e.at > now() - interval '1 hour';
    if n >= 30 then raise exception 'Too many check-ins from this connection. Try again in an hour.' using errcode = 'P0001'; end if;
  end if;

  today := private.wf_today(d.agency_id);
  insert into public.wf_daily_status (department_id, agency_id, day, units, staffing, available_until, note, source, submitted_name, submitted_at, exercise, ip_hash)
  values (d.id, d.agency_id, today, units, st, avail, nt, 'link', nm, clock_timestamp(), d.exercise or coalesce(payload ->> 'exercise', '') = 'true', h)
  returning * into rec;
  insert into private.wf_checkin_events (department_id, ip_hash) values (d.id, h);
  delete from private.wf_checkin_events e where e.at < now() - interval '2 days';
  if jsonb_array_length(added) > 0 then
    update public.wf_departments x set roster = (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(d.roster || added) e limit 80) z)
    where x.id = d.id;
  end if;
  return jsonb_build_object('ok', true, 'id', rec.id, 'department', d.name, 'day', today, 'submitted_at', rec.submitted_at,
    'units', jsonb_array_length(units), 'exercise', rec.exercise);
end $$;

revoke execute on function public.wf_rotate_link(uuid), public.wf_disable_link(uuid), public.wf_checkin_info(text), public.wf_submit_checkin(text, jsonb) from public, anon, authenticated;
grant execute on function public.wf_rotate_link(uuid), public.wf_disable_link(uuid) to authenticated;
-- The no-login check-in page.
grant execute on function public.wf_checkin_info(text), public.wf_submit_checkin(text, jsonb) to anon, authenticated;
-- Trigger functions are not called directly.
revoke execute on function private.wf_status_fill(), private.wf_status_frozen(), private.audit() from public, anon, authenticated;
