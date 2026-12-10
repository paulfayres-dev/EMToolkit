// Situational awareness: what is above normal for this Operational Period,
// for the whole EOC or for one ESF. Hazards come from Hazard Awareness
// (js/hazwatch.js) cut to the period; operations come from the toolkit's own
// records. Free of the DOM so it can be tested.
import { debrisTotals } from './pwlib.js';
import { sysName } from './commslib.js';
import { typeOf } from './fieldlib.js';
import { unitsWithStatus, tally, maOpen, MA_SYSTEMS } from './firelib.js';
import { overdue, rumorOpen, SPREAD } from './jiclib.js';
import { reqOpen, PRIORITY, SITUATIONS, waited, parOverdue, parAge } from './sarlib.js';
import { CONTAIN, NOTIFY, notifyMissing, assessReading, outsideArea, GASES, onAir, airState } from './hazmatlib.js';
import { siteTight, fill, SITE_KINDS, CALL_KINDS, callOpen, damageTotals, DESIGNATION_PCT, diseaseLive, DISEASE_STATUS, ACTION_KINDS } from './aglib.js';
import { pointOpen, pointLevel, reliefState, staffing, curfewActive, secTotals, SEC_KINDS, POINT_KINDS, officers } from './pslib.js';
import { outageNow, facLevel, fuelLeft, POWER as EPOWER, genLevel, genHours, GEN_STATUS, gasOpen, GAS_KINDS, gridNow, GRID } from './energylib.js';
import { isEssential, BIZ_KINDS, lifelinesNow, lifeLevel, SECTORS, supplyOpen, COMMODITIES, SUPPLY_LEVEL, econ, SBA } from './bizlib.js';
import { contactOverdue, CONTACT_KINDS, rising, TOPICS, misUnsent, PLATFORMS, followOpen } from './eaflib.js';
import { sigPending, lifelinesNow as llLatest, LIFELINES, DECL_KINDS, expiring, hoursLeft } from './sitreplib.js';
import { CHEMICALS } from './chem/db.js';
import { hospitalsWithStatus, HOSP_STATUS, facsWithStatus, mfConcern, MF_STATUS, sceneSummary, phOpen, PH_KINDS } from './healthlib.js';

/**
 * Attention rank 0-4 shared with Hazard Awareness: it sorts the list and
 * colors the stripe. It has no words of its own; each item's badge (`term`)
 * is the source's word: an SPC category, an NWS product, a record's status.
 */
export const LV = [
  { n: 0, color: '#3a4a5e' },
  { n: 1, color: '#2ee6a6' },
  { n: 2, color: '#ffd166' },
  { n: 3, color: '#ff9f1c' },
  { n: 4, color: '#ff3b5c' },
];
/** Shown as needing attention from this level up; lower levels sit under "Also watching". */
export const SHOW_FROM = 2;

export const HAZ_IDS = ['severe', 'tornado', 'tstmwind', 'hail', 'tropical', 'flood', 'winter', 'heat', 'wind', 'fire', 'air', 'marine', 'civil', 'quake', 'tsunami', 'volcano', 'info', 'other'];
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
  tfr: { label: 'FAA flight restrictions (TFRs) over the area', icon: '✈' },
  firegap: { label: 'Fire departments with no units available', icon: '🚒' },
  mutualaid: { label: 'Fire mutual aid requested, not yet accepted', icon: '🤝' },
  hospdiv: { label: 'Hospitals on diversion, closed or without power', icon: '🏥' },
  mci: { label: 'Patients still at a casualty scene', icon: '🚑' },
  medfac: { label: 'Nursing homes and medical facilities evacuating or without power', icon: '🛏' },
  boil: { label: 'Boil water notices in effect', icon: '💧' },
  sarreq: { label: 'Rescue requests open', icon: '🆘' },
  sarpar: { label: 'SAR teams with a PAR overdue', icon: '⏱' },
  hzleak: { label: 'Releases still releasing or in water', icon: '☣' },
  hzread: { label: 'Air readings above a limit outside the threat area', icon: '📟' },
  hzentry: { label: 'Hot zone entries at or past their air', icon: '🫁' },
  hznotify: { label: 'Release notifications not yet confirmed', icon: '☎' },
  agcall: { label: 'Animal calls open', icon: '🐾' },
  agsite: { label: 'Pet shelters or livestock sites full or nearly full', icon: '🐄' },
  agdisease: { label: 'Animal or plant disease suspected or confirmed', icon: '🦠' },
  agloss: { label: 'Crop losses at 30% or more', icon: '🌾' },
  engrid: { label: 'ERCOT grid emergency or conservation appeal', icon: '🔌' },
  enout: { label: 'Customers without power', icon: '⚡' },
  enfac: { label: 'Critical facilities without power or low on fuel', icon: '🏭' },
  engen: { label: 'Generators low on fuel or down', icon: '⛽' },
  engas: { label: 'Gas leaks and pipeline incidents', icon: '🔥' },
  pscurfew: { label: 'Curfew in effect', icon: '🌙' },
  pspoint: { label: 'Control points and posts needing staff or relief', icon: '🛡' },
  psshort: { label: 'Officers short of what the posts need', icon: '👮' },
  pssec: { label: 'Looting and security incidents (24 hours)', icon: '🚨' },
  bizess: { label: 'Essential businesses closed (grocery, pharmacy, fuel, bank)', icon: '🏪' },
  bizlife: { label: 'Water, phone, internet and other lifeline outages', icon: '🚰' },
  bizsupply: { label: 'Supply chain shortages', icon: '🚚' },
  bizsba: { label: 'SBA declaration counts reached', icon: '💲' },
  jicreview: { label: 'Public messages awaiting Policy Group approval', icon: '📣' },
  jicmedia: { label: 'Media inquiries past deadline', icon: '🎙' },
  jicrumor: { label: 'Rumors spreading', icon: '💬' },
  eainq: { label: "Elected officials' inquiries past due", icon: '🏛' },
  eamis: { label: 'Misinformation not yet sent to rumor control', icon: '⚠' },
  eacalls: { label: 'Inquiry line topics rising', icon: '☎' },
  eafollow: { label: 'Community follow-ups owed', icon: '🚪' },
  sigpend: { label: 'Significant events awaiting approval', icon: '★' },
  llunstable: { label: 'Community Lifelines set unstable', icon: '🧭' },
  declexp: { label: 'Local declarations about to lapse', icon: '📜' },
  starnf: { label: 'STAR requests not filled', icon: '⭐' },
};
const ALL_OPS = Object.keys(OPS);
// Severe weather is four hazards in SPC's terms; a view that watches one watches all four.
const SVR = ['severe', 'tornado', 'tstmwind', 'hail'];
const sv = (xs) => xs.flatMap(x => x === 'severe' ? SVR : [x]);
/**
 * Default view for each ESF: the hazards that bear on its work and the records it acts on.
 * ESF 5 (Information and Planning) and ESF 15 (External Affairs) see everything.
 * Each can be changed on the dashboard (saved per device).
 */
export const ESF_VIEWS = {
  1: { hazards: sv(['severe', 'tropical', 'flood', 'winter', 'wind', 'fire', 'quake', 'air', 'marine', 'civil']), ops: ['incident', 'evac', 'closure', 'rides', 'tfr'] },
  2: { hazards: ['tropical', 'winter', 'civil'], ops: ['incident', 'comms', 'internet'] },
  3: { hazards: sv(['severe', 'tropical', 'flood', 'winter', 'wind', 'quake', 'civil']), ops: ['incident', 'closure', 'pwsite', 'unsafe', 'debris'] },
  4: { hazards: sv(['fire', 'severe', 'wind', 'heat', 'air']), ops: ['incident', 'firegap', 'mutualaid', 'evac', 'needs', 'tfr'] },
  5: { hazards: HAZ_IDS, ops: ALL_OPS },
  6: { hazards: sv(['severe', 'tropical', 'flood', 'winter', 'heat', 'civil']), ops: ['incident', 'evac', 'rides'] },
  7: { hazards: sv(['tropical', 'winter', 'flood', 'severe']), ops: ['incident', 'urgent', 'starnf'] },
  8: { hazards: sv(['heat', 'winter', 'tropical', 'flood', 'severe', 'air']), ops: ['incident', 'hospdiv', 'mci', 'medfac', 'boil', 'evac', 'needs'] },
  9: { hazards: sv(['severe', 'flood', 'tropical', 'quake', 'marine', 'civil']), ops: ['incident', 'sarreq', 'sarpar', 'needs', 'unsafe', 'closure'] },
  10: { hazards: sv(['severe', 'flood', 'tropical', 'wind', 'quake', 'air', 'civil']), ops: ['incident', 'hzleak', 'hzread', 'hzentry', 'hznotify', 'evac', 'needs'] },
  11: { hazards: ['heat', 'winter', 'fire', 'flood', 'tropical'], ops: ['incident', 'agcall', 'agsite', 'agdisease', 'agloss', 'needs'] },
  12: { hazards: sv(['tropical', 'winter', 'heat', 'severe', 'wind', 'civil']), ops: ['incident', 'engrid', 'enout', 'enfac', 'engen', 'engas', 'comms'] },
  13: { hazards: sv(['severe', 'tropical', 'flood', 'fire', 'winter', 'civil', 'marine']), ops: ['incident', 'pscurfew', 'pspoint', 'psshort', 'pssec', 'evac', 'closure', 'needs'] },
  14: { hazards: sv(['tropical', 'winter', 'severe', 'flood', 'quake']), ops: ['incident', 'bizess', 'bizlife', 'bizsupply', 'bizsba', 'enout', 'comms', 'pwsite'] },
  15: { hazards: HAZ_IDS, ops: ['jicreview', 'jicmedia', 'jicrumor', 'eainq', 'eamis', 'eacalls', 'eafollow', ...ALL_OPS.filter(k => !k.startsWith('jic') && !k.startsWith('ea'))] },
};
export const GENERAL = { hazards: HAZ_IDS, ops: ALL_OPS };
/** The view for an ESF (or the general one), with any change saved for it. */
export function viewFor(esf, saved = {}) {
  const base = esf ? ESF_VIEWS[esf] || GENERAL : GENERAL;
  const s = saved[esf || 'all'];
  // Views saved before severe weather was split keep their meaning.
  const hz = s?.hazards ? (s.hazards.includes('severe') && !s.hazards.some(h => SVR.includes(h) && h !== 'severe') ? sv(s.hazards) : s.hazards) : base.hazards;
  return { hazards: hz, ops: s?.ops || base.ops, custom: !!s };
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
  const add = (kind, level, r, title, detail, href, geom = null, term = '') => out.push({ kind, level, term, title, detail, href, geom, exercise: !!(r?.exercise || incOf[r?.incidentId]?.exercise), incident: incOf[r?.incidentId]?.name || '' });
  const q = (i) => `?incident=${encodeURIComponent(i)}`;
  if (on.has('incident')) for (const i of open) out.push({ kind: 'incident', level: i.phase === 'recovery' ? 1 : 2, term: i.phase === 'recovery' ? 'Recovery' : 'Response', title: `${i.name || 'Untitled incident'}`, detail: `${i.type || 'Incident'}${i.phase === 'recovery' ? ', in recovery' : ', in response'}`, href: `ops.html${q(i.id)}`, geom: pt(i), exercise: !!i.exercise, incident: i.name || '' });
  if (on.has('evac')) for (const a of mine('areas').filter(a => a.status === 'ordered')) add('evac', a.action === 'evacuate' ? 4 : 3, a, `${a.action === 'evacuate' ? 'Evacuation' : a.action === 'shelter' ? 'Shelter in place' : 'Advisory'}: ${a.name || 'area'}`, `Ordered${a.orderedBy ? ` by ${a.orderedBy}` : ''}`, `evacuation.html${q(a.incidentId)}&area=${encodeURIComponent(a.id)}`, a.geometry || null, 'Ordered');
  if (on.has('closure')) for (const c of mine('closures').filter(c => c.status !== 'reopened')) add('closure', c.evacRoute ? 3 : 2, c, `${c.status === 'closed' ? 'Closed' : 'Restricted'}: ${c.road}${c.limits ? ` ${c.limits}` : ''}`, `${c.reason || ''}${c.evacRoute ? `${c.reason ? '; ' : ''}on an evacuation route` : ''}`, `roads.html${q(c.incidentId)}`, pt(c), c.status === 'closed' ? 'Closed' : 'Restricted');
  if (on.has('rides')) {
    const w = mine('rides').filter(r => r.status === 'waiting');
    const by = groupBy(w, r => r.incidentId);
    for (const [id, rs] of by) add('rides', 2, rs[0], `${plural(rs.length, 'ride request')} waiting`, 'No vehicle assigned yet', `transport.html${q(id)}`, null, 'Waiting');
  }
  if (on.has('comms')) for (const s of mine('commsys').filter(s => !s.retired && (s.status === 'down' || s.status === 'degraded'))) add('comms', s.status === 'down' ? 3 : 2, s, `${sysName(s)} ${s.status}`, `${s.ticket ? `Ticket ${s.ticket}` : ''}${s.etr ? `${s.ticket ? ', ' : ''}restoration ${s.etr}` : ''}`, `comms.html${q(s.incidentId)}`, pt(s), s.status === 'down' ? 'Down' : 'Degraded');
  if (on.has('pwsite')) {
    const by = groupBy(mine('pwsites').filter(s => s.status !== 'done'), s => s.incidentId);
    for (const [id, ss] of by) { const cost = ss.reduce((t, s) => t + (+s.estimate || 0), 0); add('pwsite', 2, ss[0], `${plural(ss.length, 'damaged public site')} not yet repaired`, cost ? `Estimated $${Math.round(cost).toLocaleString('en-US')}` : 'No estimates yet', `publicworks.html${q(id)}`, null, 'Not repaired'); }
  }
  if (on.has('unsafe')) for (const i of mine('pwinsp').filter(i => i.placard === 'unsafe')) add('unsafe', 2, i, `Unsafe (red placard): ${i.addr || 'building'}`, i.use || '', `publicworks.html${q(i.incidentId)}`, pt(i), 'Unsafe');
  if (on.has('debris')) {
    const by = groupBy(mine('debrissites').filter(s => s.open !== false), s => s.incidentId);
    for (const [id, ds] of by) {
      const t = debrisTotals((data.debrisloads || []).filter(l => l.incidentId === id), ds);
      for (const s of t.sites.filter(s => s.full != null && s.full >= 0.8)) add('debris', s.full >= 1 ? 3 : 2, s, `Debris site ${Math.round(s.full * 100)}% full: ${s.name}`, `${Math.round(s.cy).toLocaleString('en-US')} of ${Math.round(+s.capacity).toLocaleString('en-US')} CY`, `publicworks.html${q(id)}`, pt(s), `${Math.round(s.full * 100)}% full`);
    }
  }
  if (on.has('needs')) for (const r of mine('reports').filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate')) add('needs', 2, r, `Needs a response: ${typeOf(r.type).label}`, (r.narrative || '').slice(0, 120), `field.html${q(r.incidentId)}`, pt(r), 'Needs response');
  if (on.has('urgent')) for (const r of mine('requests').filter(r => r.priority === 'urgent' && ['requested', 'approved', 'ordered', 'enroute'].includes(r.status))) add('urgent', 2, r, `Urgent request${r.n ? ` RR-${r.n}` : ''}: ${r.qty > 1 ? `${r.qty} × ` : ''}${r.kind || 'resource'}`, r.status, `resources.html${q(r.incidentId)}`, null, 'Urgent');
  // Fire departments are the agency's roster, not an incident's: real status only, never an exercise's.
  if (on.has('firegap') && (data.firedepts || []).length) {
    for (const d of tally(unitsWithStatus(data.firedepts, data.firestatus || [], data.incidents || [], null)).gaps)
      out.push({ kind: 'firegap', level: 2, term: 'No units available', title: `No units available: ${d.name}`, detail: 'Every unit is committed, on mutual aid or out of service. Cover the area with mutual aid or move-ups.', href: 'firefighting.html', geom: d.lat != null ? pt(d) : null, exercise: false, incident: '' });
  }
  if (on.has('mutualaid')) for (const m of mine('firemutual').filter(m => maOpen(m) && m.direction === 'in' && m.status === 'requested')) add('mutualaid', 2, m, `Mutual aid requested: ${m.resource}`, `${m.agency ? `From ${m.agency}, ` : ''}${MA_SYSTEMS[m.system]?.label || ''}${m.reqNo ? ` ${m.reqNo}` : ''}`, `firefighting.html${q(m.incidentId)}`, null, 'Requested');
  // Hospitals and medical facilities are the agency's lists, not an incident's: real status only.
  if (on.has('hospdiv') && (data.hospitals || []).length)
    for (const h of hospitalsWithStatus(data.hospitals, data.hospstatus || [], data.incidents || [], null, now).filter(h => ['diversion', 'closed'].includes(h.status) || h.rec?.power === 'none'))
      out.push({ kind: 'hospdiv', level: h.status === 'closed' || h.rec?.power === 'none' ? 3 : 2, term: h.rec?.power === 'none' && !['diversion', 'closed'].includes(h.status) ? 'No power' : HOSP_STATUS[h.status].label, title: `${h.name}: ${HOSP_STATUS[h.status].label.toLowerCase()}${h.rec?.power === 'none' ? ', no power' : h.rec?.power === 'generator' ? ', on generator' : ''}`, detail: h.rec?.note || `Reported ${h.rec?.by ? `by ${h.rec.by}` : ''}`, href: 'health.html', geom: h.lat != null ? pt(h) : null, exercise: false, incident: '' });
  if (on.has('medfac') && (data.medfacs || []).length)
    for (const f of facsWithStatus(data.medfacs, data.medfacstatus || [], data.incidents || [], null).filter(mfConcern))
      out.push({ kind: 'medfac', level: f.status === 'evacuating' ? 3 : 2, term: f.status === 'evacuating' ? 'Evacuating' : 'No power', title: `${f.name}: ${MF_STATUS[f.status].label.toLowerCase()}${f.rec?.power === 'none' ? ', no power' : ''}`, detail: f.rec?.residents ? `${f.rec.residents} residents or patients` : '', href: 'health.html', geom: f.lat != null ? pt(f) : null, exercise: false, incident: '' });
  if (on.has('mci')) for (const s of mine('mciscenes').filter(s => !s.closed)) { const m = sceneSummary(s, mine('mcitransports')); if (m.leftN) add('mci', m.left.red ? 4 : 3, s, `Casualties at ${s.name}: ${m.leftN} still at the scene`, `${m.left.red} immediate, ${m.left.yellow} delayed, ${m.left.green} minor waiting; ${m.movedN} transported`, `health.html${q(s.incidentId)}`, s.lat != null ? pt(s) : null, `${m.leftN} waiting`); }
  if (on.has('boil')) for (const a of mine('phactions').filter(a => phOpen(a) && a.kind === 'boil')) add('boil', 2, a, a.title || PH_KINDS.boil.label, a.where || '', `health.html${q(a.incidentId)}`, a.lat != null ? pt(a) : null, 'In effect');
  if (on.has('sarreq')) for (const r of mine('sarreqs').filter(reqOpen)) { const p = PRIORITY[r.priority] || PRIORITY[3]; add('sarreq', p.level, r, `Rescue R${r.n}: ${r.people} ${+r.people === 1 ? 'person' : 'people'} at ${r.location || 'a marked location'}`, `${SITUATIONS[r.situation] || ''}; ${r.status === 'new' ? 'waiting for a team' : 'team assigned'}, ${waited(r, now)} min since the call`, `sar.html${q(r.incidentId)}`, r.lat != null ? pt(r) : null, p.label.split(' ')[0]); }
  if (on.has('sarpar')) for (const t of mine('sarteams').filter(t => parOverdue(t, now))) add('sarpar', 3, t, `PAR overdue: ${t.name}`, `${parAge(t, now)} minutes since contact. Make contact now.`, `sar.html${q(t.incidentId)}`, null, 'PAR overdue');
  if (on.has('hzleak')) for (const r of mine('hzreleases').filter(r => r.status === 'active' || (r.reachedWater && r.status !== 'closed'))) add('hzleak', r.status === 'active' ? 3 : 2, r, `${r.product || 'Release'} at ${r.location || 'a marked location'}: ${CONTAIN[r.status]?.label.toLowerCase() || 'still releasing'}`, [r.qty ? `${r.qty} ${r.unit || ''}` : '', r.reachedWater ? `reached ${r.waterbody || 'water'}` : ''].filter(Boolean).join(', '), `hazmat.html${q(r.incidentId)}`, r.lat != null ? pt(r) : null, CONTAIN[r.status]?.label || '');
  if (on.has('hzread')) {
    const chem = (id) => CHEMICALS.find(c => c.id === id) || null, gasChem = { h2s: chem('h2s'), co: chem('co') }, rels = Object.fromEntries(mine('hzreleases').map(r => [r.id, r]));
    for (const x of mine('hzreadings')) { const r = rels[x.releaseId], a = assessReading(x, { chem: chem(r?.chemId), actionPpm: r?.actionPpm, gasChem }); if (a.over && outsideArea(x, mine('areas').filter(z => z.incidentId === x.incidentId))) add('hzread', 4, x, `${x.value} ${GASES[x.gas]?.unit || ''} ${x.gas === 'chem' ? r?.product || '' : GASES[x.gas]?.label.toLowerCase() || ''} outside the threat area`, `${x.location || 'Marked point'}. Decide whether to widen the protective action.`, `hazmat.html${q(x.incidentId)}`, pt(x), a.term); }
  }
  if (on.has('hzentry')) for (const e of mine('hzentries').filter(e => ['due', 'over'].includes(airState(e, now)))) add('hzentry', airState(e, now) === 'over' ? 4 : 3, e, `${e.team || 'Entry team'}: ${onAir(e, now)} of ${e.airMin || 30} min on air`, airState(e, now) === 'over' ? 'Past rated air. Get them out.' : 'Three quarters of rated air used. Start out.', `hazmat.html${q(e.incidentId)}`, null, airState(e, now) === 'over' ? 'Past air' : 'Start out');
  if (on.has('hznotify')) for (const r of mine('hzreleases').filter(r => r.status !== 'closed')) { const m = notifyMissing(r); if (m.length) add('hznotify', 2, r, `${r.product || 'Release'}: notifications not confirmed`, m.map(k => NOTIFY[k].label).join(', '), `hazmat.html${q(r.incidentId)}`, null, 'Not confirmed'); }
  if (on.has('agcall')) for (const c of mine('agcalls').filter(callOpen)) { const k = CALL_KINDS[c.kind] || CALL_KINDS.stray; add('agcall', c.status === 'new' ? Math.max(2, k.level) : 2, c, `Animal call A${c.n}: ${k.label.toLowerCase()}`, `${c.location || 'Marked location'}${c.head ? `, ${c.head} ${c.species || 'animals'}` : ''}${c.assignedTo ? `; ${c.assignedTo} on it` : '; waiting'}`, `ag.html${q(c.incidentId)}`, c.lat != null ? pt(c) : null, c.status === 'new' ? 'Waiting' : 'Assigned'); }
  if (on.has('agsite')) { const I = mine('agintake'); for (const s of mine('agsites').filter(s => siteTight(s, I.filter(x => x.incidentId === s.incidentId)))) { const f = fill(s, I); add('agsite', s.status === 'full' || (f.pct ?? 0) >= 100 ? 3 : 2, s, `${s.name}: ${s.status === 'full' ? 'full' : `${f.pct}% full`}`, `${SITE_KINDS[s.kind]}, ${f.n}${f.cap ? ` of ${f.cap}` : ''} ${s.kind === 'pet' ? 'animals' : 'head'}`, `ag.html${q(s.incidentId)}`, s.lat != null ? pt(s) : null, s.status === 'full' ? 'Full' : `${f.pct}%`); } }
  if (on.has('agdisease')) for (const a of mine('agactions').filter(diseaseLive)) add('agdisease', DISEASE_STATUS[a.dstatus]?.level || 3, a, a.title || ACTION_KINDS[a.kind].label, `${a.where || ''}${a.premises ? `, ${a.premises} premises` : ''}`, `ag.html${q(a.incidentId)}`, a.lat != null ? pt(a) : null, DISEASE_STATUS[a.dstatus]?.label || 'Reported');
  if (on.has('agloss')) for (const [incId, recs] of groupBy(mine('agdamage'), d => d.incidentId)) for (const c of damageTotals(recs).designation) add('agloss', 2, recs[0], `${c.name}: ${c.pct}% loss reported`, `On ${Math.round(c.acres).toLocaleString('en-US')} acres reported. May support a USDA Secretarial disaster designation; send the loss report to the county FSA office.`, `ag.html${q(incId)}`, null, `${DESIGNATION_PCT}%+`);
  if (on.has('engrid')) for (const [incId, recs] of groupBy(mine('engas'), x => x.incidentId)) { const g = gridNow(recs), x = g && GRID[g.grid]; if (x && x.level >= 2) add('engrid', x.level, g, `ERCOT: ${x.label}`, g.note || '', `energy.html${q(incId)}`, null, x.label); }
  if (on.has('enout')) { const U = (data.utilities || []).filter(live); for (const [incId, recs] of groupBy(mine('enoutages'), x => x.incidentId)) { const o = outageNow(U, recs); if (o.out > 0) add('enout', o.pct != null && o.pct >= 10 ? 3 : 2, recs[0], `${o.out.toLocaleString('en-US')} customers without power${o.pct != null ? ` (${o.pct}%)` : ''}`, o.rows.filter(r => r.out).map(r => `${r.u.name} ${r.out.toLocaleString('en-US')}${r.etr ? `, ETR ${r.etr}` : ''}`).join('; '), `energy.html${q(incId)}`, null, 'Outages'); } }
  if (on.has('enfac')) for (const f of mine('enfacs').filter(f => facLevel(f, now) >= 3)) add('enfac', facLevel(f, now), f, `${f.name}: ${f.power === 'none' ? 'no power' : `${fuelLeft(f.fuelHours, f.fuelAt, now)} h of generator fuel`}`, f.priority ? `Restoration priority ${f.priority}` : '', `energy.html${q(f.incidentId)}`, f.lat != null ? pt(f) : null, f.power === 'none' ? 'No power' : 'Low fuel');
  if (on.has('engen')) for (const g of mine('engens').filter(g => genLevel(g, now) >= 3)) add('engen', genLevel(g, now), g, `Generator ${g.name}: ${g.status === 'down' ? 'down' : `${genHours(g, now)} h of fuel left`}`, g.status === 'down' ? 'Needs repair or replacement' : 'Refuel now', `energy.html${q(g.incidentId)}`, null, g.status === 'down' ? GEN_STATUS.down.label : 'Refuel');
  if (on.has('engas')) for (const x of mine('engas').filter(gasOpen).filter(x => ['leak', 'pipeline'].includes(x.kind) || (x.customers || 0) > 0)) add('engas', GAS_KINDS[x.kind]?.level || 2, x, `${GAS_KINDS[x.kind].label}: ${x.where || 'marked location'}`, `${x.customers ? `${x.customers.toLocaleString('en-US')} customers` : ''}${x.operator ? ` · ${x.operator}` : ''}`, `energy.html${q(x.incidentId)}`, x.lat != null ? pt(x) : null, GAS_KINDS[x.kind].label);
  if (on.has('pscurfew')) for (const c of mine('pscurfews').filter(c => curfewActive(c, now))) add('pscurfew', 2, c, `Curfew in effect: ${c.area || 'area'}`, `${c.start} to ${c.end}${c.order ? `, order ${c.order}` : ''}`, `safety.html${q(c.incidentId)}`, null, 'Curfew');
  if (on.has('pspoint')) for (const p of mine('pspoints').filter(p => pointLevel(p, now) >= 3)) add('pspoint', pointLevel(p, now), p, `${POINT_KINDS[p.kind]?.short || ''} ${p.n || ''} ${p.name}: ${p.status === 'unstaffed' ? 'needs staff now' : 'relief overdue'}`.trim(), p.agency || '', `safety.html${q(p.incidentId)}`, p.lat != null ? pt(p) : null, p.status === 'unstaffed' ? 'Needs staff' : 'Relief');
  if (on.has('psshort')) for (const [incId, recs] of groupBy(mine('pspoints'), x => x.incidentId)) { const st = staffing(recs); if (st.short > 0) { const of = officers(mine('psunits').filter(u => u.incidentId === incId)); add('psshort', 3, recs[0], `Short ${st.short} officers for control points and posts`, `Need ${st.need}, assigned ${st.have}; ${of.onDuty} on duty${of.requested ? `, ${of.requested} requested` : ''}`, `safety.html${q(incId)}`, null, 'Short'); } }
  if (on.has('pssec')) for (const [incId, recs] of groupBy(mine('pssec'), x => x.incidentId)) { const t = secTotals(recs, { hours: 24, now }); if (t.n) add('pssec', Math.max(...Object.keys(t.by).map(k => SEC_KINDS[k]?.level || 1)), recs[0], `${t.n} security ${t.n === 1 ? 'incident' : 'incidents'} in 24 hours`, Object.entries(t.by).map(([k, c]) => `${c} ${(SEC_KINDS[k]?.label || k).toLowerCase()}`).join(', ') + (t.arrests ? `; ${t.arrests} arrests` : ''), `safety.html${q(incId)}`, null, 'Security'); }
  if (on.has('bizess')) for (const [incId, recs] of groupBy(mine('bizsites').filter(b => isEssential(b) && b.status === 'closed'), x => x.incidentId)) { const by = {}; for (const b of recs) by[b.kind] = (by[b.kind] || 0) + 1; add('bizess', recs.some(b => ['grocery', 'pharmacy', 'fuel'].includes(b.kind)) ? 3 : 2, recs[0], `${recs.length} essential ${recs.length === 1 ? 'business' : 'businesses'} closed`, Object.entries(by).map(([k, c]) => `${c} ${(BIZ_KINDS[k]?.label || k).toLowerCase()}`).join(', '), `business.html${q(incId)}`, null, 'Closed'); }
  if (on.has('bizlife')) for (const r of [...groupBy(mine('bizlife'), x => x.incidentId).values()].flatMap(v => lifelinesNow(v)).filter(r => lifeLevel(r) >= 3)) add('bizlife', lifeLevel(r), r, `${SECTORS[r.sector]?.label || r.sector} outage: ${r.provider || 'provider not given'}`, [r.customers ? `${Number(r.customers).toLocaleString('en-US')} customers` : '', r.etr ? `restoration ${r.etr}` : ''].filter(Boolean).join(', '), `business.html${q(r.incidentId)}`, r.lat != null ? pt(r) : null, 'Outage');
  if (on.has('bizsupply')) for (const s of mine('bizsupply').filter(s => supplyOpen(s) && SUPPLY_LEVEL[s.level]?.level >= 2)) add('bizsupply', SUPPLY_LEVEL[s.level].level + 1, s, `${COMMODITIES[s.commodity] || s.commodity}: ${SUPPLY_LEVEL[s.level].label.toLowerCase()}`, s.where || '', `business.html${q(s.incidentId)}`, null, SUPPLY_LEVEL[s.level].label);
  if (on.has('bizsba')) for (const [incId, recs] of groupBy(mine('bizsites'), x => x.incidentId)) { const e = econ(recs, { homes: +mine('bizecon').find(x => x.incidentId === incId)?.homes || 0 }); if (e.physicalMet || e.eidlMet) add('bizsba', 2, recs[0], 'SBA declaration count reached', [e.physicalMet ? `physical: ${e.sba40 + e.homes} of ${SBA.physical}` : '', e.eidlMet ? `economic injury: ${e.eidl} of ${SBA.eidl}` : ''].filter(Boolean).join('; '), `business.html${q(incId)}`, null, 'SBA'); }
  if (on.has('jicreview')) for (const m of mine('jicmsgs').filter(m => m.status === 'review')) add('jicreview', 2, m, `Awaiting Policy Group: ${m.title}`, m.submittedBy ? `Sent by ${m.submittedBy}` : 'Sent for approval', `jic.html${q(m.incidentId)}&msg=${encodeURIComponent(m.id)}`, null, 'Approve?');
  if (on.has('jicmedia')) for (const x of mine('jicmedia').filter(x => overdue(x, now))) add('jicmedia', 2, x, `Media past deadline: ${x.outlet}`, x.question.slice(0, 120), `jic.html${q(x.incidentId)}`, null, 'Past deadline');
  if (on.has('jicrumor')) for (const r of mine('jicrumors').filter(r => rumorOpen(r) && r.status !== 'responded' && (SPREAD[r.spread]?.rank || 0) >= 2)) add('jicrumor', r.spread === 'high' ? 3 : 2, r, `Rumor: ${r.heard}`, r.facts ? 'Facts verified; response not out yet' : 'Facts not verified yet', `jic.html${q(r.incidentId)}`, null, SPREAD[r.spread].label);
  if (on.has('eainq')) for (const c of mine('eacontacts').filter(c => contactOverdue(c, now))) add('eainq', 3, c, `Past due: ${(CONTACT_KINDS[c.kind]?.label || 'inquiry').toLowerCase()}${c.subject ? `, ${c.subject}` : ''}`, `Due ${new Date(c.due).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`, `affairs.html${q(c.incidentId)}`, null, 'Past due');
  if (on.has('eamis')) for (const p of mine('easocial').filter(misUnsent)) add('eamis', p.reach2 === 'wide' ? 3 : 2, p, `Misinformation on ${PLATFORMS[p.platform] || 'social media'}: ${p.text.slice(0, 100)}`, 'Not yet sent to rumor control', `affairs.html${q(p.incidentId)}`, null, 'Misinformation');
  if (on.has('eacalls')) for (const [incId, recs] of groupBy(mine('eacalls'), x => x.incidentId)) for (const r of rising(recs, { now })) add('eacalls', r.n >= 15 ? 3 : 2, recs[0], `Calls rising: ${TOPICS[r.topic] || r.topic}`, `${r.n} in the last hour, ${r.before} the hour before`, `affairs.html${q(incId)}`, null, 'Rising');
  if (on.has('eafollow')) for (const [incId, recs] of groupBy(mine('eaoutreach'), x => x.incidentId)) { const fo = recs.reduce((t, o) => t + followOpen(o), 0); if (fo) add('eafollow', 1, recs[0], `${fo} community follow-ups owed`, recs.filter(o => followOpen(o)).map(o => o.name).join(', '), `affairs.html${q(incId)}`, null, 'Follow-up'); }
  if (on.has('sigpend')) for (const [incId, recs] of groupBy(sigPending(mine('log')), x => x.incidentId)) add('sigpend', 2, recs[0], `${plural(recs.length, 'significant event')} awaiting approval`, recs.slice(0, 3).map(x => x.text.slice(0, 60)).join('; '), `sitrep.html${q(incId)}`, null, 'Pending');
  if (on.has('llunstable')) for (const [incId, recs] of groupBy(mine('lifelines'), x => x.incidentId)) { const cur = llLatest(recs), bad = Object.keys(LIFELINES).filter(k => cur[k]?.status === 'unstable'); if (bad.length) add('llunstable', 3, cur[bad[0]], `${plural(bad.length, 'lifeline')} unstable`, bad.map(k => LIFELINES[k].label + (cur[k].note ? ` (${cur[k].note})` : '')).join('; '), `sitrep.html${q(incId)}`, null, 'Unstable'); }
  if (on.has('declexp')) for (const d of mine('declarations').filter(d => expiring(d, now) && (!d.exercise || incOf[d.incidentId]?.exercise))) add('declexp', 3, d, `${DECL_KINDS[d.kind].label} lapses in ${plural(hoursLeft(d, now), 'hour')}`, 'Unless the governing body continues it', `declarations.html${q(d.incidentId)}&id=${encodeURIComponent(d.id)}`, null, 'Lapsing');
  if (on.has('starnf')) for (const r of mine('requests').filter(r => r.star?.status === 'notfilled' && !['released', 'cancelled'].includes(r.status))) add('starnf', 3, r, `STAR ${r.star.no || `for RR-${r.n}`} not filled`, `${r.qty || 1} × ${r.kind || 'resource'}: find another source`, `resources.html${q(r.incidentId)}`, null, 'Not Filled');
  return out.sort((a, b) => b.level - a.level);
}
function groupBy(xs, f) { const m = new Map(); for (const x of xs) { const k = f(x); m.set(k, [...(m.get(k) || []), x]); } return m; }

/**
 * Hazard assessments (from hazwatch.assessAll) as items, only for hazards that
 * are actually present (rank above 0). When one product drives several of the
 * SPC severe hazards (a Tornado Watch covering severe storms, wind and hail),
 * they fold into one item instead of repeating it.
 */
export function hazardItems(assessed, hazards, HAZ) {
  const out = [];
  for (const h of HAZ.filter(h => hazards.includes(h.id) && assessed[h.id]?.level > 0)) {
    const a = assessed[h.id], lines = [...a.alerts.map(x => x.text), ...a.lines];
    const same = SVR.includes(h.id) && a.term ? out.find(x => SVR.includes(x.id) && x.term === a.term) : null;
    if (same) {
      same.also.push(h.label.toLowerCase()); same.level = Math.max(same.level, a.level);
      same.lines = [...new Set([...same.lines, ...lines])];
      same.title = same.also.length > 1 ? `${same.also.slice(0, -1).join(', ')} and ${same.also.at(-1)}` : same.also[0];
      same.title = same.title.charAt(0).toUpperCase() + same.title.slice(1);
      continue;
    }
    out.push({ kind: 'hazard', id: h.id, icon: h.icon, level: a.level, term: a.term || '', color: a.color || '', title: h.label, also: [h.label.toLowerCase()], detail: a.summary || '', lines, href: 'hazards.html' });
  }
  return out;
}
/**
 * FAA TFRs (translayers.fetchTfrs) whose shape touches the area, as items.
 * `hit(geometry)` says whether a shape touches it. A TFR that runs more than
 * 30 days (standing security airspace) is for awareness; a new one is above normal.
 */
export function tfrItems(tfrs = [], hit) {
  return tfrs.filter(t => t.geoms.some(hit)).map(t => ({ kind: 'tfr', level: t.standing ? 1 : 2, term: `TFR: ${t.label}`, color: t.color, title: `FAA TFR ${t.id}`, detail: `${t.title}. ${t.means}.`, href: 'https://tfr.faa.gov/', geom: t.geoms[0] }));
}
/** The internet reading as an item (level from IODA: drop 2, outage 3). */
export function internetItem(net) {
  if (!net || !['drop', 'outage'].includes(net.level)) return null;
  return { kind: 'internet', level: net.level === 'outage' ? 3 : 2, term: net.level === 'outage' ? 'Outage' : 'Drop', title: `Internet ${net.level === 'outage' ? 'outage' : 'drop'}: ${net.label}`, detail: 'IODA routes and active probing against the day before', href: 'comms.html' };
}

/** Plain-words situational awareness summary for the briefing. No em dashes. */
export function summaryText({ title, area, period, status, items, watching = [], fmt = (t) => new Date(t).toISOString() }) {
  const L = [title, `Area: ${area}`, `Operational Period: ${fmt(period.start)} to ${fmt(period.end)} (${Math.round(period.hours)} hours)`, `EOC status: ${status}`, ''];
  if (!items.length) L.push('Nothing above normal for this Operational Period.');
  for (const it of items) L.push(`${it.title}${it.term && !it.title.toLowerCase().includes(it.term.toLowerCase()) ? `: ${it.term}` : ''}${it.detail && it.detail !== it.term ? `. ${it.detail}` : ''}${it.exercise ? ' (EXERCISE)' : ''}`);
  if (watching.length) L.push('', `Also watching: ${watching.map(w => w.title).join('; ')}.`);
  L.push('', 'Hazard sources: NWS, SPC, NHC, USGS, NWPS. Official products govern.');
  return L.join('\n');
}
