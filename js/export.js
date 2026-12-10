// Exports: printable report, PNG snapshot, GeoJSON, KML, scenario JSON.
import { fmtDistance, fmtArea, fmtMass, fmtRate, fmtDuration, fmtSpeed, fmtTemp, fmtPpm } from './units.js';
import { circle, compass } from './geo.js';
import { HAZARDS } from './model/engine.js';
import { ERG_GUIDES } from './refs.js';
import { tzAbbrev, deviceTimeZone } from './tz.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function exportPNG(map, name) {
  map.once('render', () => map.getCanvas().toBlob(b => download(name, b, 'image/png')));
  map.triggerRepaint();
}

/** All result geometries as a GeoJSON FeatureCollection in WGS84. */
export function resultGeoJSON(r, frame) {
  const ll = ([e, n]) => frame.toLngLat(e, n);
  const features = [{ type: 'Feature', properties: { kind: 'source', chemical: r.chem.name }, geometry: { type: 'Point', coordinates: [frame.lon0, frame.lat0] } }];
  if (r.kind === 'plume') {
    for (const z of r.zones) {
      if (!z.polys.length) continue;
      features.push({ type: 'Feature', properties: { kind: 'threat-zone', name: z.name, level: z.value, unit: z.unit || 'ppm', color: z.color, distance_m: Math.round(z.distance), area_m2: Math.round(z.area) },
        geometry: { type: 'MultiPolygon', coordinates: z.polys.map(p => p.map(rg => rg.map(ll))) } });
    }
    features.push({ type: 'Feature', properties: { kind: 'centreline' }, geometry: { type: 'LineString', coordinates: r.traj.pts.map(p => ll([p.e, p.n])) } });
  }
  const radial = r.thermal?.zones || r.blast?.zones || [];
  const c = r.blast?.center || [0, 0];
  const [clon, clat] = ll(c);
  for (const z of radial) {
    if (!(z.distance > 0)) continue;
    features.push({ type: 'Feature', properties: { kind: r.thermal ? 'thermal-zone' : 'overpressure-zone', name: z.name, level: z.value, unit: z.unit, color: z.color, radius_m: Math.round(z.distance) },
      geometry: { type: 'Polygon', coordinates: [circle(clat, clon, z.distance)] } });
  }
  // model comparison members, agreement bands and planning area, when the comparison is on
  if (r.compareFeatures?.length) features.push(...r.compareFeatures);
  return { type: 'FeatureCollection', features };
}

export function exportGeoJSON(r, frame, name) {
  download(name, JSON.stringify(resultGeoJSON(r, frame), null, 1), 'application/geo+json');
}

export function exportKML(r, frame, name, title) {
  const fc = resultGeoJSON(r, frame);
  const kmlColor = (hex, a = '66') => { const h = (hex || '#ffffff').slice(1); return a + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); };
  const coords = (ring) => ring.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)},0`).join(' ');
  const poly = (rings) => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords(rings[0])}</coordinates></LinearRing></outerBoundaryIs>${rings.slice(1).map(h => `<innerBoundaryIs><LinearRing><coordinates>${coords(h)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
  const pm = fc.features.map(f => {
    const p = f.properties, g = f.geometry;
    const style = `<Style><LineStyle><color>${kmlColor(p.color, 'ff')}</color><width>2</width></LineStyle><PolyStyle><color>${kmlColor(p.color, '55')}</color></PolyStyle></Style>`;
    let geom = '';
    if (g.type === 'Point') geom = `<Point><coordinates>${g.coordinates.join(',')},0</coordinates></Point>`;
    if (g.type === 'LineString') geom = `<LineString><coordinates>${coords(g.coordinates)}</coordinates></LineString>`;
    if (g.type === 'Polygon') geom = poly(g.coordinates);
    if (g.type === 'MultiPolygon') geom = `<MultiGeometry>${g.coordinates.map(poly).join('')}</MultiGeometry>`;
    return `<Placemark><name>${esc(p.name || p.kind)}</name><description>${esc(JSON.stringify(p))}</description>${style}${geom}</Placemark>`;
  }).join('\n');
  download(name, `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(title)}</name>${pm}</Document></kml>`, 'application/vnd.google-earth.kml+xml');
}

export async function exportReport({ result: r, frame, map, name, units: U, probe, levels, timeHTML, ergHTML, facHTML, compareHTML }) {
  const img = await new Promise(res => { map.once('render', () => res(map.getCanvas().toDataURL('image/png'))); map.triggerRepaint(); });
  const c = r.chem, s = r.src, m = r.met;
  const zones = r.kind === 'plume' ? r.zones : (r.thermal?.zones || r.blast?.zones || []);
  const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  const levelTxt = (z) => z.unit === 'ppm' || (!z.unit && r.kind === 'plume') ? `${fmtPpm(z.value)} ppm` : `${z.value} ${z.unit || ''}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title>
  <style>
    body{font:11pt/1.45 Georgia,'Times New Roman',serif;color:#111;margin:18mm 16mm;max-width:190mm}
    h1{font:600 18pt/1.2 Inter,Helvetica,Arial,sans-serif;margin:0 0 4px} h2{font:600 11pt Inter,Helvetica,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid #999;padding-bottom:3px;margin:18px 0 8px}
    .sub{color:#555;font:9.5pt Inter,Helvetica,Arial,sans-serif} img{width:100%;border:1px solid #bbb;margin:8px 0}
    table{border-collapse:collapse;width:100%;font:9.5pt Inter,Helvetica,Arial,sans-serif} th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top} th{width:34%;color:#444;font-weight:500}
    .zt td,.zt th{width:auto} .sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:middle}
    ul{font-size:9.5pt;padding-left:18px} .disc{font-size:8.5pt;color:#555;border-top:1px solid #aaa;margin-top:18px;padding-top:6px}
    @media print{body{margin:12mm}}
  </style></head><body>
  <h1>${esc(name)}</h1>
  <div class="sub">${esc(c.name)} — ${esc(HAZARDS[r.hazard] || 'Explosion')} · generated ${new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })} ${tzAbbrev(deviceTimeZone(), new Date())} · PlumeScope screening model</div>
  <img src="${img}" alt="Threat zone map">
  <h2>Threat zones</h2>
  <table class="zt"><tr><th>Zone</th><th>Level</th><th>${r.kind === 'plume' ? 'Downwind distance' : 'Radius'}</th>${r.kind === 'plume' ? '<th>Footprint area</th>' : ''}</tr>
  ${zones.map(z => `<tr><td><span class="sw" style="background:${z.color}"></span>${esc(z.name)}</td><td>${levelTxt(z)}</td><td>${fmtDistance(z.distance, U)}</td>${r.kind === 'plume' ? `<td>${fmtArea(z.area, U)}</td>` : ''}</tr>`).join('')}
  ${r.blast && r.kind === 'plume' ? r.blast.zones.map((z, i) => `<tr><td><span class="sw" style="background:${z.color || levels[i]?.color}"></span>VCE ${esc(z.name)}</td><td>${z.value} psi</td><td>${fmtDistance(z.distance, U)}</td><td></td></tr>`).join('') : ''}
  </table>
  ${r.thermal ? `<p class="sub">1 % burn lethality ${fmtDistance(r.thermal.lethal1, U)} · 50 % ${fmtDistance(r.thermal.lethal50, U)} (Eisenberg probit, ${fmtDuration(r.thermal.exposure)} exposure)</p>` : ''}
  <h2>Location &amp; time</h2><table>
  ${row('Release point', `${frame.lat0.toFixed(5)}, ${frame.lon0.toFixed(5)}${r.input.site.label ? '<br>' + esc(r.input.site.label) : ''}`)}
  ${r.input.site.elev != null ? row('Ground elevation', `${Math.round(r.input.site.elev)} m`) : ''}
  ${row('Time basis', timeHTML || esc(`${new Date(r.input.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })} ${tzAbbrev(deviceTimeZone(), new Date(r.input.time))}`))}</table>
  ${compareHTML || ''}
  ${facHTML || ''}
  ${ergHTML || ''}
  <h2>Atmosphere</h2><table>
  ${row('Wind (10 m)', `${fmtSpeed(m.u10, U)} from ${Math.round(m.windFromDeg)}° (${compass(m.windFromDeg)})`)}
  ${row('Air temperature / RH', `${fmtTemp(m.tempK, U)} · ${m.rh} %`)}
  ${row('Cloud cover', `${m.cloud} %`)}
  ${row('Stability class', m.cls)}
  ${r.theta ? row('Wind-direction uncertainty', `± ${Math.round(r.theta)}° (${esc(r.thetaBasis || '')})`) : ''}
  ${row('Mixing height', `${Math.round(m.mixHeight)} m`)}
  ${row('Weather source', esc(r.input.wxSource))}
  ${r.input.envInfo.terrain ? row('Terrain', esc(r.input.envInfo.terrain)) : ''}
  ${r.input.envInfo.roughness ? row('Surface roughness', esc(r.input.envInfo.roughness)) : ''}</table>
  <h2>Chemical</h2><table>
  ${row('Name', esc(c.name))}${row('UN / CAS', `${esc(c.un || '—')} / ${esc(c.cas || '—')}`)}
  ${row('ERG guide', c.erg ? `${esc(c.erg)} — ${esc(ERG_GUIDES[parseInt(c.erg, 10)] || '')}` : '—')}
  ${row('DOT / IMDG class', `${esc(c.dot?.cls || '—')}${c.dot?.sub ? ` (${esc(c.dot.sub)})` : ''} / ${esc(c.imdg?.cls || '—')}${c.imdg?.ems ? ` · EmS ${esc(c.imdg.ems)}` : ''}`)}
  ${row('Molecular weight / boiling point', `${c.mw} g/mol / ${(c.tb - 273.15).toFixed(1)} °C`)}
  ${c.lel ? row('Flammable range', `${c.lel}–${c.uel ?? '?'} vol %`) : ''}
  ${row('AEGL-1/2/3 (60 min)', c.aegl.map(v => v ?? 'NR').join(' / ') + ' ppm')}</table>
  ${r.hazard !== 'explosive' ? `<h2>Source</h2><table>
  ${row('Source type', esc(r.input.src.type))}
  ${row(s.instantaneous ? 'Mass released (instantaneous)' : 'Release rate to air', s.instantaneous ? fmtMass(s.mass, U) : fmtRate(s.rate, U))}
  ${row('Duration', s.instantaneous ? 'instantaneous' : fmtDuration(s.duration))}
  ${row('Total released to air', fmtMass(s.mass, U))}
  ${row('Inventory', fmtMass(s.inventory, U))}
  ${s.puddle ? row('Pool area', fmtArea(s.puddle.area, U)) : ''}</table>` : ''}
  ${probe ? `<h2>Exposure at point of interest</h2><table>
  ${row('Location', `${probe.lngLat.lat.toFixed(5)}, ${probe.lngLat.lng.toFixed(5)} (${fmtDistance(probe.data.distance, U)} from source)`)}
  ${row('Peak outdoor / indoor', `${fmtPpm(probe.data.peakOut)} / ${fmtPpm(probe.data.peakIn)} ppm (${probe.ach} ACH)`)}
  ${row('Arrival time', probe.data.arrival != null ? fmtDuration(probe.data.arrival) : '—')}</table>` : ''}
  ${r.warnings.length ? `<h2>Warnings</h2><ul>${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
  <h2>Calculation notes</h2><ul>${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
  <div class="disc">Screening-level estimate produced with PlumeScope using simplified source, dispersion, fire and explosion correlations (Briggs/Pasquill–Gifford Gaussian, Britter–McQuaid dense gas, Mackay–Matsugu evaporation, Fauske ERM, Mudan/Thomas pool fire, CCPS fireball, Kinney–Graham TNT). Results depend strongly on input assumptions and carry substantial uncertainty, particularly in low wind, stable conditions, complex terrain and the built environment. Chemical data must be verified against primary sources. Not a substitute for real-time monitoring or professional judgement.</div>
  <script>setTimeout(()=>print(),400)</script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) { download(`${name.replace(/\W+/g, '_')}-report.html`, html, 'text/html'); return; }
  w.document.write(html); w.document.close();
}
