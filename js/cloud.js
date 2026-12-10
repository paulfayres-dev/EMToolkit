// The shared database (Supabase): sign-in by emailed link, the agencies you
// belong to, and calls the Agencies and Resource Inventory pages make. Unlike
// the rest of the toolkit, which keeps data in this browser only, what goes
// through here is stored on the server and protected by database rules: each
// person signs in, and the rules decide what they can see and change.
//
// The URL and publishable key are meant to be public; the row level security
// rules in supabase/migrations are what protect the data.
/* global supabase */
export const SUPABASE_URL = 'https://ocpbrjypciqerbdlchue.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_nC5Y9QiNO_nE3tDjDy-osw_nus2SNqa';
export const CLOUD_NOTE = 'Stored on the shared server, not just this browser. You see your own agency and the agencies yours has a signed sharing agreement with.';

let client = null;
/** The Supabase client, made once. Needs vendor/supabase.js loaded first. */
export function db() {
  if (client) return client;
  if (!globalThis.supabase?.createClient) throw new Error('The sign-in library did not load. Check the connection and reload.');
  client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
  return client;
}
const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

export async function session() { const { data, error } = await db().auth.getSession(); fail(error); return data.session; }
export async function user() { return (await session())?.user || null; }
export function onAuth(cb) { return db().auth.onAuthStateChange((ev, s) => cb(ev, s)); }
/** Email a one-time sign-in link that comes back to this page. */
export async function signIn(email) {
  const back = location.href.split('#')[0].split('?')[0];
  const { error } = await db().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: back, shouldCreateUser: true } });
  fail(error);
}
export async function signOut() { const { error } = await db().auth.signOut(); fail(error); }

export async function rpc(fn, args = {}) { const { data, error } = await db().rpc(fn, args); fail(error); return data; }
export async function select(table, build = (q) => q) { const { data, error } = await build(db().from(table).select('*')); fail(error); return data || []; }
export async function insert(table, row) { const { data, error } = await db().from(table).insert(row).select().single(); fail(error); return data; }
export async function update(table, match, row) { let q = db().from(table).update(row); for (const [k, v] of Object.entries(match)) q = q.eq(k, v); const { data, error } = await q.select(); fail(error); if (!data?.length) throw new Error('Not saved: you may not have permission to change this.'); return data[0]; }
export async function remove(table, match) { let q = db().from(table).delete(); for (const [k, v] of Object.entries(match)) q = q.eq(k, v); const { error } = await q; fail(error); }

/** My memberships with each agency, after turning any invites to my email into memberships. */
export async function myAgencies() {
  await rpc('accept_invites').catch(() => 0);
  const u = await user(); if (!u) return [];
  const { data, error } = await db().from('memberships').select('agency_id, role, status, agencies(id, name, kind, county, status)').eq('user_id', u.id);
  fail(error);
  return (data || []).map(m => ({ ...m, agency: m.agencies })).sort((a, b) => (a.status !== 'active') - (b.status !== 'active') || a.agency.name.localeCompare(b.agency.name));
}

/** SHA-256 of text, hex: what the server stores for the agreement text. */
export async function sha256(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** Keep the last copy fetched, so the page can show it (marked with its time) when offline. */
export function cache(key, value) {
  try {
    if (value === undefined) { const x = JSON.parse(localStorage.getItem(`emt:cloud:${key}`) || 'null'); return x; }
    localStorage.setItem(`emt:cloud:${key}`, JSON.stringify({ at: new Date().toISOString(), value }));
  } catch { /* storage full or blocked */ }
  return null;
}

export const AGENCY_KINDS = { fire: 'Fire department', esd: 'Emergency services district', le: 'Law enforcement', ems: 'EMS', em: 'Emergency management', publicworks: 'Public works or road and bridge', forestry: 'Texas A&M Forest Service', health: 'Health', utility: 'Utility', school: 'School district', ngo: 'Volunteer or nonprofit', private: 'Private', state: 'State agency', federal: 'Federal agency', other: 'Other' };
export const ROLES = { admin: 'Admin (approves people, signs agreements)', editor: 'Editor (keeps the inventory)', viewer: 'Viewer (reads only)', partner: 'Partner (sees only what the EOC publishes to partners; sends requests)' };

/** The agency you are working as (when you belong to more than one), remembered in this browser.
 *  Staff pages skip partner memberships (a partner sees only Partner View); a person who is
 *  only a partner gets their partner membership, and the database rules show them nothing else. */
export function pickAgency(list, { partnerOk = false } = {}) {
  const act = list.filter(m => m.status === 'active');
  const pool = partnerOk ? act : (act.filter(m => m.role !== 'partner').length ? act.filter(m => m.role !== 'partner') : act);
  let id = null; try { id = localStorage.getItem('emt:cloudAgency'); } catch { /* none */ }
  return pool.find(m => m.agency_id === id) || pool[0] || null;
}
export function setAgency(id) { try { localStorage.setItem('emt:cloudAgency', id); } catch { /* none */ } }
