// Energy (ESF 12): the rules behind the page, free of the DOM so they can be
// tested. Customers out by utility over time with restoration estimates,
// critical facility power and restoration priority, generators with a fuel
// clock, fuel stocks, stations and orders, and natural gas, pipeline and
// ERCOT grid conditions.

const live = (r) => r && !r.deletedAt;
const T = (s) => Date.parse(s || '') || 0;

// ── utilities and outages ──────────────────────────────────────────────
export const UTIL_KINDS = { iou: 'Electric (investor-owned)', coop: 'Electric cooperative', muni: 'Electric (city-owned)', gas: 'Natural gas', water: 'Water' };
/** Utilities commonly serving North Texas counties, to start the list. Confirm each for the county. */
export const COMMON_UTILITIES = [
  { name: 'Oncor', kind: 'iou', map: 'https://stormcenter.oncor.com/' },
  { name: 'Trinity Valley Electric Cooperative', kind: 'coop', map: '' },
  { name: 'Farmers Electric Cooperative', kind: 'coop', map: '' },
  { name: 'Atmos Energy', kind: 'gas', map: '' },
];
/** The latest outage report for each utility, at or before `at`. */
export function latestByUtility(reports = [], at = Infinity) {
  const m = new Map();
  for (const r of reports.filter(live)) { if (T(r.at) > at) continue; const p = m.get(r.utilityId); if (!p || T(r.at) > T(p.at)) m.set(r.utilityId, r); }
  return m;
}
/** Customers out now: total and per utility, with percent of customers served where known. */
export function outageNow(utilities = [], reports = []) {
  const last = latestByUtility(reports), rows = [];
  let out = 0, served = 0;
  for (const u of utilities.filter(live)) {
    const r = last.get(u.id); if (!r) continue;
    const n = Math.max(0, +r.out || 0), s = +r.served || +u.served || 0;
    out += n; served += s;
    rows.push({ u, r, out: n, served: s || null, pct: s ? Math.round(n / s * 1000) / 10 : null, etr: r.etr || '' });
  }
  return { out, served: served || null, pct: served ? Math.round(out / served * 1000) / 10 : null, rows: rows.sort((a, b) => b.out - a.out) };
}
/** Total customers out at each report time (each utility's latest at that time), oldest first. */
export function outageSeries(reports = []) {
  const R = reports.filter(live).sort((a, b) => T(a.at) - T(b.at)), pts = [];
  for (const r of R) { const t = T(r.at), tot = [...latestByUtility(R, t).values()].reduce((s, x) => s + Math.max(0, +x.out || 0), 0); if (pts.length && pts.at(-1).t === t) pts.at(-1).out = tot; else pts.push({ t, out: tot }); }
  return pts;
}
/** Peak and trend from a series: 'rising', 'falling' or 'flat' over the last two points. */
export function outageTrend(series = []) {
  const peak = series.reduce((m, p) => p.out > m.out ? p : m, { out: 0, t: 0 });
  const [a, b] = series.slice(-2);
  const trend = !a || !b ? 'flat' : b.out > a.out ? 'rising' : b.out < a.out ? 'falling' : 'flat';
  return { peak, trend, restoredPct: peak.out ? Math.round((1 - (series.at(-1)?.out || 0) / peak.out) * 100) : null };
}

// ── critical facility power ────────────────────────────────────────────
/** Facility kinds in rough restoration priority order (lower first). */
export const FAC_KINDS = {
  hospital: { label: 'Hospital', rank: 1 },
  water: { label: 'Water treatment or pumping', rank: 2 },
  e911: { label: '911 or dispatch', rank: 2 },
  eoc: { label: 'EOC or government', rank: 3 },
  wastewater: { label: 'Wastewater or lift station', rank: 3 },
  nursing: { label: 'Nursing home or assisted living', rank: 3 },
  dialysis: { label: 'Dialysis center', rank: 3 },
  shelter: { label: 'Shelter or warming or cooling center', rank: 4 },
  fire: { label: 'Fire, EMS or police station', rank: 4 },
  telecom: { label: 'Cell site or telecom', rank: 5 },
  fuel: { label: 'Fuel station or depot', rank: 5 },
  other: { label: 'Other', rank: 6 },
};
export const POWER = {
  utility: { label: 'On utility power', color: '#2ee6a6' },
  generator: { label: 'On generator', color: '#ffd166' },
  none: { label: 'No power', color: '#ff3b5c' },
  unknown: { label: 'Not checked', color: '#6b7a8c' },
};
/** Hours of fuel left from what was reported and how long ago. */
export function fuelLeft(hours, at, now = Date.now()) {
  if (hours == null || hours === '' || !Number.isFinite(+hours)) return null;
  return Math.max(0, Math.round((+hours - (at ? (now - T(at)) / 3600000 : 0)) * 10) / 10);
}
/** Attention level 0-4 for a facility: no power at a life-safety site is the top. */
export function facLevel(f, now = Date.now()) {
  if (!live(f)) return 0;
  const life = (FAC_KINDS[f.kind]?.rank || 6) <= 3;
  if (f.power === 'none') return life ? 4 : 3;
  if (f.power === 'generator') { const h = fuelLeft(f.fuelHours, f.fuelAt, now); return h == null ? 2 : h < 12 ? (life ? 4 : 3) : h < 24 ? 3 : 2; }
  return f.power === 'utility' ? 1 : 0;
}
/** Restoration priority order: an assigned priority first, then kind rank, then the worse condition. */
export const facOrder = (now = Date.now()) => (a, b) => (+a.priority || 99) - (+b.priority || 99) || (FAC_KINDS[a.kind]?.rank || 6) - (FAC_KINDS[b.kind]?.rank || 6) || facLevel(b, now) - facLevel(a, now) || a.name.localeCompare(b.name);

// ── generators ─────────────────────────────────────────────────────────
export const GEN_SOURCES = { county: 'County-owned', city: 'City-owned', tdem: 'State (TDEM)', usace: 'USACE (FEMA mission)', rental: 'Rental or vendor', owner: 'Facility-owned', other: 'Other' };
export const GEN_STATUS = {
  requested: { label: 'Requested', color: '#ffd166' },
  enroute: { label: 'En route', color: '#4cc9f0' },
  running: { label: 'Installed and running', color: '#2ee6a6' },
  down: { label: 'Down (needs repair)', color: '#ff3b5c' },
  standby: { label: 'Installed, not running', color: '#c77dff' },
  returned: { label: 'Returned', color: '#6b7a8c' },
};
export const genOpen = (g) => live(g) && g.status !== 'returned';
/** Hours of fuel left on a running generator: gallons at the last fueling over gallons per hour, less the hours since. */
export function genHours(g, now = Date.now()) {
  if (!live(g) || g.status !== 'running' || !(+g.gph > 0) || g.fuelGal == null) return null;
  return Math.max(0, Math.round(((+g.fuelGal / +g.gph) - (now - T(g.fueledAt || g.startedAt)) / 3600000) * 10) / 10);
}
/** When the next fueling is due: with `margin` hours of fuel still in the tank. */
export function refuelDue(g, now = Date.now(), margin = 4) {
  const h = genHours(g, now);
  return h == null ? null : new Date(now + Math.max(0, h - margin) * 3600000).toISOString();
}
export const genLevel = (g, now = Date.now()) => !genOpen(g) ? 0 : g.status === 'down' ? 3 : (() => { const h = genHours(g, now); return h == null ? (g.status === 'requested' ? 2 : 1) : h < 4 ? 4 : h < 8 ? 3 : 1; })();

// ── fuel ───────────────────────────────────────────────────────────────
export const FUEL_KINDS = { stock: 'County fuel stock', station: 'Gas station', order: 'Fuel order' };
export const FUEL_TYPES = { diesel: 'Diesel', gasoline: 'Gasoline', propane: 'Propane', mixed: 'Diesel and gasoline' };
export const STATION_STATUS = { open: { label: 'Open, has fuel and power', color: '#2ee6a6' }, limited: { label: 'Limited (one fuel, cash only, lines)', color: '#ffd166' }, closed: { label: 'Closed or out', color: '#ff3b5c' } };
export const ORDER_STATUS = { ordered: { label: 'Ordered', color: '#ffd166' }, enroute: { label: 'En route', color: '#4cc9f0' }, delivered: { label: 'Delivered', color: '#2ee6a6' }, cancelled: { label: 'Cancelled', color: '#6b7a8c' } };
/** Gallons on hand by fuel type from the latest stock report at each site. */
export function fuelOnHand(recs = []) {
  const last = new Map();
  for (const r of recs.filter(r => live(r) && r.kind === 'stock')) { const k = (r.site || '').trim().toLowerCase(); const p = last.get(k); if (!p || T(r.at) > T(p.at)) last.set(k, r); }
  const by = { diesel: 0, gasoline: 0, propane: 0 };
  for (const r of last.values()) { by.diesel += +r.diesel || 0; by.gasoline += +r.gasoline || 0; by.propane += +r.propane || 0; }
  return { by, sites: [...last.values()] };
}
/** Diesel the running generators burn per day. */
export const dieselPerDay = (gens = []) => Math.round(gens.filter(g => live(g) && g.status === 'running' && (g.fuel || 'diesel') === 'diesel').reduce((s, g) => s + (+g.gph || 0), 0) * 24);

// ── gas, pipelines and the grid ────────────────────────────────────────
export const GAS_KINDS = {
  gasout: { label: 'Natural gas outage', level: 2 },
  leak: { label: 'Gas leak', level: 3 },
  pipeline: { label: 'Pipeline incident', level: 3 },
  grid: { label: 'ERCOT grid condition', level: 0 },
  fuelshort: { label: 'Fuel supply disruption', level: 2 },
};
/** ERCOT's public grid conditions, in order. Rotating outages are load shed under EEA 3. */
export const GRID = {
  normal: { label: 'Normal', color: '#2ee6a6', level: 1 },
  watch: { label: 'Weather Watch', color: '#4cc9f0', level: 1 },
  conserve: { label: 'Conservation appeal', color: '#ffd166', level: 2 },
  eea1: { label: 'Energy Emergency Alert 1', color: '#ff9f1c', level: 3 },
  eea2: { label: 'Energy Emergency Alert 2', color: '#ff6b35', level: 3 },
  eea3: { label: 'Energy Emergency Alert 3', color: '#ff3b5c', level: 4 },
  shed: { label: 'Rotating outages (load shed)', color: '#ff3b5c', level: 4 },
};
export const gasOpen = (g) => live(g) && !g.closedAt && g.kind !== 'grid';
/** The current grid condition: the latest grid record. */
export function gridNow(recs = []) {
  return recs.filter(r => live(r) && r.kind === 'grid').sort((a, b) => T(b.at) - T(a.at))[0] || null;
}
export const LINKS = [
  { label: 'ERCOT grid conditions', url: 'https://www.ercot.com/gridmktinfo/dashboards' },
  { label: 'PowerOutage.us: Texas by county', url: 'https://poweroutage.us/area/state/texas' },
  { label: 'Oncor outage map', url: 'https://stormcenter.oncor.com/' },
];

// ── status text ────────────────────────────────────────────────────────
const n = (x) => Number(x).toLocaleString('en-US');
export function statusText({ incident, utilities = [], reports = [], facs = [], gens = [], fuel = [], gas = [], now = Date.now() }) {
  const L = [];
  L.push(`Energy (ESF 12) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const g = gridNow(gas);
  if (g) L.push(`ERCOT grid: ${GRID[g.grid]?.label || 'not given'}${g.note ? ` (${g.note})` : ''}.`);
  const o = outageNow(utilities, reports), tr = outageTrend(outageSeries(reports));
  if (o.rows.length) {
    L.push(`Customers without power: ${n(o.out)}${o.pct != null ? ` (${o.pct}% of those served)` : ''}, ${tr.trend}${tr.peak.out ? `; peak ${n(tr.peak.out)}, ${tr.restoredPct}% restored since` : ''}.`);
    L.push(`  ${o.rows.map(x => `${x.u.name} ${n(x.out)}${x.etr ? `, estimated restoration ${x.etr}` : ''}`).join('; ')}.`);
  }
  const F = facs.filter(live);
  const noP = F.filter(f => f.power === 'none'), onG = F.filter(f => f.power === 'generator');
  if (F.length) L.push(`Critical facilities: ${F.filter(f => f.power === 'utility').length} on utility power, ${onG.length} on generator, ${noP.length} with no power${F.filter(f => f.power === 'unknown').length ? `, ${F.filter(f => f.power === 'unknown').length} not checked` : ''}.`);
  if (noP.length) L.push(`  No power: ${noP.sort(facOrder(now)).map(f => f.name).join('; ')}.`);
  const low = onG.filter(f => { const h = fuelLeft(f.fuelHours, f.fuelAt, now); return h != null && h < 24; });
  if (low.length) L.push(`  Generator fuel under 24 hours: ${low.map(f => `${f.name} (${fuelLeft(f.fuelHours, f.fuelAt, now)} h)`).join('; ')}.`);
  const G = gens.filter(genOpen);
  if (G.length) L.push(`Generators: ${Object.entries(GEN_STATUS).filter(([k]) => k !== 'returned').map(([k, v]) => [G.filter(x => x.status === k).length, v.label.toLowerCase()]).filter(([c]) => c).map(([c, l]) => `${c} ${l}`).join(', ')}; ${n(dieselPerDay(gens))} gallons of diesel a day.`);
  const fo = fuelOnHand(fuel);
  if (fo.sites.length) L.push(`County fuel on hand: ${n(fo.by.diesel)} gallons diesel, ${n(fo.by.gasoline)} gallons gasoline${fo.by.propane ? `, ${n(fo.by.propane)} gallons propane` : ''}.`);
  const st = fuel.filter(r => live(r) && r.kind === 'station');
  if (st.length) L.push(`Gas stations reported: ${st.filter(s => s.status === 'open').length} open, ${st.filter(s => s.status === 'limited').length} limited, ${st.filter(s => s.status === 'closed').length} closed.`);
  const gx = gas.filter(gasOpen);
  if (gx.length) L.push(`Gas and pipelines: ${gx.map(x => `${GAS_KINDS[x.kind].label.toLowerCase()} at ${x.where || 'a marked location'}${x.customers ? ` (${n(x.customers)} customers)` : ''}`).join('; ')}.`);
  return L.join('\n');
}
