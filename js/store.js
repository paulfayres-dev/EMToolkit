// Shared local data store for every module in the toolkit.
//
// For now everything lives in this browser's localStorage: there is no login,
// no server and no sharing. Records are shaped so they can move to a hosted
// database (Supabase is the plan) without rework:
//   id          stable UUID, generated on this device, kept on upload
//   agencyId    null until accounts exist; the server fills it on first sync
//   createdAt / updatedAt   ISO times; newer updatedAt wins on merge
//   deletedAt   soft delete (a tombstone), so a later sync can pass deletes on
//   exercise    true for training and exercise data; must survive migration
//   sharing     who may see the record once agencies exist:
//               { mode: 'agency' | 'agencies' | 'public', agencies: [agencyId] }
// "Entered by" is a free-text name or call sign typed by the user. It is not
// an identity and must never be presented as an authenticated user.

const PREFIX = 'emt:';
const VERSION = 1;
const key = (col) => `${PREFIX}${col}.v${VERSION}`;
const SETTINGS = `${PREFIX}settings`;

/** Other localStorage keys on this origin that belong in a full backup. */
const EXTRA_KEYS = ['plumescope:facilities', 'plumescope:facilities.deleted', 'plumescope:agency', 'plumescope:scenarios', 'plumescope:units'];
// The facilities register is a list of records with ids: a merge restore keeps both
// devices' facilities, the newer copy of each (updatedAt) winning.
const MERGE_KEYS = ['plumescope:facilities', 'plumescope:facilities.deleted'];
function mergeById(curText, incText, goneText) {
  try {
    const cur = JSON.parse(curText), inc = JSON.parse(incText);
    let gone = []; try { gone = JSON.parse(goneText || '[]'); } catch { /* none */ }
    const del = new Map((Array.isArray(gone) ? gone : []).map(g => [g?.id, g?.deletedAt || '']));
    if (!Array.isArray(cur) || !Array.isArray(inc)) return curText;
    const idx = new Map(cur.map((r, i) => [r?.id, i]));
    for (const r of inc) {
      if (!r?.id) continue;
      if (del.has(r.id) && del.get(r.id) >= (r.updatedAt || '')) continue; // deleted here after the backup
      const i = idx.get(r.id);
      if (i == null) { idx.set(r.id, cur.length); cur.push(r); } else if ((r.updatedAt || r.deletedAt || '') > (cur[i].updatedAt || cur[i].deletedAt || '')) cur[i] = r;
    }
    return JSON.stringify(cur);
  } catch { return curText; }
}

// Wildland Fire (WFMS) keeps its own keys; they ride along in the backup.
const extraKey = (k) => EXTRA_KEYS.includes(k) || /^(wfms|anchorpoint)\./.test(k || '');

export const STORAGE_NOTE = 'Saved in this browser. Signed in with an agency (or on a shared device), incident records are also kept on the shared server for your agency; everything else stays on this device. Use Backup to keep a copy or move it to another device.';

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function readRaw(col) {
  try { const a = JSON.parse(localStorage.getItem(key(col)) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
function writeRaw(col, arr) {
  try { localStorage.setItem(key(col), JSON.stringify(arr)); } catch (e) {
    throw new Error(/quota/i.test(e?.name + e?.message) ? 'This browser is out of storage space for the toolkit. Download a backup, then remove old incidents.' : `Could not save: ${e?.message || e}`);
  }
  emit(col);
}

const listeners = new Map();
function emit(col) { for (const fn of listeners.get(col) || []) fn(col); }
/** Call fn whenever a collection changes, in this tab or another tab of the same site. */
export function on(col, fn) {
  if (!listeners.has(col)) listeners.set(col, new Set());
  listeners.get(col).add(fn);
  return () => listeners.get(col).delete(fn);
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e.key?.startsWith(PREFIX)) return;
    const col = e.key.slice(PREFIX.length).replace(/\.v\d+$/, '');
    emit(col);
  });
}

/** Fill the platform fields on a record without touching its own fields. */
export function normalise(rec, now = new Date().toISOString()) {
  return {
    ...rec,
    id: rec.id || uuid(),
    agencyId: rec.agencyId ?? null,
    createdAt: rec.createdAt || now,
    updatedAt: rec.updatedAt || now,
    deletedAt: rec.deletedAt ?? null,
    exercise: !!rec.exercise,
    sharing: rec.sharing && typeof rec.sharing === 'object' ? rec.sharing : { mode: 'agency', agencies: [] },
  };
}

/** Live (not deleted) records, optionally filtered. */
export function list(col, filter) {
  const a = readRaw(col).filter(r => !r.deletedAt);
  return filter ? a.filter(filter) : a;
}
/** Every record, deleted ones (tombstones) included: for the server sync. */
export function all(col) { return readRaw(col); }
/**
 * Take in records from the server as they are (no new time, no stamp): each
 * replaces the copy here only if it is at least as new (updatedAt). Returns
 * how many changed.
 */
export function merge(col, recs) {
  const cur = readRaw(col), idx = new Map(cur.map((r, i) => [r.id, i]));
  let n = 0;
  for (const r of recs || []) {
    if (!r?.id) continue;
    const i = idx.get(r.id);
    if (i == null) { idx.set(r.id, cur.length); cur.push(r); n++; }
    else if ((r.updatedAt || '') >= (cur[i].updatedAt || '') && JSON.stringify(r) !== JSON.stringify(cur[i])) { cur[i] = r; n++; }
  }
  if (n) writeRaw(col, cur);
  return n;
}
export function get(col, id) { return readRaw(col).find(r => r.id === id && !r.deletedAt) || null; }

/** Insert or update one record. Returns the saved record. */
/**
 * Fields added to every new record, e.g. the shared device it was made
 * on (js/shareddevice.js). null for none.
 */
let STAMP = null;
export function setStamp(o) { STAMP = o && typeof o === 'object' ? { ...o } : null; }
const stamped = (rec, isNew) => (isNew && STAMP ? { ...STAMP, ...rec } : rec);
export function put(col, rec) {
  const all = readRaw(col);
  const now = new Date().toISOString();
  const i = rec.id ? all.findIndex(r => r.id === rec.id) : -1;
  const saved = normalise({ ...(i >= 0 ? all[i] : {}), ...stamped(rec, i < 0), updatedAt: now }, now);
  if (i >= 0) all[i] = saved; else all.push(saved);
  writeRaw(col, all);
  return saved;
}
/** Save many records in one write. */
export function putMany(col, recs) {
  const all = readRaw(col);
  const idx = new Map(all.map((r, i) => [r.id, i]));
  const now = new Date().toISOString();
  const out = recs.map(rec => {
    const i = rec.id != null ? idx.get(rec.id) : undefined;
    const saved = normalise({ ...(i != null ? all[i] : {}), ...stamped(rec, i == null), updatedAt: now }, now);
    if (i != null) all[i] = saved; else { idx.set(saved.id, all.length); all.push(saved); }
    return saved;
  });
  writeRaw(col, all);
  return out;
}
/** Soft delete: the record is hidden but kept as a tombstone for later sync. */
export function remove(col, id) {
  const all = readRaw(col);
  const r = all.find(x => x.id === id);
  if (!r) return;
  r.deletedAt = r.updatedAt = new Date().toISOString();
  writeRaw(col, all);
}
export function removeWhere(col, pred) {
  const all = readRaw(col), now = new Date().toISOString();
  let n = 0;
  for (const r of all) if (!r.deletedAt && pred(r)) { r.deletedAt = r.updatedAt = now; n++; }
  if (n) writeRaw(col, all);
  return n;
}

export function settings() {
  try { return { operator: '', ...JSON.parse(localStorage.getItem(SETTINGS) || '{}') }; } catch { return { operator: '' }; }
}
export function saveSettings(patch) {
  const s = { ...settings(), ...patch };
  try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* storage unavailable */ }
  emit('settings');
  return s;
}

/** Collections known on this device (those with a key in storage). */
export function collections() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    const m = k?.match(/^emt:(.+)\.v\d+$/);
    if (m) out.push(m[1]);
  }
  return out.sort();
}

/** Everything on this device, tombstones included, as one JSON object. */
export function backup() {
  const data = {};
  for (const c of collections()) data[c] = readRaw(c);
  const extra = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (extraKey(k)) extra[k] = localStorage.getItem(k); }
  return { app: 'em-toolkit', kind: 'backup', version: VERSION, exportedAt: new Date().toISOString(), collections: data, settings: settings(), extra };
}

/**
 * Restore a backup. Merge keeps whichever copy of each record was updated last,
 * so restoring an older backup never overwrites newer work.
 */
export function restore(obj, { mode = 'merge' } = {}) {
  if (!obj || obj.app !== 'em-toolkit' || !obj.collections) throw new Error('That file is not a toolkit backup.');
  const counts = {};
  for (const [col, recs] of Object.entries(obj.collections)) {
    if (!Array.isArray(recs)) continue;
    const cur = mode === 'replace' ? [] : readRaw(col);
    const idx = new Map(cur.map((r, i) => [r.id, i]));
    let n = 0;
    for (const raw of recs) {
      if (!raw?.id) continue;
      const rec = normalise(raw, raw.updatedAt);
      const i = idx.get(rec.id);
      if (i == null) { idx.set(rec.id, cur.length); cur.push(rec); n++; }
      else if ((rec.updatedAt || '') > (cur[i].updatedAt || '')) { cur[i] = rec; n++; }
    }
    writeRaw(col, cur);
    counts[col] = n;
  }
  if (obj.extra) for (const [k, v] of Object.entries(obj.extra)) {
    if (!extraKey(k)) continue;
    if (mode !== 'replace' && MERGE_KEYS.includes(k) && localStorage.getItem(k) != null) { localStorage.setItem(k, mergeById(localStorage.getItem(k), v, k === 'plumescope:facilities' ? localStorage.getItem('plumescope:facilities.deleted') : null)); continue; }
    if (mode === 'replace' || localStorage.getItem(k) == null) localStorage.setItem(k, v);
  }
  return counts;
}

/** Approximate bytes used by the toolkit on this origin. */
export function usage() {
  let n = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith(PREFIX) || k.startsWith('plumescope:') || extraKey(k)) n += (k.length + (localStorage.getItem(k) || '').length) * 2;
  }
  return n;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
