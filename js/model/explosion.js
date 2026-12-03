// Explosion overpressure: TNT-equivalence with the Kinney & Graham (1985) free-air
// correlation for side-on peak overpressure.
import { P_ATM } from './atmosphere.js';
import { distanceWhere } from './fire.js';

export const TNT_ENERGY = 4.68e6; // J/kg

/** Scaled overpressure ratio ps/pa at scaled distance Z (m/kg^⅓). */
export function kinneyGraham(Z) {
  const num = 808 * (1 + (Z / 4.5) ** 2);
  const den = Math.sqrt(1 + (Z / 0.048) ** 2) * Math.sqrt(1 + (Z / 0.32) ** 2) * Math.sqrt(1 + (Z / 1.35) ** 2);
  return num / den;
}

/** Overpressure (Pa) at distance r (m) for TNT-equivalent mass W (kg). Surface burst ×2 energy. */
export function overpressure(W, r, surface = true) {
  const We = surface ? 2 * W : W;
  const Z = Math.max(r, 0.1) / Math.cbrt(We);
  return kinneyGraham(Z) * P_ATM;
}

export function tntEquivalent(massFlammable, hc, yieldFrac) {
  return yieldFrac * massFlammable * hc / TNT_ENERGY;
}

/** Overpressure threat zones (levels in psi). */
export function blastZones(W, levelsPsi, surface = true) {
  return levelsPsi.map(l => ({ ...l, distance: distanceWhere(r => overpressure(W, r, surface) / 6894.757, l.value, 0.5, 100000) }));
}

export const OVERPRESSURE_EFFECTS = [
  [0.15, 'Typical window glass breakage (annoying noise)'],
  [0.5, 'Minor damage to house structures; 10 % window glass broken'],
  [1.0, 'Partial demolition of houses; glass shattered'],
  [2.0, 'Partial collapse of walls and roofs of houses'],
  [3.0, 'Steel-frame buildings distorted; heavy structural damage'],
  [5.0, 'Wooden utility poles snapped; nearly complete destruction of houses'],
  [7.0, 'Loaded rail cars overturned'],
  [10.0, 'Probable total destruction of buildings'],
];
