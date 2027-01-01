// Saving per person and inheriting per agency, once someone is signed in.
//
//   Profile: name, title, call sign, phone and personal preferences (units,
//   map area, "start the log as me") are saved to your own profile row on
//   the server (public.profiles). Signing in on any device brings them back;
//   signing in as someone else on a shared device replaces them, so one
//   person's details never carry over to the next.
//
//   Agency: the agency record (js/agency.js: name for public messages,
//   county, watch area, Operational Period, typing lists and the rest) is
//   saved to public.agency_settings by the agency's admins. Every member
//   reads it at sign-in and it becomes their default. Members who are not
//   admins see it but cannot change it (the server refuses, and Settings
//   shows the fields locked).
//
// Signed out, nothing here runs and everything stays on this device as before.
import * as C from './cloud.js';
import * as store from './store.js';

const UNITS_KEY = 'plumescope:units';
/** The personal preferences that travel with the profile. */
export const PREF_KEYS = ['myArea', 'myRadius', 'meFromProfile'];
const META = ['id', 'createdAt', 'updatedAt', 'deletedAt', 'agencyId', 'exercise'];

const ctx = { uid: null, email: '', agencyId: null, admin: false, basicOnly: false, ready: false };
export const context = () => ({ ...ctx });

// ── pure helpers (tested in test/usersync.test.mjs) ──
/** The device profile from a server row. */
export function profileFromRow(row = {}, { email = '', agencyName = '', uid = null } = {}) {
  return { name: row.display_name || '', title: row.title || '', callSign: row.call_sign || '', phone: row.phone || '', email, agency: agencyName, syncedFor: uid };
}
/** The server row from the device profile and preferences. basicOnly leaves out columns an older server lacks. */
export function rowFromProfile(p = {}, prefs = {}, basicOnly = false) {
  const r = { display_name: String(p.name || '').trim().slice(0, 120), title: String(p.title || '').trim().slice(0, 120) };
  if (basicOnly) return r;
  return { ...r, call_sign: String(p.callSign || '').trim().toUpperCase().slice(0, 20), phone: String(p.phone || '').trim().slice(0, 30), prefs };
}
/** This person's preferences from device settings and the units choice. */
export function prefsOf(settings = {}, units = '') {
  const o = {};
  for (const k of PREF_KEYS) if (settings[k] !== undefined) o[k] = settings[k];
  if (units) o.units = units;
  return o;
}
/** The agency record without this device's bookkeeping fields. */
export function agencyPayload(rec = {}) {
  const o = {}; for (const [k, v] of Object.entries(rec || {})) if (!META.includes(k)) o[k] = v; return o;
}
/**
 * Which profile wins at sign-in. The server's, unless this device holds an
 * unsynced profile from before sign-in existed (no syncedFor): then its
 * details fill only what the server has blank. Another person's synced
 * profile on this device is never used.
 */
export function mergeProfile(device = {}, server = {}) {
  if (device.syncedFor) return { ...server };
  const out = { ...server };
  for (const k of ['name', 'title', 'callSign', 'phone']) if (!out[k] && device[k]) out[k] = device[k];
  return out;
}

// ── talking to the server ──
const units = () => { try { return localStorage.getItem(UNITS_KEY) || ''; } catch { return ''; } };
const missingColumn = (e) => /column|schema cache|call_sign|prefs/i.test(e?.message || '');

/** At sign-in: bring this person's profile and their agency's settings to this device. */
export async function start({ uid, email = '', row = {}, agencyId = null, agencyName = '', admin = false }) {
  Object.assign(ctx, { uid, email, agencyId, admin, ready: false });
  if (!uid) return;
  // Profile.
  const server = profileFromRow(row, { email, agencyName, uid });
  const cur = store.settings().profile || {};
  const merged = { ...mergeProfile(cur, server), email, agency: agencyName || cur.agency || '', syncedFor: uid };
  const patch = { profile: merged, operator: merged.name };
  const prefs = row.prefs && typeof row.prefs === 'object' ? row.prefs : null;
  if (prefs && Object.keys(prefs).length) {
    for (const k of PREF_KEYS) if (prefs[k] !== undefined) patch[k] = prefs[k];
    if (prefs.units) { try { localStorage.setItem(UNITS_KEY, prefs.units); } catch { /* storage unavailable */ } }
  } else if (cur.syncedFor && cur.syncedFor !== uid) {
    for (const k of PREF_KEYS) patch[k] = undefined;   // the last person's choices do not carry over
  }
  const s = store.settings(), diff = Object.keys(patch).some(k => JSON.stringify(s[k]) !== JSON.stringify(patch[k]));
  if (diff) store.saveSettings(patch);
  ctx.basicOnly = !('call_sign' in row);
  // A profile filled from before sign-in, or preferences the server has never had: send them up once.
  const want = rowFromProfile(merged, prefsOf(store.settings(), units()), ctx.basicOnly);
  if (Object.keys(want).some(k => JSON.stringify(want[k]) !== JSON.stringify(k === 'prefs' ? (row.prefs || {}) : (row[k] ?? '')))) pushProfile({ now: true });
  // Agency.
  if (agencyId) await pullAgency().catch(() => {});
  ctx.ready = true;
}

let profT = null;
/** Save this person's profile and preferences to their account (debounced). */
export function pushProfile({ now = false } = {}) {
  if (!ctx.uid) return Promise.resolve(false);
  clearTimeout(profT);
  const go = async () => {
    const p = store.settings().profile || {}, prefs = prefsOf(store.settings(), units());
    try { await C.update('profiles', { user_id: ctx.uid }, rowFromProfile(p, prefs, ctx.basicOnly)); }
    catch (e) {
      if (ctx.basicOnly || !missingColumn(e)) throw e;
      ctx.basicOnly = true; await C.update('profiles', { user_id: ctx.uid }, rowFromProfile(p, prefs, true));
    }
    if (p.syncedFor !== ctx.uid) store.saveSettings({ profile: { ...p, syncedFor: ctx.uid } });
    window.dispatchEvent(new CustomEvent('emt:profilesaved'));
    return true;
  };
  if (now) return go().catch((e) => { window.dispatchEvent(new CustomEvent('emt:profilesavefail', { detail: e.message })); return false; });
  return new Promise((res) => { profT = setTimeout(() => go().then(res, (e) => { window.dispatchEvent(new CustomEvent('emt:profilesavefail', { detail: e.message })); res(false); }), 700); });
}

/** Replace this device's agency record with the agency's saved one. Admins seed it when the server has none. */
export async function pullAgency() {
  const rows = await C.select('agency_settings', q => q.eq('agency_id', ctx.agencyId));
  const row = rows?.[0];
  if (!row) { if (ctx.admin && Object.values(agencyPayload(store.list('agency')[0])).some(v => v !== '' && v != null)) await pushAgency({ now: true }); return; }
  const cur = store.list('agency')[0];
  const next = agencyPayload(row.settings);
  // Replace rather than merge, so a setting the admin cleared is cleared here too.
  if (JSON.stringify(agencyPayload(cur)) !== JSON.stringify(next)) {
    if (cur) store.remove('agency', cur.id);
    store.put('agency', next);
  }
  try { localStorage.setItem('emt:agencyFrom', JSON.stringify({ agencyId: ctx.agencyId, at: row.updated_at })); } catch { /* storage unavailable */ }
}

let agT = null;
/** Save the agency record for everyone in the agency (admins only; debounced). */
export function pushAgency({ now = false } = {}) {
  if (!ctx.uid || !ctx.agencyId || !ctx.admin) return Promise.resolve(false);
  clearTimeout(agT);
  const go = async () => {
    const settings = agencyPayload(store.list('agency')[0]);
    const { error } = await C.db().from('agency_settings').upsert({ agency_id: ctx.agencyId, settings }, { onConflict: 'agency_id' });
    if (error) throw new Error(error.message);
    window.dispatchEvent(new CustomEvent('emt:agencysynced'));
    return true;
  };
  const fail = (e) => { window.dispatchEvent(new CustomEvent('emt:agencysavefail', { detail: e.message })); return false; };
  if (now) return go().catch(fail);
  return new Promise((res) => { agT = setTimeout(() => go().then(res, (e) => res(fail(e))), 900); });
}

if (typeof window !== 'undefined') window.addEventListener('emt:agencysaved', () => { if (ctx.ready) pushAgency(); });
