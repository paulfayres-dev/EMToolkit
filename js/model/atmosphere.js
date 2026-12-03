// Atmospheric physics: sun position, Pasquill–Gifford stability, Briggs dispersion
// coefficients, wind profile, and thermal-radiation transmissivity.
// All units SI unless noted.

export const R_GAS = 8.314462618; // J/(mol·K)
export const G = 9.80665;         // m/s²
export const P_ATM = 101325;      // Pa
export const MW_AIR = 28.9647;    // g/mol

const DEG = Math.PI / 180;

/** Solar altitude (degrees above horizon) — NOAA simplified algorithm. */
export function solarAltitude(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * DEG;
  const ha = lst - ra;
  const alt = Math.asin(Math.sin(lat * DEG) * Math.sin(dec) + Math.cos(lat * DEG) * Math.cos(dec) * Math.cos(ha));
  return alt / DEG;
}

/** Solar altitude and azimuth (degrees; azimuth clockwise from true north). */
export function solarPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const ha = (gmst * 15 + lon) * DEG - ra;
  const phi = lat * DEG;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { alt: alt / DEG, az: ((az / DEG) + 360) % 360 };
}

/** Sunrise and sunset (Date or null) on the calendar day containing `date` in the viewer's time zone,
 *  using the standard −0.833° apparent-horizon altitude. Searched at 1-minute resolution. */
export function sunTimes(date, lat, lon, dayStart = null) {
  const d0 = dayStart ? new Date(dayStart) : new Date(date);
  if (!dayStart) d0.setHours(0, 0, 0, 0);
  let rise = null, set = null, prev = solarAltitude(d0, lat, lon) + 0.833;
  for (let m = 1; m <= 1440; m++) {
    const t = new Date(d0.getTime() + m * 60000);
    const a = solarAltitude(t, lat, lon) + 0.833;
    if (prev < 0 && a >= 0 && !rise) rise = t;
    if (prev >= 0 && a < 0 && !set) set = t;
    prev = a;
  }
  return { rise, set };
}

export const STABILITY_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];

export const STABILITY_LABEL = {
  A: 'A — very unstable', B: 'B — unstable', C: 'C — slightly unstable',
  D: 'D — neutral', E: 'E — slightly stable', F: 'F — stable',
};

/**
 * Pasquill–Gifford stability class from 10 m wind speed, solar altitude and cloud cover,
 * following Turner's insolation categories. Where the classic table gives a mixed
 * class (e.g. "A–B") the more stable letter is returned, which is the conservative
 * choice for ground-level releases.
 * @param {number} u10 wind speed at 10 m (m/s)
 * @param {number} solarAlt solar altitude (deg)
 * @param {number} cloudPct total cloud cover (0–100 %)
 * @param {number} [lowCloudPct] low cloud cover, if known (used for overcast test)
 */
export function pasquillStability(u10, solarAlt, cloudPct, lowCloudPct) {
  const overcast = (lowCloudPct ?? cloudPct) >= 95;
  if (overcast) return { cls: 'D', basis: 'Overcast sky (≥ 95 % cloud) — neutral by definition' };
  const u = u10;
  if (solarAlt > 0) {
    // Insolation: 3 strong, 2 moderate, 1 slight (Turner)
    let ins = solarAlt > 60 ? 3 : solarAlt > 35 ? 2 : solarAlt > 15 ? 1 : 0.5;
    if (cloudPct > 50) ins = Math.max(0.5, ins - 1);
    if (cloudPct > 80) ins = Math.max(0.5, ins - 1);
    const rows = [ // [strong, moderate, slight]
      [2, ['B', 'B', 'B']],   // <2 (A, A–B, B) → conservative letters
      [3, ['B', 'B', 'C']],   // 2–3 (A–B, B, C)
      [5, ['B', 'C', 'C']],   // 3–5 (B, B–C, C)
      [6, ['C', 'D', 'D']],   // 5–6 (C, C–D, D)
      [Infinity, ['C', 'D', 'D']],
    ];
    // Keep A available when strong insolation and very light wind
    if (u < 2 && ins >= 3) return { cls: 'A', basis: `Day, strong insolation (sun ${solarAlt.toFixed(0)}°), wind < 2 m/s` };
    const row = rows.find(r => u < r[0])[1];
    const idx = ins >= 3 ? 0 : ins >= 2 ? 1 : 2;
    const cls = ins < 1 ? 'D' : row[idx]; // sun ≤ 15° or heavily clouded: weak insolation → neutral
    const insTxt = ins >= 3 ? 'strong' : ins >= 2 ? 'moderate' : ins >= 1 ? 'slight' : 'very low';
    return { cls, basis: `Day, ${insTxt} insolation (sun ${solarAlt.toFixed(0)}°, cloud ${Math.round(cloudPct)} %), wind ${u.toFixed(1)} m/s` };
  }
  // Night (and the hour around sunset/sunrise when sun < 0°)
  const cloudy = cloudPct >= 50;
  let cls;
  if (u < 2) cls = 'F';
  else if (u < 3) cls = cloudy ? 'E' : 'F';
  else if (u < 5) cls = cloudy ? 'D' : 'E';
  else cls = 'D';
  return { cls, basis: `Night, ${cloudy ? '≥' : '<'} 50 % cloud, wind ${u.toFixed(1)} m/s` };
}

/** Wind-profile power-law exponent (EPA ISC values). */
export function windExponent(cls, urban) {
  const rural = { A: 0.07, B: 0.07, C: 0.10, D: 0.15, E: 0.35, F: 0.55 };
  const urb = { A: 0.15, B: 0.15, C: 0.20, D: 0.25, E: 0.30, F: 0.30 };
  return (urban ? urb : rural)[cls];
}

/** Wind speed at height z from a measurement u_ref at z_ref (power law). */
export function windAtHeight(uRef, zRef, z, cls, urbanFraction = 0) {
  const p = windExponent(cls, false) * (1 - urbanFraction) + windExponent(cls, true) * urbanFraction;
  return uRef * Math.pow(Math.max(z, 1) / zRef, p);
}

/** Briggs (1973) open-country σy, σz (m) at downwind distance x (m). */
function briggsRural(cls, x) {
  const s = (1 + 0.0001 * x) ** -0.5;
  switch (cls) {
    case 'A': return [0.22 * x * s, 0.20 * x];
    case 'B': return [0.16 * x * s, 0.12 * x];
    case 'C': return [0.11 * x * s, 0.08 * x * (1 + 0.0002 * x) ** -0.5];
    case 'D': return [0.08 * x * s, 0.06 * x * (1 + 0.0015 * x) ** -0.5];
    case 'E': return [0.06 * x * s, 0.03 * x / (1 + 0.0003 * x)];
    default:  return [0.04 * x * s, 0.016 * x / (1 + 0.0003 * x)];
  }
}

/** Briggs (1973) urban σy, σz (McElroy–Pooler St. Louis data). */
function briggsUrban(cls, x) {
  const s = (1 + 0.0004 * x) ** -0.5;
  switch (cls) {
    case 'A': case 'B': return [0.32 * x * s, 0.24 * x * (1 + 0.001 * x) ** 0.5];
    case 'C': return [0.22 * x * s, 0.20 * x];
    case 'D': return [0.16 * x * s, 0.14 * x * (1 + 0.0003 * x) ** -0.5];
    default:  return [0.11 * x * s, 0.08 * x * (1 + 0.0015 * x) ** -0.5];
  }
}

/**
 * Dispersion coefficients blended between open-country and urban curves.
 * urbanFraction 0 = open country (z0 ≲ 0.03 m), 1 = urban/forest (z0 ≳ 1 m).
 * Blending is geometric so it is smooth across the roughness range.
 */
export function sigmas(cls, x, urbanFraction = 0) {
  const xx = Math.max(x, 1);
  const [yr, zr] = briggsRural(cls, xx);
  if (urbanFraction <= 0) return [yr, zr];
  const [yu, zu] = briggsUrban(cls, xx);
  if (urbanFraction >= 1) return [yu, zu];
  const f = urbanFraction;
  return [yr ** (1 - f) * yu ** f, zr ** (1 - f) * zu ** f];
}

/** Map an aerodynamic roughness length z0 (m) to an urban blending fraction 0–1. */
export function roughnessToUrbanFraction(z0) {
  const lo = Math.log(0.03), hi = Math.log(1.0);
  const v = (Math.log(Math.max(z0, 1e-4)) - lo) / (hi - lo);
  return Math.min(1, Math.max(0, v));
}

/** Default mixing height (m) when no boundary-layer data are available. */
export function defaultMixingHeight(cls, isDay) {
  const t = { A: 1600, B: 1200, C: 1000, D: isDay ? 800 : 500, E: 250, F: 120 };
  return t[cls];
}

/** Lateral wind-direction standard deviation σθ (deg) typical of each class (EPA). */
export function sigmaTheta(cls) {
  return { A: 22.5, B: 17.5, C: 12.5, D: 7.5, E: 3.8, F: 2.1 }[cls];
}

/** Saturation vapour pressure of water (Pa), Magnus formula. */
export function waterVapourPressure(tC) {
  return 610.94 * Math.exp((17.625 * tC) / (tC + 243.04));
}

/** Atmospheric transmissivity for thermal radiation (Pietersen & Huerta 1985). */
export function transmissivity(pathM, tC, rhPct) {
  const pw = waterVapourPressure(tC) * (rhPct / 100);
  const tau = 2.02 * Math.pow(Math.max(pw * Math.max(pathM, 1), 1e-6), -0.09);
  return Math.min(1, Math.max(0.3, tau));
}

/** Air density (kg/m³). */
export function airDensity(tK, p = P_ATM) {
  return (p * MW_AIR / 1000) / (R_GAS * tK);
}

/** Convert kg/m³ to ppm(v) at temperature tK. */
export function kgm3ToPpm(c, mw, tK, p = P_ATM) {
  return c * (R_GAS * tK) / (p * mw / 1000) * 1e6;
}
export function ppmToKgm3(ppm, mw, tK, p = P_ATM) {
  return ppm / 1e6 * (p * mw / 1000) / (R_GAS * tK);
}
export function ppmToMgm3(ppm, mw, tK = 298.15) {
  return ppmToKgm3(ppm, mw, tK) * 1e6;
}
