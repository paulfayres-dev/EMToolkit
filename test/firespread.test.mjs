// Surface fire spread (js/firespreadlib.js): external benchmarks from the BehavePlus 6
// engine, then internal consistency checks. Plain node; exits non-zero on failure.
//
// EXTERNAL benchmarks: the expected values below are the regression values in the
// USDA Forest Service Missoula Fire Sciences Lab "behave" library (the BehavePlus 6
// calculation engine), file src/testBehave/testBehave.cpp, github.com/firelab/behave
// (public domain). Inputs are as stated there. Tolerance 0.5 percent. Known small
// differences: BehavePlus moves herb load with 1.333 - 1.11 M (rounded) where this code
// uses Scott and Burgan's (120 - M)/90 exactly, and BehavePlus stores Anderson loads
// rounded to 0.001 lb/ft2. Both are under 0.2 percent in the cases below.
import * as F from '../js/firespreadlib.js';

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log(`FAIL  ${m}`); } };
const near = (o, e, tolPct, m) => { const d = Math.abs(o - e) / Math.max(Math.abs(e), 1e-12) * 100; ok(d <= tolPct, `${m}: got ${o.toFixed(6)}, expected ${e} (${d.toFixed(3)}% off, tol ${tolPct}%)`); };
const close = (o, e, eps, m) => ok(Math.abs(o - e) <= eps, `${m}: got ${o}, expected ${e} (eps ${eps})`);
const slopeFromDeg = (d) => Math.tan(d * Math.PI / 180) * 100;
const T = 0.5;

// ── external: BehavePlus 6 engine (behave testBehave.cpp) ───────────────
{
  // GS4 "low moisture scenario": 6/7/8/60/90 %, 5 mi/h 20-ft wind, canopy cover 50 %, canopy
  // height 30 ft, crown ratio 0.5 (sheltered WAF).
  const gs4 = { model: 'GS4', m1: 6, m10: 7, m100: 8, herb: 60, woody: 90, wind20Mph: 5, canopyCoverPct: 50, canopyHtFt: 30, crownRatio: 0.5 };
  let r = F.surfaceFire({ ...gs4, slopePct: 30, aspectDeg: 180, windFromDeg: 180, minutes: 120 }); // wind blowing upslope
  near(r.headChH, 8.876216, T, 'BP6 GS4 upslope wind, 30% slope: head ROS ch/h');
  near(r.backChH, 2.91614659, T, 'BP6 GS4 backing ROS ch/h');
  near(r.flankChH, 5.08766627, T, 'BP6 GS4 flanking ROS ch/h');
  near(r.shape.forward / 66, 17.7524327, T, 'BP6 GS4 forward spread distance, 2 h, ch');
  near(r.shape.backing / 66, 5.8322932, T, 'BP6 GS4 backing distance, 2 h, ch');
  near(r.shape.flanking / 66, 10.17533253, T, 'BP6 GS4 flanking distance, 2 h, ch');
  near(r.intensity, 598.339039, T, 'BP6 GS4 fireline intensity Btu/ft/s');
  r = F.surfaceFire({ ...gs4, slopePct: slopeFromDeg(30), aspectDeg: 95, windFromDeg: 45 });
  near(r.headChH, 19.677584, T, 'BP6 GS4 wind from 45, aspect 95, 30 degree slope: head ROS ch/h');
  near(r.lw, 1.375624, T, 'BP6 GS4 same case: length-to-width ratio');
  near(r.sigma, 1631.128734, T, 'BP6 GS4 characteristic SAV');
  near(r.mxLive * 100, 137.968551, T, 'BP6 GS4 live moisture of extinction %');
  near(r.fb.cat.live.mois * 100, 85.874007, T, 'BP6 GS4 characteristic live moisture %');
  near(r.fb.cat.dead.mois * 100, 6.005463, T, 'BP6 GS4 characteristic dead moisture %');
  r = F.surfaceFire({ ...gs4, slopePct: 30, aspectDeg: 180, windFromDeg: 270 });
  near(r.headChH, 7.091665, T, 'BP6 GS4 cross-slope wind: head ROS ch/h');
  r = F.surfaceFire({ ...gs4, slopePct: 30, aspectDeg: 215, windFromDeg: 45 });
  near(r.headChH, 4.113265, T, 'BP6 GS4 wind from 45, aspect 215: head ROS ch/h');
  r = F.surfaceFire({ ...gs4, slopePct: 30, aspectDeg: 5, windFromDeg: 45 });
  near(r.headChH, 8.503960, T, 'BP6 GS4 wind from 45, aspect 5: head ROS ch/h');
  r = F.surfaceFire({ ...gs4, m1: 3, m10: 4, m100: 5, herb: 30, woody: 60, slopePct: 30, aspectDeg: 180, windFromDeg: 180 });
  near(r.headChH, 15.023945, T, 'BP6 GS4 D1L1 moisture scenario: head ROS ch/h');
  r = F.surfaceFire({ ...gs4, m1: 6, m10: 7, m100: 8, herb: 90, woody: 120, slopePct: 30, aspectDeg: 180, windFromDeg: 180 });
  near(r.headChH, 1.978840, T, 'BP6 GS4 D2L3 moisture scenario: head ROS ch/h');
  r = F.surfaceFire({ ...gs4, wind20Mph: 15, slopePct: slopeFromDeg(30), aspectDeg: 95, windFromDeg: 45 });
  near(r.lw, 1.519936, T, 'BP6 GS4 15 mi/h 20-ft wind: length-to-width ratio');
  r = F.surfaceFire({ ...gs4, model: '4', slopePct: slopeFromDeg(30), aspectDeg: 0, windFromDeg: 90, canopyCoverPct: 40 });
  near(r.headChH, 46.631688, T, 'BP6 FM4, wind from 90, aspect 0, 30 degree slope, 40% cover: head ROS ch/h');
  // Ellipse: GS4, 5 mi/h direct midflame, no slope.
  r = F.surfaceFire({ ...gs4, midflameMph: 5, slopePct: 0, minutes: 3.5869124 });
  near(r.lw, 1.590064, T, 'BP6 GS4 5 mi/h midflame: length-to-width ratio');
  near(r.shape.a / 66, 1.0, T, 'BP6 ellipse semi-major axis at 3.5869124 min, ch');
  near(r.shape.b / 66, 0.628905, T, 'BP6 ellipse semi-minor axis, ch');
  near(r.shape.c / 66, 0.777482, T, 'BP6 ellipse center offset from ignition, ch');
  near(r.head / r.back, 7.988029, T, 'BP6 heading to backing ratio');
  const s1 = F.ellipseAt(r.head, r.back, r.lw, 60);
  near(s1.area / F.FT2_PER_ACRE, 55.283555, T, 'BP6 fire area after 1 h, acres');
  near(s1.perimeter / 66, 86.71476, T, 'BP6 fire perimeter after 1 h, ch');
  // Wind limit: FM1, 6/7/8/60/90, 20 mi/h midflame, flat and 30 % slope.
  const fm1 = { model: '1', m1: 6, m10: 7, m100: 8, herb: 60, woody: 90, midflameMph: 20, windFromDeg: 0, aspectDeg: 0 };
  near(F.surfaceFire({ ...fm1, slopePct: 0 }).head, 1747.279440, T, 'BP6 FM1 20 mi/h, limit off: ROS ft/min');
  const lim = F.surfaceFire({ ...fm1, slopePct: 0, windLimit: 'original' });
  near(F.windLimit(lim.IR, 'original'), 743.5194, T, 'BP6 FM1 wind limit 0.9 IR, ft/min');
  near(lim.head, 297.099053, T, 'BP6 FM1 20 mi/h, limit on: ROS ft/min');
  ok(lim.windLimited, 'FM1 at 20 mi/h midflame exceeds the limit');
  near(F.surfaceFire({ ...fm1, slopePct: 30 }).head, 1764.333376, T, 'BP6 FM1 20 mi/h, 30% slope, limit off');
  near(F.surfaceFire({ ...fm1, slopePct: 30, windLimit: 'original' }).head, 297.099053, T, 'BP6 FM1 20 mi/h, 30% slope, limit on');
  ok(F.surfaceFire({ ...fm1, slopePct: 0 }).windLimitMode === 'off', 'wind limit is off by default (as in BehavePlus 6)');
}

// ── fuel model table ────────────────────────────────────────────────────
{
  const codes = Object.keys(F.FUEL_MODELS);
  ok(codes.length === 53, `53 fuel models (13 + 40), got ${codes.length}`);
  ok(codes.filter(c => F.FUEL_MODELS[c].group === 'anderson').length === 13, '13 Anderson models');
  const dyn = codes.filter(c => F.FUEL_MODELS[c].dynamic).sort().join(',');
  ok(dyn === 'GR1,GR2,GR3,GR4,GR5,GR6,GR7,GR8,GR9,GS1,GS2,GS3,GS4,SH1,SH9,TU1,TU3', `dynamic models: ${dyn}`);
  ok(F.FUEL_MODELS.GR6.heat === 9000 && codes.filter(c => F.FUEL_MODELS[c].heat !== 8000).join() === 'GR6', 'heat content 8000 Btu/lb except GR6 (9000)');
  for (const c of codes) {
    const m = F.FUEL_MODELS[c];
    ok(m.depth > 0 && m.mxDead >= 12 && m.mxDead <= 40 && m.tons.d1 > 0 && m.sav.d1 >= 750, `${c} has sane depth, Mx, 1-h load and SAV`);
    if (m.tons.herb > 0) ok(m.sav.herb > 0, `${c} herb load has a SAV`);
    if (m.tons.woody > 0) ok(m.sav.woody > 0, `${c} woody load has a SAV`);
  }
  // Spot values (tons/ac, as published)
  const t = (c) => F.FUEL_MODELS[c].tons;
  ok(t('GR2').d1 === 0.10 && t('GR2').herb === 1.0 && F.FUEL_MODELS.GR2.depth === 1.0 && F.FUEL_MODELS.GR2.mxDead === 15, 'GR2 row');
  ok(t('13').d1 === 7.01 && t('13').d10 === 23.04 && t('13').d100 === 28.05, 'FM13 row');
  ok(t('SH5').d1 === 3.6 && F.FUEL_MODELS.SH5.sav.d1 === 750 && F.FUEL_MODELS.SH5.depth === 6.0, 'SH5 row');
  ok(t('TL3').d100 === 2.8 && F.FUEL_MODELS.TL3.mxDead === 20, 'TL3 row');
  close(0.74 * F.TONS_AC_TO_LB_FT2, 0.033976, 1e-6, 'tons/ac to lb/ft2 (FM1 1-h load)');
  ok(F.fuelModel('fm1') === F.FUEL_MODELS['1'] && F.fuelModel('gr2') === F.FUEL_MODELS.GR2 && F.fuelModel('XX9') === null, 'fuelModel lookup');
}

// ── dynamic load transfer ───────────────────────────────────────────────
{
  close(F.herbCuring(30), 1, 1e-12, 'herb at 30% is fully cured'); close(F.herbCuring(10), 1, 1e-12, 'below 30% stays fully cured');
  close(F.herbCuring(120), 0, 1e-12, 'herb at 120% is uncured'); close(F.herbCuring(200), 0, 1e-12, 'above 120% stays uncured');
  close(F.herbCuring(75), 0.5, 1e-12, 'linear between (75% gives 0.5)');
  const p = F.particles(F.FUEL_MODELS.GR2, { m1: 5, m10: 6, m100: 7, herb: 60, woody: 90 });
  const dh = p.list.find(x => x.cls === 'dherb'), lh = p.list.find(x => x.cls === 'herb');
  close(dh.load + lh.load, 1.0 * F.TONS_AC_TO_LB_FT2, 1e-12, 'transfer conserves herb load');
  close(dh.mois, 0.05, 1e-12, 'dead herb takes the 1-h moisture');
  ok(F.particles(F.FUEL_MODELS.SH5, { m1: 5, m10: 6, m100: 7, herb: 30, woody: 90 }).cured === 0, 'static models do not transfer');
}

// ── internal consistency ────────────────────────────────────────────────
const gr2 = (o = {}) => F.surfaceFire({ model: 'GR2', m1: 5, herb: 60, woody: 90, wind20Mph: 10, windFromDeg: 180, slopePct: 0, aspectDeg: 0, minutes: 60, ...o });
{
  // monotonic in wind, slope, moisture
  let prev = -1;
  for (const w of [0, 2, 5, 10, 15, 20, 30]) { const r = gr2({ wind20Mph: w }); ok(r.head > prev, `ROS rises with wind (${w} mi/h)`); prev = r.head; }
  prev = -1;
  for (const s of [0, 10, 20, 40, 60, 100]) { const r = gr2({ wind20Mph: 0, slopePct: s }); ok(r.head > prev, `ROS rises with slope (${s}%)`); prev = r.head; }
  prev = Infinity;
  for (const m of [2, 4, 6, 8, 10, 12, 14]) { const r = gr2({ m1: m }); ok(r.head < prev, `ROS falls as 1-h moisture rises (${m}%)`); prev = r.head; }
  prev = Infinity;
  for (const m of [30, 60, 90, 120]) { const r = gr2({ herb: m }); ok(r.head < prev, `ROS falls as grass greens (herb ${m}%)`); prev = r.head; }
  // zero spread at or above dead moisture of extinction (no live load left to carry it)
  for (const code of ['1', '3', '8', '9', 'TL3', 'SB1']) {
    const mx = F.FUEL_MODELS[code].mxDead;
    const at = F.surfaceFire({ model: code, m1: mx, m10: mx, m100: mx, wind20Mph: 10, minutes: 60 });
    ok(at.head === 0 && at.IR === 0 && at.flame === 0, `${code}: no spread at Mx (${mx}%)`);
    const below = F.surfaceFire({ model: code, m1: mx - 2, m10: mx - 2, m100: mx - 2, wind20Mph: 10, minutes: 60 });
    ok(below.head > 0, `${code}: spreads just below Mx`);
  }
  // GR2 fully cured at 1-h moisture of extinction: no spread
  ok(gr2({ m1: 15, m10: 15, m100: 15, herb: 30 }).head === 0, 'GR2 cured at 15% dead moisture: no spread');
  // reaction intensity independent of wind and slope; R0 too
  const a = gr2({ wind20Mph: 0 }), b = gr2({ wind20Mph: 20, slopePct: 40 });
  close(a.IR, b.IR, 1e-9, 'IR does not depend on wind or slope'); close(a.R0, b.R0, 1e-12, 'R0 does not depend on wind or slope');
  close(a.head, a.R0, 1e-12, 'no wind, no slope: head = R0');
  close(a.lw, 1, 1e-12, 'no wind, no slope: circle (L/W = 1)');
  close(a.back, a.head, 1e-12, 'circle: backing = head');
}
{
  // vector combination: aligned wind and slope add, opposed subtract
  const base = { model: 'GR2', m1: 5, herb: 60, midflameMph: 4, slopePct: 40, aspectDeg: 180 }; // upslope = north
  const up = F.surfaceFire({ ...base, windFromDeg: 180 });   // wind toward north (upslope)
  const down = F.surfaceFire({ ...base, windFromDeg: 0 });   // wind toward south (downslope)
  close(up.phiE, up.phiW + up.phiS, 1e-12, 'wind upslope (0 deg apart): phiE = phiW + phiS');
  close(down.phiE, Math.abs(up.phiW - up.phiS), 1e-12, 'wind downslope (180 deg apart): phiE = |phiW - phiS|');
  close(up.dirMaxDeg, 0, 1e-9, 'upslope wind: head runs north (upslope)');
  ok(Math.abs(down.dirMaxDeg - (up.phiW > up.phiS ? 180 : 0)) < 1e-9, 'downslope wind: head follows the larger of wind and slope');
  const cross = F.surfaceFire({ ...base, windFromDeg: 270 });
  close(cross.phiE, Math.hypot(cross.phiW, cross.phiS), 1e-12, 'cross-slope (90 deg): phiE = hypot(phiW, phiS)');
  ok(cross.dirMaxDeg > 0 && cross.dirMaxDeg < 90, 'cross-slope wind from the west, upslope north: head between N and E');
  const flat = F.surfaceFire({ ...base, slopePct: 0, windFromDeg: 225 });
  close(flat.dirMaxDeg, 45, 1e-9, 'flat ground: head runs downwind (from 225 goes toward 45)');
  // effective wind speed: flat ground equals the midflame wind
  close(flat.UeMph, 4, 1e-9, 'flat ground: effective wind = midflame wind');
}
{
  // wind adjustment factor
  close(F.windAdjustment({ depthFt: 1 }).waf, 1.83 / Math.log(20.36 / 0.13), 1e-12, 'unsheltered WAF, 1 ft bed');
  near(F.windAdjustment({ depthFt: 1 }).waf, 0.362, 0.5, 'unsheltered WAF for a 1 ft bed is about 0.36');
  ok(!F.windAdjustment({ depthFt: 1, canopyCoverPct: 10, canopyHtFt: 30, crownRatio: 0.5 }).sheltered, '10% cover: crown fill 0.017 is unsheltered');
  const sh = F.windAdjustment({ depthFt: 1, canopyCoverPct: 50, canopyHtFt: 30, crownRatio: 0.5 });
  ok(sh.sheltered && Math.abs(sh.crownFill - 0.25 / 3) < 1e-12, '50% cover, crown ratio 0.5: sheltered, crown fill 0.0833');
  close(sh.waf, 0.555 / (Math.sqrt(0.25 / 3 * 30) * Math.log((20 + 10.8) / 3.9)), 1e-12, 'sheltered WAF formula');
  ok(!F.windAdjustment({ depthFt: 1, canopyCoverPct: 80, canopyHtFt: 5, crownRatio: 0.5 }).sheltered, 'canopy under 6 ft is unsheltered');
  ok(F.windAdjustment({ depthFt: 6 }).waf > F.windAdjustment({ depthFt: 0.2 }).waf, 'deeper beds get more of the 20-ft wind');
  close(gr2({ waf: 0.4 }).midflameMph, 4, 1e-12, 'WAF override');
}
{
  // ellipse geometry identities
  for (const lw of [1, 1.5, 2.5, 4, 8]) {
    const e = F.eccentricity(lw), head = 30, back = F.backingRate(head, lw), s = F.ellipseAt(head, back, lw, 60);
    close(s.c, s.a * e, 1e-9, `ignition at the rear focus (c = a e), L/W ${lw}`);
    close(s.a / s.b, lw, 1e-9, `a/b = L/W ${lw}`);
    close(s.forward + s.backing, 2 * s.a, 1e-9, `length = forward + backing, L/W ${lw}`);
    close(s.area, Math.PI * s.a * s.b, 1e-6, `area = pi a b, L/W ${lw}`);
    ok(s.perimeter >= Math.PI * (s.a + s.b) - 1e-9 && s.perimeter <= Math.PI * Math.sqrt(2 * (s.a * s.a + s.b * s.b)) + 1e-9, `perimeter between pi (a + b) and pi sqrt(2 (a^2 + b^2)), L/W ${lw}`);
  }
  close(F.ellipsePerimeter(10, 10), 2 * Math.PI * 10, 1e-9, 'circle perimeter = 2 pi r');
  close(F.lengthToWidth(0), 1, 1e-12, 'L/W 1 at no wind');
  ok(F.lengthToWidth(100) === 8, 'L/W capped at 8');
  let p = 0; for (const u of [0, 2, 5, 10, 20, 30]) { const v = F.lengthToWidth(u); ok(v >= p, `L/W rises with wind (${u})`); p = v; }
  // flank rate = half width per unit time
  const r = gr2();
  close(r.flank, (r.head + r.back) / (2 * r.lw), 1e-12, 'flank ROS = (head + back) / (2 L/W)');
  close(r.shape.flanking, r.flank * r.minutes, 1e-9, 'flanking distance = flank ROS x time');
}
{
  // GeoJSON ellipse: ignition at the rear focus, oriented by the direction of max spread
  const origin = { lat: 32.6, lon: -96.3 };
  const r = gr2({ windFromDeg: 270 }); // head toward east
  const gj = F.spreadGeoJSON(origin, r, { fractions: [0.25, 0.5, 0.75, 1], steps: 180 });
  ok(gj.type === 'FeatureCollection' && gj.features.length === 4, 'four rings');
  ok(gj.features[0].properties.kind === 'ellipse' && gj.features[0].properties.fraction === 1, 'full-time ellipse comes first');
  const ring = gj.features[0].geometry.coordinates[0];
  ok(ring.length === 181 && ring[0][0] === ring[180][0] && ring[0][1] === ring[180][1], 'ring is closed');
  let s2 = 0; for (let i = 0; i < ring.length - 1; i++) s2 += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  ok(s2 > 0, 'exterior ring is counterclockwise (RFC 7946)');
  const ftE = (lon) => (lon - origin.lon) * 111320 * Math.cos(origin.lat * Math.PI / 180) / F.M_PER_FT;
  const ftN = (lat) => (lat - origin.lat) * 110574 / F.M_PER_FT;
  const xs = ring.map(c => ftE(c[0])), ys = ring.map(c => ftN(c[1]));
  near(Math.max(...xs), r.shape.forward, 0.05, 'east-most point is the head, forward distance from ignition');
  near(-Math.min(...xs), r.shape.backing, 0.05, 'west-most point is the back, backing distance from ignition');
  near(Math.max(...ys), r.shape.b, 0.05, 'north-most point is half the width');
  // polygon area in ft2 vs pi a b
  let A = 0; for (let i = 0; i < xs.length - 1; i++) A += xs[i] * ys[i + 1] - xs[i + 1] * ys[i];
  near(A / 2, r.shape.area, 0.1, 'polygon area matches pi a b');
  const half = gj.features.find(f => f.properties.fraction === 0.5);
  near(half.properties.areaAcres, gj.features[0].properties.areaAcres / 4, 1e-6, 'area grows with time squared');
  ok(F.spreadGeoJSON(origin, gr2({ m1: 20, m10: 20, m100: 20, herb: 30 })).features.length === 0, 'no spread: empty collection');
  ok(F.spreadGeoJSON(null, r).features.length === 0, 'no origin: empty collection');
  // heading north-east
  const ne = F.spreadGeoJSON(origin, gr2({ windFromDeg: 225 }), { steps: 360 }).features[0].geometry.coordinates[0];
  let far = null, fd = -1; for (const c of ne) { const d = Math.hypot(ftE(c[0]), ftN(c[1])); if (d > fd) { fd = d; far = c; } }
  near(Math.atan2(ftE(far[0]), ftN(far[1])) * 180 / Math.PI, 45, 1, 'farthest point lies in the direction of max spread (NE)');
}
{
  // intensity, flame length, units, hauling chart
  const r = gr2();
  close(r.HPA, r.IR * 384 / r.sigma, 1e-9, 'heat per unit area = IR x 384/sigma');
  close(r.intensity, r.HPA * r.head / 60, 1e-9, 'Byram intensity = HPA x ROS / 60');
  close(r.flame, 0.45 * Math.pow(r.intensity, 0.46), 1e-12, 'Byram flame length');
  close(F.intensityFromFlame(F.flameLength(500)), 500, 1e-9, 'flame length inverts to intensity');
  close(r.headChH, r.head * 60 / 66, 1e-12, 'ft/min to ch/h');
  close(F.CHH_PER_FTMIN * 66 / 60, 1, 1e-12, 'chain is 66 ft');
  ok(F.haulingClass(3.9, 90).n === 1 && F.haulingClass(4, 110).n === 2 && F.haulingClass(7.9, 480).n === 2 && F.haulingClass(8, 520).n === 3 && F.haulingClass(11, 1100).n === 4, 'hauling chart classes at 4, 8, 11 ft');
  ok(F.haulingClass(5, 1200).byIntensity === 4, 'intensity band reported alongside');
  ok(F.compass(0) === 'N' && F.compass(90) === 'E' && F.compass(202) === 'SSW' && F.compass(359) === 'N', 'compass points');
  close(F.defaultTimelag(6).m10, 7, 0, '10-h default = 1-h + 1'); close(F.defaultTimelag(6).m100, 8, 0, '100-h default = 1-h + 2');
  const d = gr2({ m10: undefined, m100: undefined });
  ok(d.moist.m10 === 6 && d.moist.m100 === 7, 'surfaceFire fills 10-h and 100-h from 1-h when not given');
  // wind limits
  ok(F.windLimit(1000, 'off') === Infinity && Math.abs(F.windLimit(1000, 'original') - 900) < 1e-9 && Math.abs(F.windLimit(1000, 'revised') - 968) < 1e-9, 'wind limit forms');
  const hi = gr2({ wind20Mph: 60, windLimit: 'original' });
  ok(hi.windLimited && Math.abs(hi.UeFtMin - 0.9 * hi.IR) < 1e-6, 'limited effective wind equals the limit');
  ok(gr2({ wind20Mph: 60 }).head > hi.head, 'turning the limit off allows a faster head');
  let threw = false; try { F.surfaceFire({ model: 'ZZ9', m1: 5 }); } catch { threw = true; }
  ok(threw, 'unknown fuel model throws');
}
// every model runs and gives finite, non-negative output
for (const c of F.FUEL_ORDER) {
  const r = F.surfaceFire({ model: c, m1: 6, herb: 60, woody: 90, wind20Mph: 10, slopePct: 20, aspectDeg: 180, windFromDeg: 200, minutes: 60 });
  ok([r.head, r.back, r.flank, r.intensity, r.flame, r.HPA, r.IR, r.lw, r.shape.area].every(v => Number.isFinite(v) && v >= 0) && r.back <= r.head && r.flank <= r.head, `${c} runs and is ordered head >= flank, back`);
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
