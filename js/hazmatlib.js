// Oil and Hazardous Materials (ESF 10): the rules behind the page, free of
// the DOM so they can be tested. Releases with containment and the regulatory
// notifications, air monitoring readings against action levels and AEGLs
// (flagged when above a limit outside the modeled threat area; the model's
// area changes only when someone reruns it), hazmat teams, entries with an air
// clock, decon lines with counts, and EPCRA Tier II facilities near a release.
import { contains } from './areas.js';

const live = (r) => r && !r.deletedAt;

// ── releases ───────────────────────────────────────────────────────────
export const SOURCES = {
  fixed: 'Fixed facility',
  highway: 'Highway transport (truck)',
  rail: 'Rail',
  pipeline: 'Pipeline',
  water: 'Vessel or waterway',
  unknown: 'Unknown or abandoned (orphan)',
};
/** Where the release stands, in order. */
export const CONTAIN = {
  active: { label: 'Still releasing', color: '#ff3b5c', rank: 0 },
  stopped: { label: 'Stopped, not contained', color: '#ff9f1c', rank: 1 },
  contained: { label: 'Contained', color: '#ffd166', rank: 2 },
  cleanup: { label: 'Cleanup under way', color: '#4cc9f0', rank: 3 },
  closed: { label: 'Cleanup complete', color: '#2ee6a6', rank: 4 },
};
export const QTY_UNITS = { gal: 'gallons', lb: 'pounds', bbl: 'barrels', cuft: 'cubic feet', unk: 'unknown' };
export const relOpen = (r) => live(r) && r.status !== 'closed';

/**
 * Regulatory notifications. The responsible party carries the legal duty to
 * report; the EOC records whether it was done, by whom, and the report number.
 * `when` says which releases it applies to. Phone numbers are the published
 * 24-hour lines; confirm them against the county plan.
 */
export const NOTIFY = {
  nrc: { label: 'National Response Center', phone: '1-800-424-8802', why: 'Oil reaching water (a sheen), a CERCLA or EPCRA reportable quantity, or a transportation incident meeting 49 CFR 171.15 (a death or hospitalization, the public evacuated, or a major road closed an hour or more)' },
  tceq: { label: 'TCEQ (Texas spill line)', phone: '1-800-832-8224', why: 'A reportable quantity in Texas, or any discharge reaching water in the state' },
  lepc: { label: 'Local Emergency Planning Committee (LEPC)', phone: '', why: 'An EPCRA section 304 release of an extremely hazardous substance or CERCLA substance above its reportable quantity' },
  rrc: { label: 'Railroad Commission of Texas', phone: '', why: 'A pipeline, oil or gas well, or oil and gas facility release' },
  phmsa: { label: 'PHMSA written report (Form 5800.1)', phone: '', why: 'A hazmat transportation incident, within 30 days' },
  chemtrec: { label: 'CHEMTREC (for product information)', phone: '1-800-424-9300', why: 'Shipper and product information for a transport release; not a regulatory report' },
};
/** Notifications that apply to a release, from what is known about it. */
export function notifyDue(r) {
  const k = new Set();
  const transport = ['highway', 'rail', 'water'].includes(r.source);
  if (r.reachedWater || r.overRq || (transport && r.dotSerious)) k.add('nrc');
  if (r.overRq || r.reachedWater) k.add('tceq');
  if (r.overRq) k.add('lepc');
  if (r.source === 'pipeline' || r.oilGas) k.add('rrc');
  if (r.source === 'pipeline') k.add('nrc');
  if (transport) { k.add('phmsa'); k.add('chemtrec'); }
  return Object.keys(NOTIFY).filter(x => k.has(x));
}
/** Due notifications not yet recorded (CHEMTREC is a resource, never counted as missing). */
export function notifyMissing(r) {
  const done = new Set((r.notified || []).map(n => n.to));
  return notifyDue(r).filter(k => k !== 'chemtrec' && k !== 'phmsa' && !done.has(k));
}

// ── air monitoring ─────────────────────────────────────────────────────
/** What a reading measures, with its unit and fixed limits where there are any. */
export const GASES = {
  lel: { label: 'Combustible gas (LEL)', unit: '% LEL' },
  o2: { label: 'Oxygen', unit: '% O2' },
  h2s: { label: 'Hydrogen sulfide', unit: 'ppm', chem: 'h2s' },
  co: { label: 'Carbon monoxide', unit: 'ppm', chem: 'co' },
  voc: { label: 'VOCs (PID)', unit: 'ppm' },
  chem: { label: 'The released chemical', unit: 'ppm' },
};
export const INSTRUMENTS = { multi: 'Multi-gas meter', pid: 'Photoionization detector (PID)', single: 'Single-gas meter', tube: 'Colorimetric tube', fixed: 'Fixed or area monitor', lab: 'Lab sample' };

/**
 * Assess one reading. `chem` is the released chemical from the library (its
 * aegl array is 60-minute AEGL-1, -2, -3 in ppm); `actionPpm` is an action level
 * the incident set for PID or chemical readings. Returns { level 0-4, term, over }
 * where `over` means above a limit that matters for protective actions.
 */
export function assessReading(rd, { chem = null, actionPpm = null, gasChem = {} } = {}) {
  const v = +rd.value;
  if (!Number.isFinite(v)) return { level: 0, term: 'No value', over: false };
  if (rd.gas === 'lel') return v >= 10 ? { level: 4, term: '10% LEL or more', over: true } : v > 0 ? { level: 2, term: 'Above zero LEL', over: false } : { level: 1, term: 'None detected', over: false };
  if (rd.gas === 'o2') return v < 19.5 ? { level: 4, term: 'Oxygen deficient', over: true } : v > 23.5 ? { level: 4, term: 'Oxygen enriched', over: true } : { level: 1, term: 'Normal oxygen', over: false };
  const c = rd.gas === 'chem' ? chem : gasChem[GASES[rd.gas]?.chem] || null;
  const a = c?.aegl || [];
  if (a[2] != null && v >= a[2]) return { level: 4, term: 'Above AEGL-3', over: true };
  if (a[1] != null && v >= a[1]) return { level: 4, term: 'Above AEGL-2', over: true };
  if (a[0] != null && v >= a[0]) return { level: 3, term: 'Above AEGL-1', over: true };
  if (actionPpm != null && actionPpm !== '' && v >= +actionPpm) return { level: 3, term: 'Above the action level', over: true };
  return v > 0 ? { level: 2, term: c?.aegl?.some(x => x != null) || actionPpm ? 'Below limits' : 'Detected (no limit set)', over: false } : { level: 1, term: 'None detected', over: false };
}
/**
 * A reading above a limit at a place outside every threat area on the incident
 * that has not been lifted. This is a flag for the incident commander; it never
 * changes the area.
 */
export function outsideArea(rd, areas = []) {
  if (rd.lat == null || rd.lon == null || !Number.isFinite(+rd.lat)) return false;
  const on = areas.filter(a => live(a) && a.status !== 'lifted' && a.geometry);
  return !on.some(a => contains(a.geometry, +rd.lon, +rd.lat));
}

// ── teams, entries and decon ───────────────────────────────────────────
export const UNIT_KINDS = { team: 'Hazmat team', decon: 'Decon line', contractor: 'Cleanup contractor', monitor: 'Air monitoring team' };
export const TEAM_TYPES = { t1: 'Type 1 (Level A capable)', t2: 'Type 2', t3: 'Type 3', other: 'Not typed' };
export const DECON_TYPES = { technical: 'Technical (responders)', mass: 'Mass (the public)', emergency: 'Emergency (gross)' };
export const UNIT_STATUS = {
  requested: { label: 'Requested', color: '#ffd166' },
  staged: { label: 'Staged', color: '#4cc9f0' },
  working: { label: 'Working', color: '#ff9f1c' },
  oos: { label: 'Out of service', color: '#ff3b5c' },
  released: { label: 'Released', color: '#6b7a8c' },
};
export const unitOpen = (u) => live(u) && u.status !== 'released';
export const PPE = { A: 'Level A (vapor-tight)', B: 'Level B (splash, SCBA)', C: 'Level C (APR)', D: 'Level D (work uniform)' };
/** Minutes on air for an entry still in; null once out. */
export function onAir(e, now = Date.now()) {
  if (!live(e) || e.outAt || !e.inAt) return null;
  return Math.max(0, Math.floor((now - Date.parse(e.inAt)) / 60000));
}
/**
 * Where an entry stands against its air: 'out', 'ok', 'due' (three quarters of
 * the rated air used: start out) or 'over' (past the rated air).
 */
export function airState(e, now = Date.now()) {
  const m = onAir(e, now);
  if (m == null) return 'out';
  const air = +e.airMin || 30;
  return m >= air ? 'over' : m >= air * 0.75 ? 'due' : 'ok';
}
export const deconTotal = (u) => (+u.amb || 0) + (+u.nonamb || 0) + (+u.resp || 0);

// ── Tier II facilities ─────────────────────────────────────────────────
const toRad = (d) => d * Math.PI / 180;
export function miles(a, b) {
  const R = 3958.8, dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Tier II facilities within `radius` miles of a point, nearest first, with the distance. */
export function tier2Near(facs, pt, radius = 1) {
  if (pt?.lat == null) return [];
  return facs.filter(f => live(f) && f.lat != null).map(f => ({ ...f, mi: miles(pt, f) })).filter(f => f.mi <= radius).sort((a, b) => a.mi - b.mi);
}
const norm = (s) => String(s ?? '').trim();
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[,\s]/g, '')); return Number.isFinite(v) ? v : null; };
/**
 * Tier II rows (one chemical per row, as most Tier II exports give them) to
 * facilities, grouped by name and address. Column names are matched loosely.
 */
export function tier2FromRows(rows) {
  const pick = (r, ...ks) => { for (const k of Object.keys(r)) { const n = k.toLowerCase().replace(/[^a-z0-9]/g, ''); if (ks.some(x => n === x || n.startsWith(x))) return r[k]; } return ''; };
  const out = new Map();
  for (const r of rows) {
    const name = norm(pick(r, 'facilityname', 'facility', 'name', 'sitename'));
    if (!name) continue;
    const addr = norm(pick(r, 'streetaddress', 'address', 'street', 'location'));
    const key = `${name.toLowerCase()}|${addr.toLowerCase()}`;
    const f = out.get(key) || { name, addr, city: norm(pick(r, 'city')), lat: num(pick(r, 'latitude', 'lat')), lon: num(pick(r, 'longitude', 'lon', 'long', 'lng')), phone: norm(pick(r, 'emergencyphone', '24hourphone', '24hrphone', 'phone')), contact: norm(pick(r, 'emergencycontact', 'contact')), chems: [] };
    const chem = norm(pick(r, 'chemicalname', 'chemical', 'substance', 'product'));
    if (chem) f.chems.push({ name: chem, cas: norm(pick(r, 'cas', 'casnumber')), maxLb: num(pick(r, 'maxamount', 'maximumamount', 'maxquantity', 'maxdailyamount', 'max')), ehs: /^(y|yes|true|1|x)$/i.test(norm(pick(r, 'ehs', 'extremelyhazardous'))) });
    out.set(key, f);
  }
  return [...out.values()];
}
export const tier2Ehs = (f) => (f.chems || []).filter(c => c.ehs);

// ── status text ────────────────────────────────────────────────────────
const fmtN = (n) => Number(n).toLocaleString('en-US');
export function statusText({ incident, releases = [], readings = [], units = [], entries = [], areas = [], chemOf = () => null, assess = null, now = Date.now() }) {
  const asr = assess || ((x) => assessReading(x, { chem: chemOf(x.releaseId) }));
  const L = [];
  L.push(`Oil and Hazardous Materials (ESF 10) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const R = releases.filter(live);
  if (!R.length) L.push('No releases recorded.');
  for (const r of R) {
    const c = CONTAIN[r.status] || CONTAIN.active;
    const qty = r.qty ? `${fmtN(r.qty)} ${QTY_UNITS[r.unit] || ''}`.trim() : 'quantity unknown';
    L.push(`${r.product || 'Unknown product'}${r.un ? ` (UN ${r.un})` : ''} at ${r.location || 'the marked location'}: ${c.label.toLowerCase()}, ${qty}${r.reachedWater ? `, reached ${r.waterbody || 'water'}` : ''}${r.rp ? `. Responsible party ${r.rp}` : ''}.`);
    const miss = notifyMissing(r);
    if (miss.length && r.status !== 'closed') L.push(`  Notifications not yet confirmed: ${miss.map(k => NOTIFY[k].label).join(', ')}.`);
  }
  const rd = readings.filter(live);
  if (rd.length) {
    const hot = rd.map(x => ({ x, a: asr(x) })).filter(o => o.a.over);
    const out = hot.filter(o => outsideArea(o.x, areas));
    L.push(`Air monitoring: ${rd.length} reading${rd.length === 1 ? '' : 's'}, ${hot.length} above a limit${out.length ? `; ${out.length} of them outside the threat area (${out.map(o => `${o.x.value} ${GASES[o.x.gas].unit} at ${o.x.location || 'a marked point'}`).join('; ')}). Decide whether to widen the protective action` : ''}.`);
  }
  const U = units.filter(unitOpen);
  if (U.length) L.push(`Teams and decon: ${U.map(u => `${u.name} ${UNIT_STATUS[u.status].label.toLowerCase()}`).join(', ')}.`);
  const D = units.filter(u => live(u) && u.kind === 'decon').reduce((s, u) => s + deconTotal(u), 0);
  if (D) L.push(`Through decon: ${D} people.`);
  const E = entries.filter(e => onAir(e, now) != null);
  if (E.length) L.push(`Entries in the hot zone now: ${E.map(e => `${e.team || 'entry team'} (${e.ppe ? `Level ${e.ppe}, ` : ''}${onAir(e, now)} of ${e.airMin || 30} min on air${e.backup ? '' : ', NO BACKUP TEAM'})`).join('; ')}.`);
  return L.join('\n');
}
