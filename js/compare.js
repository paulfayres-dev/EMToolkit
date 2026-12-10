// Model comparison: run the built-in models and weather what-ifs as a set of members, add the
// ERG protective action distance and outside model results (KML, KMZ, GeoJSON), and build a
// planning area: the union outline of the chosen members plus how many members cover each cell.
// Pure functions only (no DOM), so the same code runs in the browser and in the unit tests.
// Geometry is in local ENU metres, polygons as [outerRing, ...holes], rings as [[e, n], ...].
import { contourPolygons, signedArea } from './model/contour.js';

export const STABILITY = ['A', 'B', 'C', 'D', 'E', 'F'];
/** Member colours, chosen to read on the dark map and to stay apart from the red/orange/yellow zones. */
export const PALETTE = ['#4cc9f0', '#b18cff', '#2ee6a6', '#f78fb3', '#ffd166', '#7aa2ff', '#ff9f68', '#9be15d', '#e0aaff', '#5eead4', '#fca5a5', '#c4b5fd', '#fde68a', '#93c5fd', '#86efac'];

/** One Pasquill class more stable (d = +1) or less stable (d = -1), or null past A or F. */
export function shiftClass(cls, d) {
  const i = STABILITY.indexOf(cls);
  if (i < 0) return null;
  const j = i + d;
  return j >= 0 && j < STABILITY.length ? STABILITY[j] : null;
}

/**
 * The run list for a comparison.
 * met: the current met inputs; records/idx: the forecast timeline (optional); denseMode: the user's choice.
 * Each spec is { id, group, label, met, options, time? }. Skipped variants come back in `skipped` with a reason.
 */
export function memberSpecs({ met, records = null, idx = 0, denseMode = 'auto', fmtTime = (t) => new Date(t).toISOString().slice(11, 16) + ' UTC', fmtSpeed = (u) => `${u.toFixed(1)} m/s` }) {
  const out = [], skipped = [];
  const add = (id, group, label, m, options = {}, extra = {}) => out.push({ id, group, label, met: { ...met, ...m }, options: { denseMode, ...options }, ...extra });
  add('gauss', 'model', 'Gaussian (passive)', {}, { denseMode: 'gaussian' });
  add('dense', 'model', 'Britter-McQuaid (dense gas)', {}, { denseMode: 'dense' });
  for (const [d, word] of [[1, 'More stable'], [-1, 'Less stable']]) {
    const c = shiftClass(met.cls, d);
    if (c) add(d > 0 ? 'stab+' : 'stab-', 'weather', `${word} air (class ${c})`, { cls: c });
    else skipped.push(`${word} air: class ${met.cls} is already the ${d > 0 ? 'most' : 'least'} stable class (A to F).`);
  }
  add('u+', 'weather', `Wind 30% stronger (${fmtSpeed(met.u10 * 1.3)})`, { u10: met.u10 * 1.3 });
  if (met.u10 * 0.7 > 0) add('u-', 'weather', `Wind 30% lighter (${fmtSpeed(met.u10 * 0.7)})`, { u10: met.u10 * 0.7 });
  else skipped.push('Wind 30% lighter: wind speed is zero.');
  const wrap = (a) => ((a % 360) + 360) % 360;
  add('dir+', 'weather', `Wind direction +20° (from ${Math.round(wrap(met.windFromDeg + 20))}°)`, { windFromDeg: wrap(met.windFromDeg + 20) });
  add('dir-', 'weather', `Wind direction -20° (from ${Math.round(wrap(met.windFromDeg - 20))}°)`, { windFromDeg: wrap(met.windFromDeg - 20) });
  if (records?.length) {
    const t0 = new Date(records[idx]?.time ?? 0).getTime();
    const next = records.filter(r => new Date(r.time).getTime() > t0).slice(0, 6);
    next.forEach((r, k) => {
      if (!(r.u10 >= 0) || r.dirFrom == null || !r.cls) return;
      const tempC = r.tempC ?? met.tempC;
      add(`fc${k + 1}`, 'forecast', `Forecast ${fmtTime(r.time)} (${fmtSpeed(r.u10)}, from ${Math.round(r.dirFrom)}°, class ${r.cls})`, {
        u10: r.u10, windFromDeg: r.dirFrom, tempC, tempK: tempC + 273.15, rh: r.rh ?? met.rh, cloud: r.cloud ?? met.cloud,
        cls: r.cls, isDay: r.isDay ?? met.isDay, mixHeight: r.mixHeight ?? met.mixHeight,
      }, {}, { time: r.time });
    });
    if (!next.length) skipped.push('Forecast hours: no later hours in the loaded timeline.');
  } else skipped.push('Forecast hours: load the forecast timeline (step 2) to add the next 6 hours.');
  return { specs: out, skipped };
}

/** A model run reduced to what the comparison needs: zones with ENU polygons, distance and area. */
export function memberFromResult(spec, res) {
  return {
    id: spec.id, group: spec.group, label: spec.label, on: true, kind: 'model',
    dense: !!res.profile?.useDense, windFromDeg: spec.met.windFromDeg,
    zones: res.zones.map(z => ({ name: z.name, value: z.value, unit: z.unit, polys: z.polys, distance: z.distance, area: z.area, capped: z.capped })),
  };
}

/** ERG protective action area in ENU: isolation circle plus the downwind square (half width = PAD / 2 each side). */
export function ergPolys(isoM, padM, dirToDeg, n = 64) {
  const polys = [];
  const circ = [];
  for (let k = 0; k <= n; k++) { const a = (k / n) * 2 * Math.PI; circ.push([isoM * Math.cos(a), isoM * Math.sin(a)]); }
  polys.push([circ]);
  if (padM > 0) {
    const t = dirToDeg * Math.PI / 180, w = [Math.sin(t), Math.cos(t)], cw = [-w[1], w[0]], h = padM / 2;
    const p = (a, b) => [w[0] * a + cw[0] * b, w[1] * a + cw[1] * b];
    polys.push([[p(0, -h), p(padM, -h), p(padM, h), p(0, h), p(0, -h)]]);
  }
  return polys;
}

// ───────────── import: KML / KMZ / GeoJSON ─────────────
const decodeXml = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
const tagRe = (tag) => new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${tag}>`, 'gi');
function firstTag(xml, tag) { const m = tagRe(tag).exec(xml); return m ? m[1] : null; }
function allTags(xml, tag) { const out = []; const re = tagRe(tag); let m; while ((m = re.exec(xml))) out.push(m[1]); return out; }
function kmlCoords(s) {
  return s.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(p => p.length >= 2 && isFinite(p[0]) && isFinite(p[1])).map(p => [p[0], p[1]]);
}
const closeRing = (r) => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);

/**
 * Parse KML text into parts [{ name, polys }] with polys in lon/lat. Reads Polygon (outer and inner
 * boundaries, also inside MultiGeometry) and closed LineString or LinearRing outlines. Points are ignored.
 */
export function parseKML(text) {
  const parts = [];
  const marks = allTags(text, 'Placemark');
  for (const pm of (marks.length ? marks : [text])) {
    const name = decodeXml(firstTag(pm, 'name') || '') || `Part ${parts.length + 1}`;
    const polys = [];
    for (const pg of allTags(pm, 'Polygon')) {
      const outer = firstTag(pg, 'outerBoundaryIs');
      if (!outer) continue;
      const o = kmlCoords(firstTag(outer, 'coordinates') || '');
      if (o.length < 3) continue;
      const holes = allTags(pg, 'innerBoundaryIs').map(ib => closeRing(kmlCoords(firstTag(ib, 'coordinates') || ''))).filter(r => r.length >= 4);
      polys.push([closeRing(o), ...holes]);
    }
    const noPoly = pm.replace(tagRe('Polygon'), '');
    for (const tag of ['LineString', 'LinearRing']) {
      for (const ls of allTags(noPoly, tag)) {
        const c = kmlCoords(firstTag(ls, 'coordinates') || '');
        if (c.length >= 4) {
          const a = c[0], b = c[c.length - 1], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (gap < 1e-6 || gap < 0.02 * ringSpan(c)) polys.push([closeRing(c)]);
        }
      }
    }
    if (polys.length) parts.push({ name, polys });
  }
  return parts;
}
function ringSpan(c) {
  let a = Infinity, b = -Infinity, d = Infinity, e = -Infinity;
  for (const [x, y] of c) { a = Math.min(a, x); b = Math.max(b, x); d = Math.min(d, y); e = Math.max(e, y); }
  return Math.hypot(b - a, e - d);
}

/** Parse GeoJSON (FeatureCollection, Feature or bare geometry) into parts [{ name, polys }] in lon/lat. */
export function parseGeoJSON(obj) {
  const data = typeof obj === 'string' ? JSON.parse(obj) : obj;
  const feats = data.type === 'FeatureCollection' ? data.features : data.type === 'Feature' ? [data] : [{ type: 'Feature', properties: {}, geometry: data }];
  const parts = [];
  const geomPolys = (g) => {
    if (!g) return [];
    if (g.type === 'Polygon') return [g.coordinates.map(r => closeRing(r.map(p => [p[0], p[1]])))];
    if (g.type === 'MultiPolygon') return g.coordinates.map(pg => pg.map(r => closeRing(r.map(p => [p[0], p[1]]))));
    if (g.type === 'GeometryCollection') return g.geometries.flatMap(geomPolys);
    return [];
  };
  feats.forEach((f, k) => {
    const polys = geomPolys(f.geometry).filter(p => p[0]?.length >= 4);
    if (!polys.length) return;
    const pr = f.properties || {};
    parts.push({ name: String(pr.name ?? pr.label ?? pr.title ?? pr.Name ?? `Part ${k + 1}`), polys });
  });
  return parts;
}

/** Read a file's bytes as parts. KMZ is unzipped with the supplied unzipSync (vendored fflate). */
export function parseImport(fileName, bytes, unzipSync) {
  const lower = fileName.toLowerCase();
  const text = (b) => new TextDecoder().decode(b);
  if (lower.endsWith('.kmz')) {
    if (!unzipSync) throw new Error('KMZ needs the unzip library; unzip the file and import the .kml inside.');
    const files = unzipSync(bytes);
    const names = Object.keys(files).filter(n => n.toLowerCase().endsWith('.kml'));
    if (!names.length) throw new Error('No .kml file inside this KMZ.');
    names.sort((a, b) => (a.toLowerCase() === 'doc.kml' ? -1 : b.toLowerCase() === 'doc.kml' ? 1 : 0));
    return names.flatMap(n => parseKML(text(files[n])));
  }
  if (lower.endsWith('.kml')) return parseKML(text(bytes));
  if (lower.endsWith('.geojson') || lower.endsWith('.json')) return parseGeoJSON(text(bytes));
  throw new Error('Use a .kml, .kmz, .geojson or .json file. For a shapefile, convert it to GeoJSON first (for example in QGIS or mapshaper).');
}

/** Lon/lat polygons to ENU with the scenario frame. */
export function polysToENU(polys, frame) { return polys.map(p => p.map(r => r.map(([x, y]) => frame.toENU(x, y)))); }

// ───────────── measures ─────────────
export function polysArea(polys) {
  let a = 0;
  for (const p of polys) p.forEach((r, k) => { a += (k === 0 ? 1 : -1) * Math.abs(signedArea(r)); });
  return Math.max(0, a);
}
/** Farthest reach along the downwind direction (wind blows toward windFrom + 180). */
export function downwindReach(polys, windFromDeg) {
  const t = (windFromDeg + 180) * Math.PI / 180, w = [Math.sin(t), Math.cos(t)];
  let d = 0;
  for (const p of polys) for (const [e, n] of p[0]) d = Math.max(d, e * w[0] + n * w[1]);
  return d;
}

/** The polygons a member contributes at a given level index (levels sorted as in the result). */
export function memberPolys(m, levelIdx) {
  if (m.zones) return m.zones[levelIdx]?.polys || [];
  if (m.levelIdx == null || m.levelIdx === levelIdx) return m.polys || [];
  return [];
}

// ───────────── planning area ─────────────
/** Fill a polygon set into a 0/1 mask on the grid (even-odd rule per polygon, so holes stay empty). */
function fillMask(mask, polys, g) {
  for (const p of polys) {
    for (let j = 0; j < g.nb; j++) {
      const y = g.n0 + (j + 0.5) * g.cs;
      const xs = [];
      for (const r of p) {
        for (let k = 0; k < r.length - 1; k++) {
          const [x1, y1] = r[k], [x2, y2] = r[k + 1];
          if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - g.e0) / g.cs - 0.5));
        const i1 = Math.min(g.na - 1, Math.floor((xs[q + 1] - g.e0) / g.cs - 0.5));
        for (let i = i0; i <= i1; i++) mask[i * g.nb + j] = 1;
      }
    }
  }
}

/**
 * Rasterize the chosen members' polygons onto one grid and contour it.
 * Returns { union, bands: [{ k, polys }], count, n, grid, area, cellArea } with polygons in ENU.
 * `union` covers cells reached by at least one member; band k covers cells reached by at least k members.
 */
export function planningArea(polySets, { cells = 260 } = {}) {
  const sets = polySets.filter(s => s.length);
  const n = sets.length;
  if (!n) return { union: [], bands: [], n: 0, area: 0 };
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const s of sets) for (const p of s) for (const [e, nn] of p[0]) { e0 = Math.min(e0, e); e1 = Math.max(e1, e); n0 = Math.min(n0, nn); n1 = Math.max(n1, nn); }
  const span = Math.max(e1 - e0, n1 - n0, 20);
  const cs = Math.max(span / cells, 2);
  const pad = 3 * cs;
  const g = { e0: e0 - pad, n0: n0 - pad, cs };
  g.na = Math.ceil((e1 - e0 + 2 * pad) / cs);
  g.nb = Math.ceil((n1 - n0 + 2 * pad) / cs);
  const count = new Float32Array(g.na * g.nb);
  const mask = new Uint8Array(g.na * g.nb);
  for (const s of sets) {
    mask.fill(0);
    fillMask(mask, s, g);
    for (let k = 0; k < mask.length; k++) count[k] += mask[k];
  }
  const toENU = (polys) => polys.map(p => p.map(r => r.map(([i, j]) => [g.e0 + (i + 0.5) * cs, g.n0 + (j + 0.5) * cs])));
  const bands = [];
  for (let k = 1; k <= n; k++) {
    const polys = toENU(contourPolygons(count, g.na, g.nb, k - 0.5, { smooth: 1 }));
    if (polys.length) bands.push({ k, polys });
  }
  const union = bands[0]?.polys || [];
  let cellsOn = 0;
  for (let k = 0; k < count.length; k++) if (count[k] > 0) cellsOn++;
  return { union, bands, n, grid: g, count, area: cellsOn * cs * cs, cellArea: cs * cs };
}

// ───────────── table and CSV ─────────────
/**
 * Distance and area per member per level. levels: [{ name }] in result order.
 * Returns rows [{ label, group, source, cells: [{ distance, area, capped } | null] }].
 */
export function distanceTable(members, levels, baseWindFromDeg) {
  return members.map(m => ({
    label: m.label, group: m.group, source: m.source || '', issued: m.issued || '',
    cells: levels.map((_, li) => {
      if (m.zones) { const z = m.zones[li]; return z && z.polys.length ? { distance: z.distance, area: z.area, capped: !!z.capped } : null; }
      const polys = memberPolys(m, li);
      return polys.length ? { distance: downwindReach(polys, m.windFromDeg ?? baseWindFromDeg), area: polysArea(polys), capped: false } : null;
    }),
  }));
}

const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** CSV of the table. Distances in feet and miles or metres and kilometres per the unit setting; area in acres or hectares. */
export function tableCSV(rows, levels, { units = 'imperial', union = null } = {}) {
  const us = units === 'imperial';
  const dh = us ? 'downwind distance (mi)' : 'downwind distance (km)';
  const ah = us ? 'area (acres)' : 'area (ha)';
  const head = ['member', 'group', 'source', 'issue time'];
  for (const l of levels) head.push(`${l.name} ${dh}`, `${l.name} ${ah}`, `${l.name} beyond model range`);
  const fd = (m) => (m == null ? '' : us ? (m / 1609.344).toFixed(3) : (m / 1000).toFixed(3));
  const fa = (a) => (a == null ? '' : us ? (a / 4046.856).toFixed(2) : (a / 1e4).toFixed(2));
  const lines = [head.map(csvCell).join(',')];
  for (const r of rows) {
    const out = [r.label, r.group, r.source, r.issued];
    for (const c of r.cells) out.push(fd(c?.distance), fa(c?.area), c ? (c.capped ? 'yes' : 'no') : '');
    lines.push(out.map(csvCell).join(','));
  }
  if (union) {
    const out = ['Planning area (union of members on)', 'planning', 'PlumeScope comparison', ''];
    for (const u of union) out.push(fd(u?.distance), fa(u?.area), '');
    lines.push(out.map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

/** The honest note shown with the planning area, in the panel, the report and the exports. */
export const PLANNING_NOTE = 'The combined outline is a planning aid, not a prediction. It shows where any of the chosen members reach the chosen level. Models disagree most in light wind, in stable night air and near buildings or terrain. Imported results are drawn as supplied and are not checked by PlumeScope.';
