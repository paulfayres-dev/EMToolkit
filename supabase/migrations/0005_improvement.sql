-- Improvement and preparedness: after-action reports and corrective actions,
-- the plan library (with continuity plan details), committee meetings,
-- volunteers and their hours, equipment funding, disposition and custody,
-- training self check-in, and a partner role that sees only what the EOC
-- publishes to partners and can send requests.
--
-- Everything belongs to one agency and is seen only by that agency's members
-- (not by linked agencies). Admins and editors change it. The new 'partner'
-- role is outside private.my_agencies()'s default roles, so a partner sees
-- none of the agency's other data: only partner posts and their own requests.

-- ── partner role ────────────────────────────────────────────────────────
alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add constraint memberships_role_check check (role in ('admin','editor','viewer','partner'));
alter table public.invites drop constraint invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','editor','viewer','partner'));

-- ── people: volunteers ──────────────────────────────────────────────────
alter table public.people add column if not exists kind text not null default 'staff' check (kind in ('staff','volunteer'));
alter table public.people add column if not exists vol_status text not null default '' check (vol_status in ('','applied','active','inactive'));
alter table public.people add column if not exists joined_on date;
alter table public.people add column if not exists background_on date;   -- date of the last background check, if the program requires one

-- ── resources: funding, use restrictions, disposition ───────────────────
alter table public.resources add column if not exists funding_source text not null default '';   -- e.g. 'SHSP FY2024', 'County general fund'
alter table public.resources add column if not exists use_restriction text not null default '';
alter table public.resources add column if not exists disposition text not null default '' check (disposition in ('','transferred','sold','scrapped','lost','returned'));
alter table public.resources add column if not exists disposed_on date;
alter table public.resources add column if not exists disposed_note text not null default '';

-- ── new tables ──────────────────────────────────────────────────────────
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null,
  kind text not null default 'eop' check (kind in ('eop','annex','coop','building','sop','hmp','other')),
  parent_id uuid references public.plans(id) on delete set null,        -- an annex belongs to its EOP
  owner text not null default '', owner_person uuid references public.people(id) on delete set null,
  link text not null default '',                                          -- where the document itself is kept
  version text not null default '', approved_on date, approved_by text not null default '',
  review_months integer not null default 6 check (review_months between 1 and 60),
  last_review date, next_review date,
  versions jsonb not null default '[]'::jsonb,                            -- [{"v": "2.1", "on": "2026-03-01", "by": "...", "note": "..."}]
  coop jsonb not null default '{}'::jsonb,                                -- continuity plan details (functions, sites, succession, delegations, records)
  notes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.plans (agency_id, next_review) where deleted_at is null;

create table public.aars (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null,
  incident text not null default '', incident_name text not null default '',  -- the incident's id and name on the device that built the report
  exercise boolean not null default false,
  starts date, ends date,
  scope text not null default '', summary text not null default '',
  capabilities jsonb not null default '[]'::jsonb,   -- [{"cap": "Operational Coordination", "rating": "P|S|M|U", "obs": [{"kind": "strength|area", "text": "...", "analysis": "..."}]}]
  timeline jsonb not null default '[]'::jsonb,       -- snapshot: [{"at": "...", "src": "log|message|request|task|period|decision", "text": "...", "by": "..."}]
  status text not null default 'draft' check (status in ('draft','final')),
  final_on date,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.aars (agency_id, created_at desc) where deleted_at is null;

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null, committee text not null default '',            -- e.g. LEPC, EM committee
  starts timestamptz not null, location text not null default '', link text not null default '',
  agenda text not null default '', attendees text[] not null default '{}', minutes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.meetings (agency_id, starts) where deleted_at is null;

create table public.corrective_actions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null,
  source text not null default 'aar' check (source in ('aar','meeting','plan','other')),
  aar_id uuid references public.aars(id) on delete set null,
  meeting_id uuid references public.meetings(id) on delete set null,
  plan_id uuid references public.plans(id) on delete set null,
  capability text not null default '', area text not null default '',
  owner text not null default '', owner_person uuid references public.people(id) on delete set null,
  due date, status text not null default 'open' check (status in ('open','doing','done','dropped')),
  done_on date, notes text not null default '', exercise boolean not null default false,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.corrective_actions (agency_id, due) where deleted_at is null;

create table public.volunteer_hours (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  day date not null, hours numeric not null check (hours > 0 and hours <= 24),
  task text not null default '', incident text not null default '', incident_name text not null default '',
  exercise boolean not null default false,
  approved_at timestamptz, approved_by uuid,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.volunteer_hours (agency_id, day) where deleted_at is null;

create table public.custody (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  action text not null check (action in ('out','in')),
  holder text not null default '', person_id uuid references public.people(id) on delete set null,
  incident text not null default '', at timestamptz not null default now(), note text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.custody (agency_id, resource_id, at desc) where deleted_at is null;

create table public.partner_posts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null, body text not null default '',
  incident text not null default '', exercise boolean not null default false,
  points jsonb not null default '[]'::jsonb,          -- [{"lat":..,"lon":..,"label":"...","kind":"shelter|closure|pod|other"}]
  links jsonb not null default '[]'::jsonb,           -- [{"label":"...","url":"..."}]
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.partner_posts (agency_id, created_at desc) where deleted_at is null;

create table public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  post_id uuid references public.partner_posts(id) on delete set null,
  from_org text not null default '', what text not null, qty text not null default '',
  needed_by timestamptz, deliver_to text not null default '', contact text not null default '',
  status text not null default 'new' check (status in ('new','accepted','declined','filled')),
  reply text not null default '', exercise boolean not null default false,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.partner_requests (agency_id, created_at desc) where deleted_at is null;

-- ── stamps and audit ────────────────────────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['plans','aars','meetings','corrective_actions','volunteer_hours','custody','partner_posts','partner_requests'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp2()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

-- ── row level security ──────────────────────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['plans','aars','meetings','corrective_actions','volunteer_hours','custody'] loop
    execute format('create policy "members see" on public.%I for select to authenticated using (agency_id in (select private.my_agencies()))', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])))', t);
    execute format('create policy "editors change" on public.%I for update to authenticated using (agency_id in (select private.my_agencies(array[''admin'',''editor'']))) with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])))', t);
  end loop;
end $$;

-- Partner posts: members and partners read; editors publish.
create policy "members and partners see posts" on public.partner_posts for select to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor','viewer','partner'])));
create policy "editors publish" on public.partner_posts for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])));
create policy "editors change posts" on public.partner_posts for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor']))) with check (agency_id in (select private.my_agencies(array['admin','editor'])));

-- Partner requests: a partner sees and sends only their own; the agency's members see all; editors answer.
create policy "members see requests, partners their own" on public.partner_requests for select to authenticated
  using (agency_id in (select private.my_agencies()) or (created_by = (select auth.uid()) and agency_id in (select private.my_agencies(array['partner']))));
create policy "partners and members send" on public.partner_requests for insert to authenticated
  with check (agency_id in (select private.my_agencies(array['admin','editor','viewer','partner'])) and status = 'new' and reply = '');
create policy "editors answer" on public.partner_requests for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor']))) with check (agency_id in (select private.my_agencies(array['admin','editor'])));

-- ── functions the app calls ─────────────────────────────────────────────
-- A member checks in to a training or exercise themselves (by QR code at the door):
-- matched by sign-in email to a person in that agency, from 2 hours before it starts
-- to 2 hours after it ends, and only before the attendance is approved.
create or replace function public.checkin_training(tid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trainings; pid uuid; pname text; em text := (select email from auth.users where id = auth.uid()); found_it boolean := false; e jsonb; out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into t from public.trainings where id = tid and deleted_at is null;
  if not found or t.agency_id not in (select private.my_agencies()) then raise exception 'Training not found'; end if;
  if t.approved_at is not null then raise exception 'Attendance for this one is already approved'; end if;
  if now() < t.starts - interval '2 hours' or now() > t.ends + interval '2 hours' then raise exception 'Check-in opens 2 hours before the start and closes 2 hours after the end'; end if;
  select p.id, p.name into pid, pname from public.people p where p.agency_id = t.agency_id and p.deleted_at is null and lower(p.email) = lower(em) limit 1;
  if pid is null then raise exception 'No person in your agency has your sign-in email'; end if;
  for e in select * from jsonb_array_elements(t.attendance) loop
    if e ->> 'person_id' = pid::text then
      e := e || jsonb_build_object('status', 'attended', 'via', 'self', 'at', now()); found_it := true;
    end if;
    out := out || jsonb_build_array(e);
  end loop;
  if not found_it then out := out || jsonb_build_array(jsonb_build_object('person_id', pid, 'status', 'attended', 'via', 'self', 'at', now())); end if;
  update public.trainings set attendance = out where id = tid;
  return jsonb_build_object('person_id', pid, 'name', pname, 'title', t.title);
end $$;
revoke execute on function public.checkin_training(uuid) from public, anon;
grant execute on function public.checkin_training(uuid) to authenticated;
