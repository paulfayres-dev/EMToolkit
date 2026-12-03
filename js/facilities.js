// Critical facilities: categories, storage, import (CSV / GeoJSON / KML / OpenStreetMap) and the
// impact assessment against threat zones, the wind-shift band and ERG overlay areas.
import { makeLocalFrame, bearing, haversine } from './geo.js';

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
  steer:      { label: 'STEER registrant (access & functional needs)', icon: '♿', color: '#ffafcc', osm: [], on: false, sensitive: true },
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
  ['steer', /\bsteer\b|functional needs|\bafn\b|medical needs|special needs|registrant|oxygen dependent|dialysis patient|mobility impaired/i],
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

// ───────────────────────── storage ─────────────────────────
const KEY = 'plumescope:facilities';
export function loadFacilities() { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } }
export function saveFacilities(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } }
let seq = 0;
export const newId = (p = 'u') => `${p}:${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Add items to the list, skipping any with the same id or (same name within ~25 m). Returns count added. */
export function mergeFacilities(list, items) {
  const ids = new Set(list.map(f => f.id));
  let n = 0;
  for (const f of items) {
    if (!(Number.isFinite(f.lat) && Number.isFinite(f.lon)) || Math.abs(f.lat) > 90 || Math.abs(f.lon) > 180) continue;
    if (ids.has(f.id)) continue;
    const dup = list.some(g => g.name && g.name === f.name && Math.abs(g.lat - f.lat) < 0.00025 && Math.abs(g.lon - f.lon) < 0.0003);
    if (dup) continue;
    list.push(f); ids.add(f.id); n++;
  }
  return n;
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
const F_NOTE = /^(notes?|comments?|contact|phone|telephone|needs|medical_?needs|functional_?needs|transportation|assistance)$/i;
const pick = (obj, re) => { for (const k of Object.keys(obj)) if (re.test(k.trim()) && obj[k] != null && obj[k] !== '') return obj[k]; return null; };

function fromProps(p, lat, lon, defaultCat, src) {
  const name = String(pick(p, F_NAME) ?? [pick(p, F_FIRST), pick(p, F_LAST)].filter(Boolean).join(' ')).trim();
  const typ = pick(p, F_CAT);
  const addr = [pick(p, F_ADDR), pick(p, F_CITY)].filter(Boolean).join(', ');
  const pop = parseFloat(String(pick(p, F_POP) ?? '').replace(/,/g, ''));
  const cat = classify(typ, name) || defaultCat || 'other';
  return { id: newId('i'), name: name || `${catOf(cat).label} (unnamed)`, cat, lat: +lat, lon: +lon, addr: addr || undefined,
    afn: yes(pick(p, F_AFN)) || undefined, pets: yes(pick(p, F_PETS)) || undefined,
    pop: Number.isFinite(pop) && pop > 0 ? pop : undefined, notes: pick(p, F_NOTE) ? String(pick(p, F_NOTE)) : undefined, src };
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
  return { id: `osm:${el.type}/${el.id}`, name: t.name || t.operator && `${kind || catOf(cat).label} — ${t.operator}` || `${kind || catOf(cat).label} (unnamed)`, cat, lat, lon,
    addr: addr || undefined, pop: Number.isFinite(cap) && cap > 0 && cat !== 'power' ? cap : undefined, notes: kind || undefined, src: 'OpenStreetMap' };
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

/** Name shown in printed/shared outputs: STEER registrants are listed by address only. */
export function publicName(f) { return catOf(f.cat).sensitive ? `STEER registrant${f.addr ? ' — ' + f.addr : ''}` : f.name; }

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
  const head = ['name', 'category', 'latitude', 'longitude', 'address', 'occupants', 'status', 'distance', 'bearing_deg', 'arrival_min', 'peak_outdoor_ppm', 'peak_indoor_ppm', 'erg', 'source', 'notes'];
  const lines = rows.map(r => [publicName(r.f), catOf(r.f.cat).label, r.f.lat.toFixed(6), r.f.lon.toFixed(6), r.f.addr, r.f.pop, rowStatus(r).text, fmtDist ? fmtDist(r.dist) : Math.round(r.dist),
    Math.round(r.brg), r.arrival != null ? (r.arrival / 60).toFixed(1) : '', r.peakOut != null ? +r.peakOut.toPrecision(3) : '', r.peakIn != null ? +r.peakIn.toPrecision(3) : '',
    r.erg === 'iso' ? 'initial isolation' : r.erg === 'pad' ? 'protective action' : '', r.f.src, r.f.notes].map(q).join(','));
  return [head.join(','), ...lines].join('\n');
}
