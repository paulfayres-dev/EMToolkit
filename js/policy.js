// Policy room dashboard: the incident at a glance on the policy room TV.
// Read-only; it refreshes itself as the EOC works.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { buildStyle } from './mapview.js';
import { typeOf, tOf, counts as countsReport } from './fieldlib.js';
import { periodsOf, currentPeriodOf } from './periods.js';
import { RES_CATS, resourcesByPeriod, trendText, outsideHelp } from './analytics.js';
import { rrNo, qtyOf, sourceLabel, ORDER_LABEL, RR_STATUS, PRIORITY } from './requests.js';
import { when, hm, zoneAbbr } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { MSG_KINDS, MSG_STATUS, canDeliver, outText } from './jiclib.js';
import { LEVELS, TX_SOC, current as eocNow, exerciseStatus, levelText, saPeriod } from './eocstatus.js';

mountShell({ module: 'policy' });
const $ = (s, r = document) => r.querySelector(s);
const S = { inc: null, table: false, map: null, fitFor: null };
// Categorical series colors (validated on this dark surface, fixed order).
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const pad2 = (n) => String(n).padStart(2, '0');
const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad2(m % 60)} min`; };
const mine = (col) => store.list(col, r => r.incidentId === S.inc);

/** EOC status for the policy room, with what is above normal this Operational Period (from the last situational awareness check). */
function renderEoc() {
  const st = eocNow(), ex = exerciseStatus(), L = LEVELS[st.level], sa = store.settings().saLast, p = saPeriod();
  const fresh = sa && sa.end > Date.now() && sa.start <= Date.now();
  const lvc = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
  $('#eoc').style.setProperty('--c', L.color);
  $('#eoc').innerHTML = `<div class="pe1"><span class="pel">EOC status</span><b>${esc(levelText(st.level))}</b><span class="pem">${st.at ? `Set ${esc(when(st.at))}${st.by ? ` by ${esc(st.by)}` : ''}` : 'No status set yet'}${st.soc ? ` · Texas SOC ${esc(TX_SOC[st.soc])}` : ''}${st.note ? ` · ${esc(st.note)}` : ''}</span></div>
    ${ex ? `<div class="pex"><span class="pel">EXERCISE</span><b>${esc(levelText(ex.level))}</b></div>` : ''}
    <div class="pe2"><span class="pel">Above normal this Operational Period${sa ? ` · ${esc(sa.area)}` : ''} (to ${esc(hm(p.end))} ${esc(zoneAbbr(p.end))})</span>
      ${fresh ? (sa.items.length ? `<ul>${sa.items.slice(0, 10).map(x => `<li style="--c:${lvc[x.level]}">${x.ex ? '<b>EX</b> ' : ''}${esc(x.icon)} ${esc(x.title)}${x.term && !x.title.toLowerCase().includes(x.term.toLowerCase()) ? `: <b>${esc(x.term)}</b>` : ''}${x.detail && x.detail !== x.term ? `<small> · ${esc(x.detail)}</small>` : ''}</li>`).join('')}${sa.items.length > 10 ? `<li class="more">and ${sa.items.length - 10} more on <a href="sa.html">Situational Awareness</a></li>` : ''}</ul>` : '<span class="pem">Nothing above normal.</span>')
        : '<span class="pem">Open <a href="sa.html">Situational Awareness</a> on any screen to fill this in.</span>'}</div>`;
}
store.on('eocstatus', renderEoc); store.on('settings', renderEoc); setInterval(renderEoc, 60000);
function renderHead() {
  renderEoc();
  const list = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
  $('#inc').innerHTML = list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}</option>`).join('') || '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  const i = S.inc && store.get('incidents', S.inc);
  document.body.classList.toggle('exercise', !!i?.exercise);
  if (!i) { $('#head').innerHTML = '<div class="emptyhint">No incident yet. Start one in the Incident Log.</div>'; return null; }
  const p = currentPeriodOf(i.id), now = Date.now();
  const started = Date.parse(i.startedAt || i.createdAt);
  $('#head').innerHTML = `${i.exercise ? '<div class="exb">EXERCISE · training data, not a real event</div>' : ''}
    <div class="h1">${esc(i.name)}</div>
    <div class="hm"><span>${esc(i.type || '')}${i.county ? ` · ${esc(i.county)} County` : ''}</span><span>Day ${Math.floor((now - started) / 864e5) + 1} · started ${when(i.startedAt || i.createdAt)}</span>
      ${p ? `<span class="op">Operational Period ${p.n} · ends ${hm(Date.parse(p.end))} ${zoneAbbr(Date.parse(p.end))} (${dur(Date.parse(p.end) - now)} left)</span>` : ''}<span class="clock">${hm(now)} <small>${zoneAbbr(now)}</small></span></div>`;
  return i;
}

function kpi(label, value, sub = '', cls = '') { return `<div class="kpi ${cls}"><div class="kl">${label}</div><div class="kv">${value}</div><div class="ks">${sub}</div></div>`; }
function renderKpis(i) {
  const now = Date.now(), p = currentPeriodOf(i.id), ps = p ? Date.parse(p.start) : now;
  const ros = mine('roster'), res = ros.filter(r => r.kind === 'resource' && !r.checkOut), ppl = ros.filter(r => r.kind !== 'resource' && !r.checkOut);
  const resAtStart = ros.filter(r => r.kind === 'resource' && Date.parse(r.checkIn) <= ps && (!r.checkOut || Date.parse(r.checkOut) > ps)).length;
  const reps = mine('reports').filter(countsReport), dmg = reps.filter(r => typeOf(r.type).damage);
  const rq = mine('requests'), open = rq.filter(r => !['released', 'cancelled'].includes(r.status));
  const outside = outsideHelp(rq).filter(h => ['state', 'federal', 'emac'].includes(h.r.source));
  const asg = mine('assignments').filter(a => !['complete', 'cancelled'].includes(a.status));
  const delta = res.length - resAtStart;
  $('#kpis').innerHTML = [
    kpi('Resources on the incident', res.length, p ? `${delta === 0 ? 'no change' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}`} since Operational Period ${p.n} began` : ''),
    kpi('People working in the EOC', ppl.length, 'checked in now'),
    kpi('Field reports', reps.length, `${dmg.length} of damage`),
    kpi('Open resource requests', open.length, open.filter(r => r.priority === 'urgent').length ? `${open.filter(r => r.priority === 'urgent').length} urgent` : 'none urgent', open.some(r => r.priority === 'urgent') ? 'warn' : ''),
    kpi('State and federal requests', outside.length, outside.length ? `${outside.filter(h => h.arrived).length} arrived · ${outside.filter(h => !h.arrived && !['released', 'cancelled'].includes(h.r.status)).length} pending` : 'none yet'),
    kpi('Open assignments', asg.length, `${asg.filter(a => a.status === 'onscene').length} on scene`),
  ].join('');
}

// ── resources by Operational Period: stacked bars, one per period ─────────
function renderBars(i) {
  const rows = resourcesByPeriod(periodsOf(i.id), mine('roster'));
  const used = RES_CATS.map((c, k) => ({ ...c, color: SERIES[k] })).filter(c => rows.some(r => r.counts[c.id]));
  $('#leg').innerHTML = used.length > 1 ? used.map(c => `<span><i style="background:${c.color}"></i>${esc(c.label)}</span>`).join('') : '';
  const max = Math.max(1, ...rows.map(r => r.total));
  $('#bars').innerHTML = rows.length ? `<div class="plot">${[0.5, 1].map(f => `<div class="grid" style="bottom:${f * 100}%"><span>${Math.round(max * f)}</span></div>`).join('')}
    ${rows.map(r => `<div class="bcol"><div class="stack" style="height:${(r.total / max) * 100}%">${r.total ? `<b class="tot">${r.total}</b>` : ''}
      ${used.filter(c => r.counts[c.id]).map(c => `<div class="seg" style="flex:${r.counts[c.id]};background:${c.color}" data-tip="Operational Period ${r.n} · ${esc(c.label)}: ${r.counts[c.id]}"></div>`).join('')}</div>
      <div class="bx">OP ${r.n}</div></div>`).join('')}</div>`
    : '<div class="emptyhint">No Operational Periods yet.</div>';
  $('#tbl').innerHTML = `<table class="dt"><tr><th>Operational Period</th>${used.map(c => `<th>${esc(c.label)}</th>`).join('')}<th>Total</th></tr>${rows.map(r => `<tr><td>OP ${r.n}</td>${used.map(c => `<td>${r.counts[c.id]}</td>`).join('')}<td><b>${r.total}</b></td></tr>`).join('')}</table>`;
  $('#bars').classList.toggle('hidden', S.table); $('#tbl').classList.toggle('hidden', !S.table); $('#leg').classList.toggle('hidden', S.table);
  $('#trend').textContent = rows.some(r => r.total) ? (trendText(rows) || 'Counts each resource on the incident at any time in the Operational Period.') : 'No resources checked in yet. They count here as they arrive.';
}

// ── state, federal and mutual aid requests: milestones ────────────────────
function renderHelp(i) {
  const H = outsideHelp(mine('requests'));
  if (!H.length) { $('#help').innerHTML = '<p class="muted">No requests have gone outside the jurisdiction yet. Requests to mutual aid, the region, the state (STAR), federal or EMAC show here with when each was asked for, approved, sent and arrived.</p>'; return; }
  const cell = (iso) => iso ? `<td class="tm">${when(iso)}</td>` : '<td class="tm pend">·</td>';
  $('#help').innerHTML = `<table class="dt help"><tr><th>Request</th><th>What</th><th>From</th><th>Asked</th><th>EOC approved</th><th>Sent to source</th><th>En route</th><th>Arrived</th><th>Status</th></tr>
    ${H.map(h => { const r = h.r, big = ['state', 'federal', 'emac'].includes(r.source); return `<tr class="${big ? 'big' : ''}"><td><b>${esc(rrNo(r))}</b>${r.priority === 'urgent' ? ' <span class="urg">Urgent</span>' : ''}</td><td>${esc(qtyOf(r))} × ${esc(r.kind)}</td>
      <td>${r.source ? esc(sourceLabel(r.source).replace(/ \(.*\)$/, '')) : `<i>next: ${esc((r.tried || []).length ? 'escalating' : '')}</i>`}${r.orderNo ? `<div class="sub">${esc(ORDER_LABEL[r.source] || 'Order')} ${esc(r.orderNo)}</div>` : ''}</td>
      ${cell(h.asked)}${cell(h.approved)}${cell(h.ordered)}${cell(h.enroute)}${cell(h.arrived)}<td>${esc(RR_STATUS[r.status]?.label || r.status)}${h.arrived ? ` <span class="sub">in ${dur(Date.parse(h.arrived) - Date.parse(h.asked))}</span>` : ''}</td></tr>`; }).join('')}</table>`;
}

function renderPlan(i) {
  const p = currentPeriodOf(i.id);
  $('#objT').textContent = p ? `Objectives · Operational Period ${p.n}` : 'Objectives';
  $('#obj').innerHTML = (p?.objectives || []).map(o => `<li>${esc(o)}</li>`).join('') || '<li class="none">No objectives set for this Operational Period.</li>';
  const keys = mine('log').filter(x => !x.deletedAt && !x.struck && (x.key || x.kind === 'decision')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 7);
  $('#key').innerHTML = keys.map(x => `<li><span class="tm">${when(x.at)}</span><span class="kd ${x.kind}">${x.kind === 'decision' ? 'Decision' : '★'}</span>${esc(x.text)}</li>`).join('') || '<li class="none">No key events or decisions marked yet.</li>';
}

// ── map of field reports ─────────────────────────────────────────────────
function geo(i) {
  const reps = mine('reports').filter(r => countsReport(r) && Number.isFinite(r.lat) && Number.isFinite(r.lon));
  return { type: 'FeatureCollection', features: reps.map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { color: typeOf(r.type).color, label: typeOf(r.type).label, seq: r.seq } })) };
}
function renderMap(i) {
  const g = geo(i);
  const types = new Map(); for (const f of g.features) { const k = f.properties.label; if (!types.has(k)) types.set(k, { n: 0, color: f.properties.color }); types.get(k).n++; }
  $('#mleg').innerHTML = [...types].sort((a, b) => b[1].n - a[1].n).slice(0, 6).map(([l, v]) => `<span><i style="background:${v.color}"></i>${esc(l)} ${v.n}</span>`).join('') || '<span class="muted">No located reports yet.</span>';
  if (typeof maplibregl === 'undefined') return;
  if (!S.map) {
    S.map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.8, 32.8], zoom: 9, attributionControl: { compact: true } });
    S.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    S.map.on('load', () => {
      S.map.addSource('reps', { type: 'geojson', data: geo(store.get('incidents', S.inc) || {}) });
      S.map.addLayer({ id: 'reps', type: 'circle', source: 'reps', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#0d131c', 'circle-stroke-width': 2 } });
      addBoundaries(S.map, { before: 'reps' });
      layerPanel(S.map, { key: 'policy', title: 'Boundaries', groups: BOUNDARY_GROUPS.map(g => ({ ...g, section: '' })) }).apply();
      S.loaded = true; renderMap(store.get('incidents', S.inc));
    });
    if ('ResizeObserver' in window) new ResizeObserver(() => S.map.resize()).observe($('#map'));
    return;
  }
  if (!S.loaded) return;
  S.map.getSource('reps')?.setData(g);
  // Fit once per incident, or when the first reports arrive.
  const key = `${S.inc}:${g.features.length ? 1 : 0}`;
  if (S.fitFor !== key) {
    S.fitFor = key;
    if (g.features.length) { const b = new maplibregl.LngLatBounds(); for (const f of g.features) b.extend(f.geometry.coordinates); S.map.fitBounds(b, { padding: 50, maxZoom: 13, duration: 0 }); }
    else if (Number.isFinite(i?.lat)) S.map.jumpTo({ center: [i.lon, i.lat], zoom: 11 });
  }
}

/** Public messages the Policy Group has to approve or deliver (the PIO drafts them in the JIC). */
function renderPubMsg(i) {
  const ms = mine('jicmsgs').filter(m => !m.deletedAt && (m.status === 'review' || canDeliver(m))).sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || (a.submittedAt || '').localeCompare(b.submittedAt || ''));
  const out = mine('jicmsgs').filter(m => m.status === 'released').length;
  $('#pubmsg').innerHTML = ms.length ? `<ul class="keyl pubm">${ms.map(m => `<li><span class="kd${m.status === 'review' ? ' decision' : ''}">${esc(m.status === 'review' ? 'Approve?' : 'Deliver')}</span><span><b>M${m.n} ${esc(m.title)}</b> <span class="sub">${esc(MSG_KINDS[m.kind]?.label || '')}${m.submittedAt ? `, sent ${esc(when(m.submittedAt))}${m.submittedBy ? ` by ${esc(m.submittedBy)}` : ''}` : ''}</span><span class="pmtx">${esc(outText(m.body, m.exercise).slice(0, 220))}${outText(m.body, m.exercise).length > 220 ? '…' : ''}</span></span><a class="small" href="jic.html?incident=${encodeURIComponent(i.id)}&msg=${encodeURIComponent(m.id)}">Review →</a></li>`).join('')}</ul>`
    : `<p class="muted">Nothing waiting. ${out ? `${out} message${out === 1 ? '' : 's'} delivered so far. ` : ''}Messages the PIO sends for approval in the <a href="jic.html?incident=${encodeURIComponent(i.id)}">Joint Information Center</a> show here.</p>`;
}
function render() {
  const i = renderHead();
  for (const id of ['#kpis', '#bars', '#help', '#obj', '#key', '#pubmsg']) if (!i) $(id).innerHTML = '';
  if (!i) return;
  renderKpis(i); renderBars(i); renderHelp(i); renderPlan(i); renderMap(i); renderPubMsg(i);
  $('#upd').textContent = `Updated ${hm(Date.now())} · refreshes by itself`;
}

$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; store.saveSettings({ lastIncident: S.inc }); S.fitFor = null; render(); });
$('#bTbl').addEventListener('click', (e) => { S.table = !S.table; e.target.setAttribute('aria-pressed', S.table); e.target.textContent = S.table ? 'Chart' : 'Table'; render(); });
$('#bTv').addEventListener('click', () => { document.body.classList.toggle('tv'); if (document.body.classList.contains('tv')) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); setTimeout(() => S.map?.resize(), 200); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('tv'); setTimeout(() => S.map?.resize(), 200); });
// Hover tooltip for chart marks.
const tip = $('#tip');
document.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-tip]'); if (!t) { tip.classList.add('hidden'); return; } tip.textContent = t.dataset.tip; tip.classList.remove('hidden'); });
document.addEventListener('pointermove', (e) => { if (!tip.classList.contains('hidden')) { tip.style.left = `${Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${e.clientY + 14}px`; } });
for (const c of ['incidents', 'periods', 'roster', 'reports', 'requests', 'assignments', 'log', 'jicmsgs']) store.on(c, render);
setInterval(render, 30000);

S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
render();
