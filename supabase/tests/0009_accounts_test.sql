-- Tests for 0009_accounts.sql. Run the whole file as one script in the SQL
-- editor (or psql). It makes test accounts and agencies, checks what each can
-- see and do, lists every check, and RAISES with the failed ones named if any
-- check fails. Everything happens inside one transaction that ends in
-- ROLLBACK, so nothing is left behind either way.
begin;
create temp table r (n serial, t text, ok boolean) on commit drop;
create temp table tok (who text primary key, t text) on commit drop;
grant all on r, tok to authenticated, anon, service_role; grant usage on sequence r_n_seq to authenticated, anon, service_role;

-- raises(sql, pattern): true when the statement fails with a message matching pattern.
create function pg_temp.raises(q text, pat text default '') returns boolean language plpgsql as $$
begin execute q; return false;
exception when others then
  if pat <> '' and sqlerrm !~* pat then raise notice 'raised, but with: %', sqlerrm; return false; end if;
  return true;
end $$;
grant execute on function pg_temp.raises(text, text) to authenticated, anon, service_role;

-- ── accounts (test-only passwords; rolled back) ─────────────────────────
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', email,
       extensions.crypt('Test-only-9f3k2!', extensions.gen_salt('bf')), now(), now(), now()
from (values ('09000000-0000-0000-0000-0000000000d1', 't9-dev@test.invalid'),
             ('09000000-0000-0000-0000-0000000000a1', 't9-a-admin@test.invalid'),
             ('09000000-0000-0000-0000-0000000000a2', 't9-a-editor@test.invalid'),
             ('09000000-0000-0000-0000-0000000000b1', 't9-b-admin@test.invalid'),
             ('09000000-0000-0000-0000-0000000000e1', 't9-newbie@test.invalid'),
             ('09000000-0000-0000-0000-0000000000f1', 't9-wrong@test.invalid'),
             ('09000000-0000-0000-0000-0000000000f2', 't9-nobody@test.invalid')) x(id, email);
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email), 'email', now(), now(), now()
from auth.users u where u.email like 't9-%@test.invalid';
insert into private.platform_admins (user_id) values ('09000000-0000-0000-0000-0000000000d1');

set local role authenticated;

-- ── developer: MFA required ─────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'developer with aal1: cannot create an agency',
  pg_temp.raises($q$insert into public.agencies (id, name, county) values ('0a000000-0000-0000-0000-00000000000a', 'T9 Alpha FD', 'Test')$q$, 'row-level security');
insert into r(t,ok) select 'developer with aal1: console calls refused', pg_temp.raises('select * from public.dev_agencies()', 'MFA');
insert into r(t,ok) select 'developer with aal1: my_access says developer but not ready',
  (public.my_access() ->> 'developer')::boolean and not (public.my_access() ->> 'developer_ready')::boolean;

set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into public.agencies (id, name, kind, county, state) values
  ('0a000000-0000-0000-0000-00000000000a', 'T9 Alpha FD', 'fire', 'Test', 'TX'),
  ('0b000000-0000-0000-0000-00000000000b', 'T9 Bravo OEM', 'em', 'Test', 'TX');
insert into r(t,ok) select 'developer with aal2: creates agencies', (select count(*) from public.agencies where name like 'T9 %') = 2;
insert into r(t,ok) select 'developer with aal2: console lists them', (select count(*) from public.dev_agencies() where name like 'T9 %') = 2;
insert into tok select 'a-admin', public.create_invite('0a000000-0000-0000-0000-00000000000a', 'T9-A-Admin@test.invalid', 'admin', 'Alex Admin') ->> 'token';
insert into tok select 'b-admin', public.create_invite('0b000000-0000-0000-0000-00000000000b', 't9-b-admin@test.invalid', 'admin') ->> 'token';
insert into r(t,ok) select 'token is 43 url-safe characters', (select bool_and(t ~ '^[A-Za-z0-9_-]{43}$') from tok);
insert into r(t,ok) select 'only the hash is stored',
  not exists (select 1 from public.invites i join tok on i.token_hash = tok.t)
  and (select count(*) from public.invites i join tok on i.token_hash = encode(extensions.digest(tok.t, 'sha256'), 'hex')) = 2;
insert into r(t,ok) select 'no token hash in the audit log', not exists (select 1 from public.audit_log where tbl = 'invites' and changes ? 'token_hash');

-- ── invite info: anyone with the link, nothing more ─────────────────────
set local role anon;
insert into r(t,ok) select 'anon: invite_info for a valid link',
  (select x ->> 'state' = 'valid' and x ->> 'agency_name' = 'T9 Alpha FD' and x ->> 'role' = 'admin' and x ->> 'email_masked' = 't***@t***.invalid'
     and (select count(*) from jsonb_object_keys(x)) = 4
   from (select public.invite_info((select t from tok where who = 'a-admin')) x) s);
insert into r(t,ok) select 'anon: unknown token says only unknown', public.invite_info('nope-nope-nope-nope-nope-nope') = '{"state":"unknown"}'::jsonb;
insert into r(t,ok) select 'anon: cannot accept, invite, or read tables',
  pg_temp.raises($q$select public.accept_invite('x')$q$) and pg_temp.raises($q$select public.create_invite('0a000000-0000-0000-0000-00000000000a', 'z@test.invalid')$q$)
  and pg_temp.raises('select 1 from public.invites') and pg_temp.raises('select public.my_access()');
set local role authenticated;

-- ── accept: single use, right email ─────────────────────────────────────
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'A admin accepts (email matched without case)', public.accept_invite((select t from tok where who = 'a-admin')) = '0a000000-0000-0000-0000-00000000000a';
insert into r(t,ok) select 'the same link cannot be used twice', pg_temp.raises($q$select public.accept_invite((select t from tok where who = 'a-admin'))$q$, 'already used');
insert into r(t,ok) select 'invite_info now says used', public.invite_info((select t from tok where who = 'a-admin')) ->> 'state' = 'used';
insert into r(t,ok) select 'A admin has an active admin membership', (select role = 'admin' and status = 'active' from public.memberships where user_id = auth.uid() and agency_id = '0a000000-0000-0000-0000-00000000000a');
insert into r(t,ok) select 'my_access lists the new membership', (public.my_access() -> 'memberships' -> 0 ->> 'role') = 'admin';

set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}';
select public.accept_invite((select t from tok where who = 'b-admin'));

-- A admin invites: editor, newbie (for the wrong-email check), an expired one, a revoked one.
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into tok select 'a-editor', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-a-editor@test.invalid', 'editor') ->> 'token';
insert into tok select 'newbie', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-newbie@test.invalid', 'viewer') ->> 'token';
insert into tok select 'expired', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-nobody@test.invalid', 'viewer') ->> 'token';
insert into tok select 'revoked', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-wrong@test.invalid', 'viewer') ->> 'token';
select public.revoke_invite((select id from public.invites where token_hash = encode(extensions.digest((select t from tok where who = 'revoked'), 'sha256'), 'hex')));
insert into r(t,ok) select 'admin cannot invite to another agency', pg_temp.raises($q$select public.create_invite('0b000000-0000-0000-0000-00000000000b', 'q@test.invalid', 'viewer')$q$, 'Only an admin');
insert into r(t,ok) select 'admin cannot make an any-email invite', pg_temp.raises($q$select public.create_invite('0a000000-0000-0000-0000-00000000000a', 'q@test.invalid', 'viewer', '', true)$q$, 'developer');
insert into r(t,ok) select 'admin can invite another admin', pg_temp.raises($q$select public.create_invite('0a000000-0000-0000-0000-00000000000a', 'q2@test.invalid', 'admin')$q$) = false;
insert into r(t,ok) select 'the old email-only insert is closed',
  pg_temp.raises($q$insert into public.invites (agency_id, email, role, invited_by) values ('0a000000-0000-0000-0000-00000000000a', 'old@test.invalid', 'viewer', auth.uid())$q$);
reset role;
update public.invites set expires_at = now() - interval '1 minute' where token_hash = encode(extensions.digest((select t from tok where who = 'expired'), 'sha256'), 'hex');
set local role authenticated;

set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000f1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'wrong email refused', pg_temp.raises($q$select public.accept_invite((select t from tok where who = 'newbie'))$q$, 'This invite is for');
insert into r(t,ok) select 'revoked link refused', pg_temp.raises($q$select public.accept_invite((select t from tok where who = 'revoked'))$q$, 'revoked');
insert into r(t,ok) select 'no invite, no membership: my_access lists none', jsonb_array_length(public.my_access() -> 'memberships') = 0;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000f2","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'expired link refused', pg_temp.raises($q$select public.accept_invite((select t from tok where who = 'expired'))$q$, 'expired');
insert into r(t,ok) select 'invite_info says expired', public.invite_info((select t from tok where who = 'expired')) ->> 'state' = 'expired';
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000e1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'the right email accepts after a wrong try', public.accept_invite((select t from tok where who = 'newbie')) is not null;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a2","role":"authenticated","aal":"aal1"}';
select public.accept_invite((select t from tok where who = 'a-editor'));
insert into r(t,ok) select 'editor cannot invite', pg_temp.raises($q$select public.create_invite('0a000000-0000-0000-0000-00000000000a', 'q3@test.invalid', 'viewer')$q$, 'Only an admin');

-- ── data stays inside each agency ───────────────────────────────────────
insert into public.resources (agency_id, kind, name) values ('0a000000-0000-0000-0000-00000000000a', 'apparatus', 'T9 Engine 1');
insert into public.people (agency_id, name) values ('0a000000-0000-0000-0000-00000000000a', 'T9 Pat');
insert into public.facilities (agency_id, name, lat, lon) values ('0a000000-0000-0000-0000-00000000000a', 'T9 School', 32, -96);
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}';
insert into public.resources (agency_id, kind, name) values ('0b000000-0000-0000-0000-00000000000b', 'apparatus', 'T9 Tender 2');
insert into r(t,ok) select 'B cannot read A resources, people or facilities',
  (select count(*) from public.resources where agency_id = '0a000000-0000-0000-0000-00000000000a') = 0
  and (select count(*) from public.people where agency_id = '0a000000-0000-0000-0000-00000000000a') = 0
  and (select count(*) from public.facilities where agency_id = '0a000000-0000-0000-0000-00000000000a') = 0;
insert into r(t,ok) select 'B cannot write into A', pg_temp.raises($q$insert into public.resources (agency_id, kind, name) values ('0a000000-0000-0000-0000-00000000000a', 'apparatus', 'x')$q$);
insert into r(t,ok) select 'B cannot read A audit or invites',
  (select count(*) from public.audit_log where agency_id = '0a000000-0000-0000-0000-00000000000a') = 0
  and (select count(*) from public.invites where agency_id = '0a000000-0000-0000-0000-00000000000a') = 0;
insert into r(t,ok) select 'B admin cannot use the console', pg_temp.raises('select * from public.dev_agencies()', 'Developer access only');
create temp table g on commit drop as select public.propose_agreement('0b000000-0000-0000-0000-00000000000b', '0a000000-0000-0000-0000-00000000000a', '1', 'Blair Test', 'Coordinator', (select sha256 from public.agreement_texts where version = '1')) id;
grant all on g to authenticated;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
select public.act_on_agreement((select id from g), 'sign', 'Alex Admin', 'Chief', (select sha256 from public.agreement_texts where version = '1'));
insert into r(t,ok) select 'with an agreement A sees B resources', (select count(*) from public.resources where agency_id = '0b000000-0000-0000-0000-00000000000b') = 1;

-- ── role merge: an invite never lowers ──────────────────────────────────
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into tok select 'a-admin-viewer', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-a-admin@test.invalid', 'viewer') ->> 'token';
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
select public.accept_invite((select t from tok where who = 'a-admin-viewer'));
insert into r(t,ok) select 'a viewer invite keeps an admin an admin', (select role from public.memberships where user_id = auth.uid() and agency_id = '0a000000-0000-0000-0000-00000000000a') = 'admin';

-- ── the developer sees and changes everything, and it is logged ────────
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'developer with aal1 reads no agency rows',
  (select count(*) from public.resources where name like 'T9 %') = 0 and (select count(*) from public.people where name like 'T9 %') = 0;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'developer with aal2 reads both agencies',
  (select count(*) from public.resources where name like 'T9 %') = 2 and (select count(*) from public.people where name like 'T9 %') = 1
  and (select count(*) from public.facilities where name like 'T9 %') = 1;
update public.resources set notes = 'checked by the developer' where name = 'T9 Engine 1';
insert into r(t,ok) select 'developer with aal2 changes an agency row', (select notes from public.resources where name = 'T9 Engine 1') = 'checked by the developer';
select public.open_agency('0a000000-0000-0000-0000-00000000000a');
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'A admin reads the developer change, marked as developer',
  exists (select 1 from public.audit_log where agency_id = '0a000000-0000-0000-0000-00000000000a' and tbl = 'resources' and action = 'update' and as_developer and user_email = 't9-dev@test.invalid');
insert into r(t,ok) select 'A admin reads the developer opening the agency',
  exists (select 1 from public.audit_log where agency_id = '0a000000-0000-0000-0000-00000000000a' and action = 'open' and as_developer);
insert into r(t,ok) select 'member changes are not marked as developer',
  not exists (select 1 from public.audit_log where agency_id = '0a000000-0000-0000-0000-00000000000a' and tbl = 'resources' and action = 'insert' and as_developer);

-- ── last admin protected ────────────────────────────────────────────────
-- A has one active admin (a1). It cannot demote or remove itself, nor can the developer.
insert into r(t,ok) select 'last admin cannot demote self',
  pg_temp.raises($q$update public.memberships set role = 'editor' where user_id = auth.uid() and agency_id = '0a000000-0000-0000-0000-00000000000a'$q$, 'last active admin');
insert into r(t,ok) select 'last admin cannot remove self',
  pg_temp.raises($q$update public.memberships set status = 'removed' where user_id = auth.uid() and agency_id = '0a000000-0000-0000-0000-00000000000a'$q$, 'last active admin');
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'developer cannot remove the last admin either',
  pg_temp.raises($q$update public.memberships set status = 'removed' where user_id = '09000000-0000-0000-0000-0000000000a1' and agency_id = '0a000000-0000-0000-0000-00000000000a'$q$, 'last active admin');
update public.memberships set role = 'admin' where user_id = '09000000-0000-0000-0000-0000000000a2' and agency_id = '0a000000-0000-0000-0000-00000000000a';
insert into r(t,ok) select 'with a second admin, the first can step down',
  pg_temp.raises($q$update public.memberships set role = 'editor' where user_id = '09000000-0000-0000-0000-0000000000a1' and agency_id = '0a000000-0000-0000-0000-00000000000a'$q$) = false;
update public.memberships set role = 'admin' where user_id = '09000000-0000-0000-0000-0000000000a1' and agency_id = '0a000000-0000-0000-0000-00000000000a';

-- ── suspension stops access ─────────────────────────────────────────────
update public.agencies set status = 'suspended' where id = '0b000000-0000-0000-0000-00000000000b';
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'suspended agency: its admin reads nothing of it',
  (select count(*) from public.resources where agency_id = '0b000000-0000-0000-0000-00000000000b') = 0
  and (select count(*) from public.audit_log where agency_id = '0b000000-0000-0000-0000-00000000000b') = 0;
insert into r(t,ok) select 'suspended agency: its admin cannot invite', pg_temp.raises($q$select public.create_invite('0b000000-0000-0000-0000-00000000000b', 'q4@test.invalid', 'viewer')$q$);
insert into r(t,ok) select 'suspended agency: my_access shows it suspended',
  (select bool_and(m ->> 'agency_status' = 'suspended') from jsonb_array_elements(public.my_access() -> 'memberships') m);
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'suspended agency: linked agencies stop seeing it', (select count(*) from public.resources where agency_id = '0b000000-0000-0000-0000-00000000000b') = 0;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
update public.agencies set status = 'active' where id = '0b000000-0000-0000-0000-00000000000b';
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'reactivated: access is back', (select count(*) from public.resources where agency_id = '0b000000-0000-0000-0000-00000000000b') = 1;

-- ── rate limits ─────────────────────────────────────────────────────────
-- A admin has made 5 invites this hour; the 21st in an hour is refused.
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
do $$ declare k int; begin
  for k in 1..15 loop perform public.create_invite('0a000000-0000-0000-0000-00000000000a', format('rl%s@test.invalid', k), 'viewer'); end loop;
end $$;
insert into r(t,ok) select 'per person: 20 an hour, then refused', pg_temp.raises($q$select public.create_invite('0a000000-0000-0000-0000-00000000000a', 'rl99@test.invalid', 'viewer')$q$, '20 invites in the last hour');
reset role;
insert into private.invite_events (agency_id, actor, kind)
select '0b000000-0000-0000-0000-00000000000b', '09000000-0000-0000-0000-0000000000ff', 'create' from generate_series(1, 49);
set local role authenticated;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'per agency: 50 a day, then refused', pg_temp.raises($q$select public.create_invite('0b000000-0000-0000-0000-00000000000b', 'rl98@test.invalid', 'viewer')$q$, '50 invites in the last day');

-- ── developers ──────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'add developer needs the email typed twice the same', pg_temp.raises($q$select public.add_developer('t9-a-admin@test.invalid', 't9-a-admn@test.invalid')$q$, 'do not match');
insert into r(t,ok) select 'add developer needs an existing account', pg_temp.raises($q$select public.add_developer('ghost@test.invalid', 'ghost@test.invalid')$q$, 'No account');
select public.add_developer('t9-a-admin@test.invalid', 'T9-A-Admin@test.invalid');
insert into r(t,ok) select 'developer added and audited', (select count(*) from public.dev_developers()) >= 2
  and exists (select 1 from public.audit_log where tbl = 'platform_admins' and action = 'add' and changes ->> 'email' = 't9-a-admin@test.invalid');
select public.remove_developer('09000000-0000-0000-0000-0000000000a1');
reset role;
delete from private.platform_admins where user_id <> '09000000-0000-0000-0000-0000000000d1';   -- leave only the test developer, for this check
set local role authenticated;
insert into r(t,ok) select 'the last developer cannot be removed', pg_temp.raises($q$select public.remove_developer('09000000-0000-0000-0000-0000000000d1')$q$, 'last developer');
insert into r(t,ok) select 'find user by email', (select count(*) from public.dev_find_user('t9-a-')) = 2;

-- ── delete an agency ────────────────────────────────────────────────────
insert into r(t,ok) select 'delete needs the exact name', pg_temp.raises($q$select public.dev_delete_agency('0b000000-0000-0000-0000-00000000000b', 't9 bravo oem')$q$, 'exactly');
insert into r(t,ok) select 'footprint counts what goes', (select n from public.dev_agency_footprint('0b000000-0000-0000-0000-00000000000b') where tbl = 'resources') = 1;
insert into r(t,ok) select 'delete with the exact name', (public.dev_delete_agency('0b000000-0000-0000-0000-00000000000b', 'T9 Bravo OEM') ->> 'name') = 'T9 Bravo OEM';
insert into r(t,ok) select 'agency gone, members with it (the last-admin rule lets the cascade pass), purge audited',
  not exists (select 1 from public.memberships where agency_id = '0b000000-0000-0000-0000-00000000000b')
  and not exists (select 1 from public.agencies where id = '0b000000-0000-0000-0000-00000000000b')
  and exists (select 1 from public.audit_log where agency_id = '0b000000-0000-0000-0000-00000000000b' and action = 'purge');

-- ── the accept-invite edge function's calls (service role) ─────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"09000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal2"}';
insert into tok select 'claim', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-claimer@test.invalid', 'editor', 'Casey Claim') ->> 'token';
insert into tok select 'claim2', public.create_invite('0a000000-0000-0000-0000-00000000000a', 't9-claimer2@test.invalid', 'viewer') ->> 'token';
insert into r(t,ok) select 'a signed-in person cannot call accept_invite_for', pg_temp.raises($q$select public.accept_invite_for((select t from tok where who = 'claim'), auth.uid())$q$);
reset role;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values ('00000000-0000-0000-0000-000000000000', '09000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated', 't9-claimer@test.invalid',
        extensions.crypt('Test-only-9f3k2!', extensions.gen_salt('bf')), now(), '{"display_name":"Casey Claim"}');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
insert into r(t,ok) select 'service role: invite_claim_info shows the real email', public.invite_claim_info((select t from tok where who = 'claim')) ->> 'email' = 't9-claimer@test.invalid';
insert into r(t,ok) select 'service role: claim_check allows a first try', pg_temp.raises($q$select public.claim_check((select t from tok where who = 'claim'), 'iphash-1')$q$) = false;
insert into r(t,ok) select 'accept_invite_for joins the new account', public.accept_invite_for((select t from tok where who = 'claim'), '09000000-0000-0000-0000-0000000000c1') = '0a000000-0000-0000-0000-00000000000a';
insert into r(t,ok) select 'accept_invite_for is single use too', pg_temp.raises($q$select public.accept_invite_for((select t from tok where who = 'claim'), '09000000-0000-0000-0000-0000000000c1')$q$, 'already used');
insert into r(t,ok) select 'accept_invite_for refuses an account with another email', pg_temp.raises($q$select public.accept_invite_for((select t from tok where who = 'claim2'), '09000000-0000-0000-0000-0000000000c1')$q$, 'This invite is for');
insert into r(t,ok) select 'new account got its name from the invite', (select display_name from public.profiles where user_id = '09000000-0000-0000-0000-0000000000c1') = 'Casey Claim';
do $$ declare k int; begin for k in 1..5 loop perform public.claim_check((select t from tok where who = 'claim2'), 'iphash-2'); end loop; end $$;
insert into r(t,ok) select 'claim_check: 5 tries per link, the 6th refused', pg_temp.raises($q$select public.claim_check((select t from tok where who = 'claim2'), 'iphash-3')$q$, 'Too many tries with this link');
do $$ declare k int; begin for k in 1..15 loop perform public.claim_check(format('some-other-token-%s-xxxxxxxxxx', k), 'iphash-2'); end loop; end $$;
insert into r(t,ok) select 'claim_check: 20 an hour per address, the 21st refused', pg_temp.raises($q$select public.claim_check('a-fresh-token-yyyyyyyyyyyyyy', 'iphash-2')$q$, 'Too many tries from this network');
reset role;

-- ── grants ──────────────────────────────────────────────────────────────
reset role;
insert into r(t,ok) select 'anon: invite_info only',
  has_function_privilege('anon', 'public.invite_info(text)', 'execute')
  and not has_function_privilege('anon', 'public.accept_invite(text)', 'execute')
  and not has_function_privilege('anon', 'public.create_invite(uuid, text, text, text, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.my_access()', 'execute')
  and not has_function_privilege('anon', 'public.dev_agencies()', 'execute')
  and not has_table_privilege('anon', 'public.invites', 'select');
insert into r(t,ok) select 'edge function calls: service role only',
  has_function_privilege('service_role', 'public.invite_claim_info(text)', 'execute')
  and has_function_privilege('service_role', 'public.accept_invite_for(text, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.claim_check(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.invite_claim_info(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.accept_invite_for(text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_check(text, text)', 'execute')
  and not has_function_privilege('anon', 'public.accept_invite_for(text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.invite_claim_info(text)', 'execute');

select n, t, ok from r order by n;
do $$ begin
  if exists (select 1 from r where not ok) then
    raise exception '0009 accounts test FAILED: %', (select string_agg(n || '. ' || t, '; ' order by n) from r where not ok);
  end if;
  raise notice '0009 accounts test: all % checks passed', (select count(*) from r);
end $$;
rollback;
