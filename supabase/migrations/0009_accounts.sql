-- Accounts: invite links, the developer's access to every agency, MFA for
-- developer powers, suspension that really stops access, the last admin of an
-- agency protected, and the calls the developer console makes.
--
-- What changes from 0001
--   * The developer (a row in private.platform_admins) can now read and change
--     every agency's rows. The user asked for this. It needs a sign-in verified
--     with an authenticator app: private.is_platform_admin() is true only when
--     the session's JWT says aal = 'aal2'. A stolen developer password alone
--     gives no more than any account with no agency.
--   * Every change the developer makes to an agency's rows is written to that
--     agency's audit_log with as_developer = true (unless the developer is an
--     active member of that agency). The agency's admins can read those rows.
--     Reads cannot be caught by a trigger, so the console calls open_agency()
--     when it opens an agency, and that call writes an audit row.
--   * Invites are links: a random 32-byte token goes in the link, and only its
--     SHA-256 is stored. The Toolkit sends no email: the inviter downloads an
--     email file (.eml) and sends it from their own email program, or copies
--     the link. New accounts come from the accept-invite edge function. New invites come only from create_invite(); the old
--     insert-an-email path is closed. accept_invites() still turns old email
--     invites into memberships.
--   * Suspended agencies: their memberships count for nothing (my_agencies),
--     and other agencies stop seeing them through sharing agreements
--     (linked_agencies).
--   * The last active admin of an agency cannot be removed or demoted.
--
-- Escape hatch if the only developer loses their authenticator: in the SQL
-- editor (which runs as the database owner), delete their factor with
--   delete from auth.mfa_factors where user_id = '<their user id>';
-- then they sign in again and enroll a new one. See README (Accounts).

-- ── columns ─────────────────────────────────────────────────────────────
alter table public.agencies add column if not exists state text not null default '' check (length(state) <= 40);
alter table public.audit_log add column if not exists as_developer boolean not null default false;
alter table private.platform_admins add column if not exists added_by uuid references auth.users(id) on delete set null;

alter table public.invites add column if not exists token_hash text;               -- sha256 hex of the link token; the token is never stored
alter table public.invites add column if not exists expires_at timestamptz;
alter table public.invites alter column expires_at set default now() + interval '7 days';
alter table public.invites add column if not exists revoked_at timestamptz;
alter table public.invites add column if not exists revoked_by uuid references auth.users(id);
alter table public.invites add column if not exists sent_count integer not null default 0 check (sent_count >= 0);
alter table public.invites add column if not exists last_sent_at timestamptz;
alter table public.invites add column if not exists last_sent_via text not null default '' check (last_sent_via in ('', 'eml', 'link'));
alter table public.invites add column if not exists invited_name text not null default '' check (length(invited_name) <= 120);
alter table public.invites add column if not exists any_email boolean not null default false;  -- developer only: any signed-in email may accept
create unique index if not exists invites_token_hash on public.invites (token_hash) where token_hash is not null;

-- Invite rate limits count these (creates and resends).
create table if not exists private.invite_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  agency_id uuid not null,
  actor uuid not null,
  kind text not null check (kind in ('create', 'resend'))
);
create index if not exists invite_events_agency on private.invite_events (agency_id, at);
create index if not exists invite_events_actor on private.invite_events (actor, at);
revoke all on private.invite_events from public, anon, authenticated;

-- Tries at the accept-invite edge function: 5 per link, 20 an hour per address (hashed there).
create table if not exists private.claim_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  token_hash text not null,
  ip_hash text not null
);
create index if not exists claim_attempts_token on private.claim_attempts (token_hash);
create index if not exists claim_attempts_ip on private.claim_attempts (ip_hash, at);
revoke all on private.claim_attempts from public, anon, authenticated;

-- ── helpers ─────────────────────────────────────────────────────────────
-- The account is a developer, however it signed in.
create or replace function private.is_developer_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins where user_id = (select auth.uid()));
$$;
-- The session was verified with a second factor (TOTP).
create or replace function private.aal2() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2';
$$;
-- Developer powers: a developer account AND an MFA-verified session. Every
-- policy and function that grants the developer anything calls this one.
create or replace function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.aal2() and private.is_developer_account();
$$;
-- Memberships of suspended agencies count for nothing (unchanged from 0001, restated here).
create or replace function private.my_agencies(roles text[] default array['admin','editor','viewer']) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.agency_id from public.memberships m join public.agencies a on a.id = m.agency_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and a.status = 'active' and m.role = any(roles);
$$;
-- Agencies linked to mine by an active agreement, and themselves active.
create or replace function private.linked_agencies() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id
  from public.agreements g, private.my_agencies() m, public.agencies o
  where g.status = 'active' and (g.agency_a = m or g.agency_b = m)
    and o.id = case when g.agency_a = m then g.agency_b else g.agency_a end
    and o.status = 'active';
$$;
create or replace function private.role_rank(r text) returns integer
language sql immutable set search_path = '' as $$
  select case r when 'admin' then 4 when 'editor' then 3 when 'viewer' then 2 when 'partner' then 1 else 0 end;
$$;
-- A link token: 32 random bytes, base64url without padding (43 characters).
create or replace function private.new_token() returns text
language sql volatile set search_path = '' as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
$$;
create or replace function private.token_hash(t text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(coalesce(t, ''), 'sha256'), 'hex');
$$;
-- p***@d***.com: enough to recognize your own address, not enough to learn someone else's.
create or replace function private.mask_email(e text) returns text
language sql immutable set search_path = '' as $$
  select case when position('@' in coalesce(e, '')) < 2 then '***' else
    left(split_part(e, '@', 1), 1) || '***@' || left(split_part(e, '@', 2), 1) || '***'
    || coalesce('.' || substring(split_part(e, '@', 2) from '\.([^.]+)$'), '') end;
$$;
-- Raise unless the caller has developer powers right now.
create or replace function private.need_dev() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_developer_account() then raise exception 'Developer access only' using errcode = '42501'; end if;
  if not private.aal2() then raise exception 'Verify your sign-in with your authenticator app (MFA) to use developer access' using errcode = '42501'; end if;
end $$;
-- The developer, or an admin of this agency.
create or replace function private.can_manage(agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or agency in (select private.my_agencies(array['admin']));
$$;
-- 50 invites (created or resent) per agency per day; 20 per person per hour.
create or replace function private.invite_rate_check(p_agency uuid, p_actor uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('emt-invite:' || p_agency::text, 0));
  if (select count(*) from private.invite_events e where e.agency_id = p_agency and e.at > now() - interval '1 day') >= 50 then
    raise exception 'This agency has sent 50 invites in the last day. Try again tomorrow.' using errcode = 'P0001';
  end if;
  if (select count(*) from private.invite_events e where e.actor = p_actor and e.at > now() - interval '1 hour') >= 20 then
    raise exception 'You have sent 20 invites in the last hour. Try again later.' using errcode = 'P0001';
  end if;
end $$;

revoke execute on function private.is_developer_account(), private.aal2(), private.is_platform_admin(), private.my_agencies(text[]), private.linked_agencies(),
  private.role_rank(text), private.new_token(), private.token_hash(text), private.mask_email(text), private.need_dev(), private.can_manage(uuid),
  private.invite_rate_check(uuid, uuid) from public, anon;
grant execute on function private.is_developer_account(), private.aal2(), private.is_platform_admin(), private.my_agencies(text[]), private.linked_agencies(),
  private.role_rank(text), private.new_token(), private.token_hash(text), private.mask_email(text), private.need_dev(), private.can_manage(uuid),
  private.invite_rate_check(uuid, uuid) to authenticated;

-- ── audit: mark what the developer does ─────────────────────────────────
-- Same as 0006, plus: token hashes stay out of the log, and as_developer is
-- set when a developer account changes an agency it is not an active member of.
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
  aid := coalesce((r ->> 'agency_id')::uuid, (r ->> 'agency_a')::uuid, (r ->> 'id')::uuid);
  if auth.uid() is not null and private.is_developer_account() then
    dev := not exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.agency_id = aid and m.status = 'active');
  end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), aid,
          tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), ch, dev);
  return coalesce(new, old);
end $$;

-- ── the last active admin stays ─────────────────────────────────────────
-- Refuses removing, demoting or deleting the last active admin of an agency,
-- whoever asks (the developer too). Deleting the whole agency or the account
-- itself is allowed: by the time the cascade reaches the membership, the
-- agency or account row is already gone.
create or replace function private.keep_an_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'active' or new.agency_id <> old.agency_id or new.user_id <> old.user_id) then
    perform 1 from public.agencies where id = old.agency_id for update;   -- one change at a time per agency
    if exists (select 1 from public.agencies where id = old.agency_id)
       and exists (select 1 from auth.users where id = old.user_id)
       and not exists (select 1 from public.memberships m where m.agency_id = old.agency_id and m.user_id <> old.user_id and m.role = 'admin' and m.status = 'active') then
      raise exception 'This is the last active admin of the agency. Make someone else an admin first.' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists keep_an_admin on public.memberships;
create trigger keep_an_admin before update or delete on public.memberships for each row execute function private.keep_an_admin();

-- New accounts take the name given on the invite, if any.
create or replace function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 120)) on conflict do nothing;
  return new;
end $$;

-- ── policies: the developer reads and writes every agency's rows ────────
-- Each policy below is recreated with "or (select private.is_platform_admin())"
-- added and nothing else changed. Policies from 0001 that already named the
-- platform admin are left as they are (they now need MFA through the helper).

-- 0001 agreements
drop policy "parties see agreements" on public.agreements;
create policy "parties see agreements" on public.agreements for select to authenticated using (
  agency_a in (select private.my_agencies()) or agency_b in (select private.my_agencies()) or (select private.is_platform_admin()));
-- 0001 resources
drop policy "see resources" on public.resources;
create policy "see resources" on public.resources for select to authenticated using ((select private.can_see(agency_id)) or (select private.is_platform_admin()));
drop policy "add resources" on public.resources;
create policy "add resources" on public.resources for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy "edit resources" on public.resources;
create policy "edit resources" on public.resources for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
-- 0001 people
drop policy "see own people" on public.people;
create policy "see own people" on public.people for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy "add people" on public.people;
create policy "add people" on public.people for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy "edit people" on public.people;
create policy "edit people" on public.people for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
-- 0001 invites: new invites only through create_invite() (closes the email-only path).
drop policy "admins invite" on public.invites;
revoke insert, update on public.invites from authenticated;

-- 0004, 0005, 0007: the same three policies on each agency-only table.
do $$ declare t text; begin
  foreach t in array array['qual_defs','readiness_rules','shifts','trainings','callouts','inspect_plans','inspections','repairs','supplies','supply_moves',
                           'plans','aars','meetings','corrective_actions','volunteer_hours','custody','facilities'] loop
    execute format('drop policy "members see" on public.%I', t);
    execute format('create policy "members see" on public.%I for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()))', t);
    execute format('drop policy "editors add" on public.%I', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])) or (select private.is_platform_admin()))', t);
    execute format('drop policy "editors change" on public.%I', t);
    execute format('create policy "editors change" on public.%I for update to authenticated using (agency_id in (select private.my_agencies(array[''admin'',''editor''])) or (select private.is_platform_admin())) with check (agency_id in (select private.my_agencies(array[''admin'',''editor''])) or (select private.is_platform_admin()))', t);
  end loop;
end $$;
-- 0004 locations (read only: the developer does not share a location as someone else)
drop policy "members see locations" on public.locations;
create policy "members see locations" on public.locations for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
-- 0005 partner posts and requests
drop policy "members and partners see posts" on public.partner_posts;
create policy "members and partners see posts" on public.partner_posts for select to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor','viewer','partner'])) or (select private.is_platform_admin()));
drop policy "editors publish" on public.partner_posts;
create policy "editors publish" on public.partner_posts for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy "editors change posts" on public.partner_posts;
create policy "editors change posts" on public.partner_posts for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
drop policy "members see requests, partners their own" on public.partner_requests;
create policy "members see requests, partners their own" on public.partner_requests for select to authenticated
  using (agency_id in (select private.my_agencies()) or (created_by = (select auth.uid()) and agency_id in (select private.my_agencies(array['partner']))) or (select private.is_platform_admin()));
drop policy "partners and members send" on public.partner_requests;
create policy "partners and members send" on public.partner_requests for insert to authenticated
  with check ((agency_id in (select private.my_agencies(array['admin','editor','viewer','partner'])) or (select private.is_platform_admin())) and status = 'new' and reply = '');
drop policy "editors answer" on public.partner_requests;
create policy "editors answer" on public.partner_requests for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));
-- 0006 structures, public intake, public reports
drop policy "members see" on public.structures;
create policy "members see" on public.structures for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy "members see" on public.public_intake;
create policy "members see" on public.public_intake for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy "admins add" on public.public_intake;
create policy "admins add" on public.public_intake for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
drop policy "admins change" on public.public_intake;
create policy "admins change" on public.public_intake for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
drop policy "members see" on public.public_reports;
create policy "members see" on public.public_reports for select to authenticated using (agency_id in (select private.my_agencies()) or (select private.is_platform_admin()));
drop policy "editors triage" on public.public_reports;
create policy "editors triage" on public.public_reports for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])) or (select private.is_platform_admin()));

-- ── functions the app calls ─────────────────────────────────────────────
-- One call for the sign-in gate: who I am, whether I am a developer (and
-- whether this session has MFA), and every membership with its agency's status.
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'email', (select u.email from auth.users u where u.id = auth.uid()),
    'developer', private.is_developer_account(),
    'aal', coalesce(auth.jwt() ->> 'aal', ''),
    'developer_ready', private.is_platform_admin(),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('agency_id', a.id, 'name', a.name, 'kind', a.kind, 'county', a.county, 'state', a.state,
        'agency_status', a.status, 'role', m.role, 'status', m.status) order by a.name)
      from public.memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null;
$$;

-- Make an invite link. Returns the token once; only its hash is kept.
-- The developer may invite to any agency; an agency's admins to their own.
-- Only the developer may invite the first admin of an agency with no admins,
-- or let any email accept (any_email).
create or replace function public.create_invite(agency uuid, email text, role text default 'editor', name text default '', any_email boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid(); dev boolean := private.is_platform_admin();
  e text := lower(trim(coalesce(create_invite.email, ''))); r text := coalesce(create_invite.role, 'editor');
  nm text := left(trim(coalesce(create_invite.name, '')), 120); anyone boolean := coalesce(create_invite.any_email, false);
  a public.agencies; tok text; inv public.invites;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into a from public.agencies where id = create_invite.agency;
  if not found then raise exception 'No such agency' using errcode = 'P0002'; end if;
  if not private.can_manage(a.id) then raise exception 'Only an admin of this agency or the developer can invite people' using errcode = '42501'; end if;
  if a.status <> 'active' then raise exception 'This agency is suspended. Reactivate it before inviting anyone.' using errcode = 'P0001'; end if;
  if e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(e) > 254 then raise exception 'Check the email address' using errcode = '22023'; end if;
  if r not in ('admin','editor','viewer','partner') then raise exception 'Unknown role' using errcode = '22023'; end if;
  if r = 'admin' and not dev and not exists (select 1 from public.memberships m where m.agency_id = a.id and m.role = 'admin' and m.status = 'active') then
    raise exception 'Only the developer can invite the first admin of an agency' using errcode = '42501';
  end if;
  if anyone and not dev then raise exception 'Only the developer can make an invite any email may accept' using errcode = '42501'; end if;
  perform private.invite_rate_check(a.id, me);
  -- A new link for the same person replaces any open one.
  update public.invites set revoked_at = now(), revoked_by = me
   where agency_id = a.id and lower(email) = e and accepted_at is null and revoked_at is null;
  tok := private.new_token();
  insert into public.invites (agency_id, email, role, invited_by, token_hash, expires_at, invited_name, any_email)
  values (a.id, e, r, me, private.token_hash(tok), now() + interval '7 days', nm, anyone) returning * into inv;
  insert into private.invite_events (agency_id, actor, kind) values (a.id, me, 'create');
  return jsonb_build_object('invite_id', inv.id, 'token', tok, 'email', inv.email, 'role', inv.role, 'invited_name', inv.invited_name,
    'agency_id', a.id, 'agency_name', a.name, 'expires_at', inv.expires_at);
end $$;

-- A fresh link for an open invite (the old link stops working), valid 7 more days.
create or replace function public.resend_invite(invite uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); i public.invites; a public.agencies; tok text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into i from public.invites where id = invite for update;
  if not found or not private.can_manage(i.agency_id) then raise exception 'No such invite' using errcode = 'P0002'; end if;
  if i.accepted_at is not null then raise exception 'This invite was already used' using errcode = 'P0001'; end if;
  if i.revoked_at is not null then raise exception 'This invite was revoked. Make a new one.' using errcode = 'P0001'; end if;
  select * into a from public.agencies where id = i.agency_id;
  if a.status <> 'active' then raise exception 'This agency is suspended. Reactivate it first.' using errcode = 'P0001'; end if;
  perform private.invite_rate_check(a.id, me);
  tok := private.new_token();
  update public.invites set token_hash = private.token_hash(tok), expires_at = now() + interval '7 days' where id = i.id returning * into i;
  insert into private.invite_events (agency_id, actor, kind) values (a.id, me, 'resend');
  return jsonb_build_object('invite_id', i.id, 'token', tok, 'email', i.email, 'role', i.role, 'invited_name', i.invited_name,
    'agency_id', a.id, 'agency_name', a.name, 'expires_at', i.expires_at);
end $$;

-- Record that the inviter downloaded the email file or copied the link. Never proof of delivery:
-- the Toolkit does not send email; the inviter sends it from their own email program.
create or replace function public.invite_sent(invite uuid, via text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare i public.invites;
begin
  if via not in ('eml', 'link') then raise exception 'Unknown sending path' using errcode = '22023'; end if;
  select * into i from public.invites where id = invite;
  if not found or not private.can_manage(i.agency_id) then raise exception 'No such invite' using errcode = 'P0002'; end if;
  update public.invites set sent_count = sent_count + 1, last_sent_at = now(), last_sent_via = via where id = i.id;
end $$;

create or replace function public.revoke_invite(invite uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare i public.invites;
begin
  select * into i from public.invites where id = invite for update;
  if not found or not private.can_manage(i.agency_id) then raise exception 'No such invite' using errcode = 'P0002'; end if;
  if i.accepted_at is not null then raise exception 'This invite was already used' using errcode = 'P0001'; end if;
  update public.invites set revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, auth.uid()) where id = i.id;
end $$;

-- What the accept page may show about a link, to anyone holding it: the
-- agency's name, the role, the masked email, and whether it can still be used.
-- An unknown token says only 'unknown'.
create or replace function public.invite_info(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i public.invites; a public.agencies;
begin
  if token is null or length(token) < 20 or length(token) > 200 then return jsonb_build_object('state', 'unknown'); end if;
  select * into i from public.invites v where v.token_hash = private.token_hash(token);
  if not found then return jsonb_build_object('state', 'unknown'); end if;
  select * into a from public.agencies where id = i.agency_id;
  return jsonb_build_object(
    'state', case when i.accepted_at is not null then 'used' when i.revoked_at is not null then 'revoked'
                  when i.expires_at is not null and i.expires_at <= now() then 'expired' when a.status <> 'active' then 'inactive' else 'valid' end,
    'agency_name', a.name, 'role', i.role, 'email_masked', private.mask_email(i.email));
end $$;

-- Use an invite link: single use, claimed in one statement, by the invited
-- email (unless the developer made it for any email). Adds the role; never
-- lowers a higher role the person already has in that agency. Shared by
-- accept_invite (the signed-in person) and accept_invite_for (the edge function).
create or replace function private.accept_core(h text, me uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare em text; i public.invites; cur public.memberships; newrole text;
begin
  select lower(u.email) into em from auth.users u where u.id = me;
  if em is null then raise exception 'No such account' using errcode = 'P0002'; end if;
  update public.invites v set accepted_at = now(), accepted_by = me
   where v.token_hash = h and v.accepted_at is null and v.revoked_at is null and v.expires_at > now()
     and (v.any_email or lower(v.email) = em)
     and exists (select 1 from public.agencies a where a.id = v.agency_id and a.status = 'active')
  returning v.* into i;
  if not found then
    select * into i from public.invites v where v.token_hash = h;
    if not found then raise exception 'This invite link is not valid' using errcode = 'P0002'; end if;
    if i.accepted_at is not null then raise exception 'This invite was already used' using errcode = 'P0001'; end if;
    if i.revoked_at is not null then raise exception 'This invite was revoked' using errcode = 'P0001'; end if;
    if i.expires_at <= now() then raise exception 'This invite has expired' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.agencies a where a.id = i.agency_id and a.status = 'active') then raise exception 'This agency is suspended' using errcode = 'P0001'; end if;
    raise exception 'This invite is for %. You are signed in as %.', private.mask_email(i.email), em using errcode = '42501';
  end if;
  select * into cur from public.memberships m where m.agency_id = i.agency_id and m.user_id = me for update;
  newrole := case when found and cur.status = 'active' and private.role_rank(cur.role) >= private.role_rank(i.role) then cur.role else i.role end;
  insert into public.memberships (agency_id, user_id, role, status, approved_by) values (i.agency_id, me, newrole, 'active', i.invited_by)
  on conflict (agency_id, user_id) do update set role = excluded.role, status = 'active', approved_by = excluded.approved_by;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (me, em, i.agency_id, 'invites', i.id::text, 'accept', jsonb_build_object('role', newrole, 'invited_role', i.role));
  return i.agency_id;
end $$;
revoke execute on function private.accept_core(text, uuid) from public, anon, authenticated;

create or replace function public.accept_invite(token text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return private.accept_core(private.token_hash(token), auth.uid());
end $$;

-- For the accept-invite edge function only (service role): accept for the
-- account it just made for the invited email. Same checks as accept_invite.
create or replace function public.accept_invite_for(token text, user_id uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
begin
  return private.accept_core(private.token_hash(token), accept_invite_for.user_id);
end $$;

-- For the accept-invite edge function only: count a try, and refuse past
-- 5 tries on one link (ever) or 20 an hour from one address.
create or replace function public.claim_check(token text, ip_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare h text := private.token_hash(token); ip text := left(coalesce(claim_check.ip_hash, ''), 128);
begin
  perform pg_advisory_xact_lock(hashtextextended('emt-claim:' || h, 0));
  if (select count(*) from private.claim_attempts c where c.token_hash = h) >= 5 then
    raise exception 'Too many tries with this link. Ask your agency admin for a new one.' using errcode = 'P0001';
  end if;
  if ip <> '' and (select count(*) from private.claim_attempts c where c.ip_hash = ip and c.at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many tries from this network. Try again in an hour.' using errcode = 'P0001';
  end if;
  insert into private.claim_attempts (token_hash, ip_hash) values (h, ip);
  delete from private.claim_attempts c where c.at < now() - interval '30 days';
end $$;

-- Old email invites (no token) still become memberships on sign-in; the role merge now never lowers.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare e text := (select lower(email) from auth.users where id = auth.uid()); n integer := 0; i record; cur public.memberships; newrole text;
begin
  if auth.uid() is null then return 0; end if;
  for i in select * from public.invites v where lower(v.email) = e and v.accepted_at is null and v.revoked_at is null and v.token_hash is null
             and exists (select 1 from public.agencies a where a.id = v.agency_id and a.status = 'active') loop
    select * into cur from public.memberships m where m.agency_id = i.agency_id and m.user_id = auth.uid();
    newrole := case when found and cur.status = 'active' and private.role_rank(cur.role) >= private.role_rank(i.role) then cur.role else i.role end;
    insert into public.memberships (agency_id, user_id, role, status, approved_by)
    values (i.agency_id, auth.uid(), newrole, 'active', i.invited_by)
    on conflict (agency_id, user_id) do update set role = excluded.role, status = 'active', approved_by = excluded.approved_by;
    update public.invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- For the accept-invite edge function only (service role): the invite's real
-- email and whether that email already has an account. Never granted to
-- anon or authenticated.
create or replace function public.invite_claim_info(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i public.invites; a public.agencies; u auth.users;
begin
  select * into i from public.invites v where v.token_hash = private.token_hash(token);
  if not found then return jsonb_build_object('state', 'unknown'); end if;
  select * into a from public.agencies where id = i.agency_id;
  select * into u from auth.users x where lower(x.email) = lower(i.email) limit 1;
  return jsonb_build_object(
    'state', case when i.accepted_at is not null then 'used' when i.revoked_at is not null then 'revoked'
                  when i.expires_at <= now() then 'expired' when a.status <> 'active' then 'inactive' else 'valid' end,
    'invite_id', i.id, 'email', i.email, 'role', i.role, 'invited_name', i.invited_name, 'agency_name', a.name,
    'account_exists', u.id is not null, 'account_id', u.id,
    'account_confirmed', u.email_confirmed_at is not null, 'account_signed_in', u.last_sign_in_at is not null);
end $$;

-- ── developer console ───────────────────────────────────────────────────
create or replace function public.dev_agencies() returns table (id uuid, name text, kind text, county text, state text, status text, created_at timestamptz,
  members bigint, admins bigint, pending_invites bigint, my_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_dev();
  return query
  select a.id, a.name, a.kind, a.county, a.state, a.status, a.created_at,
    (select count(*) from public.memberships m where m.agency_id = a.id and m.status = 'active'),
    (select count(*) from public.memberships m where m.agency_id = a.id and m.status = 'active' and m.role = 'admin'),
    (select count(*) from public.invites i where i.agency_id = a.id and i.accepted_at is null and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())),
    (select m.role from public.memberships m where m.agency_id = a.id and m.user_id = auth.uid() and m.status = 'active')
  from public.agencies a order by a.name;
end $$;

-- Reading an agency cannot be caught by a trigger, so the console says so here.
create or replace function public.open_agency(agency uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.need_dev();
  if not exists (select 1 from public.agencies a where a.id = agency) then raise exception 'No such agency' using errcode = 'P0002'; end if;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select u.email from auth.users u where u.id = auth.uid()), agency, 'agencies', agency::text, 'open', '{"via":"developer console"}'::jsonb,
          not exists (select 1 from public.memberships m where m.agency_id = agency and m.user_id = auth.uid() and m.status = 'active'));
end $$;

-- What deleting an agency would take with it: row counts in every table whose
-- rows go when the agency goes (found from the foreign keys, so tables added
-- later are counted too).
create or replace function public.dev_agency_footprint(agency uuid) returns table (tbl text, col text, n bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  perform private.need_dev();
  for r in select c.conrelid::regclass as t, att.attname as c2
           from pg_constraint c join pg_attribute att on att.attrelid = c.conrelid and att.attnum = c.conkey[1]
           where c.contype = 'f' and c.confrelid = 'public.agencies'::regclass and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
           order by 1, 2 loop
    tbl := regexp_replace(r.t::text, '^public\.', ''); col := r.c2;
    execute format('select count(*) from %s where %I = $1', r.t, r.c2) into n using agency;
    return next;
  end loop;
end $$;

-- Delete an agency and everything it owns. The exact name must be typed. A
-- developer cannot delete the only agency their own account belongs to.
create or replace function public.dev_delete_agency(agency uuid, typed_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.agencies; fp jsonb;
begin
  perform private.need_dev();
  select * into a from public.agencies x where x.id = agency for update;
  if not found then raise exception 'No such agency' using errcode = 'P0002'; end if;
  if typed_name is distinct from a.name then raise exception 'Type the name exactly ("%") to delete it', a.name using errcode = '22023'; end if;
  if exists (select 1 from public.memberships m where m.agency_id = a.id and m.user_id = auth.uid() and m.status = 'active')
     and not exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.status = 'active' and m.agency_id <> a.id) then
    raise exception 'This is the only agency your own account belongs to. Join another agency first, or have another developer delete it.' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_object_agg(f.tbl || case when f.col <> 'agency_id' then '.' || f.col else '' end, f.n), '{}'::jsonb) into fp
  from public.dev_agency_footprint(a.id) f where f.n > 0;
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select u.email from auth.users u where u.id = auth.uid()), a.id, 'agencies', a.id::text, 'purge',
          jsonb_build_object('name', a.name, 'county', a.county, 'deleted_rows', fp), true);
  delete from public.agencies x where x.id = a.id;
  return jsonb_build_object('name', a.name, 'deleted_rows', fp);
end $$;

-- Find people by part of their email, with their memberships.
create or replace function public.dev_find_user(q text) returns table (user_id uuid, email text, display_name text, created_at timestamptz,
  last_sign_in_at timestamptz, developer boolean, memberships jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare pat text;
begin
  perform private.need_dev();
  if length(trim(coalesce(q, ''))) < 3 then raise exception 'Type at least 3 characters of the email' using errcode = '22023'; end if;
  pat := '%' || replace(replace(replace(lower(trim(q)), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  select u.id, u.email::text, coalesce(p.display_name, ''), u.created_at, u.last_sign_in_at,
    exists (select 1 from private.platform_admins d where d.user_id = u.id),
    coalesce((select jsonb_agg(jsonb_build_object('agency_id', a.id, 'agency', a.name, 'agency_status', a.status, 'role', m.role, 'status', m.status) order by a.name)
              from public.memberships m join public.agencies a on a.id = m.agency_id where m.user_id = u.id), '[]'::jsonb)
  from auth.users u left join public.profiles p on p.user_id = u.id
  where lower(u.email) like pat
  order by u.email limit 50;
end $$;

create or replace function public.dev_developers() returns table (user_id uuid, email text, display_name text, added_at timestamptz, added_by_email text, mfa boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_dev();
  return query
  select d.user_id, u.email::text, coalesce(p.display_name, ''), d.created_at, (select b.email::text from auth.users b where b.id = d.added_by),
    exists (select 1 from auth.mfa_factors f where f.user_id = d.user_id and f.status = 'verified')
  from private.platform_admins d join auth.users u on u.id = d.user_id left join public.profiles p on p.user_id = d.user_id
  order by d.created_at;
end $$;

-- Add a developer: an existing account, its email typed twice.
create or replace function public.add_developer(email text, confirm_email text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(add_developer.email, ''))); uid uuid;
begin
  perform private.need_dev();
  if e = '' or e <> lower(trim(coalesce(confirm_email, ''))) then raise exception 'The two emails do not match' using errcode = '22023'; end if;
  select u.id into uid from auth.users u where lower(u.email) = e;
  if uid is null then raise exception 'No account has that email. They need an account first: invite them to an agency.' using errcode = 'P0002'; end if;
  insert into private.platform_admins (user_id, added_by) values (uid, auth.uid()) on conflict do nothing;
  if not found then raise exception 'That account is already a developer' using errcode = 'P0001'; end if;
  insert into public.audit_log (user_id, user_email, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select u.email from auth.users u where u.id = auth.uid()), 'platform_admins', uid::text, 'add', jsonb_build_object('email', e), true);
  return uid;
end $$;

-- Remove a developer, never the last one.
create or replace function public.remove_developer(dev_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare e text;
begin
  perform private.need_dev();
  lock table private.platform_admins in share row exclusive mode;
  if not exists (select 1 from private.platform_admins where user_id = dev_user) then raise exception 'That account is not a developer' using errcode = 'P0002'; end if;
  if (select count(*) from private.platform_admins) <= 1 then raise exception 'This is the last developer. Add another before removing this one.' using errcode = 'P0001'; end if;
  select u.email into e from auth.users u where u.id = dev_user;
  delete from private.platform_admins where user_id = dev_user;
  insert into public.audit_log (user_id, user_email, tbl, row_id, action, changes, as_developer)
  values (auth.uid(), (select u.email from auth.users u where u.id = auth.uid()), 'platform_admins', dev_user::text, 'remove', jsonb_build_object('email', e), true);
end $$;

-- ── grants ──────────────────────────────────────────────────────────────
revoke execute on function public.my_access(), public.create_invite(uuid, text, text, text, boolean), public.resend_invite(uuid), public.invite_sent(uuid, text),
  public.revoke_invite(uuid), public.invite_info(text), public.accept_invite(text), public.accept_invites(), public.invite_claim_info(text),
  public.accept_invite_for(text, uuid), public.claim_check(text, text),
  public.dev_agencies(), public.open_agency(uuid), public.dev_agency_footprint(uuid), public.dev_delete_agency(uuid, text), public.dev_find_user(text),
  public.dev_developers(), public.add_developer(text, text), public.remove_developer(uuid) from public, anon, authenticated;
grant execute on function public.my_access(), public.create_invite(uuid, text, text, text, boolean), public.resend_invite(uuid), public.invite_sent(uuid, text),
  public.revoke_invite(uuid), public.accept_invite(text), public.accept_invites(),
  public.dev_agencies(), public.open_agency(uuid), public.dev_agency_footprint(uuid), public.dev_delete_agency(uuid, text), public.dev_find_user(text),
  public.dev_developers(), public.add_developer(text, text), public.remove_developer(uuid) to authenticated;
-- The accept page asks about a link before anyone signs in.
grant execute on function public.invite_info(text) to anon, authenticated;
-- The edge function (service role) only.
grant execute on function public.invite_claim_info(text), public.accept_invite_for(text, uuid), public.claim_check(text, text) to service_role;
-- Trigger functions are not called directly.
revoke execute on function private.audit(), private.keep_an_admin(), private.new_user() from public, anon, authenticated;
