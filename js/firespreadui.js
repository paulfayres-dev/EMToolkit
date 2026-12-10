// Surface fire spread panel and map layer, self-contained so the Wildland Fire
// page can mount it. The math is in firespreadlib.js (Rothermel 1972 with Albini
// 1976, as in BehavePlus, FlamMap and FARSITE); this file is the form, the
// results, the ellipse on the map, and the exports.
//
//   import { mountSpread } from './firespreadui.js';
//   const fs = mountSpread(el, { map, L, getOrigin, getWeather, onChange });
//   fs.getGeoJSON()   // FeatureCollection of the spread ellipse (and its 1/4, 1/2, 3/4 rings)
//
// `map` may be a MapLibre GL map (what EM Toolkit pages use) or a Leaflet map (pass
// the Leaflet namespace as `L`). Both are drawn with the same GeoJSON.
import * as F from './firespreadlib.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (v) => Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : '-';
const n1 = (v) => Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-';
const n2 = (v) => Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
const sig = (v) => !Number.isFinite(v) ? '-' : v >= 100 ? n0(v) : v >= 10 ? n1(v) : n2(v);
const distTxt = (ft) => ft >= 2640 ? `${n2(ft / 5280)} mi` : `${n0(ft)} ft`;
const KEY = 'emt.firespread.v1';
const ELAPSED = [[30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h']];
const LIMITS_TEXT = 'Uniform fuel, weather and slope. Point-source ellipse. No crown fire or spotting. Planning estimate, not a prediction. Validate locally.';
const METHOD_REFS = [
  'Rothermel, R.C. 1972. A mathematical model for predicting fire spread in wildland fuels. USDA Forest Service Res. Pap. INT-115.',
  'Albini, F.A. 1976. Computer-based models of wildland fire behavior: a user\'s manual. USDA Forest Service INT-30.',
  'Andrews, P.L. 2018. The Rothermel surface fire spread model and associated developments: a comprehensive explanation. USDA Forest Service Gen. Tech. Rep. RMRS-GTR-371.',
  'Anderson, H.E. 1982. Aids to determining fuel models for estimating fire behavior. USDA Forest Service Gen. Tech. Rep. INT-122.',
  'Scott, J.H.; Burgan, R.E. 2005. Standard fire behavior fuel models: a comprehensive set for use with Rothermel\'s surface fire spread model. USDA Forest Service Gen. Tech. Rep. RMRS-GTR-153.',
  'Albini, F.A.; Baughman, R.G. 1979. Estimating windspeeds for predicting wildland fire behavior. USDA Forest Service Res. Pap. INT-221 (as given in Andrews 2012, RMRS-GTR-266).',
  'Andrews, P.L.; Cruz, M.G.; Rothermel, R.C. 2013. Examination of the wind speed limit function in the Rothermel surface fire spread model. Int. J. Wildland Fire 22: 959-969.',
  'Byram, G.M. 1959. Combustion of forest fuels. In: Davis, K.P., ed. Forest fire: control and use. McGraw-Hill.',
  'Anderson, H.E. 1983. Predicting wind-driven wild land fire size and shape. USDA Forest Service Res. Pap. INT-305.',
  'Andrews, P.L.; Rothermel, R.C. 1982. Charts for interpreting wildland fire behavior characteristics. USDA Forest Service Gen. Tech. Rep. INT-131.',
];
const METHOD_HTML = `
  <p><b>Spread.</b> Rothermel (1972) surface fire spread model with the Albini (1976) revisions, as written up in Andrews (2018) and coded in BehavePlus, FlamMap and FARSITE: dead and live categories, size-class weighting, live fuel moisture of extinction from the fine dead to fine live load ratio.</p>
  <p><b>Fuel models.</b> Anderson (1982) 13 and Scott and Burgan (2005) 40. In dynamic models live herbaceous load moves to dead as the grass cures: all of it at 30% herbaceous moisture or less, none at 120% or more, linear between; the cured part takes the 1-h moisture.</p>
  <p><b>Wind.</b> Midflame wind = 20-ft wind x wind adjustment factor (Albini and Baughman 1979): unsheltered 1.83 / ln((20 + 0.36 H) / 0.13 H) for fuel bed depth H; sheltered by canopy when crown fill (cover x crown ratio / 3) is 5% or more. Wind and slope effects add as vectors to give the direction of maximum spread and the effective wind speed (Albini 1976). The effective wind speed limit is off by default, as in BehavePlus 6 following Andrews, Cruz and Rothermel (2013); it can be turned on.</p>
  <p><b>Intensity and flame.</b> Heat per unit area = reaction intensity x 384 / SAV. Fireline intensity = heat per unit area x spread rate / 60; flame length = 0.45 I^0.46 (Byram 1959). Hauling chart classes from Andrews and Rothermel (1982).</p>
  <p><b>Shape.</b> Point-source ellipse (Anderson 1983, as in BehavePlus): length-to-width ratio from effective wind speed, ignition at the rear focus, backing rate from the eccentricity, flank rate = half the width per unit time.</p>
  <p><b>Checked against</b> the BehavePlus 6 calculation engine's own test cases (USDA Forest Service "behave" library), within 0.2%. Run your own cases in BehavePlus before relying on a number.</p>
  <ol class="fsx-refs">${METHOD_REFS.map(r => `<li>${esc(r)}</li>`).join('')}</ol>`;

const DEFAULTS = {
  model: 'GR2', m1: 6, m10: 7, m100: 8, tlLinked: true, herb: 30, woody: 60,
  wind20Mph: 10, windFromDeg: 180, slopePct: 0, aspectDeg: 180,
  canopyCoverPct: 0, canopyHtFt: 30, crownRatio: 0.5, wafOverride: '',
  windLimit: 'off', minutes: 60, customMin: 90, label: '',
};
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window or blocked storage */ } };

let fdfmCalc = null;
const fdfmReady = import('./firewxlib.js').then(m => { fdfmCalc = typeof m.fdfmCalc === 'function' ? m.fdfmCalc : null; }).catch(() => { fdfmCalc = null; });

let uid = 0;
/**
 * Mount the fire spread panel into `container`.
 * @param {HTMLElement} container
 * @param {object} o
 * @param {object} [o.map] MapLibre GL map or Leaflet map
 * @param {object} [o.L] Leaflet namespace (only for a Leaflet map)
 * @param {() => ({lat:number, lon:number}|null)} [o.getOrigin] page ignition point
 * @param {() => ({windMph20ft:number, windFromDeg:number, tempF:number, rh:number}|null)} [o.getWeather]
 * @param {(state:{result:object|null, geojson:object, origin:object|null, inputs:object}) => void} [o.onChange]
 * @returns {{getGeoJSON:Function, getResult:Function, getInputs:Function, getOrigin:Function, setOrigin:Function, refreshWeather:Function, recompute:Function, destroy:Function}}
 */
export function mountSpread(container, { map = null, L = null, getOrigin = () => null, getWeather = () => null, onChange = null } = {}) {
  const id = `fsx${++uid}`;
  const S = { inp: { ...DEFAULTS, ...load() }, origin: null, arming: false, fromWx: {}, result: null, error: null, wx: null };
  if (!F.fuelModel(S.inp.model)) S.inp.model = 'GR2';
  container.classList.add('fsx');
  container.innerHTML = html(id);
  const $ = (sel) => container.querySelector(sel);
  const $$ = (sel) => [...container.querySelectorAll(sel)];
  const layer = makeLayer(map, L, id);

  // ── inputs ──
  function fill() {
    for (const el of $$('[data-k]')) {
      const k = el.dataset.k, v = S.inp[k];
      if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v ?? '';
    }
    for (const b of $$('[data-min]')) b.classList.toggle('on', +b.dataset.min === S.inp.minutes);
    const custom = !ELAPSED.some(([m]) => m === S.inp.minutes);
    $('[data-min="custom"]').classList.toggle('on', custom);
    $(`#${id}-custom`).classList.toggle('fsx-hide', !custom);
    for (const k of ['wind20Mph', 'windFromDeg', 'm1']) { const t = $(`[data-tag="${k}"]`); if (t) t.hidden = !S.fromWx[k]; }
    $(`#${id}-tl`).textContent = S.inp.tlLinked ? 'Assumed: 1-h + 1 and + 2 points. Edit to override.' : 'Entered values.';
    const fm = F.fuelModel(S.inp.model);
    $(`#${id}-fmnote`).textContent = fm ? `${fm.source}. Depth ${fm.depth} ft, dead extinction moisture ${fm.mxDead}%${fm.dynamic ? ', dynamic (grass cures with herbaceous moisture)' : ', static'}${fm.heat !== 8000 ? `, heat content ${fm.heat} Btu/lb` : ''}.` : '';
  }
  container.addEventListener('input', (e) => {
    const el = e.target.closest('[data-k]'); if (!el) return;
    const k = el.dataset.k;
    let v = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' || el.type === 'text' ? el.value : el.value === '' ? '' : +el.value;
    S.inp[k] = v;
    delete S.fromWx[k];
    if (k === 'm1' && S.inp.tlLinked && Number.isFinite(+v)) { const t = F.defaultTimelag(+v); S.inp.m10 = t.m10; S.inp.m100 = t.m100; }
    if (k === 'm10' || k === 'm100') S.inp.tlLinked = false;
    if (k === 'customMin') S.inp.minutes = Math.max(1, +v || 60);
    run();
  });
  container.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !container.contains(b)) return;
    if (b.dataset.min) {
      S.inp.minutes = b.dataset.min === 'custom' ? Math.max(1, +S.inp.customMin || 90) : +b.dataset.min;
      return run();
    }
    if (b.dataset.dead) { const d = F.DEAD_SCENARIOS[b.dataset.dead]; Object.assign(S.inp, { m1: d.m1, m10: d.m10, m100: d.m100, tlLinked: false }); delete S.fromWx.m1; return run(); }
    if (b.dataset.live) { const l = F.LIVE_SCENARIOS[b.dataset.live]; Object.assign(S.inp, { herb: l.herb, woody: l.woody }); return run(); }
    if (b.dataset.act === 'relink') { S.inp.tlLinked = true; const t = F.defaultTimelag(+S.inp.m1); S.inp.m10 = t.m10; S.inp.m100 = t.m100; return run(); }
    if (b.dataset.act === 'arm') { setArm(!S.arming); return; }
    if (b.dataset.act === 'pageorigin') { S.origin = null; setArm(false); return run(); }
    if (b.dataset.act === 'wx') { refreshWeather(true); return; }
    if (b.dataset.act === 'fdfm') { useFdfm(); return; }
    if (b.dataset.act === 'csv') { download(`fire-spread-${stamp()}.csv`, csv(), 'text/csv'); return; }
    if (b.dataset.act === 'print') { printSummary(); return; }
  });

  // ── origin ──
  const origin = () => S.origin || validLL(safe(getOrigin)) || null;
  function setArm(on) {
    S.arming = !!on && !!layer;
    $(`#${id}-arm`).classList.toggle('on', S.arming);
    $(`#${id}-arm`).textContent = S.arming ? 'Click the map...' : 'Set on map';
    layer?.cursor(S.arming);
  }
  layer?.onClick((ll) => { if (!S.arming) return false; S.origin = ll; setArm(false); run(); return true; });

  // ── weather ──
  function refreshWeather(explicit) {
    const w = safe(getWeather);
    S.wx = w;
    if (!w) { if (explicit) note('No forecast weather is available from the page. Enter the wind by hand.'); fill(); return; }
    if (Number.isFinite(+w.windMph20ft)) { S.inp.wind20Mph = Math.round(+w.windMph20ft * 10) / 10; S.fromWx.wind20Mph = true; }
    if (Number.isFinite(+w.windFromDeg)) { S.inp.windFromDeg = Math.round(+w.windFromDeg); S.fromWx.windFromDeg = true; }
    // 1-h moisture from forecast temperature and RH when js/firewxlib.js is present (marked, editable).
    fdfmReady.then(() => { $(`#${id}-fdfm`).hidden = !(fdfmCalc && Number.isFinite(+w.tempF) && Number.isFinite(+w.rh)); useFdfm(true); });
    run();
  }
  function useFdfm(quiet) {
    const w = S.wx;
    if (!fdfmCalc || !w || !Number.isFinite(+w.tempF) || !Number.isFinite(+w.rh)) { if (!quiet) note('Fine dead fuel moisture needs forecast temperature and RH.'); return; }
    const m = Math.round(fdfmCalc(+w.tempF, +w.rh) * 10) / 10;
    S.inp.m1 = m; S.fromWx.m1 = true;
    if (S.inp.tlLinked) { const t = F.defaultTimelag(m); S.inp.m10 = t.m10; S.inp.m100 = t.m100; }
    run();
  }
  function note(t) { const el = $(`#${id}-note`); el.textContent = t; el.hidden = !t; }

  // ── run ──
  function inputsForModel() {
    const i = S.inp;
    return {
      model: i.model, m1: +i.m1, m10: +i.m10, m100: +i.m100, herb: +i.herb, woody: +i.woody,
      wind20Mph: +i.wind20Mph || 0, windFromDeg: +i.windFromDeg || 0, slopePct: +i.slopePct || 0, aspectDeg: +i.aspectDeg || 0,
      canopyCoverPct: +i.canopyCoverPct || 0, canopyHtFt: +i.canopyHtFt || 0, crownRatio: +i.crownRatio || 0,
      waf: i.wafOverride === '' || i.wafOverride == null ? null : +i.wafOverride, windLimit: i.windLimit, minutes: +i.minutes || 60,
    };
  }
  function check(m) {
    const bad = [];
    for (const [k, lab, lo, hi] of [['m1', '1-h moisture', 1, 60], ['m10', '10-h moisture', 1, 60], ['m100', '100-h moisture', 1, 60], ['herb', 'Live herbaceous moisture', 30, 300], ['woody', 'Live woody moisture', 30, 300],
      ['wind20Mph', '20-ft wind', 0, 100], ['slopePct', 'Slope', 0, 400], ['canopyCoverPct', 'Canopy cover', 0, 100], ['crownRatio', 'Crown ratio', 0, 1], ['minutes', 'Elapsed time', 1, 1440]]) {
      const v = m[k]; if (!Number.isFinite(v) || v < lo || v > hi) bad.push(`${lab} should be ${lo} to ${hi}`);
    }
    if (m.waf != null && !(m.waf > 0 && m.waf <= 1)) bad.push('Wind adjustment factor override should be between 0 and 1');
    return bad;
  }
  function run() {
    save(S.inp);
    const m = inputsForModel(), bad = check(m);
    S.error = bad.length ? bad.join('. ') + '.' : null;
    S.result = null;
    if (!S.error) { try { S.result = F.surfaceFire(m); } catch (err) { S.error = String(err.message || err); } }
    fill(); renderResults(); draw();
    if (typeof onChange === 'function') { try { onChange({ result: S.result, geojson: getGeoJSON(), origin: origin(), inputs: { ...S.inp } }); } catch (err) { console.warn('firespread onChange', err); } }
    container.dispatchEvent(new CustomEvent('firespread:change', { detail: { result: S.result, origin: origin() } }));
  }
  function getGeoJSON({ fractions = [0.25, 0.5, 0.75, 1], steps = 96 } = {}) { return F.spreadGeoJSON(origin(), S.result, { fractions, steps }); }
  function draw() { layer?.draw(getGeoJSON(), origin(), S.result); }

  // ── results ──
  function renderResults() {
    const o = origin(), r = S.result;
    $(`#${id}-origin`).innerHTML = o ? `<b>${o.lat.toFixed(5)}, ${o.lon.toFixed(5)}</b> <span class="fsx-muted">${S.origin ? 'set on the map' : 'from the page'}</span>` : '<span class="fsx-muted">Not set. Use Set on map, or pick a point on the page.</span>';
    $(`#${id}-pageorigin`).hidden = !S.origin || !validLL(safe(getOrigin));
    const out = $(`#${id}-out`);
    if (S.error) { out.innerHTML = `<p class="fsx-err">${esc(S.error)}</p>`; return; }
    if (!r) { out.innerHTML = ''; return; }
    const wafTxt = `${n2(r.waf)}${r.sheltered ? ' (sheltered by canopy)' : ' (unsheltered)'}${S.inp.wafOverride !== '' && S.inp.wafOverride != null ? ', entered' : ''}`;
    $(`#${id}-waf`).textContent = `Midflame wind ${n1(r.midflameMph)} mi/h. Wind adjustment factor ${wafTxt}.`;
    if (!(r.head > 0)) {
      const why = r.IR === 0 ? `Fuel moisture is at or above the moisture of extinction (dead ${n0(r.mxDead * 100)}%${r.fb.cat?.live?.f > 0 ? `, live ${n0(r.mxLive * 100)}%` : ''}). The model predicts no spread.` : 'The model predicts no spread for these inputs.';
      out.innerHTML = `<div class="fsx-haul" style="--c:#5c6b80"><b>No spread</b><p>${esc(why)}</p></div>`;
      return;
    }
    const h = r.haul, s = r.shape, t = r.minutes;
    const tTxt = t % 60 === 0 ? `${t / 60} h` : `${n0(t)} min`;
    const cell = (k, v, u = '', sub = '') => `<div class="fsx-cell"><span class="fsx-k">${esc(k)}</span><b>${v}</b>${u ? ` <i>${esc(u)}</i>` : ''}${sub ? `<span class="fsx-sub">${sub}</span>` : ''}</div>`;
    const flags = [];
    if (r.windLimited) flags.push(`Effective wind limited to ${n1(r.windLimitMph)} mi/h (${F.WIND_LIMITS[r.windLimitMode]}).`);
    if (r.cured > 0 && r.cured < 1) flags.push(`${n0(r.cured * 100)}% of the live herbaceous load treated as cured (dead).`);
    if (r.cured === 1) flags.push('All live herbaceous load treated as cured (dead).');
    if (r.lw >= 8) flags.push('Length-to-width ratio is at its cap of 8.');
    out.innerHTML = `
      <div class="fsx-haul" style="--c:${h.color}"><span class="fsx-k">Hauling chart class ${h.n} of 4 (Andrews and Rothermel 1982)</span><b>${esc(h.short)}</b><p>${esc(h.text)}</p>
        <span class="fsx-sub">Flame length ${esc(h.flame)}, intensity ${esc(h.intensity)}.${h.byIntensity !== h.n ? ` By intensity alone this is class ${h.byIntensity}.` : ''}</span></div>
      <div class="fsx-grid">
        ${cell('Head rate of spread', sig(r.head), 'ft/min', `${sig(r.headChH)} ch/h`)}
        ${cell('Flame length, head', sig(r.flame), 'ft', `Flank ${sig(r.flameFlank)} ft, back ${sig(r.flameBack)} ft`)}
        ${cell('Fireline intensity, head', n0(r.intensity), 'Btu/ft/s', `Flank ${n0(r.intensityFlank)}, back ${n0(r.intensityBack)}`)}
        ${cell('Direction of max spread', `${n0(r.dirMaxDeg)}&deg;`, F.compass(r.dirMaxDeg), 'Heading toward, from north')}
        ${cell('Flanking rate', sig(r.flank), 'ft/min', `${sig(r.flankChH)} ch/h`)}
        ${cell('Backing rate', sig(r.back), 'ft/min', `${sig(r.backChH)} ch/h`)}
        ${cell('Effective wind speed', n1(r.UeMph), 'mi/h', `Midflame ${n1(r.midflameMph)} mi/h`)}
        ${cell('Length-to-width ratio', n2(r.lw), '', `Eccentricity ${n2(r.ecc)}`)}
        ${cell('Heat per unit area', n0(r.HPA), 'Btu/ft2')}
        ${cell('Reaction intensity', n0(r.IR), 'Btu/ft2/min')}
      </div>
      <h4 class="fsx-h4">After ${esc(tTxt)} from a point ignition</h4>
      <div class="fsx-grid">
        ${cell('Area', sig(s.area / F.FT2_PER_ACRE), 'acres')}
        ${cell('Perimeter', distTxt(s.perimeter), '', `${n0(s.perimeter / 66)} ch`)}
        ${cell('Forward spread', distTxt(s.forward), '', `${n0(s.forward / 66)} ch`)}
        ${cell('Backing spread', distTxt(s.backing), '', `${n0(s.backing / 66)} ch`)}
        ${cell('Flanking spread (each side)', distTxt(s.flanking), '', `${n0(s.flanking / 66)} ch`)}
        ${cell('Length x width', `${distTxt(s.length)} x ${distTxt(s.width)}`)}
      </div>
      ${flags.length ? `<ul class="fsx-flags">${flags.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      ${o ? '<p class="fsx-muted fsx-small">Map: the ellipse at the elapsed time, with lighter rings at 1/4, 1/2 and 3/4 of it. The ignition point sits at the rear focus.</p>' : '<p class="fsx-muted fsx-small">Set an ignition point to draw the ellipse on the map.</p>'}`;
  }

  // ── exports ──
  function rows() {
    const r = S.result, i = S.inp, o = origin(), fm = F.fuelModel(i.model);
    const R = [['Label', i.label || '', ''], ['Run at', new Date().toISOString(), 'UTC'],
      ['Ignition latitude', o ? o.lat.toFixed(6) : '', 'deg'], ['Ignition longitude', o ? o.lon.toFixed(6) : '', 'deg'],
      ['Fuel model', fm ? `${fm.code} ${fm.name}` : i.model, fm?.source || ''],
      ['1-h moisture', i.m1, '%' + (S.fromWx.m1 ? ' (from forecast temp/RH)' : '')], ['10-h moisture', i.m10, '%' + (i.tlLinked ? ' (assumed 1-h + 1)' : '')], ['100-h moisture', i.m100, '%' + (i.tlLinked ? ' (assumed 1-h + 2)' : '')],
      ['Live herbaceous moisture', i.herb, '%'], ['Live woody moisture', i.woody, '%'],
      ['20-ft wind speed', i.wind20Mph, 'mi/h' + (S.fromWx.wind20Mph ? ' (from forecast)' : '')], ['Wind from', i.windFromDeg, 'deg' + (S.fromWx.windFromDeg ? ' (from forecast)' : '')],
      ['Slope', i.slopePct, '%'], ['Aspect (slope faces)', i.aspectDeg, 'deg'], ['Canopy cover', i.canopyCoverPct, '%'], ['Canopy height', i.canopyHtFt, 'ft'], ['Crown ratio', i.crownRatio, 'fraction'],
      ['Wind limit', F.WIND_LIMITS[i.windLimit] || i.windLimit, ''], ['Elapsed time', i.minutes, 'min']];
    if (r) R.push(['Wind adjustment factor', r.waf.toFixed(3), r.sheltered ? 'sheltered' : 'unsheltered'], ['Midflame wind', r.midflameMph.toFixed(2), 'mi/h'],
      ['Effective wind speed', r.UeMph.toFixed(2), 'mi/h'], ['Wind limit exceeded', r.windLimited ? 'yes' : 'no', ''],
      ['Head rate of spread', r.head.toFixed(2), 'ft/min'], ['Head rate of spread', r.headChH.toFixed(2), 'ch/h'],
      ['Flanking rate of spread', r.flank.toFixed(2), 'ft/min'], ['Backing rate of spread', r.back.toFixed(3), 'ft/min'],
      ['Direction of maximum spread', r.dirMaxDeg.toFixed(1), 'deg from north, toward'],
      ['Reaction intensity', r.IR.toFixed(1), 'Btu/ft2/min'], ['Heat per unit area', r.HPA.toFixed(1), 'Btu/ft2'],
      ['Fireline intensity, head', r.intensity.toFixed(1), 'Btu/ft/s'], ['Flame length, head', r.flame.toFixed(2), 'ft'],
      ['Fireline intensity, flank', r.intensityFlank.toFixed(1), 'Btu/ft/s'], ['Flame length, flank', r.flameFlank.toFixed(2), 'ft'],
      ['Fireline intensity, back', r.intensityBack.toFixed(1), 'Btu/ft/s'], ['Flame length, back', r.flameBack.toFixed(2), 'ft'],
      ['Hauling chart class', `${r.haul.n} ${r.haul.short}`, 'Andrews and Rothermel 1982'],
      ['Length-to-width ratio', r.lw.toFixed(3), ''], ['Live moisture of extinction', (r.mxLive * 100).toFixed(1), '%'], ['Herbaceous load cured', (r.cured * 100).toFixed(0), '%'],
      ['Area', (r.shape.area / F.FT2_PER_ACRE).toFixed(2), 'acres'], ['Perimeter', r.shape.perimeter.toFixed(0), 'ft'],
      ['Forward spread distance', r.shape.forward.toFixed(0), 'ft'], ['Backing spread distance', r.shape.backing.toFixed(0), 'ft'], ['Flanking spread distance', r.shape.flanking.toFixed(0), 'ft']);
    R.push(['Limits', LIMITS_TEXT, '']);
    return R;
  }
  function csv() {
    const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return ['Item,Value,Unit or note', ...rows().map(r => r.map(q).join(','))].join('\r\n') + '\r\n';
  }
  function printSummary() {
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fire spread estimate</title>
<style>body{font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;background:#fff;margin:24px;max-width:780px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ddd;padding:4px 6px;vertical-align:top}td:nth-child(2){font-weight:600}.lim{border:2px solid #b00;padding:8px 10px;margin:10px 0;font-weight:600}ol{padding-left:18px}li{margin:3px 0}p{margin:6px 0}</style></head><body>
<h1>Surface fire spread estimate${S.inp.label ? `: ${esc(S.inp.label)}` : ''}</h1><p>EM Toolkit, ${esc(new Date().toLocaleString('en-US'))}</p>
<div class="lim">${esc(LIMITS_TEXT)}</div>
<table>${rows().filter(r => r[0] !== 'Limits').map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')}</table>
<h2>Method</h2>${METHOD_HTML}
<script>addEventListener('load',()=>setTimeout(()=>print(),200))<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(doc); w.document.close(); } else download(`fire-spread-${stamp()}.html`, doc, 'text/html');
  }

  // ── start ──
  run();
  refreshWeather(false);

  return {
    getGeoJSON, getResult: () => S.result, getInputs: () => ({ ...S.inp }), getOrigin: origin,
    setOrigin(ll) { S.origin = validLL(ll); run(); },
    refreshWeather: () => refreshWeather(true), recompute: run,
    destroy() { setArm(false); layer?.remove(); container.innerHTML = ''; container.classList.remove('fsx'); },
  };
}

// ── helpers ──
function safe(fn) { try { return typeof fn === 'function' ? fn() : null; } catch { return null; } }
function validLL(p) { if (!p) return null; const lat = +p.lat, lon = +p.lon; return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null; }
function stamp() { return new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''); }
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

function html(id) {
  const groups = Object.entries(F.FUEL_GROUPS).map(([g, label]) => `<optgroup label="${esc(label)}">${F.FUEL_ORDER.filter(c => F.FUEL_MODELS[c].group === g).map(c => { const m = F.FUEL_MODELS[c]; return `<option value="${esc(c)}">${esc(g === 'anderson' ? `FM${c}` : c)} ${esc(m.name)}</option>`; }).join('')}</optgroup>`).join('');
  const num = (k, label, attrs = '', tag = '') => `<label>${esc(label)}${tag ? ` <span class="fsx-tag" data-tag="${k}" hidden>from forecast</span>` : ''}<input type="number" inputmode="decimal" data-k="${k}" ${attrs}></label>`;
  return `
  <div class="fsx-top"><b>Surface fire spread</b><span class="fsx-muted">Rothermel model, as in BehavePlus</span></div>
  <p class="fsx-limits">${esc(LIMITS_TEXT)}</p>
  <p class="fsx-note" id="${id}-note" hidden></p>
  <fieldset class="fsx-fs"><legend>Ignition point</legend>
    <div id="${id}-origin" class="fsx-origin"></div>
    <div class="fsx-btns"><button type="button" class="small toggle" id="${id}-arm" data-act="arm">Set on map</button><button type="button" class="small" id="${id}-pageorigin" data-act="pageorigin" hidden>Use the page point</button></div>
  </fieldset>
  <fieldset class="fsx-fs"><legend>Fuel</legend>
    <label>Fuel model<select data-k="model">${groups}</select></label>
    <p class="fsx-hint">Hint: GR models for pasture and native grass, GS where brush is mixed in, SH for shrubland, TL or TU under timber and woodland. Confirm on the ground.</p>
    <p class="fsx-hint" id="${id}-fmnote"></p>
  </fieldset>
  <fieldset class="fsx-fs"><legend>Fuel moisture, %</legend>
    <div class="fsx-row3">${num('m1', '1-h', 'min="1" max="60" step="0.5"', 'm1')}${num('m10', '10-h', 'min="1" max="60" step="0.5"')}${num('m100', '100-h', 'min="1" max="60" step="0.5"')}</div>
    <p class="fsx-hint"><span id="${id}-tl"></span> <button type="button" class="fsx-link" data-act="relink">Reset to 1-h + 1, + 2</button></p>
    <div class="fsx-btns"><button type="button" class="small" id="${id}-fdfm" data-act="fdfm" hidden title="Fine dead fuel moisture from forecast temperature and RH (Fosberg / Simard, js/firewxlib.js). No shading or time-of-day correction.">1-h from forecast temp and RH</button></div>
    <div class="fsx-presets"><span class="fsx-k">Dead presets (Scott and Burgan 2005)</span>${Object.entries(F.DEAD_SCENARIOS).map(([k, d]) => `<button type="button" class="small" data-dead="${k}" title="${esc(`${d.m1} / ${d.m10} / ${d.m100} %`)}">${esc(d.label)}</button>`).join('')}</div>
    <div class="fsx-row2">${num('herb', 'Live herbaceous', 'min="30" max="300" step="5"')}${num('woody', 'Live woody', 'min="30" max="300" step="5"')}</div>
    <div class="fsx-presets"><span class="fsx-k">Season presets (live herb / woody)</span>${Object.entries(F.LIVE_SCENARIOS).map(([k, l]) => `<button type="button" class="small" data-live="${k}">${esc(l.label)} <i>${l.herb}/${l.woody}</i></button>`).join('')}</div>
  </fieldset>
  <fieldset class="fsx-fs"><legend>Wind and terrain</legend>
    <div class="fsx-row2">${num('wind20Mph', '20-ft wind, mi/h', 'min="0" max="100" step="1"', 'wind20Mph')}${num('windFromDeg', 'Wind from, deg', 'min="0" max="360" step="5"', 'windFromDeg')}</div>
    <div class="fsx-btns"><button type="button" class="small" data-act="wx">Refresh from forecast</button></div>
    <div class="fsx-row2">${num('slopePct', 'Slope, %', 'min="0" max="400" step="1"')}${num('aspectDeg', 'Aspect (slope faces), deg', 'min="0" max="360" step="5"')}</div>
    <details class="fsx-more"><summary>Canopy and wind adjustment</summary>
      <div class="fsx-row3">${num('canopyCoverPct', 'Canopy cover, %', 'min="0" max="100" step="5"')}${num('canopyHtFt', 'Canopy height, ft', 'min="0" max="200" step="5"')}${num('crownRatio', 'Crown ratio', 'min="0" max="1" step="0.05"')}</div>
      <label>Wind adjustment factor override (blank to compute)<input type="number" data-k="wafOverride" min="0.05" max="1" step="0.01" placeholder="computed"></label>
      <label>Effective wind speed limit<select data-k="windLimit">${Object.entries(F.WIND_LIMITS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
    </details>
    <p class="fsx-hint" id="${id}-waf"></p>
  </fieldset>
  <fieldset class="fsx-fs"><legend>Elapsed time</legend>
    <div class="fsx-seg" role="group" aria-label="Elapsed time">${ELAPSED.map(([m, l]) => `<button type="button" data-min="${m}">${l}</button>`).join('')}<button type="button" data-min="custom">Custom</button></div>
    <label id="${id}-custom" class="fsx-hide">Custom, minutes<input type="number" data-k="customMin" min="1" max="1440" step="5"></label>
  </fieldset>
  <div id="${id}-out" class="fsx-out" aria-live="polite"></div>
  <label>Label for exports (optional)<input type="text" data-k="label" maxlength="120" placeholder="e.g. FM 148 grass fire"></label>
  <div class="fsx-btns"><button type="button" class="small" data-act="csv">Download CSV</button><button type="button" class="small" data-act="print">Printable summary</button></div>
  <details class="fsx-method"><summary>Method and sources</summary>${METHOD_HTML}</details>`;
}

// ── map layer: MapLibre GL or Leaflet ──
function makeLayer(map, L, id) {
  if (!map) return null;
  const COLOR = '#ff6b1a';
  if (typeof map.addSource === 'function') {
    const SRC = `${id}-ell`, PT = `${id}-pt`;
    const EMPTY = { type: 'FeatureCollection', features: [] };
    let last = { gj: EMPTY, pts: EMPTY }, handlers = [];
    const ensure = () => {
      try {
        if (!map.getSource(SRC)) {
          map.addSource(SRC, { type: 'geojson', data: last.gj });
          map.addSource(PT, { type: 'geojson', data: last.pts });
          map.addLayer({ id: `${SRC}-fill`, type: 'fill', source: SRC, filter: ['==', ['get', 'kind'], 'ellipse'], paint: { 'fill-color': COLOR, 'fill-opacity': 0.16 } });
          map.addLayer({ id: `${SRC}-ring`, type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'ring'], paint: { 'line-color': COLOR, 'line-width': 1, 'line-opacity': 0.45, 'line-dasharray': [2, 2] } });
          map.addLayer({ id: `${SRC}-line`, type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'ellipse'], paint: { 'line-color': COLOR, 'line-width': 2.2 } });
          map.addLayer({ id: `${PT}-dir`, type: 'line', source: PT, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#ffd166', 'line-width': 2 } });
          map.addLayer({ id: `${PT}-pt`, type: 'circle', source: PT, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
        }
        return true;
      } catch { return false; }
    };
    const push = () => { if (ensure()) { map.getSource(SRC)?.setData(last.gj); map.getSource(PT)?.setData(last.pts); } };
    const onStyle = () => push();
    map.on('styledata', onStyle); map.on('load', onStyle);
    const api = {
      draw(gj, origin, r) { last = { gj, pts: pointsFor(origin, r) }; push(); },
      cursor(on) { try { map.getCanvas().style.cursor = on ? 'crosshair' : ''; } catch { /* no canvas */ } },
      onClick(fn) { const h = (e) => { if (fn({ lat: +e.lngLat.lat.toFixed(6), lon: +e.lngLat.lng.toFixed(6) })) e.originalEvent?.stopPropagation?.(); }; map.on('click', h); handlers.push(['click', h]); },
      remove() {
        map.off('styledata', onStyle); map.off('load', onStyle); for (const [ev, h] of handlers) map.off(ev, h);
        try { for (const l of [`${PT}-pt`, `${PT}-dir`, `${SRC}-line`, `${SRC}-ring`, `${SRC}-fill`]) if (map.getLayer(l)) map.removeLayer(l); for (const s of [SRC, PT]) if (map.getSource(s)) map.removeSource(s); } catch { /* style gone */ }
      },
    };
    return api;
  }
  if (L && typeof map.addLayer === 'function') {
    const group = L.layerGroup().addTo(map); let clickH = null;
    return {
      draw(gj, origin, r) {
        group.clearLayers();
        for (const f of gj.features) {
          const ll = f.geometry.coordinates[0].map(([x, y]) => [y, x]);
          group.addLayer(f.properties.kind === 'ellipse' ? L.polygon(ll, { color: COLOR, weight: 2.2, fillColor: COLOR, fillOpacity: 0.16 }) : L.polygon(ll, { color: COLOR, weight: 1, opacity: 0.45, dashArray: '4 4', fill: false }));
        }
        for (const p of pointsFor(origin, r).features) {
          if (p.geometry.type === 'Point') group.addLayer(L.circleMarker([p.geometry.coordinates[1], p.geometry.coordinates[0]], { radius: 6, color: '#fff', weight: 2, fillColor: COLOR, fillOpacity: 1 }));
          else group.addLayer(L.polyline(p.geometry.coordinates.map(([x, y]) => [y, x]), { color: '#ffd166', weight: 2 }));
        }
      },
      cursor(on) { try { map.getContainer().style.cursor = on ? 'crosshair' : ''; } catch { /* no container */ } },
      onClick(fn) { clickH = (e) => fn({ lat: +e.latlng.lat.toFixed(6), lon: +e.latlng.lng.toFixed(6) }); map.on('click', clickH); },
      remove() { if (clickH) map.off('click', clickH); group.remove(); },
    };
  }
  return null;
}
function pointsFor(origin, r) {
  if (!origin) return { type: 'FeatureCollection', features: [] };
  const feats = [{ type: 'Feature', geometry: { type: 'Point', coordinates: [origin.lon, origin.lat] }, properties: { kind: 'ignition' } }];
  if (r && r.head > 0) {
    const d = r.shape.forward, b = r.dirMaxDeg * Math.PI / 180;
    feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[origin.lon, origin.lat], F.offsetFt(origin.lat, origin.lon, d * Math.sin(b), d * Math.cos(b))] }, properties: { kind: 'head' } });
  }
  return { type: 'FeatureCollection', features: feats };
}

export { spreadGeoJSON, surfaceFire, FUEL_MODELS } from './firespreadlib.js';
