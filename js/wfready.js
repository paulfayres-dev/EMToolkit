// Wildland Readiness (wfready.html): the county's wildland fire morning.
//
// Morning: today's fire weather and plan category (the Wildland Fire page's
// own functions and its saved danger level, so both pages agree), units in
// and out of service by department and in total, staffing, who has not
// checked in, the morning checklist for the category, and the pre-staging
// plan. Departments: the fire marshal's office list, each department's
// private check-in link (shown once), and the morning request as unsent
// email files. Incident: start a Wildland fire incident with today's
// in-service units on the roster, then run it on the Staging board.
//
// Data lives on the shared server when you are signed in with an agency
// (migration 0010), else in this browser only (department links then need
// the shared server). Typed names are never identities: each is marked
// typed, not verified, or sent by link, not verified.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, profile } from './shell.js';
import * as L from './firewxlib.js';
import * as F from './firewxfeeds.js';
import * as NF from './nfdrsfeeds.js';
import { county as countyOf } from './txcounties.js';
import { agency as myAgency } from './agency.js';
import { buildEml, EMAIL_NOTE } from './brieflib.js';
import { encode, toSvg } from './qr.js';
import * as W from './wfreadylib.js';
import * as BB from './burnban.js';
import { pickStore, DEFAULT_SETTINGS } from './wfcloud.js';

mountShell({ module: 'wfready' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { st: null, why: '', set: { ...DEFAULT_SETTINGS }, depts: [], rows: [], day: '', morning: null, keys: new Map(), wx: { loading: true }, tab: 'morning', modal: null, partners: [], busy: false };
const deviceToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const hm = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }); };
const dhm = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
const me = () => $('#me').value.trim();
const ex = () => !!store.settings().wfready?.exerciseDay;
const canEdit = () => !S.st?.cloud || S.st.canEdit;
const EXB = '<b class="exb" title="Exercise: practice, not real">EX</b>';
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so each step shows who did it.', true); $('#me').focus(); return false; };

// ── loading ─────────────────────────────────────────────────────────────
async function load() {
  const r = await pickStore(); S.st = r.st; S.why = r.why; S.whyErr = r.error || '';
  try { S.set = { ...DEFAULT_SETTINGS, ...(await S.st.settings()) }; } catch (e) { toast(`Settings: ${esc(e.message)}`, true); }
  S.day = W.localDay(S.set.tz);
  await reload();
  if (S.st.cloud) S.st.partners().then(p => { S.partners = p; });
}
async function reload() {
  const from = new Date(Date.parse(`${S.day}T12:00:00Z`) - 30 * 864e5).toISOString().slice(0, 10);
  try {
    [S.depts, S.rows, S.morning] = await Promise.all([S.st.depts(), S.st.statuses(from, S.day), S.st.morning(S.day, ex())]);
  } catch (e) { toast(`Could not load: ${esc(e.message)}`, true); }
  render();
}
/** County departments (this agency's) versus a portal department's own view. */
const county = () => S.depts.filter(d => !S.st.cloud || d.agencyId === S.st.agencyId);
const portalDepts = () => S.st.cloud ? S.depts.filter(d => d.linkedAgencyId === S.st.agencyId && d.agencyId !== S.st.agencyId) : [];

// ── fire weather (the Wildland Fire page's feeds and rules) ─────────────
const WS = () => store.settings().wildland || {};
const plans = () => [L.KAUFMAN_PLAN, ...store.list('wfplans')];
const plan = () => plans().find(p => p.id === WS().planId) || L.KAUFMAN_PLAN;
function place() {
  const w = WS();
  if (w.mode === 'point' && w.lat !== '' && w.lon !== '' && Number.isFinite(+w.lat) && Number.isFinite(+w.lon)) return { lat: +w.lat, lon: +w.lon, label: `Point ${(+w.lat).toFixed(3)}, ${(+w.lon).toFixed(3)}`, point: true };
  const a = myAgency();
  const c = countyOf(w.county) || countyOf(a.county) || countyOf('Kaufman');
  return { lat: c.lat, lon: c.lon, label: `${c.name} County`, county: c.name };
}
async function weather() {
  const p = place(), X = { loading: true, feeds: {} }; S.wx = X; renderWx();
  const note = (k, ok, msg = '') => { X.feeds[k] = { ok, msg }; };
  await Promise.all([
    F.nwsAlertsAt(p.lat, p.lon).then(a => { X.alerts = a; const rf = a.find(x => /red flag warning/i.test(x.event)); X.rfAuto = rf ? { ends: rf.ends, headline: rf.headline } : false; X.watch = a.find(x => /fire weather watch/i.test(x.event)) || null; note('NWS alerts', true); },
      e => { X.alerts = null; X.rfAuto = null; note('NWS alerts', false, e.message); }),
    NF.fireDangerToday({ lat: p.lat, lon: p.lon, county: p.county, countyMax: true, state: p.point ? (myAgency().state || '') : 'TX', stations: store.settings().nfdrs?.stations || '', today: deviceToday() })
      .then(r => { X.nf = r; note('Fire danger data', true); }, e => { X.nf = null; note('Fire danger data', false, e.message); }),
    (async () => {
      try { const pt = await F.nwsPoint(p.lat, p.lon); X.hours = await F.nwsHourly(pt); note('NWS hourly forecast', true); }
      catch (e) { X.hours = []; note('NWS hourly forecast', false, e.message); }
    })(),
  ]);
  X.loading = false; X.at = new Date(); X.place = p;
  if (S.wx === X) { autoDanger(); renderWx(); renderChecklist(); renderBrief(); saveDangerOnMorning(); }
}
const cat = () => W.morningCategory({ settings: store.settings(), today: deviceToday(), rfAuto: !!S.wx.rfAuto, plan: plan() });
/** Today's forecast rating, when the Forest Service (or FEMS) answered for today: the level value, else null. */
const forecastLevel = () => { const lv = S.wx?.nf?.values?.level; return lv && !lv.na && lv.n && lv.valid === deviceToday() ? lv : null; };
/**
 * Fire danger is not set by hand: today's forecast rating, the highest
 * anywhere in the county, is always the one used. Saved so the Wildland
 * Fire page and briefings read the same level.
 */
function autoDanger() {
  const lv = forecastLevel(); if (!lv) return;
  const cur = WS().nfdrs, src = `${lv.source}${lv.note ? ` (${lv.note})` : ''}, valid ${lv.valid}`;
  const lo = Number.isInteger(lv.lo) && lv.lo < lv.n ? lv.lo - 1 : null;
  if (cur?.date === deviceToday() && cur.i === lv.n - 1 && (cur.lo ?? null) === lo && cur.setBy === 'auto' && cur.src === src) return;
  store.saveSettings({ wildland: { ...WS(), nfdrs: { i: lv.n - 1, lo, date: deviceToday(), src, setBy: 'auto' } } });
}
function renderWx() {
  const X = S.wx, m = cat(), lv = forecastLevel();
  const saved = WS().nfdrs, auto = saved?.date === deviceToday() && saved.setBy === 'auto';
  const cm = X.nf?.countyMax;
  const lo = auto && Number.isInteger(saved.lo) && saved.lo < m.dangerIdx ? saved.lo : null;
  const dangerChip = m.dangerIdx == null ? '' : lo == null ? `<b class="fdchip" style="--dc:${L.NFDRS.colors[m.dangerIdx]}"><i class="dot" aria-hidden="true"></i>${esc(m.danger)}</b>`
    : `<b class="fdchip" style="--dc:${L.NFDRS.colors[m.dangerIdx]}"><i class="dot" aria-hidden="true" style="background:${L.NFDRS.colors[lo]}"></i><i class="dot" aria-hidden="true"></i>${esc(L.NFDRS.levels[lo])} - ${esc(m.danger)}</b>`;
  const dangerSrc = m.dangerIdx == null ? '' : auto ? (cm ? `Across ${esc(cm.county)} County, Texas A&M Forest Service forecast${lo != null ? `. The plan uses the highest, ${esc(m.danger)}` : ''}` : `from ${esc(saved.src || 'the forecast')}`) : saved?.date === deviceToday() ? 'picked by hand while the forecast was not available' : 'from the shared fire danger rating';
  // Hand picking only while no forecast answered for today.
  const manual = !X.loading && !lv;
  const lvBtns = L.NFDRS.levels.map((n, i) => `<button type="button" class="small${m.dangerIdx === i ? ' on' : ''}" data-danger="${i}" aria-pressed="${m.dangerIdx === i}" style="--dc:${L.NFDRS.colors[i]}"><i class="dot" aria-hidden="true"></i>${esc(n)}</button>`).join('');
  const rf = X.rfAuto === null || X.rfAuto === undefined ? (X.loading ? 'Checking…' : 'Not known (alerts did not load)') : X.rfAuto ? `<b class="bad">Red Flag Warning in effect</b>${X.rfAuto.ends ? ` until ${esc(dhm(X.rfAuto.ends))}` : ''}` : 'No Red Flag Warning';
  const hrs = W.redFlagHours(X.hours || [], 24), met = hrs.filter(h => h.rf === 'met'), near = hrs.filter(h => h.rf === 'near');
  const days = (X.nf?.days || []).filter(d => d && d.day >= 2 && d.day <= 3);
  $('#wx').innerHTML = `
    <div class="wxcat" style="--cc:${m.response?.cat.c || 'var(--line-hi)'}">
      <div class="wxk">Plan category</div><div class="wxv">${m.category ? esc(m.category) : `<span class="muted">${X.loading ? 'Checking the fire danger forecast…' : 'Waiting for today\'s fire danger'}</span>`}</div>
      ${m.reasons.length ? `<div class="small">Raised: ${esc(m.reasons.join('; '))}</div>` : ''}${m.response?.note ? `<div class="small muted">${esc(m.response.note)}</div>` : ''}
      <div class="small muted">${esc(plan().name)}</div></div>
    <div class="wxrow"><span class="wxk">Fire danger</span><span>${m.danger ? `${dangerChip} <span class="muted small">${dangerSrc}</span>` : `<span class="muted">${X.loading ? 'Checking the forecast…' : 'Not available yet'}</span>`}</span></div>
    ${m.danger && X.nf?.values && NF.whyText(X.nf.values) ? `<p class="small muted wxwhy">${esc(NF.whyText(X.nf.values))}</p>` : ''}
    ${manual ? `<p class="small warn">The fire danger forecast did not load for today. Pick the level by hand until it does; the forecast replaces it when it answers.</p><div class="wxlv" role="group" aria-label="Pick today's fire danger by hand">${lvBtns}</div>` : ''}
    <div class="wxrow"><span class="wxk">NWS</span><span>${rf}${X.watch ? `<br><b>Fire Weather Watch</b>${X.watch.ends ? ` until ${esc(dhm(X.watch.ends))}` : ''}` : ''}</span></div>
    <div class="wxrow"><span class="wxk">Red flag check</span><span>${X.loading ? 'Checking…' : !X.hours?.length ? 'Forecast not available' : met.length ? `<b class="bad">Met</b> ${met.length} of the next 24 h (from ${esc(hm(met[0].t))})` : near.length ? `<b class="warn">Approaching</b> ${near.length} of the next 24 h (from ${esc(hm(near[0].t))})` : 'Not met in the next 24 h'}<br><span class="muted small">RH 30% or less with wind 20 mph or more. A Toolkit check; only an NWS warning raises the plan.</span></span></div>
    <div class="wxrow"><span class="wxk">Outlook</span><span>${days.some(d => d.label) ? days.map(d => `Day ${d.day}${d.date ? ` (${esc(d.date)})` : ''}: ${d.label ? `<b>${esc(d.label)}</b>` : '<span class="muted">not available</span>'}`).join('<br>') : '<span class="muted">Day 2 and 3 not available</span>'}</span></div>
    <div class="wxfeeds small muted">${X.loading ? 'Loading weather…' : `${esc(X.place?.label || '')} · ${Object.entries(X.feeds || {}).map(([k, v]) => `${esc(k)}: ${v.ok ? 'ok' : 'not available'}`).join(' · ')} · <a href="wildfire.html">Wildland Fire page</a>`} <button type="button" class="small" id="wxAgain">Refresh</button></div>`;
}
$('#wx').addEventListener('click', (e) => {
  if (e.target.id === 'wxAgain') return weather();
  const b = e.target.closest('[data-danger]'); if (!b || forecastLevel()) return;
  const i = +b.dataset.danger, cur = cat().dangerIdx;
  store.saveSettings({ wildland: { ...WS(), nfdrs: cur === i ? null : { i, date: deviceToday() } } });
  afterDanger();
});
function afterDanger() { renderWx(); renderChecklist(); renderBrief(); saveDangerOnMorning(); toast('Saved. The Wildland Fire page uses the same fire danger level.'); }
function saveDangerOnMorning() {
  const m = cat(); if (!canEdit()) return;
  if ((S.morning?.danger || '') === m.danger && (S.morning?.category || '') === m.category) return;
  if (!S.morning && !m.category) return;
  saveMorning({ danger: m.danger, category: m.category }, true);
}

// ── morning record (checklist, pre-staging) ─────────────────────────────
let saveT = null;
async function saveMorning(patch, quiet) {
  S.morning = { day: S.day, exercise: ex(), checklist: {}, prestage: [], notes: '', ...(S.morning || {}), ...patch, updatedByName: me() || S.morning?.updatedByName || '' };
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    try { S.morning = await S.st.saveMorning(S.morning); if (!quiet) toast('Saved.'); }
    catch (e) { toast(`Not saved: ${esc(e.message)}`, true); }
  }, quiet ? 50 : 300);
}

// ── rendering ───────────────────────────────────────────────────────────
function render() {
  $('#wDay').textContent = new Date(`${S.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  $('#wEx').classList.toggle('hidden', !ex()); document.body.classList.toggle('isex', ex());
  renderSrc();
  const portal = portalDepts().length && !county().length;
  $('#tabMine').classList.toggle('hidden', !portalDepts().length);
  if (portal && S.tab === 'morning' && !S.tabPicked) S.tab = 'mine';
  showTab(S.tab);
  renderWx(); renderBrief(); renderResources(); renderChecklist(); renderPrestage(); renderDepts(); renderStart(); renderSettings(); renderMine();
}
function renderSrc() {
  const st = S.st;
  $('#wSrc').innerHTML = st.cloud
    ? `<span class="pill ok">Shared server</span> ${esc(st.label)} · your role: ${esc(st.role)}${st.canEdit ? '' : ' (read only)'} · departments reach the county through their private links.`
    : `<span class="pill warn">This device only</span> Saved in this browser. Department check-in links and portal logins need the shared server: <a href="account.html">sign in</a> with your agency to use them.${S.why === 'error' ? ` <span class="muted">(${esc(S.whyErr)})</span>` : ''}`;
}
function showTab(t) {
  S.tab = t;
  $$('.wtabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $$('.wpane').forEach(p => p.classList.toggle('hidden', p.id !== `p-${t}`));
}
$('.wtabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; S.tabPicked = true; showTab(b.dataset.tab); if (b.dataset.tab === 'incident') renderStart(); if (b.dataset.tab === 'morning') { renderResources(); renderPrestage(); } history.replaceState(null, '', `#${b.dataset.tab}`); });

function renderBrief() {
  const m = cat(), rf = !!S.wx.rfAuto, enh = (m.catIdx ?? 0) >= 2;
  const link = (tpl, label, rec) => `<a class="btnlink${rec ? ' rec' : ''}" href="briefings.html?tab=compose&amp;template=${tpl}">${esc(label)}${rec ? ' <small>(suggested today)</small>' : ''}</a>`;
  const T0 = totals(), nIn = T0.depts.length - T0.notIn.length, nD = T0.depts.length;
  $('#brief').innerHTML = `<p class="muted small">Send the morning briefing</p><div class="wlinks">
      ${link('shipped-fwa', 'Fire weather briefing', !rf && !enh)}${link('shipped-redflag', 'Red flag briefing', rf)}${link('shipped-burnban-update', 'Burn ban update', enh && !rf)}</div>
    <p class="muted small">Send the daily check-in request</p>
    <div class="wlinks"><button type="button" class="ghost" data-go="departments">Morning request to departments</button></div>
    <p class="small">${nIn} of ${nD} department${nD === 1 ? '' : 's'} checked in today.</p>`;
}
$('#brief').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) { S.tabPicked = true; showTab(b.dataset.go); } });

const statusPill = (s) => s ? `<span class="ust ${W.UNIT_STATUS[s]?.cls || ''}">${esc(W.UNIT_STATUS[s]?.label || s)}</span>` : '<span class="ust nr">Not reported</span>';
// Exercise never reads as real: on a real day, exercise departments and exercise statuses are left out of the totals.
const liveDepts = () => county().filter(d => ex() || !d.exercise);
const liveRows = () => S.rows.filter(r => ex() || !r.exercise);
function totals() { return W.countyTotals(liveDepts(), W.latestByDept(liveRows(), S.day)); }
function renderResources() {
  const T = totals(), kinds = W.KIND_ORDER.filter(k => T.kinds[k]);
  $('#resWhen').textContent = `${T.depts.length - T.notIn.length} of ${T.depts.length} checked in`;
  const kindTable = kinds.length ? `<div class="tscroll"><table class="wt"><thead><tr><th>Kind</th><th>In service</th><th>Committed</th><th>Out of service</th><th>Not reported</th></tr></thead><tbody>
    ${kinds.map(k => { const K = T.kinds[k]; const types = Object.entries(K.types).map(([t, c]) => `${esc(t)}: ${c.in} in${c.committed ? `, ${c.committed} committed` : ''}${c.out ? `, ${c.out} out` : ''}`).join('; ');
      return `<tr><th scope="row">${esc(W.UNIT_KINDS[k]?.label || k)}${types ? `<div class="small muted">${types}</div>` : ''}</th><td>${K.in}</td><td>${K.committed}</td><td>${K.out}</td><td>${K.unknown}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">No units yet. Add departments and their units on the Departments tab.</p>';
  const deptRows = T.depts.map(({ dept, row, units }) => {
    const c = (s) => units.filter(u => u.status === s);
    const outs = c('out_of_service').map(u => `${esc(u.unit)}${u.reason ? ` (${esc(u.reason)})` : ''}`).join(', ');
    return `<tr${row ? '' : ' class="nr"'}><th scope="row">${row?.exercise || dept.exercise ? EXB : ''}${esc(dept.name)}</th><td>${row ? esc(hm(row.submittedAt)) : '<span class="ust nr">Not in</span>'}</td>
      <td>${row ? c('in_service').map(u => esc(u.unit)).join(', ') || '0' : ''}</td><td>${row ? outs || '0' : ''}</td><td>${row ? c('committed').map(u => esc(u.unit)).join(', ') || '0' : ''}</td>
      <td>${row?.staffing?.available ?? ''}</td><td>${esc(row?.availableUntil || '')}</td><td class="small">${esc(W.sentBy(row))}${row?.note ? `<div class="muted">${esc(row.note)}</div>` : ''}</td>
      <td>${canEdit() ? `<button type="button" class="small" data-status="${dept.id}">Enter status</button>` : ''}</td></tr>`;
  }).join('');
  $('#res').innerHTML = `${kindTable}
    ${T.depts.length ? `<h3>By department</h3><div class="tscroll"><table class="wt wdept"><thead><tr><th>Department</th><th>Checked in</th><th>In service</th><th>Out of service</th><th>Committed</th><th>People</th><th>Until</th><th>Sent by</th><th></th></tr></thead><tbody>${deptRows}</tbody></table></div>` : ''}`;
  // staffing
  const quals = S.set.quals?.length ? S.set.quals : W.DEFAULT_QUALS;
  const extra = Object.keys(T.staffing.quals).filter(q => !quals.includes(q));
  $('#staff').innerHTML = `<div class="kpi"><b>${T.staffing.available}</b> people available <span class="muted small">(from ${T.depts.length - T.notIn.length} department${T.depts.length - T.notIn.length === 1 ? '' : 's'} that checked in)</span></div>
    <div class="qgrid">${[...quals, ...extra].map(q => `<div class="q"><span>${esc(q)}</span><b>${T.staffing.quals[q] || 0}</b></div>`).join('')}</div>`;
  // not checked in
  const lastEver = (id) => S.rows.filter(r => r.deptId === id && !r.deletedAt).sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0];
  $('#notin').innerHTML = T.notIn.length ? `<ul class="wlist">${T.notIn.map(d => { const l = lastEver(d.id); return `<li><b>${d.exercise ? EXB : ''}${esc(d.name)}</b><span class="muted small">${l ? `last ${esc(dhm(l.submittedAt))}` : 'never checked in'}${S.st.cloud ? (d.linkEnabled ? '' : ' · no link') : ''}</span></li>`; }).join('')}</ul>` : county().length ? '<p class="okline">Every department has checked in today.</p>' : '<p class="muted">No departments yet.</p>';
}
$('#res').addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) openModal('status', b.dataset.status); });

function checklistItems() { return W.checklistFor(cat().catIdx ?? 0, S.set.checklist); }
/** Under "Consider a burn ban": the next agenda deadline from the Burn ban watch on this device. */
function banLine() {
  let b = null; try { b = BB.summary(); } catch { b = null; }
  if (!b || !b.text) return '';
  return `<span class="bbline${b.urgent ? ' urg' : ''}">${esc(b.text)}${b.timer ? ` ${BB.timerHTML(b.timer)}` : ''} <a href="${esc(b.href)}">${esc(b.link || 'Burn Ban Watch')}</a></span>`;
}
function banBannerHTML() {
  let b = null; try { b = BB.banBanner(); } catch { b = null; }
  return b ? `<p class="wfban"><b>Burn Ban in Effect</b> ${esc(b.text.replace(/^Burn ban in effect /, ''))}, ${b.daysLeft} day${b.daysLeft === 1 ? '' : 's'} left. <a href="${b.id ? `declarations.html?id=${encodeURIComponent(b.id)}` : 'declarations.html#burnban'}">See the Order</a></p>` : '';
}
function renderChecklist() {
  const items = checklistItems(), marks = S.morning?.checklist || {}, m = cat();
  const pg = W.checklistProgress(items, marks);
  $('#chkProg').textContent = `${pg.done} done, ${pg.na} not applicable, ${pg.not + pg.open} to do`;
  const lvName = (l) => plan().categories[l]?.n || W.DEFAULT_CHECKLIST[l] && ['Routine Operations', 'Increased Awareness', 'Proactive Response', 'Enhanced Response'][l];
  $('#chk').innerHTML = `${banBannerHTML()}${m.category ? '' : '<p class="muted small">No fire danger set for today, so the Routine list shows. Set the danger above to get the list for the day\'s category.</p>'}
    <ol class="chk">${items.map(it => { const k = marks[it.id] || {};
      return `<li class="ci st-${k.state || 'open'}" data-id="${esc(it.id)}"><div class="ct"><span>${esc(it.text)}${it.id === 'burnban' ? banLine() : ''}</span><span class="lvl">${esc(lvName(it.level) || '')}</span></div>
      <div class="cb" role="group" aria-label="Status">${Object.entries(W.ITEM_STATES).map(([s, l]) => `<button type="button" class="small${k.state === s ? ' on' : ''}" data-set="${s}" aria-pressed="${k.state === s}">${k.state === s ? '✓ ' : ''}${esc(l)}</button>`).join('')}</div>
      <div class="cm"><input data-note placeholder="Note" maxlength="300" value="${esc(k.note || '')}" aria-label="Note"${canEdit() ? '' : ' disabled'}>${k.by || k.at ? `<span class="muted small">${esc(k.by || '')}${k.by ? ' (typed, not verified)' : ''}${k.at ? ` at ${esc(hm(k.at))}` : ''}</span>` : ''}</div></li>`; }).join('')}</ol>`;
}
$('#chk').addEventListener('click', (e) => {
  const b = e.target.closest('[data-set]'); if (!b || !canEdit() || !needMe()) return;
  const id = b.closest('[data-id]').dataset.id, cur = S.morning?.checklist?.[id] || {};
  const state = cur.state === b.dataset.set ? '' : b.dataset.set;
  saveMorning({ checklist: { ...(S.morning?.checklist || {}), [id]: { ...cur, state, by: me(), at: new Date().toISOString() } } });
  renderChecklist();
});
$('#chk').addEventListener('change', (e) => {
  if (!e.target.matches('[data-note]') || !canEdit()) return;
  const id = e.target.closest('[data-id]').dataset.id, cur = S.morning?.checklist?.[id] || {};
  saveMorning({ checklist: { ...(S.morning?.checklist || {}), [id]: { ...cur, note: e.target.value.trim(), by: me() || cur.by || '', at: new Date().toISOString() } } });
  renderChecklist();
});

function renderPrestage() {
  const locs = S.set.locations || [], pre = W.prestageList(S.morning?.prestage);
  const T = totals(), inUnits = T.depts.flatMap(({ dept, units }) => units.filter(u => u.status === 'in_service').map(u => ({ dept, u })));
  const byLoc = locs.map(l => ({ l, items: pre.filter(p => p.locationId === l.id) }));
  $('#pre').innerHTML = `${locs.length ? '' : '<p class="muted">No staging locations yet. Add them on the Settings tab (name, and a description or latitude and longitude).</p>'}
    <div class="pgrid">${byLoc.map(({ l, items }) => `<div class="ploc"><b>${esc(l.name)}</b><div class="small muted">${esc(l.desc || (l.lat !== '' && l.lat != null ? `${l.lat}, ${l.lon}` : ''))}</div>
      ${items.length ? `<ul class="wlist">${items.map(p => `<li><span><b>${esc(p.unit)}</b> <span class="muted small">${esc([p.dept, W.UNIT_KINDS[p.kind]?.label].filter(Boolean).join(', '))}</span></span>${canEdit() ? `<button type="button" class="small" data-rmpre="${esc(p.id)}" aria-label="Remove ${esc(p.unit)}">Remove</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">Nothing pre-staged here.</p>'}</div>`).join('')}</div>
    ${locs.length && canEdit() ? `<div class="padd"><label>Location<select id="pLoc">${locs.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></label>
      <label>Unit or equipment<input id="pUnit" list="pUnits" placeholder="Brush 1, or Grader 4" maxlength="40"></label>
      <datalist id="pUnits">${inUnits.map(({ dept, u }) => `<option value="${esc(u.unit)}">${esc(dept.name)}</option>`).join('')}</datalist>
      <label>From<input id="pFrom" list="pDepts" placeholder="Department, or Precinct Road and Bridge" maxlength="80"></label>
      <datalist id="pDepts">${county().map(d => `<option value="${esc(d.name)}">`).join('')}</datalist>
      <label>Kind<select id="pKind">${Object.entries(W.UNIT_KINDS).map(([k, x]) => `<option value="${k}">${esc(x.label)}</option>`).join('')}</select></label>
      <button type="button" class="ghost" id="pAdd">Add</button></div>
      <p class="muted small">Non-fire assets count too: precinct road graders, dozers, water trucks.</p>` : ''}`;
  const u = $('#pUnit');
  u?.addEventListener('change', () => { const hit = inUnits.find(x => x.u.unit.toLowerCase() === u.value.trim().toLowerCase()); if (hit) { $('#pFrom').value = hit.dept.name; $('#pKind').value = hit.u.kind || 'other'; } });
}
$('#pre').addEventListener('click', (e) => {
  if (e.target.id === 'pAdd') {
    const unit = $('#pUnit').value.trim(); if (!unit) return $('#pUnit').focus();
    const from = $('#pFrom').value.trim(), d = county().find(x => x.name.toLowerCase() === from.toLowerCase());
    const item = { id: store.uuid(), locationId: $('#pLoc').value, unit, deptId: d?.id || null, dept: from, kind: $('#pKind').value, by: me(), at: new Date().toISOString() };
    saveMorning({ prestage: [...W.prestageList(S.morning?.prestage), item] }); renderPrestage(); return;
  }
  const b = e.target.closest('[data-rmpre]'); if (!b) return;
  saveMorning({ prestage: W.prestageList(S.morning?.prestage).filter(p => p.id !== b.dataset.rmpre) }); renderPrestage();
});

// ── departments (FMO admin) ─────────────────────────────────────────────
function linkState(d) {
  if (!S.st.cloud) return '<span class="muted small">Links need the shared server</span>';
  if (S.keys.has(d.id)) return '<span class="ust in">Link ready (shown below)</span>';
  if (d.linkEnabled) return `<span class="ust in">Link on</span> <span class="muted small">made ${esc(dhm(d.linkRotatedAt))}</span>`;
  return d.linkRotatedAt ? '<span class="ust out">Link off</span>' : '<span class="ust nr">No link yet</span>';
}
function renderDepts() {
  const list = county(), ed = canEdit();
  $('#deptNote').innerHTML = S.st.cloud ? `Each department gets its own private link: no login, no account. The link is shown once when you make or replace it; the server keeps only a scrambled copy. ${esc(EMAIL_NOTE)}`
    : 'On this device you can keep the department list, units and called-in statuses. Private check-in links need the shared server.';
  $('#bAddDept').classList.toggle('hidden', !ed); $('#bReqAll').classList.toggle('hidden', !list.length);
  $('#depts').innerHTML = list.length ? `<div class="dlist">${list.map(d => `<div class="dcard" data-d="${d.id}"><div class="dh"><b>${d.exercise ? EXB : ''}${esc(d.name)}</b><span class="muted small">${esc(W.DEPT_KINDS[d.kind] || d.kind)}${d.linkedAgencyId ? ' · portal department' : ''}</span></div>
      <div class="small">${linkState(d)}</div>
      <div class="small muted">${(d.roster || []).length} saved unit${(d.roster || []).length === 1 ? '' : 's'}${d.email ? ` · ${esc(d.email)}` : ' · no email on file'}</div>
      <div class="ra">${ed ? `<button type="button" class="small" data-a="edit">Edit</button>` : ''}${ed && S.st.cloud ? `<button type="button" class="small" data-a="rotate">${d.linkEnabled || d.linkRotatedAt ? 'Replace link' : 'Make link'}</button>${d.linkEnabled ? '<button type="button" class="small" data-a="off">Turn off link</button>' : ''}` : ''}
        <button type="button" class="small" data-a="eml">Morning request (.eml)</button>${ed ? '<button type="button" class="small" data-a="status">Enter status</button><button type="button" class="small" data-a="rm">Remove</button>' : ''}</div></div>`).join('')}</div>`
    : `<p class="muted">No departments yet.${ed ? ' Add each department in the county with its units (brush trucks, engines, tenders, dozers and so on).' : ''}</p>`;
  renderKeyBox();
}
function renderKeyBox() {
  const ids = [...S.keys.keys()].filter(id => county().some(d => d.id === id));
  $('#keyBox').innerHTML = ids.map(id => {
    const d = county().find(x => x.id === id), k = S.keys.get(id), link = W.checkinLink(location.href, k.token);
    let qr = ''; try { qr = toSvg(encode(link, { ecl: 'M' }), { cell: 3, margin: 3, title: `Check-in link for ${d.name}` }); } catch { qr = ''; }
    return `<div class="keyb" data-d="${id}"><div class="kh"><b>${esc(d.name)}: private check-in link</b><span class="small">Shown once. Copy it, download the email or print the QR code now; after you leave this page only "Replace link" can show a link again.</span></div>
      <div class="kl"><input readonly value="${esc(link)}" aria-label="Check-in link for ${esc(d.name)}"><button type="button" class="small" data-k="copy">Copy link</button><button type="button" class="small" data-k="eml">Morning request (.eml)</button><button type="button" class="small" data-k="hide">Done</button></div>
      ${qr ? `<div class="kq">${qr}</div>` : ''}</div>`;
  }).join('');
}
$('#keyBox').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-k]'); if (!b) return;
  const id = b.closest('[data-d]').dataset.d, k = S.keys.get(id), d = county().find(x => x.id === id);
  if (b.dataset.k === 'copy') { const link = W.checkinLink(location.href, k.token); try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { b.closest('.keyb').querySelector('input').select(); toast('Select the link and copy it.'); } }
  if (b.dataset.k === 'eml') requestFor(d);
  if (b.dataset.k === 'hide') { S.keys.delete(id); renderDepts(); }
});
$('#bAddDept').addEventListener('click', () => openModal('dept'));
$('#bReqAll').addEventListener('click', () => {
  const list = county(); if (!list.length) return;
  list.forEach((d, i) => setTimeout(() => requestFor(d, true), i * 350));
  const without = list.filter(d => S.st.cloud && !S.keys.has(d.id)).length;
  toast(`Downloading ${list.length} unsent email file${list.length === 1 ? '' : 's'}, one per department. Open each in your email program to send it.${without ? ` ${without} without a link in hand ask the department to use the link they already have.` : ''}`, false, 9000);
});
function requestFor(d, quiet) {
  const k = S.keys.get(d.id), m = cat();
  const em = W.requestEmail({ dept: d, link: k ? W.checkinLink(location.href, k.token) : '', day: S.day, danger: m.danger, category: m.category, from: me() || profile().name || '', county: S.st.cloud ? S.st.label : (myAgency().name || '') });
  const eml = buildEml({ from: profile().email ? { name: profile().name || '', email: profile().email } : null, to: [], bcc: d.email ? [d.email] : [], subject: `${ex() ? 'EXERCISE: ' : ''}${em.subject}`, html: em.html, text: em.text, id: `${d.id}${S.day}` });
  download(W.emlName(d, S.day), eml, 'message/rfc822');
  if (!quiet) toast(`Downloaded an unsent email for ${esc(d.name)}${k ? ' with its link' : S.st.cloud ? ' (no link in hand: it asks them to use the link they have, or make a new one with Replace link)' : ''}. ${esc(EMAIL_NOTE)}`, false, 8000);
}
$('#depts').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('[data-d]').dataset.d, d = county().find(x => x.id === id), a = b.dataset.a;
  if (a === 'edit') return openModal('dept', id);
  if (a === 'status') return openModal('status', id);
  if (a === 'eml') return requestFor(d);
  if (a === 'rm') { if (!confirm(`Remove ${d.name}? Its check-in history stays.`)) return; try { await S.st.removeDept(id); await reload(); toast('Removed.'); } catch (err) { toast(esc(err.message), true); } return; }
  if (a === 'rotate') {
    if ((d.linkEnabled || d.linkRotatedAt) && !confirm(`Replace ${d.name}'s link? The old link stops working at once.`)) return;
    try { const r = await S.st.rotateLink(id); S.keys.set(id, { token: r.token, at: r.rotated_at }); await reload(); S.tabPicked = true; showTab('departments'); $('#keyBox').scrollIntoView({ block: 'start' }); toast(`New link for ${esc(d.name)}. It is shown once.`); }
    catch (err) { toast(esc(err.message), true); }
  }
  if (a === 'off') { if (!confirm(`Turn off ${d.name}'s link? It stops working until you make a new one.`)) return; try { await S.st.disableLink(id); S.keys.delete(id); await reload(); toast('Link turned off.'); } catch (err) { toast(esc(err.message), true); } }
});

// ── modals: department, called-in status ────────────────────────────────
const rosterText = (r) => (r || []).map(u => [u.unit, u.kind || '', u.type || ''].join(', ').replace(/(, )+$/, '')).join('\n');
function rosterFrom(text) {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 80).map(l => {
    const [unit, kind, ...type] = l.split(',').map(s => s.trim());
    const k = W.UNIT_KINDS[kind?.toLowerCase()] ? kind.toLowerCase() : W.kindOf(`${kind || ''} ${unit}`);
    const t = W.UNIT_KINDS[kind?.toLowerCase()] ? type.join(', ') : [kind, ...type].filter(Boolean).join(', ');
    return { unit: unit.slice(0, 40), kind: k, type: (t || '').slice(0, 40) };
  });
}
function openModal(mode, id) {
  S.modal = { mode, id };
  $('#wmErr').textContent = '';
  if (mode === 'dept') {
    const d = id ? county().find(x => x.id === id) : null;
    $('#wmTitle').textContent = d ? `Edit ${d.name}` : 'Add a department';
    $('#wmBody').innerHTML = `<label>Name<input id="dName" maxlength="120" value="${esc(d?.name || '')}" placeholder="[Department] VFD" required></label>
      <div class="g2"><label>Kind<select id="dKind">${Object.entries(W.DEPT_KINDS).map(([k, l]) => `<option value="${k}"${(d?.kind || 'volunteer') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Email for the morning request<input id="dEmail" type="email" maxlength="254" value="${esc(d?.email || '')}" placeholder="department@example.org"></label></div>
      <label>Units, one a line: name, kind, type <small>(kinds: ${Object.keys(W.UNIT_KINDS).join(', ')})</small><textarea id="dRoster" rows="6" placeholder="Brush 1, brush, Type 6&#10;Engine 1, engine, Type 1&#10;Tender 1, tender, Tactical Type 2">${esc(rosterText(d?.roster))}</textarea></label>
      ${S.st.cloud ? `<label>Portal department <small>(its own agency, with a signed sharing agreement)</small><select id="dLinked"><option value="">None: check-in link only</option>${S.partners.map(p => `<option value="${p.id}"${d?.linkedAgencyId === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        ${S.partners.length ? '' : '<p class="muted small">No agency has an active sharing agreement with yours yet. A department that wants its own logins makes an agency and signs an agreement on the Agencies page.</p>'}` : ''}
      <label class="chk1"><input type="checkbox" id="dEx"${d?.exercise ? ' checked' : ''}> Exercise department (practice only, shows EX)</label>`;
    $('#wmOk').textContent = 'Save';
  } else if (mode === 'status') {
    const d = S.depts.find(x => x.id === id), row = W.latestByDept(S.rows, S.day).get(id), units = W.unitsToday(d, row), quals = S.set.quals?.length ? S.set.quals : W.DEFAULT_QUALS;
    S.modal.units = units.map(u => ({ ...u }));
    $('#wmTitle').textContent = `${d.name}: today's status`;
    $('#wmBody').innerHTML = `<p class="muted small">${S.st.cloud && d.linkedAgencyId === S.st.agencyId ? 'Posted by your department (portal).' : 'For a status called or radioed in. It is saved as entered by the fire marshal\'s office.'} Saving again replaces today's status; earlier ones stay in the history.</p>
      <div class="sunits">${S.modal.units.map((u, i) => `<div class="su" data-i="${i}"><b>${esc(u.unit)}</b><select data-st aria-label="${esc(u.unit)} status"><option value="">Pick</option>${Object.entries(W.UNIT_STATUS).map(([k, s]) => `<option value="${k}"${u.status === k ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select><input data-why placeholder="Why out of service" maxlength="200" value="${esc(u.reason || '')}"></div>`).join('') || '<p class="muted">No saved units. Edit the department to add them.</p>'}</div>
      <div class="g2"><label>People available<input id="sAvail" type="number" min="0" max="999" value="${esc(row?.staffing?.available ?? '')}"></label><label>Available until<input id="sUntil" type="time" value="${esc(row?.availableUntil || '')}"></label></div>
      <div class="g3">${quals.map(q => `<label>${esc(q)}<input data-q="${esc(q)}" type="number" min="0" max="999" value="${esc(row?.staffing?.quals?.[q] ?? '')}"></label>`).join('')}</div>
      <label>Note<input id="sNote" maxlength="1000" value="${esc(row?.note || '')}"></label>
      <label>Given by <small>(typed, not verified)</small><input id="sBy" maxlength="120" value="${esc(me())}" placeholder="Who gave the status"></label>`;
    $('#wmOk').textContent = 'Save status';
  }
  $('#wModal').classList.remove('hidden');
  $('#wmBody').querySelector('input, select, textarea')?.focus();
}
$('#wmCancel').addEventListener('click', () => { $('#wModal').classList.add('hidden'); S.modal = null; });
$('#wForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const M = S.modal; if (!M || S.busy) return;
  const err = (t) => { $('#wmErr').textContent = t; };
  S.busy = true; $('#wmOk').disabled = true;
  try {
    if (M.mode === 'dept') {
      const name = $('#dName').value.trim(); if (!name) throw new Error('Give the department a name.');
      const cur = M.id ? county().find(x => x.id === M.id) : {};
      await S.st.saveDept({ ...cur, id: M.id || undefined, name, kind: $('#dKind').value, email: $('#dEmail').value.trim(), roster: rosterFrom($('#dRoster').value), exercise: $('#dEx').checked, linkedAgencyId: S.st.cloud ? ($('#dLinked')?.value || null) : null, sort: cur?.sort || county().length });
      toast(`${esc(name)} saved.`);
    } else if (M.mode === 'status') {
      $$('.su').forEach(el => { const u = M.units[+el.dataset.i]; u.status = el.querySelector('[data-st]').value; u.reason = u.status === 'out_of_service' ? el.querySelector('[data-why]').value.trim() : ''; });
      const quals = {}; $$('[data-q]', $('#wmBody')).forEach(el => { quals[el.dataset.q] = el.value; });
      const p = W.checkinPayload({ name: $('#sBy').value, units: M.units, available: $('#sAvail').value, quals, availableUntil: $('#sUntil').value, note: $('#sNote').value });
      const problem = W.checkinProblem(p); if (problem) throw new Error(problem === 'Type your name.' ? 'Type who gave the status.' : problem);
      const d = S.depts.find(x => x.id === M.id);
      await S.st.postStatus({ deptId: M.id, agencyId: d.agencyId, day: S.day, units: p.units, staffing: p.staffing, availableUntil: p.available_until, note: p.note, submittedName: p.name, exercise: ex() || !!d.exercise, source: S.st.cloud && d.linkedAgencyId === S.st.agencyId ? 'portal' : 'fmo' });
      if (!me()) $('#me').value = p.name;
      toast(`Status saved for ${esc(d.name)}.`);
    }
    $('#wModal').classList.add('hidden'); S.modal = null;
    await reload();
  } catch (x) { err(x.message); }
  finally { S.busy = false; $('#wmOk').disabled = false; }
});

// ── start an incident from today ────────────────────────────────────────
function renderStart() {
  const T = totals(), m = cat();
  const plan0 = W.incidentFromToday({ day: S.day, totals: T, prestage: S.morning?.prestage, locations: S.set.locations, category: m.category, danger: m.danger, exercise: ex() });
  $('#startInc').innerHTML = `<p>Makes a <b>Wildland fire</b> incident and puts today's in-service units on its roster as <b>Available</b> (not assigned): pre-staged units at their staging area, the rest at their stations. Outside resources (state forestry, other counties) are added on the Staging board as they are ordered.</p>
    <div class="g2"><label>Incident name<input id="iName" maxlength="120" placeholder="Wildland fire ${esc(S.day)}"></label><label class="chk1"><input type="checkbox" id="iEx"${ex() ? ' checked' : ''}> Exercise incident (shows EX)</label></div>
    <p class="small">${plan0.count} unit${plan0.count === 1 ? '' : 's'} go on${plan0.staged ? `, ${plan0.staged} pre-staged` : ''}. ${(S.set.locations || []).length} staging area${(S.set.locations || []).length === 1 ? '' : 's'} from Settings.</p>
    <button type="button" class="primary" id="iGo">Start the incident</button>`;
  const mine = store.list('incidents', i => i.fromReadiness && i.status !== 'closed').sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  $('#incList').innerHTML = mine.length ? `<ul class="wlist">${mine.map(i => `<li><span>${i.exercise ? EXB : ''}<b>${esc(i.name)}</b> <span class="muted small">started ${esc(dhm(i.startedAt))}</span></span><span><a href="staging.html?incident=${encodeURIComponent(i.id)}">Staging board</a> · <a href="ops.html?incident=${encodeURIComponent(i.id)}">Incident Log</a></span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>';
}
$('#startInc').addEventListener('click', (e) => {
  if (e.target.id !== 'iGo' || !needMe()) return;
  const T = totals(), m = cat();
  const r = W.incidentFromToday({ day: S.day, name: $('#iName').value, totals: T, prestage: S.morning?.prestage, locations: S.set.locations, category: m.category, danger: m.danger, exercise: $('#iEx').checked, county: place().county || '' });
  const inc = store.put('incidents', { ...r.incident, state: myAgency().state || 'TX', parMinutes: S.set.parMinutes || W.DEFAULT_PAR });
  const now = new Date().toISOString();
  store.putMany('roster', r.roster(inc.id, now));
  store.put('log', { incidentId: inc.id, kind: 'action', text: r.text, at: now, from: me(), fromPosition: '', auto: true, exercise: inc.exercise });
  store.saveSettings({ lastIncident: inc.id });
  toast(`${esc(inc.name)} started with ${r.count} unit${r.count === 1 ? '' : 's'}. <a href="staging.html?incident=${encodeURIComponent(inc.id)}">Open the Staging board</a>`, false, 10000);
  renderStart();
});

// ── settings ────────────────────────────────────────────────────────────
function renderSettings() {
  const s = S.set, ed = canEdit(), dis = ed ? '' : ' disabled';
  $('#setDay').innerHTML = `<label>County time zone<input id="sTz" value="${esc(s.tz)}" list="tzs"${dis}></label><datalist id="tzs">${['America/Chicago', 'America/New_York', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'].map(z => `<option value="${z}">`).join('')}</datalist>
    <label>Qualifications counted <small>(comma between)</small><input id="sQuals" value="${esc((s.quals || []).join(', '))}"${dis}></label>
    <label>PAR check every (minutes) on incidents started here<input id="sPar" type="number" min="5" max="120" value="${esc(s.parMinutes || W.DEFAULT_PAR)}"${dis}></label>
    <label class="chk1"><input type="checkbox" id="sEx"${ex() ? ' checked' : ''}> Exercise day: what is recorded today is practice and shows EX (this device)</label>
    ${ed ? '<button type="button" class="ghost" id="sSave">Save</button>' : ''}`;
  const locs = s.locations || [];
  $('#setLoc').innerHTML = `${locs.length ? `<ul class="wlist">${locs.map(l => `<li><span><b>${esc(l.name)}</b> <span class="muted small">${esc(l.desc || '')}${l.lat !== '' && l.lat != null ? ` ${esc(l.lat)}, ${esc(l.lon)}` : ''}</span></span>${ed ? `<button type="button" class="small" data-rmloc="${esc(l.id)}">Remove</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    ${ed ? `<div class="g2"><label>Name<input id="lName" maxlength="80" placeholder="Staging North"></label><label>Description<input id="lDesc" maxlength="200" placeholder="Fairground lot, north gate"></label></div>
    <div class="g3"><label>Latitude<input id="lLat" inputmode="decimal" placeholder="32.65"></label><label>Longitude<input id="lLon" inputmode="decimal" placeholder="-96.34"></label><div class="lbtn"><button type="button" class="ghost" id="lAdd">Add location</button></div></div>` : ''}`;
  const lv = W.checklistLevels(s.checklist), names = plan().categories.map(c => c.n);
  $('#setChk').innerHTML = `<p class="muted small">Each category adds its items to the ones below it. One item a line; "id: text" keeps an item's id so checked marks stay with it.</p>
    <div class="g2">${lv.map((items, i) => `<label>${esc(names[i] || `Level ${i + 1}`)}${s.checklist?.[i] ? ' <small>(changed)</small>' : ''}<textarea rows="6" data-lv="${i}"${dis}>${esc(items.map(x => `${x.id}: ${x.text}`).join('\n'))}</textarea></label>`).join('')}</div>
    ${ed ? '<div class="wbtns"><button type="button" class="ghost" id="cSave">Save checklist</button><button type="button" class="ghost" id="cReset">Back to the defaults</button></div>' : ''}`;
}
async function saveSet(patch, msg = 'Saved.') {
  try { S.set = { ...S.set, ...(await S.st.saveSettings(patch)) }; toast(msg); } catch (e) { toast(`Not saved: ${esc(e.message)}`, true); }
  S.day = W.localDay(S.set.tz); render();
}
$('#p-settings').addEventListener('change', (e) => { if (e.target.id === 'sEx') { store.saveSettings({ wfready: { ...(store.settings().wfready || {}), exerciseDay: e.target.checked } }); reload(); } });
$('#p-settings').addEventListener('click', (e) => {
  const id = e.target.id;
  if (id === 'sSave') {
    const tz = $('#sTz').value.trim() || 'America/Chicago';
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { return toast('That time zone is not known. Use a name like America/Chicago.', true); }
    const quals = $('#sQuals').value.split(',').map(q => q.trim()).filter(Boolean).slice(0, 30);
    return saveSet({ tz, quals, parMinutes: Math.max(5, Math.min(120, +$('#sPar').value || W.DEFAULT_PAR)) });
  }
  if (id === 'lAdd') {
    const name = $('#lName').value.trim(); if (!name) return $('#lName').focus();
    const lat = $('#lLat').value.trim(), lon = $('#lLon').value.trim();
    if ((lat || lon) && !(Number.isFinite(+lat) && Number.isFinite(+lon) && Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)) return toast('Latitude and longitude must both be numbers, like 32.65 and -96.34.', true);
    return saveSet({ locations: [...(S.set.locations || []), { id: store.uuid(), name, desc: $('#lDesc').value.trim(), lat, lon }] }, `${esc(name)} added.`);
  }
  const rm = e.target.closest('[data-rmloc]'); if (rm) return saveSet({ locations: (S.set.locations || []).filter(l => l.id !== rm.dataset.rmloc) }, 'Location removed.');
  if (id === 'cSave') {
    const custom = {}; const def = W.DEFAULT_CHECKLIST;
    $$('[data-lv]').forEach(t => { const i = +t.dataset.lv, items = W.itemsFromText(t.value); if (JSON.stringify(items) !== JSON.stringify(def[i])) custom[i] = items; });
    return saveSet({ checklist: custom }, 'Checklist saved.');
  }
  if (id === 'cReset' && confirm('Put the checklist back to the defaults?')) return saveSet({ checklist: {} }, 'Checklist back to the defaults.');
});

// ── a portal department's own view ──────────────────────────────────────
async function renderMine() {
  const P = portalDepts(); if (!P.length) { $('#mine').innerHTML = ''; return; }
  const latest = W.latestByDept(S.rows, S.day);
  const app = await S.st.myApparatus(S.st.agencyId);
  $('#mine').innerHTML = P.map(d => { const row = latest.get(d.id);
    return `<div class="mdept" data-d="${d.id}"><h2>${d.exercise ? EXB : ''}${esc(d.name)}</h2>
      <p class="small">Your department is linked to the county by a sharing agreement. The county sees what you post here.</p>
      ${row ? `<p class="okline">Today's status posted at ${esc(hm(row.submittedAt))} by ${esc(W.sentBy(row))}.</p>` : '<p class="warnline">No status posted today.</p>'}
      ${canEdit() ? `<button type="button" class="primary" data-mine="${d.id}">Post today's status</button>` : '<p class="muted small">Your role is read only.</p>'}
      <h3>Your units</h3><p class="small muted">The county keeps your saved unit list. Your own apparatus on the <a href="inventory.html">Resource Inventory</a>: ${app.length ? esc(app.map(a => `${a.name}${a.type ? ` (${a.type})` : ''}`).join(', ')) : 'none listed'}.</p>
      <p class="small muted">Not built yet: editing the county's saved unit list from here (ask the fire marshal's office), and filling the status form from your Resource Inventory.</p></div>`; }).join('');
}
$('#mine').addEventListener('click', (e) => { const b = e.target.closest('[data-mine]'); if (b) openModal('status', b.dataset.mine); });

// ── CSV and print ───────────────────────────────────────────────────────
$('#bCsvDay').addEventListener('click', () => download(`wildland-status-${S.day}.csv`, W.statusCsv(totals(), { day: S.day, exercise: ex() }), 'text/csv'));
$('#bCsvHist').addEventListener('click', () => download(`wildland-checkins-to-${S.day}.csv`, W.historyCsv(S.rows, S.depts), 'text/csv'));
$('#bPrint').addEventListener('click', () => { showTab('morning'); window.print(); });

// ── start ───────────────────────────────────────────────────────────────
$('#me').value = store.settings().wfready?.me || profile().name || '';
$('#me').addEventListener('change', () => store.saveSettings({ wfready: { ...(store.settings().wfready || {}), me: me() } }));
const hashTab = location.hash.slice(1); if (['morning', 'departments', 'incident', 'settings', 'mine'].includes(hashTab)) { S.tab = hashTab; S.tabPicked = true; }
load().then(weather);
setInterval(() => { const d = W.localDay(S.set.tz); if (d !== S.day) { S.day = d; S.morning = null; reload(); } }, 60000);
