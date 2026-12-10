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

/** Why federal-aid highway damage is kept out of the FEMA PA total. */
export const FHWA_NOTE = 'Damage on federal-aid highways is repaired under FHWA Emergency Relief, not FEMA Public Assistance, so it is kept out of the FEMA PA total that is compared with the county and Texas indicators.';

/**
 * Totals of estimated public infrastructure damage, by category and by work type.
 * Sites on a federal-aid highway (federalAid) go to FHWA Emergency Relief, not
 * FEMA Public Assistance: they are summed apart in `fhwa` and left out of
 * `total`, which is the figure compared with the per capita indicators.
 */
export function paTotals(sites) {
  const all = sites.filter(s => !s.deletedAt), live = all.filter(s => !s.federalAid), fh = all.filter(s => s.federalAid);
  const by = Object.fromEntries(Object.keys(PA_CATS).map(k => [k, { n: 0, cost: 0 }]));
  for (const s of live) { const c = by[s.cat] || (by[s.cat] = { n: 0, cost: 0 }); c.n++; c.cost += +s.estimate || 0; }
  const total = live.reduce((t, s) => t + (+s.estimate || 0), 0);
  const emergency = live.filter(s => PA_CATS[s.cat]?.work === 'emergency').reduce((t, s) => t + (+s.estimate || 0), 0);
  const fhwa = { n: fh.length, cost: fh.reduce((t, s) => t + (+s.estimate || 0), 0) };
  return { by, total, emergency, permanent: total - emergency, n: live.length, noEstimate: live.filter(s => !(+s.estimate > 0)).length, fhwa, all: total + fhwa.cost };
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
    L.push(`PUBLIC INFRASTRUCTURE DAMAGE (FEMA PA): ${p.n} site${p.n === 1 ? '' : 's'}, estimated ${money(p.total)} (emergency work ${money(p.emergency)}, permanent work ${money(p.permanent)}).`);
    for (const [k, c] of Object.entries(p.by)) if (c.n) L.push(`- Category ${k}, ${PA_CATS[k].label}: ${c.n} site${c.n === 1 ? '' : 's'}, ${money(c.cost)}`);
    if (p.noEstimate) L.push(`- ${p.noEstimate} site${p.noEstimate === 1 ? ' has' : 's have'} no cost estimate yet.`);
    if (county?.population) {
      const t = threshold({ total: p.total, population: county.population, startedAt: incident?.startedAt });
      if (t.county) L.push(`${county.name} County threshold: ${money(t.county)} (${county.population.toLocaleString('en-US')} people x $${t.ind.county.toFixed(2)}). The estimate is ${Math.round(t.pct * 100)}% of it.`);
    }
    L.push('');
  }
  if (p.fhwa.n) L.push(`FHWA EMERGENCY RELIEF (federal-aid highways): ${p.fhwa.n} site${p.fhwa.n === 1 ? '' : 's'}, estimated ${money(p.fhwa.cost)}. Not in the FEMA PA total above: these go to FHWA, not FEMA.`, '');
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

// ── public infrastructure inventory (pre-incident) ─────────────────────
/** Kinds of public asset, each with the PA category it usually falls in. */
export const ASSET_KINDS = {
  road: { label: 'Road segment', cat: 'C', unit: 'mi', re: /road|street|segment|pavement|highway|\bfm\b|\bcr\b/i },
  bridge: { label: 'Bridge', cat: 'C', unit: 'sf', re: /bridge/i },
  lwc: { label: 'Low-water crossing', cat: 'C', unit: 'lf', re: /low.?water|crossing|ford/i },
  culvert: { label: 'Culvert', cat: 'C', unit: 'lf', re: /culvert|pipe|drain/i },
  building: { label: 'Public building', cat: 'E', unit: 'sf', re: /building|hall|station|office|library|courthouse|barn|shop/i },
  park: { label: 'Park', cat: 'G', unit: 'each', re: /park|playground|pool|pier|dock|trail|field/i },
  water: { label: 'Water or wastewater facility', cat: 'F', unit: 'each', re: /water|sewer|wastewater|treatment|lift|pump|well|tower|plant/i },
  other: { label: 'Other', cat: 'G', unit: 'each', re: null },
};
export const UNITS = { ft: 'ft (feet)', lf: 'lf (linear feet)', sf: 'sf (square feet)', sy: 'sy (square yards)', mi: 'mi (miles)', each: 'each' };
/** Unit costs older than this many years get a warning. */
export const COST_AGE_YEARS = 2;
export const COST_AGE_TEXT = 'Update unit costs; construction prices change';
const num = (x) => { const v = parseFloat(String(x ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(v) ? v : 0; };

/** Replacement cost: the typed override when set, else size x unit cost. */
export function assetReplacement(a) {
  if (a.costOverride && num(a.replacementCost) > 0) return Math.round(num(a.replacementCost));
  return Math.round(num(a.size) * num(a.unitCost));
}
/** Age of the unit cost in years, and whether it is stale (more than 2 years old). No year: stale. */
export function costAge(a, now = Date.now()) {
  const y = parseInt(a.costDate, 10), cur = new Date(now).getFullYear();
  if (!(y > 1900)) return { years: null, stale: true };
  return { years: cur - y, stale: cur - y > COST_AGE_YEARS };
}
/**
 * Damage estimate for a site taken from an inventory asset: damaged quantity x
 * unit cost, or percent damaged x replacement cost when no quantity is given.
 */
export function damageEstimate(a, { qty, pct } = {}) {
  if (num(qty) > 0) return Math.round(num(qty) * num(a.unitCost));
  if (num(pct) > 0) return Math.round(Math.min(100, num(pct)) / 100 * assetReplacement(a));
  return 0;
}
/** The fields a new damage site takes from an inventory asset. */
export function siteFromAsset(a) {
  return { assetId: a.id, name: a.name, cat: PA_CATS[a.cat] ? a.cat : ASSET_KINDS[a.kind]?.cat || 'C', lat: a.lat ?? null, lon: a.lon ?? null, owner: a.owner || '', federalAid: !!a.federalAid, unit: a.unit || '', unitCost: num(a.unitCost), costDate: a.costDate || '' };
}
/** Guess an asset kind from free text. */
export function guessKind(s) {
  const t = String(s || '');
  for (const k of ['lwc', 'bridge', 'culvert', 'water', 'park', 'building', 'road']) if (ASSET_KINDS[k].re.test(t)) return k;
  return 'other';
}
const yes = (v) => /^(y|yes|true|1|x|fa|federal)/i.test(String(v ?? '').trim());

/** Asset fields for CSV import and export, with header words that suggest each. */
export const ASSET_FIELDS = {
  name: { label: 'Name', re: /^(name|asset|description|desc|facility|road name|structure)/i },
  kind: { label: 'Kind', re: /kind|type|class/i },
  cat: { label: 'PA category', re: /categ|^cat$|^pa\b/i },
  federalAid: { label: 'Federal-aid highway', re: /federal|fhwa|\bfa\b|aid/i },
  lat: { label: 'Latitude', re: /^lat|latitude|^y$/i },
  lon: { label: 'Longitude', re: /^(lon|lng|long)|longitude|^x$/i },
  size: { label: 'Size', re: /size|length|area|quantity|^qty|amount/i },
  unit: { label: 'Unit', re: /^unit$|units|uom|measure/i },
  unitCost: { label: 'Unit cost ($)', re: /unit.?cost|cost.?per|per.?unit|\$.?\/|rate|price/i },
  replacementCost: { label: 'Replacement cost ($)', re: /replace|total.?cost|value/i },
  costDate: { label: 'Cost year', re: /year|cost.?date|as.?of|dated?$/i },
  owner: { label: 'Department or owner', re: /owner|dept|department|agency/i },
  notes: { label: 'Notes', re: /note|comment|remark/i },
};
/**
 * Guess which column holds each field from the header row.
 * Returns { field: columnIndex } (-1 for none); each column is used once.
 */
export function guessMap(headers, fields = ASSET_FIELDS) {
  const used = new Set(), out = {};
  const H = headers.map(h => String(h || '').trim());
  // Exact label or key matches first, then the patterns.
  for (const [k, f] of Object.entries(fields)) { const i = H.findIndex((h, j) => !used.has(j) && (h.toLowerCase() === k.toLowerCase() || h.toLowerCase() === f.label.toLowerCase())); out[k] = i; if (i >= 0) used.add(i); }
  for (const [k, f] of Object.entries(fields)) { if (out[k] >= 0) continue; const i = H.findIndex((h, j) => !used.has(j) && f.re.test(h)); out[k] = i; if (i >= 0) used.add(i); }
  return out;
}
/** Turn CSV rows (header row first) into asset records with a column map. Rows with no name are skipped. */
export function assetsFromRows(rows, map) {
  const items = []; let skipped = 0;
  const g = (r, k) => (map[k] >= 0 ? String(r[map[k]] ?? '').trim() : '');
  for (const r of rows.slice(1)) {
    const name = g(r, 'name');
    if (!name) { skipped++; continue; }
    const kindTxt = g(r, 'kind'), byLabel = Object.keys(ASSET_KINDS).find(k => k === kindTxt || ASSET_KINDS[k].label.toLowerCase() === kindTxt.toLowerCase());
    const kind = byLabel || (guessKind(kindTxt) !== 'other' ? guessKind(kindTxt) : guessKind(name));
    const catTxt = g(r, 'cat').toUpperCase().replace(/^CAT(EGORY)?\s*/, '').slice(0, 1);
    const unitTxt = g(r, 'unit').toLowerCase().replace(/\.$/, '');
    const unit = UNITS[unitTxt] ? unitTxt : /linear/.test(unitTxt) ? 'lf' : /square.?y|sq.?y/.test(unitTxt) ? 'sy' : /square|sq/.test(unitTxt) ? 'sf' : /mile/.test(unitTxt) ? 'mi' : /foot|feet/.test(unitTxt) ? 'ft' : /each|ea/.test(unitTxt) ? 'each' : ASSET_KINDS[kind].unit;
    const lat = parseFloat(g(r, 'lat')), lon = parseFloat(g(r, 'lon'));
    const a = { name, kind, cat: PA_CATS[catTxt] && !['A', 'B'].includes(catTxt) ? catTxt : ASSET_KINDS[kind].cat, federalAid: yes(g(r, 'federalAid')),
      lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null, lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null,
      size: num(g(r, 'size')), unit, unitCost: num(g(r, 'unitCost')), costDate: (g(r, 'costDate').match(/(19|20)\d\d/) || [''])[0], owner: g(r, 'owner'), notes: g(r, 'notes') };
    const typed = num(g(r, 'replacementCost'));
    a.costOverride = typed > 0 && Math.round(typed) !== Math.round(a.size * a.unitCost);
    a.replacementCost = a.costOverride ? Math.round(typed) : assetReplacement(a);
    items.push(a);
  }
  return { items, skipped };
}
/** Rows for the inventory CSV (header first); the import reads the same headers back. */
export function assetRows(assets, now = Date.now()) {
  const rows = [['Name', 'Kind', 'PA category', 'Federal-aid highway', 'Latitude', 'Longitude', 'Size', 'Unit', 'Unit cost ($)', 'Replacement cost ($)', 'Cost year', 'Cost over 2 years old', 'Department or owner', 'Notes']];
  for (const a of assets.filter(x => !x.deletedAt)) rows.push([a.name, ASSET_KINDS[a.kind]?.label || a.kind, a.cat, a.federalAid ? 'yes' : '', a.lat ?? '', a.lon ?? '', a.size ?? '', a.unit || '', a.unitCost ?? '', assetReplacement(a), a.costDate || '', costAge(a, now).stale ? 'yes' : '', a.owner || '', a.notes || '']);
  return rows;
}
