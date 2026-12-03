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
  if (r.place === 'lodging') return 'lodging';
  if (r.place === 'base') return 'base';
  return 'available';
}
/** Staging areas named on the incident, plus any used on the roster. */
export function areasOf(inc, roster = []) {
  const named = (inc?.stagingAreas || []).map(a => a.name).filter(Boolean);
  const used = roster.filter(r => r.place === 'staging' && r.placeName).map(r => r.placeName);
  return [...new Set([...named, ...used])];
}
function log(incidentId, text, by, position, extra = {}) {
  const inc = store.get('incidents', incidentId);
  store.put('log', { incidentId, kind: 'action', text, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, exercise: !!inc?.exercise, ...extra });
}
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
