// Thermodynamic property estimates from a compact chemical record.
// Chemical record fields used (SI):
//   mw   g/mol           tb  normal boiling point, K
//   hvap J/kg at tb      cpl liquid heat capacity, J/(kg·K)
//   rhol liquid density, kg/m³   gamma  Cp/Cv of the vapour
import { R_GAS, P_ATM } from './atmosphere.js';

/** Vapour pressure (Pa): Antoine equation where constants exist, otherwise
 *  Clausius–Clapeyron anchored at the normal boiling point. */
export function vaporPressure(chem, tK) {
  const tC = tK - 273.15;
  if (chem.antoine && tC > -30 && tC < chem.tbC + 20) {
    const [A, B, C] = chem.antoine;
    return 133.322 * 10 ** (A - B / (C + tC));
  }
  const hv = chem.hvap * chem.mw / 1000; // J/mol
  return P_ATM * Math.exp((hv / R_GAS) * (1 / chem.tb - 1 / tK));
}

/** Temperature (K) at which the vapour pressure equals p (inverse Clausius–Clapeyron). */
export function saturationTemperature(chem, p) {
  const hv = chem.hvap * chem.mw / 1000;
  return 1 / (1 / chem.tb - (R_GAS / hv) * Math.log(p / P_ATM));
}

/** Ideal-gas density (kg/m³). */
export function gasDensity(mw, tK, p = P_ATM) {
  return p * (mw / 1000) / (R_GAS * tK);
}

/** Equilibrium flash fraction of a superheated liquid depressurised to 1 atm. */
export function flashFraction(chem, tK) {
  if (tK <= chem.tb) return 0;
  return Math.min(1, chem.cpl * (tK - chem.tb) / chem.hvap);
}

/** Trouton's-rule estimate of heat of vaporisation (J/kg) when none is supplied. */
export function troutonHvap(tbK, mw) {
  return 88 * tbK / (mw / 1000);
}

/** Molecular diffusivity in air (m²/s) via Graham's law scaled from water vapour. */
export function diffusivityInAir(mw) {
  return 2.4e-5 * Math.sqrt(18.015 / mw);
}

/** Physical state of the pure chemical at ambient temperature. */
export function stateAt(chem, tK) {
  if (chem.state === 'solid') return 'solid';
  return tK >= chem.tb ? 'gas' : 'liquid';
}
