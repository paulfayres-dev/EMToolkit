// The facilities register: one list of facilities for the whole toolkit (schools,
// hospitals, shelters, utilities...), each of which can be flagged as critical
// infrastructure with a CISA sector and the FEMA Community Lifeline it supports.
// This device keeps a copy in localStorage ('plumescope:facilities'); when the
// user is signed in, syncFacilities() shares it with the agency on the server
// (public.facilities) and the device copy stays as the offline fallback.
// STEAR registrants are personal information: they are never sent to the server.
// Also here: import (CSV / GeoJSON / KML / OpenStreetMap) and the impact
// assessment against threat zones, the wind-shift band and ERG overlay areas.
// Pure parts are testable in Node; cloud.js is imported lazily.
import { makeLocalFrame, bearing, haversine } from './geo.js';
import * as R from './rolelib.js';

// osm: Overpass selectors [key, value-regex]; on: fetched from OSM by default.
export const FAC_CATS = {
  school:     { label: 'School (K-12)',             icon: '🏫', color: '#4cc9f0', osm: [['amenity', 'school']], on: true },
  childcare:  { label: 'Childcare / pre-school',    icon: '🧸', color: '#7bdff2', osm: [['amenity', 'kindergarten|childcare']], on: true },
  college:    { label: 'College / university',      icon: '🎓', color: '#5fa8d3', osm: [['amenity', 'college|university']], on: true },
  hospital:   { label: 'Hospital',                  icon: '🏥', color: '#ff5d8f', osm: [['amenity', 'hospital']], on: true },
  clinic:     { label: 'Clinic / urgent care',      icon: '⚕️', color: '#ff8fab', osm: [['amenity', 'clinic']], on: false },
  nursing:    { label: 'Nursing home / assisted living', icon: '🛏️', color: '#f4a3c0', osm: [['amenity', 'nursing_home'], ['social_facility', 'nursing_home|assisted_living']], on: true },
  fire:       { label: 'Fire station',              icon: '🚒', color: '#ff3b30', osm: [['amenity', 'fire_station']], on: true },
  police:     { label: 'Police / sheriff',          icon: '🚓', color: '#3a86ff', osm: [['amenity', 'police']], on: true },
  ems:        { label: 'EMS / ambulance station',   icon: '🚑', color: '#ff6b6b', osm: [['emergency', 'ambulance_station']], on: true },
  eoc:        { label: 'Government / EOC / 911',    icon: '🏛️', color: '#c0a6ff', osm: [['amenity', 'townhall|courthouse']], on: true },
  shelter:    { label: 'Shelter / evacuation point', icon: '⛺', color: '#80ffdb', osm: [['social_facility', 'shelter'], ['emergency', 'assembly_point'], ['amenity', 'shelter_emergency']], on: true, refuge: true },
  steer:      { label: 'STEAR registrant (access & functional needs)', icon: '♿', color: '#ffafcc', osm: [], on: false, sensitive: true },
  water:      { label: 'Water treatment / supply',  icon: '💧', color: '#00b4d8', osm: [['man_made', 'water_works']], on: true },
  wastewater: { label: 'Wastewater treatment',      icon: '♻️', color: '#90be6d', osm: [['man_made', 'wastewater_plant']], on: true },
  power:      { label: 'Power plant / substation',  icon: '⚡', color: '#ffd60a', osm: [['power', 'plant|substation']], on: true },
  fuel:       { label: 'Fuel / gas / pipeline facility', icon: '🛢️', color: '#f8961e', osm: [['industrial', 'oil|gas|fuel|refinery'], ['man_made', 'gasometer']], on: false },
  telecom:    { label: 'Telecom / communications',  icon: '📡', color: '#b8c0ff', osm: [['telecom', 'exchange|data_center'], ['man_made', 'telephone_office']], on: false },
  transport:  { label: 'Airport / rail / transit',  icon: '✈️', color: '#adb5bd', osm: [['aeroway', 'aerodrome'], ['railway', 'station']], on: false },
  assembly:   { label: 'Stadium / assembly / worship', icon: '🏟️', color: '#e5989b', osm: [['leisure', 'stadium'], ['amenity', 'place_of_worship']], on: false },
  prison:     { label: 'Jail / detention',          icon: '🔒', color: '#8d99ae', osm: [['amenity', 'prison']], on: false },
  industrial: { label: 'Industrial / chemical site', icon: '🏭', color: '#d4a373', osm: [['man_made', 'works']], on: false },
  other:      { label: 'Other',                     icon: '📍', color: '#e6edf5', osm: [], on: false },
};
export const catOf = (k) => FAC_CATS[k] || FAC_CATS.other;

// Keyword classifier for imported rows (type column first, then name). Order matters.
const CLASSIFY = [
  ['steer', /\bstear\b|\bsteer\b|functional needs|\bafn\b|medical needs|special needs|registrant|oxygen dependent|dialysis patient|mobility impaired/i],
  ['shelter', /shelter|evacuation (cent|point|site)|reception cent|assembly point|warming cent|cooling cent|red cross/i],
  ['wastewater', /waste ?water|sewage|sewer|wwtp|water reclamation/i],
  ['water', /water (treatment|plant|works|supply|purification|tower|well)|waterworks|drinking water|\bwtp\b|pump(ing)? station|reservoir/i],
  ['childcare', /day ?care|child ?care|pre-?school|pre-?k\b|kindergarten|nursery|early (learning|childhood)|head start/i],
  ['college', /college|university|campus/i],
  ['school', /school|elementary|middle|high\b|junior high|academy|\bisd\b|k-12|primary|secondary|education/i],
  ['nursing', /nursing|assisted living|senior (living|care)|care (home|center)|retirement|long[- ]term care|memory care|rehabilitation/i],
  ['hospital', /hospital|medical center|emergency room|trauma/i],
  ['clinic', /clinic|urgent care|health (center|centre)|medical (office|clinic)|dialysis/i],
  ['ems', /\bems\b|ambulance|emergency medical/i],
  ['fire', /fire|\bvfd\b|\bfd\b/i],
  ['police', /police|sheriff|constable|law enforcement|trooper|\bpd\b|marshal/i],
  ['eoc', /emergency operations|\beoc\b|911|dispatch|psap|city hall|town hall|courthouse|county (court|admin)|government|municipal/i],
  ['power', /power (plant|station)|generating|substation|electric|energy cent|solar farm|wind farm|\butility\b|transmission/i],
  ['fuel', /fuel|refinery|tank farm|pipeline|gas plant|compressor|terminal|propane|lng|petroleum|oil/i],
  ['telecom', /telecom|communications?|cell (site|tower)|radio|data cent/i],
  ['transport', /airport|airfield|rail|station|transit|\bport\b|harbou?r|bus depot/i],
  ['prison', /jail|prison|detention|correctional/i],
  ['assembly', /stadium|arena|church|mosque|temple|synagogue|worship|convention|theat(er|re)|mall|fairground/i],
  ['industrial', /plant|factory|industrial|chemical|manufactur|warehouse/i],
];
export function classify(...texts) {
  for (const t of texts) {
    if (!t) continue;
    const s = String(t).trim().toLowerCase();
    if (FAC_CATS[s]) return s;
    for (const [k, re] of CLASSIFY) if (re.test(s)) return k;
  }
  return null;
}

// ───────────────────────── critical infrastructure ─────────────────────────
/** CISA's 16 critical infrastructure sectors. */
export const CI_SECTORS = [
  { id: 'chemical', label: 'Chemical' },
  { id: 'commercial', label: 'Commercial Facilities' },
  { id: 'comms', label: 'Communications' },
  { id: 'manufacturing', label: 'Critical Manufacturing' },
  { id: 'dams', label: 'Dams' },
  { id: 'defense', label: 'Defense Industrial Base' },
  { id: 'emergency', label: 'Emergency Services' },
  { id: 'energy', label: 'Energy' },
  { id: 'financial', label: 'Financial Services' },
  { id: 'food', label: 'Food and Agriculture' },
  { id: 'government', label: 'Government Services and Facilities' },
  { id: 'health', label: 'Healthcare and Public Health' },
  { id: 'it', label: 'Information Technology' },
  { id: 'nuclear', label: 'Nuclear Reactors, Materials, and Waste' },
  { id: 'transport', label: 'Transportation Systems' },
  { id: 'water', label: 'Water and Wastewater Systems' },
];
/** FEMA Community Lifelines (v2.1). Ids match the server's check constraint. */
export const LIFELINES = [
  { id: 'safety', label: 'Safety and Security', short: 'Safety', color: '#3a86ff' },
  { id: 'food', label: 'Food, Hydration, Shelter', short: 'Food, water, shelter', color: '#80ffdb' },
  { id: 'health', label: 'Health and Medical', short: 'Health', color: '#ff5d8f' },
  { id: 'energy', label: 'Energy', short: 'Energy', color: '#ffd60a' },
  { id: 'comms', label: 'Communications', short: 'Comms', color: '#b8c0ff' },
  { id: 'transport', label: 'Transportation', short: 'Transport', color: '#adb5bd' },
  { id: 'hazmat', label: 'Hazardous Materials', short: 'Hazmat', color: '#f8961e' },
  { id: 'water', label: 'Water Systems', short: 'Water', color: '#00b4d8' },
];
const SECTOR_BY = new Map(CI_SECTORS.map(x => [x.id, x])), LIFE_BY = new Map(LIFELINES.map(x => [x.id, x]));
export const sectorLabel = (id) => SECTOR_BY.get(id)?.label || '';
export const lifelineLabel = (id) => LIFE_BY.get(id)?.label || '';
export const lifelineOf = (id) => LIFE_BY.get(id) || null;
const loose = (v) => String(v ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, ' ').trim();
/** A lifeline id from an id or a label ("Health and Medical", "health"). '' when unknown. */
export function lifelineId(v) {
  const t = loose(v); if (!t) return '';
  if (LIFE_BY.has(t)) return t;
  const x = LIFELINES.find(l => loose(l.label) === t || loose(l.short) === t) || LIFELINES.find(l => t.startsWith(loose(l.label).split(' ')[0]));
  return x ? x.id : '';
}
/** A CISA sector id from an id or a label. '' when unknown. */
export function sectorId(v) {
  const t = loose(v); if (!t) return '';
  if (SECTOR_BY.has(t)) return t;
  if (t === 'government facilities') return 'government';
  const x = CI_SECTORS.find(c => loose(c.label) === t) || CI_SECTORS.find(c => loose(c.label).startsWith(t) || t.startsWith(loose(c.label).split(' ')[0]));
  return x ? x.id : '';
}

// Suggested values for a new facility of each category; the user can change them.
// Schools and colleges sit in Government Services and Facilities (its Education Facilities subsector).
const CAT_DEFAULTS = {
  school:     { critical: true,  ciSector: 'government', lifeline: 'safety' },
  childcare:  { critical: true,  ciSector: 'commercial', lifeline: 'safety' },
  college:    { critical: false, ciSector: 'government', lifeline: 'safety' },
  hospital:   { critical: true,  ciSector: 'health', lifeline: 'health' },
  clinic:     { critical: false, ciSector: 'health', lifeline: 'health' },
  nursing:    { critical: true,  ciSector: 'health', lifeline: 'health' },
  fire:       { critical: true,  ciSector: 'emergency', lifeline: 'safety' },
  police:     { critical: true,  ciSector: 'emergency', lifeline: 'safety' },
  ems:        { critical: true,  ciSector: 'emergency', lifeline: 'safety' },
  eoc:        { critical: true,  ciSector: 'emergency', lifeline: 'safety' },
  shelter:    { critical: true,  ciSector: 'commercial', lifeline: 'food' },
  steer:      { critical: false, ciSector: '', lifeline: '' },
  water:      { critical: true,  ciSector: 'water', lifeline: 'water' },
  wastewater: { critical: true,  ciSector: 'water', lifeline: 'water' },
  power:      { critical: true,  ciSector: 'energy', lifeline: 'energy' },
  fuel:       { critical: true,  ciSector: 'energy', lifeline: 'energy' },
  telecom:    { critical: true,  ciSector: 'comms', lifeline: 'comms' },
  transport:  { critical: true,  ciSector: 'transport', lifeline: 'transport' },
  assembly:   { critical: false, ciSector: 'commercial', lifeline: '' },
  prison:     { critical: false, ciSector: 'government', lifeline: 'safety' },
  industrial: { critical: false, ciSector: 'chemical', lifeline: 'hazmat' },
  other:      { critical: false, ciSector: '', lifeline: '' },
};
/** The suggested critical flag, CISA sector and lifeline for a category. */
export function facilityDefaults(cat) { return { ...(CAT_DEFAULTS[cat] || CAT_DEFAULTS.other) }; }
/** Fill critical / ciSector / lifeline from the category when the record has none of them yet. */
export function withDefaults(f) {
  if (!f || f.critical !== undefined || f.ciSector !== undefined || f.lifeline !== undefined) return f;
  return Object.assign(f, facilityDefaults(f.cat));
}

// ───────────────────────── storage (this device's copy) ─────────────────────────
const KEY = 'plumescope:facilities';
const GONE_KEY = 'plumescope:facilities.deleted';   // tombstones, so a deletion reaches the server
const OWNER_KEY = 'plumescope:facilities.agency';   // the agency this device's list is shared with
const SYNC_KEY = 'plumescope:facilities.sync';      // last sync state (not backed up)
export const FACILITY_KEYS = { list: KEY, deleted: GONE_KEY, sync: SYNC_KEY };
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const readJSON = (k, d) => { try { const v = JSON.parse(ls()?.getItem(k) ?? 'null'); return v ?? d; } catch { return d; } };
const nowISO = () => new Date().toISOString();
/** Fields that make up a facility (everything but id, sync and time stamps). */
export const FAC_FIELDS = ['name', 'cat', 'lat', 'lon', 'addr', 'critical', 'ciSector', 'lifeline', 'pop', 'capacity', 'afn', 'pets', 'contact', 'notes', 'src'];
const content = (f) => JSON.stringify(FAC_FIELDS.map(k => f[k] ?? null));

/** This device's facilities (live ones). Older records get the category defaults once. */
export function loadFacilities() {
  const v = readJSON(KEY, []);
  const list = Array.isArray(v) ? v.filter(f => f && typeof f === 'object' && !f.deletedAt) : [];
  let mig = false;
  for (const f of list) if (f.critical === undefined && f.ciSector === undefined && f.lifeline === undefined) { withDefaults(f); mig = true; }
  if (mig) { try { ls()?.setItem(KEY, JSON.stringify(list)); } catch { /* storage full */ } }
  return list;
}
/** Tombstones of facilities deleted on this device: [{id, cloudId, deletedAt, name}]. */
export function loadDeleted() { const v = readJSON(GONE_KEY, []); return Array.isArray(v) ? v : []; }

/**
 * Save the whole list. Records that changed get a new updatedAt; records that are
 * no longer in the list are remembered as deleted (so the deletion is shared too).
 * Returns false when the browser storage is full.
 */
export function saveFacilities(list, { quiet = false } = {}) {
  const prev = new Map(loadFacilities().map(f => [f.id, f]));
  const t = nowISO();
  for (const f of list) {
    const was = prev.get(f.id);
    if (!was) { f.createdAt = f.createdAt || t; if (!f.cloudId || !f.updatedAt) f.updatedAt = t; }
    else if (content(was) !== content(f)) f.updatedAt = t;
    else if (!f.updatedAt && was.updatedAt) f.updatedAt = was.updatedAt;
    prev.delete(f.id);
  }
  const gone = loadDeleted();
  for (const f of prev.values()) if (!isSensitive(f)) gone.push({ id: f.id, cloudId: f.cloudId || null, deletedAt: t, name: f.name, cat: f.cat, lat: f.lat, lon: f.lon });
  try {
    ls()?.setItem(KEY, JSON.stringify(list));
    if (prev.size) ls()?.setItem(GONE_KEY, JSON.stringify(gone.slice(-2000)));
  } catch { return false; }
  emitFacilities();
  if (!quiet) syncSoon();
  return true;
}
let seq = 0;
export const newId = (p = 'u') => `${p}:${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** One facility by its id, or null. */
export function facilityById(id) { return id ? loadFacilities().find(f => f.id === id) || null : null; }
/** Add one facility to the register (category defaults filled in). Returns the saved record. */
export function addFacility(rec) {
  const list = loadFacilities();
  const f = withDefaults({ id: newId(), src: 'added by hand', ...rec });
  if (!f.name || !String(f.name).trim()) f.name = `${catOf(f.cat).label} (unnamed)`;
  list.push(f);
  if (!saveFacilities(list)) throw new Error('This browser is out of storage space. Export the facility list to keep it.');
  return f;
}
/** Change fields of one facility. Returns the saved record, or null when not found. */
export function updateFacility(id, patch) {
  const list = loadFacilities(), f = list.find(x => x.id === id);
  if (!f) return null;
  Object.assign(f, patch);
  if (!saveFacilities(list)) throw new Error('This browser is out of storage space.');
  return f;
}
/** Remove one facility (shared deletions are soft: the server keeps a dated tombstone). */
export function deleteFacility(id) { const list = loadFacilities(); const n = list.filter(f => f.id !== id); if (n.length !== list.length) saveFacilities(n); }

/** The register facility a page record points to (facilityId, or the older libId / fromLib links). */
export function linkedFacility(rec, list) {
  const id = rec?.facilityId || rec?.libId || rec?.fromLib;
  if (!id) return null;
  return (list || loadFacilities()).find(f => f.id === id) || null;
}
/** A page record with name, address and location taken from the register when it is linked. */
export function withRegister(rec, list, { name = true } = {}) {
  const f = linkedFacility(rec, list);
  if (!f) return rec;
  return { ...rec, facilityId: f.id, ...(name ? { name: f.name } : {}), addr: f.addr || rec.addr || '', lat: f.lat, lon: f.lon, critical: !!f.critical, lifeline: f.lifeline || '' };
}

const subs = new Set();
function emitFacilities() { for (const cb of subs) { try { cb(); } catch (e) { console.error(e); } } }
let storageHooked = false;
/** Call cb whenever the register changes (this tab, another tab, or a sync). Returns an unsubscribe function. */
export function onFacilities(cb) {
  subs.add(cb);
  if (!storageHooked && typeof window !== 'undefined') {
    storageHooked = true;
    window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === SYNC_KEY) emitFacilities(); });
  }
  return () => subs.delete(cb);
}

/** Add items to the list, skipping any with the same id or (same name within ~25 m). Returns count added. */
export function mergeFacilities(list, items) {
  const ids = new Set(list.map(f => f.id));
  let n = 0;
  for (const f of items) {
    if (!(Number.isFinite(f.lat) && Number.isFinite(f.lon)) || Math.abs(f.lat) > 90 || Math.abs(f.lon) > 180) continue;
    if (ids.has(f.id)) continue;
    const dup = list.some(g => g.name && g.name === f.name && Math.abs(g.lat - f.lat) < 0.00025 && Math.abs(g.lon - f.lon) < 0.0003);
    if (dup) continue;
    withDefaults(f);
    list.push(f); ids.add(f.id); n++;
  }
  return n;
}

// ───────────────────────── sharing with the agency (pure parts) ─────────────────────────
export const isSensitive = (f) => !!catOf(f?.cat).sensitive || f?.cat === 'steer';
const MATCH_FT = 100;
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Same facility: same name (ignoring case and punctuation) within about 100 ft. */
export function sameFacility(a, b) {
  if (!a || !b || !normName(a.name) || normName(a.name) !== normName(b.name)) return false;
  if (![a.lat, a.lon, b.lat, b.lon].every(v => Number.isFinite(+v))) return false;
  return haversine(+a.lat, +a.lon, +b.lat, +b.lon) * 3.28084 <= MATCH_FT;
}
const clip = (v, n) => String(v ?? '').slice(0, n);
/** Device record to a server row (never call for STEAR). */
export function toServerRow(f, agencyId) {
  if (isSensitive(f)) throw new Error('STEAR registrants are never shared.');
  const pop = Number.isFinite(+f.pop) && +f.pop > 0 ? Math.round(+f.pop) : null;
  const cap = {};
  for (const k of ['beds', 'shelterSpaces', 'fuelDays']) if (Number.isFinite(+f.capacity?.[k]) && f.capacity?.[k] !== '' && f.capacity?.[k] != null) cap[k] = +f.capacity[k];
  if (f.capacity?.generator != null) cap.generator = !!f.capacity.generator;
  return {
    agency_id: agencyId, local_id: clip(f.id, 200), name: clip(String(f.name || '').trim() || `${catOf(f.cat).label} (unnamed)`, 200), cat: FAC_CATS[f.cat] ? f.cat : 'other',
    lat: +f.lat, lon: +f.lon, addr: clip(f.addr, 300), critical: !!f.critical, ci_sector: SECTOR_BY.has(f.ciSector) ? f.ciSector : '',
    lifeline: LIFE_BY.has(f.lifeline) ? f.lifeline : '', pop, capacity: cap, afn: !!f.afn, pets: !!f.pets,
    contact: clip(f.contact, 300), notes: clip(f.notes, 2000), src: clip(f.src, 60),
  };
}
/** Server row to a device record. */
export function fromServerRow(r, id) {
  const u = (v) => (v === '' || v == null ? undefined : v);
  const cap = r.capacity && typeof r.capacity === 'object' && Object.keys(r.capacity).length ? { ...r.capacity } : undefined;
  return {
    id: id || r.local_id || `c:${r.id}`, cloudId: r.id, name: r.name, cat: r.cat || 'other', lat: +r.lat, lon: +r.lon, addr: u(r.addr),
    critical: !!r.critical, ciSector: r.ci_sector || '', lifeline: r.lifeline || '', pop: r.pop == null ? undefined : +r.pop, capacity: cap,
    afn: r.afn || undefined, pets: r.pets || undefined, contact: u(r.contact), notes: u(r.notes), src: u(r.src),
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
const later = (a, b) => String(a || '') > String(b || '');

/**
 * Work out a sync. device: live device records; gone: device tombstones; server: the agency's
 * rows including soft-deleted ones. Newest updatedAt wins. STEAR never leaves the device.
 * Returns { device, gone, inserts: [record], updates: [{cloudId, record, restore}], deletes: [{cloudId, at}], localOnly, pulled }.
 */
export function planSync({ device = [], gone = [], server = [], canEdit = false }) {
  const byCloud = new Map(server.map(r => [r.id, r]));
  const byLocal = new Map(server.filter(r => r.local_id && !r.deleted_at).map(r => [r.local_id, r]));
  const used = new Set();
  const out = [], inserts = [], updates = [], deletes = [], nextGone = [];
  let localOnly = 0, pulled = 0;
  for (const d of device) {
    if (isSensitive(d)) { out.push(d); continue; }
    let r = (d.cloudId && byCloud.get(d.cloudId)) || byLocal.get(d.id) || null;
    if (r && used.has(r.id)) r = null;
    if (!r) r = server.find(x => !x.deleted_at && !used.has(x.id) && sameFacility(d, x)) || null;
    if (!r) {
      out.push(d);
      if (canEdit) inserts.push(d); else localOnly++;
      continue;
    }
    used.add(r.id);
    if (r.deleted_at) {
      if (later(d.updatedAt, r.deleted_at) && canEdit) { const rec = { ...d, cloudId: r.id }; out.push(rec); updates.push({ cloudId: r.id, record: rec, restore: true }); }
      else if (later(d.updatedAt, r.deleted_at)) { out.push(d); localOnly++; }
      else { nextGone.push({ id: d.id, cloudId: r.id, deletedAt: r.deleted_at, name: d.name, cat: d.cat, synced: true }); pulled++; }
      continue;
    }
    if (later(d.updatedAt, r.updated_at)) {
      const rec = { ...d, cloudId: r.id };
      out.push(rec);
      if (canEdit) updates.push({ cloudId: r.id, record: rec }); else localOnly++;
    } else {
      const rec = fromServerRow(r, d.id);
      if (content(rec) !== content(d)) pulled++;
      out.push(rec);
    }
  }
  const ids = new Set(out.map(f => f.id));
  for (const g of gone) {
    const r = (g.cloudId && byCloud.get(g.cloudId)) || byLocal.get(g.id) || (!g.cloudId && server.find(x => !x.deleted_at && !used.has(x.id) && sameFacility(g, x))) || null;
    if (!r || used.has(r.id)) { if (!r && !g.cloudId) continue; nextGone.push(g); continue; }
    used.add(r.id);
    if (r.deleted_at) { nextGone.push({ ...g, cloudId: r.id, synced: true }); continue; }
    if (later(g.deletedAt, r.updated_at)) {
      if (canEdit) { deletes.push({ cloudId: r.id, at: g.deletedAt }); nextGone.push({ ...g, cloudId: r.id, synced: true }); }
      else nextGone.push(g);
    } else if (!ids.has(g.id)) { out.push(fromServerRow(r, g.id)); ids.add(g.id); pulled++; }
  }
  for (const r of server) {
    if (used.has(r.id) || r.deleted_at) continue;
    let id = r.local_id || `c:${r.id}`;
    if (ids.has(id)) id = `c:${r.id}`;
    if (ids.has(id)) continue;
    out.push(fromServerRow(r, id)); ids.add(id); pulled++;
  }
  return { device: out, gone: nextGone, inserts, updates, deletes, localOnly, pulled };
}

// ───────────────────────── sharing with the agency (browser) ─────────────────────────
/** The last sync state: {mode: 'shared'|'device', reason, agencyName, role, canEdit, at, error, localOnly, steer}. */
export function syncState() { return readJSON(SYNC_KEY, null) || { mode: 'device', reason: 'never' }; }
function setSyncState(st) { try { ls()?.setItem(SYNC_KEY, JSON.stringify({ ...st, checkedAt: nowISO() })); } catch { /* none */ } emitFacilities(); }
/** One plain sentence about where the register lives now. */
export function syncText(st = syncState()) {
  const hm = (t) => { const d = new Date(t); return Number.isFinite(+d) ? d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''; };
  if (st.mode === 'shared') return `Shared with ${st.agencyName || 'your agency'}, last synced ${hm(st.at)}${st.canEdit ? '' : ' (you can view, not change, the shared list)'}.`;
  if (st.reason === 'error') return `This device only: cannot reach the shared server (${st.error || 'offline'}). Changes are kept here and shared at the next sync.`;
  if (st.reason === 'noagency') return 'This device only: you are signed in but not active in an agency yet.';
  if (st.reason === 'otheragency') return `Sync paused: this device's list is shared with a different agency than ${st.agencyName || 'the one you are using now'}. Nothing was sent.`;
  return 'This device only: sign in to share.';
}
/**
 * Make this device's list belong to another agency: keeps STEAR registrants (device only),
 * drops the rest and the deletion markers, so the next sync pulls the new agency's register.
 * Export a CSV first if the device holds facilities the old agency does not have.
 */
export function adoptAgency(agencyId) {
  const keep = loadFacilities().filter(isSensitive);
  try { ls()?.setItem(KEY, JSON.stringify(keep)); ls()?.setItem(GONE_KEY, '[]'); ls()?.setItem(OWNER_KEY, agencyId); } catch { return false; }
  setSyncState({ mode: 'device', reason: 'never' });
  return true;
}
/** True when this browser holds a sign-in for the shared server (no network call). */
export function hasSignIn() {
  const s = ls(); if (!s) return false;
  try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (/^sb-.+-auth-token$/.test(k || '') && s.getItem(k)) return true; } } catch { /* none */ }
  return false;
}
async function ensureSupabase() {
  if (globalThis.supabase?.createClient) return;
  if (typeof document === 'undefined') throw new Error('No sign-in library here.');
  await new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = new URL('../vendor/supabase.js', import.meta.url).href;
    sc.onload = res; sc.onerror = () => rej(new Error('The sign-in library did not load.'));
    document.head.appendChild(sc);
  });
}
let running = null, soonT = 0;
/** Share soon after a change, when signed in. */
export function syncSoon(ms = 2500) {
  if (typeof window === 'undefined' || !hasSignIn()) return;
  clearTimeout(soonT); soonT = setTimeout(() => { syncFacilities().catch(() => {}); }, ms);
}
/** Sync on page load when signed in and the last sync is more than a few minutes old. */
export function autoSync(maxAgeMin = 5) {
  if (typeof window === 'undefined') return;
  if (!hasSignIn()) { const st = syncState(); if (st.mode === 'shared' || st.reason !== 'signedout') setSyncState({ ...st, mode: 'device', reason: 'signedout' }); return; }
  const st = syncState();
  if (st.mode === 'shared' && Date.now() - Date.parse(st.at || 0) < maxAgeMin * 60000) return;
  syncFacilities().catch(() => {});
}

/**
 * Sync this device's register with the agency's shared list. Never throws: returns the new
 * sync state. Signed out or offline, the register stays on this device and says so.
 */
export async function syncFacilities() {
  if (running) return running;
  running = (async () => {
    const prev = syncState();
    const steer = loadFacilities().filter(isSensitive).length;
    let C;
    try {
      if (!hasSignIn()) { const st = { mode: 'device', reason: 'signedout', at: prev.at || null, steer }; setSyncState(st); return st; }
      await ensureSupabase();
      C = await import('./cloud.js');
      const u = await C.user();
      if (!u) { const st = { mode: 'device', reason: 'signedout', at: prev.at || null, steer }; setSyncState(st); return st; }
      const cur = C.pickAgency(await C.myAgencies());
      if (!cur) { const st = { mode: 'device', reason: 'noagency', at: prev.at || null, steer, email: u.email }; setSyncState(st); return st; }
      const aid = cur.agency_id, canEdit = R.canEdit(cur, 'facilities');
      // A device list belongs to one agency. If the person has switched agencies, pause rather
      // than push one agency's facilities into another's register.
      const owner = ls()?.getItem(OWNER_KEY) || '';
      if (owner && owner !== aid) { const st = { mode: 'device', reason: 'otheragency', agencyId: aid, agencyName: cur.agency?.name || '', at: prev.at || null, steer, email: u.email }; setSyncState(st); return st; }
      if (!owner) { try { ls()?.setItem(OWNER_KEY, aid); } catch { /* storage full */ } }
      const server = [];
      for (let from = 0; ; from += 1000) {
        const page = await C.select('facilities', q => q.eq('agency_id', aid).order('id').range(from, from + 999));
        server.push(...page);
        if (page.length < 1000) break;
      }
      // Rows another agency's sync left on this device stay; their cloud ids just do not match here.
      const plan = planSync({ device: loadFacilities(), gone: loadDeleted(), server, canEdit });
      const errors = [];
      const list = plan.device, byId = new Map(list.map(f => [f.id, f]));
      // inserts in batches; a failing batch is retried row by row
      for (let i = 0; i < plan.inserts.length; i += 200) {
        const chunk = plan.inserts.slice(i, i + 200);
        const rows = chunk.map(f => toServerRow(f, aid));
        let got = null;
        try { const { data, error } = await C.db().from('facilities').insert(rows).select(); if (error) throw error; got = data || []; } catch { got = null; }
        if (!got) { got = []; for (const r of rows) { try { got.push(await C.insert('facilities', r)); } catch (e) { errors.push(e.message || String(e)); } } }
        for (const r of got) { const f = byId.get(r.local_id); if (f) { f.cloudId = r.id; f.updatedAt = r.updated_at; } }
      }
      for (const up of plan.updates) {
        const row = toServerRow(up.record, aid); delete row.local_id; delete row.agency_id;
        if (up.restore) row.deleted_at = null;
        try { const r = await C.update('facilities', { id: up.cloudId }, row); const f = byId.get(up.record.id); if (f) f.updatedAt = r.updated_at; } catch (e) { errors.push(e.message || String(e)); }
      }
      for (const dl of plan.deletes) { try { await C.update('facilities', { id: dl.cloudId }, { deleted_at: dl.at }); } catch (e) { errors.push(e.message || String(e)); } }
      try { ls()?.setItem(KEY, JSON.stringify(list)); ls()?.setItem(GONE_KEY, JSON.stringify(plan.gone.slice(-2000))); } catch { /* storage full */ }
      const st = { mode: 'shared', agencyId: aid, agencyName: cur.agency?.name || '', role: cur.role, canEdit, at: nowISO(), steer: list.filter(isSensitive).length,
        localOnly: plan.localOnly + errors.length, pulled: plan.pulled, pushed: plan.inserts.length + plan.updates.length + plan.deletes.length - errors.length, error: errors[0] || '' };
      setSyncState(st);
      return st;
    } catch (e) {
      const st = { mode: 'device', reason: 'error', error: e?.message || String(e), at: prev.at || null, steer };
      setSyncState(st);
      return st;
    }
  })();
  try { return await running; } finally { running = null; }
}

// ───────────────────────── import ─────────────────────────
const F_LAT = /^(lat|latitude|y|point_y|lat_dd|ycoord|y_coord)$/i;
const F_LON = /^(lon|lng|long|longitude|x|point_x|lon_dd|long_dd|xcoord|x_coord)$/i;
const F_NAME = /^(name|facility|facility_?name|site_?name|shelter_?name|title|label|school_?name|station_?name|full_?name|registrant)$/i;
const F_FIRST = /^(first_?name|first|given_?name|fname)$/i, F_LAST = /^(last_?name|last|surname|family_?name|lname)$/i;
const F_CAT = /^(category|cat|type|facility_?type|kind|class|naicsdescr|naics_?desc|subtype|use|amenity|description)$/i;
const F_ADDR = /^(address|addr|street|street_?address|location|full_?address|address_?1|address1|residence_?address)$/i;
const F_CITY = /^(city|town|municipality)$/i;
const F_POP = /^(population|enrollment|enrolment|occupants|capacity|shelter_?capacity|beds|students|pop|staff|household_?size|household|persons|people)$/i;
const F_AFN = /^(ada|afn|accessible|accessibility|functional_?needs|fnss|medical_?shelter|special_?needs)$/i, F_PETS = /^(pets?|pet_?friendly|pets_?allowed|animals)$/i;
const yes = (v) => v != null && /^(y|yes|true|1|x|si|sí)$/i.test(String(v).trim());
const F_NOTE = /^(notes?|comments?|needs|medical_?needs|functional_?needs|transportation|assistance)$/i;
const F_CONTACT = /^(contact|phone|telephone|poc|contact_?name|contact_?info|email)$/i;
const F_CRIT = /^(critical|critical_?infrastructure|is_?critical|ci)$/i, F_LIFE = /^(lifeline|community_?lifeline)$/i, F_SECTOR = /^(ci_?sector|cisa_?sector|sector|infrastructure_?sector)$/i;
const F_BEDS = /^(beds|licensed_?beds|bed_?count)$/i, F_SPACES = /^(shelter_?spaces|shelter_?capacity|spaces)$/i, F_GEN = /^(generator|has_?generator|backup_?power)$/i, F_FUEL = /^(fuel_?days|days_?of_?fuel)$/i;
const pick = (obj, re) => { for (const k of Object.keys(obj)) if (re.test(k.trim()) && obj[k] != null && obj[k] !== '') return obj[k]; return null; };

function fromProps(p, lat, lon, defaultCat, src) {
  const name = String(pick(p, F_NAME) ?? [pick(p, F_FIRST), pick(p, F_LAST)].filter(Boolean).join(' ')).trim();
  const typ = pick(p, F_CAT);
  const addr = [pick(p, F_ADDR), pick(p, F_CITY)].filter(Boolean).join(', ');
  const pop = parseFloat(String(pick(p, F_POP) ?? '').replace(/,/g, ''));
  const cat = classify(typ, name) || defaultCat || 'other';
  const f = { id: newId('i'), name: name || `${catOf(cat).label} (unnamed)`, cat, lat: +lat, lon: +lon, addr: addr || undefined,
    afn: yes(pick(p, F_AFN)) || undefined, pets: yes(pick(p, F_PETS)) || undefined,
    pop: Number.isFinite(pop) && pop > 0 ? pop : undefined, notes: pick(p, F_NOTE) ? String(pick(p, F_NOTE)) : undefined, src };
  const contact = pick(p, F_CONTACT); if (contact) f.contact = String(contact);
  // Critical infrastructure columns (as written by the register's own CSV export); else the category defaults.
  const crit = pick(p, F_CRIT), life = lifelineId(pick(p, F_LIFE)), sec = sectorId(pick(p, F_SECTOR));
  if (crit != null || life || sec) {
    const d = facilityDefaults(cat);
    f.critical = crit != null ? yes(crit) : d.critical; f.lifeline = life || (crit != null ? '' : d.lifeline); f.ciSector = sec || (crit != null ? '' : d.ciSector);
  }
  const cap = {}, num = (re) => { const v = parseFloat(String(pick(p, re) ?? '').replace(/,/g, '')); return Number.isFinite(v) && v >= 0 ? v : null; };
  if (num(F_BEDS) != null) cap.beds = num(F_BEDS);
  if (num(F_SPACES) != null) cap.shelterSpaces = num(F_SPACES);
  if (pick(p, F_GEN) != null) cap.generator = yes(pick(p, F_GEN));
  if (num(F_FUEL) != null) cap.fuelDays = num(F_FUEL);
  if (Object.keys(cap).length) f.capacity = cap;
  return withDefaults(f);
}

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t' || ch === ';' && !text.slice(0, 2000).includes(',')) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

function centroid(g) {
  const pts = [];
  const walk = (c) => { if (typeof c[0] === 'number') pts.push(c); else c.forEach(walk); };
  if (!g) return null;
  if (g.type === 'GeometryCollection') g.geometries.forEach(x => walk(x.coordinates)); else walk(g.coordinates);
  if (!pts.length) return null;
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}

/** Parse a CSV, GeoJSON or KML file into facility records. Returns {items, skipped, format}. */
export function parseFacilityFile(name, text, defaultCat) {
  const n = name.toLowerCase();
  const src = `import: ${name}`;
  const items = []; let skipped = 0;
  const t = text.trim();
  if (n.endsWith('.kml') || t.startsWith('<')) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Not valid KML/XML');
    for (const pm of doc.getElementsByTagName('Placemark')) {
      const p = { name: pm.getElementsByTagName('name')[0]?.textContent };
      const desc = pm.getElementsByTagName('description')[0]?.textContent;
      for (const d of pm.getElementsByTagName('Data')) p[d.getAttribute('name')] = d.getElementsByTagName('value')[0]?.textContent;
      for (const d of pm.getElementsByTagName('SimpleData')) p[d.getAttribute('name')] = d.textContent;
      const coordsTxt = pm.getElementsByTagName('coordinates')[0]?.textContent?.trim();
      if (!coordsTxt) { skipped++; continue; }
      const pts = coordsTxt.split(/\s+/).map(s => s.split(',').map(Number)).filter(c => c.length >= 2 && c.every(Number.isFinite));
      if (!pts.length) { skipped++; continue; }
      const lon = pts.reduce((a, c) => a + c[0], 0) / pts.length, lat = pts.reduce((a, c) => a + c[1], 0) / pts.length;
      const f = fromProps(p, lat, lon, defaultCat, src);
      if (desc && !f.notes) f.notes = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || undefined;
      if (f.cat === (defaultCat || 'other') && desc) f.cat = classify(desc) || f.cat;
      items.push(f);
    }
    return { items, skipped, format: 'KML' };
  }
  if (n.endsWith('.geojson') || n.endsWith('.json') || t.startsWith('{') || t.startsWith('[')) {
    const j = JSON.parse(text);
    if (j.app === 'PlumeScope' && j.facilities) return { items: j.facilities, skipped: 0, format: 'PlumeScope' };
    const feats = Array.isArray(j) ? j : j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [];
    for (const ft of feats) {
      const c = ft.geometry ? centroid(ft.geometry) : null;
      const p = ft.properties || ft;
      const lat = c ? c[1] : parseFloat(pick(p, F_LAT)), lon = c ? c[0] : parseFloat(pick(p, F_LON));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) { skipped++; continue; }
      items.push(fromProps(p, lat, lon, defaultCat, src));
    }
    return { items, skipped, format: 'GeoJSON' };
  }
  const rows = parseCSV(text);
  if (rows.length < 2) throw new Error('The CSV has no data rows');
  const head = rows[0].map(h => h.trim());
  const iLat = head.findIndex(h => F_LAT.test(h)), iLon = head.findIndex(h => F_LON.test(h));
  if (iLat < 0 || iLon < 0) throw new Error('No latitude/longitude columns found (expected headers such as “latitude” and “longitude”)');
  for (const r of rows.slice(1)) {
    const p = Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]));
    const lat = parseFloat(r[iLat]), lon = parseFloat(r[iLon]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { skipped++; continue; }
    items.push(fromProps(p, lat, lon, defaultCat, src));
  }
  return { items, skipped, format: 'CSV' };
}

// ───────────────────────── OpenStreetMap (Overpass) ─────────────────────────
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

/** Facilities of the chosen categories within radius R (m) of lat/lon, from OpenStreetMap. */
export async function fetchOSMFacilities(lat, lon, R, cats, { signal } = {}) {
  const sel = [];
  for (const k of cats) for (const [key, re] of catOf(k).osm) sel.push(`nwr["${key}"~"^(${re})$"](around:${Math.round(R)},${lat.toFixed(5)},${lon.toFixed(5)});`);
  if (!sel.length) return [];
  const q = `[out:json][timeout:60];(${sel.join('')});out center tags 3000;`;
  const j = await overpass(q, { signal });
  return (j.elements || []).map(el => osmToFacility(el, cats)).filter(Boolean);
}

/** Run an Overpass QL query, trying mirror servers in turn. */
export async function overpass(q, { signal } = {}) {
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (e.name === 'AbortError') throw e; lastErr = e; }
  }
  throw new Error(`OpenStreetMap query failed (${lastErr?.message || 'no response'})`);
}
function osmToFacility(el, cats) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  let cat = null;
  for (const k of cats) if (catOf(k).osm.some(([key, re]) => t[key] && new RegExp(`^(${re})$`).test(t[key]))) { cat = k; break; }
  if (!cat) return null;
  if (cat === 'power' && t.power === 'substation' && /minor_distribution|traction/.test(t.substation || '')) return null;
  const addr = [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
  const kind = t.power === 'substation' ? 'Substation' : t.power === 'plant' ? 'Power plant' : t.railway === 'station' ? 'Rail station' : t.aeroway === 'aerodrome' ? 'Airport' : null;
  const cap = parseFloat(t.capacity || t.beds || '');
  return withDefaults({ id: `osm:${el.type}/${el.id}`, name: t.name || t.operator && `${kind || catOf(cat).label}, ${t.operator}` || `${kind || catOf(cat).label} (unnamed)`, cat, lat, lon,
    addr: addr || undefined, pop: Number.isFinite(cap) && cap > 0 && cat !== 'power' ? cap : undefined, notes: kind || undefined, src: 'OpenStreetMap' });
}

// ───────────────────────── impact assessment ─────────────────────────
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const inPolys = (x, y, polys) => polys.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));

/** Wind-direction uncertainty sector drawn on the map: centre bearing (rad, toward), half-angle (rad), radius (m). */
export function uncertaintySector(result) {
  const zs = [...result.zones].sort((a, b) => a.value - b.value);
  const outer = zs[0];
  if (!outer || !(outer.reach > 0)) return null;
  const dirTo = ((result.met.windFromDeg + 180) % 360) * Math.PI / 180;
  let maxHalf = 0;
  for (const p of outer.polys) for (const [e, n] of p[0]) {
    const ang = Math.atan2(e, n) - dirTo;
    maxHalf = Math.max(maxHalf, Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))));
  }
  return { dirTo, half: Math.min(Math.PI * 0.9, result.theta * Math.PI / 180 + Math.min(maxHalf, 0.6)), R: outer.reach };
}

/**
 * Assess each facility against the current result and/or ERG overlay.
 * Returns rows sorted most-exposed first: {f, dist, brg, zone, zoneIdx, blast, band, erg, peakOut, peakIn, inZone, arrival, rank}.
 * zoneIdx 0 = highest (most severe) level. rank: lower = more severe; Infinity = not affected.
 */
export function assessFacilities(list, { result, frame, site, erg, ach = 0.5 }) {
  const origin = frame || (site ? makeLocalFrame(site.lat, site.lon) : null);
  if (!origin || !list.length) return [];
  const isPlume = result?.kind === 'plume';
  const zones = result ? [...(isPlume ? result.zones : (result.thermal?.zones || result.blast?.zones || []))].sort((a, b) => b.value - a.value) : [];
  const blastZ = isPlume && result.blast ? [...result.blast.zones].sort((a, b) => b.value - a.value) : [];
  const sector = isPlume ? uncertaintySector(result) : null;
  const center = result && !isPlume ? (result.blast?.center || result.center || [0, 0]) : null;
  const ergFrame = erg ? makeLocalFrame(erg.lat, erg.lon) : null;
  const nLevels = zones.length;
  const rows = [];
  for (const f of list) {
    const [e, n] = origin.toENU(f.lon, f.lat);
    const dist = haversine(origin.lat0, origin.lon0, f.lat, f.lon);
    const row = { f, dist, brg: bearing(origin.lat0, origin.lon0, f.lat, f.lon), zone: null, zoneIdx: -1, blast: null, band: false, erg: null, rank: Infinity };
    if (result) {
      if (isPlume) {
        const k = zones.findIndex(z => z.polys?.length && inPolys(e, n, z.polys));
        if (k >= 0) { row.zone = zones[k]; row.zoneIdx = k; }
        if (sector && k < 0 && dist <= sector.R) {
          const a = Math.atan2(e, n) - sector.dirTo;
          row.band = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= sector.half;
        }
        if (blastZ.length) {
          const c = result.blast.center, d = Math.hypot(e - c[0], n - c[1]);
          const b = blastZ.findIndex(z => z.distance > 0 && d <= z.distance);
          if (b >= 0) row.blast = blastZ[b];
        }
        if ((row.zone || row.band) && result.pointAnalysis) {
          const pa = result.pointAnalysis(e, n, ach);
          row.peakOut = pa.peakOut; row.peakIn = pa.peakIn; row.arrival = pa.peakOut > 1e-6 ? pa.arrival : null;
          row.inZone = zones.find(z => pa.peakIn >= z.value) || null;
        }
      } else {
        const d = Math.hypot(e - center[0], n - center[1]);
        const k = zones.findIndex(z => z.distance > 0 && d <= z.distance);
        if (k >= 0) { row.zone = zones[k]; row.zoneIdx = k; }
      }
    }
    if (erg) {
      const [x, y] = ergFrame.toENU(f.lon, f.lat);
      const a = x * Math.sin(erg.dirTo) + y * Math.cos(erg.dirTo), b = -x * Math.cos(erg.dirTo) + y * Math.sin(erg.dirTo);
      if (Math.hypot(x, y) <= erg.isoM) row.erg = 'iso';
      else if (erg.padM > 0 && a >= 0 && a <= erg.padM && Math.abs(b) <= erg.padM / 2) row.erg = 'pad';
    }
    // severity rank: modelled zones first (by level), blast, then the wind-shift band, then ERG-only
    if (row.zone) row.rank = row.zoneIdx;
    else if (row.blast) row.rank = nLevels + 0.5;
    else if (row.band) row.rank = nLevels + 1;
    else if (row.erg === 'iso') row.rank = nLevels + 2;
    else if (row.erg === 'pad') row.rank = nLevels + 3;
    if (row.rank === Infinity && row.blast) row.rank = nLevels + 0.5;
    rows.push(row);
  }
  rows.sort((a, b) => a.rank - b.rank || (a.arrival ?? 1e9) - (b.arrival ?? 1e9) || a.dist - b.dist);
  return rows;
}

/** Name shown in printed/shared outputs: STEAR registrants are listed by address only. */
export function publicName(f) { return catOf(f.cat).sensitive ? `STEAR registrant${f.addr ? ', ' + f.addr : ''}` : f.name; }

/** Short status label + colour for a row. */
export function rowStatus(r) {
  if (r.zone) return { text: r.zone.name, color: r.zone.color };
  if (r.blast) return { text: `VCE ${r.blast.name}`, color: r.blast.color || '#ff9f1c' };
  if (r.band) return { text: 'Wind-shift band', color: '#c8d6ea' };
  if (r.erg === 'iso') return { text: 'ERG isolation', color: '#ff3b5c' };
  if (r.erg === 'pad') return { text: 'ERG protective action', color: '#b18cff' };
  return { text: 'Outside', color: '#5b6b80' };
}

/** Facility icon images (canvas → ImageData) for the map. */
export function facilityIconImages(ratio = 2) {
  const out = {};
  const S = 30 * ratio;
  for (const [k, c] of Object.entries(FAC_CATS)) {
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d');
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2 * ratio, 0, Math.PI * 2);
    g.fillStyle = '#0b1220'; g.fill();
    g.lineWidth = 2.2 * ratio; g.strokeStyle = c.color; g.stroke();
    g.font = `${15 * ratio}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(c.icon, S / 2, S / 2 + ratio);
    out[k] = g.getImageData(0, 0, S, S);
  }
  return out;
}

export function facilitiesCSV(rows, fmtDist) {
  const q = (v) => v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const head = ['name', 'category', 'critical', 'lifeline', 'ci_sector', 'latitude', 'longitude', 'address', 'occupants', 'status', 'distance', 'bearing_deg', 'arrival_min', 'peak_outdoor_ppm', 'peak_indoor_ppm', 'erg', 'source', 'notes'];
  const lines = rows.map(r => [publicName(r.f), catOf(r.f.cat).label, r.f.critical ? 'yes' : 'no', lifelineLabel(r.f.lifeline), sectorLabel(r.f.ciSector), r.f.lat.toFixed(6), r.f.lon.toFixed(6), r.f.addr, r.f.pop, rowStatus(r).text, fmtDist ? fmtDist(r.dist) : Math.round(r.dist),
    Math.round(r.brg), r.arrival != null ? (r.arrival / 60).toFixed(1) : '', r.peakOut != null ? +r.peakOut.toPrecision(3) : '', r.peakIn != null ? +r.peakIn.toPrecision(3) : '',
    r.erg === 'iso' ? 'initial isolation' : r.erg === 'pad' ? 'protective action' : '', r.f.src, r.f.notes].map(q).join(','));
  return [head.join(','), ...lines].join('\n');
}

/** The register as CSV (re-importable). STEAR registrants are left out. */
export function registerCSV(list) {
  const q = (v) => v == null ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const head = ['name', 'category', 'critical', 'lifeline', 'ci_sector', 'latitude', 'longitude', 'address', 'population', 'beds', 'shelter_spaces', 'generator', 'fuel_days', 'afn', 'pets', 'contact', 'notes', 'source', 'id'];
  const rows = list.filter(f => !isSensitive(f)).map(f => [f.name, f.cat, f.critical ? 'yes' : 'no', lifelineLabel(f.lifeline), sectorLabel(f.ciSector), (+f.lat).toFixed(6), (+f.lon).toFixed(6), f.addr, f.pop,
    f.capacity?.beds, f.capacity?.shelterSpaces, f.capacity?.generator == null ? '' : f.capacity.generator ? 'yes' : 'no', f.capacity?.fuelDays, f.afn ? 'yes' : '', f.pets ? 'yes' : '', f.contact, f.notes, f.src, f.id].map(q).join(','));
  return [head.join(','), ...rows].join('\r\n');
}
