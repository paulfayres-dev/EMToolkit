// Surface fire spread: the math behind the fire spread panel, free of the DOM
// so it can be tested in Node. US customary units throughout (ft, lb, Btu, min).
//
// Methods (the same ones behind BehavePlus, FlamMap and FARSITE surface fire):
//  - Rothermel, R.C. 1972. A mathematical model for predicting fire spread in
//    wildland fuels. USDA Forest Service Res. Pap. INT-115.
//  - Albini, F.A. 1976. Computer-based models of wildland fire behavior: a
//    user's manual. USDA Forest Service INT-30. (Revised constants for A,
//    live fuel moisture of extinction, size-class weighting of net load,
//    vector combination of wind and slope.)
//  - Andrews, P.L. 2018. The Rothermel surface fire spread model and
//    associated developments: a comprehensive explanation. USDA Forest
//    Service Gen. Tech. Rep. RMRS-GTR-371. (Collected equations, as coded here.)
//  - Anderson, H.E. 1982. Aids to determining fuel models for estimating fire
//    behavior. USDA Forest Service Gen. Tech. Rep. INT-122. (The 13 models.)
//  - Scott, J.H.; Burgan, R.E. 2005. Standard fire behavior fuel models: a
//    comprehensive set for use with Rothermel's surface fire spread model.
//    USDA Forest Service Gen. Tech. Rep. RMRS-GTR-153. (The 40 models and the
//    dynamic herbaceous load transfer.)
//  - Albini, F.A.; Baughman, R.G. 1979. Estimating windspeeds for predicting
//    wildland fire behavior. USDA Forest Service Res. Pap. INT-221; as given in
//    Andrews, P.L. 2012. Modeling wind adjustment factor and midflame wind
//    speed for Rothermel's surface fire spread model. RMRS-GTR-266.
//  - Andrews, P.L.; Cruz, M.G.; Rothermel, R.C. 2013. Examination of the wind
//    speed limit function in the Rothermel surface fire spread model.
//    International Journal of Wildland Fire 22: 959-969.
//  - Byram, G.M. 1959. Combustion of forest fuels. In: Davis, K.P., ed. Forest
//    fire: control and use. McGraw-Hill. (Fireline intensity, flame length.)
//  - Anderson, H.E. 1969. Heat transfer and fire spread. INT-69. (Residence
//    time 384/sigma.)
//  - Anderson, H.E. 1983. Predicting wind-driven wild land fire size and shape.
//    USDA Forest Service Res. Pap. INT-305. (Length-to-width ratio, ellipse.)
//  - Andrews, P.L.; Rothermel, R.C. 1982. Charts for interpreting wildland fire
//    behavior characteristics. USDA Forest Service Gen. Tech. Rep. INT-131.
//    (Hauling chart interpretation classes.)
//
// Not modeled: crown fire, spotting, fire growth over changing terrain, fuel or
// weather. Uniform conditions, point-source ellipse.

// ── constants ─────────────────────────────────────────────────────────────
export const TONS_AC_TO_LB_FT2 = 2000 / 43560; // 0.04591368...
export const RHO_P = 32;        // oven-dry particle density, lb/ft3 (Rothermel 1972)
export const S_T = 0.0555;      // total mineral content, fraction
export const S_E = 0.010;       // effective (silica-free) mineral content, fraction
export const HEAT = 8000;       // low heat content, Btu/lb (all standard models)
export const SAV_10H = 109;     // 1/ft, standard 10-h SAV
export const SAV_100H = 30;     // 1/ft, standard 100-h SAV
export const FTMIN_PER_MPH = 88;
export const CHH_PER_FTMIN = 60 / 66; // 1 chain = 66 ft
export const M_PER_FT = 0.3048;
export const FT2_PER_ACRE = 43560;

// ── fuel models ───────────────────────────────────────────────────────────
// Row: [code, number, name, group, 1h, 10h, 100h, liveHerb, liveWoody (tons/ac),
//       sav1h, savHerb, savWoody (1/ft), depth (ft), deadMx (%), dynamic]
// Anderson (1982) 13: live load of FM2 is herbaceous, of 4, 5, 7, 10 woody (as in BehavePlus).
// Scott and Burgan (2005) Table 7 (40 models). Heat content 8000 Btu/lb for all except GR6 (9000).
// Rows checked against the fuel model table in the BehavePlus 6 engine (USDA Forest Service
// Missoula Fire Sciences Lab "behave" library, fuelModels.cpp, public domain). Differences from
// that table: (1) BehavePlus stores the Anderson 13 loads already rounded to lb/ft2 (FM1 0.034);
// here they are tons/ac x 2000/43560 (FM1 0.03398), about 0.1 percent; (2) FM7 live woody SAV is
// 1550 here (Albini 1976 / Burgan and Rothermel 1984 table), BehavePlus uses 1500.
// A SAV of null means the class has no load in that model.
const ROWS = [
  ['1', 1, 'Short grass (1 ft)', 'anderson', 0.74, 0, 0, 0, 0, 3500, null, null, 1.0, 12, false],
  ['2', 2, 'Timber (grass and understory)', 'anderson', 2.0, 1.0, 0.5, 0.5, 0, 3000, 1500, null, 1.0, 15, false],
  ['3', 3, 'Tall grass (2.5 ft)', 'anderson', 3.01, 0, 0, 0, 0, 1500, null, null, 2.5, 25, false],
  ['4', 4, 'Chaparral (6 ft)', 'anderson', 5.01, 4.01, 2.0, 0, 5.01, 2000, null, 1500, 6.0, 20, false],
  ['5', 5, 'Brush (2 ft)', 'anderson', 1.0, 0.5, 0, 0, 2.0, 2000, null, 1500, 2.0, 20, false],
  ['6', 6, 'Dormant brush, hardwood slash', 'anderson', 1.5, 2.5, 2.0, 0, 0, 1750, null, null, 2.5, 25, false],
  ['7', 7, 'Southern rough', 'anderson', 1.13, 1.87, 1.5, 0, 0.37, 1750, null, 1550, 2.5, 40, false],
  ['8', 8, 'Closed timber litter', 'anderson', 1.5, 1.0, 2.5, 0, 0, 2000, null, null, 0.2, 30, false],
  ['9', 9, 'Hardwood litter', 'anderson', 2.92, 0.41, 0.15, 0, 0, 2500, null, null, 0.2, 25, false],
  ['10', 10, 'Timber (litter and understory)', 'anderson', 3.01, 2.0, 5.01, 0, 2.0, 2000, null, 1500, 1.0, 25, false],
  ['11', 11, 'Light logging slash', 'anderson', 1.5, 4.51, 5.51, 0, 0, 1500, null, null, 1.0, 15, false],
  ['12', 12, 'Medium logging slash', 'anderson', 4.01, 14.03, 16.53, 0, 0, 1500, null, null, 2.3, 20, false],
  ['13', 13, 'Heavy logging slash', 'anderson', 7.01, 23.04, 28.05, 0, 0, 1500, null, null, 3.0, 25, false],

  ['GR1', 101, 'Short, sparse dry climate grass', 'grass', 0.10, 0, 0, 0.30, 0, 2200, 2000, null, 0.4, 15, true],
  ['GR2', 102, 'Low load, dry climate grass', 'grass', 0.10, 0, 0, 1.00, 0, 2000, 1800, null, 1.0, 15, true],
  ['GR3', 103, 'Low load, very coarse, humid climate grass', 'grass', 0.10, 0.40, 0, 1.50, 0, 1500, 1300, null, 2.0, 30, true],
  ['GR4', 104, 'Moderate load, dry climate grass', 'grass', 0.25, 0, 0, 1.90, 0, 2000, 1800, null, 2.0, 15, true],
  ['GR5', 105, 'Low load, humid climate grass', 'grass', 0.40, 0, 0, 2.50, 0, 1800, 1600, null, 1.5, 40, true],
  ['GR6', 106, 'Moderate load, humid climate grass', 'grass', 0.10, 0, 0, 3.40, 0, 2200, 2000, null, 1.5, 40, true, 9000],
  ['GR7', 107, 'High load, dry climate grass', 'grass', 1.00, 0, 0, 5.40, 0, 2000, 1800, null, 3.0, 15, true],
  ['GR8', 108, 'High load, very coarse, humid climate grass', 'grass', 0.50, 1.00, 0, 7.30, 0, 1500, 1300, null, 4.0, 30, true],
  ['GR9', 109, 'Very high load, humid climate grass', 'grass', 1.00, 1.00, 0, 9.00, 0, 1800, 1600, null, 5.0, 40, true],

  ['GS1', 121, 'Low load, dry climate grass-shrub', 'grassshrub', 0.20, 0, 0, 0.50, 0.65, 2000, 1800, 1800, 0.9, 15, true],
  ['GS2', 122, 'Moderate load, dry climate grass-shrub', 'grassshrub', 0.50, 0.50, 0, 0.60, 1.00, 2000, 1800, 1800, 1.5, 15, true],
  ['GS3', 123, 'Moderate load, humid climate grass-shrub', 'grassshrub', 0.30, 0.25, 0, 1.45, 1.25, 1800, 1600, 1600, 1.8, 40, true],
  ['GS4', 124, 'High load, humid climate grass-shrub', 'grassshrub', 1.90, 0.30, 0.10, 3.40, 7.10, 1800, 1600, 1600, 2.1, 40, true],

  ['SH1', 141, 'Low load, dry climate shrub', 'shrub', 0.25, 0.25, 0, 0.15, 1.30, 2000, 1800, 1600, 1.0, 15, true],
  ['SH2', 142, 'Moderate load, dry climate shrub', 'shrub', 1.35, 2.40, 0.75, 0, 3.85, 2000, null, 1600, 1.0, 15, false],
  ['SH3', 143, 'Moderate load, humid climate shrub', 'shrub', 0.45, 3.00, 0, 0, 6.20, 1600, null, 1400, 2.4, 40, false],
  ['SH4', 144, 'Low load, humid climate timber-shrub', 'shrub', 0.85, 1.15, 0.20, 0, 2.55, 2000, null, 1600, 3.0, 30, false],
  ['SH5', 145, 'High load, dry climate shrub', 'shrub', 3.60, 2.10, 0, 0, 2.90, 750, null, 1600, 6.0, 15, false],
  ['SH6', 146, 'Low load, humid climate shrub', 'shrub', 2.90, 1.45, 0, 0, 1.40, 750, null, 1600, 2.0, 30, false],
  ['SH7', 147, 'Very high load, dry climate shrub', 'shrub', 3.50, 5.30, 2.20, 0, 3.40, 750, null, 1600, 6.0, 15, false],
  ['SH8', 148, 'High load, humid climate shrub', 'shrub', 2.05, 3.40, 0.85, 0, 4.35, 750, null, 1600, 3.0, 40, false],
  ['SH9', 149, 'Very high load, humid climate shrub', 'shrub', 4.50, 2.45, 0, 1.55, 7.00, 750, 1800, 1500, 4.4, 40, true],

  ['TU1', 161, 'Low load dry climate timber-grass-shrub', 'tu', 0.20, 0.90, 1.50, 0.20, 0.90, 2000, 1800, 1600, 0.6, 20, true],
  ['TU2', 162, 'Moderate load, humid climate timber-shrub', 'tu', 0.95, 1.80, 1.25, 0, 0.20, 2000, null, 1600, 1.0, 30, false],
  ['TU3', 163, 'Moderate load, humid climate timber-grass-shrub', 'tu', 1.10, 0.15, 0.25, 0.65, 1.10, 1800, 1600, 1400, 1.3, 30, true],
  ['TU4', 164, 'Dwarf conifer with understory', 'tu', 4.50, 0, 0, 0, 2.00, 2300, null, 2000, 0.5, 12, false],
  ['TU5', 165, 'Very high load, dry climate timber-shrub', 'tu', 4.00, 4.00, 3.00, 0, 3.00, 1500, null, 750, 1.0, 25, false],

  ['TL1', 181, 'Low load compact conifer litter', 'tl', 1.00, 2.20, 3.60, 0, 0, 2000, null, null, 0.2, 30, false],
  ['TL2', 182, 'Low load broadleaf litter', 'tl', 1.40, 2.30, 2.20, 0, 0, 2000, null, null, 0.2, 25, false],
  ['TL3', 183, 'Moderate load conifer litter', 'tl', 0.50, 2.20, 2.80, 0, 0, 2000, null, null, 0.3, 20, false],
  ['TL4', 184, 'Small downed logs', 'tl', 0.50, 1.50, 4.20, 0, 0, 2000, null, null, 0.4, 25, false],
  ['TL5', 185, 'High load conifer litter', 'tl', 1.15, 2.50, 4.40, 0, 0, 2000, null, null, 0.6, 25, false],
  ['TL6', 186, 'Moderate load broadleaf litter', 'tl', 2.40, 1.20, 1.20, 0, 0, 2000, null, null, 0.3, 25, false],
  ['TL7', 187, 'Large downed logs', 'tl', 0.30, 1.40, 8.10, 0, 0, 2000, null, null, 0.4, 25, false],
  ['TL8', 188, 'Long-needle litter', 'tl', 5.80, 1.40, 1.10, 0, 0, 1800, null, null, 0.3, 35, false],
  ['TL9', 189, 'Very high load broadleaf litter', 'tl', 6.65, 3.30, 4.15, 0, 0, 1800, null, null, 0.6, 35, false],

  ['SB1', 201, 'Low load activity fuel', 'sb', 1.50, 3.00, 11.00, 0, 0, 2000, null, null, 1.0, 25, false],
  ['SB2', 202, 'Moderate load activity fuel or low load blowdown', 'sb', 4.50, 4.25, 4.00, 0, 0, 2000, null, null, 1.0, 25, false],
  ['SB3', 203, 'High load activity fuel or moderate load blowdown', 'sb', 5.50, 2.75, 3.00, 0, 0, 2000, null, null, 1.2, 25, false],
  ['SB4', 204, 'High load blowdown', 'sb', 5.25, 3.50, 5.25, 0, 0, 2000, null, null, 2.7, 25, false],
];
export const FUEL_GROUPS = {
  grass: 'Grass (GR)', grassshrub: 'Grass-shrub (GS)', shrub: 'Shrub (SH)', tu: 'Timber understory (TU)',
  tl: 'Timber litter (TL)', sb: 'Slash and blowdown (SB)', anderson: 'Anderson (1982) 13 original',
};
export const FUEL_MODELS = Object.fromEntries(ROWS.map(([code, number, name, group, l1, l10, l100, lh, lw, s1, sh, sw, depth, mx, dynamic, heat = HEAT]) => [code, {
  code, number, name, group, dynamic, depth, mxDead: mx, heat,
  tons: { d1: l1, d10: l10, d100: l100, herb: lh, woody: lw },
  sav: { d1: s1, d10: SAV_10H, d100: SAV_100H, herb: sh, woody: sw },
  source: group === 'anderson' ? 'Anderson (1982) INT-122' : 'Scott and Burgan (2005) RMRS-GTR-153',
}]));
/** Codes in display order, by group. */
export const FUEL_ORDER = ROWS.map(r => r[0]);
export function fuelModel(code) {
  const k = String(code ?? '').trim().toUpperCase().replace(/^FM\s*/, '');
  return FUEL_MODELS[k] || null;
}

// ── moisture presets (Scott and Burgan 2005, Table 4 moisture scenarios) ──
export const DEAD_SCENARIOS = {
  D1: { label: 'D1 Very low', m1: 3, m10: 4, m100: 5 },
  D2: { label: 'D2 Low', m1: 6, m10: 7, m100: 8 },
  D3: { label: 'D3 Moderate', m1: 9, m10: 10, m100: 11 },
  D4: { label: 'D4 High', m1: 12, m10: 13, m100: 14 },
};
export const LIVE_SCENARIOS = {
  L1: { label: 'Fully cured (dormant)', herb: 30, woody: 60 },
  L2: { label: 'Two-thirds cured', herb: 60, woody: 90 },
  L3: { label: 'One-third cured', herb: 90, woody: 120 },
  L4: { label: 'Fully green', herb: 120, woody: 150 },
};
/** 10-h and 100-h defaults from 1-h: +1 and +2 percentage points (an assumption, editable). */
export const defaultTimelag = (m1) => ({ m10: m1 + 1, m100: m1 + 2 });

// ── dynamic load transfer (Scott and Burgan 2005, p. 13) ──────────────────
/** Fraction of live herbaceous load moved to dead: 1 at or below 30%, 0 at or above 120%, linear between. */
export function herbCuring(herbMoistPct) {
  const m = +herbMoistPct;
  if (!Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(1, (120 - m) / 90));
}

/**
 * The fuel bed particles for a model at given moisture (all moistures in %).
 * Dynamic models move part of the live herb load to a dead herb class that
 * keeps the herb SAV and takes the 1-h moisture (as BehavePlus does).
 */
export function particles(fm, M) {
  const k = TONS_AC_TO_LB_FT2, t = fm.tons, s = fm.sav, out = [];
  const add = (life, cls, tons, sav, mois) => { if (tons > 0 && sav > 0) out.push({ life, cls, load: tons * k, sav, mois: mois / 100, heat: fm.heat || HEAT }); };
  const cure = fm.dynamic && t.herb > 0 ? herbCuring(M.herb) : 0;
  add('dead', 'd1', t.d1, s.d1, M.m1);
  add('dead', 'd10', t.d10, s.d10, M.m10);
  add('dead', 'd100', t.d100, s.d100, M.m100);
  add('dead', 'dherb', t.herb * cure, s.herb, M.m1);
  add('live', 'herb', t.herb * (1 - cure), s.herb, M.herb);
  add('live', 'woody', t.woody, s.woody, M.woody);
  return { list: out, cured: cure };
}

// Albini (1976) size classes for weighting net load (bins by SAV, 1/ft).
const sizeBin = (sav) => sav >= 1200 ? 0 : sav >= 192 ? 1 : sav >= 96 ? 2 : sav >= 48 ? 3 : sav >= 16 ? 4 : 5;
const etaM = (rm) => rm >= 1 ? 0 : Math.max(0, 1 - 2.59 * rm + 5.11 * rm * rm - 3.52 * rm * rm * rm);
const etaS = (se) => Math.min(1, 0.174 * Math.pow(se, -0.19));

/**
 * Rothermel no-wind, no-slope spread and the fuel bed terms needed for wind
 * and slope. Moistures in %. Equation numbers are Rothermel (1972) / Andrews
 * (2018) Table 1 names.
 */
export function fuelbed(fm, M) {
  const { list, cured } = particles(fm, M);
  const depth = fm.depth, mxDead = fm.mxDead / 100;
  const cats = { dead: [], live: [] };
  for (const p of list) { p.area = p.sav * p.load / RHO_P; cats[p.life].push(p); }
  const A = { dead: 0, live: 0 };
  for (const life of ['dead', 'live']) A[life] = cats[life].reduce((a, p) => a + p.area, 0);
  const AT = A.dead + A.live;
  const totalLoad = list.reduce((a, p) => a + p.load, 0);
  const res = { model: fm.code, cured, particles: list, depth };
  if (!(AT > 0) || !(depth > 0)) return { ...res, R0: 0, IR: 0, sigma: 0, beta: 0, betaOp: 0, rhoB: 0 };
  const cat = {};
  for (const life of ['dead', 'live']) {
    const ps = cats[life], Ai = A[life];
    const c = { f: Ai / AT, sigma: 0, mois: 0, heat: 0, seff: 0, stot: 0, netLoad: 0, qig: 0 };
    if (Ai > 0) {
      // f_ij weights (area fraction within the category)
      for (const p of ps) p.f = p.area / Ai;
      // Albini (1976) size-class weights g_ij: sum of f_ij in the same SAV bin
      const bins = [0, 0, 0, 0, 0, 0];
      for (const p of ps) bins[sizeBin(p.sav)] += p.f;
      for (const p of ps) p.g = bins[sizeBin(p.sav)];
      for (const p of ps) {
        c.sigma += p.f * p.sav; c.mois += p.f * p.mois; c.heat += p.f * p.heat; c.seff += p.f * S_E; c.stot += p.f * S_T;
        c.netLoad += p.g * p.load * (1 - S_T);
        c.qig += p.f * Math.exp(-138 / p.sav) * (250 + 1116 * p.mois);
      }
    }
    cat[life] = c;
  }
  const sigma = cat.dead.f * cat.dead.sigma + cat.live.f * cat.live.sigma;
  const rhoB = totalLoad / depth;
  const beta = rhoB / RHO_P;
  const betaOp = 3.348 * Math.pow(sigma, -0.8189);
  const betaRatio = beta / betaOp;
  const s15 = Math.pow(sigma, 1.5);
  const gammaMax = s15 / (495 + 0.0594 * s15);
  const Aexp = 133 * Math.pow(sigma, -0.7913); // Albini (1976)
  const gamma = gammaMax * Math.pow(betaRatio, Aexp) * Math.exp(Aexp * (1 - betaRatio));
  const xi = Math.exp((0.792 + 0.681 * Math.sqrt(sigma)) * (beta + 0.1)) / (192 + 0.2595 * sigma);

  // Live fuel moisture of extinction (Albini 1976; Andrews 2018 eq. for Mx,live)
  let fineDead = 0, fineLive = 0, fineDeadMois = 0;
  for (const p of cats.dead) { const w = p.load * Math.exp(-138 / p.sav); fineDead += w; fineDeadMois += w * p.mois; }
  for (const p of cats.live) fineLive += p.load * Math.exp(-500 / p.sav);
  const mfDead = fineDead > 0 ? fineDeadMois / fineDead : 0;
  let mxLive = mxDead;
  if (fineLive > 0) {
    const W = fineDead / fineLive;
    mxLive = Math.max(mxDead, 2.9 * W * (1 - mfDead / mxDead) - 0.226);
  }
  cat.dead.mx = mxDead; cat.live.mx = mxLive;

  let IR = 0;
  for (const life of ['dead', 'live']) {
    const c = cat[life];
    if (!(A[life] > 0)) { c.etaM = 0; c.etaS = 0; c.IR = 0; continue; }
    c.etaM = etaM(c.mois / c.mx);
    c.etaS = etaS(c.seff);
    c.IR = gamma * c.netLoad * c.heat * c.etaM * c.etaS;
    IR += c.IR;
  }
  // Heat sink: rho_b * sum_i f_i sum_j f_ij eps_ij Qig_ij
  const heatSink = rhoB * (cat.dead.f * cat.dead.qig + cat.live.f * cat.live.qig);
  const R0 = heatSink > 0 ? IR * xi / heatSink : 0;
  // Wind and slope coefficients
  const C = 7.47 * Math.exp(-0.133 * Math.pow(sigma, 0.55));
  const B = 0.02526 * Math.pow(sigma, 0.54);
  const E = 0.715 * Math.exp(-3.59e-4 * sigma);
  const tr = 384 / sigma; // residence time, min (Anderson 1969)
  return { ...res, cat, sigma, rhoB, beta, betaOp, betaRatio, gammaMax, gamma, A: Aexp, xi, IR, heatSink, R0, C, B, E, tr, HPA: IR * tr, mfDead, mxLive, totalLoad };
}
export const phiWind = (fb, UftMin) => UftMin > 0 ? fb.C * Math.pow(UftMin, fb.B) * Math.pow(fb.betaRatio, -fb.E) : 0;
export const phiSlope = (fb, slopePct) => { const t = (+slopePct || 0) / 100; return 5.275 * Math.pow(fb.beta, -0.3) * t * t; };
/** Effective wind speed (ft/min) from a combined wind-slope factor (Albini 1976). */
export const effWind = (fb, phiE) => phiE > 0 ? Math.pow(phiE * Math.pow(fb.betaRatio, fb.E) / fb.C, 1 / fb.B) : 0;

// ── wind adjustment factor (Albini and Baughman 1979; Andrews 2012) ────────
/**
 * Wind adjustment factor from 20-ft wind to midflame.
 * Unsheltered (crown fill f < 0.05, or canopy under 6 ft, as in BehavePlus): WAF = 1.83 / ln((20 + 0.36 H) / (0.13 H)), H = fuel bed depth, ft.
 * Sheltered: WAF = 0.555 / ( sqrt(f Hc) ln((20 + 0.36 Hc) / (0.13 Hc)) ), Hc = canopy height ft,
 * f = canopy cover (fraction) x crown ratio / 3.
 */
export function windAdjustment({ depthFt, canopyCoverPct = 0, canopyHtFt = 30, crownRatio = 0.5 }) {
  const f = (Math.max(0, +canopyCoverPct || 0) / 100) * Math.max(0, +crownRatio || 0) / 3;
  if (canopyCoverPct > 0 && f >= 0.05 && +canopyHtFt >= 6) {
    const H = +canopyHtFt;
    return { waf: 0.555 / (Math.sqrt(f * H) * Math.log((20 + 0.36 * H) / (0.13 * H))), sheltered: true, crownFill: f };
  }
  const H = +depthFt;
  return { waf: H > 0 ? 1.83 / Math.log((20 + 0.36 * H) / (0.13 * H)) : 0, sheltered: false, crownFill: f };
}

// ── fire shape ────────────────────────────────────────────────────────────
/**
 * Length-to-width ratio from effective wind speed in mi/h (Anderson 1983, as coded in
 * BehavePlus and FARSITE): 0.936 e^(0.1147 U) + 0.461 e^(-0.0692 U) - 0.397, at most 8.
 * (Anderson's published form is 0.936 e^(0.2566 U) + 0.461 e^(-0.1548 U) - 0.397 with U in
 * m/s; 0.2566 x 0.44704 = 0.1147 and 0.1548 x 0.44704 = 0.0692.)
 */
export function lengthToWidth(ueMph) {
  const u = Math.max(0, +ueMph || 0);
  if (u < 1e-7) return 1;
  return Math.min(8, 0.936 * Math.exp(0.1147 * u) + 0.461 * Math.exp(-0.0692 * u) - 0.397);
}
/** Eccentricity of the ellipse from L/W. */
export const eccentricity = (lw) => lw > 1 ? Math.sqrt(lw * lw - 1) / lw : 0;
/** Backing rate from head rate (Anderson 1983 point-source ellipse, ignition at rear focus). */
export const backingRate = (head, lw) => { const e = eccentricity(lw); return head * (1 - e) / (1 + e); };
/** Ellipse perimeter as BehavePlus computes it: pi (a + b) (1 + h/4 + h^2/64), h = ((a - b)/(a + b))^2. */
export const ellipsePerimeter = (a, b) => { if (!(a + b > 1e-7)) return 0; const h = ((a - b) / (a + b)) ** 2; return Math.PI * (a + b) * (1 + h / 4 + h * h / 64); };
/**
 * Point-source ellipse after t minutes. head, back in ft/min. Returns lengths in ft
 * and area in ft2: a, b semi-axes, c focus offset (= center distance from ignition).
 */
export function ellipseAt(head, back, lw, minutes) {
  const t = Math.max(0, +minutes || 0);
  const fwd = head * t, bwd = back * t, length = fwd + bwd;
  const a = length / 2, b = lw > 0 ? a / lw : 0;
  const width = 2 * b;
  return { minutes: t, forward: fwd, backing: bwd, flanking: b, length, width, a, b, c: (fwd - bwd) / 2, area: Math.PI * a * b, perimeter: ellipsePerimeter(a, b) };
}

// ── fireline intensity, flame length, hauling chart ───────────────────────
/** Byram (1959) fireline intensity, Btu/ft/s, from heat per unit area (Btu/ft2) and ROS (ft/min). */
export const byramIntensity = (hpa, rosFtMin) => hpa * rosFtMin / 60;
/** Byram (1959) flame length, ft. */
export const flameLength = (I) => I > 0 ? 0.45 * Math.pow(I, 0.46) : 0;
/** Fireline intensity (Btu/ft/s) from a flame length (ft), Byram inverted. */
export const intensityFromFlame = (L) => L > 0 ? Math.pow(L / 0.45, 1 / 0.46) : 0;
export const HAUL_CLASSES = [
  { n: 1, flame: '< 4 ft', intensity: '< 100 Btu/ft/s', color: '#3ddc97', short: 'Hand crews',
    text: 'Fires can generally be attacked at the head or flanks by persons using hand tools. Handline should hold the fire.' },
  { n: 2, flame: '4 to 8 ft', intensity: '100 to 500 Btu/ft/s', color: '#ffd60a', short: 'Equipment',
    text: 'Fires are too intense for direct attack on the head by persons using hand tools. Handline cannot be relied on to hold the fire. Equipment such as dozers, engines and retardant aircraft can be effective.' },
  { n: 3, flame: '8 to 11 ft', intensity: '500 to 1000 Btu/ft/s', color: '#ff9f1c', short: 'Indirect',
    text: 'Fires may present serious control problems such as torching out, crowning and spotting. Control efforts at the fire head will probably be ineffective.' },
  { n: 4, flame: '> 11 ft', intensity: '> 1000 Btu/ft/s', color: '#ff3b5c', short: 'Head control ineffective',
    text: 'Crowning, spotting and major fire runs are probable. Control efforts at the head of the fire are ineffective.' },
];
/** Hauling chart class (Andrews and Rothermel 1982) by flame length; the intensity band is reported alongside. */
export function haulingClass(flameFt, intensity) {
  const byFlame = flameFt < 4 ? 1 : flameFt < 8 ? 2 : flameFt < 11 ? 3 : 4;
  const byI = intensity < 100 ? 1 : intensity < 500 ? 2 : intensity < 1000 ? 3 : 4;
  return { ...HAUL_CLASSES[byFlame - 1], byIntensity: byI };
}

// ── the whole run ─────────────────────────────────────────────────────────
const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
const norm360 = (d) => ((d % 360) + 360) % 360;
// BehavePlus 6 does not apply the limit unless the user turns it on (following Andrews,
// Cruz and Rothermel 2013 and Andrews 2018), and when on it uses Rothermel's 0.9 x IR.
// The alternate 96.8 x IR^(1/3) is the revised form proposed by Andrews, Cruz and
// Rothermel (2013); it is offered as an option, not the default.
export const WIND_LIMITS = {
  off: 'Not applied (BehavePlus 6 default)',
  original: 'Rothermel (1972): 0.9 x IR ft/min (BehavePlus when the limit is on)',
  revised: 'Andrews, Cruz and Rothermel (2013) alternate: 96.8 x IR^(1/3) ft/min',
};
/** Effective wind speed limit, ft/min, IR in Btu/ft2/min. */
export function windLimit(IR, mode = 'off') {
  if (mode === 'off') return Infinity;
  if (mode === 'original') return 0.9 * IR;
  return 96.8 * Math.cbrt(IR);
}

/**
 * Surface fire behavior for uniform fuel, weather and slope.
 * in: { model, m1, m10, m100, herb, woody (all %), wind20Mph, windFromDeg,
 *       midflameMph (optional, overrides 20-ft wind x WAF), waf (optional override),
 *       canopyCoverPct, canopyHtFt, crownRatio, slopePct, aspectDeg (direction the slope faces),
 *       windLimit ('off'|'original'|'revised'), minutes }
 * Directions are compass degrees. windFromDeg is where the wind blows FROM.
 * dirMaxDeg (output) is the direction the head moves TOWARD.
 */
export function surfaceFire(inp) {
  const fm = typeof inp.model === 'object' ? inp.model : fuelModel(inp.model);
  if (!fm) throw new Error(`Unknown fuel model: ${inp.model}`);
  const m1 = +inp.m1;
  const tl = defaultTimelag(m1);
  const M = { m1, m10: inp.m10 ?? tl.m10, m100: inp.m100 ?? tl.m100, herb: inp.herb ?? 120, woody: inp.woody ?? 150 };
  for (const k of Object.keys(M)) M[k] = +M[k];
  const fb = fuelbed(fm, M);
  const wa = windAdjustment({ depthFt: fm.depth, canopyCoverPct: inp.canopyCoverPct, canopyHtFt: inp.canopyHtFt, crownRatio: inp.crownRatio });
  const waf = inp.waf != null && inp.waf !== '' ? +inp.waf : wa.waf;
  const midMph = inp.midflameMph != null && inp.midflameMph !== '' ? +inp.midflameMph : (+inp.wind20Mph || 0) * waf;
  const U = midMph * FTMIN_PER_MPH;
  const slopePct = +inp.slopePct || 0;
  const windFrom = +inp.windFromDeg || 0;
  const windTo = norm360(windFrom + 180);
  const upslope = norm360((+inp.aspectDeg || 0) + 180);
  const phiW = fb.R0 > 0 ? phiWind(fb, U) : 0;
  const phiS = fb.R0 > 0 ? phiSlope(fb, slopePct) : 0;
  // Vector sum (Albini 1976 as in BehavePlus): slope vector toward upslope, wind vector toward windTo.
  // Components in compass frame: x = east, y = north.
  const sx = phiS * Math.sin(rad(upslope)), sy = phiS * Math.cos(rad(upslope));
  const wx = phiW * Math.sin(rad(windTo)), wy = phiW * Math.cos(rad(windTo));
  const vx = sx + wx, vy = sy + wy;
  let phiE = Math.hypot(vx, vy);
  let dirMax = phiE > 1e-12 ? norm360(deg(Math.atan2(vx, vy))) : (phiW > 0 ? windTo : upslope);
  let Ue = effWind(fb, phiE);
  const limitMode = inp.windLimit || 'off';
  const Ulim = windLimit(fb.IR, limitMode);
  let limited = false;
  if (Ue > Ulim) { limited = true; Ue = Ulim; phiE = fb.C * Math.pow(Ue, fb.B) * Math.pow(fb.betaRatio, -fb.E); }
  const head = fb.R0 * (1 + phiE);
  const UeMph = Ue / FTMIN_PER_MPH;
  const lw = head > 0 ? lengthToWidth(UeMph) : 1;
  const back = backingRate(head, lw);
  const flank = (head + back) / (2 * lw);
  const I = byramIntensity(fb.HPA, head), Ib = byramIntensity(fb.HPA, back), If = byramIntensity(fb.HPA, flank);
  const FL = flameLength(I);
  const minutes = inp.minutes != null ? +inp.minutes : 60;
  const shape = ellipseAt(head, back, lw, minutes);
  return {
    model: fm.code, modelName: fm.name, fm, moist: M, cured: fb.cured, fb,
    waf, sheltered: wa.sheltered, crownFill: wa.crownFill, wind20Mph: +inp.wind20Mph || 0, midflameMph: midMph,
    windFromDeg: windFrom, slopePct, aspectDeg: +inp.aspectDeg || 0, upslopeDeg: upslope,
    phiW, phiS, phiE, R0: fb.R0, IR: fb.IR, HPA: fb.HPA, tr: fb.tr, sigma: fb.sigma, beta: fb.beta, betaRatio: fb.betaRatio,
    mxLive: fb.mxLive, mxDead: fm.mxDead / 100,
    UeFtMin: Ue, UeMph, windLimitMode: limitMode, windLimitFtMin: Ulim, windLimitMph: Ulim / FTMIN_PER_MPH, windLimited: limited,
    dirMaxDeg: dirMax, head, back, flank, headChH: head * CHH_PER_FTMIN, backChH: back * CHH_PER_FTMIN, flankChH: flank * CHH_PER_FTMIN,
    intensity: I, intensityBack: Ib, intensityFlank: If, flame: FL, flameBack: flameLength(Ib), flameFlank: flameLength(If),
    lw, ecc: eccentricity(lw), shape, minutes, haul: haulingClass(FL, I),
  };
}

// ── geometry on the map ───────────────────────────────────────────────────
/** Offset a lat/lon by east and north distances in ft (local flat Earth, fine at fire scale). */
export function offsetFt(lat, lon, eastFt, northFt) {
  const mE = eastFt * M_PER_FT, mN = northFt * M_PER_FT;
  return [lon + mE / (111320 * Math.cos(rad(lat))), lat + mN / 110574];
}
/**
 * The ellipse ring as [lon, lat] pairs, ignition at the rear focus, long axis
 * toward dirDeg. head, back in ft (distances, not rates). Counterclockwise, closed.
 */
export function ellipseRing(origin, forwardFt, backingFt, lw, dirDeg, steps = 72) {
  const a = (forwardFt + backingFt) / 2, b = lw > 0 ? a / lw : 0, c = (forwardFt - backingFt) / 2;
  const br = rad(dirDeg), sb = Math.sin(br), cb = Math.cos(br);
  const ring = [];
  for (let i = 0; i < steps; i++) {
    const th = 2 * Math.PI * i / steps;
    const u = c + a * Math.cos(th), v = b * Math.sin(th); // u forward, v to the left
    // left of a heading (sb, cb) in east/north is (-cb, sb)
    const east = u * sb - v * cb, north = u * cb + v * sb;
    ring.push(offsetFt(origin.lat, origin.lon, east, north));
  }
  // counterclockwise check (shoelace in lon/lat)
  let s = 0; for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; s += x1 * y2 - x2 * y1; }
  if (s < 0) ring.reverse();
  ring.push(ring[0].slice());
  return ring;
}
/**
 * GeoJSON FeatureCollection of the spread ellipse for a surfaceFire result,
 * at the elapsed time and (optionally) at fractions of it. The first feature is
 * the full elapsed time (kind 'ellipse'); rings at fractions have kind 'ring'.
 */
export function spreadGeoJSON(origin, r, { fractions = [1], steps = 72 } = {}) {
  if (!origin || !r || !(r.head > 0)) return { type: 'FeatureCollection', features: [] };
  const feats = [...fractions].sort((x, y) => y - x).map(fr => {
    const t = r.minutes * fr, s = ellipseAt(r.head, r.back, r.lw, t);
    return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ellipseRing(origin, s.forward, s.backing, r.lw, r.dirMaxDeg, steps)] },
      properties: { kind: fr === 1 ? 'ellipse' : 'ring', fraction: fr, minutes: t, model: r.model, headFtMin: r.head, dirMaxDeg: r.dirMaxDeg, lengthToWidth: r.lw, areaAcres: s.area / FT2_PER_ACRE, forwardFt: s.forward, backingFt: s.backing, flankingFt: s.flanking } };
  });
  return { type: 'FeatureCollection', features: feats };
}

// ── formatting helpers ────────────────────────────────────────────────────
export const COMPASS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (d) => COMPASS16[Math.round(norm360(d) / 22.5) % 16];
