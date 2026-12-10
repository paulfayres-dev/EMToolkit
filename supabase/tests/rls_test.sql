-- Access rule tests for the shared database. Run as one script (SQL editor
-- or the Supabase tools): it makes test users and agencies, checks what each
-- can see and do, lists the checks with ok true or false, and rolls back.
begin;
create temp table r (n serial, t text, ok boolean) on commit drop;
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
insert into auth.users (id, email, aud, role, instance_id) values
 ('00000000-0000-0000-0000-00000000000d','dev@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-00000000000a','a-admin@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-0000000000ae','a-ed@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-00000000000b','b-admin@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-00000000000c','c-admin@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-000000000005','stranger@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
insert into private.bootstrap values (encode(extensions.digest('test-code','sha256'),'hex'));
set local role authenticated;
-- dev claims admin
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'wrong code fails', not public.claim_platform_admin('nope');
insert into r(t,ok) select 'claim with code', public.claim_platform_admin('test-code');
insert into r(t,ok) select 'code is single use', not public.claim_platform_admin('test-code');
insert into public.agencies (id,name,county) values ('aaaaaaaa-0000-0000-0000-000000000001','Crandall FD','Kaufman'),('bbbbbbbb-0000-0000-0000-000000000001','Kaufman FD','Kaufman'),('cccccccc-0000-0000-0000-000000000001','Forney FD','Kaufman');
-- Invites are links since 0009: create_invite returns the token once.
create temp table tok (who text primary key, t text) on commit drop; grant all on tok to authenticated;
insert into tok select 'a', public.create_invite('aaaaaaaa-0000-0000-0000-000000000001','A-Admin@test.invalid','admin') ->> 'token';
insert into tok select 'b', public.create_invite('bbbbbbbb-0000-0000-0000-000000000001','b-admin@test.invalid','admin') ->> 'token';
insert into tok select 'c', public.create_invite('cccccccc-0000-0000-0000-000000000001','c-admin@test.invalid','admin') ->> 'token';
-- A admin accepts, invites editor, adds resources and people
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into r(t,ok) select 'invite accepted (case-insensitive email)', public.accept_invite((select t from tok where who='a')) = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into tok select 'ae', public.create_invite('aaaaaaaa-0000-0000-0000-000000000001','a-ed@test.invalid','editor') ->> 'token';
insert into public.resources (agency_id,kind,category,type,name,availability) values ('aaaaaaaa-0000-0000-0000-000000000001','apparatus','engine','Type 6','Brush 21','available');
insert into public.people (agency_id,name,phone,quals,red_card) values ('aaaaaaaa-0000-0000-0000-000000000001','Pat Test','555','{FFT2,ENGB}','current'),('aaaaaaaa-0000-0000-0000-000000000001','Sam Test','',ARRAY['FFT2'],'current');
-- B admin
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select public.accept_invite((select t from tok where who='b'));
insert into public.resources (agency_id,kind,category,type,name) values ('bbbbbbbb-0000-0000-0000-000000000001','apparatus','tender','Type 2','Tender 1');
insert into r(t,ok) select 'B cannot see A resources before agreement', (select count(*) from public.resources where agency_id='aaaaaaaa-0000-0000-0000-000000000001') = 0;
insert into r(t,ok) select 'B cannot see A people', (select count(*) from public.people) = 0;
do $$ begin insert into public.resources (agency_id,kind,name) values ('aaaaaaaa-0000-0000-0000-000000000001','apparatus','Fake'); insert into r(t,ok) values ('B cannot add to A', false); exception when others then insert into r(t,ok) values ('B cannot add to A', true); end $$;
do $$ begin perform public.propose_agreement('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001','1','B Admin','Chief',(select sha256 from public.agreement_texts)); insert into r(t,ok) values ('B cannot sign for A', false); exception when others then insert into r(t,ok) values ('B cannot sign for A', true); end $$;
-- B proposes to A
create temp table g as select public.propose_agreement('bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','1','Bea Admin','Fire Chief',(select sha256 from public.agreement_texts)) id;
do $$ begin perform public.act_on_agreement((select id from g),'sign','Bea Admin','Chief',(select sha256 from public.agreement_texts)); insert into r(t,ok) values ('proposer cannot countersign', false); exception when others then insert into r(t,ok) values ('proposer cannot countersign', true); end $$;
insert into r(t,ok) select 'still not visible while proposed', (select count(*) from public.resources where agency_id='aaaaaaaa-0000-0000-0000-000000000001') = 0;
-- A editor cannot sign
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ae","role":"authenticated"}';
select public.accept_invite((select t from tok where who='ae'));
do $$ begin perform public.act_on_agreement((select id from g),'sign','Ed Itor','',(select sha256 from public.agreement_texts)); insert into r(t,ok) values ('editor cannot sign', false); exception when others then insert into r(t,ok) values ('editor cannot sign', true); end $$;
insert into r(t,ok) select 'editor sees own people', (select count(*) from public.people) = 2;
-- A admin countersigns
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
do $$ begin perform public.act_on_agreement((select id from g),'sign','Al Admin','Chief','wronghash'); insert into r(t,ok) values ('wrong text hash refused', false); exception when others then insert into r(t,ok) values ('wrong text hash refused', true); end $$;
insert into r(t,ok) select 'A admin countersigns', public.act_on_agreement((select id from g),'sign','Al Admin','Fire Chief',(select sha256 from public.agreement_texts)) = 'active';
insert into r(t,ok) select 'A sees B tender', (select count(*) from public.resources where agency_id='bbbbbbbb-0000-0000-0000-000000000001') = 1;
-- B sees A now, but not names
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into r(t,ok) select 'B sees A resources after both sign', (select count(*) from public.resources where agency_id='aaaaaaaa-0000-0000-0000-000000000001') = 1;
insert into r(t,ok) select 'B still cannot see A people', (select count(*) from public.people) = 0;
insert into r(t,ok) select 'B sees A qualification counts', (select total from public.qual_counts() where agency_id='aaaaaaaa-0000-0000-0000-000000000001' and qual='FFT2') = 2;
insert into r(t,ok) select 'B cannot list A members', (select count(*) from public.agency_members('aaaaaaaa-0000-0000-0000-000000000001')) = 0;
update public.resources set name='hacked' where agency_id='aaaaaaaa-0000-0000-0000-000000000001';
insert into r(t,ok) select 'B cannot edit A resources', (select name from public.resources where agency_id='aaaaaaaa-0000-0000-0000-000000000001') = 'Brush 21';
-- C (no agreement) sees neither
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select public.accept_invite((select t from tok where who='c'));
insert into r(t,ok) select 'C with no agreement sees only own', (select count(*) from public.resources) = 0 and (select count(*) from public.qual_counts()) = 0 and (select count(*) from public.agreements) = 0;
-- stranger
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}';
insert into r(t,ok) select 'stranger sees agency names only', (select count(*) from public.agencies) = 3 and (select count(*) from public.resources) = 0 and (select count(*) from public.memberships) = 0;
insert into public.memberships (agency_id,user_id) values ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005');
do $$ begin insert into public.memberships (agency_id,user_id,role,status) values ('bbbbbbbb-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','admin','active'); insert into r(t,ok) values ('stranger cannot make self admin', false); exception when others then insert into r(t,ok) values ('stranger cannot make self admin', true); end $$;
insert into r(t,ok) select 'pending request gives no access', (select count(*) from public.resources) = 0;
do $$ begin insert into public.agencies (name) values ('Fake FD'); insert into r(t,ok) values ('stranger cannot create agencies', false); exception when others then insert into r(t,ok) values ('stranger cannot create agencies', true); end $$;
-- dev
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal2"}';
-- Since 0009 the developer (with MFA) sees every agency's rows; without MFA, nothing.
insert into r(t,ok) select 'developer with MFA sees every agency inventory', (select count(*) from public.resources) = 2 and (select count(*) from public.people) = 2;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal1"}';
insert into r(t,ok) select 'developer without MFA sees no inventory', (select count(*) from public.resources) = 0 and (select count(*) from public.people) = 0;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal2"}';
insert into r(t,ok) select 'platform admin sees A members', (select count(*) from public.agency_members('aaaaaaaa-0000-0000-0000-000000000001')) = 3;
-- A revokes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into r(t,ok) select 'A admin sees audit trail', (select count(*) from public.audit_log where agency_id='aaaaaaaa-0000-0000-0000-000000000001') >= 4 and not exists (select 1 from public.audit_log where tbl='people' and changes ? 'phone');
insert into r(t,ok) select 'A revokes', public.act_on_agreement((select id from g),'revoke',reason=>'test') = 'revoked';
insert into r(t,ok) select 'after revoke A no longer sees B', (select count(*) from public.resources where agency_id='bbbbbbbb-0000-0000-0000-000000000001') = 0;
insert into r(t,ok) select 'anon has no table access', not has_table_privilege('anon','public.resources','select');
reset role;
select n, t, ok from r order by n;
rollback;
