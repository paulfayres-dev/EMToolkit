// Operational Periods shared by the Incident Log and the Planning P.
import * as store from './store.js';
import { agency } from './agency.js';

const H = 3600000;
export const periodsOf = (incId) => store.list('periods', p => p.incidentId === incId).sort((a, b) => a.n - b.n);
/** Period length: the incident's own if set, else the agency's. */
export const periodLen = (incId) => Math.max(1, +(incId && store.get('incidents', incId)?.opHours) || +agency().opHours || 12) * H;
export function currentPeriodOf(incId, now = Date.now()) {
  const ps = periodsOf(incId);
  return ps.find(p => now >= Date.parse(p.start) && now < Date.parse(p.end)) || [...ps].reverse().find(p => Date.parse(p.start) <= now) || ps[0] || null;
}
/** Plan fields that carry from one period to the next: usually revised, not rewritten. */
export const carryOf = (p) => p ? { objectives: [...(p.objectives || [])], emphasis: p.emphasis, safetyMessage: p.safetyMessage, sspRequired: p.sspRequired, sspLocation: p.sspLocation, medical: p.medical, radioNotes: p.radioNotes, weather: p.weather, complexity: p.complexity, imt: p.imt, intel: p.intel } : { objectives: [] };
export function copyOrg(incId, fromPid, toPid, exercise) {
  const from = store.list('org', o => o.incidentId === incId && o.periodId === fromPid);
  store.putMany('org', from.filter(o => o.name || o.unit).map(o => ({ incidentId: incId, periodId: toPid, position: o.position, name: o.name || '', agency: o.agency, esf: o.esf, unit: o.unit, section: o.section, exercise: !!exercise })));
}
/** Set up the period after the last one, starting when it ends, with the plan and organization copied forward. */
export function planNext(incId) {
  const ps = periodsOf(incId), last = ps[ps.length - 1];
  if (!last) return null;
  const inc = store.get('incidents', incId);
  const start = Math.max(Date.parse(last.end), Date.now());
  const p = store.put('periods', { incidentId: incId, n: last.n + 1, start: new Date(start).toISOString(), end: new Date(start + periodLen(incId)).toISOString(), ...carryOf(last), exercise: !!inc?.exercise });
  copyOrg(incId, last.id, p.id, inc?.exercise);
  return p;
}

/**
 * Change one period's start or end. Periods stay back to back: moving an end
 * moves the next period's start, moving a start moves the previous end, and
 * a neighbor squeezed to nothing keeps its length.
 */
export function retime(incId, pid, { start, end } = {}) {
  const ps = periodsOf(incId), i = ps.findIndex(p => p.id === pid);
  if (i < 0) throw new Error('No such period.');
  const t = ps.map(p => ({ id: p.id, n: p.n, s: Date.parse(p.start), e: Date.parse(p.end) }));
  const len = periodLen(incId);
  if (start != null) { t[i].s = start; if (i > 0) t[i - 1].e = start; }
  if (end != null) { t[i].e = end; if (i < t.length - 1) t[i + 1].s = end; }
  if (!(t[i].e > t[i].s)) throw new Error(`Operational Period ${t[i].n} must end after it starts.`);
  if (i > 0 && !(t[i - 1].e > t[i - 1].s)) throw new Error(`That would leave no time for Operational Period ${t[i - 1].n}. Change it first.`);
  for (let k = i + 1; k < t.length; k++) { t[k].s = t[k - 1].e; if (!(t[k].e > t[k].s)) t[k].e = t[k].s + len; }
  const ch = t.filter((x, k) => x.s !== Date.parse(ps[k].start) || x.e !== Date.parse(ps[k].end));
  if (ch.length) store.putMany('periods', ch.map(x => ({ id: x.id, start: new Date(x.s).toISOString(), end: new Date(x.e).toISOString() })));
  return ch.length;
}
/**
 * Line up the schedule on a shift change: this period ends at `change`, and
 * every later period runs `hours` long from there. The length is kept on the
 * incident for periods added later.
 */
export function lineUp(incId, pid, change, hours) {
  const h = Math.max(1, Math.min(72, +hours || 12));
  store.put('incidents', { id: incId, opHours: h });
  const ps = periodsOf(incId), i = ps.findIndex(p => p.id === pid);
  if (i < 0) throw new Error('No such period.');
  if (!(change > Date.parse(ps[i].start))) throw new Error(`The change must come after Operational Period ${ps[i].n} starts.`);
  const out = [{ id: ps[i].id, end: new Date(change).toISOString() }];
  let s = change;
  for (const p of ps.slice(i + 1)) { out.push({ id: p.id, start: new Date(s).toISOString(), end: new Date(s + h * H).toISOString() }); s += h * H; }
  store.putMany('periods', out);
}
