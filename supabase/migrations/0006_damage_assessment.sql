-- Damage assessment: a shared structure inventory loaded from the appraisal
-- district's GIS export, and a public damage self-report form.
--
-- Structures are reference data. They are loaded in chunks by an editor
-- through structures_import(), which replaces the agency's set and writes one
-- audit row per chunk instead of one per structure. No owner names are kept.
--
-- Public reports come from residents who are not signed in. They can only be
-- written through submit_public_report(), which checks that the agency has
-- opened its form, enforces field limits and rate limits, and stores a salted
-- hash of the sender's address, never the address itself. Members of the
-- agency read and triage them. The audit log never holds the callback number
-- or the photo.

-- ── structures ──────────────────────────────────────────────────────────
create table public.structures (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  prop_id text not null default '',               -- appraisal district property or account ID
  address text not null default '',
  city text not null default '',
  value numeric not null default 0 check (value >= 0),   -- improvement (structure) value in dollars, not land
  year_built integer check (year_built is null or year_built between 1700 and 2100),
  use_type text not null default 'other' check (use_type in ('residential','mobile_home','multifamily','commercial','industrial','public','agricultural','other')),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  batch uuid not null,
  source text not null default '',
  loaded_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.structures (agency_id) where deleted_at is null;
alter table public.structures enable row level security;
grant select on public.structures to authenticated;
create policy "members see" on public.structures for select to authenticated using (agency_id in (select private.my_agencies()));

create or replace function public.structures_import(aid uuid, batch uuid, first boolean, src text, rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if aid not in (select private.my_agencies(array['admin','editor'])) then raise exception 'Only admins and editors can load structures'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 5000 then raise exception 'Send at most 5,000 structures at a time'; end if;
  if first then delete from public.structures where agency_id = aid; end if;
  insert into public.structures (agency_id, prop_id, address, city, value, year_built, use_type, lat, lon, batch, source, created_by, updated_by)
  select aid, left(coalesce(r ->> 'propId', ''), 60), left(coalesce(r ->> 'address', ''), 200), left(coalesce(r ->> 'city', ''), 80),
         greatest(0, coalesce((r ->> 'value')::numeric, 0)),
         nullif(r ->> 'yearBuilt', '')::integer,
         case when r ->> 'use' in ('residential','mobile_home','multifamily','commercial','industrial','public','agricultural') then r ->> 'use' else 'other' end,
         (r ->> 'lat')::double precision, (r ->> 'lon')::double precision, batch, left(coalesce(src, ''), 200), auth.uid(), auth.uid()
  from jsonb_array_elements(rows) r;
  get diagnostics n = row_count;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), aid, 'structures', batch::text, case when first then 'replace' else 'append' end,
          jsonb_build_object('count', n, 'source', left(coalesce(src, ''), 200)));
  return n;
end $$;
revoke execute on function public.structures_import(uuid, uuid, boolean, text, jsonb) from public, anon;
grant execute on function public.structures_import(uuid, uuid, boolean, text, jsonb) to authenticated;

-- ── public intake settings ─────────────────────────────────────────────
create table public.public_intake (
  agency_id uuid primary key references public.agencies(id) on delete cascade,
  token text not null unique check (length(token) between 16 and 64),
  open boolean not null default false,
  title text not null default 'Report damage to your home or business' check (length(title) <= 120),
  message text not null default '' check (length(message) <= 1000),
  incident_name text not null default '' check (length(incident_name) <= 120),
  exercise boolean not null default false,
  closes_at timestamptz,
  per_hour integer not null default 300 check (per_hour between 10 and 5000),   -- agency-wide cap on new reports per hour
  salt text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
alter table public.public_intake enable row level security;
grant select (agency_id, token, open, title, message, incident_name, exercise, closes_at, per_hour, created_by, updated_by, created_at, updated_at, deleted_at) on public.public_intake to authenticated;
grant insert (agency_id, token, open, title, message, incident_name, exercise, closes_at, per_hour) on public.public_intake to authenticated;
grant update (token, open, title, message, incident_name, exercise, closes_at, per_hour, deleted_at) on public.public_intake to authenticated;
create policy "members see" on public.public_intake for select to authenticated using (agency_id in (select private.my_agencies()));
create policy "admins add" on public.public_intake for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin'])));
create policy "admins change" on public.public_intake for update to authenticated using (agency_id in (select private.my_agencies(array['admin']))) with check (agency_id in (select private.my_agencies(array['admin'])));

-- ── public reports ─────────────────────────────────────────────────────
create table public.public_reports (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  ref text not null,                                   -- short reference shown to the resident
  address text not null default '',
  lat double precision check (lat is null or lat between -90 and 90),
  lon double precision check (lon is null or lon between -180 and 180),
  located text not null default '' check (located in ('','device','address')),
  damage text not null default 'unsure' check (damage in ('affected','minor','major','destroyed','inaccessible','unsure')),
  kind text not null default 'home' check (kind in ('home','business','rental','other')),
  tenure text not null default '' check (tenure in ('','own','rent')),
  primary_res boolean,
  insured text not null default '' check (insured in ('','yes','no','unsure')),
  water_in numeric check (water_in is null or water_in between 0 and 240),
  describe text not null default '',
  callback text not null default '',
  photo text not null default '',                      -- one reduced JPEG as a data URL
  incident_name text not null default '',
  exercise boolean not null default false,
  status text not null default 'new' check (status in ('new','reviewed','sent','duplicate','rejected')),
  review_note text not null default '',
  field_ref text not null default '',                  -- the Field report it was sent to, on the device that sent it
  ip_hash text not null default '',
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.public_reports (agency_id, created_at desc) where deleted_at is null;
create index on public.public_reports (agency_id, ip_hash, created_at);
alter table public.public_reports enable row level security;
grant select on public.public_reports to authenticated;
grant update (status, review_note, field_ref, deleted_at) on public.public_reports to authenticated;
create policy "members see" on public.public_reports for select to authenticated using (agency_id in (select private.my_agencies()));
create policy "editors triage" on public.public_reports for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor']))) with check (agency_id in (select private.my_agencies(array['admin','editor'])));

do $$ declare t text; begin
  foreach t in array array['public_intake','public_reports'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp2()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
end $$;

-- Keep phone numbers, email addresses, callback numbers, photos, salts and
-- address hashes out of the audit log.
create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end; ch jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', r -> k)) into ch
    from jsonb_object_keys(r) k where (o -> k) is distinct from (r -> k) and k not in ('updated_at','updated_by');
  else ch := r; end if;
  if tg_table_name = 'people' then ch := ch - 'phone' - 'email'; end if;
  if tg_table_name = 'public_reports' then ch := ch - 'callback' - 'photo' - 'ip_hash' - 'describe' - 'address'; end if;
  if tg_table_name = 'public_intake' then ch := ch - 'salt'; end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (auth.uid(), (select email from auth.users where id = auth.uid()),
          coalesce((r ->> 'agency_id')::uuid, (r ->> 'agency_a')::uuid, (r ->> 'id')::uuid),
          tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), ch);
  return coalesce(new, old);
end $$;

-- What the public form needs to show. Anyone with the link may ask.
create or replace function public.public_intake_info(tok text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.public_intake; ag text;
begin
  select * into i from public.public_intake where token = tok and deleted_at is null;
  if not found then return jsonb_build_object('found', false); end if;
  select name into ag from public.agencies where id = i.agency_id and status = 'active';
  if ag is null then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'agency', ag, 'open', i.open and (i.closes_at is null or i.closes_at > now()),
    'title', i.title, 'message', i.message, 'incident', i.incident_name, 'exercise', i.exercise);
end $$;

create or replace function public.submit_public_report(tok text, r jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.public_intake; fwd text; h text; refc text; n integer; lat double precision; lon double precision; w numeric; pr boolean;
begin
  select * into i from public.public_intake where token = tok and deleted_at is null;
  if not found or not i.open or (i.closes_at is not null and i.closes_at <= now()) then raise exception 'This form is not taking reports right now'; end if;
  if not exists (select 1 from public.agencies where id = i.agency_id and status = 'active') then raise exception 'This form is not taking reports right now'; end if;
  if coalesce(r ->> 'website', '') <> '' then raise exception 'Report not accepted'; end if;   -- hidden field people never see
  if length(r::text) > 700000 then raise exception 'The report is too large. Try a smaller photo.'; end if;
  if length(coalesce(r ->> 'address', '')) > 200 or length(coalesce(r ->> 'describe', '')) > 1000 or length(coalesce(r ->> 'callback', '')) > 40 then raise exception 'One of the answers is too long'; end if;
  if length(coalesce(r ->> 'photo', '')) > 600000 or (coalesce(r ->> 'photo', '') <> '' and left(r ->> 'photo', 23) <> 'data:image/jpeg;base64,') then raise exception 'The photo could not be accepted'; end if;
  lat := nullif(r ->> 'lat', '')::double precision; lon := nullif(r ->> 'lon', '')::double precision;
  if (lat is null) <> (lon is null) then raise exception 'Location is incomplete'; end if;
  if length(trim(coalesce(r ->> 'address', ''))) < 5 and lat is null then raise exception 'Give the address, or share your location'; end if;
  w := nullif(r ->> 'waterIn', '')::numeric;
  pr := case r ->> 'primary' when 'true' then true when 'false' then false else null end;

  -- Rate limits: per sender (salted hash of the forwarded address) and per agency.
  fwd := coalesce(split_part(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1), '');
  h := encode(extensions.digest(i.salt || '|' || trim(fwd), 'sha256'), 'hex');
  select count(*) into n from public.public_reports where agency_id = i.agency_id and ip_hash = h and created_at > now() - interval '1 hour';
  if fwd <> '' and n >= 5 then raise exception 'Too many reports from this connection. Please try again in an hour, or call the number your county gave.'; end if;
  select count(*) into n from public.public_reports where agency_id = i.agency_id and created_at > now() - interval '1 hour';
  if n >= i.per_hour then raise exception 'The form is busy. Please try again later.'; end if;

  refc := upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));
  insert into public.public_reports (agency_id, ref, address, lat, lon, located, damage, kind, tenure, primary_res, insured, water_in, describe, callback, photo, incident_name, exercise, ip_hash)
  values (i.agency_id, refc, trim(coalesce(r ->> 'address', '')), lat, lon,
    case when r ->> 'located' in ('device','address') then r ->> 'located' else '' end,
    case when r ->> 'damage' in ('affected','minor','major','destroyed','inaccessible') then r ->> 'damage' else 'unsure' end,
    case when r ->> 'kind' in ('home','business','rental') then r ->> 'kind' else 'other' end,
    case when r ->> 'tenure' in ('own','rent') then r ->> 'tenure' else '' end, pr,
    case when r ->> 'insured' in ('yes','no','unsure') then r ->> 'insured' else '' end,
    case when w between 0 and 240 then w else null end,
    trim(coalesce(r ->> 'describe', '')), trim(coalesce(r ->> 'callback', '')), coalesce(r ->> 'photo', ''),
    i.incident_name, i.exercise, h);
  return jsonb_build_object('ref', refc);
end $$;
revoke execute on function public.public_intake_info(text) from public;
revoke execute on function public.submit_public_report(text, jsonb) from public;
grant execute on function public.public_intake_info(text) to anon, authenticated;
grant execute on function public.submit_public_report(text, jsonb) to anon, authenticated;

-- New tables get every privilege for anon and authenticated by default.
-- Narrow them: nobody signed out reads these tables directly, and members
-- never see the salt or the sender hash.
revoke all on public.structures, public.public_intake, public.public_reports from anon, authenticated;
grant select on public.structures to authenticated;
grant select (agency_id, token, open, title, message, incident_name, exercise, closes_at, per_hour, created_by, updated_by, created_at, updated_at, deleted_at) on public.public_intake to authenticated;
grant insert (agency_id, token, open, title, message, incident_name, exercise, closes_at, per_hour) on public.public_intake to authenticated;
grant update (token, open, title, message, incident_name, exercise, closes_at, per_hour, deleted_at) on public.public_intake to authenticated;
grant select (id, agency_id, ref, address, lat, lon, located, damage, kind, tenure, primary_res, insured, water_in, describe, callback, photo, incident_name, exercise, status, review_note, field_ref, created_by, updated_by, created_at, updated_at, deleted_at) on public.public_reports to authenticated;
grant update (status, review_note, field_ref, deleted_at) on public.public_reports to authenticated;
