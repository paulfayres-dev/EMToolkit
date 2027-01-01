// Shared devices: a computer, laptop or tablet an agency admin has named
// (EOC Computer 1, Command Post Laptop, Station 2 Tablet) and opened to
// anyone without signing in, so someone without an account can get to work.
//
//   * The admin turns it on in Settings > This Device while signed in. The
//     server gives this computer a random token (it keeps only the hash).
//   * Signed out, the computer then opens without a login and asks only for
//     a name. The name is typed, not verified, and goes on every entry with
//     the computer's name. After 20 minutes without use it asks again.
//   * Each name and incident is reported to the agency's admins, who can
//     invite that person to make an account (Agencies and Sharing).
//   * An admin can stop it at any time; the token stops working at once.
//
// Signing in on a shared device works as usual and records the account.
import * as C from './cloud.js';
import * as store from './store.js';

const KEY = 'emt:sharedDevice', PKEY = 'emt:sharedPerson', SENT = 'emt:sharedSent';
export const IDLE_MIN = 20;
const REPORT_EVERY_MIN = 10;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

/** This computer's shared-device record, or null. */
export const device = () => { const d = read(KEY); return d?.token ? d : null; };
export const isShared = () => !!device();
/** What new records on this computer are stamped with while it is shared and nobody is signed in. */
export const stampFor = (d = device()) => (d ? { device: d.name, deviceShared: true } : null);

/** Admin, signed in: make this computer a shared device for the agency. */
export async function register(agencyId, name) {
  const r = await C.rpc('shared_device_register', { agency: agencyId, device_name: name });
  const row = Array.isArray(r) ? r[0] : r;
  if (!row?.token) throw new Error('The server did not return a device token.');
  const d = { token: row.token, id: row.id, name: row.name, agencyId, agencyName: '', at: new Date().toISOString() };
  write(KEY, d);
  await check().catch(() => {});
  return device();
}
/** Is this computer still shared? Clears it here when an admin has stopped it. Network trouble keeps it. */
export async function check() {
  const d = device(); if (!d) return null;
  const r = await C.rpc('shared_device_check', { token: d.token });
  const row = Array.isArray(r) ? r[0] : r;
  if (!row?.active) { forget(); return null; }
  const next = { ...d, id: row.id, name: row.name, agencyId: row.agency_id, agencyName: row.agency_name, checkedAt: new Date().toISOString() };
  write(KEY, next); return next;
}
/** Admin, signed in: stop this computer being shared (the token stops working for everyone). */
export async function stop() {
  const d = device(); if (!d) return;
  if (d.id) await C.rpc('shared_device_revoke', { device: d.id });
  forget();
}
export function forget() { write(KEY, null); write(PKEY, null); write(SENT, null); }

// ── the person at the keyboard ──
/** The typed name of whoever is using the computer now, or '' when nobody is or they went idle. */
export function person(now = Date.now()) {
  const p = read(PKEY); if (!p?.name) return '';
  if (now - (p.last || 0) > IDLE_MIN * 60000) { write(PKEY, null); return ''; }
  return p.name;
}
/** What is missing or wrong in the Use Now form: { field, text } or null. All five are required. */
export function personProblem(v = {}) {
  const t = (k) => String(v[k] || '').trim();
  if (t('name').length < 2) return { field: 'name', text: 'Type your full name.' };
  if (t('agency').length < 2) return { field: 'agency', text: 'Type your agency.' };
  if (t('title').length < 2) return { field: 'title', text: 'Type your title or position.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t('email'))) return { field: 'email', text: t('email') ? `"${t('email')}" is not an email address.` : 'Type your email address.' };
  if (t('phone').replace(/\D/g, '').length < 10) return { field: 'phone', text: 'Type a phone number with area code (10 digits).' };
  return null;
}
/** Who is using the device: { name, agency, title, email, phone }, all typed, not verified. */
export function personInfo() { const p = read(PKEY); return p?.name && person() ? { name: p.name, agency: p.agency || '', title: p.title || '', email: p.email || '', phone: p.phone || '' } : { name: '', agency: '', title: '', email: '', phone: '' }; }
export function setPerson(info) {
  const o = typeof info === 'string' ? { name: info } : (info || {});
  const n = String(o.name || '').trim().slice(0, 80);
  if (!n) { write(PKEY, null); store.saveSettings({ operator: '' }); return ''; }
  write(PKEY, { name: n, agency: String(o.agency || '').trim().slice(0, 80), title: String(o.title || '').trim().slice(0, 80), email: String(o.email || '').trim().slice(0, 120), phone: String(o.phone || '').trim().slice(0, 30), at: new Date().toISOString(), last: Date.now() });
  store.saveSettings({ operator: n });
  return n;
}
/** Activity keeps the person from timing out. */
export function touch() { const p = read(PKEY); if (p?.name && Date.now() - (p.last || 0) > 30000) write(PKEY, { ...p, last: Date.now() }); }

/** Tell the agency's admins this person worked on this incident here (at most every 10 minutes per pair). */
export async function report(who, incident = '') {
  const w = typeof who === 'string' ? { name: who } : (who || {});
  const d = device(); const n = String(w.name || '').trim(); if (!d || !n) return false;
  const key = `${n.toLowerCase()}|${incident}`, sent = read(SENT) || {};
  if (Date.now() - (sent[key] || 0) < REPORT_EVERY_MIN * 60000) return false;
  sent[key] = Date.now(); write(SENT, sent);
  try { return !!(await C.rpc('shared_device_report', { token: d.token, typed_name: n, incident: String(incident || '').slice(0, 120), typed_agency: String(w.agency || '').slice(0, 80), typed_title: String(w.title || '').slice(0, 80), typed_email: String(w.email || '').slice(0, 120), typed_phone: String(w.phone || '').slice(0, 30) })); }
  catch { delete sent[key]; write(SENT, sent); return false; }
}

// ── admins: the agency's devices and who used them ──
export const listDevices = (agency) => C.rpc('shared_devices_list', { agency });
export const listUses = (agency, includeHandled = false) => C.rpc('shared_device_uses_list', { agency, include_handled: includeHandled });
export const handleUse = (id, how) => C.rpc('shared_device_use_handle', { use_id: id, how });
export const revoke = (id) => C.rpc('shared_device_revoke', { device: id });
