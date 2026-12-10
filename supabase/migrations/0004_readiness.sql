-- Readiness: people's qualification dates, required qualifications and
-- minimum staffing, on-call shifts, training and exercise attendance,
-- callouts with responses; equipment kits, codes, warranty, inspections,
-- repairs and supplies; and opt-in live location. Everything here belongs to
-- one agency and is seen only by that agency's members (not by linked
-- agencies). Admins and editors change it; any active member can answer a
-- callout sent to them and share their own location.

-- ── people and resources: new columns ───────────────────────────────────
alter table public.people add column if not exists email text not null default '';
alter table public.people add column if not exists groups text[] not null default '{}';
alter table public.people add column if not exists qual_dates jsonb not null default '{}'::jsonb;  -- {"EMT": {"issued": "2025-01-10", "expires": "2027-01-10"}}

alter table public.resources add column if not exists parent_id uuid references public.resources(id) on delete set null;  -- kit or vehicle it sits in
alter table public.resources add column if not exists code text not null default '';          -- barcode, QR or NFC id
alter table public.resources add column if not exists warranty_ends date;
alter table public.resources add column if not exists critical boolean not null default false;
create index if not exists resources_code on public.resources (agency_id, code) where code <> '' and deleted_at is null;

-- ── new tables ──────────────────────────────────────────────────────────
create table public.qual_defs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  code text not null, label text not null default '',
  months integer check (months is null or months > 0),         -- valid for, from the issue date
  remind_days integer not null default 30 check (remind_days >= 0),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create unique index qual_defs_one on public.qual_defs (agency_id, code) where deleted_at is null;

-- kind 'require': everyone in grp ('' = everyone) must hold qual.
-- kind 'min': at least `min` on call, team-wide (grp and qual ''), in a group, or holding a qualification.
create table public.readiness_rules (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  kind text not null check (kind in ('require','min')),
  grp text not null default '', qual text not null default '', min integer not null default 0 check (min >= 0),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  starts timestamptz not null, ends timestamptz not null check (ends > starts),
  repeat text not null default '' check (repeat in ('','daily','weekly')),
  repeat_until date,
  note text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.shifts (agency_id, starts) where deleted_at is null;

create table public.trainings (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null, kind text not null default 'training' check (kind in ('training','exercise','drill','meeting','incident','event')),
  starts timestamptz not null, ends timestamptz not null check (ends >= starts),
  location text not null default '', qual text not null default '',   -- qualification earned by attending, granted on approval
  attendance jsonb not null default '[]'::jsonb,                        -- [{"person_id": uuid, "status": "invited|attending|attended|absent", "hours": 3.5}]
  approved_at timestamptz, approved_by uuid, notes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.trainings (agency_id, starts) where deleted_at is null;

create table public.callouts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null, body text not null default '',
  severity text not null default 'respond' check (severity in ('info','standby','respond','critical')),
  targets jsonb not null default '{}'::jsonb,               -- {"groups": [], "quals": [], "oncall": true, "people": []}
  recipients uuid[] not null default '{}',                  -- people resolved when sent
  options text[] not null default array['Responding','Delayed','Not available'],
  escalate_min integer not null default 0 check (escalate_min >= 0),
  responses jsonb not null default '{}'::jsonb,             -- {"<person_id>": {"r": "Responding", "at": "...", "via": "self|recorded", "eta": 15}}
  incident text not null default '', exercise boolean not null default false,
  closed_at timestamptz,
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.callouts (agency_id, created_at desc) where deleted_at is null;

create table public.inspect_plans (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null, steps text[] not null default '{}',
  every_days integer not null default 30 check (every_days > 0),
  remind_days integer not null default 7 check (remind_days >= 0),
  auto_oos boolean not null default false,                  -- overdue takes the item out of service
  paused boolean not null default false,
  resource_ids uuid[] not null default '{}', kind text not null default '', category text not null default '',  -- what it covers
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  plan_id uuid references public.inspect_plans(id) on delete set null,
  at timestamptz not null default now(), by_name text not null default '',
  results jsonb not null default '[]'::jsonb,               -- [{"step": "...", "result": "pass|fail|na", "note": "..."}]
  outcome text not null check (outcome in ('pass','fail')),
  notes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.inspections (resource_id, at desc) where deleted_at is null;

create table public.repairs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  problem text not null, cause text not null default '', assignee text not null default '',
  due date, cost numeric(12,2) check (cost is null or cost >= 0),
  out_of_service boolean not null default false,
  status text not null default 'open' check (status in ('open','done','cancelled')),
  done_at timestamptz, notes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table public.supplies (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null, unit text not null default 'each', location text not null default '',
  qty numeric(12,2) not null default 0, min_qty numeric(12,2) not null default 0 check (min_qty >= 0),
  lot text not null default '', expires date, code text not null default '', notes text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

create table public.supply_moves (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  supply_id uuid not null references public.supplies(id) on delete cascade,
  delta numeric(12,2) not null, reason text not null default '', incident text not null default '',
  at timestamptz not null default now(),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);

-- One row per person sharing their location; deleted when they stop.
create table public.locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null default '', lat double precision not null, lon double precision not null,
  accuracy double precision, incident text not null default '', at timestamptz not null default now()
);

-- ── stamps and audit ────────────────────────────────────────────────────
create or replace function private.stamp2() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now(); new.updated_by := auth.uid();
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now();
  else new.created_by := old.created_by; new.created_at := old.created_at;
    if new.agency_id <> old.agency_id then raise exception 'A record cannot move to another agency'; end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['qual_defs','readiness_rules','shifts','trainings','callouts','inspect_plans','inspections','repairs','supplies','supply_moves'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp2()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
end $$;

-- Keep phone numbers and email addresses out of the audit log.
create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end; ch jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', r -> k)) into ch
    from jsonb_object_keys(r) k where (o -> k) is distinct from (r -> k) and k not in ('updated_at','updated_by');
  else ch := r; end if;
  if tg_table_name = 'people' then ch := ch - 'phone' - 'email'; end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (auth.uid(), (select email from auth.users where id = auth.uid()),
          coalesce((r ->> 'agency_id')::uuid, (r ->> 'agency_a')::uuid, (r ->> 'id')::uuid),
          tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), ch);
  return coalesce(new, old);
end $$;

-- ── row level security: own agency only ────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['qual_defs','readiness_rules','shifts','trainings','callouts','inspect_plans','inspections','repairs','supplies','supply_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy "members see" on public.%I for select to authenticated using (agency_id in (select private.my_agencies()))', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])))', t);
    execute format('create policy "editors change" on public.%I for update to authenticated using (agency_id in (select private.my_agencies(array[''admin'',''editor'']))) with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])))', t);
  end loop;
end $$;

alter table public.locations enable row level security;
grant select, insert, update, delete on public.locations to authenticated;
create policy "members see locations" on public.locations for select to authenticated using (agency_id in (select private.my_agencies()));
create policy "share my own location" on public.locations for insert to authenticated with check (user_id = (select auth.uid()) and agency_id in (select private.my_agencies()));
create policy "move my own location" on public.locations for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and agency_id in (select private.my_agencies()));
create policy "stop sharing my location" on public.locations for delete to authenticated using (user_id = (select auth.uid()));

-- ── functions the app calls ─────────────────────────────────────────────
-- A member answers a callout sent to them: matched by their sign-in email to a person in that agency.
create or replace function public.respond_callout(cid uuid, answer text, eta integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.callouts; pid uuid; em text := (select email from auth.users where id = auth.uid());
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into c from public.callouts where id = cid and deleted_at is null;
  if not found or c.agency_id not in (select private.my_agencies()) then raise exception 'Callout not found'; end if;
  if c.closed_at is not null then raise exception 'This callout is closed'; end if;
  if not (answer = any(c.options)) then raise exception 'Not one of the answers offered'; end if;
  select p.id into pid from public.people p where p.agency_id = c.agency_id and p.deleted_at is null and lower(p.email) = lower(em) and p.id = any(c.recipients) limit 1;
  if pid is null then raise exception 'This callout was not sent to you (no person in your agency has your sign-in email)'; end if;
  update public.callouts set responses = responses || jsonb_build_object(pid::text, jsonb_build_object('r', answer, 'at', now(), 'via', 'self', 'eta', eta)) where id = cid;
  return jsonb_build_object('person_id', pid, 'r', answer);
end $$;
revoke execute on function public.respond_callout(uuid, text, integer) from public, anon;
grant execute on function public.respond_callout(uuid, text, integer) to authenticated;

-- Members (any role) see the person record that has their sign-in email, to know which callouts are theirs.
create or replace function public.my_person() returns setof public.people
language sql stable security definer set search_path = '' as $$
  select p.* from public.people p
  where p.deleted_at is null and p.agency_id in (select private.my_agencies())
    and lower(p.email) = lower((select email from auth.users where id = auth.uid()));
$$;
revoke execute on function public.my_person() from public, anon;
grant execute on function public.my_person() to authenticated;

alter publication supabase_realtime add table public.callouts, public.locations;
