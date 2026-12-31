// Risk Management page: the whole cycle for any agency. Hazards are
// inventoried and profiled, each risk analyzed as likelihood x consequence,
// evaluated against tolerability regions with ALARP, treated with controls
// ranked on the hierarchy of controls, and reviewed when findings arrive.
// Saved in this browser (store.js): 'risks', 'riskcontrols', 'riskfindings',
// and the workspace settings under settings().risk.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory } from './messaging.js';
import { INCIDENT_TYPES } from './fieldlib.js';
import {
  PROFILES, CATEGORIES, LIKELIHOOD, IMPACTS, LIFELINES, REGIONS, DEFAULT_THRESHOLDS, STRATEGIES, HIERARCHY, FIVE_ES, SIDES, CONTROL_STATUS, DECISIONS,
  FINDING_SOURCES, NRI_NOTE, NRI_SOURCE, SOURCES_CITED, CARRIED_NOTE,
  blankRisk, enabledImpacts, riskFigures, region, thresholds, thresholdProblem, alarpStatus, demonstrateAlarp, controlProblems, strategyProblems,
  hierarchyNudge, hierarchyOf, suggestedResidual, benefitCost, chanceWithin, findingProblems, freqFromCounts, reviewState,
  latestHira, fromHira, parseNri, nriCounty, nriHazards, nriPlace, fetchNri, ranked, matrix, registerRows, controlRows, findingRows, csv,
  incidentCounts, totalOf, level,
} from './risklib.js';

mountShell({ module: 'risk' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { tab: 'hazards', open: null, form: null, ex: false, showEx: false, nri: null, mig: null, filter: '', fEdit: null };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the change is credited to you (typed, not verified).', true); $('#me')?.focus(); return false; };
const today = () => new Date().toLocaleDateString('en-CA');
const EX = '<span class="cltag ex">EX</span>';
const money = (n) => (n == null || n === '' || !Number.isFinite(+n) ? '' : `$${Math.round(+n).toLocaleString('en-US')}`);
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const regPill = (g, s) => (g ? `<span class="rkreg" style="--c:${g.color}">${s != null ? `${s} ` : ''}${esc(g.label)}</span>` : '<span class="rkreg" style="--c:#6b7a8c">Not scored</span>');
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }

// ── settings and data ───────────────────────────────────────────────────
const SET = () => {
  const s = store.settings().risk || {};
  return { profile: s.profile || '', impacts: s.impacts || null, th: thresholds(s.th || DEFAULT_THRESHOLDS), appetite: s.appetite || '', rp: s.rp || 100, bca: { years: s.bca?.years || 30, rate: s.bca?.rate ?? 0 } };
};
const saveSet = (patch) => store.saveSettings({ risk: { ...(store.settings().risk || {}), ...patch } });
const profileKey = () => SET().profile || 'em';
const domain = () => profileKey();
const show = (x) => S.showEx || !x.exercise;
const risks = () => store.list('risks').filter(show).sort((a, b) => String(a.label).localeCompare(String(b.label)));
const controls = () => store.list('riskcontrols').filter(show);
const ctlOf = (id) => controls().filter(c => c.riskId === id);
const findings = () => store.list('riskfindings').filter(show).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
const counts = (list = risks()) => incidentCounts(store.list('incidents'), list.map(r => ({ id: r.id, types: r.types || [] })), { exercise: S.ex });
const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, p, v) { const ks = p.split('.'); let x = o; for (const k of ks.slice(0, -1)) { x[k] = x[k] && typeof x[k] === 'object' ? { ...x[k] } : {}; x = x[k]; } x[ks.at(-1)] = v; return o; }
const carriedField = (r, p) => r.carried?.fields?.includes(p) ? ` <span class="rkcarried">(${esc(CARRIED_NOTE)})</span>` : '';

/** Save one field of a risk. Strategy choices are checked before they are kept. */
function saveRisk(id, path, v) {
  const r = store.get('risks', id); if (!r) return;
  const nr = structuredClone(r); setPath(nr, path, v);
  if (nr.carried?.fields?.includes(path)) nr.carried = { ...nr.carried, fields: nr.carried.fields.filter(f => f !== path) };
  if (path === 'strategy' || path === 'strategyReason') {
    const probs = strategyProblems(nr, SET());
    if (path === 'strategy' && v === 'accept' && probs.some(p => /intolerable/.test(p))) { toast(probs.find(p => /intolerable/.test(p)), true, 7000); return false; }
    if (probs.length) toast(probs.join(' '), true, 7000);
  }
  store.put('risks', { ...nr, by: me() });
  return true;
}

// ── fields ──────────────────────────────────────────────────────────────
const fid = (r, p) => `data-f="${esc(p)}" data-id="${esc(r.id)}"`;
const inp = (r, p, { type = 'text', num = false, ph = '', step = '' } = {}) => `<input type="${type}" ${fid(r, p)}${num ? ' data-num' : ''}${step ? ` step="${step}"` : ''} value="${esc(getPath(r, p) ?? '')}" placeholder="${esc(ph)}">`;
const ta = (r, p, ph = '', rows = 2) => `<textarea ${fid(r, p)} rows="${rows}" placeholder="${esc(ph)}">${esc(getPath(r, p) ?? '')}</textarea>`;
const sel = (r, p, opts, { num = false, blank = '-' } = {}) => { const v = getPath(r, p); return `<select ${fid(r, p)}${num ? ' data-num' : ''}>${blank != null ? `<option value="">${esc(blank)}</option>` : ''}${opts.map(([k, l]) => `<option value="${esc(k)}"${String(v ?? '') === String(k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`; };
const L_OPTS = LIKELIHOOD.map(l => [l.n, `${l.n} ${l.label}`]);
const scaleOpts = (imp) => imp.scale.map((t, i) => [i + 1, `${i + 1}: ${t}`]);

// ── header ──────────────────────────────────────────────────────────────
function renderHead() {
  const s = SET();
  $('#note').textContent = store.STORAGE_NOTE;
  $('#who').innerHTML = `<label>You are <input id="me" list="dirNames" placeholder="Your name" autocomplete="off" value="${esc(me() || '')}"></label><datalist id="dirNames">${directory().names.map(n => `<option>${esc(n)}</option>`).join('')}</datalist>
    <span class="meta">Typed, not verified.</span>
    <label>Agency type <select id="prof">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}"${k === profileKey() ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
    <label class="clcheck"><input type="checkbox" id="cntEx"${S.ex ? ' checked' : ''}> Count exercise incidents</label>
    <label class="clcheck"><input type="checkbox" id="showEx"${S.showEx ? ' checked' : ''}> Show exercise records</label>`;
  $('#start').innerHTML = s.profile ? '' : `<div class="rkstart"><h2>Start: what kind of agency is this?</h2><p class="meta">The profile only sets the starting hazard list, the impact types turned on, and the examples. The method is the same for everyone, and you can add any hazard.</p>
    <div class="btns">${Object.entries(PROFILES).map(([k, p]) => `<button class="small" data-pickprof="${k}">${esc(p.label)}</button>`).join('')}</div></div>`;
  const all = risks();
  $('#tnHazards').textContent = all.length ? `(${all.length})` : '';
  const due = all.filter(r => { const v = reviewState(r, today()); return v.overdue || v.flagged; }).length;
  $('#tnLearn').textContent = due ? `(${due} to review)` : '';
  $$('#tabs [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === S.tab); b.setAttribute('aria-selected', b.dataset.tab === S.tab); });
  $('#exports').innerHTML = `<button class="small" data-csv="register">Register CSV</button><button class="small" data-csv="controls">Controls CSV</button><button class="small" data-csv="findings">Findings CSV</button><button class="small" data-print>Print</button>`;
  $('#srcList').innerHTML = SOURCES_CITED.map(t => `<li>${esc(t)}</li>`).join('');
}

function render() {
  renderHead();
  const v = $('#view');
  v.innerHTML = ({ hazards: viewHazards, analyze: viewAnalyze, evaluate: viewEvaluate, treat: viewTreat, learn: viewLearn, settings: viewSettings }[S.tab] || viewHazards)();
  renderPrint();
}

const card = (r, head, body) => { const on = S.open === r.id; const f = riskFigures(r, SET());
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${f.region?.color || '#6b7a8c'}" data-open="${esc(r.id)}"><div class="ch"><div class="am"><b>${r.exercise ? EX : ''}${esc(r.label)}${r.carried ? ' <span class="rkcarried">(carried over)</span>' : ''}</b><span>${head.sub}</span></div><span class="rkpills">${head.pills}</span></div>${on ? `<div class="cd">${body()}</div>` : ''}</div>`; };
const empty = (msg) => `<p class="hint">${msg}</p>`;

// ── 1. Hazards ──────────────────────────────────────────────────────────
function viewHazards() {
  const list = risks(), C = counts(list), have = new Set(store.list('risks').map(r => r.key));
  const prof = PROFILES[S.addFrom || profileKey()];
  const starters = prof.hazards.filter(h => !have.has(h.key));
  const addBox = `<div class="clsec"><h2>Add hazards</h2>
    <div class="rkg2"><label>Starting list <select id="addFrom">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}"${k === (S.addFrom || profileKey()) ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label></div>
    ${starters.length ? `<div class="rkchecks">${starters.map(h => `<label><input type="checkbox" data-starter="${esc(h.key)}"> ${esc(h.label)}</label>`).join('')}</div>
    <div class="btns" style="margin-top:6px"><button class="small" data-allstarters>Tick all</button><button class="small primary" data-addstarters>Add ticked hazards</button></div>` : '<p class="meta">Every hazard on this list is in the inventory.</p>'}
    <h4 style="margin-top:12px">Or add your own</h4>
    <div class="rkg"><label>Hazard<input id="h_label" placeholder="For example: grain elevator dust explosion"></label><label>Category<select id="h_cat">${Object.entries(CATEGORIES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label></div>
    <p class="meta">Count these Incident Log types for it:</p><div class="rkchecks">${INCIDENT_TYPES.map(t => `<label><input type="checkbox" data-ht value="${esc(t)}"> ${esc(t)}</label>`).join('')}</div>
    <label class="clcheck"><input type="checkbox" id="h_ex"> Exercise or training record (tagged EX, never counted as real)</label>
    <div class="btns"><button class="small primary" data-addcustom>Add hazard</button></div></div>`;
  const nri = S.nri;
  const nriBox = `<details class="clsec"${nri ? ' open' : ''}><summary><b>FEMA National Risk Index</b> <span class="meta">county frequency and expected annual loss</span></summary>
    <p class="meta">${esc(NRI_NOTE)} ${esc(NRI_SOURCE.version)}.</p>
    <div class="rkg"><label>County FIPS (5 digits)<input id="nri_fips" inputmode="numeric" value="${esc(nri?.fips || '')}" placeholder="48001"></label><label>or county name<input id="nri_cty" value="${esc(nri?.county || '')}" placeholder="Sample County"></label><label>State<input id="nri_st" value="${esc(nri?.state || '')}" placeholder="TX"></label></div>
    <div class="btns"><button class="small" data-nrifetch>Fetch from FEMA</button></div>
    <label class="rkf" style="margin-top:8px">Or paste the NRI county table (CSV or JSON export)<textarea id="nri_paste" rows="3" placeholder="NRI_ID,STATE,STATEABBRV,COUNTY,STCOFIPS,TRND_AFREQ,TRND_EVNTS,TRND_EALT,..."></textarea></label>
    <div class="btns"><button class="small" data-nriread>Read pasted data</button></div>
    ${nri?.msg ? `<p class="${nri.err ? 'rkwarn' : 'meta'}">${esc(nri.msg)}</p>` : ''}
    ${nri?.haz?.length ? nriTable(nri, list) : ''}</details>`;
  const hiraList = store.list('hira'), latest = latestHira(hiraList);
  const migBox = latest ? `<details class="clsec"${S.mig ? ' open' : ''}><summary><b>Carry over from the Hazard Analysis (old page)</b> <span class="meta">${esc(latest.title || 'latest assessment')}</span></summary>
    <p class="meta">Probability 0 to 3 becomes likelihood 1 to 4; human, property and operations impacts 0 to 3 become life safety, property and continuity 1 to 4. Preparedness, internal response and external support go to the capability notes, not the score. Every carried value is marked "${esc(CARRIED_NOTE)}".</p>
    <div class="btns"><button class="small" data-migprev>Preview</button>${S.mig ? '<button class="small primary" data-migapply>Apply</button><button class="small ghost" data-migcancel>Cancel</button>' : ''}</div>
    ${S.mig ? migTable(S.mig) : ''}</details>` : '';
  const cards = list.length ? list.map(r => { const c = C[r.id] || {}, n = totalOf(c);
    return card(r, { sub: `${esc(CATEGORIES[r.category] || '')}${r.freq?.value != null ? ` · ${esc(r.freq.value)} a year${r.freq.source ? ` (${esc(r.freq.source)})` : ''}` : ' · no frequency yet'} · ${n} local incident${n === 1 ? '' : 's'}`, pills: r.review?.flag ? pill('#ffd166', 'Review') : '' }, () => hazardBody(r, c)); }).join('') : empty('No hazards yet. Add some from the starting list, the National Risk Index, the old Hazard Analysis page, or type your own.');
  return `${addBox}${nriBox}${migBox}<div class="evh"><h2>Hazard inventory</h2></div>${cards}`;
}
function hazardBody(r, c) {
  const fc = freqFromCounts(c), ys = Object.keys(c).map(Number).sort((a, b) => b - a);
  return `<h4>Profile (FEMA)</h4><div class="rkg">
      <label>Location (where)${ta(r, 'profile.location', 'Floodplain along the river, low-water crossings')}</label>
      <label>Extent (how bad it can get)${ta(r, 'profile.extent', 'EF scale, flood depth, acres, magnitude')}</label>
      <label>Previous occurrences${ta(r, 'profile.previous', 'Dates and what happened')}</label>
      <label>Source of previous occurrences${inp(r, 'profile.previousSource', { ph: 'NCEI Storm Events, county records, investigation reports' })}</label>
      <label>Probability of future events${ta(r, 'profile.probability', 'In words, with the basis')}</label></div>
    <h4>Frequency</h4><div class="rkg">
      <label>Annual frequency (events a year)${inp(r, 'freq.value', { type: 'number', num: true, step: 'any', ph: '0.45' })}</label>
      <label>Basis${sel(r, 'freq.basis', [['incidents', 'Incident Log on this device'], ['findings', 'Recorded findings'], ['nri', 'FEMA National Risk Index'], ['manual', 'Typed, with a stated source']])}</label>
      <label>Source (typed, required for a typed value)${inp(r, 'freq.source', { ph: 'Where the number comes from' })}</label></div>
    <p class="meta">Local incidents: ${ys.length ? ys.map(y => `${y}: ${c[y]}`).join(', ') : 'none counted'}${S.ex ? ' (exercises included)' : ' (exercises left out)'}.${fc ? ` ${fc.n} in ${fc.years} year${fc.years === 1 ? '' : 's'} (${fc.from} to ${fc.to}) = ${fc.perYear} a year. <button class="small" data-usefreq="${esc(r.id)}" data-v="${fc.perYear}" data-src="Incident Log on this device, ${fc.from} to ${fc.to}">Use as the frequency</button>` : ''}</p>
    <p class="meta">Count these Incident Log types:</p><div class="rkchecks">${INCIDENT_TYPES.map(t => `<label><input type="checkbox" data-rtype="${esc(t)}" data-id="${esc(r.id)}"${(r.types || []).includes(t) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>
    ${r.nri ? `<p class="meta">National Risk Index (${esc(r.nri.place || '')}, ${esc(r.nri.prefix)}): ${esc(r.nri.afreq ?? '')} a year, ${esc(r.nri.events ?? '')} recorded events, expected annual loss ${money(r.nri.ealt) || 'not given'}. Pasted or fetched ${esc(String(r.nri.at || '').slice(0, 10))}.</p>` : ''}
    <h4>Causes and threats (left side of the bow-tie)</h4><label class="rkf">${ta(r, 'causes', 'One per line: what sets it off', 3)}</label>
    <div class="btns"><button class="small ghost danger" data-delrisk="${esc(r.id)}">Remove this hazard</button></div>`;
}
function nriTable(nri, list) {
  const opts = (h) => `<option value="">Do not apply</option>${list.map(r => `<option value="${esc(r.id)}"${r.key === h.key ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}<option value="new">Add as a new hazard</option>`;
  return `<p class="meta"><b>${esc(nri.place || 'County')}</b>. Typed or pasted values are not verified against FEMA.</p><div class="clscroll"><table class="cltab"><tr><th>NRI hazard</th><th class="num">Annual frequency</th><th class="num">Events</th><th class="num">Expected annual loss</th><th>Apply to</th></tr>
    ${nri.haz.map((h, i) => `<tr><td>${esc(h.label)} <span class="meta">${esc(h.prefix)}</span></td><td class="num">${esc(h.afreq ?? '')}</td><td class="num">${esc(h.events ?? '')}</td><td class="num">${money(h.ealt)}</td><td><select data-nrito="${i}">${opts(h)}</select></td></tr>`).join('')}</table></div>
    <div class="btns" style="margin-top:6px"><button class="small primary" data-nriapply>Apply the chosen rows</button></div>`;
}
function migTable(rows) {
  return `<div class="clscroll"><table class="cltab"><tr><th>Hazard</th><th class="num">Likelihood</th><th class="num">Life safety</th><th class="num">Property</th><th class="num">Continuity</th><th>Capability notes</th><th>Action</th></tr>
    ${rows.map(x => { const r = x.risk; return `<tr><td>${esc(r.label)}</td><td class="num">${r.L ?? '-'}</td><td class="num">${r.cons.life ?? '-'}</td><td class="num">${r.cons.property ?? '-'}</td><td class="num">${r.cons.continuity ?? '-'}</td><td>${esc(r.capability || '')}</td><td>${x.skip ? 'Already in the inventory: skipped' : 'Add'}</td></tr>`; }).join('')}</table></div>`;
}

// ── 2. Analyze ──────────────────────────────────────────────────────────
function viewAnalyze() {
  const list = risks(), s = SET(), en = enabledImpacts(s);
  if (!list.length) return empty('Add hazards on tab 1 first.');
  return `<p class="meta">Consequence impact types turned on: ${en.map(k => esc(IMPACTS.find(i => i.k === k).label)).join(', ')}. Change them in Settings.</p>` + list.map(r => { const f = riskFigures(r, s);
    return card(r, { sub: f.inherent != null ? `Likelihood ${f.L} x consequence ${f.C} = ${f.inherent}` : 'Not scored yet', pills: regPill(f.inhRegion, f.inherent) }, () => analyzeBody(r, f, s, en)); }).join('');
}
function analyzeBody(r, f, s, en) {
  const sug = f.suggestedL, ll = LIKELIHOOD.find(l => l.n === sug);
  const chance = chanceWithin(+r.money?.rp || s.rp, 30);
  return `<h4>Likelihood</h4><div class="rkg"><label>Likelihood (1 to 5)${carriedField(r, 'L')}${sel(r, 'L', L_OPTS, { num: true })}</label></div>
    <p class="meta">${sug ? `Suggested from ${esc(r.freq.value)} a year${r.freq.source ? ` (${esc(r.freq.source)})` : ''}: <b>${sug} ${esc(ll.label)}</b>, ${esc(ll.band)}. You decide. ${level(r.L) !== sug ? `<button class="small" data-usel="${esc(r.id)}" data-v="${sug}">Use ${sug}</button>` : '<span class="rkok">Matches.</span>'}` : 'No annual frequency yet (tab 1), so no suggestion.'}</p>
    <ul class="meta">${LIKELIHOOD.map(l => `<li>${l.n} ${esc(l.label)}: ${esc(l.band)}</li>`).join('')}</ul>
    <h4>Exposure and vulnerability</h4><div class="rkg">
      <label>Exposure (what is in the path)${ta(r, 'exposure', 'Homes, roads, facilities, people in the area')}</label>
      <label>Vulnerability (what makes it fragile)${ta(r, 'vulnerability', 'Mobile homes, nursing homes, people without vehicles, social vulnerability')}</label>
      <label>People exposed (optional)${inp(r, 'counts.people', { type: 'number', num: true })}</label>
      <label>Structures exposed (optional)${inp(r, 'counts.structures', { type: 'number', num: true })}</label>
      <label>Critical facilities exposed (optional)${inp(r, 'counts.facilities', { type: 'number', num: true })}</label></div>
    <h4>Consequence by impact type</h4><div class="rkg">${en.map(k => { const imp = IMPACTS.find(i => i.k === k); return `<label>${esc(imp.label)}${carriedField(r, `cons.${k}`)}${sel(r, `cons.${k}`, scaleOpts(imp), { num: true })}</label>`; }).join('')}</div>
    <p class="meta">Community lifelines (FEMA): ${LIFELINES.map(esc).join(', ')}.</p>
    <p>${f.C != null ? `Overall consequence <b>${f.C}</b>, set by the worst impact: ${f.cKeys.map(k => esc(IMPACTS.find(i => i.k === k).label)).join(', ')}. Score ${f.L ?? '?'} x ${f.C} = ${f.inherent ?? 'needs a likelihood'} ${f.inherent != null ? regPill(f.inhRegion) : ''}` : 'Score at least one impact type.'}</p>
    <h4>Dollar estimates (optional)</h4><div class="rkg">
      <label>Loss per event ($)${inp(r, 'money.lossPerEvent', { type: 'number', num: true, step: 'any' })}</label>
      <label>Return period (years)${inp(r, 'money.rp', { type: 'number', num: true, ph: String(s.rp) })}</label>
      <label>Loss in that event ($)${inp(r, 'money.rpLoss', { type: 'number', num: true, step: 'any' })}</label>
      <label>Basis of the estimates${inp(r, 'money.basis', { ph: 'Appraisal values, NRI, past claims, insurer model' })}</label></div>
    <p class="meta">${f.eal != null ? `Expected annual loss (estimate) = ${esc(r.freq.value)} a year x ${money(r.money.lossPerEvent)} = <b>${money(f.eal)}</b> a year.` : 'Expected annual loss needs an annual frequency and a loss per event.'}${r.money?.rpLoss ? ` 1-in-${esc(r.money.rp || s.rp)}-year loss (estimate): ${money(r.money.rpLoss)}.` : ''}${chance != null ? ` A 1-in-${esc(r.money?.rp || s.rp)}-year event has about a ${Math.round(chance * 100)} percent chance of happening at least once in 30 years.` : ''}</p>
    <h4>Consequences (right side of the bow-tie)</h4><label class="rkf">${ta(r, 'effects', 'One per line: what happens if it occurs', 3)}</label>
    <h4>Capability and readiness (kept apart from the score)</h4><label class="rkf">${ta(r, 'capability', 'Plans, staff, equipment, mutual aid: what treatment changes', 2)}</label>`;
}

// ── 3. Evaluate ─────────────────────────────────────────────────────────
function heatMap(list, s, which) {
  const M = matrix(list, s, which), th = s.th;
  const names = (L, C) => list.filter(r => { const f = riskFigures(r, s); const l = which === 'residual' && f.resSet ? f.resL : f.L, c = which === 'residual' && f.resSet ? f.resC : f.C; return l === L && c === C; }).map(r => r.label);
  let h = `<table class="rkmap" aria-label="${which} risk heat map"><caption>${which === 'residual' ? 'Residual (after controls; inherent where no residual is set)' : 'Inherent (before treatment)'}</caption><tr><th class="ax" scope="col">L \\ C</th>${[1, 2, 3, 4, 5].map(c => `<th scope="col">${c}</th>`).join('')}</tr>`;
  for (let L = 5; L >= 1; L--) {
    h += `<tr><th class="ax" scope="row">${L}</th>`;
    for (let C = 1; C <= 5; C++) { const sc = L * C, g = region(sc, th), n = M[L][C], nm = n ? names(L, C) : [];
      h += `<td class="${n ? 'has' : ''}" style="--c:${g.color}" title="${esc(`${g.label}, score ${sc}${nm.length ? `: ${nm.join(', ')}` : ''}`)}"><b>${sc}</b><i>${esc(g.short)}</i>${n ? `<span class="n" aria-label="${n} risks">${n}</span>` : ''}</td>`; }
    h += '</tr>';
  }
  return `<div>${h}</table><p class="rkaxis">Rows: likelihood 5 (top) to 1. Columns: consequence 1 to 5. Each cell shows the score, the region and the number of risks.</p></div>`;
}
function viewEvaluate() {
  const s = SET(), all = risks(), C = controls();
  if (!all.length) return empty('Add and score hazards first.');
  const rk = ranked(all, s).filter(x => !S.filter || x.f.region?.k === S.filter);
  const legend = Object.values(REGIONS).map(g => `<li><span class="rkreg" style="--c:${g.color}">${esc(g.label)}</span> ${esc(g.action)}</li>`).join('');
  const table = `<div class="clscroll"><table class="cltab"><tr><th>#</th><th>Hazard</th><th class="num">L</th><th class="num">C</th><th class="num">Inherent</th><th>Region</th><th class="num">Residual</th><th>Region</th><th>ALARP</th><th>Strategy</th></tr>
    ${rk.map(x => { const r = x.r, f = x.f, st = alarpStatus(r, C, s); return `<tr><td>${x.rank ?? ''}</td><td>${r.exercise ? EX : ''}${esc(r.label)}</td><td class="num">${f.L ?? ''}</td><td class="num">${f.C ?? ''}</td><td class="num">${f.inherent ?? ''}</td><td>${esc(f.inhRegion?.label || 'Not scored')}</td><td class="num">${f.residual ?? ''}</td><td>${esc(f.resRegion?.label || (f.resSet ? '' : 'Not set'))}</td><td>${esc(st.label)}</td><td>${esc(STRATEGIES[r.strategy]?.label || '')}</td></tr>`; }).join('')}</table></div>`;
  const alarpCards = ranked(all, s).filter(x => x.f.current != null && x.f.region.k !== 'acceptable' && (!S.filter || x.f.region.k === S.filter)).map(x => { const r = x.r, st = alarpStatus(r, C, s);
    const c = st.k === 'demonstrated' ? '#3ddc97' : '#ff8095';
    return `<div class="rkctl" style="border-left:4px solid ${c}"><div class="t">${r.exercise ? EX : ''}${esc(r.label)} ${regPill(x.f.region, x.f.current)} ${pill(c, st.label)}</div>
      ${st.k === 'demonstrated' ? `<p class="meta">Recorded by ${esc(st.by)} (typed, not verified) on ${esc(new Date(st.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}, at a score of ${esc(r.alarp.score)}.</p><div class="btns"><button class="small ghost" data-alarpclear="${esc(r.id)}">Withdraw</button></div>`
        : `${st.lapsed ? `<p class="rkwarn">Was recorded as demonstrated by ${esc(r.alarp.by)} (typed, not verified); it no longer holds.</p>` : ''}<ul class="rkprob">${st.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>${st.problems.length ? `<div class="btns"><button class="small" data-gotreat="${esc(r.id)}">Open in Treat</button></div>` : `<div class="btns"><button class="small primary" data-alarp="${esc(r.id)}">Record ALARP demonstrated</button></div>`}`}</div>`; }).join('');
  return `<div class="clsec"><h2>Risk appetite and regions</h2>${s.appetite ? `<p>${esc(s.appetite)}</p>` : '<p class="meta">No risk appetite statement yet. Write one in Settings.</p>'}
      <p class="meta">Intolerable at a score of ${s.th.intolerable} or more; tolerable if ALARP from ${s.th.acceptable} to ${s.th.intolerable - 1}; broadly acceptable below ${s.th.acceptable}.</p><ul class="meta">${legend}</ul></div>
    <div class="rkg2" style="margin-bottom:8px"><label>Show <select id="regFilter"><option value="">All regions</option>${Object.values(REGIONS).map(g => `<option value="${g.k}"${S.filter === g.k ? ' selected' : ''}>${esc(g.label)}</option>`).join('')}</select></label></div>
    <div class="clsec"><h2>Heat map</h2><div class="rkmaps">${heatMap(all, s, 'inherent')}${heatMap(all, s, 'residual')}</div></div>
    <div class="clsec"><h2>Ranked register <span class="meta">table view, by current score</span></h2>${rk.length ? table : '<p class="meta">No risk in this region.</p>'}</div>
    <div class="clsec"><h2>ALARP</h2><p class="meta">For each risk above the broadly acceptable region, every candidate control gets a decision: adopt, or reject with a written reason why its cost is grossly disproportionate to the risk reduction (Edwards v National Coal Board, 1949). A residual risk still intolerable can never be marked ALARP.</p>${alarpCards || '<p class="meta">No scored risk needs ALARP here.</p>'}</div>`;
}

// ── 4. Treat ────────────────────────────────────────────────────────────
function viewTreat() {
  const s = SET(), all = risks(), C = controls();
  if (!all.length) return empty('Add and score hazards first.');
  return ranked(all, s).map(x => { const r = x.r, f = x.f, mine = C.filter(c => c.riskId === r.id), st = alarpStatus(r, C, s);
    return card(r, { sub: `${STRATEGIES[r.strategy]?.label || 'No strategy yet'} · ${mine.length} control${mine.length === 1 ? '' : 's'} · ${esc(st.label)}`, pills: `${regPill(f.inhRegion, f.inherent)}${f.resSet ? ` to ${regPill(f.resRegion, f.residual)}` : ''}` }, () => treatBody(r, f, s, mine)); }).join('');
}
function ctlForm(r, c = {}) {
  const v = (k, d = '') => esc(c[k] ?? d);
  const opt = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class="cform" id="ctlForm"><h3>${c.id ? 'Edit control' : 'Candidate control'}</h3>
    <label>Control<textarea id="c_text" rows="2" placeholder="What will be done">${v('text')}</textarea></label>
    <div class="rkg"><label>Hierarchy of controls<select id="c_level"><option value="">-</option>${HIERARCHY.map(h => `<option value="${h.k}"${c.level === h.k ? ' selected' : ''}>${h.n} ${esc(h.label)}</option>`).join('')}</select></label>
      <label>Side of the event<select id="c_side"><option value="">-</option>${opt(SIDES, c.side)}</select></label>
      <label>Status<select id="c_status">${opt(CONTROL_STATUS, c.status || 'proposed')}</select></label>
      <label>Owner (typed)<input id="c_owner" value="${v('owner')}" placeholder="Office or position"></label>
      <label>Due<input id="c_due" type="date" value="${v('due')}"></label>
      <label>One-time cost ($)<input id="c_once" type="number" step="any" value="${v('costOnce')}"></label>
      <label>Yearly cost ($)<input id="c_year" type="number" step="any" value="${v('costYear')}"></label>
      <label>Lowers likelihood by (levels)<select id="c_eL">${[0, 1, 2, 3, 4].map(n => `<option${+(c.effectL || 0) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Lowers consequence by (levels)<select id="c_eC">${[0, 1, 2, 3, 4].map(n => `<option${+(c.effectC || 0) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <label>Expected effect<input id="c_eff" value="${v('effectText')}" placeholder="For example: keeps water out of the lift station up to the 100-year flood"></label>
    <p class="meta">5 E's of community risk reduction:</p><div class="rkchecks">${Object.entries(FIVE_ES).map(([k, l]) => `<label><input type="checkbox" data-ce value="${k}"${(c.es || []).includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>
    <div class="rkg"><label>ALARP decision<select id="c_dec">${opt(DECISIONS, c.decision || '')}</select></label>
      <label>Avoided loss per year ($, estimate)<input id="c_av" type="number" step="any" value="${v('avoided')}"></label>
      <label>Useful life (years)<input id="c_life" type="number" value="${v('years')}" placeholder="${SET().bca.years}"></label></div>
    <label>Gross-disproportion justification (required to reject)<textarea id="c_just" rows="2" placeholder="Cost in money, time and trouble against the risk reduction it buys">${v('justification')}</textarea></label>
    <div class="btns"><button class="primary" data-ctlsave="${esc(r.id)}"${c.id ? ` data-cid="${esc(c.id)}"` : ''}>Save</button><button class="ghost" data-ctlcancel>Cancel</button>${c.id ? `<button class="ghost danger" data-ctldel="${esc(c.id)}">Remove</button>` : ''}</div></div>`;
}
function treatBody(r, f, s, mine) {
  const sp = strategyProblems(r, s), nudge = hierarchyNudge(mine), sug = suggestedResidual(r, controls(), s);
  const byLevel = (k) => mine.filter(c => c.level === k && c.status !== 'rejected' && c.decision !== 'reject').length;
  const ctl = (c) => { const h = hierarchyOf(c.level), bc = benefitCost({ avoided: c.avoided, years: c.years || s.bca.years, rate: s.bca.rate, costOnce: c.costOnce, costYear: c.costYear }), probs = controlProblems(c);
    return `<div class="rkctl" style="border-left:4px solid ${c.decision === 'adopt' ? '#3ddc97' : c.decision === 'reject' ? '#8b9bb0' : '#ffd166'}"><div class="t">${c.exercise ? EX : ''}${esc(c.text)}</div>
      <p class="meta">${h ? `${h.n} ${esc(h.label)}` : 'No hierarchy level'}${c.side ? ` · ${c.side === 'prevent' ? 'Prevention' : 'Mitigation'}` : ''}${(c.es || []).length ? ` · ${c.es.map(e => esc(FIVE_ES[e])).join(', ')}` : ''} · ${esc(CONTROL_STATUS[c.status] || 'Proposed')}${c.owner ? ` · ${esc(c.owner)}` : ''}${c.due ? ` · due ${esc(c.due)}` : ''}</p>
      <p class="meta">${esc(DECISIONS[c.decision || ''])}${c.justification ? `: ${esc(c.justification)}` : ''}${c.costOnce || c.costYear ? ` · cost ${money(c.costOnce) || '$0'} once, ${money(c.costYear) || '$0'} a year` : ''}${bc ? ` · benefit-cost ratio ${bc.bcr} (estimate: ${money(bc.benefit)} benefit / ${money(bc.cost)} cost over ${esc(c.years || s.bca.years)} years${s.bca.rate ? ` at ${esc(s.bca.rate * 100)} percent` : ', not discounted'})` : ''}</p>
      ${probs.length ? `<ul class="rkprob">${probs.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}<div class="btns"><button class="small" data-ctledit="${esc(c.id)}">Edit</button></div></div>`; };
  const lines = (t) => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
  const bow = `<div class="rkbow"><div><h5>Causes and prevention</h5><ul>${lines(r.causes).map(x => `<li>${esc(x)}</li>`).join('') || '<li class="meta">Add causes on tab 1</li>'}</ul>${mine.filter(c => c.side === 'prevent' && c.status !== 'rejected' && c.decision !== 'reject').map(c => `<div class="bar">${esc(c.text)}</div>`).join('')}</div>
      <div class="ev">${esc(r.label)}<span class="meta">the event</span></div>
      <div><h5>Mitigation and consequences</h5>${mine.filter(c => c.side === 'mitigate' && c.status !== 'rejected' && c.decision !== 'reject').map(c => `<div class="bar">${esc(c.text)}</div>`).join('')}<ul>${lines(r.effects).map(x => `<li>${esc(x)}</li>`).join('') || '<li class="meta">Add consequences on tab 2</li>'}</ul></div></div>`;
  return `<h4>Strategy (ISO 31000)</h4><div class="rkg"><label>Strategy${sel(r, 'strategy', Object.entries(STRATEGIES).map(([k, x]) => [k, x.label]))}</label><label>Reason${inp(r, 'strategyReason', { ph: 'Required to accept or retain' })}</label></div>
    <p class="meta">${r.strategy ? esc(STRATEGIES[r.strategy].hint) : Object.values(STRATEGIES).map(x => `${esc(x.label)}: ${esc(x.hint)}`).join(' ')}</p>${sp.length ? `<ul class="rkprob">${sp.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    <h4>Hierarchy of controls</h4><ol class="rkladder">${HIERARCHY.map((h, i) => `<li style="--c:${['#3ddc97', '#7bd88f', '#4cc9f0', '#ffd166', '#ff9f1c'][i]}"><span class="n">${byLevel(h.k)} here</span><b>${h.n} ${esc(h.label)}</b>${esc(h.hint)}<p class="meta">Example (${esc(PROFILES[domain()].label.toLowerCase())}): ${esc(h.ex[domain()])}</p></li>`).join('')}</ol>
    ${nudge ? `<p class="rknudge">${esc(nudge)}</p>` : ''}
    <h4>Candidate controls</h4>${mine.map(ctl).join('') || '<p class="meta">None yet. List every control considered, including the ones you reject.</p>'}
    ${S.form?.kind === 'ctl' && S.form.riskId === r.id ? ctlForm(r, S.form.id ? store.get('riskcontrols', S.form.id) || {} : {}) : `<div class="btns"><button class="small primary" data-ctlnew="${esc(r.id)}">+ Candidate control</button></div>`}
    <h4>Bow-tie</h4>${bow}
    <h4>Residual risk (after the controls in place)</h4><div class="rkg"><label>Residual likelihood${sel(r, 'resL', L_OPTS, { num: true })}</label><label>Residual consequence${sel(r, 'resC', IMPACTS[0].scale.map((_, i) => [i + 1, String(i + 1)]), { num: true })}</label></div>
    <p class="meta">${sug ? `From the expected effects of the controls in place: likelihood ${sug.L}, consequence ${sug.C}. You set the residual. <button class="small" data-useres="${esc(r.id)}" data-l="${sug.L}" data-c="${sug.C}">Use ${sug.L} x ${sug.C}</button>` : 'Score the inherent risk first.'}</p>
    <p>${f.inherent != null ? `Inherent ${regPill(f.inhRegion, f.inherent)}` : ''}${f.resSet ? ` to residual ${regPill(f.resRegion, f.residual)}${f.change != null ? ` (${f.change >= 0 ? 'down' : 'up'} ${Math.abs(f.change)})` : ''}` : ' · no residual set yet'}</p>`;
}

// ── 5. Learn ────────────────────────────────────────────────────────────
function findingForm(fx = {}) {
  const list = risks();
  return `<div class="cform" id="fForm"><h3>${fx.id ? 'Edit finding' : 'New finding'}</h3>
    <div class="rkg"><label>Source<select id="f_src"><option value="">-</option>${Object.entries(FINDING_SOURCES).map(([k, l]) => `<option value="${k}"${fx.sourceType === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Date<input id="f_date" type="date" value="${esc(fx.date || today())}"></label><label>Reference (report or case number)<input id="f_ref" value="${esc(fx.ref || '')}"></label></div>
    <label>Short title<input id="f_title" value="${esc(fx.title || '')}" placeholder="Unattended cooking in apartments without cooktop suppressors"></label>
    <label>Location (no names)<input id="f_loc" value="${esc(fx.location || '')}" placeholder="Block or area"></label>
    <label>Contributing factors<textarea id="f_fac" rows="2">${esc(fx.factors || '')}</textarea></label>
    <label>Recommendation<textarea id="f_rec" rows="2">${esc(fx.recommendation || '')}</textarea></label>
    <p class="meta">Linked hazards or risks:</p><div class="rkchecks">${list.map(r => `<label><input type="checkbox" data-flink value="${esc(r.id)}"${(fx.riskIds || []).includes(r.id) ? ' checked' : ''}> ${esc(r.label)}</label>`).join('') || '<span class="meta">Add hazards first.</span>'}</div>
    <p class="meta">This finding changed:</p><div class="rkchecks"><label><input type="checkbox" id="f_chL"${fx.changed?.likelihood ? ' checked' : ''}> Likelihood</label><label><input type="checkbox" id="f_chC"${fx.changed?.consequence ? ' checked' : ''}> Consequence</label><label><input type="checkbox" id="f_chX"${fx.changed?.control ? ' checked' : ''}> A control</label></div>
    ${fx.id ? '' : '<label class="clcheck"><input type="checkbox" id="f_flag" checked> Flag the linked risks for review</label>'}
    <label class="clcheck"><input type="checkbox" id="f_ex"${fx.exercise ? ' checked' : ''}> Exercise or training record (EX)</label>
    <p class="meta">Never put people's names here (no patient, resident or owner names).</p>
    <div class="btns"><button class="primary" data-fsave${fx.id ? `="${esc(fx.id)}"` : ''}>Save</button><button class="ghost" data-fcancel>Cancel</button>${fx.id ? `<button class="ghost danger" data-fdel="${esc(fx.id)}">Remove</button>` : ''}</div></div>`;
}
function viewLearn() {
  const list = risks(), F = findings(), R = new Map(store.list('risks').map(r => [r.id, r])), C = counts(list), t = today();
  const yrs = [...new Set(Object.values(C).flatMap(c => Object.keys(c)))].map(Number).sort((a, b) => b - a).slice(0, 5);
  const fl = F.map(f => `<div class="rkctl"><div class="t">${f.exercise ? EX : ''}${esc(f.title)}</div><p class="meta">${esc(f.date || '')} · ${esc(FINDING_SOURCES[f.sourceType] || '')}${f.ref ? ` · ${esc(f.ref)}` : ''}${f.location ? ` · ${esc(f.location)}` : ''}</p>
      ${f.factors ? `<p class="meta">Factors: ${esc(f.factors)}</p>` : ''}${f.recommendation ? `<p class="meta">Recommendation: ${esc(f.recommendation)}</p>` : ''}
      <p class="meta">Linked: ${(f.riskIds || []).map(id => esc(R.get(id)?.label || 'removed')).join(', ')}${['likelihood', 'consequence', 'control'].filter(k => f.changed?.[k]).length ? ` · changed ${['likelihood', 'consequence', 'control'].filter(k => f.changed?.[k]).join(', ')}` : ''}</p><div class="btns"><button class="small" data-fedit="${esc(f.id)}">Edit</button></div></div>`).join('');
  const rev = list.map(r => { const v = reviewState(r, t); return `<tr><td>${r.exercise ? EX : ''}${esc(r.label)}</td><td>${inp(r, 'review.next', { type: 'date' })}</td><td>${v.overdue ? '<span class="rkbad">Overdue</span>' : v.next ? 'Scheduled' : '<span class="meta">No date</span>'}${v.flagged ? ` <span class="rkwarn">Flagged: ${esc(v.reason)}</span> <button class="small" data-unflag="${esc(r.id)}">Clear flag</button>` : ` <button class="small" data-flag="${esc(r.id)}">Flag</button>`}</td></tr>`; }).join('');
  return `<div class="clsec"><h2>Findings log <span class="btns">${S.form?.kind === 'finding' ? '' : '<button class="small primary" data-fnew>+ Finding</button>'}</span></h2>
      <p class="meta">Investigations, inspections, after-action reports, incidents and studies on either side of a response feed the next risk review. Corrective actions from after-action reports are kept on <a href="aar.html">After-Action &amp; Improvement</a> (shared server, sign-in); record the finding here with the report's reference.</p>
      ${S.form?.kind === 'finding' ? findingForm(S.form.id ? store.get('riskfindings', S.form.id) || {} : {}) : ''}${fl || '<p class="meta">No findings yet.</p>'}</div>
    <div class="clsec"><h2>Reviews</h2>${list.length ? `<div class="clscroll"><table class="cltab"><tr><th>Hazard</th><th>Next review</th><th>State</th></tr>${rev}</table></div>` : '<p class="meta">Add hazards first.</p>'}</div>
    <div class="clsec"><h2>Incidents by hazard and year</h2><p class="meta">From the Incident Log on this device${S.ex ? ', exercises included' : ', exercises left out'}.</p>${list.length ? `<div class="clscroll"><table class="cltab"><tr><th>Hazard</th>${yrs.map(y => `<th class="num">${y}</th>`).join('')}<th class="num">All years</th></tr>${list.map(r => `<tr><td>${esc(r.label)}</td>${yrs.map(y => `<td class="num">${C[r.id]?.[y] || 0}</td>`).join('')}<td class="num">${totalOf(C[r.id])}</td></tr>`).join('')}</table></div>` : ''}</div>`;
}

// ── Settings ────────────────────────────────────────────────────────────
function viewSettings() {
  const s = SET(), en = enabledImpacts(s);
  return `<div class="clsec"><h2>Workspace settings</h2>
    <div class="rkg"><label>Agency type<select id="s_prof">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}"${k === profileKey() ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label></div>
    <p class="meta">Consequence impact types counted (the overall consequence is the worst of these):</p><div class="rkchecks">${IMPACTS.map(i => `<label><input type="checkbox" data-imp="${i.k}"${en.includes(i.k) ? ' checked' : ''}> ${esc(i.label)}</label>`).join('')}</div>
    <h4>Regions on the 5 x 5 matrix</h4><div class="rkg"><label>Intolerable at a score of<input id="s_int" type="number" min="2" max="25" value="${s.th.intolerable}"></label><label>Broadly acceptable below<input id="s_acc" type="number" min="2" max="25" value="${s.th.acceptable}"></label></div>
    <p class="meta">Defaults: intolerable at ${DEFAULT_THRESHOLDS.intolerable}, broadly acceptable below ${DEFAULT_THRESHOLDS.acceptable}.</p>
    <label class="rkf">Risk appetite statement<textarea id="s_app" rows="3" placeholder="What level of risk this agency will accept, in its own words">${esc(s.appetite)}</textarea></label>
    <h4>Estimates</h4><div class="rkg"><label>Default return period (years)<input id="s_rp" type="number" min="2" value="${s.rp}"></label><label>Useful life of a control (years)<input id="s_life" type="number" min="1" value="${s.bca.years}"></label><label>Discount rate (percent, 0 for none)<input id="s_rate" type="number" step="any" min="0" value="${s.bca.rate * 100}"></label></div>
    <p class="meta">Use the discount rate your grant program requires. Backup of everything on this device is in <a href="settings.html#data">Settings, Data and backup</a>.</p>
    <div class="btns"><button class="primary" data-setsave>Save settings</button></div></div>`;
}

// ── print ───────────────────────────────────────────────────────────────
function renderPrint() {
  const s = SET(), all = risks(), C = controls(), F = findings();
  const t = (rows) => `<table>${rows.map((r, i) => `<tr>${r.map(v => i ? `<td>${esc(v)}</td>` : `<th>${esc(v)}</th>`).join('')}</tr>`).join('')}</table>`;
  const R = registerRows(all, C, s), h = R[0], pick = ['Rank', 'Hazard', 'Likelihood (1-5)', 'Overall consequence (1-5)', 'Inherent score', 'Inherent region', 'Residual score', 'Residual region', 'ALARP status', 'Strategy', 'Next review'].map(n => h.indexOf(n));
  $('#printArea').innerHTML = `<h2>Risk register</h2><p>${esc(PROFILES[profileKey()].label)}. Printed ${esc(new Date().toLocaleDateString('en-US'))}. Scores rank risks and support decisions; they are not forecasts. Typed names are not verified.</p>${s.appetite ? `<p>Risk appetite: ${esc(s.appetite)}</p>` : ''}
    ${t(R.map(r => pick.map(i => r[i])))}<h2>Controls</h2>${t(controlRows(C, all, s).map(r => r.slice(0, 14)))}<h2>Findings</h2>${t(findingRows(F, all).map(r => r.slice(0, 8)))}`;
}

// ── actions ─────────────────────────────────────────────────────────────
function addRisks(list, { exercise = false } = {}) {
  if (!needMe()) return;
  const have = new Set(store.list('risks').map(r => r.key));
  const fresh = list.filter(h => !have.has(h.key)).map(h => ({ ...blankRisk(h), exercise, by: me() }));
  if (!fresh.length) return toast('Those hazards are already in the inventory.', true);
  store.putMany('risks', fresh); toast(`${fresh.length} hazard${fresh.length === 1 ? '' : 's'} added.`);
}
function nriShow(recs, { fips, county, state }) {
  const rec = nriCounty(recs, { fips, county, state });
  if (!rec) { S.nri = { fips, county, state, msg: recs.length ? `Read ${recs.length} record${recs.length === 1 ? '' : 's'}, but none matches that county. Check the FIPS code or the county name and state.` : 'Could not read any NRI records from that text. Paste the CSV with its header row, or the JSON.', err: true }; return render(); }
  S.nri = { fips, county, state, rec, place: nriPlace(rec), haz: nriHazards(rec), msg: `Read ${nriPlace(rec) || 'the county'}. Pick where each hazard applies, then apply.` };
  render();
}
function nriApply() {
  if (!needMe() || !S.nri?.haz) return;
  const at = new Date().toISOString(); let n = 0;
  $$('[data-nrito]').forEach(sl => {
    const h = S.nri.haz[+sl.dataset.nrito], to = sl.value; if (!to || !h) return;
    const nri = { prefix: h.prefix, afreq: h.afreq, events: h.events, ealt: h.ealt, place: S.nri.place, at, version: NRI_SOURCE.version };
    const freq = { value: h.afreq, source: `FEMA National Risk Index (${NRI_SOURCE.version}), ${S.nri.place}, ${h.prefix}_AFREQ, pasted or fetched ${at.slice(0, 10)}`, basis: 'nri' };
    if (to === 'new') { store.put('risks', { ...blankRisk({ key: `nri-${h.prefix.toLowerCase()}`, label: h.label, category: 'natural', origin: 'nri', custom: true }), freq, nri, by: me() }); n++; return; }
    const r = store.get('risks', to); if (!r) return;
    store.put('risks', { ...r, freq, nri, by: me() }); n++;
  });
  toast(n ? `National Risk Index values applied to ${n} hazard${n === 1 ? '' : 's'}.` : 'Nothing chosen to apply.', !n);
}
function saveCtl(riskId, cid) {
  if (!needMe()) return;
  const r = store.get('risks', riskId);
  const c = { id: cid || undefined, riskId, text: $('#c_text').value.trim(), level: $('#c_level').value, side: $('#c_side').value, status: $('#c_status').value, owner: $('#c_owner').value.trim(), due: $('#c_due').value,
    costOnce: $('#c_once').value === '' ? null : +$('#c_once').value, costYear: $('#c_year').value === '' ? null : +$('#c_year').value, effectL: +$('#c_eL').value, effectC: +$('#c_eC').value, effectText: $('#c_eff').value.trim(),
    es: $$('[data-ce]:checked').map(i => i.value), decision: $('#c_dec').value, justification: $('#c_just').value.trim(), avoided: $('#c_av').value === '' ? null : +$('#c_av').value, years: $('#c_life').value === '' ? null : +$('#c_life').value, exercise: !!r?.exercise, by: me() };
  if (c.status === 'rejected' && !c.decision) c.decision = 'reject';
  if (c.decision === 'reject') c.status = 'rejected';
  const probs = controlProblems(c);
  if (probs.length) return toast(probs.join(' '), true, 8000);
  if (!c.id) delete c.id;
  store.put('riskcontrols', c); S.form = null; toast('Control saved.'); render();
}
function saveFinding(id) {
  if (!needMe()) return;
  const fx = { id: id || undefined, sourceType: $('#f_src').value, date: $('#f_date').value, ref: $('#f_ref').value.trim(), title: $('#f_title').value.trim(), location: $('#f_loc').value.trim(), factors: $('#f_fac').value.trim(), recommendation: $('#f_rec').value.trim(),
    riskIds: $$('[data-flink]:checked').map(i => i.value), changed: { likelihood: $('#f_chL').checked, consequence: $('#f_chC').checked, control: $('#f_chX').checked }, exercise: $('#f_ex').checked, by: me() };
  const probs = findingProblems(fx);
  if (probs.length) return toast(probs.join(' '), true, 8000);
  const flag = !id && $('#f_flag')?.checked;
  if (!fx.id) delete fx.id;
  store.put('riskfindings', fx);
  if (flag) store.putMany('risks', fx.riskIds.map(rid => store.get('risks', rid)).filter(Boolean).map(r => ({ ...r, review: { ...(r.review || {}), flag: true, reason: `New finding: ${fx.title}` }, by: me() })));
  S.form = null; toast(flag ? 'Finding saved; linked risks flagged for review.' : 'Finding saved.'); render();
}
function saveSettingsForm() {
  const th = { intolerable: +$('#s_int').value, acceptable: +$('#s_acc').value }, p = thresholdProblem(th);
  if (p) return toast(p, true);
  const rate = +$('#s_rate').value || 0;
  if (rate < 0 || rate > 30) return toast('The discount rate is a percent from 0 to 30.', true);
  const impacts = Object.fromEntries($$('[data-imp]').map(i => [i.dataset.imp, i.checked]));
  if (!Object.values(impacts).some(Boolean)) return toast('Turn on at least one impact type.', true);
  saveSet({ profile: $('#s_prof').value, impacts, th, appetite: $('#s_app').value.trim(), rp: Math.max(2, +$('#s_rp').value || 100), bca: { years: Math.max(1, +$('#s_life').value || 30), rate: rate / 100 } });
  toast('Settings saved.'); render();
}
function pickProfile(k) {
  saveSet({ profile: k, impacts: Object.fromEntries(PROFILES[k].impacts.map(i => [i, true])) });
  S.addFrom = k; render();
}

document.addEventListener('click', async (e) => {
  const t = e.target, b = t.closest('button'), d = b?.dataset || {};
  const tab = t.closest('#tabs [data-tab]'); if (tab) { S.tab = tab.dataset.tab; S.form = null; return render(); }
  if (d.pickprof) return pickProfile(d.pickprof);
  if (d.csv) { const s = SET(), all = risks(); const rows = d.csv === 'register' ? registerRows(all, controls(), s) : d.csv === 'controls' ? controlRows(controls(), all, s) : findingRows(findings(), all); return download(`risk_${d.csv}_${today()}.csv`, csv(rows)); }
  if (b && 'print' in d) { renderPrint(); document.body.classList.add('rkprint'); window.print(); setTimeout(() => document.body.classList.remove('rkprint'), 500); return; }
  if (b && 'allstarters' in d) { $$('[data-starter]').forEach(i => { i.checked = true; }); return; }
  if (b && 'addstarters' in d) { const keys = $$('[data-starter]:checked').map(i => i.dataset.starter); if (!keys.length) return toast('Tick the hazards to add.', true); return addRisks(PROFILES[S.addFrom || profileKey()].hazards.filter(h => keys.includes(h.key))); }
  if (b && 'addcustom' in d) { const label = $('#h_label').value.trim(); if (label.length < 3) return toast('Name the hazard.', true); return addRisks([{ key: `x-${Date.now().toString(36)}`, label, category: $('#h_cat').value, types: $$('[data-ht]:checked').map(i => i.value), custom: true, origin: 'custom' }], { exercise: $('#h_ex').checked }); }
  if (b && 'nrifetch' in d) { const fips = $('#nri_fips').value.trim(); if (!/^\d{5}$/.test(fips)) return toast('Give the 5-digit county FIPS code to fetch.', true); b.disabled = true; const res = await fetchNri(fips); b.disabled = false; if (res.ok) return nriShow([res.record], { fips }); S.nri = { fips, msg: res.reason, err: true }; return render(); }
  if (b && 'nriread' in d) { const recs = parseNri($('#nri_paste').value); return nriShow(recs, { fips: $('#nri_fips').value.trim(), county: $('#nri_cty').value.trim(), state: $('#nri_st').value.trim() }); }
  if (b && 'nriapply' in d) return nriApply();
  if (b && 'migprev' in d) { S.mig = fromHira(latestHira(store.list('hira')), store.list('risks')); if (!S.mig.length) toast('The latest assessment has no hazards.', true); return render(); }
  if (b && 'migcancel' in d) { S.mig = null; return render(); }
  if (b && 'migapply' in d) { if (!needMe()) return; const add = (S.mig || []).filter(x => !x.skip).map(x => ({ ...x.risk, by: me() })); if (add.length) store.putMany('risks', add); toast(`${add.length} hazard${add.length === 1 ? '' : 's'} carried over. Review each value marked carried over.`); S.mig = null; return render(); }
  if (d.delrisk) { if (!needMe() || !confirm('Remove this hazard, its controls and its review?')) return; store.remove('risks', d.delrisk); store.removeWhere('riskcontrols', c => c.riskId === d.delrisk); S.open = null; return render(); }
  if (d.usefreq) { if (!needMe()) return; saveRisk(d.usefreq, 'freq', { value: +d.v, source: d.src, basis: 'incidents' }); return render(); }
  if (d.usel) { if (!needMe()) return; saveRisk(d.usel, 'L', +d.v); return render(); }
  if (d.useres) { if (!needMe()) return; const r = store.get('risks', d.useres); store.put('risks', { ...r, resL: +d.l, resC: +d.c, by: me() }); return render(); }
  if (d.alarp) { const r = store.get('risks', d.alarp); const res = demonstrateAlarp(r, controls(), SET(), { by: me() }); if (!res.ok) { toast(res.problems.join(' '), true, 8000); if (!me()) $('#me')?.focus(); return; } store.put('risks', { ...r, alarp: res.alarp, by: me() }); toast('ALARP recorded (your name is typed, not verified).'); return render(); }
  if (d.alarpclear) { if (!needMe()) return; const r = store.get('risks', d.alarpclear); store.put('risks', { ...r, alarp: null, by: me() }); return render(); }
  if (d.gotreat) { S.tab = 'treat'; S.open = d.gotreat; return render(); }
  if (d.ctlnew) { S.form = { kind: 'ctl', riskId: d.ctlnew }; render(); $('#c_text')?.focus(); return; }
  if (d.ctledit) { const c = store.get('riskcontrols', d.ctledit); S.form = { kind: 'ctl', riskId: c.riskId, id: c.id }; return render(); }
  if (d.ctlsave) return saveCtl(d.ctlsave, d.cid);
  if (b && 'ctlcancel' in d) { S.form = null; return render(); }
  if (d.ctldel) { if (!needMe() || !confirm('Remove this control?')) return; store.remove('riskcontrols', d.ctldel); S.form = null; return render(); }
  if (b && 'fnew' in d) { S.form = { kind: 'finding' }; return render(); }
  if (d.fedit) { S.form = { kind: 'finding', id: d.fedit }; return render(); }
  if (b && 'fsave' in d) return saveFinding(d.fsave);
  if (b && 'fcancel' in d) { S.form = null; return render(); }
  if (d.fdel) { if (!needMe() || !confirm('Remove this finding?')) return; store.remove('riskfindings', d.fdel); S.form = null; return render(); }
  if (d.flag) { if (!needMe()) return; const why = prompt('Why does this risk need a review?'); if (!why) return; saveRisk(d.flag, 'review', { ...(store.get('risks', d.flag).review || {}), flag: true, reason: why }); return render(); }
  if (d.unflag) { if (!needMe()) return; saveRisk(d.unflag, 'review', { ...(store.get('risks', d.unflag).review || {}), flag: false, reason: '' }); return render(); }
  if (b && 'setsave' in d) return saveSettingsForm();
  if (t.closest('select, input, a, button, textarea, label, .cform')) return;
  const c = t.closest('[data-open]'); if (c && !t.closest('.cd')) { S.open = S.open === c.dataset.open ? null : c.dataset.open; S.form = null; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'me') { setCurrentUser(t.value.trim()); return; }
  if (t.id === 'prof') { pickProfile(t.value); return; }
  if (t.id === 'cntEx') { S.ex = t.checked; return render(); }
  if (t.id === 'showEx') { S.showEx = t.checked; return render(); }
  if (t.id === 'addFrom') { S.addFrom = t.value; return render(); }
  if (t.id === 'regFilter') { S.filter = t.value; return render(); }
  if (d.rtype) { if (!needMe()) return render(); const r = store.get('risks', d.id); const types = t.checked ? [...new Set([...(r.types || []), d.rtype])] : (r.types || []).filter(x => x !== d.rtype); saveRisk(d.id, 'types', types); return render(); }
  if (d.f && d.id) {
    if (!needMe()) return render();
    let v = t.value;
    if ('num' in d) v = v === '' ? null : +v;
    else if (typeof v === 'string') v = v.trim();
    if (d.f === 'freq.value' && v != null && (!Number.isFinite(v) || v < 0)) { toast('Annual frequency is a number of events a year, 0 or more.', true); return render(); }
    saveRisk(d.id, d.f, v); return render();
  }
});
for (const c of ['risks', 'riskcontrols', 'riskfindings', 'incidents', 'hira']) store.on(c, () => { if (!S.form && !document.activeElement?.closest?.('.cd, .cform')) render(); });
render();
