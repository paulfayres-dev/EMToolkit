// Public Works (ESF 3): the rules behind the page, free of the DOM so they
// can be tested. Public infrastructure damage by FEMA Public Assistance
// category against the county and statewide indicators, building safety
// placards, and debris: sites, loads and volumes.

/** FEMA Public Assistance categories. A and B are emergency work; C to G permanent work. */
export const PA_CATS = {
  A: { label: 'Debris removal', work: 'emergency', eg: 'Clearing roads, rights of way, public property' },
  B: { label: 'Emergency protective measures', work: 'emergency', eg: 'Barricades, sandbagging, pumping, emergency repairs, overtime for life safety' },
  C: { label: 'Roads and bridges', work: 'permanent', eg: 'Road surfaces, bases, shoulders, ditches, drainage structures, low-water crossings, bridges' },
  D: { label: 'Water control facilities', work: 'permanent', eg: 'Dams and reservoirs, levees, engineered drainage channels, sediment basins, pumping facilities' },
  E: { label: 'Public buildings and contents', work: 'permanent', eg: 'Public buildings, contents, vehicles, equipment' },
  F: { label: 'Public utilities', work: 'permanent', eg: 'Water treatment and delivery, sewage, publicly owned power and communications' },
  G: { label: 'Parks, recreational and other facilities', work: 'permanent', eg: 'Parks, playgrounds, pools, docks and piers, and anything that does not fit C to F' },
};
export const SITE_STATUS = {
  reported: { label: 'Reported', color: '#ff9f1c' },
  assessed: { label: 'Assessed', color: '#ffd166' },
  working: { label: 'Work under way', color: '#4cc9f0' },
  done: { label: 'Repaired', color: '#2ee6a6' },
};

/**
 * FEMA per capita impact indicators, by incident start date (newest first).
 * From FEMA's Federal Register notices: $5.03 county and $2.01 statewide from
 * October 1, 2026 (91 FR 70093 and the companion notice, Nov 6, 2026); $4.86
 * and $1.94 from October 1, 2025 (91 FR 61429, Sept 29, 2026).
 */
export const INDICATORS = [
  { from: '2026-10-01', county: 5.03, state: 2.01, note: 'Incidents starting on or after October 1, 2026' },
  { from: '2025-10-01', county: 4.86, state: 1.94, note: 'Incidents starting October 1, 2025 to September 30, 2026' },
];
/** Texas 2020 census population, which FEMA uses with the statewide indicator. */
export const TX_POP_2020 = 29145505;
/** The indicator that applies to an incident that started at `iso`, or null if older than the table. */
export function indicatorFor(iso) {
  const d = (iso || new Date().toISOString()).slice(0, 10);
  return INDICATORS.find(x => d >= x.from) || null;
}
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
export { money };

/** Totals of estimated public infrastructure damage, by category and by work type. */
export function paTotals(sites) {
  const live = sites.filter(s => !s.deletedAt);
  const by = Object.fromEntries(Object.keys(PA_CATS).map(k => [k, { n: 0, cost: 0 }]));
  for (const s of live) { const c = by[s.cat] || (by[s.cat] = { n: 0, cost: 0 }); c.n++; c.cost += +s.estimate || 0; }
  const total = live.reduce((t, s) => t + (+s.estimate || 0), 0);
  const emergency = live.filter(s => PA_CATS[s.cat]?.work === 'emergency').reduce((t, s) => t + (+s.estimate || 0), 0);
  return { by, total, emergency, permanent: total - emergency, n: live.length, noEstimate: live.filter(s => !(+s.estimate > 0)).length };
}
/** Where the county's estimate stands against its indicator. */
export function threshold({ total, population, startedAt }) {
  const ind = indicatorFor(startedAt);
  if (!ind || !(population > 0)) return { ind, county: null, pct: null };
  const county = population * ind.county;
  return { ind, county, pct: total / county, state: TX_POP_2020 * ind.state };
}

/** ATC-20 building safety placards (wording from ATC's placards and rapid evaluation form). */
export const PLACARDS = {
  inspected: { label: 'Inspected', short: 'Green', color: '#2ee6a6', means: 'Lawful occupancy permitted; no apparent structural hazard found. Post at the main entrance' },
  restricted: { label: 'Restricted use', short: 'Yellow', color: '#ffd166', means: 'Damaged; entry, occupancy and use restricted as written on the placard. Post at every entrance' },
  unsafe: { label: 'Unsafe', short: 'Red', color: '#ff3b5c', means: 'Do not enter or occupy; entry only with the jurisdiction\'s written authorization. Not a demolition order. Post at every entrance' },
  pending: { label: 'Not yet inspected', short: 'Waiting', color: '#6b7a8c', means: 'Inspection requested' },
};
export const EVALS = { rapid: 'Rapid', detailed: 'Detailed', engineering: 'Engineering evaluation' };
export function placardTally(insp) {
  const t = { inspected: 0, restricted: 0, unsafe: 0, pending: 0 };
  for (const i of insp.filter(x => !x.deletedAt)) t[i.placard in t ? i.placard : 'pending']++;
  return t;
}

/** Debris types as they are usually separated and reported. */
export const DEBRIS = {
  veg: { label: 'Vegetative', color: '#6ab04c' },
  cd: { label: 'Construction and demolition', color: '#c08552' },
  white: { label: 'White goods (appliances)', color: '#e8edf3' },
  hhw: { label: 'Household hazardous waste', color: '#ff3b5c' },
  ewaste: { label: 'Electronics', color: '#c77dff' },
  mixed: { label: 'Mixed', color: '#ff9f1c' },
};
/** Cubic yards in one load: truck capacity times how full the monitor called it. */
export const loadCY = (l) => Math.max(0, (+l.capacity || 0) * ((+l.pct || 0) / 100));
export function debrisTotals(loads, sites = []) {
  const live = loads.filter(l => !l.deletedAt && !l.void);
  const byType = Object.fromEntries(Object.keys(DEBRIS).map(k => [k, 0]));
  const bySite = {};
  for (const l of live) { const cy = loadCY(l); byType[l.type] = (byType[l.type] || 0) + cy; bySite[l.siteId] = (bySite[l.siteId] || 0) + cy; }
  const total = Object.values(byType).reduce((a, b) => a + b, 0);
  const sitesOut = sites.filter(s => !s.deletedAt).map(s => ({ ...s, cy: bySite[s.id] || 0, full: +s.capacity > 0 ? (bySite[s.id] || 0) / +s.capacity : null }));
  return { total, byType, loads: live.length, sites: sitesOut };
}

const hm = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
const cyf = (n) => `${Math.round(n).toLocaleString('en-US')} CY`;
/** Plain-words public works status for the briefing and the Situation Report. */
export function statusText({ incident, sites = [], insp = [], loads = [], dsites = [], county = null, now = Date.now() }) {
  const L = [`PUBLIC WORKS STATUS (ESF 3)${incident?.name ? `: ${incident.name}` : ''}`, `As of ${hm(new Date(now).toISOString())}`, ''];
  const p = paTotals(sites);
  if (p.n) {
    L.push(`PUBLIC INFRASTRUCTURE DAMAGE: ${p.n} site${p.n === 1 ? '' : 's'}, estimated ${money(p.total)} (emergency work ${money(p.emergency)}, permanent work ${money(p.permanent)}).`);
    for (const [k, c] of Object.entries(p.by)) if (c.n) L.push(`- Category ${k}, ${PA_CATS[k].label}: ${c.n} site${c.n === 1 ? '' : 's'}, ${money(c.cost)}`);
    if (p.noEstimate) L.push(`- ${p.noEstimate} site${p.noEstimate === 1 ? ' has' : 's have'} no cost estimate yet.`);
    if (county?.population) {
      const t = threshold({ total: p.total, population: county.population, startedAt: incident?.startedAt });
      if (t.county) L.push(`${county.name} County threshold: ${money(t.county)} (${county.population.toLocaleString('en-US')} people x $${t.ind.county.toFixed(2)}). The estimate is ${Math.round(t.pct * 100)}% of it.`);
    }
    L.push('');
  }
  const pt = placardTally(insp);
  if (insp.length) L.push(`BUILDING SAFETY: ${pt.unsafe} unsafe (red), ${pt.restricted} restricted use (yellow), ${pt.inspected} inspected (green)${pt.pending ? `, ${pt.pending} waiting for inspection` : ''}.`, '');
  const d = debrisTotals(loads, dsites);
  if (d.loads || dsites.length) {
    L.push(`DEBRIS: ${cyf(d.total)} hauled in ${d.loads} load${d.loads === 1 ? '' : 's'}${d.total ? ` (${Object.entries(d.byType).filter(([, v]) => v).map(([k, v]) => `${DEBRIS[k].label.toLowerCase()} ${cyf(v)}`).join(', ')})` : ''}.`);
    for (const s of d.sites) L.push(`- ${s.name}: ${s.open === false ? 'closed' : 'open'}, ${cyf(s.cy)}${s.full != null ? ` of ${cyf(+s.capacity)} (${Math.round(s.full * 100)}% full)` : ''}.`);
    L.push('');
  }
  if (L.length === 3) L.push('Nothing reported yet.');
  return L.join('\n').trim();
}
