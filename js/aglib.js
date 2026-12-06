// Agriculture and Natural Resources (ESF 11): the rules behind the page, free
// of the DOM so they can be tested. Pet shelters (PETS Act) with animals by tag
// number, livestock holding sites with head counts, animal calls, agricultural
// damage for the USDA FSA and AgriLife reports, and food assistance, animal and
// plant disease, and natural and cultural resources.
// No owner names here: owners are on the shelter's intake forms; this keeps tag numbers.

const live = (r) => r && !r.deletedAt;

// ── sites: pet shelters and livestock holding ─────────────────────────
export const SITE_KINDS = { pet: 'Pet shelter', livestock: 'Livestock holding site' };
export const SITE_STATUS = {
  open: { label: 'Open', color: '#2ee6a6' },
  full: { label: 'Full', color: '#ff9f1c' },
  closed: { label: 'Closed', color: '#6b7a8c' },
};
export const PETS = { dog: 'Dogs', cat: 'Cats', bird: 'Birds', small: 'Small mammals', reptile: 'Reptiles', other: 'Other' };
export const STOCK = { cattle: 'Cattle', horse: 'Horses', sheepgoat: 'Sheep and goats', swine: 'Swine', poultry: 'Poultry', other: 'Other' };
export const INTAKE_SRC = { owner: 'With owner (owner sheltering)', stray: 'Rescued or stray', transfer: 'Transferred in' };
export const INTAKE_STATUS = {
  in: { label: 'In care', color: '#4cc9f0' },
  reclaimed: { label: 'Reclaimed by owner', color: '#2ee6a6' },
  transferred: { label: 'Transferred out', color: '#c77dff' },
  deceased: { label: 'Deceased', color: '#8d99ae' },
};
/** Animals in care at a pet shelter, by species, from its intake records. */
export function petCounts(siteId, intakes = []) {
  const by = Object.fromEntries(Object.keys(PETS).map(k => [k, 0]));
  let total = 0, reclaimed = 0;
  for (const x of intakes.filter(x => live(x) && x.siteId === siteId)) {
    if (x.status === 'in') { by[x.species in by ? x.species : 'other']++; total++; }
    if (x.status === 'reclaimed') reclaimed++;
  }
  return { by, total, reclaimed };
}
/** Head at a livestock site: the counts kept on the site record. */
export function stockCounts(site) {
  const by = Object.fromEntries(Object.keys(STOCK).map(k => [k, Math.max(0, +site?.head?.[k] || 0)]));
  return { by, total: Object.values(by).reduce((a, b) => a + b, 0) };
}
/** How full a site is: { n, cap, pct }; pct null without a capacity. */
export function fill(site, intakes = []) {
  const n = site.kind === 'livestock' ? stockCounts(site).total : petCounts(site.id, intakes).total;
  const cap = +site.capacity || null;
  return { n, cap, pct: cap ? Math.round(n / cap * 100) : null };
}
/** A site needing attention: full, or at 90% or more of capacity. */
export const siteTight = (site, intakes) => live(site) && site.status !== 'closed' && (site.status === 'full' || (fill(site, intakes).pct ?? 0) >= 90);
/** Next tag number for a site, from its prefix: P-001, P-002. */
export function nextTag(prefix, intakes = []) {
  const re = new RegExp(`^${prefix.replace(/[^\w-]/g, '')}-(\\d+)$`);
  const n = intakes.map(x => re.exec(x.tag || '')?.[1]).filter(Boolean).map(Number);
  return `${prefix}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, '0')}`;
}

// ── animal calls ───────────────────────────────────────────────────────
export const CALL_KINDS = {
  petrescue: { label: 'Pet rescue (trapped or left behind)', group: 'pet', level: 3 },
  stray: { label: 'Stray or loose pet', group: 'pet', level: 2 },
  stranded: { label: 'Livestock stranded (water, fire)', group: 'livestock', level: 3 },
  loose: { label: 'Livestock loose on a road', group: 'livestock', level: 3 },
  feed: { label: 'Hay, feed or water needed', group: 'livestock', level: 2 },
  injured: { label: 'Injured animal (needs a vet)', group: 'any', level: 3 },
  carcass: { label: 'Dead animals for disposal', group: 'livestock', level: 2 },
  wildlife: { label: 'Wildlife', group: 'any', level: 1 },
};
export const CALL_STATUS = {
  new: { label: 'Waiting', color: '#ff3b5c' },
  assigned: { label: 'Someone assigned', color: '#ff9f1c' },
  resolved: { label: 'Resolved', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const callOpen = (c) => live(c) && ['new', 'assigned'].includes(c.status);

// ── agricultural damage ────────────────────────────────────────────────
export const DAMAGE_KINDS = {
  crop: { label: 'Crop', unit: 'acres' },
  pasture: { label: 'Pasture or hay meadow', unit: 'acres' },
  hay: { label: 'Stored hay or feed', unit: 'tons' },
  grain: { label: 'Stored grain', unit: 'bushels' },
  stock: { label: 'Livestock lost', unit: 'head' },
  fence: { label: 'Fence', unit: 'miles' },
  building: { label: 'Barns and buildings', unit: 'buildings' },
  equipment: { label: 'Equipment', unit: 'items' },
  other: { label: 'Other', unit: '' },
};
/** USDA Secretarial disaster designation: a production loss of at least 30% in at least one crop in the county. */
export const DESIGNATION_PCT = 30;
/** Totals by kind (quantity and dollars), crops by name with their weighted loss, and whether one reaches 30%. */
export function damageTotals(recs = []) {
  const R = recs.filter(live), by = {}, crops = {};
  let dollars = 0;
  for (const r of R) {
    const k = r.kind in DAMAGE_KINDS ? r.kind : 'other';
    by[k] = by[k] || { qty: 0, dollars: 0, n: 0 };
    by[k].qty += +r.qty || 0; by[k].dollars += +r.dollars || 0; by[k].n++;
    dollars += +r.dollars || 0;
    if (k === 'crop' && r.crop) {
      const c = crops[r.crop.trim().toLowerCase()] ||= { name: r.crop.trim(), acres: 0, lostAcres: 0 };
      c.acres += +r.qty || 0; c.lostAcres += (+r.qty || 0) * Math.min(100, Math.max(0, +r.pct || 0)) / 100;
    }
  }
  const cropList = Object.values(crops).map(c => ({ ...c, pct: c.acres ? Math.round(c.lostAcres / c.acres * 100) : 0 })).sort((a, b) => b.pct - a.pct);
  return { by, dollars, crops: cropList, designation: cropList.filter(c => c.pct >= DESIGNATION_PCT) };
}

// ── food, disease and resources ────────────────────────────────────────
export const ACTION_KINDS = {
  dsnap: { label: 'D-SNAP (disaster food benefits)', icon: '🧾' },
  food: { label: 'Commodity food distribution', icon: '🥫' },
  disease: { label: 'Animal or plant disease', icon: '🦠' },
  quarantine: { label: 'Quarantine or movement control', icon: '🚧' },
  feedcontam: { label: 'Food or feed contamination', icon: '⚠️' },
  resource: { label: 'Natural, cultural or historic resource damaged', icon: '🏞' },
};
export const DISEASE_STATUS = {
  suspected: { label: 'Suspected', color: '#ff9f1c', level: 3 },
  confirmed: { label: 'Confirmed', color: '#ff3b5c', level: 4 },
  ruledout: { label: 'Ruled out', color: '#2ee6a6', level: 0 },
};
export const actOpen = (a) => live(a) && !a.closedAt;
export const diseaseLive = (a) => actOpen(a) && ['disease', 'quarantine'].includes(a.kind) && a.dstatus !== 'ruledout';

// ── status text ────────────────────────────────────────────────────────
const fmt$ = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
export function statusText({ incident, sites = [], intakes = [], calls = [], damage = [], actions = [], now = Date.now() }) {
  const L = [];
  L.push(`Agriculture and Natural Resources (ESF 11) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const S = sites.filter(s => live(s) && s.status !== 'closed');
  const pet = S.filter(s => s.kind === 'pet'), stock = S.filter(s => s.kind === 'livestock');
  if (pet.length) L.push(`Pet shelters: ${pet.map(s => { const c = petCounts(s.id, intakes), f = fill(s, intakes); return `${s.name}${s.colocated ? ` (with ${s.colocated})` : ''} ${c.total}${f.cap ? ` of ${f.cap}` : ''} animals${s.status === 'full' ? ', FULL' : ''}`; }).join('; ')}.`);
  const rec = intakes.filter(x => live(x) && x.status === 'reclaimed').length;
  if (pet.length || rec) L.push(`Animals reclaimed by owners so far: ${rec}.`);
  if (stock.length) L.push(`Livestock sites: ${stock.map(s => { const c = stockCounts(s), f = fill(s); return `${s.name} ${c.total}${f.cap ? ` of ${f.cap}` : ''} head${c.total ? ` (${Object.entries(c.by).filter(([, n]) => n).map(([k, n]) => `${n} ${STOCK[k].toLowerCase()}`).join(', ')})` : ''}`; }).join('; ')}.`);
  const C = calls.filter(callOpen);
  L.push(`Animal calls: ${C.filter(c => c.status === 'new').length} waiting, ${C.filter(c => c.status === 'assigned').length} assigned, ${calls.filter(c => live(c) && c.status === 'resolved').length} resolved.`);
  const D = damageTotals(damage);
  if (damage.filter(live).length) {
    L.push(`Agricultural damage reported: ${Object.entries(D.by).map(([k, v]) => `${v.qty.toLocaleString('en-US')} ${DAMAGE_KINDS[k].unit || ''} ${DAMAGE_KINDS[k].label.toLowerCase()}`.replace(/\s+/g, ' ')).join(', ')}; ${fmt$(D.dollars)} estimated.`);
    if (D.designation.length) L.push(`Crop losses at or above ${DESIGNATION_PCT}% (may support a USDA Secretarial disaster designation): ${D.designation.map(c => `${c.name} ${c.pct}%`).join(', ')}.`);
  }
  const dz = actions.filter(diseaseLive);
  if (dz.length) L.push(`Animal or plant disease: ${dz.map(a => `${a.title || ACTION_KINDS[a.kind].label} (${DISEASE_STATUS[a.dstatus]?.label.toLowerCase() || 'reported'}${a.premises ? `, ${a.premises} premises` : ''})`).join('; ')}.`);
  const fo = actions.filter(a => actOpen(a) && ['dsnap', 'food'].includes(a.kind));
  if (fo.length) L.push(`Food assistance: ${fo.map(a => `${a.title || ACTION_KINDS[a.kind].label}${a.where ? ` at ${a.where}` : ''}`).join('; ')}.`);
  const rs = actions.filter(a => actOpen(a) && a.kind === 'resource');
  if (rs.length) L.push(`Natural and cultural resources damaged: ${rs.map(a => a.title || a.where || 'resource').join('; ')}.`);
  return L.join('\n');
}
