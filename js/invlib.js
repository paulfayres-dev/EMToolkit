// Resource inventory: the rules behind the shared inventory, free of the DOM
// and the network so they can be tested. Apparatus and equipment by NIMS kind
// and type, capabilities, staffing, people's qualifications, and what is
// available now for mutual aid.
//
// VERIFY: the kinds, types and qualification codes follow NWCG (PMS 200 and
// PMS 310-1) and FEMA resource typing names as of writing. Check them against
// the current NWCG and FEMA RTLT lists and TIFMAS procedures before relying on
// them to fill a deployment.

const live = (r) => r && !r.deleted_at;
const T = (s) => Date.parse(s || '') || 0;

/** Apparatus by category, each with the types an agency can pick. */
export const APPARATUS = {
  engine: { label: 'Engine', types: ['Type 1', 'Type 2', 'Type 3', 'Type 4', 'Type 5', 'Type 6', 'Type 7'], wild: ['Type 3', 'Type 4', 'Type 5', 'Type 6', 'Type 7'] },
  tender: { label: 'Water tender', types: ['Support Type 1', 'Support Type 2', 'Support Type 3', 'Tactical Type 1', 'Tactical Type 2'], wild: true },
  ladder: { label: 'Aerial or ladder truck', types: ['Type 1', 'Type 2'] },
  rescue: { label: 'Rescue or squad', types: ['Light', 'Medium', 'Heavy'] },
  ambulance: { label: 'Ambulance', types: ['ALS', 'BLS'] },
  command: { label: 'Command or chief vehicle', types: [] },
  utv: { label: 'UTV or skid unit', types: [] , wild: true },
  dozer: { label: 'Dozer', types: ['Type 1', 'Type 2', 'Type 3'], wild: true },
  grader: { label: 'Motor grader', types: [] },
  heavy: { label: 'Heavy equipment (excavator, loader, masticator)', types: [] , wild: true },
  transport: { label: 'Transport or lowboy', types: [] },
  watertruck: { label: 'Water truck (non-fire)', types: [] },
  helicopter: { label: 'Helicopter', types: ['Type 1', 'Type 2', 'Type 3'], wild: true },
  airtanker: { label: 'Fixed-wing aircraft', types: [] , wild: true },
  bus: { label: 'Bus or people mover', types: [] },
  patrol: { label: 'Patrol vehicle', types: [] },
  boat: { label: 'Boat', types: [] },
  other: { label: 'Other', types: [] },
};
export const EQUIPMENT = {
  generator: 'Generator', lights: 'Light tower', pump: 'Portable pump', tank: 'Portable tank (fold-a-tank)', hose: 'Hose (wildland)',
  saws: 'Chain saws', uas: 'Drone (UAS)', trailer: 'Trailer', barricades: 'Barricades', radios: 'Radio cache', sandbags: 'Sandbags',
  shelter: 'Shelter supplies (cots, blankets)', other: 'Other',
};
/** Capabilities an agency can offer, wildfire first. */
export const CAPABILITIES = {
  st_engine: { label: 'Engine strike team (wildland)', wild: true },
  tf_wild: { label: 'Wildland task force', wild: true },
  structure: { label: 'Structure protection', wild: true },
  dozer_line: { label: 'Dozer line construction', wild: true },
  saw: { label: 'Saw team (sawyers)', wild: true },
  aviation: { label: 'Aviation support', wild: true },
  hazmat_ops: { label: 'Hazmat operations' },
  hazmat_tech: { label: 'Hazmat technician team' },
  swiftwater: { label: 'Swiftwater rescue' },
  tech_rescue: { label: 'Technical rescue (rope, collapse, trench)' },
  als: { label: 'ALS transport' },
  mci: { label: 'Mass casualty support' },
  uas: { label: 'Drone (UAS) mapping and search' },
  traffic: { label: 'Traffic and access control' },
  heavy_eq: { label: 'Heavy equipment and operators' },
  shelter: { label: 'Shelter operations' },
  other: { label: 'Other' },
};
/** Qualifications people hold: NWCG codes for wildland, common certifications otherwise. */
export const QUALS = {
  FFT2: { label: 'Firefighter Type 2', wild: true }, FFT1: { label: 'Firefighter Type 1 (squad boss)', wild: true },
  ENGB: { label: 'Engine Boss', wild: true }, STEN: { label: 'Strike Team Leader, Engine', wild: true }, TFLD: { label: 'Task Force Leader', wild: true },
  DOZB: { label: 'Dozer Boss', wild: true }, HEQB: { label: 'Heavy Equipment Boss', wild: true }, FALA: { label: 'Faller A (sawyer)', wild: true }, FALB: { label: 'Faller B (sawyer)', wild: true }, FALC: { label: 'Faller C (sawyer)', wild: true },
  ICT5: { label: 'Incident Commander Type 5', wild: true }, ICT4: { label: 'Incident Commander Type 4', wild: true }, ICT3: { label: 'Incident Commander Type 3', wild: true },
  DIVS: { label: 'Division Supervisor', wild: true }, STPS: { label: 'Structure Protection Specialist', wild: true }, FIRB: { label: 'Firing Boss', wild: true },
  DOZER_OP: { label: 'Dozer operator' }, CDL: { label: 'Commercial driver (CDL)' },
  EMT: { label: 'EMT' }, PARAMEDIC: { label: 'Paramedic' }, HAZTECH: { label: 'Hazmat technician' }, SWIFT: { label: 'Swiftwater rescue technician' },
  UAS: { label: 'Drone pilot (FAA Part 107)' }, PEACE: { label: 'Licensed peace officer' }, EOC: { label: 'EOC staff' },
};
export const STATUS = { in_service: { label: 'In service', color: '#2ee6a6' }, committed: { label: 'Committed', color: '#ff9f1c' }, reserve: { label: 'Reserve', color: '#4cc9f0' }, out_of_service: { label: 'Out of service', color: '#ff3b5c' } };
export const AVAIL = {
  available: { label: 'Available for mutual aid', color: '#2ee6a6' },
  limited: { label: 'Available, limited', color: '#ffd166' },
  local: { label: 'Local use only', color: '#6b7a8c' },
  unavailable: { label: 'Not available', color: '#ff3b5c' },
};
export const PERSON_STATUS = { available: 'Available', limited: 'Limited', unavailable: 'Not available', deployed: 'Deployed' };

/** Plain label for a resource: "Engine, Type 6" or the equipment or capability name. */
export function label(r) {
  if (r.kind === 'apparatus') return `${APPARATUS[r.category]?.label || r.category || 'Apparatus'}${r.type ? `, ${r.type}` : ''}`;
  if (r.kind === 'equipment') return EQUIPMENT[r.category] || r.category || 'Equipment';
  if (r.kind === 'capability') return CAPABILITIES[r.category]?.label || r.category || 'Capability';
  return 'Staffing';
}
/** Wildland relevant? */
export function isWild(r) {
  if (r.kind === 'apparatus') { const w = APPARATUS[r.category]?.wild; return Array.isArray(w) ? w.includes(r.type) : !!w; }
  if (r.kind === 'capability') return !!CAPABILITIES[r.category]?.wild;
  return ['pump', 'tank', 'hose', 'saws', 'uas'].includes(r.category);
}
/** Can it go now: in service, marked available or limited, and the offer not expired. */
export function availableNow(r, now = Date.now()) {
  return live(r) && ['apparatus', 'equipment', 'capability'].includes(r.kind) && r.status === 'in_service' && ['available', 'limited'].includes(r.availability) && (!r.available_until || T(r.available_until) > now);
}
/** The offer runs out within `hours`. */
export const offerEnding = (r, now = Date.now(), hours = 12) => availableNow(r, now) && !!r.available_until && T(r.available_until) - now < hours * 3600000;

/** Available now, grouped by what it is: [{ key, label, wild, qty, agencies: Map(agencyId, qty), items }]. */
export function availableBoard(resources = [], now = Date.now()) {
  const m = new Map();
  for (const r of resources.filter(x => availableNow(x, now))) {
    const key = `${r.kind}|${r.category}|${r.kind === 'apparatus' ? r.type : ''}`;
    if (!m.has(key)) m.set(key, { key, kind: r.kind, label: label(r), wild: isWild(r), qty: 0, agencies: new Map(), items: [] });
    const g = m.get(key), q = Math.max(0, +r.qty || 0);
    g.qty += q; g.agencies.set(r.agency_id, (g.agencies.get(r.agency_id) || 0) + q); g.items.push(r);
  }
  const order = { apparatus: 0, capability: 1, equipment: 2 };
  return [...m.values()].sort((a, b) => b.wild - a.wild || order[a.kind] - order[b.kind] || a.label.localeCompare(b.label));
}

/**
 * Can the county fill a wildland engine strike team (5 engines of one type
 * and a leader) or task force from what is available now? Leaders come from
 * the qualification counts (STEN, TFLD). Returns one row per engine type.
 */
export function strikeTeams(resources = [], quals = [], now = Date.now()) {
  const leaders = quals.filter(q => q.qual === 'STEN').reduce((s, q) => s + (+q.available || 0), 0);
  const tfld = quals.filter(q => q.qual === 'TFLD').reduce((s, q) => s + (+q.available || 0), 0);
  const rows = [];
  for (const type of APPARATUS.engine.wild) {
    const E = resources.filter(r => availableNow(r, now) && r.kind === 'apparatus' && r.category === 'engine' && r.type === type);
    const n = E.reduce((s, r) => s + (+r.qty || 0), 0); if (!n) continue;
    rows.push({ type, engines: n, agencies: new Set(E.map(r => r.agency_id)).size, teams: Math.min(Math.floor(n / 5), leaders), byEngines: Math.floor(n / 5) });
  }
  return { rows, leaders, tfld };
}
/** Latest staffing report per agency: { agencyId: record }. Staffing records carry details { day, night, date }. */
export function staffingNow(resources = []) {
  const out = {};
  for (const r of resources.filter(x => live(x) && x.kind === 'staffing')) if (!out[r.agency_id] || T(r.updated_at) > T(out[r.agency_id].updated_at)) out[r.agency_id] = r;
  return out;
}
/** Qualification counts for one agency's own people (the same shape the server returns to others). */
export function qualCounts(people = [], agencyId = null, today = new Date().toISOString().slice(0, 10)) {
  const m = new Map();
  for (const p of people.filter(live)) for (const q of p.quals || []) {
    const k = `${p.agency_id || agencyId}|${q}`;
    if (!m.has(k)) m.set(k, { agency_id: p.agency_id || agencyId, qual: q, total: 0, available: 0, red_card_current: 0 });
    const x = m.get(k); x.total++; if (p.status === 'available') x.available++;
    if (p.red_card === 'current' && (!p.red_card_expires || p.red_card_expires >= today)) x.red_card_current++;
  }
  return [...m.values()];
}
/** Red card expiring within `days`, or expired while still marked current. */
export function redCardDue(p, days = 30, today = new Date()) {
  if (!live(p) || p.red_card !== 'current' || !p.red_card_expires) return null;
  const d = Math.round((Date.parse(p.red_card_expires) - Date.parse(today.toISOString().slice(0, 10))) / 86400000);
  return d < 0 ? 'expired' : d <= days ? 'soon' : null;
}
/** Map a unit from the Firefighting page (local) to an inventory record. */
const FIRE_MAP = { e1: ['engine', 'Type 1'], e2: ['engine', 'Type 2'], e3: ['engine', 'Type 3'], e4: ['engine', 'Type 4'], e5: ['engine', 'Type 5'], e6: ['engine', 'Type 6'], e7: ['engine', 'Type 7'], tts: ['tender', 'Support Type 1'], ttt: ['tender', 'Tactical Type 1'], ladder: ['ladder', 'Type 1'], rescue: ['rescue', ''], ems: ['ambulance', ''], cmd: ['command', ''], other: ['other', ''] };
export function fromFireUnit(u, dept = {}) {
  const [category, type] = FIRE_MAP[u.type] || ['other', ''];
  return { kind: 'apparatus', category, type, name: u.name || '', qty: 1, station: dept.station || dept.name || '', status: 'in_service', availability: 'local', details: { ...(u.gallons ? { gallons: +u.gallons } : {}), ...(u.crew ? { crew: +u.crew } : {}), fromFireUnit: u.id || null } };
}
/** Check a record before saving; returns an error message or ''. */
export function problem(r) {
  if (!['apparatus', 'equipment', 'capability', 'staffing'].includes(r.kind)) return 'Pick what kind of resource it is.';
  if (r.kind !== 'staffing' && !r.category) return 'Pick a category.';
  if (r.kind === 'apparatus' && !String(r.name || '').trim()) return 'Give the unit number or name.';
  if (!(+r.qty >= 0)) return 'Quantity must be zero or more.';
  if (r.available_until && T(r.available_until) < Date.now() - 60000 && ['available', 'limited'].includes(r.availability)) return 'The "available until" time has already passed.';
  return '';
}
