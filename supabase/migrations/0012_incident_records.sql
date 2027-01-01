-- 0012: incident data shared through the server.
--
-- Until now the Incident Log, tasks, resource requests, situation reports and
-- the rest lived only in the browser that made them. This table holds a copy
-- of each of those records for the agency, so every signed-in member and every
-- shared device of the agency sees the same incident, and nothing done on a
-- shared computer is lost when its browser is cleared.
--
--   * One row per record: the collection (col), the record's own id, and the
--     record itself (data). The browser keeps working offline and sends its
--     changes when it can (js/recordsync.js).
--   * The newer record wins, by the record's own time (updatedAt). An old
--     change sent late by a computer that was offline does not overwrite a
--     newer one; the sender gets the newer one back.
--   * Admins and editors change records; viewers read them; partners see
--     none (they see only what the EOC publishes to partners). A shared device
--     works like an editor for its agency and its rows carry the device name
--     and the typed name of the person using it (typed, not verified).
--   * Only incident work syncs (the list below). Resident and patient records
--     (ride requests, transports, fatalities, callers) stay on the device.
--   * Every change is in the audit log: who, which record, and which fields.

create table if not exists public.incident_records (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  col text not null check (col in (
    'incidents','log','periods','org','assignments','requests','reports','sitreps',
    'tasks','tasknotes','taskupdates','messages','meetings','briefings','brieflists','brieftemplates',
    'declarations','activations','eocstatus','eocsignin','lifelines','areas','closures','costlines','ratelabor',
    'snapshots','boards','boardrows','boardtpls','plays','playruns',
    'jicmsgs','jicrumors','jicmedia','jicbriefings')),
  id text not null check (length(id) between 1 and 100),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144),
  incident_id text not null default '',
  exercise boolean not null default false,
  rec_updated_at timestamptz not null,
  deleted_at timestamptz,
  device_name text not null default '' check (length(device_name) <= 60),
  typed_by text not null default '' check (length(typed_by) <= 80),
  created_by uuid, updated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (agency_id, col, id)
);
create index if not exists incident_records_since on public.incident_records (agency_id, updated_at, col, id);
create index if not exists incident_records_incident on public.incident_records (agency_id, incident_id) where incident_id <> '';

alter table public.incident_records enable row level security;
revoke all on public.incident_records from anon, authenticated;
-- Members read their agency's rows directly (this is also what live updates use).
-- Every write goes through the functions below, which apply the newer-wins rule.
grant select on public.incident_records to authenticated;
drop policy if exists "members see" on public.incident_records;
create policy "members see" on public.incident_records for select to authenticated using (
  agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));

-- Audit: who changed which record, and which fields (not the whole record, which the row already holds).
create or replace function private.record_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ch jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into ch from (
      select k from jsonb_object_keys(new.data) k where (old.data -> k) is distinct from (new.data -> k) and k not in ('updatedAt')
      union select k from jsonb_object_keys(old.data) k where not (new.data ? k)) s;
    ch := jsonb_build_object('col', new.col, 'fields', ch, 'deleted', new.deleted_at is not null and old.deleted_at is null);
  else ch := jsonb_build_object('col', coalesce(new.col, old.col)); end if;
  if new.device_name <> '' then ch := ch || jsonb_build_object('device', new.device_name, 'typed_by', new.typed_by, 'typed_not_verified', true); end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), coalesce(new.agency_id, old.agency_id),
          'incident_records', coalesce(new.col, old.col) || ':' || coalesce(new.id, old.id), lower(tg_op), ch);
  return coalesce(new, old);
end $$;
drop trigger if exists audit on public.incident_records;
create trigger audit after insert or update or delete on public.incident_records for each row execute function private.record_audit();

-- Apply a batch of records for one agency. Returns, for each row, whether it was
-- applied and, when the server already holds a newer copy, that copy.
create or replace function private.records_apply(agency uuid, rows jsonb, dev text, typed text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb; c text; i text; d jsonb; t timestamptz; cur public.incident_records; out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(rows) <> 'array' then raise exception 'rows must be a list'; end if;
  if jsonb_array_length(rows) > 300 then raise exception 'Send at most 300 records at a time'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    c := r ->> 'col'; d := r -> 'data'; i := d ->> 'id';
    begin
      t := coalesce((d ->> 'updatedAt')::timestamptz, now());
    exception when others then t := now(); end;
    if t > now() + interval '10 minutes' then t := now(); end if;   -- a device clock far ahead cannot win forever
    select * into cur from public.incident_records x where x.agency_id = agency and x.col = c and x.id = i;
    if found and cur.rec_updated_at > t then
      out := out || jsonb_build_array(jsonb_build_object('col', c, 'id', i, 'applied', false, 'data', cur.data, 'deleted_at', cur.deleted_at));
      continue;
    end if;
    if i is null or length(i) > 100 then
      out := out || jsonb_build_array(jsonb_build_object('col', c, 'id', i, 'applied', false, 'error', 'The record has no id'));
      continue;
    end if;
    d := d || jsonb_build_object('agencyId', agency);
    begin
    insert into public.incident_records as x (agency_id, col, id, data, incident_id, exercise, rec_updated_at, deleted_at, device_name, typed_by, created_by, updated_by)
    values (agency, c, i, d, left(coalesce(d ->> 'incidentId', case when c = 'incidents' then i end, ''), 100), coalesce((d ->> 'exercise')::boolean, false), t,
            (case when d ->> 'deletedAt' is null then null else t end), left(coalesce(dev, ''), 60), left(coalesce(typed, ''), 80), auth.uid(), auth.uid())
    on conflict (agency_id, col, id) do update set data = excluded.data, incident_id = excluded.incident_id, exercise = excluded.exercise,
      rec_updated_at = excluded.rec_updated_at, deleted_at = excluded.deleted_at, device_name = excluded.device_name, typed_by = excluded.typed_by,
      updated_by = auth.uid(), updated_at = now();
    out := out || jsonb_build_array(jsonb_build_object('col', c, 'id', i, 'applied', true));
    exception when others then   -- one bad record (unknown kind, too large) does not stop the rest
      out := out || jsonb_build_array(jsonb_build_object('col', c, 'id', i, 'applied', false, 'error', sqlerrm));
    end;
  end loop;
  return out;
end $$;

-- Rows changed after a point, in order, a page at a time.
create or replace function private.records_since(agency uuid, since timestamptz, after_col text, after_id text, lim integer)
returns table (col text, id text, data jsonb, deleted_at timestamptz, updated_at timestamptz, device_name text, typed_by text)
language sql stable security definer set search_path = '' as $$
  select x.col, x.id, x.data, x.deleted_at, x.updated_at, x.device_name, x.typed_by from public.incident_records x
  where x.agency_id = agency and (x.updated_at, x.col, x.id) > (coalesce(since, '-infinity'::timestamptz), coalesce(after_col, ''), coalesce(after_id, ''))
  order by x.updated_at, x.col, x.id limit least(greatest(coalesce(lim, 500), 1), 1000);
$$;

-- Signed in: send changes (admins and editors).
create or replace function public.records_push(agency uuid, rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (agency in (select private.my_agencies(array['admin','editor'])) or private.is_platform_admin()) then
    raise exception 'Only admins and editors of this agency can change its incident records';
  end if;
  return private.records_apply(agency, rows, '', '');
end $$;
-- Signed in: read changes (any member but partners).
create or replace function public.records_pull(agency uuid, since timestamptz default null, after_col text default '', after_id text default '', lim integer default 500)
returns table (col text, id text, data jsonb, deleted_at timestamptz, updated_at timestamptz, device_name text, typed_by text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (agency in (select private.my_agencies()) or private.is_platform_admin()) then raise exception 'Not a member of this agency'; end if;
  return query select * from private.records_since(agency, since, after_col, after_id, lim);
end $$;

-- Shared device: the token stands for the agency. Rows carry the device name and the typed name.
create or replace function public.shared_device_records_push(token text, typed_name text, rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d private.shared_devices;
begin
  select * into d from private.shared_devices s where s.token_hash = private.token_hash(token) and s.revoked_at is null;
  if not found or not exists (select 1 from public.agencies a where a.id = d.agency_id and a.status = 'active') then
    raise exception 'This device is no longer shared';
  end if;
  update private.shared_devices s set last_seen_at = now() where s.id = d.id;
  return private.records_apply(d.agency_id, rows, d.name, btrim(coalesce(typed_name, '')));
end $$;
create or replace function public.shared_device_records_pull(token text, since timestamptz default null, after_col text default '', after_id text default '', lim integer default 500)
returns table (col text, id text, data jsonb, deleted_at timestamptz, updated_at timestamptz, device_name text, typed_by text)
language plpgsql volatile security definer set search_path = '' as $$
declare d private.shared_devices;
begin
  select * into d from private.shared_devices s where s.token_hash = private.token_hash(token) and s.revoked_at is null;
  if not found or not exists (select 1 from public.agencies a where a.id = d.agency_id and a.status = 'active') then
    raise exception 'This device is no longer shared';
  end if;
  return query select * from private.records_since(d.agency_id, since, after_col, after_id, lim);
end $$;

revoke all on function private.records_apply(uuid, jsonb, text, text), private.records_since(uuid, timestamptz, text, text, integer), private.record_audit() from public, anon, authenticated;
revoke all on function public.records_push(uuid, jsonb), public.records_pull(uuid, timestamptz, text, text, integer),
  public.shared_device_records_push(text, text, jsonb), public.shared_device_records_pull(text, timestamptz, text, text, integer) from public, anon;
grant execute on function public.records_push(uuid, jsonb), public.records_pull(uuid, timestamptz, text, text, integer) to authenticated;
grant execute on function public.shared_device_records_push(text, text, jsonb), public.shared_device_records_pull(text, timestamptz, text, text, integer) to anon, authenticated;

-- Live updates for signed-in members (row rules still apply).
do $$ begin
  alter publication supabase_realtime add table public.incident_records;
exception when duplicate_object then null; end $$;
