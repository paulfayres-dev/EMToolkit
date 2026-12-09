// Resource requests: what the EOC asks for, who approved it, where it was
// ordered, and what arrived. Each step is written to the incident log, and
// each request prints as an ICS 213RR. Arrival checks the units in, so they
// show on the roster and can be assigned from the Incident Log; release
// checks them out.
//
// Texas practice: fill from local resources first, then mutual aid, then the
// region (COG and regional teams), then the state. A state request is a STAR
// (State of Texas Assistance Request) to TDEM, normally through the TDEM
// district coordinator. Federal and other-state (EMAC) resources come through
// the state.
import * as store from './store.js';
import { ORIGINS } from './eoc.js';
import { md, hm, zoneAbbr } from './when.js';

export const PRIORITY = { urgent: 'Urgent', routine: 'Routine', low: 'Low' };
export const RR_STATUS = {
  requested: { label: 'Requested', hint: 'Waiting for section chief approval' },
  approved: { label: 'Approved', hint: 'Logistics to find a source and order' },
  ordered: { label: 'Ordered', hint: 'Order placed' },
  enroute: { label: 'En route', hint: 'Moving to the delivery location' },
  arrived: { label: 'Arrived', hint: 'Checked in; assign from the Incident Log' },
  released: { label: 'Released', hint: 'Demobilized and checked out' },
  cancelled: { label: 'Cancelled', hint: '' },
};
export const isOpen = (r) => !['released', 'cancelled'].includes(r.status);

/** Where to try next, in order. Private sector and volunteer groups can be tried at any step. */
export const LADDER = ['local', 'mutual', 'regional', 'state'];
export const SOURCE_HOW = {
  local: 'Your own departments, public works, and local vendors under existing contracts.',
  mutual: 'A neighboring jurisdiction under a mutual aid agreement, or the Texas Statewide Mutual Aid System for jurisdictions without one.',
  regional: 'Your council of governments or a regional team (regional incident management team, AMBUS, regional hazmat).',
  state: 'A STAR (State of Texas Assistance Request) to TDEM, normally through your TDEM district coordinator. Record the STAR number.',
  federal: 'Federal resources come through the state: ask TDEM in the STAR.',
  emac: 'Other states come through EMAC, requested by the state: ask TDEM in the STAR.',
  ngo: 'Private sector, VOAD and volunteer organizations, by agreement or purchase.',
};
export const ORDER_LABEL = { state: 'STAR number', emac: 'EMAC mission number', federal: 'Mission assignment number' };
export function nextSource(r) {
  const tried = r.tried || [];
  return LADDER.find(s => !tried.includes(s)) || 'state';
}
export const sourceLabel = (k) => ORIGINS[k] || k || '';
export const rrNo = (r) => `RR-${r.n}`;
export const filled = (r) => (r.units || []).length;
export const qtyOf = (r) => Math.max(1, +r.qty || 1);
export const describe = (r) => `${qtyOf(r)} × ${r.kind || 'resource'}${r.details ? ` (${r.details})` : ''}`;

function nextNo(incidentId) {
  return Math.max(0, ...store.list('requests', x => x.incidentId === incidentId).map(x => x.n || 0)) + 1;
}
function logIt(r, text, by, position) {
  store.put('log', { incidentId: r.incidentId, kind: 'action', text, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, requestId: r.id, exercise: !!r.exercise });
}
function hist(r, status, by, note) {
  return [...(r.history || []), { status, at: new Date().toISOString(), by: by || '', ...(note ? { note } : {}) }];
}

/** New request, or edit the request fields of an existing one. */
export function saveRequest(fields, { by, position } = {}) {
  if (!fields.kind?.trim()) throw new Error('Say what is needed.');
  if (!fields.incidentId) throw new Error('Pick an incident first.');
  if (fields.id) {
    const r = store.put('requests', fields);
    logIt(r, `${rrNo(r)} edited: ${describe(r)}.`, by, position);
    return r;
  }
  const inc = store.get('incidents', fields.incidentId);
  const now = new Date().toISOString();
  const r = store.put('requests', {
    priority: 'routine', qty: 1, ...fields, n: nextNo(fields.incidentId), status: 'requested', requestedAt: now,
    requestedBy: fields.requestedBy || by || '', requestedPosition: fields.requestedPosition || position || '',
    tried: [], units: [], exercise: !!inc?.exercise, history: [{ status: 'requested', at: now, by: by || '' }],
  });
  logIt(r, `Resource request ${rrNo(r)} (${PRIORITY[r.priority] || r.priority}): ${describe(r)}${r.deliverTo ? `, to ${r.deliverTo}` : ''}${r.neededBy ? `, needed by ${hhmm(r.neededBy)}` : ''}.`, by, position);
  return r;
}
const hhmm = (iso) => `${md(iso)} ${hm(iso)} ${zoneAbbr(iso)}`;

export function approve(id, { by, position, note } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const s = store.put('requests', { id, status: 'approved', approvedBy: by, approvedPosition: position || '', approvedAt: new Date().toISOString(), history: hist(r, 'approved', by, note) });
  logIt(s, `${rrNo(s)} approved${by ? ` by ${by}` : ''}: ${describe(s)}.`, by, position);
  return s;
}
/** Logistics places the order with a source. */
export function order(id, { source, orderNo, supplier, supplierContact, eta, cost, by, position, note } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  if (!source) throw new Error('Where is it coming from?');
  const s = store.put('requests', { id, status: 'ordered', source, orderNo: orderNo || '', supplier: supplier || '', supplierContact: supplierContact || '', eta: eta || '', cost: cost || '', orderedBy: by, orderedAt: new Date().toISOString(), orderNote: note || '', history: hist(r, 'ordered', by, note) });
  logIt(s, `${rrNo(s)} ordered from ${sourceLabel(source)}${supplier ? `: ${supplier}` : ''}${orderNo ? ` (${ORDER_LABEL[source] || 'order'} ${orderNo})` : ''}${eta ? `, ETA ${hhmm(eta)}` : ''}.`, by, position);
  return s;
}
export function enroute(id, { eta, by, position } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const s = store.put('requests', { id, status: 'enroute', ...(eta ? { eta } : {}), history: hist(r, 'enroute', by) });
  logIt(s, `${rrNo(s)} en route${s.eta ? `, ETA ${hhmm(s.eta)}` : ''}: ${describe(s)}.`, by, position);
  return s;
}
/** The source cannot fill it: note that, and put it back to Logistics with the next source to try. */
export function unable(id, { by, position, note } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const tried = [...new Set([...(r.tried || []), r.source].filter(Boolean))];
  const nx = nextSource({ tried });
  const msg = `Unable to fill from ${sourceLabel(r.source)}${note ? ` (${note})` : ''}. Next: ${sourceLabel(nx)}.`;
  const s = store.put('requests', { id, status: 'approved', tried, source: '', orderNo: '', supplier: '', eta: '', history: hist(r, 'approved', by, msg) });
  logIt(s, `${rrNo(s)}: ${msg}`, by, position);
  return s;
}
/**
 * Units arrived: check each one in, linked to the request. Several arrivals
 * can fill one request; it is Arrived when the quantity is met.
 */
export function arrive(id, { units = [], location = '', by, position } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const list = units.map(u => (typeof u === 'string' ? { name: u } : u)).filter(u => u.name?.trim());
  if (!list.length) throw new Error('Name each unit or person that arrived (Medic 12, Engine 31, Jane Smith).');
  const now = new Date().toISOString();
  const recs = store.putMany('roster', list.map(u => ({
    incidentId: r.incidentId, kind: 'resource', name: u.name.trim(), type: r.kind, leader: u.leader || '', personnel: u.personnel || '', phone: u.phone || '',
    agency: r.supplier || '', origin: r.source || '', checkIn: now, checkInLocation: location || r.deliverTo || '', place: 'staging', placeName: location || r.deliverTo || '', placeAt: now, requestId: r.id, exercise: !!r.exercise,
  })));
  const ids = [...(r.units || []), ...recs.map(x => x.id)];
  const done = ids.length >= qtyOf(r);
  const s = store.put('requests', { id, units: ids, status: done ? 'arrived' : r.status === 'approved' ? 'ordered' : r.status, ...(done ? { arrivedAt: now } : {}), history: hist(r, done ? 'arrived' : r.status, by, `${list.length} arrived`) });
  logIt(s, `${rrNo(s)}: ${list.map(u => u.name.trim()).join(', ')} arrived${location || r.deliverTo ? ` at ${location || r.deliverTo}` : ''} and checked in (${ids.length} of ${qtyOf(r)}).`, by, position);
  return s;
}
/** Demobilize: check the request's units out and close it. */
export function release(id, { by, position, note } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const now = new Date().toISOString();
  const out = (r.units || []).map(u => store.get('roster', u)).filter(u => u && !u.checkOut);
  if (out.length) store.putMany('roster', out.map(u => ({ ...u, checkOut: now })));
  const s = store.put('requests', { id, status: 'released', releasedAt: now, releasedBy: by, history: hist(r, 'released', by, note) });
  logIt(s, `${rrNo(s)} released${out.length ? `: ${out.map(u => u.name).join(', ')} checked out` : ''}.`, by, position);
  return s;
}
export function cancel(id, { by, position, note } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const s = store.put('requests', { id, status: 'cancelled', cancelledAt: new Date().toISOString(), history: hist(r, 'cancelled', by, note) });
  logIt(s, `${rrNo(s)} cancelled${note ? `: ${note}` : ''}.`, by, position);
  return s;
}

/** Rows for a spreadsheet. */
export function toCSV(reqs) {
  const cols = [['Request', r => rrNo(r)], ['Status', r => RR_STATUS[r.status]?.label || r.status], ['Priority', r => PRIORITY[r.priority] || r.priority], ['Qty', r => qtyOf(r)], ['Kind', r => r.kind], ['Details', r => r.details], ['Mission', r => r.mission],
    ['Deliver to', r => r.deliverTo], ['Needed by', r => r.neededBy], ['Requested by', r => r.requestedBy], ['Requesting agency', r => r.requestingAgency], ['Requested at', r => r.requestedAt], ['Approved by', r => r.approvedBy],
    ['Source', r => sourceLabel(r.source)], ['Order no.', r => r.orderNo], ['Supplier', r => r.supplier], ['ETA', r => r.eta], ['Cost estimate', r => r.cost], ['Arrived', r => filled(r)], ['Released at', r => r.releasedAt], ['Exercise', r => r.exercise ? 'yes' : '']];
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.map(c => c[0]).join(','), ...reqs.map(r => cols.map(c => q(c[1](r))).join(','))].join('\n');
}

// ── STAR: the state's own tracking of a request sent to TDEM ────────────
// A STAR is entered and worked in TDEM's WebEOC. This mirrors it here: where
// it sits on the route (city, county, Disaster District, State Operations
// Center), the state's status, and the actions the state opens to fill it.
// Status names are the state form's (2021); confirm against the current STAR board.
export const STAR_LEVELS = { city: 'City EOC', county: 'County EOC', ddc: 'Disaster District (DDC)', soc: 'State Operations Center (SOC)', emac: 'EMAC (other states)', federal: 'Federal (FEMA)' };
export const STAR_STATUS = {
  submitted: { label: 'Submitted for Approval', open: true },
  routing: { label: 'Routing', open: true },
  working: { label: 'Working', open: true },
  filled: { label: 'Filled', open: false },
  notfilled: { label: 'Not Filled', open: false },
  cancel: { label: 'Cancel', open: false },
};
export const ACTION_STATUS = { created: 'Created, awaiting approval', assigned: 'Assigned', working: 'Working', complete: 'Complete', cancelled: 'Cancelled' };
export const isStar = (r) => r?.source === 'state' || !!r?.star;
export const starOpen = (r) => isStar(r) && !!r.star && STAR_STATUS[r.star.status]?.open && isOpen(r);
/** Start or update the STAR mirror: number, status, level, note. Logged. */
export function starUpdate(id, { no, status, level, note, by, position, quiet = false } = {}) {
  const r = store.get('requests', id); if (!r) return null;
  const old = r.star || { status: 'submitted', level: 'county', actions: [], history: [] };
  const s = { ...old, ...(no != null ? { no } : {}), ...(status ? { status } : {}), ...(level ? { level } : {}) };
  const changed = [no != null && no !== old.no ? `STAR ${no}` : '', status && status !== old.status ? STAR_STATUS[status].label.toLowerCase() : '', level && level !== old.level ? `at ${STAR_LEVELS[level]}` : ''].filter(Boolean);
  s.history = [...(old.history || []), { at: new Date().toISOString(), by: by || '', status: s.status, level: s.level, ...(note ? { note } : {}) }];
  const out = store.put('requests', { id, star: s, ...(no ? { orderNo: no } : {}) });
  if (!quiet && (changed.length || note)) logIt(out, `${rrNo(out)} STAR${s.no ? ` ${s.no}` : ''}: ${changed.join(', ') || 'note'}${note ? ` (${note})` : ''}.`, by, position);
  return out;
}
/** An action the state opened on the STAR (a mission tasked to an agency). */
export function starAction(id, { text, agency = '', status = 'created', actionId = null, by, position } = {}) {
  const r = store.get('requests', id); if (!r?.star) return null;
  const now = new Date().toISOString();
  const actions = [...(r.star.actions || [])];
  if (actionId) { const a = actions.find(x => x.id === actionId); if (!a) return r; Object.assign(a, { status, at: now }); }
  else { if (!text?.trim()) throw new Error('Describe the action.'); actions.push({ id: `a${actions.length + 1}`, n: actions.length + 1, text: text.trim(), agency, status, at: now, by: by || '' }); }
  const out = store.put('requests', { id, star: { ...r.star, actions } });
  const a = actionId ? actions.find(x => x.id === actionId) : actions[actions.length - 1];
  logIt(out, `${rrNo(out)} STAR${r.star.no ? ` ${r.star.no}` : ''} action ${a.n}${a.agency ? ` (${a.agency})` : ''}: ${a.text}, ${ACTION_STATUS[a.status].toLowerCase()}.`, by, position);
  return out;
}
/** The request written out for entry on the state's STAR board. */
export function starText(r, { incident, jurisdiction = '' } = {}) {
  const L = [
    `STAR request${jurisdiction ? ` from ${jurisdiction}` : ''}${incident ? `, incident: ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}`,
    `Local request number: ${rrNo(r)}`,
    `Priority: ${PRIORITY[r.priority] || r.priority}`,
    `Resource: ${qtyOf(r)} x ${r.kind}${r.type ? `, ${r.type}` : ''}`,
    r.details ? `Specifications: ${r.details}` : '',
    r.mission ? `Mission (what it will do): ${r.mission}` : '',
    `Deliver or report to: ${r.deliverTo || 'not given'}`,
    `Needed by: ${r.neededBy ? `${md(r.neededBy)} ${hm(r.neededBy)} ${zoneAbbr(r.neededBy)}` : 'not given'}`,
    `Point of contact on arrival: ${[r.poc, r.pocPhone].filter(Boolean).join(', ') || 'not given'}`,
    `Requested by: ${[r.requestedBy, r.requestedPosition, r.requestingAgency].filter(Boolean).join(', ')}`,
    (r.tried || []).length ? `Local, mutual aid and regional sources tried: ${r.tried.map(sourceLabel).join(', ')}` : 'Sources tried before the state: none recorded',
    r.substitutes ? `Would also accept: ${r.substitutes}` : '',
  ];
  return L.filter(Boolean).join('\n');
}
