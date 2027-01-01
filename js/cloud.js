// The shared database (Supabase): sign-in by emailed link, the agencies you
// belong to, and calls the Agencies and Resource Inventory pages make. Unlike
// the rest of the toolkit, which keeps data in this browser only, what goes
// through here is stored on the server and protected by database rules: each
// person signs in, and the rules decide what they can see and change.
//
// The URL and publishable key are meant to be public; the row level security
// rules in supabase/migrations are what protect the data.
/* global supabase */
import { viewAsMembership } from './accountlib.js';
export const SUPABASE_URL = 'https://ocpbrjypciqerbdlchue.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_nC5Y9QiNO_nE3tDjDy-osw_nus2SNqa';
export const CLOUD_NOTE = 'Stored on the shared server, not just this browser. You see your own agency and the agencies yours has a signed sharing agreement with.';

let client = null;
/** The Supabase client, made once. Needs vendor/supabase.js loaded first. */
export function db() {
  if (client) return client;
  if (!globalThis.supabase?.createClient) throw new Error('The sign-in library did not load. Check the connection and reload.');
  client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', lock: pageLock } });
  return client;
}
const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

// The library's default lock uses the browser's Navigator Locks, which can wait
// forever in Safari (a blank page, nothing sent to the server). This lock only
// orders calls within the page and never waits longer than its timeout.
const locks = {};
export async function pageLock(name, acquireTimeout, fn) {
  const prev = locks[name] || Promise.resolve();
  let release; const mine = new Promise(r => { release = r; });
  locks[name] = prev.then(() => mine);
  const wait = acquireTimeout > 0 ? Math.min(acquireTimeout, 10000) : 10000;
  await Promise.race([prev, new Promise(r => setTimeout(r, wait))]);
  try { return await fn(); } finally { release(); }
}
/** Reject if p takes longer than ms, with a message a person can act on. */
export function within(p, ms, what = 'The server') {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} did not answer in ${Math.round(ms / 1000)} seconds. Check the connection and try again.`)), ms); })]).finally(() => clearTimeout(t));
}
export async function session() { const { data, error } = await db().auth.getSession(); fail(error); return data.session; }
export async function user() { return (await session())?.user || null; }
export function onAuth(cb) { return db().auth.onAuthStateChange((ev, s) => cb(ev, s)); }
/** Email a one-time sign-in link that comes back to this page. It never makes an account:
 *  accounts come only from an invite. `back` keeps the query (the accept page needs ?t=). */
export async function signIn(email, back = location.href.split('#')[0].split('?')[0]) {
  const { error } = await db().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: back, shouldCreateUser: false } });
  // An email with no account answers "Signups not allowed for otp". Say the same thing
  // either way, so the form does not tell strangers which emails have accounts.
  if (error && !/signups? not allowed|not found|user not/i.test(error.message || '')) fail(error);
}
export async function signInPassword(email, password) {
  const { data, error } = await db().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(/invalid login|invalid credentials/i.test(error.message || '') ? 'That email and password do not match an account. Check both and try again, or use Forgot password.' : (/not confirmed/i.test(error.message || '') ? 'This account is not finished yet. Open the invite link from your email.' : error.message));
  return data.session;
}
/** Email a password reset link that opens reset.html. Asked through a one-off client in
 *  implicit mode, so the link also works when opened on another device. */
export async function sendReset(email, to = new URL('reset.html', location.href).href) {
  const tmp = globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'emt-reset-request' } });
  const { error } = await tmp.auth.resetPasswordForEmail(email.trim(), { redirectTo: to });
  if (error && (error.status === 429 || /rate|too many/i.test(error.message || ''))) throw new Error('Too many requests. Wait a minute and try again.');
}
export async function signOut(scope = 'local') {
  // Forget this device's session even if the server cannot be reached.
  try { const { error } = await within(db().auth.signOut({ scope }), 8000, 'Sign out'); fail(error); }
  finally { try { localStorage.removeItem(AUTH_KEY); } catch { /* none */ } access.p = null; }
}

/** Where Supabase keeps the session in this browser. */
export const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
export function hasStoredSession() { try { return !!localStorage.getItem(AUTH_KEY); } catch { return false; } }
/** Load vendor/supabase.js when a page did not include it (the sign-in gate on local pages). */
export function loadLib() {
  if (globalThis.supabase?.createClient) return Promise.resolve();
  return loadLib.p ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('vendor/supabase.js', document.baseURI).href;
    s.onload = () => res(); s.onerror = () => { loadLib.p = null; rej(new Error('The sign-in library did not load. Check the connection and reload.')); };
    document.head.append(s);
  });
}
/** Who I am to the server: developer or not, MFA level, every membership. Once per page load. */
export function access({ fresh = false } = {}) {
  if (fresh) access.p = null;
  return access.p ||= rpc('my_access').catch((e) => { access.p = null; throw e; });
}
/** Call an edge function as the signed-in person (or anonymously). Returns { status, body }. */
export async function fn(name, body, { anon = false } = {}) {
  const tok = anon ? null : (await session())?.access_token;
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST',
    headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) });
  let out = null; try { out = await r.json(); } catch { /* not json */ }
  return { status: r.status, body: out };
}

/** "View as" (developer only): kept for this tab, honored only after the server says this account is a developer. */
export function viewAs() { try { return JSON.parse(sessionStorage.getItem('emt:viewAs') || 'null'); } catch { return null; } }
export function setViewAs(v) { try { if (v) sessionStorage.setItem('emt:viewAs', JSON.stringify(v)); else sessionStorage.removeItem('emt:viewAs'); } catch { /* none */ } }

export async function rpc(fn, args = {}) { const { data, error } = await db().rpc(fn, args); fail(error); return data; }
export async function select(table, build = (q) => q) { const { data, error } = await build(db().from(table).select('*')); fail(error); return data || []; }
export async function insert(table, row) { const { data, error } = await db().from(table).insert(row).select().single(); fail(error); return data; }
export async function update(table, match, row) { let q = db().from(table).update(row); for (const [k, v] of Object.entries(match)) q = q.eq(k, v); const { data, error } = await q.select(); fail(error); if (!data?.length) throw new Error('Not saved: you may not have permission to change this.'); return data[0]; }
export async function remove(table, match) { let q = db().from(table).delete(); for (const [k, v] of Object.entries(match)) q = q.eq(k, v); const { error } = await q; fail(error); }

/** My memberships with each agency, after turning any old email invites into memberships.
 *  A developer using "View as" gets the one membership they chose to look through instead. */
export async function myAgencies() {
  await rpc('accept_invites').catch(() => 0);
  const u = await user(); if (!u) return [];
  const va = viewAs();
  if (va) { const a = await access().catch(() => null); const m = viewAsMembership(a, va); if (m) return [m]; }
  // custom_role: what an Agency User may do, area by area (server change 0013). A server without it answers without.
  let { data, error } = await db().from('memberships').select('agency_id, role, status, custom_role_id, agencies(id, name, kind, county, status), custom_role:agency_roles(id, name, perms, home)').eq('user_id', u.id);
  if (error) ({ data, error } = await db().from('memberships').select('agency_id, role, status, agencies(id, name, kind, county, status)').eq('user_id', u.id));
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
export const ROLES = { admin: 'Agency Admin (everything for the agency; approves people, sets roles, signs agreements)', editor: 'Agency User (what the agency admin allows)', viewer: 'Agency User, view only', partner: 'Partner (sees only what the EOC publishes to partners; sends requests)' };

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
