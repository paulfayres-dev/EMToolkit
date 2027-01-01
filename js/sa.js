// Situational awareness dashboard: the EOC status, and everything above normal
// for the jurisdiction in this Operational Period, hazards and operations, on
// one map. sa.html is the whole EOC's view; sa.html?esf=N is one ESF's.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when, hm, zoneAbbr } from './when.js';
import * as H from './hazfeeds.js';
import { HAZ, fetchInto, assessAll, windowed } from './hazwatch.js';
import { currentSpec, resolve, myChoice, setMyChoice, areaLine } from './watcharea.js';
import { mountAreaPicker } from './areapick.js';
import { LEVELS, LEVEL_ORDER, TX_SOC, current, exerciseStatus, setStatus, saPeriod, levelText, meansOf, history } from './eocstatus.js';
import { addTransport, transportGroups, transportPopup, TRANSPORT_POPUP_LAYERS, fetchTfrs, tfrAge } from './translayers.js';
import { LV, SHOW_FROM, OPS, HAZ_IDS, viewFor, opsItems, hazardItems, internetItem, tfrItems, summaryText } from './salib.js';
import { intersects } from './areas.js';
import * as AW from './alertwatch.js';
import { ESFS, esfLabel } from './esf.js';
import * as NET from './netfeeds.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { attachAddFacility } from './addfacility.js';
import { addBurnBans, burnBanGroup, banPopup, BAN_COLOR } from './bbanlayer.js';
import { activeBan, county as banCounty } from './burnban.js';
import { autoSync, loadFacilities } from './facilities.js';
import { addLifelines, lifelineGroup, lifelinePopup } from './lifelayer.js';
import { lifelinesNow, LL_STATUS } from './sitreplib.js';
import { currentIncident } from './shell.js';

mountShell({ module: 'sa' });
const $ = (s, r = document) => r.querySelector(s);
const EMPTY = { type: 'FeatureCollection', features: [] };
const params = new URLSearchParams(location.search);
const S = { esf: +params.get('esf') || null, spec: null, area: null, areaErr: '', info: null, D: {}, src: {}, A: {}, items: [], watching: [], net: null, busy: false, updated: null, place: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const title = () => S.esf ? `${esfLabel(S.esf)}: situational awareness` : 'Situational awareness';
const view = () => viewFor(S.esf, store.settings().saViews || {});
const span = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
/** The badge: the source's own words (SPC category, NWS product, record status), never a rank name. */
const lvTag = (it) => `<span class="hzlv" style="--c:${it.color || (LV[it.level] || LV[0]).color}">${esc(it.term || '')}</span>`;
const SVR = ['severe', 'tornado', 'tstmwind', 'hail'];

// ── the EOC status banner ───────────────────────────────────────────────
function renderBar() {
  const st = current(), ex = exerciseStatus(), L = LEVELS[st.level], p = saPeriod();
  const now = Date.now(), left = p.end - now;
  document.title = `${title()} · EM Toolkit`;
  $('#eocbar').style.setProperty('--c', L.color);
  $('#eocbar').innerHTML = `<div class="eocst"><span class="eoclbl">EOC status</span><b class="eoclv">${esc(levelText(st.level))}</b>
      <span class="eocmeta">${st.at ? `Set ${esc(when(st.at))}${st.by ? ` by ${esc(st.by)}${st.position ? ` (${esc(st.position)})` : ''}` : ''}` : 'Default: no status set yet'}${st.soc ? ` · Texas SOC ${esc(TX_SOC[st.soc])}` : ''}</span></div>
    ${ex ? `<div class="eocex"><span class="eoclbl">EXERCISE</span><b>${esc(levelText(ex.level))}</b><span class="eocmeta">for the exercise only</span></div>` : ''}
    <div class="eocop"><span class="eoclbl">Operational Period${p.source === 'incident' ? ` ${p.n} (${esc(p.incident.name || 'incident')})` : p.source === 'normal' ? ' (steady state)' : ''}</span><b>${esc(hm(p.start))} ${esc(new Date(p.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))} to ${esc(hm(p.end))} ${esc(new Date(p.end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))} ${esc(zoneAbbr())}</b><span class="eocmeta">${Math.round(p.hours)} hours · ${span(left)} left</span></div>
    <div class="eocarea"><span class="eoclbl">${esc(S.esf ? `ESF ${S.esf} view` : 'Whole EOC view')}</span><b>${esc(S.area?.label || 'No area set')}</b><span class="eocmeta clock">${esc(hm(now))} ${esc(zoneAbbr())}</span></div>
    <button class="small eocchg" id="bStatus" title="Set by the EOC Director">Change status</button>`;
}
setInterval(renderBar, 30000);
store.on('eocstatus', () => { renderBar(); compute(); });

// ── set the status (the EOC Director) ───────────────────────────────────
function openStatus() {
  const st = current(), me = currentUser(), open = store.list('incidents', i => i.status !== 'closed');
  const pos = me ? open.map(i => positionOf(me, i.id)).find(Boolean) || positionOf(me) || '' : '';
  const f = $('#statusForm'); f.classList.remove('hidden');
  f.innerHTML = `<h3>EOC status</h3>
    <div class="eocpick">${LEVEL_ORDER.map(k => `<label class="eocopt" style="--c:${LEVELS[k].color}"><input type="radio" name="lv" value="${k}"${k === st.level ? ' checked' : ''}><span><b>${esc(levelText(k))}</b><small>${esc(meansOf(k))}</small></span></label>`).join('')}</div>
    <label>Texas SOC readiness level, if known (it can differ from the local level)<select id="st_soc">${Object.entries(TX_SOC).map(([k, v]) => `<option value="${k}"${String(st.soc || '') === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <div class="row"><label>Your name<input id="st_by" value="${esc(me || '')}" autocomplete="off"></label><label>Your position<input id="st_pos" value="${esc(pos)}" placeholder="EOC Director" autocomplete="off"></label></div>
    <label id="st_authL">On the authority of (the EOC Director)<input id="st_auth" autocomplete="off" placeholder="Name of the EOC Director"></label>
    <label>Note (why, what changes)<input id="st_note" placeholder="SPC Enhanced Risk (3 of 5) this afternoon; ESFs 1, 3, 5 and 15 to the EOC by 13:00" autocomplete="off"></label>
    <label class="chk"><input type="checkbox" id="st_ex"> This is for an exercise (shown as EXERCISE; the real status does not change)</label>
    <p class="hint">The EOC Director sets the status. This is not a sign-in: the name is recorded as typed, not checked. The change goes on every open incident's log as a key decision and shows on every page.</p>
    <div class="btns"><button class="small primary" id="st_save">Set status</button><button class="small ghost" id="st_cancel">Cancel</button></div>
    <details class="sahist"><summary>Recent changes</summary><ul>${history(12).map(h => `<li>${esc(when(h.at))}: ${h.exercise ? '<b>EXERCISE</b> ' : ''}${esc(levelText(h.level))}${h.by ? `, ${esc(h.by)}` : ''}${h.authority ? ` for ${esc(h.authority)}` : ''}${h.note ? `. ${esc(h.note)}` : ''}</li>`).join('') || '<li class="faint">None yet.</li>'}</ul></details>`;
  const dir = () => /eoc director|emergency management director/i.test($('#st_pos').value);
  const sync = () => { $('#st_authL').classList.toggle('hidden', dir()); };
  $('#st_pos').addEventListener('input', sync); sync();
  f.scrollIntoView({ block: 'nearest' });
}
$('#eocbar').addEventListener('click', (e) => { if (e.target.id === 'bStatus') openStatus(); });
$('#statusForm').addEventListener('click', (e) => {
  if (e.target.id === 'st_cancel') { $('#statusForm').classList.add('hidden'); return; }
  if (e.target.id !== 'st_save') return;
  const level = $('input[name="lv"]:checked')?.value, by = $('#st_by').value.trim(), position = $('#st_pos').value.trim();
  const isDir = /eoc director|emergency management director/i.test(position), authority = isDir ? '' : $('#st_auth').value.trim();
  if (!by) return toast('Type your name: it goes on the log with the change.', true);
  if (!isDir && !authority) return toast('Name the EOC Director this is set for, or put EOC Director as your position.', true);
  const exercise = $('#st_ex').checked;
  setStatus({ level, by, position, authority, note: $('#st_note').value, soc: $('#st_soc').value, exercise });
  $('#statusForm').classList.add('hidden');
  toast(`${exercise ? 'Exercise status' : 'EOC status'}: ${esc(levelText(level))}. Logged on the open ${exercise ? 'exercise ' : ''}incidents.`);
});
if (location.hash === '#status') setTimeout(openStatus, 50);

// ── views ───────────────────────────────────────────────────────────────
function renderViewSel() {
  $('#view').innerHTML = `<option value="">Whole EOC</option>${ESFS.map(e => `<option value="${e.n}"${e.n === S.esf ? ' selected' : ''}>ESF ${e.n} ${esc(e.short)}</option>`).join('')}`;
}
$('#view').addEventListener('change', () => {
  S.esf = +$('#view').value || null;
  const u = new URL(location.href); if (S.esf) u.searchParams.set('esf', S.esf); else u.searchParams.delete('esf'); history_replace(u);
  renderBar(); renderCfg(); compute(); presetLayers(); refreshNet();
});
function history_replace(u) { window.history.replaceState(null, '', u); }
function renderCfg() {
  const v = view();
  $('#cfg').innerHTML = `<p class="hint">${S.esf ? `What ${esc(esfLabel(S.esf))} sees` : 'What the whole EOC view sees'}${v.custom ? ' (changed on this device)' : ' (the default)'}.</p>
    <div class="sacols"><div><b>Hazards</b>${HAZ.map(h => `<label class="chk"><input type="checkbox" data-hz="${h.id}"${v.hazards.includes(h.id) ? ' checked' : ''}> ${h.icon} ${esc(h.label)}</label>`).join('')}</div>
    <div><b>Operations</b>${Object.entries(OPS).map(([k, o]) => `<label class="chk"><input type="checkbox" data-op="${k}"${v.ops.includes(k) ? ' checked' : ''}> ${o.icon} ${esc(o.label)}</label>`).join('')}</div></div>
    ${v.custom ? '<div class="btns"><button class="small ghost" id="cfgReset">Back to the default</button></div>' : ''}`;
}
$('#cfg').addEventListener('change', () => {
  const all = store.settings().saViews || {};
  all[S.esf || 'all'] = { hazards: [...document.querySelectorAll('[data-hz]:checked')].map(x => x.dataset.hz), ops: [...document.querySelectorAll('[data-op]:checked')].map(x => x.dataset.op) };
  store.saveSettings({ saViews: all }); renderCfg(); compute(); refreshNet();
});
$('#cfg').addEventListener('click', (e) => { if (e.target.id === 'cfgReset') { const all = { ...(store.settings().saViews || {}) }; delete all[S.esf || 'all']; store.saveSettings({ saViews: all }); renderCfg(); compute(); refreshNet(); } });

// ── area ────────────────────────────────────────────────────────────────
async function loadArea() {
  S.spec = currentSpec(); S.areaErr = '';
  if (S.spec) { try { S.area = await resolve(S.spec); } catch (err) { S.area = null; S.areaErr = err.message; } } else S.area = null;
  renderArea(); renderBar();
  if (S.area) refresh(true); else compute();
}
function renderArea(choose = false) {
  const a = S.area;
  if (!a || choose) {
    $('#areaBox').innerHTML = `<div class="hzalbl">Area</div><p class="hint">${S.areaErr ? `<span class="warnl">${esc(S.areaErr)}</span> ` : ''}${S.spec ? 'Change the area on this device.' : 'Pick the jurisdiction to watch. The agency default is set in <a href="settings.html#agency">Settings</a>.'}</p><div id="apk"></div>`;
    mountAreaPicker($('#apk'), { value: myChoice(), onPick: (c) => { setMyChoice(c); loadArea(); }, onCancel: a ? () => renderArea() : null,
      onMapClick: (r, done) => { S.place = done || r; map.getCanvas().style.cursor = 'crosshair'; $('#placing').classList.remove('hidden'); } });
    return;
  }
  $('#areaBox').innerHTML = `<div class="hzarow"><div><div class="hzalbl">Area${myChoice() === 'agency' ? ' (agency default)' : ''}</div><b>${esc(a.label)}</b><div class="faint hzaline">${esc(areaLine(a))}</div></div><button class="small ghost" id="a_chg">Change</button></div>`;
}
$('#areaBox').addEventListener('click', (e) => { if (e.target.id === 'a_chg') renderArea(true); });

// ── data ────────────────────────────────────────────────────────────────
async function refresh(full = false) {
  if (!S.area || S.busy) return;
  S.busy = true; if (!S.updated) renderUpd();
  if (!S.info || full) { try { const f = S.area.sites?.[0] || S.area; S.info = await H.pointInfo(f.lat, f.lon); } catch { S.info = null; } }
  // Each source on its own schedule (alertwatch.TIERS): NWS alerts every minute, outlooks and TFRs every 15.
  const tfr = full || AW.due(S.src, 'tfr');
  await Promise.all([fetchInto(S.D, S.src, S.area, { force: full }), tfr && fetchTfrs().then(t => { S.tfrs = t; S.src.tfr = { ok: !t.stale, at: new Date().toISOString(), err: t.stale ? tfrAge(t) : '' }; }).catch(err => { S.src.tfr = { ok: false, at: new Date().toISOString(), err: err.message }; })]);
  S.busy = false;
  if (!S.D.fetched.length && !tfr) { renderUpd(); return; }   // nothing was due
  S.updated = new Date().toISOString();
  if (S.D.fetched.includes('alertsState')) notifyNew();
  compute(); renderSources(); presetLayers(); drawMap(full);
}
/** Sound and show a new or upgraded watch or warning for the area since the last look. */
function notifyNew() {
  const key = S.area.label;
  if (S.seenFor !== key) { S.seen = AW.loadSeen(key); S.seenFor = key; }
  const { fresh, seen } = AW.newAlerts(S.seen, S.D.alertsHere || []);
  S.seen = seen; AW.saveSeen(key, seen);
  AW.raise(fresh, { area: S.area.label, tz: S.info?.tz, onOpen: () => window.open('hazards.html', '_blank') });
}
async function refreshNet() {
  if (!view().ops.includes('internet') || S.area?.st !== 'TX') { S.net = null; compute(); return; }
  try { const r = await NET.signals(NET.TX); S.net = { level: r.level, label: 'Texas' }; S.src.ioda = { ok: true, at: new Date().toISOString() }; } catch (err) { S.net = null; S.src.ioda = { ok: false, at: new Date().toISOString(), err: err.message }; }
  compute(); renderSources();
}
const COLS = ['incidents', 'log', 'lifelines', 'declarations', 'areas', 'closures', 'rides', 'commsys', 'pwsites', 'pwinsp', 'debrissites', 'debrisloads', 'reports', 'requests', 'firedepts', 'firestatus', 'firemutual', 'jicmsgs', 'jicmedia', 'jicrumors', 'hospitals', 'hospstatus', 'medfacs', 'medfacstatus', 'mciscenes', 'mcitransports', 'phactions', 'sarreqs', 'sarteams', 'hzreleases', 'hzreadings', 'hzentries', 'agsites', 'agintake', 'agcalls', 'agdamage', 'agactions', 'utilities', 'enoutages', 'enfacs', 'engens', 'engas', 'pspoints', 'pscurfews', 'pssec', 'psunits', 'bizsites', 'bizlife', 'bizsupply', 'bizecon', 'eacontacts', 'easocial', 'eacalls', 'eaoutreach'];
/** Everything above normal for the period, in this view. */
function compute() {
  const v = view(), p = saPeriod();
  const items = [];
  if (S.area && S.updated) {
    S.A = assessAll(windowed(S.D, p.start, p.end), S.area, S.info?.tz);
    items.push(...hazardItems(S.A, v.hazards, HAZ));
  }
  const data = Object.fromEntries(COLS.map(c => [c, store.list(c)]));
  items.push(...opsItems(data, { ops: v.ops }).map(i => ({ ...i, icon: OPS[i.kind]?.icon })));
  const net = v.ops.includes('internet') ? internetItem(S.net) : null; if (net) items.push({ ...net, icon: OPS.internet.icon });
  if (v.ops.includes('tfr') && S.area) items.push(...tfrItems(S.tfrs, g => intersects(g, S.area.geom)).map(i => ({ ...i, icon: OPS.tfr.icon })));
  items.sort((a, b) => b.level - a.level);
  S.items = items.filter(i => i.level >= SHOW_FROM); S.watching = items.filter(i => i.level > 0 && i.level < SHOW_FROM);
  snapshot(data, p);
  renderItems(); renderUpd(); drawMap();
}
for (const c of COLS) store.on(c, () => compute());
/** The whole EOC view's items, kept for the home page and the Policy Room between visits. */
function snapshot(data, p) {
  if (!S.updated || !S.area) return;
  const all = [...hazardItems(S.A, HAZ_IDS, HAZ), ...opsItems(data), ...tfrItems(S.tfrs, g => intersects(g, S.area.geom))].filter(i => i.level >= SHOW_FROM).sort((a, b) => b.level - a.level)
    .map(i => ({ level: i.level, term: i.term || '', color: i.color || '', title: i.title, detail: i.detail || '', icon: i.icon || OPS[i.kind]?.icon || HAZ.find(h => h.id === i.id)?.icon || '', ex: !!i.exercise }));
  const snap = { area: S.area.label, start: p.start, end: p.end, items: all };
  const was = store.settings().saLast;
  if (was && JSON.stringify({ ...was, at: undefined }) === JSON.stringify({ ...snap, at: undefined })) return;
  store.saveSettings({ saLast: { ...snap, at: S.updated } });
}

function renderUpd() {
  $('#upd').textContent = S.busy && !S.updated ? 'Updating…' : S.updated ? `Updated ${hm(S.updated)}` : S.area ? '' : 'Set an area for hazards';
  const f = AW.freshness(S.src);
  $('#nws').innerHTML = S.area ? `<span class="nwsfresh${f.stale ? ' stale' : ''}" role="status">${esc(f.text)}</span>${AW.alarmControls()}` : '';
}
$('#nws').addEventListener('click', (e) => AW.alarmControlClick(e, renderUpd));
function itemHTML(it, i) {
  const ex = it.exercise ? '<span class="ex">EX</span>' : '';
  return `<div class="saitem" style="--c:${LV[it.level].color}" data-i="${i}"><span class="sai" aria-hidden="true">${it.icon || '•'}</span>
    <span class="sat"><b>${ex}${esc(it.title)}</b>${it.detail ? `<span>${esc(it.detail)}</span>` : ''}${it.incident && it.kind !== 'incident' ? `<span class="faint">${esc(it.incident)}</span>` : ''}
    ${it.lines?.length ? `<details><summary>${it.lines.length} detail${it.lines.length === 1 ? '' : 's'}</summary><ul>${it.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}</span>
    <span class="sar">${it.term && !it.title.toLowerCase().includes(it.term.toLowerCase()) ? lvTag(it) : ''}${it.href ? `<a class="small" href="${esc(it.href)}">Open →</a>` : ''}</span></div>`;
}
function renderItems() {
  const v = view();
  $('#needH').textContent = `Above normal this Operational Period (${S.items.length})`;
  $('#items').innerHTML = S.items.map((it, i) => itemHTML(it, i)).join('') || `<p class="saquiet">Nothing above normal ${S.esf ? `for ${esc(esfLabel(S.esf))} ` : ''}this Operational Period.${!S.area ? ' Hazards appear once an area is set.' : ''}</p>`;
  $('#watchH').textContent = `Also watching (${S.watching.length})`;
  $('#watchBox').classList.toggle('hidden', !S.watching.length);
  $('#watching').innerHTML = S.watching.map((it, i) => itemHTML(it, `w${i}`)).join('') || '<p class="hint">Nothing else to watch.</p>';
  // Only name hazards left out of this view when they are actually above normal.
  const off = HAZ.filter(h => !v.hazards.includes(h.id) && (S.A[h.id]?.level || 0) >= SHOW_FROM);
  if (S.esf && off.length) $('#items').insertAdjacentHTML('beforeend', `<p class="hint">Also above normal, outside this view: ${esc(off.map(h => h.label.toLowerCase()).join(', '))}. See the whole EOC view or Hazard Awareness.</p>`);
}
$('#panel').addEventListener('click', (e) => {
  const el = e.target.closest('.saitem'); if (!el || e.target.closest('a, summary, details')) return;
  const i = el.dataset.i, it = String(i).startsWith('w') ? S.watching[+i.slice(1)] : S.items[+i];
  if (it?.geom) flyTo(it.geom);
});

// ── briefing ────────────────────────────────────────────────────────────
const fmtT = (t) => `${hm(t)} ${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${zoneAbbr(t)}`;
function briefText() {
  const st = current(), ex = exerciseStatus();
  return summaryText({ title: `${title().toUpperCase()} as of ${fmtT(Date.now())}`, area: S.area?.label || 'not set', period: saPeriod(), status: `${levelText(st.level)}${ex ? `; EXERCISE: ${levelText(ex.level)}` : ''}`, items: S.items, watching: S.watching, fmt: fmtT });
}
$('#bBrief').addEventListener('click', () => {
  const b = $('#brief'); b.classList.remove('hidden');
  const open = store.list('incidents').filter(x => x.status !== 'closed').sort((p, q) => q.updatedAt.localeCompare(p.updatedAt));
  b.innerHTML = `<h3>Briefing</h3><p class="hint">For the EOC briefing, the Policy Group and the PIO. Edit before you send it.</p><textarea id="b_text" rows="14"></textarea>
    <div class="btns"><button class="small" id="b_copy">Copy</button>${open.length ? `<select id="b_inc" class="small">${open.map(x => `<option value="${x.id}">${x.exercise ? 'EXERCISE · ' : ''}${esc(x.name || 'Untitled')}</option>`).join('')}</select><button class="small primary-soft" id="b_log">Log as situation report</button>` : ''}<button class="small ghost" id="b_close">Close</button></div>`;
  $('#b_text').value = briefText();
});
$('#brief').addEventListener('click', (e) => {
  if (e.target.id === 'b_copy') navigator.clipboard?.writeText($('#b_text').value).then(() => toast('Copied.'));
  else if (e.target.id === 'b_close') $('#brief').classList.add('hidden');
  else if (e.target.id === 'b_log') {
    const inc = store.get('incidents', $('#b_inc').value); if (!inc) return;
    const me = currentUser();
    store.put('log', { incidentId: inc.id, kind: 'report', text: $('#b_text').value.trim(), at: new Date().toISOString(), from: me || '', fromPosition: me ? positionOf(me, inc.id) || '' : '', esf: S.esf || 5, exercise: !!inc.exercise });
    toast(`Logged on ${esc(inc.name || 'the incident')}.`); $('#brief').classList.add('hidden');
  }
});
function renderSources() {
  const names = { tfr: 'FAA TFRs', alertsState: 'NWS alerts', otlk1: 'SPC Day 1', otlk2: 'SPC Day 2', fire1: 'SPC fire weather Day 1', fire2: 'SPC fire weather Day 2', watches: 'SPC watches', mds: 'SPC mesoscale discussions', lsr: 'Storm reports', tropical: 'NHC tropical', gauges: 'River gauges', quakes: 'USGS earthquakes', ioda: 'IODA internet' };
  $('#sources').innerHTML = Object.entries(names).filter(([k]) => S.src[k]).map(([k, n]) => { const s = S.src[k]; return `<li>${s.ok ? '<span class="okl">●</span>' : '<span class="warnl">●</span>'} ${esc(n)}${!s.ok ? `: <span class="warnl">${esc(s.err)}</span>` : ''}</li>`; }).join('');
}

// ── TV ──────────────────────────────────────────────────────────────────
$('#bTv').addEventListener('click', () => { document.body.classList.toggle('tv'); if (document.body.classList.contains('tv')) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); setTimeout(() => map.resize(), 200); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('tv'); setTimeout(() => map.resize(), 200); });
if (params.get('tv') === '1') document.body.classList.add('tv');

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-97.5, 31.5], zoom: 5.2, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
// + Facility: add a facility to the shared facilities register from this map.
attachAddFacility(map, { defaultCat: 'eoc' });
autoSync();
let ready = false, LP = null;
// Texas A&M Forest Service county burn bans, with this agency's own order over its county.
// Facilities colored by their lifeline's status for the current incident.
const LIFE = lifelineGroup({ getData: () => { const inc = currentIncident(); return { facilities: loadFacilities(), now: inc ? lifelinesNow(store.list('lifelines', r => r.incidentId === inc.id)) : {}, incidentName: inc?.name || '' }; }, onData: () => renderLegend() });
const redrawLife = () => { if (ready && map.getLayer('life') && map.getLayoutProperty('life', 'visibility') !== 'none') LIFE.redraw(map); };
store.on('lifelines', redrawLife); store.on('incidents', redrawLife); store.on('settings', redrawLife);
window.addEventListener('storage', (e) => { if (/facilities/.test(e.key || '')) redrawLife(); });
const BB = burnBanGroup({ getLocal: () => ({ myCounty: banCounty(), local: activeBan() }), onData: () => renderLegend() });
const GROUPS = [
  { id: 'radar', label: 'Radar', swatch: '#2ee6a6', layers: ['radar'], section: 'Hazards' },
  { id: 'otlk', label: 'SPC outlook (Day 1)', swatch: '#FFE066', layers: ['otlk', 'otlk-l'], section: 'Hazards', on: true },
  { id: 'fwo', label: 'SPC fire weather outlook (Day 1)', swatch: '#FFA500', layers: ['fwo', 'fwo-l'], section: 'Hazards', on: true },
  BB,
  { id: 'warn', label: 'Warnings and advisories', swatch: '#FF0000', layers: ['warn', 'warn-l'], section: 'Hazards', on: true },
  { id: 'watch', label: 'SPC watches', swatch: '#FFFF00', line: true, layers: ['watch'], section: 'Hazards', on: true },
  { id: 'tc', label: 'Tropical cones', swatch: '#ffffff', layers: ['cone', 'cone-l', 'track'], section: 'Hazards', on: true },
  { id: 'gauge', label: 'River gauges at action stage or above', swatch: '#ff9f1c', layers: ['gauge'], section: 'Hazards', on: true },
  { id: 'quake', label: 'Earthquakes nearby', swatch: '#ff3b5c', layers: ['quake'], section: 'Hazards', on: true },
  { id: 'ops', label: 'Toolkit items (incidents, closures, sites)', swatch: '#4cc9f0', layers: ['ops-area', 'ops-area-l', 'ops-pt'], section: 'Operations', on: true },
  LIFE,
  ...transportGroups({ on: S.esf === 1 ? ['tr-tfr', 'tr-rail', 'tr-air'] : [] }),
  { id: 'area', label: 'Your area', swatch: '#ffffff', line: true, layers: ['area'], section: 'Boundaries', on: true },
  ...BOUNDARY_GROUPS.map(g => ({ ...g, on: g.id === 'bd-county' })),
];
map.on('load', () => {
  map.addSource('radar', { type: 'raster', tiles: [H.radarTiles(0)], tileSize: 256, attribution: 'Radar: NEXRAD via Iowa Environmental Mesonet' });
  map.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-opacity': 0.7 } });
  for (const s of ['otlk', 'warn', 'watch', 'cone', 'track', 'gauge', 'quake', 'ops', 'area', 'fwo']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'otlk', type: 'fill', source: 'otlk', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.3 } });
  map.addLayer({ id: 'otlk-l', type: 'line', source: 'otlk', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1 } });
  map.addLayer({ id: 'fwo', type: 'fill', source: 'fwo', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.28 } });
  map.addLayer({ id: 'fwo-l', type: 'line', source: 'fwo', paint: { 'line-color': ['get', 'fill'], 'line-width': 1.5 } });
  map.addLayer({ id: 'cone', type: 'fill', source: 'cone', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'cone-l', type: 'line', source: 'cone', paint: { 'line-color': '#ffffff', 'line-width': 1.5 } });
  map.addLayer({ id: 'track', type: 'line', source: 'track', paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'warn', type: 'fill', source: 'warn', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'zone'], 0.14, 0.25] } });
  map.addLayer({ id: 'warn-l', type: 'line', source: 'warn', paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'zone'], 1, 2.5] } });
  map.addLayer({ id: 'watch', type: 'line', source: 'watch', paint: { 'line-color': ['get', 'color'], 'line-width': 3 } });
  map.addLayer({ id: 'area', type: 'line', source: 'area', paint: { 'line-color': '#ffffff', 'line-width': 2.5 } });
  map.addLayer({ id: 'ops-area', type: 'fill', source: 'ops', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 } });
  map.addLayer({ id: 'ops-area-l', type: 'line', source: 'ops', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } });
  map.addLayer({ id: 'gauge', type: 'circle', source: 'gauge', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'quake', type: 'circle', source: 'quake', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 2.5, 4, 5, 10, 7, 22], 'circle-color': '#ff3b5c', 'circle-opacity': 0.7, 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'ops-pt', type: 'circle', source: 'ops', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  addBurnBans(map, { before: 'otlk' });
  addLifelines(map);
  addBoundaries(map);
  addTransport(map, { before: 'area' });
  LP = layerPanel(map, { key: 'sa', groups: GROUPS });
  ready = true; presetLayers(); drawMap(true);
});
/** Radar on when severe weather or flooding is above normal in this view. */
function presetLayers() {
  if (!LP) return;
  const v = view(), hot = (id) => v.hazards.includes(id) && (S.A[id]?.level || 0) >= SHOW_FROM;
  if (store.settings().mapLayers?.sa?.radar === undefined) LP.set('radar', SVR.some(hot) || hot('flood'), { quiet: true });
}
const drawn = { otlk: new Set(), fwo: new Set() };
function drawMap(fit = false) {
  if (!ready) return;
  const v = view(), p = saPeriod(), W = windowed(S.D, p.start, p.end);
  const hot = (id) => v.hazards.includes(id) && (S.A[id]?.level || 0) >= SHOW_FROM;
  const alerts = (W.alertsHere || []).filter(a => H.alertHazards(a).some(h => v.hazards.includes(h)) && H.alertLevel(a) >= SHOW_FROM);
  map.getSource('warn').setData({ type: 'FeatureCollection', features: alerts.flatMap(a => (a.geometry ? [a.geometry] : a.zoneGeoms || []).map(g => ({ type: 'Feature', geometry: g, properties: { event: a.event, term: H.alertTerm(a), color: a.color, expires: a.expires, zone: !a.geometry, tags: H.alertTags(a).join(', ') } }))) });
  const svr = SVR.some(hot), o = svr ? W.otlk1?.cat : null;
  drawn.otlk = new Set((o?.features || []).filter(f => f.geometry).map(f => f.properties.LABEL));
  drawn.fwo = new Set(hot('fire') && W.fire1 ? W.fire1.areas.features.map(f => f.properties.cat) : []);
  map.getSource('otlk').setData(o ? { ...o, features: o.features.filter(f => f.geometry && H.SPC_CAT[f.properties.LABEL]?.n >= 1) } : EMPTY);
  map.getSource('fwo').setData(hot('fire') && W.fire1 ? { type: 'FeatureCollection', features: W.fire1.areas.features.map(f => ({ ...f, properties: { ...f.properties, term: H.FIRE_CAT[f.properties.cat].term, fill: H.FIRE_CAT[f.properties.cat].fill } })) } : EMPTY);
  map.getSource('watch').setData(svr ? (S.A.severe?.watches?.length ? { type: 'FeatureCollection', features: S.A.severe.watches } : EMPTY) : EMPTY);
  const T = hot('tropical') ? S.D.tropical : null;
  map.getSource('cone').setData(T?.cones || EMPTY); map.getSource('track').setData(T?.tracks || EMPTY);
  map.getSource('gauge').setData(v.hazards.includes('flood') ? { type: 'FeatureCollection', features: (S.D.gauges?.features || []).filter(f => (H.FLOOD_CAT[f.properties.obsCat]?.n || 0) >= 1 || (H.FLOOD_CAT[f.properties.fcCat]?.n || 0) >= 1).map(f => ({ ...f, properties: { ...f.properties, color: H.FLOOD_CAT[f.properties.fcCat]?.n > (H.FLOOD_CAT[f.properties.obsCat]?.n || 0) ? H.FLOOD_CAT[f.properties.fcCat].color : H.FLOOD_CAT[f.properties.obsCat].color } })) } : EMPTY);
  map.getSource('quake').setData(v.hazards.includes('quake') && (S.A.quake?.level || 0) >= SHOW_FROM ? { type: 'FeatureCollection', features: (S.A.quake.quakes || []).map(q => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [q.lon, q.lat] }, properties: { mag: q.mag, place: q.place, time: q.time } })) } : EMPTY);
  const ops = [...S.items, ...S.watching].filter(i => i.kind !== 'hazard' && i.geom);
  map.getSource('ops').setData({ type: 'FeatureCollection', features: ops.map(i => ({ type: 'Feature', geometry: i.geom, properties: { title: `${i.exercise ? 'EXERCISE: ' : ''}${i.title}`, detail: i.detail || '', href: i.href || '', color: LV[i.level].color } })) });
  map.getSource('area').setData(S.area ? { type: 'Feature', geometry: S.area.geom, properties: {} } : EMPTY);
  LP?.apply(); renderLegend();
  if (fit && S.area) { const r = Math.max(S.area.radius * 1.2, 15) / 69, k = Math.cos(S.area.lat * Math.PI / 180); map.fitBounds([[S.area.lon - r / k, S.area.lat - r], [S.area.lon + r / k, S.area.lat + r]], { padding: 30, duration: 0 }); }
}
function flyTo(g) {
  if (g.type === 'Point') map.flyTo({ center: g.coordinates, zoom: Math.max(map.getZoom(), 12) });
  else { const pts = (g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 60 }); }
}
function renderLegend() {
  // SPC areas in SPC's words and colors; toolkit items by how much attention they need.
  const it = [];
  const on = (id) => !LP || LP.isOn(id);
  const cats = drawn.otlk;
  if (on('otlk')) it.push(...Object.entries(H.SPC_CAT).filter(([k]) => cats.has(k)).map(([, c]) => [c.fill, c.term]));
  if (on('life') && LIFE.state.counts?.total) for (const k of ['unstable', 'stabilizing', 'stable', 'unknown']) if (LIFE.state.counts[k]) it.push([LL_STATUS[k].color, `Lifeline ${k === 'unknown' ? 'Not Assessed' : LL_STATUS[k].label} (${LIFE.state.counts[k]} ${LIFE.state.counts[k] === 1 ? 'facility' : 'facilities'})`]);
  if (on('bban') && BB.state.counts?.banned) it.push([BAN_COLOR, `Burn Ban in Effect (${BB.state.counts.banned} counties)`]);
  const fcs = drawn.fwo;
  if (on('fwo')) it.push(...Object.entries(H.FIRE_CAT).filter(([k]) => fcs.has(k)).map(([, c]) => [c.fill, `Fire weather: ${c.term}`]));
  $('#legend').innerHTML = it.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('')
    + `<span class="ramp" title="Toolkit items and list stripes: how much attention each needs. The words on each badge come from its source.">${LV.slice(1).map(l => `<i style="background:${l.color}"></i>`).join('')} Less to more attention</span>`
    + '<span><i class="dash" style="border-top:2px solid #fff"></i>Your area</span>';
}
map.on('click', (e) => {
  if (S.place) { const r = S.place; S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); if (typeof r === 'function') { r(+e.lngLat.lat.toFixed(4), +e.lngLat.lng.toFixed(4)); return; } setMyChoice({ kind: 'point', lat: +e.lngLat.lat.toFixed(4), lon: +e.lngLat.lng.toFixed(4), label: 'Picked on the map', radius: typeof r === 'number' ? r : 25, buffer: typeof r === 'number' ? r : 25 }); loadArea(); return; }
  const layers = ['ops-pt', 'ops-area', 'warn', 'watch', 'gauge', 'quake', 'cone', 'otlk', 'fwo', 'bban', 'life', ...TRANSPORT_POPUP_LAYERS].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
  const fs = map.queryRenderedFeatures(e.point, { layers }); if (!fs.length) return;
  const html = [...new Set(fs.map(f => { const p = f.properties, L = f.layer.id;
    if (L.startsWith('ops')) return `<b>${esc(p.title)}</b>${p.detail ? `<br>${esc(p.detail)}` : ''}${p.href ? `<br><a href="${esc(p.href)}">Open →</a>` : ''}`;
    if (L === 'warn') return `<b>${esc(p.term || p.event)}</b><br>until ${esc(when(p.expires))}${p.tags ? `<br>${esc(p.tags)}` : ''}`;
    if (L === 'watch') return `<b>${esc(p.label)}</b>`;
    if (L === 'gauge') return `<b>${esc(p.name)}</b><br>${esc(H.FLOOD_CAT[p.obsCat]?.label || '')}${p.fcCat && p.fcCat !== 'null' ? `; forecast ${esc(H.FLOOD_CAT[p.fcCat]?.label || '')}` : ''}`;
    if (L === 'quake') return `<b>M${(+p.mag).toFixed(1)}</b> ${esc(p.place)}`;
    if (L === 'cone') return `<b>${esc(H.tcName(p))}</b>`;
    if (L.startsWith('tr-')) return transportPopup(f);
    if (L === 'otlk') return `<b>SPC Day 1: ${esc(H.SPC_CAT[p.LABEL]?.term || p.LABEL)}</b>${H.SPC_MEANS[p.LABEL] ? `<br>${esc(H.SPC_MEANS[p.LABEL])}` : ''}`;
    if (L === 'bban') return banPopup(p, { fetchedAt: BB.state.fetchedAt });
    if (L === 'life') return lifelinePopup(p);
    if (L === 'fwo') return `<b>SPC Day 1 fire weather: ${esc(p.term)}</b><br>${esc(H.FIRE_CAT[p.cat]?.means || '')}`;
    return ''; }))].slice(0, 4).join('<hr>');
  new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setHTML(html).addTo(map);
});
$('#bPlaceCancel').addEventListener('click', () => { S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); });

// ── start ───────────────────────────────────────────────────────────────
renderViewSel(); renderCfg(); renderBar();
loadArea();
refreshNet();
// Each source on its own schedule; it keeps going in a background tab (browsers slow it to about once a minute) so the alarm still sounds.
setInterval(() => { refresh(); if (AW.due(S.src, 'ioda')) refreshNet(); }, AW.TICK_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => compute(), 60000); // the period rolls over on its own
