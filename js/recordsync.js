// Incident records shared through the server (server change 0012).
//
// The page keeps working from this browser's store (js/store.js), online or
// not. This module copies changes both ways in the background:
//   * Signed in with an agency: every member sees the same incidents. Admins
//     and editors send changes; viewers receive them. Changes from others
//     arrive live, and a check every minute catches anything missed.
//   * On a shared device (js/shareddevice.js): the device's token stands for
//     the agency. Its changes carry the device name and the typed name of the
//     person using it (typed, not verified). It checks every 30 seconds.
// Offline, changes wait here and go when the server answers. The newer record
// wins (updatedAt); an older change sent late gets the newer copy back.
import * as store from './store.js';
import * as R from './rolelib.js';
import * as C from './cloud.js';
import * as L from './recsynclib.js';

const KEY = 'emt:recsync.v1';
const BATCH = 200;
let ctx = null, st = null, status = { mode: 'off' }, timer = 0, soonT = 0, running = null, again = false, chan = null, quiet = false;
const unsubs = [];

const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* storage full: sync state rebuilds next time */ } };
function setStatus(p) {
  status = { ...status, ...p, waiting: ctx && st ? L.waitingCount(store.all, st, ctx.aid) : 0 };
  try { window.dispatchEvent(new CustomEvent('emt:recsync', { detail: status })); } catch { /* no window */ }
}
/** Where incident records stand now: {mode: 'off'|'account'|'device', agencyName, at, waiting, error, canPush}. */
export const current = () => status;
/** True while records from the server are being taken in (so listeners can tell them from edits made here). */
export const merging = () => quiet;
export const text = () => L.statusText(status);

/**
 * Start syncing. ctx: {mode: 'account', aid, agencyName, role} or
 * {mode: 'device', aid, agencyName, token, person: () => name}.
 */
export function start(c) {
  if (!c?.aid) return;
  if (ctx && ctx.mode === c.mode && ctx.aid === c.aid && ctx.token === c.token) { ctx = { ...ctx, ...c }; syncSoon(200); return; }
  stop();
  ctx = { ...c, canPush: c.mode === 'device' || !!c.developer || (c.membership ? R.canEdit(c.membership, 'incidents') : ['admin', 'editor'].includes(c.role)) };
  st = L.stateFor(load(), c.aid);
  status = { mode: c.mode, agencyName: c.agencyName || '', canPush: ctx.canPush, at: null, error: '' };
  for (const col of L.SYNC_COLS) unsubs.push(store.on(col, () => { if (!quiet) syncSoon(); }));
  const kick = () => syncSoon(200);
  window.addEventListener('online', kick); unsubs.push(() => window.removeEventListener('online', kick));
  const vis = () => { if (document.visibilityState === 'visible') syncSoon(200); };
  document.addEventListener('visibilitychange', vis); unsubs.push(() => document.removeEventListener('visibilitychange', vis));
  timer = setInterval(() => syncNow().catch(() => {}), c.mode === 'device' ? 30000 : 60000);
  if (c.mode === 'account') live();
  syncNow().catch(() => {});
}
export function stop() {
  clearInterval(timer); clearTimeout(soonT); timer = soonT = 0;
  while (unsubs.length) { try { unsubs.pop()(); } catch { /* gone */ } }
  if (chan) { try { C.db().removeChannel(chan); } catch { /* gone */ } chan = null; }
  ctx = null; status = { mode: 'off' };
}
export function syncSoon(ms = 1500) { clearTimeout(soonT); soonT = setTimeout(() => syncNow().catch(() => {}), ms); }

/** Send what is waiting, then take in what changed. One at a time; a call during a run queues one more. */
export async function syncNow() {
  if (!ctx) return status;
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      if (ctx.canPush) await push();
      await pull();
      save();
      setStatus({ at: new Date().toISOString(), error: '' });
    } catch (e) {
      save();
      const msg = e?.message || String(e);
      // Server change 0012 not on this server yet: say so once, and stop asking every minute.
      if (/Could not find the function|PGRST202|does not exist/i.test(msg)) { setStatus({ error: 'the shared server is not set up for incident records yet' }); clearInterval(timer); timer = 0; return status; }
      setStatus({ error: /fetch|network|Failed|timed out/i.test(msg) ? 'offline' : msg });
      if (/no longer shared/i.test(msg) && ctx?.mode === 'device') stop();
    }
    return status;
  })();
  try { return await running; } finally { running = null; if (again) { again = false; syncSoon(500); } }
}

// Take in records without this module sending them straight back.
function takeIn(col, recs) {
  if (!recs.length) return;
  quiet = true;
  try { store.merge(col, recs); } finally { quiet = false; }
  // What matches the server now is whatever is on the device after the merge.
  const here = new Map(store.all(col).map(r => [r.id, r]));
  L.markSynced(st, col, recs.map(r => here.get(r.id)).filter((h, i) => h && h.updatedAt === recs[i].updatedAt));
}

async function push() {
  for (const col of L.SYNC_COLS) {
    const wait = L.pending(store.all(col), st, col, ctx.aid);
    for (const r of wait.filter(L.tooBig)) L.markRejected(st, col, r);
    const send = wait.filter(r => !L.tooBig(r));
    for (let i = 0; i < send.length; i += BATCH) {
      const chunk = send.slice(i, i + BATCH);
      const rows = chunk.map(data => ({ col, data }));
      const res = ctx.mode === 'device'
        ? await C.rpc('shared_device_records_push', { token: ctx.token, typed_name: ctx.person?.() || '', rows })
        : await C.rpc('records_push', { agency: ctx.aid, rows });
      const byId = new Map(chunk.map(r => [r.id, r]));
      const newer = [], mine = [];
      for (const x of res || []) {
        const r = byId.get(x.id); if (!r) continue;
        if (x.applied) mine.push(r);
        else if (x.data) newer.push(L.fromRow(x));
        else L.markRejected(st, col, r);
      }
      // Records sent for the first time now belong to this agency.
      const claim = mine.filter(r => r.agencyId == null).map(r => ({ ...r, agencyId: ctx.aid }));
      if (claim.length) { quiet = true; try { store.merge(col, claim); } finally { quiet = false; } }
      L.markSynced(st, col, mine.map(r => (r.agencyId == null ? { ...r, agencyId: ctx.aid } : r)));
      takeIn(col, newer);
    }
  }
}

async function pull() {
  let since = L.sinceFor(st.cursor), afterCol = '', afterId = '', latest = st.cursor;
  for (let page = 0; page < 200; page++) {
    const rows = ctx.mode === 'device'
      ? await C.rpc('shared_device_records_pull', { token: ctx.token, since, after_col: afterCol, after_id: afterId, lim: 500 })
      : await C.rpc('records_pull', { agency: ctx.aid, since, after_col: afterCol, after_id: afterId, lim: 500 });
    if (!rows?.length) break;
    for (const [col, recs] of Object.entries(L.byCol(rows))) takeIn(col, recs);
    const last = rows[rows.length - 1];
    if (!latest || last.updated_at > latest) latest = last.updated_at;
    if (rows.length < 500) break;
    since = last.updated_at; afterCol = last.col; afterId = last.id;
  }
  st.cursor = latest;
}

// Live changes from other members (row rules apply on the server).
function live() {
  try {
    chan = C.db().channel(`emt-records-${ctx.aid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incident_records', filter: `agency_id=eq.${ctx.aid}` }, (p) => {
        const row = p.new; if (!row?.col || !L.SYNC_COLS.includes(row.col)) return;
        takeIn(row.col, [L.fromRow(row)]); save(); setStatus({ at: new Date().toISOString(), error: '' });
      })
      .subscribe();
  } catch { chan = null; /* the minute check still runs */ }
}
