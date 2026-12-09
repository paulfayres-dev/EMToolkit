// Cross-Sector Business and Infrastructure (ESF 14): the rules behind the
// page, free of the DOM so they can be tested. Business status (essential
// services first), infrastructure lifelines by provider, private sector
// liaison (contacts, offers of help, supply chain problems), and economic
// impact toward the SBA disaster declaration.
//
// VERIFY: the SBA thresholds below are from 13 CFR 123.3 as written. Confirm
// them with TDEM and the SBA disaster field office before a request.

const live = (r) => r && !r.deletedAt;

// ── businesses ─────────────────────────────────────────────────────────
export const BIZ_KINDS = {
  grocery: { label: 'Grocery or food store', essential: true },
  pharmacy: { label: 'Pharmacy', essential: true },
  fuel: { label: 'Fuel station', essential: true },
  hardware: { label: 'Hardware or building supply', essential: true },
  bank: { label: 'Bank or ATM', essential: true },
  childcare: { label: 'Child care', essential: true },
  employer: { label: 'Major employer' },
  restaurant: { label: 'Restaurant' },
  lodging: { label: 'Hotel or lodging' },
  retail: { label: 'Other retail' },
  industry: { label: 'Manufacturing or industry' },
  ag: { label: 'Agricultural business' },
  office: { label: 'Office or services' },
  other: { label: 'Other' },
};
export const BIZ_STATUS = {
  open: { label: 'Open', color: '#2ee6a6' },
  limited: { label: 'Open, limited', color: '#ffd166' },
  closed: { label: 'Closed', color: '#ff3b5c' },
  unknown: { label: 'Not checked', color: '#6b7a8c' },
};
export const DAMAGE = { none: 'None', minor: 'Minor', major: 'Major', destroyed: 'Destroyed' };
export const isEssential = (b) => !!BIZ_KINDS[b?.kind]?.essential;
/** Attention level 0-4: essential services closed rank highest. */
export function bizLevel(b) {
  if (!live(b)) return 0;
  if (isEssential(b)) return b.status === 'closed' ? 3 : b.status === 'limited' ? 2 : b.status === 'unknown' ? 1 : 0;
  return b.status === 'closed' && ['major', 'destroyed'].includes(b.damage) ? 2 : b.status === 'closed' ? 1 : 0;
}
/** Essential services open, limited and closed, by kind. */
export function essentials(biz = []) {
  const out = {};
  for (const [k, x] of Object.entries(BIZ_KINDS)) {
    if (!x.essential) continue;
    const B = biz.filter(b => live(b) && b.kind === k);
    if (B.length) out[k] = Object.fromEntries(Object.keys(BIZ_STATUS).map(s => [s, B.filter(b => (b.status || 'unknown') === s).length]));
  }
  return out;
}

// ── lifelines ──────────────────────────────────────────────────────────
export const SECTORS = {
  water: { label: 'Drinking water', level: 4 },
  wastewater: { label: 'Wastewater', level: 3 },
  cell: { label: 'Cell service', level: 3 },
  landline: { label: 'Landline phone and 911 trunks', level: 4 },
  internet: { label: 'Internet and cable', level: 2 },
  broadcast: { label: 'Radio and TV broadcast', level: 2 },
  rail: { label: 'Rail', level: 2 },
  pipeline: { label: 'Pipeline', level: 3 },
  solidwaste: { label: 'Solid waste collection', level: 1 },
  postal: { label: 'Postal and parcel delivery', level: 1 },
  other: { label: 'Other', level: 2 },
};
export const LIFE_STATUS = {
  normal: { label: 'Normal', color: '#2ee6a6' },
  degraded: { label: 'Degraded', color: '#ffd166' },
  outage: { label: 'Outage', color: '#ff3b5c' },
  restored: { label: 'Restored', color: '#4cc9f0' },
  unknown: { label: 'Not checked', color: '#6b7a8c' },
};
/** Latest report for each provider and sector: [{ key, rec }]. */
export function lifelinesNow(reps = []) {
  const m = new Map();
  for (const r of reps.filter(live)) { const k = `${r.sector}|${(r.provider || '').trim().toLowerCase()}`; if (!m.has(k) || (r.at || '') > (m.get(k).at || '')) m.set(k, r); }
  return [...m.values()].sort((a, b) => lifeLevel(b) - lifeLevel(a) || (a.provider || '').localeCompare(b.provider || ''));
}
export function lifeLevel(r) {
  if (!live(r)) return 0;
  const base = SECTORS[r.sector]?.level || 2;
  return r.status === 'outage' ? base : r.status === 'degraded' ? Math.max(1, base - 1) : 0;
}

// ── liaison ────────────────────────────────────────────────────────────
export const OFFER_STATUS = {
  offered: { label: 'Offered', color: '#ffd166' },
  accepted: { label: 'Accepted', color: '#4cc9f0' },
  delivered: { label: 'Delivered', color: '#2ee6a6' },
  declined: { label: 'Declined, with thanks', color: '#6b7a8c' },
};
export const OFFER_KINDS = { goods: 'Goods or supplies', equipment: 'Equipment', space: 'Space or facility', services: 'Services or labor', money: 'Money (to a VOAD or fund)', food: 'Food and water', other: 'Other' };
export const COMMODITIES = { fuel: 'Fuel', food: 'Food', water: 'Bottled water', building: 'Building materials', medical: 'Medical supplies and drugs', ice: 'Ice', generators: 'Generators', trucking: 'Trucking and drivers', other: 'Other' };
export const SUPPLY_LEVEL = { watch: { label: 'Watch', level: 1 }, short: { label: 'Short', level: 2 }, critical: { label: 'Critical shortage', level: 3 } };
export const supplyOpen = (s) => live(s) && !s.resolvedAt;
export const offerOpen = (o) => live(o) && ['offered', 'accepted'].includes(o.status);

// ── economic impact and the SBA ────────────────────────────────────────
/**
 * SBA administrative declaration tests (13 CFR 123.3):
 *  physical: at least 25 homes and/or businesses each with uninsured losses
 *            of 40% or more of replacement or market value (homes come from
 *            the damage assessment; businesses are counted here);
 *  economic injury: at least 5 small businesses with substantial economic
 *            injury, for the Governor's certification request.
 */
export const SBA = { physical: 25, physicalPct: 40, eidl: 5 };
export function econ(biz = [], { homes = 0 } = {}) {
  const B = biz.filter(live);
  const closed = B.filter(b => b.status === 'closed'), dmg = B.filter(b => ['minor', 'major', 'destroyed'].includes(b.damage));
  const sba40 = B.filter(b => (+b.uninsuredPct || 0) >= SBA.physicalPct).length;
  const eidl = B.filter(b => b.small && b.econInjury).length;
  return {
    businesses: B.length, closed: closed.length, damaged: dmg.length,
    employees: closed.reduce((s, b) => s + (+b.employees || 0), 0),
    loss: B.reduce((s, b) => s + (+b.loss || 0), 0),
    uninsured: B.reduce((s, b) => s + (+b.loss || 0) * Math.min(100, +b.uninsuredPct || 0) / 100, 0),
    daysClosed: closed.reduce((s, b) => s + (+b.daysClosed || 0), 0),
    sba40, homes: +homes || 0, physicalMet: sba40 + (+homes || 0) >= SBA.physical,
    eidl, eidlMet: eidl >= SBA.eidl,
  };
}

// ── status text ────────────────────────────────────────────────────────
const n = (x) => Number(Math.round(x || 0)).toLocaleString('en-US');
const usd = (x) => `$${n(x)}`;
export function statusText({ incident, biz = [], life = [], offers = [], supply = [], homes = 0, now = Date.now() }) {
  const L = [];
  L.push(`Business and Infrastructure (ESF 14) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const es = essentials(biz);
  if (Object.keys(es).length) L.push(`Essential services: ${Object.entries(es).map(([k, c]) => `${BIZ_KINDS[k].label.toLowerCase()} ${c.open} open${c.limited ? `, ${c.limited} limited` : ''}${c.closed ? `, ${c.closed} CLOSED` : ''}${c.unknown ? `, ${c.unknown} not checked` : ''}`).join('; ')}.`);
  const LN = lifelinesNow(life).filter(r => ['outage', 'degraded'].includes(r.status));
  if (LN.length) L.push(`Lifelines: ${LN.map(r => `${SECTORS[r.sector]?.label || r.sector} (${r.provider || 'provider not given'}) ${r.status === 'outage' ? 'OUTAGE' : 'degraded'}${r.customers ? `, ${n(r.customers)} customers` : ''}${r.etr ? `, restoration ${r.etr}` : ''}`).join('; ')}.`);
  else if (life.length) L.push('Lifelines: no outages reported.');
  const S = supply.filter(supplyOpen).sort((a, b) => (SUPPLY_LEVEL[b.level]?.level || 0) - (SUPPLY_LEVEL[a.level]?.level || 0));
  if (S.length) L.push(`Supply chain: ${S.map(s => `${(COMMODITIES[s.commodity] || s.commodity).toLowerCase()} ${SUPPLY_LEVEL[s.level]?.label.toLowerCase() || ''}${s.note ? ` (${s.note})` : ''}`).join('; ')}.`);
  const O = offers.filter(offerOpen);
  if (O.length) L.push(`Private sector offers: ${O.length} open (${O.filter(o => o.status === 'offered').length} waiting for a decision).`);
  const e = econ(biz, { homes });
  if (e.businesses) L.push(`Economic impact: ${n(e.closed)} businesses closed, ${n(e.damaged)} damaged, ${n(e.employees)} employees affected, estimated losses ${usd(e.loss)} (${usd(e.uninsured)} uninsured). SBA physical test: ${e.sba40} businesses${e.homes ? ` and ${e.homes} homes` : ''} with 40% or more uninsured loss of ${SBA.physical} needed${e.physicalMet ? ', MET' : ''}; economic injury: ${e.eidl} of ${SBA.eidl} small businesses${e.eidlMet ? ', MET' : ''}.`);
  return L.join('\n');
}
