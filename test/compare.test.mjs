// Model comparison: run list, both built-in models, ERG geometry, imports, planning area, table and CSV.
import { CHEMICALS } from '../js/chem/db.js';
import { runScenario } from '../js/model/engine.js';
import { makeLocalFrame } from '../js/geo.js';
import { unzipSync, zipSync, strToU8 } from '../vendor/fflate.js';
import { shiftClass, memberSpecs, memberFromResult, ergPolys, parseKML, parseGeoJSON, parseImport, polysToENU, polysArea, downwindReach,
  memberPolys, planningArea, distanceTable, tableCSV, PLANNING_NOTE } from '../js/compare.js';

let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${info}`); if (!cond) fails++; };
const chem = id => CHEMICALS.find(c => c.id === id);
const met = (o = {}) => ({ u10: 3, windFromDeg: 270, tempK: 298.15, tempC: 25, rh: 50, cloud: 20, cls: 'D', isDay: true, mixHeight: 800, z0: 0.03, ...o });
const aegl = c => [3, 2, 1].map(k => ({ name: `AEGL-${k}`, value: c.aegl[k - 1] })).filter(l => l.value);
const square = (x0, y0, s) => [[[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]]];

// 1. stability shift bounded A to F
check('Shift D more stable is E', shiftClass('D', 1) === 'E');
check('Shift A less stable is null', shiftClass('A', -1) === null);
check('Shift F more stable is null', shiftClass('F', 1) === null);

// 2. run list: both models, what-ifs, forecast hours
{
  const t0 = Date.UTC(2026, 11, 10, 12);
  const recs = Array.from({ length: 10 }, (_, k) => ({ time: new Date(t0 + k * 3600e3), u10: 2 + k * 0.2, dirFrom: 200 + k, tempC: 10, rh: 60, cloud: 50, cls: 'D', isDay: true, mixHeight: 600 }));
  const { specs, skipped } = memberSpecs({ met: met({ cls: 'F' }), records: recs, idx: 2 });
  const ids = specs.map(s => s.id);
  check('Gaussian and dense members present', ids.includes('gauss') && ids.includes('dense'));
  check('Gaussian forced, dense forced', specs.find(s => s.id === 'gauss').options.denseMode === 'gaussian' && specs.find(s => s.id === 'dense').options.denseMode === 'dense');
  check('Class F: only the less-stable shift (E)', !ids.includes('stab+') && specs.find(s => s.id === 'stab-').met.cls === 'E' && skipped.some(s => /most stable/.test(s)));
  check('Wind x1.3 and x0.7', Math.abs(specs.find(s => s.id === 'u+').met.u10 - 3.9) < 1e-9 && Math.abs(specs.find(s => s.id === 'u-').met.u10 - 2.1) < 1e-9);
  check('Direction +-20 wraps', specs.find(s => s.id === 'dir+').met.windFromDeg === 290 && specs.find(s => s.id === 'dir-').met.windFromDeg === 250);
  const fc = specs.filter(s => s.group === 'forecast');
  check('Next 6 forecast hours after the current index', fc.length === 6 && fc[0].met.u10 === recs[3].u10 && fc[5].met.windFromDeg === recs[8].dirFrom, `${fc.length}`);
  check('Forecast temperature converted to kelvin', Math.abs(fc[0].met.tempK - 283.15) < 1e-9);
  const none = memberSpecs({ met: met(), records: null });
  check('No timeline: forecast skipped with a note', !none.specs.some(s => s.group === 'forecast') && none.skipped.some(s => /timeline/.test(s)));
  check('Default mode used for what-ifs', none.specs.find(s => s.id === 'u+').options.denseMode === 'auto');
}

// 3. both built-in models for one release; default behaviour unchanged
{
  const c = chem('chlorine');
  const source = { type: 'direct', rate: 10, duration: 600, height: 0 };
  const m = met({ u10: 1.5, cls: 'F', mixHeight: 120 });
  const base = runScenario({ chem: c, met: m, source, hazard: 'toxic', levels: aegl(c) });
  const auto = runScenario({ chem: c, met: m, source, hazard: 'toxic', levels: aegl(c), options: { denseMode: 'auto' } });
  const g = runScenario({ chem: c, met: m, source, hazard: 'toxic', levels: aegl(c), options: { denseMode: 'gaussian' } });
  const d = runScenario({ chem: c, met: m, source, hazard: 'toxic', levels: aegl(c), options: { denseMode: 'dense' } });
  check('Default run equals auto', base.profile.useDense === auto.profile.useDense && base.zones.every((z, i) => z.distance === auto.zones[i].distance));
  check('Gaussian run is passive, dense run is dense', !g.profile.useDense && d.profile.useDense);
  check('The two models give different distances', g.zones.some((z, i) => Math.abs(z.distance - d.zones[i].distance) > 1), g.zones.map((z, i) => z.distance.toFixed(0) + '/' + d.zones[i].distance.toFixed(0)).join(' '));
  const mem = memberFromResult({ id: 'dense', group: 'model', label: 'x', met: m }, d);
  check('Member keeps zones with polygons', mem.zones.length === d.zones.length && mem.dense === true && memberPolys(mem, 1).length > 0);
}

// 4. ERG geometry
{
  const p = ergPolys(100, 1000, 90);
  check('ERG: circle plus downwind square', p.length === 2);
  check('ERG square reaches PAD downwind (east)', Math.abs(downwindReach(p, 270) - 1000) < 1e-6);
  check('ERG square area PAD x PAD', Math.abs(polysArea([p[1]]) - 1e6) < 1);
  check('ERG without PAD is the circle only', ergPolys(60, 0, 0).length === 1);
}

// 5. imports: KML (with hole, MultiGeometry, closed LineString), KMZ, GeoJSON
const KML = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>Red &amp; Threat Zone</name><MultiGeometry><Polygon><outerBoundaryIs><LinearRing><coordinates>-97.0,32.0,0 -96.99,32.0,0 -96.99,32.01,0 -97.0,32.01,0 -97.0,32.0,0</coordinates></LinearRing></outerBoundaryIs>
<innerBoundaryIs><LinearRing><coordinates>-96.996,32.004 -96.994,32.004 -96.994,32.006 -96.996,32.006 -96.996,32.004</coordinates></LinearRing></innerBoundaryIs></Polygon></MultiGeometry></Placemark>
<Placemark><name><![CDATA[Contour 1e-12]]></name><LineString><coordinates>-97.0,32.0 -96.98,32.0 -96.98,32.02 -97.0,32.0</coordinates></LineString></Placemark>
<Placemark><name>Source</name><Point><coordinates>-97.0,32.0,0</coordinates></Point></Placemark>
</Document></kml>`;
{
  const parts = parseKML(KML);
  check('KML: two outline parts, point ignored', parts.length === 2, parts.map(p => p.name).join(' | '));
  check('KML: entity and CDATA names decoded', parts[0].name === 'Red & Threat Zone' && parts[1].name === 'Contour 1e-12');
  check('KML: hole kept', parts[0].polys[0].length === 2);
  const kmz = zipSync({ 'doc.kml': strToU8(KML), 'files/legend.png': new Uint8Array([1, 2, 3]) });
  const fromKmz = parseImport('hysplit.kmz', kmz, unzipSync);
  check('KMZ unzipped and parsed', fromKmz.length === 2);
  let msg = '';
  try { parseImport('zones.shp', new Uint8Array(4)); } catch (e) { msg = e.message; }
  check('Shapefile refused with a conversion hint', /GeoJSON/.test(msg));
  const gj = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'ALOHA orange' }, geometry: { type: 'Polygon', coordinates: [[[-97, 32], [-96.99, 32], [-96.99, 32.01], [-97, 32]]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[-97, 32], [-96.995, 32], [-96.995, 32.005]]]] } },
    { type: 'Feature', properties: { name: 'pt' }, geometry: { type: 'Point', coordinates: [-97, 32] } }] };
  const gp = parseGeoJSON(JSON.stringify(gj));
  check('GeoJSON: polygons read, open rings closed, points ignored', gp.length === 2 && gp[1].polys[0][0].length === 4 && gp[0].name === 'ALOHA orange');
  const f = makeLocalFrame(32, -97);
  const enu = polysToENU(parts[0].polys, f);
  const a = polysArea(enu);
  check('KML square to ENU: area about 1 km x 1.1 km less the hole', a > 0.9e6 && a < 1.1e6, `${(a / 1e6).toFixed(3)} km2`);
}

// 6. planning area: union, agreement, holes
{
  const A = square(0, 0, 1000), B = square(500, 0, 1000);
  const p = planningArea([[A], [B]]);
  check('Union area about 1.5 km2', Math.abs(p.area - 1.5e6) / 1.5e6 < 0.03, `${(p.area / 1e6).toFixed(3)}`);
  check('Two agreement bands', p.bands.length === 2 && p.n === 2);
  const both = polysArea(p.bands[1].polys);
  check('Both members agree over about 0.5 km2', Math.abs(both - 0.5e6) / 0.5e6 < 0.08, `${(both / 1e6).toFixed(3)}`);
  check('Union reaches 1500 m east', Math.abs(downwindReach(p.union, 270) - 1500) < 30, downwindReach(p.union, 270).toFixed(0));
  const ring = [[[-1000, -1000], [1000, -1000], [1000, 1000], [-1000, 1000], [-1000, -1000]], [[-500, -500], [500, -500], [500, 500], [-500, 500], [-500, -500]]];
  const ph = planningArea([[ring]]);
  check('Hole stays empty in the union', Math.abs(ph.area - 3e6) / 3e6 < 0.03, `${(ph.area / 1e6).toFixed(3)}`);
  check('Empty sets give no planning area', planningArea([[], []]).n === 0);
}

// 7. table and CSV
{
  const levels = [{ name: 'AEGL-3' }, { name: 'AEGL-2' }];
  const members = [
    { label: 'Gaussian, "passive"', group: 'model', zones: [{ polys: [square(0, 0, 100)], distance: 100, area: 1e4 }, { polys: [square(0, 0, 200)], distance: 200, area: 4e4, capped: true }] },
    { label: 'HYSPLIT', group: 'import', source: 'NOAA READY', issued: '14:00 CST', levelIdx: 1, polys: [square(0, -50, 300)] },
    { label: 'ERG', group: 'reference', levelIdx: null, polys: [square(0, -10, 50)] },
  ];
  const rows = distanceTable(members, levels, 270);
  check('Table: import only at its level', rows[1].cells[0] === null && Math.abs(rows[1].cells[1].distance - 300) < 1e-6);
  check('Table: untied member at every level', rows[2].cells.every(c => c && Math.abs(c.area - 2500) < 1e-6));
  const csv = tableCSV(rows, levels, { units: 'imperial', union: [{ distance: 1609.344, area: 4046.856 }, null] });
  const lines = csv.trim().split('\n');
  check('CSV: header in US units', /downwind distance \(mi\)/.test(lines[0]) && /area \(acres\)/.test(lines[0]));
  check('CSV: quotes escaped', lines[1].startsWith('"Gaussian, ""passive"""'));
  check('CSV: capped flag and union row', /,yes/.test(lines[1]) && lines.at(-1).startsWith('Planning area') && lines.at(-1).includes('1.000,1.00'));
  check('CSV metric header', /\(km\)/.test(tableCSV(rows, levels, { units: 'metric' })));
  check('Planning note is plain and has no em dash', /planning aid, not a prediction/.test(PLANNING_NOTE) && !/\u2014/.test(PLANNING_NOTE));
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
