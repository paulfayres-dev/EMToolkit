// Staging: where checked-in resources wait, and the flow for asking for them.
// Check-in only records that a resource is on the incident and where it was
// sent (staging, lodging, base, or straight to an assignment). Operations asks
// staging for resources; the Staging Area Manager deploys what is available
// and asks the EOC (a resource request) for the rest.
import * as store from './store.js';
import { saveRequest, rrNo } from './requests.js';

export const PLACES = {
  staging: { label: 'Staging', hint: 'Available to deploy' },
  lodging: { label: 'Lodging', hint: 'Securing lodging first; not yet available' },
  base: { label: 'Incident base or camp', hint: 'At base; not yet available' },
  assignment: { label: 'Straight to an assignment', hint: 'Waiting for an assignment' },
  other: { label: 'Other', hint: '' },
};
export const RSTATUS = {
  enroute: { label: 'En route', cls: 'er' },
  available: { label: 'Available', cls: 'av' },
  assigned: { label: 'Assigned', cls: 'as' },
  oos: { label: 'Out of service', cls: 'oos' },
  lodging: { label: 'Lodging', cls: 'lod' },
  base: { label: 'At base', cls: 'lod' },
  out: { label: 'Released', cls: 'out' },
};
const openAsg = (a) => !['complete', 'cancelled'].includes(a.status);
export const assignmentFor = (r, asgs) => asgs.find(a => !a.deletedAt && openAsg(a) && (a.resources || []).includes(r.id)) || null;
/** Where a resource stands now. */
export function statusOf(r, asgs = []) {
  if (r.checkOut) return 'out';
  if (assignmentFor(r, asgs)) return 'assigned';
  if (r.oos) return 'oos';
  if (r.place === 'enroute') return 'enroute';
  if (r.place === 'lodging') return 'lodging';
  if (r.place === 'base') return 'base';
  return 'available';
}
/** Staging areas named on the incident, plus any used on the roster. */
export function areasOf(inc, roster = []) {
  const named = (inc?.stagingAreas || []).map(a => a.name).filter(Boolean);
  const used = roster.filter(r => (r.place === 'staging' || r.place === 'enroute') && r.placeName).map(r => r.placeName);
  return [...new Set([...named, ...used])];
}
function log(incidentId, text, by, position, extra = {}) {
  const inc = store.get('incidents', incidentId);
  store.put('log', { incidentId, kind: 'action', text, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, exercise: !!inc?.exercise, ...extra });
}
// An outside resource that is ordered or coming has place 'enroute' (not one of
// the PLACES a check-in can send to): it is on the roster but not checked in.
const placeText = (place, name) => `${name || PLACES[place]?.label || place}${name && place && place !== 'staging' ? ` (${PLACES[place]?.label.toLowerCase()})` : ''}`;

/** Send resources somewhere: staging area, lodging, base. */
export function move(ids, { place, placeName = '', by, position } = {}) {
  const now = new Date().toISOString();
  const rs = ids.map(id => store.get('roster', id)).filter(Boolean);
  if (!rs.length) return [];
  const out = store.putMany('roster', rs.map(r => ({ id: r.id, place, placeName, placeAt: now })));
  log(rs[0].incidentId, `${rs.map(r => r.name).join(', ')} to ${placeText(place, placeName)}.`, by, position, { resourceIds: ids });
  return out;
}
export function setOOS(id, { oos, reason = '', by, position } = {}) {
  const r = store.get('roster', id); if (!r) return null;
  const s = store.put('roster', { id, oos: !!oos, oosReason: oos ? reason : '', oosAt: new Date().toISOString() });
  log(r.incidentId, `${r.name} ${oos ? `out of service${reason ? `: ${reason}` : ''}` : 'back in service'}.`, by, position, { resourceIds: [id] });
  return s;
}
/**
 * Fill a request to staging (an assignment with status 'requested') with
 * available resources. It becomes a normal assignment.
 */
export function deploy(asgId, ids, { by, position } = {}) {
  const a = store.get('assignments', asgId); if (!a) throw new Error('No such request.');
  if (!ids.length) throw new Error('Pick at least one resource to send.');
  const now = new Date().toISOString();
  const resources = [...new Set([...(a.resources || []), ...ids])];
  const need = Math.max(1, +a.ask?.qty || 1);
  const full = resources.length >= need;
  const patch = { id: asgId, resources, ...(full || a.status !== 'requested' ? { status: 'assigned', statusAt: now, at: a.at || now, assignedBy: by, history: [...(a.history || []), { status: 'assigned', at: now, by }] } : {}) };
  const s = store.put('assignments', patch);
  const names = ids.map(id => store.get('roster', id)?.name).filter(Boolean);
  log(a.incidentId, `Staging sent ${names.join(', ')} to A${a.n}: ${a.work}${a.location ? ` at ${a.location}` : ''}${full ? '' : ` (${resources.length} of ${need}; still short ${need - resources.length})`}.`, by, position, { assignmentId: asgId, resourceIds: ids });
  return s;
}
/** Staging cannot fill it: ask the EOC for what is short, as a resource request. */
export function askEOC(asgId, { qty, kind, details = '', deliverTo = '', by, position = 'Staging Area Manager', priority } = {}) {
  const a = store.get('assignments', asgId); if (!a) throw new Error('No such request.');
  const r = saveRequest({ incidentId: a.incidentId, kind: kind || a.ask?.kind || 'Resource', qty: qty || 1, details: details || a.ask?.details || '', mission: `A${a.n}: ${a.work}`,
    deliverTo, priority: priority || a.ask?.priority || 'routine', requestedBy: by, requestedPosition: position, assignmentId: asgId }, { by, position });
  store.put('assignments', { id: asgId, requestIds: [...(a.requestIds || []), r.id] });
  log(a.incidentId, `Staging could not fill A${a.n} from what is on hand; asked the EOC (${rrNo(r)}).`, by, position, { assignmentId: asgId, requestId: r.id });
  return r;
}
/** How many a request to staging still needs. */
export const shortOf = (a) => Math.max(0, Math.max(1, +a.ask?.qty || 1) - (a.resources || []).length);

// ── outside resources and PAR checks ────────────────────────────────────
/**
 * An outside resource coming to the incident (state forestry, another county,
 * another state): on the roster as en route, reporting to a staging area.
 * It is not checked in until it arrives (arrive() below).
 */
export function addOutside(incidentId, { agency = '', name = '', type = '', personnel = '', leader = '', eta = '', reportTo = '', requestId = '', origin = 'mutual', callSign = '' } = {}, { by, position } = {}) {
  const inc = store.get('incidents', incidentId); if (!inc) throw new Error('No such incident.');
  if (!String(name).trim()) throw new Error('Give the unit name or number.');
  if (!String(agency).trim()) throw new Error('Say which agency it is from.');
  const now = new Date().toISOString();
  const r = store.put('roster', { incidentId, kind: 'resource', name: String(name).trim(), type: String(type).trim(), agency: String(agency).trim(), origin, personnel: String(personnel).trim(), leader: String(leader).trim(), callSign: String(callSign).trim(),
    eta: eta || '', place: 'enroute', placeName: String(reportTo).trim(), placeAt: now, checkIn: '', orderedAt: now, requestId: requestId || null, outside: true, exercise: !!inc.exercise });
  log(incidentId, `${r.name} (${r.agency}${r.type ? `, ${r.type}` : ''}) en route${r.placeName ? `, reporting to ${r.placeName}` : ''}${eta ? `, ETA ${new Date(eta).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}${requestId ? ` (${rrNo(store.get('requests', requestId) || { n: '?' })})` : ''}.`, by, position, { resourceIds: [r.id], requestId: requestId || undefined });
  return r;
}
/** An en route resource arrives: checked in now, in its staging area, available. */
export function arrive(id, { placeName, by, position } = {}) {
  const r = store.get('roster', id); if (!r) throw new Error('No such resource.');
  const now = new Date().toISOString(), area = placeName ?? r.placeName ?? '';
  const s = store.put('roster', { id, place: 'staging', placeName: area, placeAt: now, checkIn: now, checkInLocation: area || 'Staging' });
  log(r.incidentId, `${r.name} arrived and checked in${area ? ` at ${area}` : ''}; available.`, by, position, { resourceIds: [id] });
  return s;
}
/** Minutes between PAR checks for an incident (incident setting, else 30). */
export const parMinutes = (inc, fallback = 30) => Math.max(5, Math.min(120, +inc?.parMinutes || +fallback || 30));
/**
 * PAR (personnel accountability) state of an assignment:
 * { since (ms of the last PAR or the assignment start), mins (since then), left (minutes to the next), due, overdue }.
 */
export function parState(a, minutes = 30, now = Date.now()) {
  const since = Date.parse(a?.parAt || a?.statusAt || a?.at || a?.createdAt || '') || now;
  const mins = Math.max(0, Math.floor((now - since) / 60000)), left = minutes - mins;
  return { since, mins, left, due: left <= 0, overdue: left < 0 ? -left : 0 };
}
/** Assignments that need PAR checks: open, with resources, not just asked of staging. */
export const parAssignments = (asgs = []) => asgs.filter(a => !a.deletedAt && !['complete', 'cancelled', 'requested'].includes(a.status) && (a.resources || []).length);
/** Record a PAR check. ok false: someone not accounted for (say who in the note). Logged on the incident. */
export function parCheck(asgId, { ok = true, note = '', by, position } = {}) {
  const a = store.get('assignments', asgId); if (!a) throw new Error('No such assignment.');
  const now = new Date().toISOString();
  const s = store.put('assignments', { id: asgId, parAt: now, parHistory: [...(a.parHistory || []), { at: now, by: by || '', ok: !!ok, note }] });
  const names = (a.resources || []).map(id => store.get('roster', id)?.name).filter(Boolean).join(', ');
  log(a.incidentId, `PAR A${a.n}${a.division ? ` (${a.division})` : ''}${names ? `, ${names}` : ''}: ${ok ? 'all accounted for' : 'NOT all accounted for'}${note ? `. ${note}` : '.'}`, by, position, { assignmentId: asgId, key: !ok });
  return s;
}
