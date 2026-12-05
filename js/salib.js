// Situational awareness: what is above normal for this Operational Period,
// for the whole EOC or for one ESF. Hazards come from Hazard Awareness
// (js/hazwatch.js) cut to the period; operations come from the toolkit's own
// records. Free of the DOM so it can be tested.
import { debrisTotals } from './pwlib.js';
import { sysName } from './commslib.js';
import { typeOf } from './fieldlib.js';

/** Level scale shared with Hazard Awareness. */
export const LV = [
  { n: 0, label: 'None', color: '#3a4a5e' },
  { n: 1, label: 'Monitor', color: '#2ee6a6' },
  { n: 2, label: 'Elevated', color: '#ffd166' },
  { n: 3, label: 'High', color: '#ff9f1c' },
  { n: 4, label: 'Extreme', color: '#ff3b5c' },
];
/** Shown as needing attention from this level up; lower levels sit under "Also watching". */
export const SHOW_FROM = 2;

export const HAZ_IDS = ['severe', 'tropical', 'flood', 'winter', 'heat', 'wind', 'fire', 'quake', 'tsunami', 'volcano'];
/** What each kind of toolkit record is, for the view settings. */
export const OPS = {
  incident: { label: 'Open incidents', icon: '🗂' },
  evac: { label: 'Evacuation and shelter-in-place areas in effect', icon: '🚗' },
  closure: { label: 'Road closures and restrictions', icon: '🚧' },
  rides: { label: 'Ride requests waiting', icon: '🚌' },
  comms: { label: 'Communications systems down or degraded', icon: '📡' },
  internet: { label: 'Internet outages (IODA, live)', icon: '🌐' },
  pwsite: { label: 'Damaged public infrastructure', icon: '🏗' },
  unsafe: { label: 'Buildings posted Unsafe', icon: '🏚' },
  debris: { label: 'Debris sites filling', icon: '🗑' },
  needs: { label: 'Field reports needing a response', icon: '📻' },
  urgent: { label: 'Urgent resource requests open', icon: '📦' },
};
const ALL_OPS = Object.keys(OPS);
/**
 * Default view for each ESF: the hazards that bear on its work and the records it acts on.
 * ESF 5 (Information and Planning) and ESF 15 (External Affairs) see everything.
 * Each can be changed on the dashboard (saved per device).
 */
export const ESF_VIEWS = {
  1: { hazards: ['severe', 'tropical', 'flood', 'winter', 'wind', 'fire', 'quake'], ops: ['incident', 'evac', 'closure', 'rides'] },
  2: { hazards: ['tropical', 'winter'], ops: ['incident', 'comms', 'internet'] },
  3: { hazards: ['severe', 'tropical', 'flood', 'winter', 'wind', 'quake'], ops: ['incident', 'closure', 'pwsite', 'unsafe', 'debris'] },
  4: { hazards: ['fire', 'severe', 'wind', 'heat'], ops: ['incident', 'evac', 'needs'] },
  5: { hazards: HAZ_IDS, ops: ALL_OPS },
  6: { hazards: ['severe', 'tropical', 'flood', 'winter', 'heat'], ops: ['incident', 'evac', 'rides'] },
  7: { hazards: ['tropical', 'winter', 'flood', 'severe'], ops: ['incident', 'urgent'] },
  8: { hazards: ['heat', 'winter', 'tropical', 'flood', 'severe'], ops: ['incident', 'evac', 'needs'] },
  9: { hazards: ['severe', 'flood', 'tropical', 'quake'], ops: ['incident', 'needs', 'unsafe', 'closure'] },
  10: { hazards: ['severe', 'flood', 'tropical', 'wind', 'quake'], ops: ['incident', 'evac', 'needs'] },
  11: { hazards: ['heat', 'winter', 'fire', 'flood', 'tropical'], ops: ['incident'] },
  12: { hazards: ['tropical', 'winter', 'heat', 'severe', 'wind'], ops: ['incident', 'comms'] },
  13: { hazards: ['severe', 'tropical', 'flood', 'fire', 'winter'], ops: ['incident', 'evac', 'closure', 'needs'] },
  14: { hazards: ['tropical', 'winter', 'severe', 'flood', 'quake'], ops: ['incident', 'comms', 'pwsite'] },
  15: { hazards: HAZ_IDS, ops: ALL_OPS },
};
export const GENERAL = { hazards: HAZ_IDS, ops: ALL_OPS };
/** The view for an ESF (or the general one), with any change saved for it. */
export function viewFor(esf, saved = {}) {
  const base = esf ? ESF_VIEWS[esf] || GENERAL : GENERAL;
  const s = saved[esf || 'all'];
  return { hazards: s?.hazards || base.hazards, ops: s?.ops || base.ops, custom: !!s };
}

const live = (r) => !r.deletedAt;
const pt = (r) => Number.isFinite(+r?.lat) && Number.isFinite(+r?.lon) && r.lat !== null && r.lon !== null ? { type: 'Point', coordinates: [+r.lon, +r.lat] } : null;
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;

/**
 * Toolkit records that need attention, as items: { kind, level, title, detail, href, geom, exercise, incident }.
 * `data` holds the collections (arrays). Only open incidents count.
 */
export function opsItems(data, { ops = ALL_OPS, now = Date.now() } = {}) {
  const on = new Set(ops), out = [];
  const open = (data.incidents || []).filter(i => live(i) && i.status !== 'closed');
  const incOf = Object.fromEntries(open.map(i => [i.id, i]));
  const mine = (col) => (data[col] || []).filter(r => live(r) && incOf[r.incidentId]);
  const add = (kind, level, r, title, detail, href, geom = null) => out.push({ kind, level, title, detail, href, geom, exercise: !!(r?.exercise || incOf[r?.incidentId]?.exercise), incident: incOf[r?.incidentId]?.name || '' });
  const q = (i) => `?incident=${encodeURIComponent(i)}`;
  if (on.has('incident')) for (const i of open) out.push({ kind: 'incident', level: i.phase === 'recovery' ? 1 : 2, title: `${i.name || 'Untitled incident'}`, detail: `${i.type || 'Incident'}${i.phase === 'recovery' ? ', in recovery' : ', in response'}`, href: `ops.html${q(i.id)}`, geom: pt(i), exercise: !!i.exercise, incident: i.name || '' });
  if (on.has('evac')) for (const a of mine('areas').filter(a => a.status === 'ordered')) add('evac', a.action === 'evacuate' ? 4 : 3, a, `${a.action === 'evacuate' ? 'Evacuation' : a.action === 'shelter' ? 'Shelter in place' : 'Advisory'}: ${a.name || 'area'}`, `Ordered${a.orderedBy ? ` by ${a.orderedBy}` : ''}`, `evacuation.html${q(a.incidentId)}&area=${encodeURIComponent(a.id)}`, a.geometry || null);
  if (on.has('closure')) for (const c of mine('closures').filter(c => c.status !== 'reopened')) add('closure', c.evacRoute ? 3 : 2, c, `${c.status === 'closed' ? 'Closed' : 'Restricted'}: ${c.road}${c.limits ? ` ${c.limits}` : ''}`, `${c.reason || ''}${c.evacRoute ? `${c.reason ? '; ' : ''}on an evacuation route` : ''}`, `roads.html${q(c.incidentId)}`, pt(c));
  if (on.has('rides')) {
    const w = mine('rides').filter(r => r.status === 'waiting');
    const by = groupBy(w, r => r.incidentId);
    for (const [id, rs] of by) add('rides', 2, rs[0], `${plural(rs.length, 'ride request')} waiting`, 'No vehicle assigned yet', `transport.html${q(id)}`);
  }
  if (on.has('comms')) for (const s of mine('commsys').filter(s => !s.retired && (s.status === 'down' || s.status === 'degraded'))) add('comms', s.status === 'down' ? 3 : 2, s, `${sysName(s)} ${s.status}`, `${s.ticket ? `Ticket ${s.ticket}` : ''}${s.etr ? `${s.ticket ? ', ' : ''}restoration ${s.etr}` : ''}`, `comms.html${q(s.incidentId)}`, pt(s));
  if (on.has('pwsite')) {
    const by = groupBy(mine('pwsites').filter(s => s.status !== 'done'), s => s.incidentId);
    for (const [id, ss] of by) { const cost = ss.reduce((t, s) => t + (+s.estimate || 0), 0); add('pwsite', 2, ss[0], `${plural(ss.length, 'damaged public site')} not yet repaired`, cost ? `Estimated $${Math.round(cost).toLocaleString('en-US')}` : 'No estimates yet', `publicworks.html${q(id)}`); }
  }
  if (on.has('unsafe')) for (const i of mine('pwinsp').filter(i => i.placard === 'unsafe')) add('unsafe', 2, i, `Unsafe (red placard): ${i.addr || 'building'}`, i.use || '', `publicworks.html${q(i.incidentId)}`, pt(i));
  if (on.has('debris')) {
    const by = groupBy(mine('debrissites').filter(s => s.open !== false), s => s.incidentId);
    for (const [id, ds] of by) {
      const t = debrisTotals((data.debrisloads || []).filter(l => l.incidentId === id), ds);
      for (const s of t.sites.filter(s => s.full != null && s.full >= 0.8)) add('debris', s.full >= 1 ? 3 : 2, s, `Debris site ${Math.round(s.full * 100)}% full: ${s.name}`, `${Math.round(s.cy).toLocaleString('en-US')} of ${Math.round(+s.capacity).toLocaleString('en-US')} CY`, `publicworks.html${q(id)}`, pt(s));
    }
  }
  if (on.has('needs')) for (const r of mine('reports').filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate')) add('needs', 2, r, `Needs a response: ${typeOf(r.type).label}`, (r.narrative || '').slice(0, 120), `field.html${q(r.incidentId)}`, pt(r));
  if (on.has('urgent')) for (const r of mine('requests').filter(r => r.priority === 'urgent' && ['requested', 'approved', 'ordered', 'enroute'].includes(r.status))) add('urgent', 2, r, `Urgent request${r.n ? ` RR-${r.n}` : ''}: ${r.qty > 1 ? `${r.qty} × ` : ''}${r.kind || 'resource'}`, r.status, `resources.html${q(r.incidentId)}`);
  return out.sort((a, b) => b.level - a.level);
}
function groupBy(xs, f) { const m = new Map(); for (const x of xs) { const k = f(x); m.set(k, [...(m.get(k) || []), x]); } return m; }

/** Hazard assessments (from hazwatch.assessAll) as items for the chosen hazards. */
export function hazardItems(assessed, hazards, HAZ) {
  return HAZ.filter(h => hazards.includes(h.id) && assessed[h.id]).map(h => ({ kind: 'hazard', id: h.id, icon: h.icon, level: assessed[h.id].level, title: h.label, detail: assessed[h.id].summary || '', lines: [...assessed[h.id].alerts.map(a => a.text), ...assessed[h.id].lines], href: `hazards.html` }));
}
/** The internet reading as an item (level from IODA: drop 2, outage 3). */
export function internetItem(net) {
  if (!net || !['drop', 'outage'].includes(net.level)) return null;
  return { kind: 'internet', level: net.level === 'outage' ? 3 : 2, title: `Internet ${net.level === 'outage' ? 'outage' : 'drop'}: ${net.label}`, detail: 'IODA routes and active probing against the day before', href: 'comms.html' };
}

/** Plain-words situational awareness summary for the briefing. No em dashes. */
export function summaryText({ title, area, period, status, items, watching = [], fmt = (t) => new Date(t).toISOString() }) {
  const L = [title, `Area: ${area}`, `Operational Period: ${fmt(period.start)} to ${fmt(period.end)} (${Math.round(period.hours)} hours)`, `EOC status: ${status}`, ''];
  if (!items.length) L.push('Nothing above normal for this Operational Period.');
  for (const it of items) L.push(`${LV[it.level].label.toUpperCase()}: ${it.title}${it.detail ? `. ${it.detail}` : ''}${it.exercise ? ' (EXERCISE)' : ''}`);
  if (watching.length) L.push('', `Also watching: ${watching.map(w => w.title).join('; ')}.`);
  L.push('', 'Hazard sources: NWS, SPC, NHC, USGS, NWPS. Official products govern.');
  return L.join('\n');
}
