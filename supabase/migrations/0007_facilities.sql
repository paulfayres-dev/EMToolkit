-- One shared register of facilities for the whole agency: schools,
-- hospitals, shelters, utilities and every other place a map or a hazard
-- tool needs. Each can be flagged as critical infrastructure with a CISA
-- sector and the Community Lifeline it supports.
--
-- STEER registrants (people who need help evacuating) are never stored here:
-- the check constraint refuses that category, so they stay on the device.
-- Incident status (on diversion, shelter open with 140 of 200) is not kept on
-- the facility; it belongs to the incident.

create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  local_id text not null default '',                 -- the id the facility had on the device it came from
  name text not null check (length(trim(name)) > 0 and length(name) <= 200),
  cat text not null default 'other' check (cat <> 'steer' and length(cat) <= 40),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  addr text not null default '' check (length(addr) <= 300),
  critical boolean not null default false,
  ci_sector text not null default '' check (length(ci_sector) <= 60),     -- one of CISA's 16 sectors
  lifeline text not null default '' check (lifeline in ('','safety','food','health','energy','comms','transport','hazmat','water')),
  pop integer check (pop is null or pop >= 0),        -- people usually there (enrollment, beds, residents)
  capacity jsonb not null default '{}'::jsonb,        -- {"beds": 120, "shelterSpaces": 200, "generator": true, "fuelDays": 3}
  afn boolean not null default false,                 -- people with access and functional needs usually there
  pets boolean not null default false,                -- shelter accepts pets
  contact text not null default '' check (length(contact) <= 300),
  notes text not null default '' check (length(notes) <= 2000),
  src text not null default '' check (length(src) <= 60),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.facilities (agency_id) where deleted_at is null;
create unique index on public.facilities (agency_id, local_id) where local_id <> '' and deleted_at is null;

create trigger stamp before insert or update on public.facilities for each row execute function private.stamp2();
create trigger audit after insert or update or delete on public.facilities for each row execute function private.audit();

alter table public.facilities enable row level security;
revoke all on public.facilities from anon, authenticated;
grant select, insert, update on public.facilities to authenticated;
create policy "members see" on public.facilities for select to authenticated using (agency_id in (select private.my_agencies()));
create policy "editors add" on public.facilities for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])));
create policy "editors change" on public.facilities for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor']))) with check (agency_id in (select private.my_agencies(array['admin','editor'])));
