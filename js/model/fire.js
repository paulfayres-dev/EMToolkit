// Fire models: pool fire, jet fire, BLEVE / fireball, plus burn-injury probits.
import { transmissivity, G, airDensity } from './atmosphere.js';

/** Eisenberg (1975) burn-lethality probit: Y = −14.9 + 2.56 ln(t·q^(4/3)·1e-4), q in W/m², t in s. */
export function burnProbit(qWm2, tSec) {
  return -14.9 + 2.56 * Math.log(tSec * Math.pow(qWm2, 4 / 3) / 1e4);
}
export function probitToFraction(Y) {
  // Φ(Y − 5)
  const x = (Y - 5) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + Math.sign(x) * e);
}

/** Find distance (m) where f(r) falls to target, f decreasing in r. */
export function distanceWhere(f, target, rMin = 0.5, rMax = 50000) {
  if (f(rMin) < target) return 0;
  if (f(rMax) >= target) return rMax;
  let lo = rMin, hi = rMax;
  for (let i = 0; i < 80; i++) { const m = Math.sqrt(lo * hi); if (f(m) >= target) lo = m; else hi = m; }
  return lo;
}

/** View factor from a sphere (radius R, centre distance L) to a target facing it. */
function sphereVF(R, L) { return L <= R ? 1 : (R * R) / (L * L); }

/** Maximum view factor from a vertical cylinder to a ground-level target at distance x
 *  from the axis (Mudan 1984; SFPE Handbook form): F = √(Fv² + Fh²). */
export function cylinderViewFactor(D, Hf, x) {
  const R = D / 2;
  const S = Math.max(x / R, 1.0001), h = 2 * Hf / D;
  const A = (h * h + S * S + 1) / (2 * S), B = (1 + S * S) / (2 * S);
  const Fv = (1 / (Math.PI * S)) * Math.atan(h / Math.sqrt(S * S - 1))
    - (h / (Math.PI * S)) * Math.atan(Math.sqrt((S - 1) / (S + 1)))
    + (A * h / (Math.PI * S * Math.sqrt(A * A - 1))) * Math.atan(Math.sqrt((A + 1) * (S - 1) / ((A - 1) * (S + 1))));
  const Fh = (B - 1 / S) / (Math.PI * Math.sqrt(B * B - 1)) * Math.atan(Math.sqrt((B + 1) * (S - 1) / ((B - 1) * (S + 1))))
    - (A - 1 / S) / (Math.PI * Math.sqrt(A * A - 1)) * Math.atan(Math.sqrt((A + 1) * (S - 1) / ((A - 1) * (S + 1))));
  return Math.min(1, Math.sqrt(Math.max(Fv, 0) ** 2 + Math.max(Fh, 0) ** 2));
}

/**
 * Pool fire — solid-flame model.
 * Burning rate: Burgess (m''∞ = 1e-3·ΔHc/ΔHv*) with Babrauskas diameter correction.
 * Flame height: Thomas (1963). SEP: Mudan & Croce (1988) smoky-flame correlation.
 */
export function poolFire(chem, pool, met) {
  const D = pool.diameter;
  const ta = met.tempK;
  const dHvStar = chem.hvap + (chem.tb > ta ? chem.cpl * (chem.tb - ta) : 0);
  const mInf = chem.burnRate ?? 1e-3 * chem.hc / dHvStar;
  const kb = chem.kBeta ?? 2.0;
  const m = mInf * (1 - Math.exp(-kb * D));
  const rhoA = airDensity(ta);
  const Hf = D * 42 * Math.pow(m / (rhoA * Math.sqrt(G * D)), 0.61);
  const smm = 140 * Math.exp(-0.12 * D) + 20 * (1 - Math.exp(-0.12 * D)); // kW/m²
  const sep = (chem.sep ?? smm) * 1000; // clean-burning fuels (e.g. LNG) carry a fixed SEP
  const burnTime = pool.mass ? pool.mass / (m * pool.area) : null;
  const flux = (r) => {
    const x = Math.max(r, D / 2 + 0.01);
    return sep * cylinderViewFactor(D, Hf, x) * transmissivity(x - D / 2, met.tempC, met.rh);
  };
  return {
    kind: 'pool', D, Hf, burningRate: m, sep, burnTime, flux,
    notes: [
      `Burning rate ${(m * 1000).toFixed(1)} g/m²s, flame height ${Hf.toFixed(1)} m (Thomas), SEP ${(sep / 1000).toFixed(0)} kW/m² (Mudan & Croce).`,
      burnTime ? `Burn duration ≈ ${(burnTime / 60).toFixed(1)} min for ${pool.mass.toFixed(0)} kg.` : 'Continuous feed — burn duration set by the spill.',
    ],
  };
}

/** Jet fire — point-source model (API 521 flame length; Chamberlain χr ≈ 0.2). */
export function jetFire(chem, massRate, met, opts = {}) {
  const Q = massRate * chem.hc; // W
  const L = 0.00326 * Math.pow(Q, 0.478);
  // exit velocity defaults to sonic velocity of the vapour (choked release)
  const uj = opts.exitVelocity ?? Math.sqrt((chem.gamma || 1.3) * 8.314 * met.tempK / (chem.mw / 1000));
  const chi = 0.21 * Math.exp(-0.00323 * uj) + 0.11; // Chamberlain (1987)
  const hC = L / 2;
  const flux = (r) => {
    const d = Math.sqrt(r * r + hC * hC);
    return transmissivity(d, met.tempC, met.rh) * chi * Q / (4 * Math.PI * d * d);
  };
  return { kind: 'jet', Q, L, chi, flux, notes: [`Heat release ${(Q / 1e6).toFixed(1)} MW, flame length ${L.toFixed(1)} m (API 521), radiant fraction ${chi.toFixed(2)}; vertical flame assumed.`] };
}

/** BLEVE fireball — CCPS (2010) correlations. */
export function fireball(chem, mass, met, opts = {}) {
  const Dmax = 5.8 * Math.cbrt(mass);
  const t = mass < 30000 ? 0.45 * Math.cbrt(mass) : 2.6 * Math.pow(mass, 1 / 6);
  const Hc = 0.75 * Dmax;
  const pMPa = opts.burstPressureMPa ?? 1.0;
  const chi = Math.min(0.4, 0.27 * Math.pow(pMPa, 0.32));
  const sep = chi * mass * chem.hc / (Math.PI * Dmax * Dmax * t);
  const flux = (r) => {
    const L = Math.sqrt(r * r + Hc * Hc);
    return transmissivity(L - Dmax / 2, met.tempC, met.rh) * sep * sphereVF(Dmax / 2, L);
  };
  return {
    kind: 'fireball', D: Dmax, duration: t, height: Hc, sep, chi, flux,
    notes: [`Fireball diameter ${Dmax.toFixed(0)} m, duration ${t.toFixed(1)} s, centre height ${Hc.toFixed(0)} m, SEP ${(sep / 1000).toFixed(0)} kW/m² (χr ${chi.toFixed(2)}).`,
      'Fragment (missile) hazards can extend well beyond thermal zones and are not modelled.'],
  };
}

/** Thermal threat-zone distances for flux levels (kW/m²) plus probit lethality distances. */
export function thermalZones(model, levels, exposureSec) {
  const zones = levels.map(l => ({ ...l, distance: distanceWhere(model.flux, l.value * 1000) }));
  const tExp = model.kind === 'fireball' ? model.duration : exposureSec;
  const lethal = (frac) => distanceWhere(r => probitToFraction(burnProbit(model.flux(r), tExp)), frac);
  return { zones, lethal1: lethal(0.01), lethal50: lethal(0.5), exposure: tExp };
}
