-- Tests for 0010_wildland_readiness.sql. Run the whole file as one script in
-- the SQL editor (or psql). It makes test accounts, a county fire marshal's
-- office agency (C), a portal department agency (P, linked to C by an active
-- agreement) and an unrelated agency (X), checks what each can see and do,
-- lists every check, and RAISES with the failed ones named if any check
-- fails. Everything happens inside one transaction that ends in ROLLBACK.
-- Department names are placeholders.
begin;
create temp table r (n serial, t text, ok boolean) on commit drop;
create temp table tok (who text primary key, t text) on commit drop;
grant all on r, tok to authenticated, anon, service_role; grant usage on sequence r_n_seq to authenticated, anon, service_role;

create function pg_temp.raises(q text, pat text default '') returns boolean language plpgsql as $$
begin execute q; return false;
exception when others then
  if pat <> '' and sqlerrm !~* pat then raise notice 'raised, but with: %', sqlerrm; return false; end if;
  return true;
end $$;
grant execute on function pg_temp.raises(text, text) to authenticated, anon, service_role;

-- ── accounts, agencies, memberships, the agreement (as the owner) ───────
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', email, '', now(), now(), now()
from (values ('10000000-0000-0000-0000-0000000000d1', 't10-dev@test.invalid'),
             ('10000000-0000-0000-0000-0000000000c1', 't10-c-admin@test.invalid'),
             ('10000000-0000-0000-0000-0000000000c2', 't10-c-editor@test.invalid'),
             ('10000000-0000-0000-0000-0000000000c3', 't10-c-viewer@test.invalid'),
             ('10000000-0000-0000-0000-0000000000a1', 't10-p-admin@test.invalid'),
             ('10000000-0000-0000-0000-0000000000f1', 't10-x-admin@test.invalid')) x(id, email);
insert into private.platform_admins (user_id) values ('10000000-0000-0000-0000-0000000000d1');
insert into public.agencies (id, name, kind, county) values
  ('1c000000-0000-0000-0000-00000000000c', 'T10 County FMO', 'em', 'Test'),
  ('1a000000-0000-0000-0000-00000000000a', 'T10 [Department] VFD', 'fire', 'Test'),
  ('1f000000-0000-0000-0000-00000000000f', 'T10 Unrelated Agency', 'fire', 'Test');
insert into public.memberships (agency_id, user_id, role, status) values
  ('1c000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-0000000000c1', 'admin', 'active'),
  ('1c000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-0000000000c2', 'editor', 'active'),
  ('1c000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-0000000000c3', 'viewer', 'active'),
  ('1a000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-0000000000a1', 'admin', 'active'),
  ('1f000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-0000000000f1', 'admin', 'active');
insert into public.agreements (id, agency_a, agency_b, text_version, text_sha256, status)
select '1e000000-0000-0000-0000-0000000000e1', '1c000000-0000-0000-0000-00000000000c', '1a000000-0000-0000-0000-00000000000a', version, sha256, 'active'
from public.agreement_texts where version = '1';

set local role authenticated;

-- ── the county sets up departments ──────────────────────────────────────
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal1"}';
insert into public.wf_departments (id, agency_id, name, kind, roster) values
  ('1d000000-0000-0000-0000-000000000001', '1c000000-0000-0000-0000-00000000000c', '[Department A] VFD', 'volunteer', '[{"unit":"Brush 1","kind":"brush","type":"Type 6"},{"unit":"Engine 1","kind":"engine","type":"Type 1"}]'),
  ('1d000000-0000-0000-0000-000000000002', '1c000000-0000-0000-0000-00000000000c', '[Department B] VFD', 'volunteer', '[{"unit":"Tender 2","kind":"tender","type":"Tactical Type 2"}]');
insert into r(t,ok) select 'county editor adds departments', (select count(*) from public.wf_departments where agency_id = '1c000000-0000-0000-0000-00000000000c') = 2;
insert into r(t,ok) select 'county editor cannot link a department to an agency with no agreement',
  pg_temp.raises($q$insert into public.wf_departments (agency_id, name, linked_agency_id) values ('1c000000-0000-0000-0000-00000000000c', 'x', '1f000000-0000-0000-0000-00000000000f')$q$, 'row-level security');
insert into public.wf_departments (id, agency_id, name, kind, linked_agency_id) values
  ('1d000000-0000-0000-0000-000000000003', '1c000000-0000-0000-0000-00000000000c', '[Department P] VFD', 'combination', '1a000000-0000-0000-0000-00000000000a');
insert into r(t,ok) select 'county editor links a portal department that has an agreement', exists (select 1 from public.wf_departments where id = '1d000000-0000-0000-0000-000000000003');
insert into r(t,ok) select 'county editor cannot set the link hash directly',
  pg_temp.raises($q$update public.wf_departments set token_hash = 'x' where id = '1d000000-0000-0000-0000-000000000001'$q$, 'permission denied');
insert into r(t,ok) select 'county editor cannot read the link hash', pg_temp.raises($q$select token_hash from public.wf_departments$q$, 'permission denied');
insert into tok select 'a', public.wf_rotate_link('1d000000-0000-0000-0000-000000000001') ->> 'token';
insert into tok select 'b', public.wf_rotate_link('1d000000-0000-0000-0000-000000000002') ->> 'token';
insert into r(t,ok) select 'link key is 43 url-safe characters', (select bool_and(t ~ '^[A-Za-z0-9_-]{43}$') from tok);
reset role;
insert into r(t,ok) select 'only the hash of the key is stored',
  (select count(*) from public.wf_departments d join tok on d.token_hash = encode(extensions.digest(tok.t, 'sha256'), 'hex')) = 2
  and not exists (select 1 from public.wf_departments d join tok on d.token_hash = tok.t);
insert into r(t,ok) select 'no key hash in the audit log', not exists (select 1 from public.audit_log where tbl = 'wf_departments' and (changes ? 'token_hash' or changes::text like '%' || (select token_hash from public.wf_departments where id = '1d000000-0000-0000-0000-000000000001') || '%'));
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c3","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'county viewer cannot make a link', pg_temp.raises($q$select public.wf_rotate_link('1d000000-0000-0000-0000-000000000001')$q$, 'No such department');
insert into r(t,ok) select 'county viewer sees the departments', (select count(*) from public.wf_departments) = 3;

-- ── no login: anon has the two functions and nothing else ──────────────
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into r(t,ok) select 'anon cannot read any wildland table',
  pg_temp.raises('select 1 from public.wf_departments') and pg_temp.raises('select 1 from public.wf_daily_status')
  and pg_temp.raises('select 1 from public.wf_morning') and pg_temp.raises('select 1 from public.wf_settings');
insert into r(t,ok) select 'anon cannot insert a status directly',
  pg_temp.raises($q$insert into public.wf_daily_status (department_id, units) values ('1d000000-0000-0000-0000-000000000001', '[]')$q$);
insert into r(t,ok) select 'anon cannot make a link', pg_temp.raises($q$select public.wf_rotate_link('1d000000-0000-0000-0000-000000000001')$q$);
insert into r(t,ok) select 'key A returns department A only',
  (select x ->> 'state' = 'valid' and x ->> 'department' = '[Department A] VFD' and x ->> 'county' = 'T10 County FMO'
     and jsonb_array_length(x -> 'roster') = 2 and x::text not like '%Department B%' and x::text not like '%Department P%' and x::text not like '%Tender 2%'
     and x -> 'today' = 'null'::jsonb and x ->> 'day' is not null
   from (select public.wf_checkin_info((select t from tok where who = 'a')) x) s);
insert into r(t,ok) select 'a wrong key says only unknown', public.wf_checkin_info('not-a-real-key-not-a-real-key-xxxxxxxxxxx') = '{"state":"unknown"}'::jsonb;
insert into r(t,ok) select 'a short key says only unknown', public.wf_checkin_info('short') = '{"state":"unknown"}'::jsonb;
insert into r(t,ok) select 'a wrong key cannot submit',
  pg_temp.raises($q$select public.wf_submit_checkin('not-a-real-key-not-a-real-key-xxxxxxxxxxx', '{"name":"Tester","units":[]}')$q$, 'not working');
insert into r(t,ok) select 'submit without a typed name is refused',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a'), '{"units":[]}')$q$, 'Type your name');
insert into r(t,ok) select 'submit with a bad unit status is refused',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Tester","units":[{"unit":"Brush 1","status":"maybe"}]}')$q$, 'Unknown unit status');
insert into r(t,ok) select 'submit with a bad time is refused',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Tester","available_until":"6pm"}')$q$, 'time like');
insert into r(t,ok) select 'the hidden field stops a robot',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Tester","website":"x"}')$q$, 'not accepted');
insert into r(t,ok) select 'submit with a good key writes',
  (public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Typed Name","available_until":"1800","note":"two on shift",
     "units":[{"unit":"Brush 1","kind":"brush","type":"Type 6","status":"in_service"},{"unit":"Engine 1","kind":"engine","type":"Type 1","status":"out_of_service","reason":"pump repair"},
              {"unit":"UTV 1","kind":"utv","status":"in_service","added":true}],
     "staffing":{"available":4,"quals":{"FFT2":3,"ENGB":1}}}') ->> 'ok')::boolean;
insert into r(t,ok) select 'what was sent shows on the link page today',
  (select x -> 'today' ->> 'available_until' = '18:00' and (x -> 'today' -> 'staffing' ->> 'available')::int = 4 and jsonb_array_length(x -> 'today' -> 'units') = 3
   from (select public.wf_checkin_info((select t from tok where who = 'a')) x) s);
insert into r(t,ok) select 'an added unit joins the saved list', jsonb_array_length(public.wf_checkin_info((select t from tok where who = 'a')) -> 'roster') = 3;
reset role;
insert into r(t,ok) select 'submit writes exactly one row, marked link, with the typed name and the reason',
  (select count(*) = 1 and bool_and(source = 'link' and submitted_name = 'Typed Name' and available_until = '18:00'::time
     and units -> 1 ->> 'reason' = 'pump repair' and units -> 0 ->> 'reason' = '' and created_by is null and day = private.wf_today(agency_id))
   from public.wf_daily_status where department_id = '1d000000-0000-0000-0000-000000000001');
insert into r(t,ok) select 'the status row belongs to the county agency', (select agency_id from public.wf_daily_status where department_id = '1d000000-0000-0000-0000-000000000001' limit 1) = '1c000000-0000-0000-0000-00000000000c';
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Typed Name","units":[{"unit":"Brush 1","status":"committed"}]}');
reset role;
insert into r(t,ok) select 'sending again the same day keeps the history (two rows, newest is committed)',
  (select count(*) from public.wf_daily_status where department_id = '1d000000-0000-0000-0000-000000000001') = 2
  and (select units -> 0 ->> 'status' from public.wf_daily_status where department_id = '1d000000-0000-0000-0000-000000000001' order by submitted_at desc, created_at desc limit 1) = 'committed';

-- ── rotate and turn off ─────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}';
insert into tok select 'a2', public.wf_rotate_link('1d000000-0000-0000-0000-000000000001') ->> 'token';
select public.wf_disable_link('1d000000-0000-0000-0000-000000000002');
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into r(t,ok) select 'after a rotate the old key is refused',
  public.wf_checkin_info((select t from tok where who = 'a')) = '{"state":"unknown"}'::jsonb
  and pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a'), '{"name":"Typed Name"}')$q$, 'not working');
insert into r(t,ok) select 'after a rotate the new key works', public.wf_checkin_info((select t from tok where who = 'a2')) ->> 'state' = 'valid';
insert into r(t,ok) select 'a turned-off link says off and cannot submit',
  public.wf_checkin_info((select t from tok where who = 'b')) = '{"state":"off"}'::jsonb
  and pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'b'), '{"name":"Typed Name"}')$q$, 'not working');

-- ── rate limit: 12 an hour per department ──────────────────────────────
do $$ declare k int; begin
  for k in 1..10 loop perform public.wf_submit_checkin((select t from tok where who = 'a2'), '{"name":"Typed Name"}'); end loop;
end $$;
insert into r(t,ok) select 'per department: 12 an hour, the 13th refused',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a2'), '{"name":"Typed Name"}')$q$, '12 times in the last hour');
set local request.headers = '{"x-forwarded-for":"203.0.113.9"}';
reset role;
delete from private.wf_checkin_events;
insert into private.wf_checkin_events (department_id, ip_hash)
select '1d000000-0000-0000-0000-000000000009', private.token_hash('wf|203.0.113.9') from generate_series(1, 30);
set local role anon;
insert into r(t,ok) select 'per address: 30 an hour, then refused',
  pg_temp.raises($q$select public.wf_submit_checkin((select t from tok where who = 'a2'), '{"name":"Typed Name"}')$q$, 'from this connection');
set local request.headers = '{}';

-- ── who sees what ───────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c3","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'county viewer sees every status of its departments', (select count(*) from public.wf_daily_status) = 12;
insert into r(t,ok) select 'county viewer cannot post a status', pg_temp.raises($q$insert into public.wf_daily_status (department_id, units) values ('1d000000-0000-0000-0000-000000000001', '[]')$q$, 'row-level security');
insert into r(t,ok) select 'nobody signed in reads the address hash', pg_temp.raises('select ip_hash from public.wf_daily_status', 'permission denied');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal1"}';
insert into public.wf_daily_status (department_id, units, submitted_name, note) values
  ('1d000000-0000-0000-0000-000000000002', '[{"unit":"Tender 2","status":"in_service"}]', 'Typed Name', 'called in');
insert into r(t,ok) select 'county editor enters a called-in status, marked fmo',
  (select source = 'fmo' and agency_id = '1c000000-0000-0000-0000-00000000000c' and day = private.wf_today(agency_id) from public.wf_daily_status where department_id = '1d000000-0000-0000-0000-000000000002');
insert into r(t,ok) select 'a sent status cannot be rewritten',
  pg_temp.raises($q$update public.wf_daily_status set note = 'changed' where department_id = '1d000000-0000-0000-0000-000000000002'$q$, 'permission denied|cannot be changed');
insert into r(t,ok) select 'county editor can remove a status (soft delete)',
  pg_temp.raises($q$update public.wf_daily_status set deleted_at = now() where department_id = '1d000000-0000-0000-0000-000000000002'$q$) = false;
insert into public.wf_morning (agency_id, day, category, checklist, updated_by_name) values ('1c000000-0000-0000-0000-00000000000c', current_date, 'Proactive Response', '{"equip":{"state":"done"}}', 'Typed Name');
insert into public.wf_settings (agency_id, par_minutes) values ('1c000000-0000-0000-0000-00000000000c', 20);
insert into r(t,ok) select 'county editor saves the morning record and settings',
  exists (select 1 from public.wf_morning where agency_id = '1c000000-0000-0000-0000-00000000000c') and (select par_minutes from public.wf_settings) = 20;
insert into r(t,ok) select 'a bad time zone is refused', pg_temp.raises($q$update public.wf_settings set tz = 'Not/A_Zone'$q$, 'check');

-- The portal department's admin: its own department only, read and post.
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'portal member sees only its own department',
  (select count(*) from public.wf_departments) = 1 and (select name from public.wf_departments) = '[Department P] VFD';
insert into r(t,ok) select 'portal member sees no other department status', (select count(*) from public.wf_daily_status) = 0;
insert into public.wf_daily_status (department_id, units, staffing, submitted_name) values
  ('1d000000-0000-0000-0000-000000000003', '[{"unit":"Brush 3","status":"in_service"}]', '{"available":2}', 'Typed Name');
insert into r(t,ok) select 'portal member posts its own status, marked portal, owned by the county',
  (select source = 'portal' and agency_id = '1c000000-0000-0000-0000-00000000000c' from public.wf_daily_status);
insert into r(t,ok) select 'portal member cannot post for another department',
  pg_temp.raises($q$insert into public.wf_daily_status (department_id, units) values ('1d000000-0000-0000-0000-000000000001', '[]')$q$);
insert into r(t,ok) select 'portal member cannot make a link for its department',
  pg_temp.raises($q$select public.wf_rotate_link('1d000000-0000-0000-0000-000000000003')$q$, 'No such department');
update public.wf_departments set name = 'changed by portal' where id = '1d000000-0000-0000-0000-000000000003';
insert into r(t,ok) select 'a portal update changes nothing', (select name from public.wf_departments) = '[Department P] VFD';
insert into r(t,ok) select 'portal member reads the county qualification settings, not the morning record',
  (select count(*) from public.wf_settings) = 1 and (select count(*) from public.wf_morning) = 0;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000c3","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'the county sees the portal department status', exists (select 1 from public.wf_daily_status where source = 'portal');

-- An unrelated agency sees nothing.
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000f1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'unrelated agency sees nothing',
  (select count(*) from public.wf_departments) = 0 and (select count(*) from public.wf_daily_status) = 0
  and (select count(*) from public.wf_morning) = 0 and (select count(*) from public.wf_settings) = 0;
insert into r(t,ok) select 'unrelated agency cannot add a department to the county',
  pg_temp.raises($q$insert into public.wf_departments (agency_id, name) values ('1c000000-0000-0000-0000-00000000000c', 'x')$q$, 'row-level security');
insert into r(t,ok) select 'unrelated agency cannot make a link', pg_temp.raises($q$select public.wf_rotate_link('1d000000-0000-0000-0000-000000000001')$q$, 'No such department');

-- When the agreement ends, the portal department loses access.
reset role;
update public.agreements set status = 'revoked' where id = '1e000000-0000-0000-0000-0000000000e1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'agreement ended: the portal member sees nothing and cannot post',
  (select count(*) from public.wf_departments) = 0 and (select count(*) from public.wf_daily_status) = 0
  and pg_temp.raises($q$insert into public.wf_daily_status (department_id, units) values ('1d000000-0000-0000-0000-000000000003', '[]')$q$);

-- The developer: nothing without MFA, everything with it.
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'developer with aal1 sees nothing', (select count(*) from public.wf_departments) = 0 and (select count(*) from public.wf_daily_status) = 0;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'developer with aal2 sees all',
  (select count(*) from public.wf_departments) = 3 and (select count(*) from public.wf_daily_status) >= 14
  and (select count(*) from public.wf_morning) = 1 and (select count(*) from public.wf_settings) = 1;

-- ── grants ──────────────────────────────────────────────────────────────
reset role;
insert into r(t,ok) select 'anon: the two check-in functions only',
  has_function_privilege('anon', 'public.wf_checkin_info(text)', 'execute')
  and has_function_privilege('anon', 'public.wf_submit_checkin(text, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.wf_rotate_link(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.wf_disable_link(uuid)', 'execute')
  and not has_table_privilege('anon', 'public.wf_departments', 'select')
  and not has_table_privilege('anon', 'public.wf_daily_status', 'select')
  and not has_table_privilege('anon', 'public.wf_daily_status', 'insert')
  and not has_column_privilege('authenticated', 'public.wf_departments', 'token_hash', 'select')
  and not has_column_privilege('authenticated', 'public.wf_daily_status', 'ip_hash', 'select')
  and not has_column_privilege('authenticated', 'public.wf_daily_status', 'source', 'insert');

select n, t, ok from r order by n;
do $$ begin
  if exists (select 1 from r where not ok) then
    raise exception '0010 wildland test FAILED: %', (select string_agg(n || '. ' || t, '; ' order by n) from r where not ok);
  end if;
  raise notice '0010 wildland test: all % checks passed', (select count(*) from r);
end $$;
rollback;
