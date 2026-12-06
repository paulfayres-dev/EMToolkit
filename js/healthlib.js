// Public Health and Medical (ESF 8): the rules behind the page, free of the
// DOM so they can be tested. Hospital status, EMS and patient counts in a
// mass casualty incident, nursing homes and other medical facilities, people
// on power-dependent medical equipment (counts only), and public health
// actions with the fatality count. No patient or resident names anywhere.
import { countsFor } from './firelib.js';
export { countsFor };

const live = (r) => r && !r.deletedAt;
const latest = (recs, pred, incidents, viewing) => { let best = null; for (const s of recs) if (pred(s) && countsFor(s, incidents, viewing) && (!best || s.at > best.at)) best = s; return best; };

// ── hospitals ──────────────────────────────────────────────────────────
export const HOSP_STATUS = {
  open: { label: 'Open', color: '#2ee6a6', rank: 0 },
  limited: { label: 'Open, limited', color: '#ffd166', rank: 1 },
  diversion: { label: 'On diversion', color: '#ff9f1c', rank: 2 },
  closed: { label: 'Closed or evacuating', color: '#ff3b5c', rank: 3 },
  unknown: { label: 'Not reported', color: '#6b7a8c', rank: -1 },
};
/** Available (staffed, empty) beds by kind. */
export const BED_KINDS = { ed: 'ED', icu: 'ICU', medsurg: 'Med-surg', peds: 'Pediatric', burn: 'Burn', psych: 'Psych' };
export const TRAUMA = { '': 'Not a trauma center', 1: 'Level I trauma', 2: 'Level II trauma', 3: 'Level III trauma', 4: 'Level IV trauma' };
export const POWER = { utility: { label: 'Utility power', color: '#2ee6a6' }, generator: { label: 'On generator', color: '#ffd166' }, none: { label: 'No power', color: '#ff3b5c' } };
export const WATER = { normal: { label: 'Water normal', color: '#2ee6a6' }, limited: { label: 'Water limited or boil notice', color: '#ffd166' }, none: { label: 'No water', color: '#ff3b5c' } };
export const REPORTERS = { esf8: 'ESF 8 desk', liaison: 'Hospital liaison' };
/** A status report older than this reads as stale. */
export const STALE_H = 4;

/** A hospital's status now: the latest report that counts (exercise reports only in that exercise). */
export function hospStatus(id, reports, incidents, viewing, now = Date.now()) {
  const r = latest(reports, s => s.hospitalId === id, incidents, viewing);
  if (!r) return { status: 'unknown', rec: null, stale: false, ageH: null };
  const ageH = (now - Date.parse(r.at)) / 3600000;
  return { status: r.status || 'unknown', rec: r, stale: ageH > STALE_H, ageH };
}
export function hospitalsWithStatus(hosps, reports, incidents, viewing, now = Date.now()) {
  return hosps.filter(live).map(h => ({ ...h, ...hospStatus(h.id, reports, incidents, viewing, now) }));
}
/** Counts by status, beds available by kind (from hospitals that reported), on generator, stale. */
export function hospTally(list) {
  const by = Object.fromEntries(Object.keys(HOSP_STATUS).map(k => [k, 0])), beds = Object.fromEntries(Object.keys(BED_KINDS).map(k => [k, 0]));
  let generator = 0, nopower = 0, stale = 0, reported = 0;
  for (const h of list) {
    by[h.status] = (by[h.status] || 0) + 1;
    if (!h.rec) continue;
    reported++;
    if (h.stale) stale++;
    if (h.rec.power === 'generator') generator++;
    if (h.rec.power === 'none') nopower++;
    if (h.status !== 'closed') for (const k of Object.keys(BED_KINDS)) beds[k] += Math.max(0, +h.rec.beds?.[k] || 0);
  }
  return { by, beds, generator, nopower, stale, reported, total: list.length };
}

// ── EMS and patients ───────────────────────────────────────────────────
export const EMS_KINDS = {
  als: 'ALS ambulance', bls: 'BLS ambulance', ast: 'Ambulance strike team', ambus: 'AMBUS (mass casualty bus)',
  air: 'Air medical', mcv: 'MCI trailer or medical supply', other: 'Other',
};
export const EMS_STATUS = {
  requested: { label: 'Requested', color: '#ffd166' },
  staged: { label: 'Staged', color: '#4cc9f0' },
  assigned: { label: 'Assigned', color: '#ff9f1c' },
  transporting: { label: 'Transporting', color: '#c77dff' },
  released: { label: 'Released', color: '#6b7a8c' },
};
export const emsOpen = (u) => live(u) && u.status !== 'released';
/** START triage categories. Expectant and dead are counted, never transported from here. */
export const TRIAGE = {
  red: { label: 'Immediate', color: '#ff3b5c' },
  yellow: { label: 'Delayed', color: '#ffd166' },
  green: { label: 'Minor', color: '#2ee6a6' },
  black: { label: 'Expectant or dead', color: '#8d99ae' },
};
export const TRANSPORTED = ['red', 'yellow', 'green'];
/** A casualty scene: counts by triage, transported by triage and by hospital, still at the scene. */
export function sceneSummary(scene, transports) {
  const t = transports.filter(x => live(x) && x.sceneId === scene.id);
  const counts = Object.fromEntries(Object.keys(TRIAGE).map(k => [k, Math.max(0, +scene.counts?.[k] || 0)]));
  const moved = Object.fromEntries(Object.keys(TRIAGE).map(k => [k, 0])), byDest = {};
  for (const x of t) { const n = Math.max(0, +x.count || 0); moved[x.triage] = (moved[x.triage] || 0) + n; const d = byDest[x.dest] ||= { red: 0, yellow: 0, green: 0, total: 0 }; d[x.triage] = (d[x.triage] || 0) + n; d.total += n; }
  const left = Object.fromEntries(TRANSPORTED.map(k => [k, Math.max(0, counts[k] - moved[k])]));
  const total = Object.values(counts).reduce((a, b) => a + b, 0), movedN = TRANSPORTED.reduce((a, k) => a + moved[k], 0), leftN = TRANSPORTED.reduce((a, k) => a + left[k], 0);
  const over = TRANSPORTED.filter(k => moved[k] > counts[k]);
  return { counts, moved, left, byDest, total, movedN, leftN, over, open: live(scene) && !scene.closed };
}
/** Patients sent to each hospital across every scene of the incident, by triage. */
export function arrivals(transports) {
  const out = {};
  for (const x of transports.filter(live)) { const d = out[x.dest] ||= { red: 0, yellow: 0, green: 0, total: 0 }; const n = Math.max(0, +x.count || 0); d[x.triage] = (d[x.triage] || 0) + n; d.total += n; }
  return out;
}

// ── medical facilities and power-dependent residents ────────────────────
export const MF_KINDS = {
  nursing: 'Nursing home', assisted: 'Assisted living', dialysis: 'Dialysis center', hospice: 'Hospice',
  group: 'Group home or ICF', dme: 'Home health or medical equipment provider', other: 'Other',
};
export const MF_STATUS = {
  normal: { label: 'Normal operations', color: '#2ee6a6', rank: 0 },
  sip: { label: 'Sheltering in place', color: '#ffd166', rank: 1 },
  evacuating: { label: 'Evacuating', color: '#ff3b5c', rank: 3 },
  evacuated: { label: 'Evacuated', color: '#c77dff', rank: 2 },
  closed: { label: 'Closed', color: '#8d99ae', rank: 1 },
  unknown: { label: 'Not checked', color: '#6b7a8c', rank: -1 },
};
export function mfStatus(id, reports, incidents, viewing) {
  const r = latest(reports, s => s.facId === id, incidents, viewing);
  return r ? { status: r.status || 'unknown', rec: r } : { status: 'unknown', rec: null };
}
export function facsWithStatus(facs, reports, incidents, viewing) {
  return facs.filter(live).map(f => ({ ...f, ...mfStatus(f.id, reports, incidents, viewing) }));
}
/** Facilities that need attention: evacuating, or residents in place without power. */
export const mfConcern = (f) => f.status === 'evacuating' || (['sip', 'normal'].includes(f.status) && f.rec?.power === 'none');
/** Where the people on power-dependent equipment are counted from. */
export const PD_SOURCES = {
  empower: 'HHS emPOWER (Medicare beneficiaries)', utility: 'Utility critical care list', steer: 'STEER (count only)', hhsc: 'Texas HHSC or home health agencies', other: 'Other',
};
export const PD_EQUIP = { any: 'Any electricity-dependent equipment', vent: 'Ventilator', o2: 'Oxygen concentrator', dialysis: 'Home dialysis', wheel: 'Power wheelchair or scooter', other: 'Other' };
export function pdTotal(recs) { return recs.filter(live).reduce((a, r) => a + Math.max(0, +r.count || 0), 0); }

// ── public health actions and fatalities ───────────────────────────────
export const PH_KINDS = {
  boil: { label: 'Boil water notice', color: '#4cc9f0', area: true },
  cooling: { label: 'Cooling center', color: '#ff9f1c', site: true },
  warming: { label: 'Warming center', color: '#c77dff', site: true },
  air: { label: 'Air quality or smoke advisory', color: '#a3b1c2', area: true },
  exposure: { label: 'Exposure or disease monitoring', color: '#ffd166' },
  pod: { label: 'Point of dispensing (POD)', color: '#2ee6a6', site: true },
  vax: { label: 'Vaccination site', color: '#2ee6a6', site: true },
  food: { label: 'Food safety', color: '#ffd166' },
  vector: { label: 'Mosquito or vector control', color: '#90be6d' },
  behavioral: { label: 'Behavioral health or crisis counseling', color: '#f4a3c0', site: true },
  other: { label: 'Other', color: '#e6edf5' },
};
export const phOpen = (a) => live(a) && !a.endedAt;
/** The latest fatality count for the incident (each update is its own record; nothing is overwritten). */
export function fatalityNow(recs) { return recs.filter(live).sort((a, b) => b.at.localeCompare(a.at))[0] || null; }

// ── status text ────────────────────────────────────────────────────────
const n0 = (n) => (+n || 0).toLocaleString('en-US');
/** Public Health and Medical status in plain words for the briefing. */
export function statusText({ incident, hospitals = [], ems = [], scenes = [], transports = [], facs = [], pd = [], actions = [], fatal = null, now = Date.now() }) {
  const L = [], t = hospTally(hospitals);
  L.push(`Public Health and Medical (ESF 8) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  if (hospitals.length) {
    L.push(`Hospitals: ${Object.entries(HOSP_STATUS).filter(([k]) => t.by[k]).map(([k, v]) => `${t.by[k]} ${v.label.toLowerCase()}`).join(', ')}.`);
    const hot = hospitals.filter(h => ['diversion', 'closed', 'limited'].includes(h.status));
    if (hot.length) L.push(`Not fully open: ${hot.map(h => `${h.name} (${HOSP_STATUS[h.status].label.toLowerCase()}${h.rec?.note ? `: ${h.rec.note}` : ''})`).join('; ')}.`);
    if (t.reported) L.push(`Beds available, as reported: ${Object.entries(BED_KINDS).map(([k, v]) => `${v} ${n0(t.beds[k])}`).join(', ')}.`);
    if (t.generator || t.nopower) L.push(`Power: ${t.generator ? `${t.generator} on generator` : ''}${t.generator && t.nopower ? ', ' : ''}${t.nopower ? `${t.nopower} without power` : ''}.`);
    if (t.stale) L.push(`${t.stale} hospital report${t.stale === 1 ? ' is' : 's are'} more than ${STALE_H} hours old.`);
  }
  for (const s of scenes.filter(live)) {
    const m = sceneSummary(s, transports);
    L.push(`Casualties at ${s.name || 'the scene'}: ${m.total} (${Object.entries(TRIAGE).map(([k, v]) => `${m.counts[k]} ${v.label.toLowerCase()}`).join(', ')}); ${m.movedN} transported, ${m.leftN} still at the scene.`);
  }
  const arr = arrivals(transports);
  if (Object.keys(arr).length) L.push(`Patients sent: ${Object.entries(arr).map(([d, v]) => `${d} ${v.total}`).join('; ')}.`);
  const eo = ems.filter(emsOpen);
  if (eo.length) L.push(`EMS: ${eo.map(u => `${u.count > 1 ? `${u.count} × ` : ''}${EMS_KINDS[u.kind] || u.kind}${u.agency ? ` (${u.agency})` : ''} ${EMS_STATUS[u.status].label.toLowerCase()}`).join('; ')}.`);
  const fc = facs.filter(f => f.status !== 'unknown' && f.status !== 'normal');
  if (fc.length) L.push(`Medical facilities: ${fc.map(f => `${f.name} ${MF_STATUS[f.status].label.toLowerCase()}${f.rec?.power === 'none' ? ', no power' : f.rec?.power === 'generator' ? ', on generator' : ''}${f.rec?.moved ? `, ${f.rec.moved} moved${f.rec.dest ? ` to ${f.rec.dest}` : ''}` : ''}`).join('; ')}.`);
  const unchecked = facs.filter(f => f.status === 'unknown').length;
  if (facs.length && unchecked) L.push(`${unchecked} of ${facs.length} medical facilities not checked yet.`);
  if (pd.length) L.push(`People on power-dependent medical equipment, as counted: ${n0(pdTotal(pd))} in ${pd.filter(live).length} area${pd.filter(live).length === 1 ? '' : 's'}.`);
  const ao = actions.filter(phOpen);
  if (ao.length) L.push(`Public health actions in effect: ${ao.map(a => `${PH_KINDS[a.kind]?.label || 'Action'}${a.title ? `: ${a.title}` : ''}${a.where ? ` (${a.where})` : ''}`).join('; ')}.`);
  if (fatal) L.push(`Fatalities confirmed: ${n0(fatal.confirmed)}${fatal.identified != null && fatal.identified !== '' ? `, ${n0(fatal.identified)} identified` : ''}${fatal.morgueCap ? `; morgue space ${n0(fatal.morgueUsed)} of ${n0(fatal.morgueCap)} used` : ''}.`);
  return L.join('\n');
}
