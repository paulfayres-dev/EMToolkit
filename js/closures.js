// Road closures (ESF 1): each closure, restriction and reopening on an
// incident, with the time, who reported it and the source. Every change goes
// on the incident log. Closed roads are blocked in evacuation routing.
import * as store from './store.js';
import { areasOf } from './areas.js';

export const CL_STATUS = {
  closed: { label: 'Closed', color: '#ff3b5c', blocks: true },
  restricted: { label: 'Restricted', color: '#ff9f1c', hint: 'Emergency vehicles only, local traffic only, high-clearance only' },
  onelane: { label: 'One lane', color: '#ffd166', hint: 'Flagging or alternating traffic' },
  reopened: { label: 'Reopened', color: '#2ee6a6' },
};
export const CL_REASONS = ['Flooding', 'Debris', 'Downed power lines', 'Crash', 'Damaged road or bridge', 'Hazmat', 'Fire', 'Ice', 'Law enforcement', 'Evacuation traffic control', 'Other'];
/** Direction of travel affected. Both is the default and is not spelled out. */
export const CL_DIRS = { both: 'Both directions', nb: 'Northbound', sb: 'Southbound', eb: 'Eastbound', wb: 'Westbound', inbound: 'Inbound', outbound: 'Outbound' };
export const CL_SOURCES = ['TxDOT', 'Public works', 'Police', 'Sheriff', 'Fire', 'Field report', '911 call', 'Utility', 'Public', 'Other'];

export const closuresOf = (incId) => store.list('closures', c => c.incidentId === incId).sort((a, b) => (a.status === 'reopened') - (b.status === 'reopened') || (b.evacRoute ? 1 : 0) - (a.evacRoute ? 1 : 0) || b.reportedAt.localeCompare(a.reportedAt));
export const activeClosures = (incId) => closuresOf(incId).filter(c => c.status !== 'reopened');
export const dirOf = (c) => c.dir && c.dir !== 'both' ? CL_DIRS[c.dir]?.toLowerCase() || '' : '';
/** Detour the EOC set by hand, else the one worked out from the roads. */
export const detourOf = (c) => c.detour || c.detourAuto?.text || '';
export const placeOf = (c) => `${c.road}${dirOf(c) ? ` ${dirOf(c)}` : ''}${c.limits ? ` ${/^(at|from|between|near|north|south|east|west)\b/i.test(c.limits) ? '' : 'at '}${c.limits}` : ''}`;

function log(c, text, by, position) {
  store.put('log', { incidentId: c.incidentId, kind: 'action', text, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, closureId: c.id, exercise: !!c.exercise });
}
function sentence(c) {
  const st = CL_STATUS[c.status]?.label.toLowerCase() || c.status;
  return `${placeOf(c)}: ${st}${c.reason ? ` (${c.reason.toLowerCase()})` : ''}${c.evacRoute ? ', evacuation route' : ''}${detourOf(c) ? `. Detour: ${detourOf(c)}` : ''}`;
}

/** New closure, or changes to one. Logs what changed. */
export function saveClosure(rec, { by, position } = {}) {
  const old = rec.id ? store.get('closures', rec.id) : null;
  if (!old) {
    const inc = store.get('incidents', rec.incidentId);
    if (!inc) throw new Error('Pick an incident first.');
    if (!String(rec.road || '').trim()) throw new Error('Name the road.');
    const n = store.list('closures', c => c.incidentId === rec.incidentId).length + 1;
    const now = new Date().toISOString();
    const c = store.put('closures', { status: 'closed', reportedAt: now, ...rec, ...evacFlag(rec), n, road: rec.road.trim(), exercise: !!inc.exercise, enteredBy: by || '', history: [{ at: rec.reportedAt || now, status: rec.status || 'closed', by: by || '' }] });
    log(c, `Road ${c.status === 'closed' ? 'closure' : 'restriction'} ${c.n}: ${sentence(c)}. Source: ${c.source || 'not given'}${c.reportedBy ? `, ${c.reportedBy}` : ''}.`, by, position);
    return c;
  }
  const c = store.put('closures', { ...rec, ...evacFlag({ ...old, ...rec }), history: rec.status && rec.status !== old.status ? [...(old.history || []), { at: new Date().toISOString(), status: rec.status, by: by || '' }] : old.history });
  if (rec.status && rec.status !== old.status) {
    if (rec.status === 'reopened') {
      store.put('closures', { id: c.id, reopenedAt: rec.reopenedAt || new Date().toISOString(), reopenedBy: by || '' });
      log(c, `Road reopened (closure ${c.n}): ${placeOf(c)}${rec.note ? `. ${rec.note}` : ''}.`, by, position);
    } else log(c, `Road status changed (closure ${c.n}): ${sentence(c)}.`, by, position);
  }
  return store.get('closures', c.id);
}

// ── evacuation routes ──────────────────────────────────────────────────
const M_LAT = 111320;
function segDist(lon, lat, a, b) {
  const k = Math.cos(lat * Math.PI / 180) * M_LAT;
  const ax = (a[0] - lon) * k, ay = (a[1] - lat) * M_LAT, bx = (b[0] - lon) * k, by = (b[1] - lat) * M_LAT;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
/**
 * Is this point on a planned evacuation route? Checks the main corridors
 * (at least 5% of the area's traffic), the routes to shelters and the exits
 * of every evacuation area on the incident that is not lifted. Returns the
 * area's name, or ''.
 */
export function evacRouteAt(incId, lat, lon, m = 60) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  for (const a of areasOf(incId)) {
    const p = a.plan; if (!p || a.status === 'lifted' || a.action === 'shelter') continue;
    const lines = [...(p.corridors || []).filter(c => c.f >= 0.05).map(c => c.c), ...(p.shelters || []).map(x => x.coords || [])];
    for (const L of lines) for (let i = 1; i < L.length; i++) if (segDist(lon, lat, L[i - 1], L[i]) <= m) return a.name || `Area ${a.n}`;
    for (const x of p.exits || []) if (segDist(lon, lat, [x.lon, x.lat], [x.lon, x.lat]) <= m) return a.name || `Area ${a.n}`;
  }
  return '';
}
/** Evacuation flag from the plans unless someone set it by hand (evacSet 'yes' or 'no'). */
export function evacFlag(c) {
  if (c.evacSet === 'yes' || c.evacSet === 'no') return { evacRoute: c.evacSet === 'yes', evacArea: c.evacSet === 'yes' ? c.evacArea || '' : '' };
  const area = evacRouteAt(c.incidentId, c.lat, c.lon);
  return { evacRoute: !!area, evacArea: area };
}
/** Bring the automatic flags up to date after evacuation plans change. */
export function syncEvac(incId) {
  const ch = [];
  for (const c of closuresOf(incId)) { const f = evacFlag(c); if (f.evacRoute !== !!c.evacRoute || f.evacArea !== (c.evacArea || '')) ch.push({ id: c.id, ...f }); }
  if (ch.length) store.putMany('closures', ch);
  return ch.length;
}

/** Plain-language road status for the EOC and for public information. */
export function statusText(incId, { incName = '', at = new Date() } = {}) {
  const all = closuresOf(incId), act = all.filter(c => c.status !== 'reopened');
  const t = at.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const lines = [`Road status${incName ? `, ${incName}` : ''}, as of ${t}.`];
  if (!act.length) lines.push('No roads closed or restricted.');
  for (const [k, s] of Object.entries(CL_STATUS)) {
    if (k === 'reopened') continue;
    const xs = act.filter(c => c.status === k); if (!xs.length) continue;
    lines.push('', `${s.label} (${xs.length}):`, ...xs.map(c => `- ${placeOf(c)}${c.reason ? `, ${c.reason.toLowerCase()}` : ''}${c.evacRoute ? '. Evacuation route' : ''}${detourOf(c) ? `. Detour: ${detourOf(c)}` : ''}`));
  }
  const re = all.filter(c => c.status === 'reopened' && c.reopenedAt && at - Date.parse(c.reopenedAt) < 24 * 3600000);
  if (re.length) lines.push('', `Reopened in the last 24 hours (${re.length}):`, ...re.map(c => `- ${placeOf(c)}`));
  lines.push('', 'Do not drive around barricades. Turn around, don\'t drown.');
  return lines.join('\n');
}

/** CSV of every closure, for the record and for Finance. */
export function closuresCSV(incId) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['No.', 'Road', 'Direction', 'At / between', 'Status', 'Reason', 'Evacuation route', 'Detour', 'Source', 'Reported by', 'Reported', 'Reopened', 'Latitude', 'Longitude', 'Notes', 'Exercise']];
  for (const c of closuresOf(incId).sort((a, b) => a.n - b.n)) rows.push([c.n, c.road, CL_DIRS[c.dir || 'both'], c.limits, CL_STATUS[c.status]?.label, c.reason, c.evacRoute ? 'yes' : '', detourOf(c), c.source, c.reportedBy, c.reportedAt, c.reopenedAt || '', c.lat ?? '', c.lon ?? '', c.note, c.exercise ? 'yes' : '']);
  return rows.map(r => r.map(q).join(',')).join('\r\n');
}

/**
 * Block closed roads in a routing graph: every edge passing within `radius`
 * meters of a closed point gets infinite cost. Returns how many were placed.
 */
export function blockClosures(G, C, closures, radius = 35) {
  let n = 0;
  for (const c of closures) {
    if (!CL_STATUS[c.status]?.blocks || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    const [px, py] = G.frame.toENU(c.lon, c.lat);
    if (Math.abs(px) > G.R || Math.abs(py) > G.R) continue;
    let hit = false;
    for (let k = 0; k < G.E; k++) {
      const a = G.from[k], b = G.to[k], ax = G.X[a], ay = G.Y[a], dx = G.X[b] - ax, dy = G.Y[b] - ay;
      if (Math.min(ax, ax + dx) > px + radius || Math.max(ax, ax + dx) < px - radius || Math.min(ay, ay + dy) > py + radius || Math.max(ay, ay + dy) < py - radius) continue;
      const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
      if (Math.hypot(ax + t * dx - px, ay + t * dy - py) <= radius) { C.cost[k] = Infinity; hit = true; }
    }
    if (hit) n++;
  }
  return n;
}
