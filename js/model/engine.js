// Scenario engine: source → dispersion / fire / explosion → threat zones.
import { roughnessToUrbanFraction, sigmaTheta, kgm3ToPpm, ppmToKgm3 } from './atmosphere.js';
import { directSource, puddleSource, tankSource } from './source.js';
import { buildProfile, buildTrajectory, rasterise, timeHistory, indoorHistory, erf } from './dispersion.js';
import { contourPolygons } from './contour.js';
import { poolFire, jetFire, fireball, thermalZones } from './fire.js';
import { tntEquivalent, blastZones } from './explosion.js';
import { gasDensity } from './thermo.js';

export const HAZARDS = {
  toxic: 'Toxic vapour cloud',
  flammable: 'Flammable area (flash fire)',
  vce: 'Vapour cloud explosion',
  poolfire: 'Pool fire',
  jetfire: 'Jet fire',
  fireball: 'BLEVE / fireball',
};

export function computeSource(chem, source, met) {
  switch (source.type) {
    case 'puddle': return puddleSource(chem, source, met);
    case 'tank': return tankSource(chem, source, met);
    default: return directSource(chem, { ...source, tempK: source.tempK ?? Math.max(chem.tb, met.tempK) });
  }
}

/**
 * Run a scenario. Inputs:
 *  chem, met {u10, windFromDeg, tempK, tempC, rh, cls, mixHeight, z0},
 *  source {type, ...}, hazard, levels [{name, value, color}] (ppm | kW/m² | psi),
 *  env {terrain, roughness} samplers in local ENU metres (optional), options.
 */
export function runScenario({ chem, met, source, hazard, levels, env = {}, options = {} }) {
  const t0 = performance.now();
  const warnings = [];
  const src = computeSource(chem, source, met);
  const notes = [...src.notes];
  const result = { hazard, src, notes, warnings, levels, met, chem };

  if (met.u10 < 1) warnings.push('Wind speed below 1 m/s: Gaussian and dense-gas models are unreliable in calm/meandering conditions; the cloud may pool and drift unpredictably.');
  if (met.u10 > 20) warnings.push('Very high wind speed — check input units.');

  // ── Fire & explosion hazards that do not need dispersion ──
  if (hazard === 'poolfire') {
    if (!src.puddle) throw new Error('Pool fire needs a puddle or a liquid tank release.');
    const pf = poolFire(chem, src.puddle, met);
    const tz = thermalZones(pf, levels, Math.min(pf.burnTime ?? 60, 60));
    Object.assign(result, { fire: pf, thermal: tz, kind: 'radial', center: [0, 0] });
    notes.push(...pf.notes);
    return finish(result, t0);
  }
  if (hazard === 'jetfire') {
    const rate = src.dischargeRate ?? src.rate;
    const jf = jetFire(chem, rate, met);
    const tz = thermalZones(jf, levels, 60);
    Object.assign(result, { fire: jf, thermal: tz, kind: 'radial', center: [0, 0] });
    notes.push(...jf.notes);
    return finish(result, t0);
  }
  if (hazard === 'fireball') {
    const mass = source.fireballMass ?? src.inventory;
    const fb = fireball(chem, mass, met, { burstPressureMPa: options.burstPressureMPa });
    const tz = thermalZones(fb, levels, fb.duration);
    Object.assign(result, { fire: fb, thermal: tz, kind: 'radial', center: [0, 0] });
    notes.push(...fb.notes);
    if (!src.liquefied && source.type === 'tank') warnings.push('BLEVE is credible mainly for liquefied gases or superheated liquids in a pressurised container.');
    return finish(result, t0);
  }
  if (hazard === 'explosive') {
    const W = source.mass * (options.tntFactor ?? 1);
    const bz = blastZones(W, levels, true);
    Object.assign(result, { blast: { W, zones: bz }, kind: 'radial', center: [0, 0] });
    notes.push(`TNT-equivalent mass ${W.toFixed(0)} kg (surface burst, hemispherical; Kinney–Graham).`);
    return finish(result, t0);
  }

  // ── Dispersion ──
  const z0Src = env.roughness ? env.roughness.z0(0, 0) : (met.z0 ?? 0.1);
  const ufSrc = roughnessToUrbanFraction(z0Src);
  const metX = { ...met, urbanFraction: ufSrc };
  const dirTo = ((met.windFromDeg + 180) % 360) * Math.PI / 180;
  const w = [Math.sin(dirTo), Math.cos(dirTo)];
  const sCap = options.maxDistance ?? 25000;

  // path-averaged urban fraction (straight-line first pass)
  let urbanAt = () => ufSrc;
  if (env.roughness && options.useRoughness !== false) {
    const cache = new Map();
    const pathAvg = (x, pts) => {
      const k = Math.round(Math.log(Math.max(x, 1)) * 40);
      if (cache.has(k)) return cache.get(k);
      const n = 24; let acc = 0;
      for (let i = 0; i < n; i++) {
        const d = x * (i + 0.5) / n;
        const [e, nn] = pts ? pts(d) : [w[0] * d, w[1] * d];
        acc += roughnessToUrbanFraction(env.roughness.z0(e, nn));
      }
      const v = acc / n; cache.set(k, v); return v;
    };
    urbanAt = (x) => pathAvg(x);
  }

  const locLevels = levels.map(l => l.value);
  const minLoc = Math.min(...locLevels);
  let profile = buildProfile(chem, src, metX, { denseMode: options.denseMode, urbanAt, sMax: sCap * 1.2, receptorHeight: options.receptorHeight });
  let sEnd = Math.max(profile.distanceTo(minLoc) * 1.08, 80);
  sEnd = Math.min(sEnd, sCap);
  let traj = buildTrajectory(profile, metX, env.terrain && options.useTerrain !== false ? env.terrain : null, { sEnd, steer: options.steer });
  // second pass: roughness along the actual (possibly curved) path
  if (env.roughness && options.useRoughness !== false) {
    const pts = traj.pts;
    const along = (d) => { const k = Math.min(pts.length - 1, Math.max(0, Math.round(d / traj.ds))); return [pts[k].e, pts[k].n]; };
    const cache = new Map();
    urbanAt = (x) => {
      const k = Math.round(Math.log(Math.max(x, 1)) * 40);
      if (cache.has(k)) return cache.get(k);
      const n = 24; let acc = 0;
      for (let i = 0; i < n; i++) { const [e, nn] = along(Math.min(x, sEnd) * (i + 0.5) / n); acc += roughnessToUrbanFraction(env.roughness.z0(e, nn)); }
      const v = acc / n; cache.set(k, v); return v;
    };
    profile = buildProfile(chem, src, metX, { denseMode: options.denseMode, urbanAt, sMax: sCap * 1.2, receptorHeight: options.receptorHeight });
    sEnd = Math.min(Math.max(profile.distanceTo(minLoc) * 1.08, 80), sCap);
    traj = buildTrajectory(profile, metX, env.terrain && options.useTerrain !== false ? env.terrain : null, { sEnd, steer: options.steer });
  }
  notes.push(...profile.notes);
  if (!profile.useDense) notes.push(`Gaussian ${src.instantaneous ? 'puff' : 'plume'} model, stability ${met.cls}, transport wind ${profile.uPlume.toFixed(1)} m/s.`);
  notes.push(`Surface roughness at source z₀ ≈ ${z0Src.toFixed(2)} m → dispersion blend ${(ufSrc * 100).toFixed(0)} % urban.`);

  const grid = rasterise(profile, traj, metX, env.terrain && options.useTerrain !== false ? env.terrain : null, { receptorHeight: options.receptorHeight });

  // Threat zones
  let zoneLevels = levels;
  const zones = zoneLevels.map(l => {
    const polys = contourPolygons(grid.ppm, grid.na, grid.nb, l.value);
    const enu = polys.map(p => p.map(r => r.map(([i, j]) => grid.toENU(grid.aMin + (i + 0.5) * grid.da, grid.bMin + (j + 0.5) * grid.db))));
    let area = 0;
    for (let k = 0; k < grid.ppm.length; k++) if (grid.ppm[k] >= l.value) area += grid.da * grid.db;
    let reach = 0;
    for (const p of enu) for (const [e, n] of p[0]) reach = Math.max(reach, Math.hypot(e, n));
    const d = profile.distanceTo(l.value);
    return { ...l, polys: enu, area, distance: Math.min(d, sCap), capped: d >= sCap * 0.999, reach };
  });
  const capped = zones.some(z => z.capped);
  if (capped) warnings.push(`At least one threat zone reaches the ${(sCap / 1000).toFixed(0)} km model limit — the true extent is greater; results this far out are highly uncertain.`);
  if (zones.some(z => z.distance > 10000)) warnings.push('Threat zone exceeds 10 km: wind field variations over this distance make straight-line or single-station predictions unreliable (ALOHA truncates at 10 km).');
  if (zones.some(z => z.distance > 0 && z.distance < 100)) warnings.push('Some zones are shorter than 100 m — near-source concentrations are sensitive to source geometry, buildings and jet momentum; treat as indicative.');
  if (profile.useDense && env.terrain && options.useTerrain !== false) notes.push('Dense cloud: blocked by rising ground and steered downslope (heuristic, see Methods).');

  // Wind-direction uncertainty envelope (± θ about the mean direction)
  // Wind-direction uncertainty half-angle: 2σθ, where σθ combines the stability-class turbulence value
  // with the hour-to-hour direction variability of the weather series (when available), in quadrature.
  const sStab = sigmaTheta(met.cls), sWx = options.sigmaThetaWx ?? 0;
  const thetaAuto = Math.min(45, Math.max(5, 2 * Math.hypot(sStab, sWx) * (met.u10 < 2 ? 1.5 : 1)));
  const theta = options.thetaDeg ?? thetaAuto;
  const thetaBasis = options.thetaDeg != null ? 'user-set'
    : `2 × σθ; σθ = ${sStab}° (class ${met.cls})${sWx ? ` ⊕ ${sWx.toFixed(1)}° hour-to-hour direction variability from the weather series` : ''}${met.u10 < 2 ? ', ×1.5 for light wind' : ''}`;

  // Flammable mass & VCE
  if (hazard === 'flammable' || hazard === 'vce') {
    const lelPpm = chem.lel * 1e4, uelPpm = (chem.uel ?? 100) * 1e4;
    let mass = 0, cx = 0, cy = 0;
    const toKg = (ppm) => ppmToKgm3(ppm, chem.mw, met.tempK);
    for (let i = 0; i < grid.na; i++) for (let j = 0; j < grid.nb; j++) {
      const c0 = grid.ppm[i * grid.nb + j];
      if (c0 < lelPpm) continue;
      const a = grid.aMin + (i + 0.5) * grid.da;
      const at = profile.at(Math.max(a, 1));
      const sz = at.sz;
      const zL = sz * Math.sqrt(2 * Math.log(c0 / lelPpm));
      const zU = c0 > uelPpm ? sz * Math.sqrt(2 * Math.log(c0 / uelPpm)) : 0;
      const col = toKg(c0) * sz * Math.sqrt(Math.PI / 2) * (erf(zL / (Math.SQRT2 * sz)) - erf(zU / (Math.SQRT2 * sz)));
      const m = col * grid.da * grid.db;
      const [e, n] = grid.toENU(a, grid.bMin + (j + 0.5) * grid.db);
      mass += m; cx += m * e; cy += m * n;
    }
    // A puff's swept footprint overstates the instantaneous cloud: rescale by σx / swept length
    const zLel = zones.find(z => Math.abs(z.value - lelPpm) < 1e-6) || { distance: profile.distanceTo(lelPpm) };
    if (src.instantaneous && zLel.distance > 0) {
      const sx = profile.at(zLel.distance / 2).sy;
      mass *= Math.min(1, Math.sqrt(2 * Math.PI) * sx / zLel.distance);
    }
    mass = Math.min(mass, src.mass);
    const center = mass > 0 ? [cx / Math.max(mass, 1e-9), cy / Math.max(mass, 1e-9)] : [0, 0];
    result.flammableMass = mass;
    if (hazard === 'vce') {
      const W = tntEquivalent(mass, chem.hc, options.yieldFrac ?? 0.03);
      const blastLevels = options.blastLevels;
      const bz = blastZones(W, blastLevels, true);
      result.blast = { W, zones: bz, center, yieldFrac: options.yieldFrac ?? 0.03 };
      notes.push(`Flammable mass in cloud ${mass.toFixed(1)} kg → TNT equivalent ${W.toFixed(1)} kg at ${((options.yieldFrac ?? 0.03) * 100).toFixed(0)} % yield; blast centred on the flammable cloud centroid.`);
      if (mass <= 0) warnings.push('No part of the cloud reaches the LEL — no vapour cloud explosion is predicted.');
    }
  }

  Object.assign(result, { kind: 'plume', profile, traj, grid, zones, theta, thetaBasis, sEnd });
  result.pointAnalysis = (e, n, ach = 0.5) => pointAnalysis(result, e, n, ach, env, options);
  return finish(result, t0);
}

function finish(r, t0) { r.elapsedMs = performance.now() - t0; return r; }

/** Concentration history (ppm) outdoors and indoors at a local ENU point. */
export function pointAnalysis(result, e, n, ach, env, options) {
  const { traj, profile, src, chem, met } = result;
  let best = Infinity, s = 0, off = 0, hPath = 0;
  const pts = traj.pts;
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const dx = q.e - p.e, dy = q.n - p.n, L2 = dx * dx + dy * dy;
    let t = ((e - p.e) * dx + (n - p.n) * dy) / L2; t = Math.max(0, Math.min(1, t));
    const px = p.e + t * dx, py = p.n + t * dy, d2 = (e - px) ** 2 + (n - py) ** 2;
    if (d2 < best) { best = d2; s = p.s + t * Math.sqrt(L2); off = Math.sqrt(d2); hPath = p.h; }
  }
  const beyond = s >= pts[pts.length - 1].s - 1;
  if (beyond) s += Math.sqrt(best); // past the modelled end, use straight-line continuation
  let vf = 1;
  if (env.terrain && options.useTerrain !== false) {
    const at = profile.at(Math.max(s, 1));
    const h = env.terrain.elev(e, n);
    if (at.dense) { const up = Math.max(0, h - hPath); vf = Math.exp(-up * up / (2 * at.sz * at.sz)); }
  }
  const out = timeHistory(profile, src, s, beyond ? 0 : off, vf, 3600, 360).map(p => ({ t: p.t, c: kgm3ToPpm(p.c, chem.mw, met.tempK) }));
  const ind = indoorHistory(out, ach);
  const peakOut = Math.max(...out.map(p => p.c)), peakIn = Math.max(...ind.map(p => p.c));
  const arrival = out.find(p => p.c > peakOut * 0.05)?.t ?? null;
  const dose = (arr) => arr.reduce((a, p, i) => i ? a + (p.c + arr[i - 1].c) / 2 * (p.t - arr[i - 1].t) : 0, 0) / 60; // ppm·min
  return { s, off, outdoor: out, indoor: ind, peakOut, peakIn, arrival, doseOut: dose(out), doseIn: dose(ind), distance: Math.hypot(e, n) };
}

export { gasDensity };
