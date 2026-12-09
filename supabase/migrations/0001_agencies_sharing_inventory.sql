-- EM Toolkit shared database: agencies, people's access, sharing agreements
-- between agencies, the resource inventory, and an audit log.
--
-- Access model
--   * Platform admins (the developer) create agencies and invite each agency's
--     first admin. They manage access only: they get no read access to any
--     agency's inventory through these rules.
--   * Agency admins approve their own people and set roles (admin, editor, viewer).
--   * Two agencies see each other's inventory only after both sign a sharing
--     agreement. Either side can propose; an admin of each side signs.
--   * Names, phones and qualification records of people stay inside the owning
--     agency. Linked agencies see counts of each qualification, not names.

create extension if not exists pgcrypto;
create schema if not exists private;
grant usage on schema private to authenticated;

-- ── tables ──────────────────────────────────────────────────────────────
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- One-time code that makes the first platform admin; deleted when used.
create table private.bootstrap (token_hash text primary key, created_at timestamptz not null default now());

create table public.agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 1),
  kind text not null default 'fire' check (kind in ('fire','esd','le','ems','em','publicworks','forestry','health','utility','school','ngo','private','state','federal','other')),
  county text not null default '',
  status text not null default 'active' check (status in ('active','suspended')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, county)
);

create table public.memberships (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('admin','editor','viewer')),
  status text not null default 'pending' check (status in ('pending','active','removed')),
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (agency_id, user_id)
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  role text not null default 'editor' check (role in ('admin','editor','viewer')),
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id)
);
create index on public.invites (lower(email)) where accepted_at is null;

create table public.agreement_texts (
  version text primary key,
  body text not null,
  sha256 text not null,
  created_at timestamptz not null default now()
);

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  agency_a uuid not null references public.agencies(id) on delete cascade, -- the side that proposed
  agency_b uuid not null references public.agencies(id) on delete cascade,
  text_version text not null references public.agreement_texts(version),
  text_sha256 text not null,
  status text not null default 'proposed' check (status in ('proposed','active','declined','withdrawn','revoked')),
  a_signed_by uuid references auth.users(id), a_signer_name text, a_signer_title text, a_signer_email text, a_signed_at timestamptz,
  b_signed_by uuid references auth.users(id), b_signer_name text, b_signer_title text, b_signer_email text, b_signed_at timestamptz,
  ended_by uuid references auth.users(id), ended_at timestamptz, ended_reason text,
  created_at timestamptz not null default now(),
  check (agency_a <> agency_b)
);
-- At most one open or active agreement between a pair, whichever side proposed.
create unique index agreements_one_live on public.agreements (least(agency_a, agency_b), greatest(agency_a, agency_b)) where status in ('proposed','active');

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  kind text not null check (kind in ('apparatus','equipment','capability','staffing')),
  category text not null default '',
  type text not null default '',          -- NWCG or FEMA type, e.g. 'Type 6'
  name text not null default '',          -- unit id or capability name, e.g. 'Brush 21'
  qty integer not null default 1 check (qty >= 0),
  station text not null default '',
  status text not null default 'in_service' check (status in ('in_service','out_of_service','committed','reserve')),
  availability text not null default 'local' check (availability in ('available','limited','local','unavailable')),
  available_until timestamptz,
  response_min integer check (response_min is null or response_min >= 0),
  details jsonb not null default '{}'::jsonb,
  notes text not null default '',
  lat double precision, lon double precision,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on public.resources (agency_id) where deleted_at is null;

-- People and their qualifications: owning agency only.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  name text not null,
  phone text not null default '',
  quals text[] not null default '{}',
  red_card text not null default '' check (red_card in ('','current','expired','none')),
  red_card_expires date,
  status text not null default 'available' check (status in ('available','limited','unavailable','deployed')),
  notes text not null default '',
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on public.people (agency_id) where deleted_at is null;

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  user_email text,
  agency_id uuid,
  tbl text not null,
  row_id text,
  action text not null,
  changes jsonb
);
create index on public.audit_log (agency_id, at desc);

-- ── helpers (security definer, in the unexposed schema) ───────────────────
create or replace function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins where user_id = (select auth.uid()));
$$;
create or replace function private.my_agencies(roles text[] default array['admin','editor','viewer']) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.agency_id from public.memberships m join public.agencies a on a.id = m.agency_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and a.status = 'active' and m.role = any(roles);
$$;
create or replace function private.linked_agencies() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select case when g.agency_a = m then g.agency_b else g.agency_a end
  from public.agreements g, private.my_agencies() m
  where g.status = 'active' and (g.agency_a = m or g.agency_b = m);
$$;
create or replace function private.can_see(agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select agency in (select private.my_agencies()) or agency in (select private.linked_agencies());
$$;
grant execute on all functions in schema private to authenticated;

-- ── triggers: stamps and audit ───────────────────────────────────────────
create or replace function private.stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_table_name in ('resources','people') then
    new.updated_by := auth.uid();
    if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now();
    else new.created_by := old.created_by; new.created_at := old.created_at; end if;
    if tg_op = 'UPDATE' and new.agency_id <> old.agency_id then raise exception 'A record cannot move to another agency'; end if;
  end if;
  return new;
end $$;
create trigger stamp before insert or update on public.resources for each row execute function private.stamp();
create trigger stamp before insert or update on public.people for each row execute function private.stamp();
create trigger stamp before update on public.profiles for each row execute function private.stamp();
create trigger stamp before update on public.memberships for each row execute function private.stamp();
create trigger stamp before update on public.agencies for each row execute function private.stamp();

create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end; ch jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', r -> k)) into ch
    from jsonb_object_keys(r) k where (o -> k) is distinct from (r -> k) and k not in ('updated_at','updated_by');
  else ch := r; end if;
  if tg_table_name = 'people' then ch := ch - 'phone'; end if;  -- keep phone numbers out of the log
  insert into public.audit_log (user_id, user_email, agency_id, tbl, row_id, action, changes)
  values (auth.uid(), (select email from auth.users where id = auth.uid()),
          coalesce((r ->> 'agency_id')::uuid, (r ->> 'agency_a')::uuid, (r ->> 'id')::uuid),
          tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), ch);
  return coalesce(new, old);
end $$;
create trigger audit after insert or update or delete on public.resources for each row execute function private.audit();
create trigger audit after insert or update or delete on public.people for each row execute function private.audit();
create trigger audit after insert or update or delete on public.memberships for each row execute function private.audit();
create trigger audit after insert or update or delete on public.agreements for each row execute function private.audit();
create trigger audit after insert or update or delete on public.agencies for each row execute function private.audit();
create trigger audit after insert or update or delete on public.invites for each row execute function private.audit();

-- A profile for each new account.
create or replace function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (user_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_user();

-- ── row level security ───────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.agencies enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;
alter table public.agreement_texts enable row level security;
alter table public.agreements enable row level security;
alter table public.resources enable row level security;
alter table public.people enable row level security;
alter table public.audit_log enable row level security;

revoke all on all tables in schema public from anon;
grant select, insert, update on public.profiles, public.agencies, public.memberships, public.invites, public.resources, public.people to authenticated;
grant delete on public.invites to authenticated;
grant select on public.agreement_texts, public.agreements, public.audit_log to authenticated;

-- profiles: your own; names of people in your agencies; admins see who asked to join.
create policy "own profile" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "profiles of my agencies" on public.profiles for select to authenticated using (
  (select private.is_platform_admin()) or exists (select 1 from public.memberships m where m.user_id = profiles.user_id and m.agency_id in (select private.my_agencies())));

-- agencies: every signed-in person sees the list (to ask to join or propose a link).
create policy "list agencies" on public.agencies for select to authenticated using (true);
create policy "platform admin adds" on public.agencies for insert to authenticated with check ((select private.is_platform_admin()));
create policy "platform admin or agency admin edits" on public.agencies for update to authenticated
  using ((select private.is_platform_admin()) or id in (select private.my_agencies(array['admin'])))
  with check ((select private.is_platform_admin()) or (id in (select private.my_agencies(array['admin'])) and status = 'active'));

-- memberships
create policy "see memberships" on public.memberships for select to authenticated using (
  user_id = (select auth.uid()) or agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
create policy "ask to join" on public.memberships for insert to authenticated with check (
  (user_id = (select auth.uid()) and status = 'pending' and role = 'viewer')
  or agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
create policy "admins approve and set roles" on public.memberships for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()))
  with check (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));

-- invites
create policy "admins see invites" on public.invites for select to authenticated using (
  agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));
create policy "admins invite" on public.invites for insert to authenticated with check (
  (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin())) and invited_by = (select auth.uid()));
create policy "admins cancel invites" on public.invites for delete to authenticated using (
  accepted_at is null and (agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin())));

-- agreements: the parties see them; changes go through the functions below.
create policy "read agreement texts" on public.agreement_texts for select to authenticated using (true);
create policy "parties see agreements" on public.agreements for select to authenticated using (
  agency_a in (select private.my_agencies()) or agency_b in (select private.my_agencies()));

-- resources: members and linked agencies see; editors and admins of the owner change.
create policy "see resources" on public.resources for select to authenticated using ((select private.can_see(agency_id)));
create policy "add resources" on public.resources for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])));
create policy "edit resources" on public.resources for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])));

-- people: the owning agency only.
create policy "see own people" on public.people for select to authenticated using (agency_id in (select private.my_agencies()));
create policy "add people" on public.people for insert to authenticated with check (agency_id in (select private.my_agencies(array['admin','editor'])));
create policy "edit people" on public.people for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])));

-- audit: an agency's admins read its own trail.
create policy "admins read the audit log" on public.audit_log for select to authenticated using (
  agency_id in (select private.my_agencies(array['admin'])) or (select private.is_platform_admin()));

-- ── functions the app calls ──────────────────────────────────────────────
-- Claim platform admin once with the bootstrap code.
create or replace function public.claim_platform_admin(code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h text := encode(extensions.digest(code, 'sha256'), 'hex');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from private.bootstrap where token_hash = h;
  if not found then return false; end if;
  insert into private.platform_admins (user_id) values (auth.uid()) on conflict do nothing;
  insert into public.audit_log (user_id, user_email, tbl, action) values (auth.uid(), (select email from auth.users where id = auth.uid()), 'platform_admins', 'claim');
  return true;
end $$;

create or replace function public.am_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_platform_admin(); $$;

-- Turn invites sent to my email into memberships.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare e text := (select lower(email) from auth.users where id = auth.uid()); n integer := 0; i record;
begin
  if auth.uid() is null then return 0; end if;
  for i in select * from public.invites where lower(email) = e and accepted_at is null loop
    insert into public.memberships (agency_id, user_id, role, status, approved_by)
    values (i.agency_id, auth.uid(), i.role, 'active', i.invited_by)
    on conflict (agency_id, user_id) do update set role = excluded.role, status = 'active', approved_by = excluded.approved_by;
    update public.invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Propose a sharing agreement and sign it for my agency in one step.
create or replace function public.propose_agreement(mine uuid, other uuid, version text, signer_name text, signer_title text, sha text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.agreement_texts; new_id uuid;
begin
  if mine not in (select private.my_agencies(array['admin'])) then raise exception 'Only an admin of your agency can propose and sign'; end if;
  if not exists (select 1 from public.agencies where id = other and status = 'active') then raise exception 'That agency is not active'; end if;
  select * into t from public.agreement_texts where agreement_texts.version = propose_agreement.version;
  if not found or t.sha256 <> sha then raise exception 'The agreement text has changed; reload and read it again'; end if;
  if length(trim(coalesce(signer_name, ''))) < 3 then raise exception 'Type your full name to sign'; end if;
  insert into public.agreements (agency_a, agency_b, text_version, text_sha256, a_signed_by, a_signer_name, a_signer_title, a_signer_email, a_signed_at)
  values (mine, other, t.version, t.sha256, auth.uid(), trim(signer_name), trim(coalesce(signer_title, '')), (select email from auth.users where id = auth.uid()), now())
  returning agreements.id into new_id;
  return new_id;
end $$;

-- Counter-sign (the other party's admin), decline, withdraw or revoke.
create or replace function public.act_on_agreement(agreement uuid, act text, signer_name text default null, signer_title text default null, sha text default null, reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.agreements; admin_of uuid[] := array(select private.my_agencies(array['admin']));
begin
  select * into g from public.agreements where id = agreement for update;
  if not found then raise exception 'No such agreement'; end if;
  if act = 'sign' then
    if g.status <> 'proposed' or not (g.agency_b = any(admin_of)) then raise exception 'Only an admin of the invited agency can sign a proposed agreement'; end if;
    if sha is distinct from g.text_sha256 then raise exception 'The agreement text does not match what was proposed'; end if;
    if length(trim(coalesce(signer_name, ''))) < 3 then raise exception 'Type your full name to sign'; end if;
    update public.agreements set status = 'active', b_signed_by = auth.uid(), b_signer_name = trim(signer_name), b_signer_title = trim(coalesce(signer_title, '')),
      b_signer_email = (select email from auth.users where id = auth.uid()), b_signed_at = now() where id = agreement;
    return 'active';
  elsif act = 'decline' and g.status = 'proposed' and g.agency_b = any(admin_of) then
    update public.agreements set status = 'declined', ended_by = auth.uid(), ended_at = now(), ended_reason = reason where id = agreement; return 'declined';
  elsif act = 'withdraw' and g.status = 'proposed' and g.agency_a = any(admin_of) then
    update public.agreements set status = 'withdrawn', ended_by = auth.uid(), ended_at = now(), ended_reason = reason where id = agreement; return 'withdrawn';
  elsif act = 'revoke' and g.status = 'active' and (g.agency_a = any(admin_of) or g.agency_b = any(admin_of)) then
    update public.agreements set status = 'revoked', ended_by = auth.uid(), ended_at = now(), ended_reason = reason where id = agreement; return 'revoked';
  end if;
  raise exception 'That action is not allowed for you on this agreement';
end $$;

-- What linked agencies may see of people: counts by qualification and status, no names.
create or replace function public.qual_counts() returns table (agency_id uuid, qual text, total bigint, available bigint, red_card_current bigint)
language sql stable security definer set search_path = '' as $$
  select p.agency_id, q, count(*), count(*) filter (where p.status = 'available'),
         count(*) filter (where p.red_card = 'current' and (p.red_card_expires is null or p.red_card_expires >= current_date))
  from public.people p, unnest(p.quals) q
  where p.deleted_at is null and private.can_see(p.agency_id)
  group by p.agency_id, q;
$$;

-- Members of an agency with names, for its admins (auth.users is not exposed).
create or replace function public.agency_members(agency uuid) returns table (user_id uuid, email text, display_name text, title text, role text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email, p.display_name, p.title, m.role, m.status, m.created_at
  from public.memberships m join auth.users u on u.id = m.user_id left join public.profiles p on p.user_id = m.user_id
  where m.agency_id = agency and (agency in (select private.my_agencies(array['admin'])) or private.is_platform_admin());
$$;

revoke execute on function public.claim_platform_admin(text), public.am_platform_admin(), public.accept_invites(), public.propose_agreement(uuid, uuid, text, text, text, text), public.act_on_agreement(uuid, text, text, text, text, text), public.qual_counts(), public.agency_members(uuid) from anon, public;
grant execute on function public.claim_platform_admin(text), public.am_platform_admin(), public.accept_invites(), public.propose_agreement(uuid, uuid, text, text, text, text), public.act_on_agreement(uuid, text, text, text, text, text), public.qual_counts(), public.agency_members(uuid) to authenticated;
