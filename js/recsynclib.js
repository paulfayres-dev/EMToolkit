// The rules for sharing incident records through the server (js/recordsync.js),
// kept free of the browser so they can be tested.

/** The collections that sync. Must match the list in server change 0012. */
export const SYNC_COLS = [
  'incidents', 'log', 'periods', 'org', 'assignments', 'requests', 'reports', 'sitreps',
  'tasks', 'tasknotes', 'taskupdates', 'messages', 'meetings', 'briefings', 'brieflists', 'brieftemplates',
  'declarations', 'activations', 'eocstatus', 'eocsignin', 'lifelines', 'areas', 'closures', 'costlines', 'ratelabor',
  'snapshots', 'boards', 'boardrows', 'boardtpls', 'plays', 'playruns',
  'jicmsgs', 'jicrumors', 'jicmedia', 'jicbriefings',
];
export const MAX_BYTES = 250000;
/** Pull again a little before the last point, to catch changes that committed late. */
export const OVERLAP_MS = 2 * 60000;

/** A fresh sync state for an agency. */
export const freshState = (aid) => ({ aid, cursor: null, synced: {}, rejected: {} });
/** The state to use for this agency: a different agency starts over (the records stay on the device). */
export function stateFor(saved, aid) {
  return saved && saved.aid === aid && saved.synced ? { rejected: {}, ...saved } : freshState(aid);
}

/**
 * Records of one collection waiting to go to the server: changed since they were
 * last sent or received, and not belonging to another agency. Records the server
 * refused stay back until they change again.
 */
export function pending(recs, st, col, aid) {
  const done = st.synced[col] || {}, bad = st.rejected[col] || {};
  return (recs || []).filter(r => r?.id && (r.agencyId == null || r.agencyId === aid)
    && done[r.id] !== r.updatedAt && bad[r.id] !== r.updatedAt);
}
/** Too large to send (the server refuses records over about 250 KB). */
export const tooBig = (r) => { try { return JSON.stringify(r).length > MAX_BYTES; } catch { return true; } };

/** Mark records as matching the server at their current time. */
export function markSynced(st, col, recs) {
  const m = st.synced[col] || (st.synced[col] = {});
  for (const r of recs) if (r?.id) m[r.id] = r.updatedAt;
}
export function markRejected(st, col, r) { (st.rejected[col] || (st.rejected[col] = {}))[r.id] = r.updatedAt; }

/** The record a server row holds, with its delete carried over. */
export function fromRow(row) {
  const d = { ...(row.data || {}) };
  if (row.deleted_at && !d.deletedAt) d.deletedAt = row.deleted_at;
  return d;
}
/** Where the next pull starts: the latest change seen, less the overlap. */
export function sinceFor(cursor) {
  if (!cursor) return null;
  const t = Date.parse(cursor);
  return Number.isFinite(t) ? new Date(t - OVERLAP_MS).toISOString() : null;
}
/** Group server rows by collection, skipping any this version does not know. */
export function byCol(rows) {
  const out = {};
  for (const r of rows || []) if (SYNC_COLS.includes(r.col)) (out[r.col] || (out[r.col] = [])).push(fromRow(r));
  return out;
}
/** The number of records still waiting to go, for the status line. */
export function waitingCount(listAll, st, aid) {
  let n = 0;
  for (const c of SYNC_COLS) n += pending(listAll(c), st, c, aid).length;
  return n;
}
/** One plain sentence about where incident records stand. */
export function statusText(s) {
  if (!s || s.mode === 'off') return 'Incident records are on this device only. Sign in with an agency to share them.';
  const hm = (t) => { const d = new Date(t); return Number.isFinite(+d) ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''; };
  const who = s.agencyName || 'your agency';
  const wait = s.waiting ? ` ${s.waiting} change${s.waiting === 1 ? '' : 's'} waiting to send.` : '';
  if (s.error) return `Incident records: cannot reach the shared server (${s.error}). Changes are kept here and sent when it answers.${wait}`;
  if (!s.at) return `Incident records: connecting to ${who}…`;
  return `Incident records shared with ${who}, last synced ${hm(s.at)}${s.canPush ? '' : ' (you can view them; an admin or editor makes changes)'}.${wait}`;
}
