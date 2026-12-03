// Atmospheric dispersion: Gaussian plume/puff (passive) and Britter–McQuaid (dense gas),
// evaluated along a terrain-steerable centreline trajectory, then rasterised to a
// wind-aligned grid with terrain-aware vertical profiles.
import { G, R_GAS, P_ATM, sigmas, windAtHeight, roughnessToUrbanFraction, airDensity, kgm3ToPpm } from './atmosphere.js';
import { gasDensity } from './thermo.js';

// ── math helpers ───────────────────────────────────────────────────────────
export function erf(x) {
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
const SQ2PI = Math.sqrt(2 * Math.PI);

// ── Britter & McQuaid (1988) Workbook correlations ───────────────────────────
// Each curve: [Cm/C0, [[αmax, slope, intercept], ...]] with β = slope·α + intercept
const BM_CONT = [
  [0.1,   [[-0.55, 0, 1.75], [-0.14, 0.24, 1.88], [9, -0.50, 1.78]]],
  [0.05,  [[-0.68, 0, 1.92], [-0.29, 0.36, 2.16], [-0.18, 0, 2.06], [9, -0.56, 1.96]]],
  [0.02,  [[-0.69, 0, 2.08], [-0.31, 0.45, 2.39], [-0.16, 0, 2.25], [9, -0.54, 2.16]]],
  [0.01,  [[-0.70, 0, 2.25], [-0.29, 0.49, 2.59], [-0.20, 0, 2.45], [9, -0.52, 2.35]]],
  [0.005, [[-0.67, 0, 2.40], [-0.28, 0.59, 2.80], [-0.15, 0, 2.63], [9, -0.49, 2.56]]],
  [0.002, [[-0.69, 0, 2.60], [-0.25, 0.39, 2.87], [-0.13, 0, 2.77], [9, -0.50, 2.71]]],
];
const BM_INST = [
  [0.1,   [[-0.44, 0, 0.70], [0.43, 0.26, 0.81], [9, 0, 0.93]]],
  [0.05,  [[-0.56, 0, 0.85], [0.31, 0.26, 1.00], [9, -0.12, 1.12]]],
  [0.02,  [[-0.66, 0, 0.95], [0.32, 0.36, 1.19], [9, -0.26, 1.38]]],
  [0.01,  [[-0.71, 0, 1.15], [0.37, 0.34, 1.39], [9, -0.38, 1.66]]],
  [0.005, [[-0.52, 0, 1.48], [0.24, 0.26, 1.62], [9, -0.30, 1.75]]],
  [0.002, [[0.27, 0, 1.83], [9, -0.32, 1.92]]],
  [0.001, [[-0.10, 0, 2.075], [9, -0.27, 2.05]]],
];
function bmBeta(segs, a) {
  for (const [amax, m, c] of segs) if (a <= amax) return m * a + c;
  const l = segs[segs.length - 1]; return l[1] * a + l[2];
}
/** Build Cm/C0 vs x function from a B-M table: returns {f(x), xEnd, rEnd}. */
function bmCurve(table, alpha, lengthScale) {
  const pts = table.map(([r, segs]) => [Math.log(lengthScale * 10 ** bmBeta(segs, alpha)), Math.log(r)]);
  for (let i = 1; i < pts.length; i++) if (pts[i][0] <= pts[i - 1][0]) pts[i][0] = pts[i - 1][0] + 1e-3;
  const f = (x) => {
    const lx = Math.log(Math.max(x, 0.01));
    let i = 1;
    if (lx <= pts[0][0]) i = 1; else { while (i < pts.length - 1 && lx > pts[i][0]) i++; }
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const ly = y0 + (y1 - y0) * (lx - x0) / (x1 - x0);
    return Math.min(1, Math.exp(ly));
  };
  return { f, xEnd: Math.exp(pts[pts.length - 1][0]), rEnd: table[table.length - 1][0] };
}

// ── Release classification ───────────────────────────────────────────────────
export function denseGasCriteria(chem, src, met) {
  const ta = met.tempK;
  const rhoA = airDensity(ta);
  const rho0 = gasDensity(chem.mw, src.tempK, P_ATM);
  const g0 = G * (rho0 - rhoA) / rhoA;
  const u = Math.max(met.u10, 1);
  const out = { rho0, rhoA, g0, relDensity: rho0 / rhoA };
  if (g0 <= 0) return { ...out, dense: false, ri: 0 };
  if (src.instantaneous) {
    const V0 = src.mass / rho0;
    const ri = Math.sqrt(g0 * Math.cbrt(V0)) / u;
    return { ...out, V0, ri, threshold: 0.2, dense: ri >= 0.2 };
  }
  const q0 = src.rate / rho0;
  const D = Math.sqrt(q0 / u);
  const ri = Math.cbrt(g0 * q0 / (u ** 3 * D));
  return { ...out, q0, D, ri, threshold: 0.15, dense: ri >= 0.15 };
}

/**
 * Build the along-path concentration profile.
 * @returns object with arrays over s (downwind path distance): s, cpk (kg/m³ peak ground
 *   centreline), sy, sz (effective lateral/vertical spreads), dense flag, plus helpers.
 */
export function buildProfile(chem, src, met, opts = {}) {
  const N = 420;
  const sMax = opts.sMax ?? 30000;
  const s = new Float64Array(N), cpk = new Float64Array(N), sy = new Float64Array(N), sz = new Float64Array(N);
  const isDense = new Uint8Array(N);
  const urbanAt = opts.urbanAt || (() => met.urbanFraction ?? 0);
  const H = src.height || 0;
  const zRef = 10;
  const uPlume = Math.max(1, windAtHeight(met.u10, zRef, Math.max(H, 10), met.cls, met.urbanFraction ?? 0));
  const u10 = Math.max(met.u10, 1);
  const Lmix = met.mixHeight;
  const ta = met.tempK;
  const Q = src.rate, M = src.mass, Td = src.duration;
  const crit = denseGasCriteria(chem, src, met);
  const mode = opts.denseMode || 'auto';
  const useDense = mode === 'dense' ? crit.g0 > 0 : mode === 'auto' ? crit.dense : false;
  const toKg = (volFrac) => volFrac * P_ATM * (chem.mw / 1000) / (R_GAS * ta);

  // initial source size → virtual distance for lateral spread
  const sy0 = Math.max(src.diameter || 1, 0.5) / 4.3;

  // Dense-gas curves
  let cont = null, inst = null, Lb = 0, D = 0, V0 = 0, notes = [];
  if (useDense) {
    const rho0 = crit.rho0;
    const q0 = Q / rho0;
    D = Math.sqrt(q0 / u10);
    const aC = 0.2 * Math.log10(crit.g0 ** 2 * q0 / u10 ** 5);
    cont = bmCurve(BM_CONT, Math.min(aC, 1), D);
    V0 = M / rho0;
    const aI = 0.5 * Math.log10(crit.g0 * Math.cbrt(V0) / u10 ** 2);
    inst = bmCurve(BM_INST, Math.min(aI, 1), Math.cbrt(V0));
    Lb = q0 * crit.g0 / u10 ** 3;
    if (aC > 1 || aI > 1) notes.push('Dense-gas parameter α outside Britter–McQuaid correlation range (> 1); values extrapolated.');
    notes.push(`Dense-gas model (Britter–McQuaid): ρ₀/ρa = ${crit.relDensity.toFixed(2)}, Richardson criterion ${crit.ri.toFixed(2)} ≥ ${crit.threshold}.`);
  }

  // Passive Gaussian peak (kg/m³) at ground centreline at distance x
  const vert = (z, H, szv) => {
    if (Lmix && szv > 1.6 * Lmix) return SQ2PI * szv / Lmix;
    let v = 0;
    for (let n = -2; n <= 2; n++) {
      const o = 2 * n * (Lmix || 1e9);
      v += Math.exp(-((z - H + o) ** 2) / (2 * szv * szv)) + Math.exp(-((z + H + o) ** 2) / (2 * szv * szv));
    }
    return v;
  };
  const gaussPeak = (x, uf) => {
    const [syx0] = sigmas(met.cls, 1, uf);
    let [syx, szx] = sigmas(met.cls, x, uf);
    syx = Math.sqrt(syx * syx + sy0 * sy0);
    const V = vert(opts.receptorHeight || 0, H, szx);
    let c;
    if (src.instantaneous) {
      c = M / ((2 * Math.PI) ** 1.5 * syx * syx * szx) * V;
    } else {
      c = Q / (2 * Math.PI * uPlume * syx * szx) * V * erf(uPlume * Td / (2 * Math.SQRT2 * syx));
    }
    return { c, sy: syx, sz: szx };
  };

  // Dense-gas centreline (vol fraction → kg/m³), choosing continuous / instantaneous by u·Td/x
  const densePeak = (x) => {
    const cc = cont.f(x), ci = inst.f(x);
    const ratio = u10 * Td / Math.max(x, 1);
    let r;
    if (src.instantaneous || ratio <= 0.6) r = ci; else if (ratio >= 2.5) r = cc; else r = Math.min(cc, ci);
    return r;
  };
  const denseEnd = useDense ? (src.instantaneous ? inst.xEnd : Math.max(cont.xEnd, Math.min(inst.xEnd, u10 * Td / 0.6))) : 0;

  // Virtual-source matching for the dense→passive transition
  let xVirt = null;
  for (let i = 0; i < N; i++) {
    const x = Math.exp(Math.log(1) + (Math.log(sMax) - Math.log(1)) * i / (N - 1));
    s[i] = x;
    const uf = urbanAt(x);
    if (useDense && x <= denseEnd) {
      const r = densePeak(x);
      const c = toKg(r);
      const lh = D / 2 + 2 * Lb + 2.5 * Math.cbrt(Lb) * x ** (2 / 3);
      const g = gaussPeak(x, uf);
      const syd = Math.max(0.8 * lh, g.sy);
      // depth from mass-flux conservation for continuous; for puffs use passive σz
      let szd = src.instantaneous ? g.sz : Q / (Math.PI * u10 * syd * Math.max(c, 1e-30));
      szd = Math.min(Math.max(szd, 0.5), g.sz * 3);
      cpk[i] = c; sy[i] = syd; sz[i] = szd; isDense[i] = 1;
    } else if (useDense) {
      if (xVirt === null) {
        // find xv such that passive peak at xv equals dense value at denseEnd
        const target = toKg(densePeak(denseEnd));
        let lo = 0.5, hi = sMax * 4;
        for (let k = 0; k < 60; k++) { const m = Math.sqrt(lo * hi); if (gaussPeak(m, uf).c > target) lo = m; else hi = m; }
        xVirt = Math.sqrt(lo * hi);
      }
      const g = gaussPeak(Math.max(x - denseEnd + xVirt, 1), uf);
      cpk[i] = g.c; sy[i] = g.sy; sz[i] = g.sz;
    } else {
      const g = gaussPeak(x, uf);
      cpk[i] = g.c; sy[i] = g.sy; sz[i] = g.sz;
    }
  }
  // Physical cap: cannot exceed pure vapour density
  const cMax = gasDensity(chem.mw, ta);
  for (let i = 0; i < N; i++) cpk[i] = Math.min(cpk[i], cMax);

  const interp = (arr, x) => {
    if (x <= s[0]) return arr[0];
    if (x >= s[N - 1]) return arr[N - 1];
    const t = (Math.log(x) - Math.log(s[0])) / (Math.log(s[N - 1]) - Math.log(s[0])) * (N - 1);
    const i = Math.floor(t), f = t - i;
    return arr[i] * (1 - f) + arr[i + 1] * f;
  };
  const toPpm = (c) => kgm3ToPpm(c, chem.mw, ta);
  return {
    s, cpk, sy, sz, isDense, N, useDense, crit, notes, uPlume, u10, H, denseEnd,
    at: (x) => ({ c: interp(cpk, x), sy: interp(sy, x), sz: interp(sz, x), dense: x <= denseEnd && useDense }),
    toPpm,
    /** furthest centreline distance where peak ≥ level (ppm) */
    distanceTo(ppm) {
      let last = 0;
      for (let i = 0; i < N; i++) if (toPpm(cpk[i]) >= ppm) last = s[i];
      return last;
    },
    vert,
  };
}

/**
 * Centreline trajectory in local ENU metres from the source, optionally steered by
 * terrain (dense gas drains downslope; stable light-wind flow follows valleys).
 */
export function buildTrajectory(profile, met, terrain, opts = {}) {
  const dirTo = ((met.windFromDeg + 180) % 360) * Math.PI / 180;
  const w = [Math.sin(dirTo), Math.cos(dirTo)]; // east, north
  const sEnd = opts.sEnd;
  const steps = 240;
  const ds = sEnd / steps;
  const pts = [{ e: 0, n: 0, s: 0, h: terrain ? terrain.elev(0, 0) : 0 }];
  let d = [...w];
  const steer = opts.steer !== false && terrain;
  const stable = met.cls === 'E' || met.cls === 'F';
  for (let k = 1; k <= steps; k++) {
    const p = pts[k - 1];
    if (steer) {
      const grad = terrain.grad(p.e, p.n); // dh/de, dh/dn
      let kappa = 0;
      const at = profile.at(p.s + 1);
      if (at.dense && profile.crit.g0 > 0) {
        const ratio = at.c / profile.crit.rho0; // diluted fraction
        const ug = Math.sqrt(profile.crit.g0 * Math.max(ratio, 0) * Math.max(at.sz, 1));
        kappa += 12 * Math.min((ug / profile.u10) ** 2, 2);
      }
      if (stable && met.u10 < 3) kappa += 4 * (3 - met.u10) / 2;
      const tgt = [w[0] - kappa * grad[0], w[1] - kappa * grad[1]];
      const mag = Math.hypot(...tgt) || 1;
      const relax = Math.min(1, ds / 150);
      d = [d[0] * (1 - relax) + tgt[0] / mag * relax, d[1] * (1 - relax) + tgt[1] / mag * relax];
      const m2 = Math.hypot(...d) || 1; d = [d[0] / m2, d[1] / m2];
      // never reverse against the wind by more than 75°
      if (d[0] * w[0] + d[1] * w[1] < Math.cos(75 * Math.PI / 180)) d = [...w];
    }
    const e = p.e + d[0] * ds, n = p.n + d[1] * ds;
    pts.push({ e, n, s: k * ds, h: terrain ? terrain.elev(e, n) : 0 });
  }
  return { pts, w, ds };
}

/**
 * Rasterise concentrations to a wind-aligned grid.
 * Returns {na, nb, a0, b0, da, db, ppm: Float32Array, e(i,j), n(i,j), ...}.
 */
export function rasterise(profile, traj, met, terrain, opts = {}) {
  const { pts, w } = traj;
  const cw = [-w[1], w[0]]; // crosswind (left of downwind)
  const sEnd = pts[pts.length - 1].s;
  // lateral extent: max of |b| of trajectory + 3.2 σy
  let bMin = 0, bMax = 0, aMax = 0;
  for (const p of pts) {
    const a = p.e * w[0] + p.n * w[1], b = p.e * cw[0] + p.n * cw[1];
    const syv = profile.at(Math.max(p.s, 1)).sy * 3.2;
    bMin = Math.min(bMin, b - syv); bMax = Math.max(bMax, b + syv); aMax = Math.max(aMax, a);
  }
  const aMin = -Math.max(sEnd * 0.06, 60);
  aMax = aMax + Math.max(sEnd * 0.04, 40);
  const na = opts.na || 420;
  const da = (aMax - aMin) / na;
  const nb = Math.min(Math.max(Math.ceil((bMax - bMin) / da), 40), 320);
  const db = (bMax - bMin) / nb;
  const ppm = new Float32Array(na * nb);
  const hSrc = pts[0].h;
  const fTF = { A: 1, B: 1, C: 1, D: 0.75, E: 0.5, F: 0.5 }[met.cls];
  const zr = opts.receptorHeight || 0;
  const H = profile.H;
  // speed-up: precompute segment data
  const segs = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const dx = q.e - p.e, dy = q.n - p.n, L2 = dx * dx + dy * dy;
    segs.push({ p, dx, dy, L2, L: Math.sqrt(L2) });
  }
  for (let i = 0; i < na; i++) {
    const a = aMin + (i + 0.5) * da;
    for (let j = 0; j < nb; j++) {
      const b = bMin + (j + 0.5) * db;
      const e = a * w[0] + b * cw[0], n = a * w[1] + b * cw[1];
      // nearest point on trajectory
      let best = Infinity, sBest = 0, off = 0, hPath = hSrc;
      // coarse pass every 8th vertex, then refine ±12 segments
      let kc = 0, bc = Infinity;
      for (let k = 0; k < segs.length; k += 8) { const g = segs[k]; const d2 = (e - g.p.e) ** 2 + (n - g.p.n) ** 2; if (d2 < bc) { bc = d2; kc = k; } }
      const k0 = Math.max(0, kc - 12), k1 = Math.min(segs.length, kc + 13);
      for (let k = k0; k < k1; k++) {
        const g = segs[k];
        let t = ((e - g.p.e) * g.dx + (n - g.p.n) * g.dy) / g.L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = g.p.e + t * g.dx, py = g.p.n + t * g.dy;
        const d2 = (e - px) ** 2 + (n - py) ** 2;
        if (d2 < best) {
          best = d2; sBest = g.p.s + t * g.L;
          const cross = g.dx * (n - g.p.n) - g.dy * (e - g.p.e);
          off = Math.sqrt(d2) * Math.sign(cross || 1);
          hPath = g.p.h;
        }
      }
      if (sBest <= 0.5) {
        // upwind / beside the source: only near-field lateral spread
        const dd = Math.hypot(e, n);
        if (dd > (profile.useDense ? 2 * profile.at(1).sy : 0) + 2) continue;
      }
      const at = profile.at(Math.max(sBest, 1));
      const lat = Math.exp(-(off * off) / (2 * at.sy * at.sy));
      if (lat < 1e-7) continue;
      let vf = 1;
      if (terrain) {
        const hCell = terrain.elev(e, n);
        if (at.dense) {
          const up = Math.max(0, hCell - hPath);
          vf = Math.exp(-(up * up) / (2 * at.sz * at.sz));
        } else {
          const dh = Math.max(0, hCell - hSrc);
          const v0 = profile.vert(zr, H, at.sz);
          const vh = profile.vert(zr + dh, H, at.sz);
          vf = fTF + (1 - fTF) * (v0 > 0 ? vh / v0 : 1);
        }
      }
      ppm[i * nb + j] = profile.toPpm(at.c * lat * vf);
    }
  }
  return {
    na, nb, aMin, bMin, da, db, ppm, w, cw,
    toENU: (a, b) => [a * w[0] + b * cw[0], a * w[1] + b * cw[1]],
    corners() {
      const aM = aMin + na * da, bM = bMin + nb * db;
      return [[aMin, bMax], [aM, bMax], [aM, bMin], [aMin, bMin]].map(([a, b]) => [a * w[0] + b * cw[0], a * w[1] + b * cw[1]]);
    },
    bMax,
  };
}

/** Outdoor concentration time history at a point (s, off) — Palazzi finite-duration form. */
export function timeHistory(profile, src, s, off, vf = 1, tEnd = 3600, n = 240) {
  const at = profile.at(Math.max(s, 1));
  const lat = Math.exp(-(off * off) / (2 * at.sy * at.sy));
  const u = at.dense ? profile.u10 : profile.uPlume;
  const sx = Math.max(at.sy, 1);
  // steady-state centreline (undo finite-duration peak factor)
  const fpk = src.instantaneous ? 1 : erf(u * src.duration / (2 * Math.SQRT2 * sx));
  const css = at.c / Math.max(fpk, 1e-9) * lat * vf;
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = tEnd * k / n;
    let c;
    if (src.instantaneous) {
      c = at.c * lat * vf * Math.exp(-((s - u * t) ** 2) / (2 * sx * sx));
    } else {
      c = css * 0.5 * (erf((u * t - s) / (Math.SQRT2 * sx)) - erf((u * (t - src.duration) - s) / (Math.SQRT2 * sx)));
    }
    out.push({ t, c: Math.max(0, c) });
  }
  return out;
}

/** Indoor concentration via single-zone infiltration model: dCin/dt = ACH/3600·(Cout − Cin). */
export function indoorHistory(outdoor, ach) {
  const k = ach / 3600;
  let cin = 0;
  const out = [{ t: outdoor[0].t, c: 0 }];
  for (let i = 1; i < outdoor.length; i++) {
    const dt = outdoor[i].t - outdoor[i - 1].t;
    const co = (outdoor[i].c + outdoor[i - 1].c) / 2;
    cin = co + (cin - co) * Math.exp(-k * dt);
    out.push({ t: outdoor[i].t, c: cin });
  }
  return out;
}

export { roughnessToUrbanFraction };
