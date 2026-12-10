-- Shared bulletins: a briefing (burn ban update, fire weather analysis, red
-- flag notice) posted by one agency for its own members and for partner
-- agencies it has an active sharing agreement with, plus read receipts.
--
-- What this is not: it does not send email or push notifications, and a row
-- here does not mean anyone has seen it. A read receipt is written only when a
-- signed-in person opens the bulletin, so receipts show who opened it, never
-- "delivered".
--
-- Access
--   * Members (admin, editor, viewer) of the sending agency read its bulletins.
--     Admins and editors post and withdraw them.
--   * Members of a recipient agency (any role, partner included) read a
--     bulletin only while their agency is listed in recipient_agencies AND the
--     two agencies have an active sharing agreement. Revoking the agreement
--     ends that access.
--   * Partner-role members of the sending agency read it only when to_partners
--     is set (the same people who see Partner View posts).
--   * A posted bulletin is a record of what was sent: its content cannot be
--     changed afterwards, only withdrawn (deleted_at).
--   * File contents are never stored: attachments holds names, types and sizes.

create table public.bulletins (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  title text not null check (length(trim(title)) > 0 and length(title) <= 300),
  -- Sanitized by the client (a small tag list). The checks below refuse the
  -- obvious unsafe markup as a second line; readers sanitize again on display.
  body_html text not null default '' check (
    length(body_html) <= 200000
    and body_html !~* '<\s*/?\s*(script|style|iframe|object|embed|svg|math|form|img|link|meta|base)\M'
    and body_html !~* '\son[a-z]+\s*='
    and body_html !~* 'href\s*=\s*["'']?\s*(javascript|vbscript|data)\s*:'),
  audiences text[] not null default '{}' check (cardinality(audiences) <= 40),
  recipient_agencies uuid[] not null default '{}' check (cardinality(recipient_agencies) <= 200),
  to_partners boolean not null default false,
  exercise boolean not null default false,
  incident_id text not null default '' check (length(incident_id) <= 80),   -- the incident id on the sender's device
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array' and pg_column_size(attachments) <= 20000),
  sent_by uuid,                                                             -- stamped from auth.uid(), never from the client
  sent_by_name text not null default '' check (length(sent_by_name) <= 120), -- typed by the sender, not verified
  created_by uuid, updated_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on public.bulletins (agency_id, created_at desc) where deleted_at is null;
create index on public.bulletins using gin (recipient_agencies);

create table public.bulletin_reads (
  bulletin_id uuid not null references public.bulletins(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (bulletin_id, user_id)
);
create index on public.bulletin_reads (user_id);

-- ── helpers ─────────────────────────────────────────────────────────────
-- True when the two agencies are both active and have an active sharing agreement.
create or replace function private.agencies_linked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.agreements g where g.status = 'active'
    and ((g.agency_a = a and g.agency_b = b) or (g.agency_a = b and g.agency_b = a)))
    and (select count(*) from public.agencies x where x.id in (a, b) and x.status = 'active') = 2;
$$;
-- Every listed recipient is linked to the sender (or is the sender).
create or replace function private.all_linked(sender uuid, recips uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from unnest(coalesce(recips, '{}')) r where r <> sender and not private.agencies_linked(sender, r));
$$;
-- The caller belongs (any role) to a listed recipient agency that is still linked to the sender.
create or replace function private.recipient_reads(sender uuid, recips uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(coalesce(recips, '{}')) r
    where r in (select private.my_agencies(array['admin','editor','viewer','partner'])) and private.agencies_linked(sender, r));
$$;
create or replace function private.can_read_bulletin(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bulletins x where x.id = b and x.deleted_at is null and (
    x.agency_id in (select private.my_agencies())
    or (x.to_partners and x.agency_id in (select private.my_agencies(array['partner'])))
    or private.recipient_reads(x.agency_id, x.recipient_agencies)));
$$;
grant execute on function private.agencies_linked(uuid, uuid), private.all_linked(uuid, uuid[]), private.recipient_reads(uuid, uuid[]), private.can_read_bulletin(uuid) to authenticated;

-- ── stamps, audit, and a posted bulletin stays as posted ────────────────
create trigger stamp before insert or update on public.bulletins for each row execute function private.stamp2();
create trigger audit after insert or update or delete on public.bulletins for each row execute function private.audit();

create or replace function private.bulletin_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.sent_by := auth.uid();
    new.deleted_at := null;
  else
    if (new.title, new.body_html, new.audiences, new.recipient_agencies, new.to_partners, new.exercise, new.incident_id, new.attachments, new.sent_by_name)
       is distinct from (old.title, old.body_html, old.audiences, old.recipient_agencies, old.to_partners, old.exercise, old.incident_id, old.attachments, old.sent_by_name) then
      raise exception 'A posted bulletin cannot be changed. Withdraw it and post a new one.';
    end if;
    new.sent_by := old.sent_by;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.bulletins for each row execute function private.bulletin_guard();

-- A receipt is stamped now by the server; the client cannot backdate it.
create or replace function private.read_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.user_id := auth.uid(); new.read_at := now(); return new; end $$;
create trigger stamp before insert on public.bulletin_reads for each row execute function private.read_stamp();
-- Receipts are not audited row by row: each is itself a fixed record of who opened what and when.

-- ── row level security ──────────────────────────────────────────────────
alter table public.bulletins enable row level security;
alter table public.bulletin_reads enable row level security;

-- New tables get every privilege for anon and authenticated by default. Narrow them.
revoke all on public.bulletins, public.bulletin_reads from anon, authenticated;
grant select on public.bulletins to authenticated;
grant insert (agency_id, title, body_html, audiences, recipient_agencies, to_partners, exercise, incident_id, attachments, sent_by_name) on public.bulletins to authenticated;
grant update (deleted_at) on public.bulletins to authenticated;
grant select on public.bulletin_reads to authenticated;
grant insert (bulletin_id) on public.bulletin_reads to authenticated;

create policy "members, partners and linked recipients read" on public.bulletins for select to authenticated using (
  agency_id in (select private.my_agencies())
  or (to_partners and agency_id in (select private.my_agencies(array['partner'])))
  or (deleted_at is null and private.recipient_reads(agency_id, recipient_agencies))
  or (select private.is_platform_admin()));
create policy "editors post to linked agencies" on public.bulletins for insert to authenticated with check (
  agency_id in (select private.my_agencies(array['admin','editor'])) and private.all_linked(agency_id, recipient_agencies));
create policy "editors withdraw" on public.bulletins for update to authenticated
  using (agency_id in (select private.my_agencies(array['admin','editor'])))
  with check (agency_id in (select private.my_agencies(array['admin','editor'])));

create policy "record my own read" on public.bulletin_reads for insert to authenticated with check (
  user_id = (select auth.uid()) and private.can_read_bulletin(bulletin_id));
create policy "see my reads, senders see theirs" on public.bulletin_reads for select to authenticated using (
  user_id = (select auth.uid())
  or bulletin_id in (select b.id from public.bulletins b where b.agency_id in (select private.my_agencies()))
  or (select private.is_platform_admin()));

-- Who opened a bulletin, for members of the sending agency: name and agency
-- (auth.users is not exposed; no email addresses are returned).
create or replace function public.bulletin_readers(bulletin uuid) returns table (user_id uuid, display_name text, agencies text, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.user_id, coalesce(nullif(p.display_name, ''), 'Name not set'),
         coalesce((select string_agg(a.name, ', ' order by a.name) from public.memberships m join public.agencies a on a.id = m.agency_id
                   where m.user_id = r.user_id and m.status = 'active' and (a.id = b.agency_id or a.id = any(b.recipient_agencies))), ''),
         r.read_at
  from public.bulletin_reads r join public.bulletins b on b.id = r.bulletin_id left join public.profiles p on p.user_id = r.user_id
  where r.bulletin_id = bulletin and b.agency_id in (select private.my_agencies())
  order by r.read_at;
$$;
revoke execute on function public.bulletin_readers(uuid) from anon, public;
grant execute on function public.bulletin_readers(uuid) to authenticated;
