// Source-term models. Each returns a SourceTerm:
// {
//   rate:      vapour release rate to the atmosphere used for dispersion (kg/s)
//   duration:  release duration (s)
//   mass:      total mass released to air (kg)
//   instantaneous: boolean
//   tempK:     temperature of the released vapour (K)
//   height:    release height (m)
//   diameter:  source diameter for initial spreading (m)
//   puddle:    {area, diameter, mass} if a pool forms (for pool-fire)
//   inventory: mass involved in the incident (kg) (for BLEVE/fireball)
//   timeline:  [{t, rate}] coarse release-rate history
//   notes:     [string] assumptions made
// }
import { R_GAS, P_ATM, G } from './atmosphere.js';
import { vaporPressure, flashFraction, diffusivityInAir, gasDensity } from './thermo.js';

const MAX_DURATION = 3600; // s — ALOHA convention: model the first hour

/** Direct release — user states the rate or the instantaneous mass. */
export function directSource(chem, p) {
  const notes = [];
  if (p.instantaneous) {
    const mass = p.mass;
    notes.push('Instantaneous release: whole mass airborne at t = 0 (puff).');
    return {
      rate: mass / 1, duration: 1, mass, instantaneous: true,
      tempK: p.tempK, height: p.height || 0, diameter: p.diameter || 1,
      inventory: mass, timeline: [{ t: 0, rate: mass }, { t: 1, rate: 0 }], notes,
    };
  }
  const duration = Math.min(p.duration, MAX_DURATION);
  if (p.duration > MAX_DURATION) notes.push('Release duration truncated to 60 min (model horizon).');
  const mass = p.rate * duration;
  return {
    rate: p.rate, duration, mass, instantaneous: false,
    tempK: p.tempK, height: p.height || 0, diameter: p.diameter || 1,
    inventory: p.totalMass ?? mass,
    timeline: [{ t: 0, rate: p.rate }, { t: duration, rate: p.rate }, { t: duration, rate: 0 }], notes,
  };
}

// Ground thermal properties: conductivity k (W/m·K), diffusivity α (m²/s)
export const GROUND_TYPES = {
  default: { label: 'Default soil', k: 0.96, alpha: 5.2e-7 },
  concrete: { label: 'Concrete', k: 1.28, alpha: 5.7e-7 },
  sandyDry: { label: 'Sandy, dry', k: 0.3, alpha: 2.3e-7 },
  moistSand: { label: 'Moist sandy', k: 0.6, alpha: 3.3e-7 },
  water: { label: 'Water surface', k: null, alpha: null, flux: 1.0e5 },
};

/**
 * Pool (puddle) evaporation.
 *  Non-boiling: Mackay & Matsugu (1973) mass-transfer coefficient.
 *  Boiling (cryogenic / liquefied gas): transient conduction from the ground
 *  (semi-infinite solid), or a fixed heat flux over water.
 * Returns the maximum 60 s average sustained rate — the same convention ALOHA uses.
 */
export function puddleSource(chem, p, wx) {
  const notes = [];
  const tAir = wx.tempK;
  const tLiq = p.liquidTempK ?? tAir;
  let area = p.area;
  if (!area) {
    const vol = p.mass / chem.rhol;
    area = vol / Math.max(p.depth ?? 0.01, 0.005);
    notes.push(`Pool area from volume ÷ depth (${((p.depth ?? 0.01) * 100).toFixed(1)} cm).`);
  }
  const D = Math.sqrt(4 * area / Math.PI);
  let rate;
  let tempK = tLiq;
  if (tLiq >= chem.tb) {
    // Boiling pool
    const ground = GROUND_TYPES[p.ground || 'default'];
    const tg = p.groundTempK ?? tAir;
    const dT = Math.max(tg - chem.tb, 1);
    if (ground.flux) {
      rate = ground.flux * area / chem.hvap;
      notes.push('Boiling pool on water: constant heat flux 100 kW/m² (cryogen-on-water literature range 30–150 kW/m²).');
    } else {
      const tAvg = 60;
      const qAvg = 2 * ground.k * dT / Math.sqrt(Math.PI * ground.alpha * tAvg); // W/m² averaged over 60 s
      rate = qAvg * area / chem.hvap;
      notes.push(`Boiling pool: ground conduction (${ground.label}), averaged over first 60 s.`);
    }
    tempK = chem.tb;
  } else {
    const u = Math.max(wx.u10, 0.5);
    const Dab = diffusivityInAir(chem.mw);
    const Sc = 1.5e-5 / Dab;
    const km = 0.0048 * u ** (7 / 9) * D ** (-1 / 9) * Sc ** (-2 / 3);
    const pv = vaporPressure(chem, tLiq);
    rate = km * area * pv * (chem.mw / 1000) / (R_GAS * tLiq);
    notes.push(`Evaporation: Mackay–Matsugu, k = ${km.toExponential(2)} m/s, Pv = ${(pv / 1000).toFixed(2)} kPa at ${(tLiq - 273.15).toFixed(1)} °C.`);
    notes.push('Pool temperature held at the stated liquid temperature (no evaporative-cooling energy balance) — conservative for volatile liquids.');
  }
  const mass = p.mass ?? Infinity;
  let duration = Math.min(mass / rate, MAX_DURATION);
  if (!isFinite(duration)) duration = MAX_DURATION;
  return {
    rate, duration, mass: rate * duration, instantaneous: false, tempK, height: 0, diameter: D,
    puddle: { area, diameter: D, mass: isFinite(mass) ? mass : rate * duration },
    inventory: isFinite(mass) ? mass : rate * duration,
    timeline: [{ t: 0, rate }, { t: duration, rate }, { t: duration, rate: 0 }], notes,
  };
}

/** Tank geometry → total volume (m³) and liquid head above the hole (m). */
export function tankGeometry(t) {
  let vol, liquidHeight;
  const fill = Math.min(Math.max(t.fill, 0), 1);
  if (t.shape === 'sphere') {
    const r = t.diameter / 2; vol = 4 / 3 * Math.PI * r ** 3;
    liquidHeight = solveSphereHeight(r, fill);
  } else if (t.shape === 'horizontal') {
    const r = t.diameter / 2; vol = Math.PI * r * r * t.length;
    liquidHeight = solveHorizCylHeight(r, fill);
  } else {
    const r = t.diameter / 2; vol = Math.PI * r * r * t.length;
    liquidHeight = fill * t.length;
  }
  return { volume: vol, liquidHeight };
}
function solveSphereHeight(r, f) {
  let lo = 0, hi = 2 * r;
  for (let i = 0; i < 50; i++) { const h = (lo + hi) / 2; const v = Math.PI * h * h * (3 * r - h) / 3; if (v / (4 / 3 * Math.PI * r ** 3) < f) lo = h; else hi = h; }
  return (lo + hi) / 2;
}
function solveHorizCylHeight(r, f) {
  let lo = 0, hi = 2 * r;
  for (let i = 0; i < 50; i++) {
    const h = (lo + hi) / 2;
    const a = r * r * Math.acos((r - h) / r) - (r - h) * Math.sqrt(2 * r * h - h * h);
    if (a / (Math.PI * r * r) < f) lo = h; else hi = h;
  }
  return (lo + hi) / 2;
}

/**
 * Tank release through a hole.
 *  - Gas-only tank: choked (or sub-sonic) isentropic orifice flow with isothermal blow-down.
 *  - Liquid below its boiling point: Bernoulli discharge → evaporating pool.
 *  - Liquefied gas stored under its own vapour pressure: Fauske equilibrium two-phase
 *    flow; flashed vapour + entrained aerosol (2× flash rule, capped at 100 %) airborne,
 *    remainder rains out to a boiling pool.
 */
export function tankSource(chem, t, wx) {
  const notes = [];
  const tK = t.tempK ?? wx.tempK;
  const geom = tankGeometry(t);
  const holeA = Math.PI * (t.holeDiameter / 2) ** 2;
  const Cd = t.cd ?? 0.61;
  const pAmb = P_ATM;
  const holeH = t.holeHeight ?? 0; // m above tank bottom

  const liquefied = t.contents === 'liquefied' || (t.contents !== 'gas' && tK > chem.tb);
  let inventory, rate, duration, airborneRate, puddle, tempK = tK, timeline;

  if (t.contents === 'gas') {
    const p = t.pressure ?? pAmb * 5;
    const rho = gasDensity(chem.mw, tK, p);
    inventory = rho * geom.volume;
    const g = chem.gamma || 1.3;
    const crit = (2 / (g + 1)) ** (g / (g - 1));
    let m0;
    if (pAmb / p <= crit) {
      m0 = Cd * holeA * p * Math.sqrt(g * (chem.mw / 1000) / (R_GAS * tK) * (2 / (g + 1)) ** ((g + 1) / (g - 1)));
      notes.push('Gas discharge: choked (sonic) flow at the hole.');
    } else {
      const r = pAmb / p;
      m0 = Cd * holeA * p * Math.sqrt(2 * (chem.mw / 1000) / (R_GAS * tK) * g / (g - 1) * (r ** (2 / g) - r ** ((g + 1) / g)));
      notes.push('Gas discharge: sub-sonic orifice flow.');
    }
    // Isothermal blow-down, exponential decay with τ = m/ṁ0; report mean of first 60 s
    const tau = inventory / m0;
    const avg60 = inventory * (1 - Math.exp(-60 / tau)) / 60;
    rate = Math.min(m0, avg60);
    duration = Math.min(MAX_DURATION, 3 * tau);
    airborneRate = rate;
    timeline = [0, 0.25, 0.5, 1, 2, 3].map(k => ({ t: Math.min(k * tau, MAX_DURATION), rate: m0 * Math.exp(-Math.min(k * tau, MAX_DURATION) / tau) }));
    notes.push(`Initial rate ${m0.toFixed(2)} kg/s, blow-down time constant ${tau.toFixed(0)} s; dispersion uses mean of first 60 s.`);
  } else {
    const liqVol = geom.volume * t.fill;
    inventory = liqVol * chem.rhol;
    const head = Math.max(geom.liquidHeight - holeH, 0);
    if (head <= 0) notes.push('Hole is above the liquid level — vapour-space release only (approximated as liquid at zero head).');
    if (liquefied && head <= 0) {
      // Vapour-space release: saturated vapour vents through the hole (choked when pSat ≥ ~1.9 atm);
      // boiling of the liquid keeps the pressure up. Rate held at the initial value (conservative).
      const pSat = Math.max(vaporPressure(chem, tK), pAmb * 1.0001);
      const g = chem.gamma || 1.3;
      const crit = (2 / (g + 1)) ** (g / (g - 1));
      const r = pAmb / pSat;
      const m0 = r <= crit
        ? Cd * holeA * pSat * Math.sqrt(g * (chem.mw / 1000) / (R_GAS * tK) * (2 / (g + 1)) ** ((g + 1) / (g - 1)))
        : Cd * holeA * pSat * Math.sqrt(2 * (chem.mw / 1000) / (R_GAS * tK) * g / (g - 1) * (r ** (2 / g) - r ** ((g + 1) / g)));
      rate = Math.max(m0, 1e-6);
      airborneRate = rate;
      duration = Math.min(MAX_DURATION, inventory / rate);
      notes.length = 0;
      notes.push(`Liquefied gas, hole above the liquid level: saturated vapour release at Psat ${(pSat / 1000).toFixed(0)} kPa, ${rate.toFixed(2)} kg/s (${r <= crit ? 'choked' : 'sub-sonic'}). Auto-refrigeration would lower this over time — held constant here (conservative).`);
    } else if (liquefied) {
      const pSat = Math.max(vaporPressure(chem, tK), pAmb);
      const vg = R_GAS * tK / (pSat * chem.mw / 1000);
      const vfg = vg - 1 / chem.rhol;
      const Germ = chem.hvap / vfg * Math.sqrt(1 / (chem.cpl * tK)); // kg/(m²·s)
      const Gliq = Math.sqrt(2 * chem.rhol * (chem.rhol * G * head));
      // Two-phase mass flux with liquid-head contribution: G² = G_ERM² + 2ρ²gh
      const m0 = Cd * holeA * Math.sqrt(Germ ** 2 + Gliq ** 2);
      rate = m0;
      const F = flashFraction(chem, tK);
      const airborne = Math.min(1, 2 * F);
      airborneRate = rate * airborne;
      notes.push(`Liquefied gas: Fauske ERM two-phase flux ${Germ.toFixed(0)} kg/m²s at Psat ${(pSat / 1000).toFixed(0)} kPa.`);
      notes.push(`Flash fraction ${(F * 100).toFixed(1)} %; airborne fraction (flash + aerosol, 2×F rule) ${(airborne * 100).toFixed(0)} %.`);
      duration = Math.min(MAX_DURATION, inventory / rate);
      const rain = rate * (1 - airborne) * duration;
      if (rain > 0.01) {
        const pd = puddleSource(chem, { mass: rain, depth: 0.01, ground: t.ground, liquidTempK: chem.tb }, wx);
        const extra = Math.min(pd.rate, rate * (1 - airborne));
        airborneRate += extra;
        puddle = pd.puddle;
        notes.push(`Rain-out ${rain.toFixed(0)} kg forms a boiling pool contributing ≈ ${extra.toFixed(2)} kg/s.`);
      }
      tempK = chem.tb;
    } else {
      const pTop = t.pressure ?? pAmb;
      const m0 = Cd * holeA * Math.sqrt(2 * chem.rhol * (pTop - pAmb) + 2 * chem.rhol ** 2 * G * head);
      rate = Math.max(m0, 1e-6);
      duration = Math.min(MAX_DURATION, 2 * inventory / rate); // gravity drain ≈ 2·M/ṁ0
      const spilled = Math.max(Math.min(inventory, rate * duration / 2), 1e-3);
      notes.push(`Liquid discharge (Bernoulli), initial rate ${m0.toFixed(2)} kg/s; ${spilled.toFixed(0)} kg spilled.`);
      const pd = puddleSource(chem, { mass: spilled, area: t.maxPoolArea || undefined, depth: 0.005, ground: t.ground, liquidTempK: tK }, wx);
      airborneRate = pd.rate;
      duration = pd.duration;
      puddle = pd.puddle;
      notes.push(...pd.notes);
      if (!t.maxPoolArea) notes.push('Pool spreads unconfined to 0.5 cm depth (enter a dike/max pool area to confine).');
    }
    timeline = [{ t: 0, rate: airborneRate }, { t: duration, rate: airborneRate }, { t: duration, rate: 0 }];
  }
  return {
    rate: airborneRate, dischargeRate: rate, duration, mass: airborneRate * duration,
    instantaneous: false, tempK, height: t.releaseHeight ?? holeH, diameter: Math.max(t.holeDiameter * 10, 1),
    puddle, inventory, tank: geom, liquefied, timeline, notes,
  };
}
