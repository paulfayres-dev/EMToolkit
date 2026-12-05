// Communications (ESF 2): systems and their status, the PACE plan for each
// link the EOC must keep open, radios and phones handed out, and a status
// summary for the briefing. Status changes go on the incident log.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { when } from './when.js';
import { KINDS, STATUS, STARTER, LINKS, PACE, GEAR_KINDS, STALE_MIN, sysName, ageMin, isStale, tally, paceNow, statusText } from './commslib.js';
import { PRIORITY } from './jobaids.js';
import { TX, PROVIDERS, SIGNALS, LEVEL, signals as netSignals, events as netEvents, dashboardUrl, OUTAGE_PAGES } from './netfeeds.js';

mountShell({ module: 'comms' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, form: null, edit: null, open: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const who = () => positionOf(me(), S.inc) || '';
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const now = () => new Date().toISOString();
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'incident').replace(/[^\w-]+/g, '_');

const ORDER = { down: 0, degraded: 1, unknown: 2, up: 3 };
const systems = (all = false) => S.inc ? store.list('commsys', s => s.incidentId === S.inc && (all || !s.retired)).sort((a, b) => (a.retired ? 1 : 0) - (b.retired ? 1 : 0) || ORDER[a.status] - ORDER[b.status] || a.n - b.n) : [];
const gear = () => S.inc ? store.list('commgear', g => g.incidentId === S.inc).sort((a, b) => (a.returnedAt ? 1 : 0) - (b.returnedAt ? 1 : 0) || a.n - b.n) : [];
const pace = () => S.inc ? store.list('commpace', p => p.incidentId === S.inc) : [];
const channels = () => S.inc ? store.list('channels', c => c.incidentId === S.inc).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt)) : [];
const nextN = (col) => store.list(col, x => x.incidentId === S.inc).length + 1;
function log(text, extra = {}) { store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: who(), auto: true, esf: 2, exercise: !!inc()?.exercise, ...extra }); }
const gName = (g) => `${g.kind}${g.ident ? ` ${g.ident}` : ''}`;
const ago = (s) => { const m = ageMin(s); if (!isFinite(m)) return 'never checked'; if (m < 1) return 'checked just now'; if (m < 60) return `checked ${Math.round(m)} min ago`; return `checked ${Math.floor(m / 60)} h ${Math.round(m % 60)} min ago`; };

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list[0]?.id || null;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#lRadio').href = S.inc ? `ops.html?incident=${encodeURIComponent(S.inc)}#radio` : 'ops.html#radio';
}
function render() {
  renderPriority(); renderLinks(); renderNet();
  if (!S.inc) { $('#tally').innerHTML = '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first.</p>'; for (const id of ['systems', 'pace', 'chans', 'gear', 'checkAll']) $(`#${id}`).innerHTML = ''; return; }
  const sys = systems(), t = tally(sys, gear());
  $('#tally').innerHTML = `<span class="t${t.down ? ' hot' : ''}" style="--c:${STATUS.down.color}"><b>${t.down}</b> down</span>
    <span class="t" style="--c:${STATUS.degraded.color}"><b>${t.degraded}</b> degraded</span>
    <span class="t" style="--c:${STATUS.up.color}"><b>${t.up}</b> up</span>
    ${t.unknown ? `<span class="t" style="--c:${STATUS.unknown.color}"><b>${t.unknown}</b> not checked</span>` : ''}
    ${t.stale ? `<span class="t hot" style="--c:#ff9f1c"><b>${t.stale}</b> not checked in the last hour</span>` : ''}
    <span class="t" style="--c:#4cc9f0"><b>${t.gearOut}</b> items handed out</span>`;
  const shown = $('#showRetired').checked ? systems(true) : sys;
  $('#systems').innerHTML = shown.map(sysCard).join('') || `<div class="cmstart"><p class="hint">No systems yet. Most EOCs start by checking every way they talk: radio, 911, phones, cellular, internet, alerting, amateur radio and satellite.</p><button class="primary" id="bStarter">Add the usual systems</button></div>`;
  $('#checkAll').innerHTML = sys.some(s => s.status !== 'unknown' && isStale(s)) ? '<button class="small" id="bStale" title="Open the first system not checked in the last hour">Next to check</button>' : '';
  $('#sysNames').innerHTML = [...new Set([...sys.map(sysName), ...channels().map(c => c.name)])].map(n => `<option>${esc(n)}</option>`).join('');
  renderPace(sys); renderChans();
  const G = $('#showReturned').checked ? gear() : gear().filter(g => !g.returnedAt);
  $('#gear').innerHTML = G.map(gearCard).join('') || `<p class="hint">${gear().length ? 'Everything handed out has come back.' : 'Nothing handed out. Track each radio, satellite phone or hotspot until it is returned.'}</p>`;
}
function pill(st) { const s = STATUS[st] || STATUS.unknown; return `<span class="ast" style="border-color:${s.color};color:${s.color}">${esc(s.label)}</span>`; }
function sysCard(s) {
  const on = S.open === s.id, k = KINDS[s.kind] || KINDS.other, stale = s.status !== 'unknown' && ageMin(s) > STALE_MIN;
  const hist = (s.history || []).slice().reverse();
  return `<div class="ccard${on ? ' on' : ''}${s.retired ? ' re' : ''}" style="--c:${STATUS[s.status]?.color}" data-open="${s.id}">
    <div class="ch"><span class="an cmi" title="${esc(k.label)}">${k.icon}</span><div class="am"><b>${esc(sysName(s))}</b><span>${esc(k.label)} · <span class="${stale ? 'warnl' : ''}">${esc(ago(s))}</span>${s.status !== 'up' && s.etr ? ` · back ${esc(when(s.etr))}` : ''}${s.ticket ? ` · ticket ${esc(s.ticket)}` : ''}</span>${s.note && !on ? `<span class="cmnote">${esc(s.note)}</span>` : ''}</div>${pill(s.status)}</div>
    ${on ? `<div class="cd">
      ${s.retired ? '' : `<div class="btns cmst">${['up', 'degraded', 'down'].map(x => `<button class="small${s.status === x ? ' on' : ''}" data-st="${x}" style="--c:${STATUS[x].color}">${STATUS[x].label}</button>`).join('')}${s.status !== 'unknown' ? '<button class="small ghost" data-s="checked" title="Checked; nothing changed">Checked, no change</button>' : ''}</div>
      <div class="row cmrow"><label>What is wrong or what you see<input data-sf="note" value="${esc(s.note || '')}" placeholder="North tower site on generator; no service east of FM 148"></label></div>
      <div class="row cmrow two"><label>Provider ticket<input data-sf="ticket" value="${esc(s.ticket || '')}" placeholder="Ticket or case number"></label><label>Restoration expected<input type="datetime-local" data-sf="etr" value="${esc(s.etr ? toLocal(s.etr) : '')}"></label></div>
      ${s.contact || s.link ? `<p class="meta">${s.contact ? `Contact: ${esc(s.contact)}` : ''}${s.contact && s.link ? ' · ' : ''}${s.link ? `<a href="${esc(s.link)}" target="_blank" rel="noopener">Outage page ↗</a>` : ''}</p>` : ''}`}
      ${hist.length ? `<ul class="hist">${hist.slice(0, 8).map(h => `<li>${esc(when(h.at))}: ${esc(STATUS[h.status]?.label || h.status)}${h.note ? `, ${esc(h.note)}` : ''}${h.by ? ` (${esc(h.by)})` : ''}</li>`).join('')}</ul>` : ''}
      <div class="btns">${s.retired ? '<button class="small" data-s="restore">Put back</button>' : '<button class="small" data-s="edit">Edit</button><button class="small ghost" data-s="retire" title="Stop tracking this system">Remove</button>'}</div>
    </div>` : ''}</div>`;
}
const toLocal = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
function renderPace(sys) {
  const P = pace();
  $('#pace').innerHTML = LINKS.map(l => {
    const row = P.find(r => r.link === l.k) || {}, n = paceNow(row, sys), filled = PACE.some(([k]) => row[k]);
    const open = S.paceOpen === l.k;
    const badge = !filled ? '<span class="ast faint">Not planned</span>' : n.skipped.length ? `<span class="ast" style="border-color:${STATUS.down.color};color:${STATUS.down.color}">${n.use ? `Use ${esc(n.use.label)}` : 'All down'}</span>` : n.use?.degraded.length ? `<span class="ast" style="border-color:${STATUS.degraded.color};color:${STATUS.degraded.color}">${esc(n.use.label)} degraded</span>` : `<span class="ast" style="border-color:${STATUS.up.color};color:${STATUS.up.color}">${esc(n.use?.label || 'Primary')}</span>`;
    return `<div class="ccard cmpace${open ? ' on' : ''}" style="--c:${!filled ? '#6b7a8c' : n.skipped.length ? STATUS.down.color : n.use?.degraded.length ? STATUS.degraded.color : STATUS.up.color}" data-pace="${l.k}">
      <div class="ch"><div class="am"><b>${esc(l.t)}</b><span>${filled ? (n.use ? `Now: ${esc(n.use.text)}` : 'Every planned way is down') : 'Tap to set the four ways'}</span></div>${badge}</div>
      ${open ? `<div class="cd">${PACE.map(([k, lab], i) => { const sk = n.skipped.find(x => x.k === k); return `<label class="cmpl${sk ? ' down' : ''}"><span>${lab}${sk ? ` <em class="warnl">down: ${esc(sk.bad.map(sysName).join(', '))}</em>` : ''}</span><input data-pf="${k}" list="sysNames" value="${esc(row[k] || '')}" placeholder="${esc(l.eg[i])}"></label>`; }).join('')}
        <p class="meta">Saved as you type. Tell everyone on this link which way is which.</p></div>` : ''}
    </div>`;
  }).join('');
}
function renderChans() {
  const C = channels();
  $('#chans').innerHTML = C.length ? `<table class="cmch"><thead><tr><th>Channel</th><th>Function</th><th>Assignment</th><th>RX</th></tr></thead><tbody>${C.map(c => `<tr><td>${esc(c.name || '')}</td><td>${esc(c.function || '')}</td><td>${esc(c.assignment || '')}</td><td class="mono">${esc(c.rx || '')}</td></tr>`).join('')}</tbody></table><p class="meta"><a href="${esc($('#lRadio').href)}">Edit on the Radio tab</a>. It prints as the ICS 205.</p>`
    : `<p class="hint">No channels yet. Add them on the <a href="${esc($('#lRadio').href)}">Incident Log's Radio tab</a>; they print as the ICS 205 and appear here.</p>`;
}
function gearCard(g) {
  const on = S.open === g.id, back = !!g.returnedAt;
  return `<div class="ccard${on ? ' on' : ''}${back ? ' re' : ''}" style="--c:${back ? '#6b7a8c' : '#4cc9f0'}" data-open="${g.id}">
    <div class="ch"><span class="an">E${g.n}</span><div class="am"><b>${esc(gName(g))}</b><span>${esc(g.issuedTo || '')}${g.position ? `, ${esc(g.position)}` : ''} · out ${esc(when(g.issuedAt))}${back ? ` · back ${esc(when(g.returnedAt))}` : ''}</span></div><span class="ast">${back ? 'Returned' : 'Out'}</span></div>
    ${on ? `<div class="cd">${g.owner ? `<p class="meta">Belongs to ${esc(g.owner)}</p>` : ''}${g.note ? `<p class="meta">${esc(g.note)}</p>` : ''}
      <div class="btns">${back ? '<button class="small ghost" data-g="reissue">Hand out again</button>' : '<button class="small primary-soft" data-g="return">Returned</button><button class="small" data-g="edit">Edit</button>'}</div></div>` : ''}</div>`;
}
function renderLinks() {
  const own = systems().filter(s => s.link);
  $('#links').innerHTML = `<h3>Outage pages</h3><ul>${OUTAGE_PAGES.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a> <span class="faint">${esc(l.what)}</span></li>`).join('')}${own.map(s => `<li><a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(sysName(s))}</a></li>`).join('')}</ul><p class="meta">Add a provider's outage map to any system with Edit.</p>`;
}
function renderPriority() {
  $('#priority').innerHTML = `<h3>Priority services</h3><ul>${PRIORITY.map(p => `<li><b>${esc(p.name)}:</b> ${esc(p.how)}${p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener">More</a>` : ''}</li>`).join('')}</ul><p class="meta">Enroll before you need them; ask your agency's point of contact.</p>`;
}

// ── internet (IODA) ─────────────────────────────────────────────────────
const NET = { data: {}, ev: [], at: 0, err: '', busy: false };
const watched = () => store.settings().commProviders || ['7018', '11427', '21928', '701'];
const netEnts = () => [{ ...TX, scope: 'statewide' }, ...watched().map(c => PROVIDERS.find(p => p.code === c)).filter(Boolean).map(p => ({ type: 'asn', code: p.code, label: p.label, scope: p.scope }))];
const key = (e) => `${e.type}:${e.code}`;
function spark(r) {
  const pts = (r?.points || []).filter(p => p.v != null); if (pts.length < 2) return '';
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t) => ((t - t0) / (t1 - t0 || 1) * 118 + 1).toFixed(1), y = (v) => (hi === lo ? 11 : 21 - (v - lo) / (hi - lo) * 20).toFixed(1);
  return `<svg class="cmspark" viewBox="0 0 120 22" aria-hidden="true"><polyline points="${pts.map(p => `${x(p.t)},${y(p.v)}`).join(' ')}"/></svg>`;
}
function renderNet() {
  const el = $('#net'); if (!el) return;
  const rows = netEnts().map(e => {
    const d = NET.data[key(e)], lv = d?.err ? 'nodata' : d?.level || 'nodata', L = LEVEL[lv];
    const probe = d?.readings?.find(r => r.source === 'ping-slash24'), bgp = d?.readings?.find(r => r.source === 'bgp');
    const pct = (r) => r?.ratio ? `${Math.round(r.ratio * 100)}%` : '?';
    return `<div class="cmnr" style="--c:${L.color}"><div class="am"><b>${esc(e.label)}</b><span>${esc(e.scope)}${d && !d.err ? ` · routes ${pct(bgp)}, probes ${pct(probe)} of normal` : d?.err ? ` · ${esc(d.err)}` : ' · reading…'}</span></div>${spark(probe || bgp)}<span class="ast" style="border-color:${L.color};color:${L.color}">${esc(L.label)}</span>${lv === 'drop' || lv === 'outage' ? `<button class="small" data-netlog="${esc(key(e))}" title="Put this on the incident log">Log</button>` : ''}</div>`;
  }).join('');
  const ev = NET.ev.slice(0, 4);
  el.innerHTML = `${rows}
    <p class="meta">${NET.at ? `Read ${esc(when(new Date(NET.at).toISOString()))}. ` : ''}<a href="${esc(dashboardUrl(TX))}" target="_blank" rel="noopener">IODA dashboard ↗</a>${NET.err ? ` · <span class="warnl">${esc(NET.err)}</span>` : ''}</p>
    ${ev.length ? `<details class="cmev"><summary>${NET.ev.length} Texas outage event${NET.ev.length === 1 ? '' : 's'} in the last 7 days</summary><ul>${ev.map(x => `<li>${esc(when(new Date(x.from).toISOString()))} to ${esc(when(new Date(x.until).toISOString()))} · ${esc(SIGNALS[x.source]?.label || x.source)}</li>`).join('')}</ul></details>` : ''}
    <details class="cmev"><summary>Providers to watch</summary><div class="cmprov">${PROVIDERS.map(p => `<label class="chk"><input type="checkbox" data-prov="${p.code}"${watched().includes(p.code) ? ' checked' : ''}> ${esc(p.label)} <span class="faint">${esc(p.scope)}</span></label>`).join('')}</div></details>`;
}
async function loadNet() {
  if (NET.busy) return; NET.busy = true;
  const before = Object.fromEntries(Object.entries(NET.data).map(([k, d]) => [k, d.level]));
  await Promise.all(netEnts().map(async e => { try { NET.data[key(e)] = await netSignals(e); } catch (err) { NET.data[key(e)] = { err: err.message === 'Failed to fetch' ? 'IODA not reachable' : err.message }; } }));
  try { NET.ev = await netEvents(TX, 7); NET.err = ''; } catch (err) { NET.err = ''; NET.ev = []; }
  NET.at = Date.now(); NET.busy = false;
  const worse = netEnts().filter(e => { const n = NET.data[key(e)]?.level, b = before[key(e)]; return b && (n === 'drop' || n === 'outage') && (b === 'normal' || (b === 'drop' && n === 'outage')); });
  if (worse.length) { toast(`Internet: ${worse.map(e => `${esc(e.label)} ${LEVEL[NET.data[key(e)].level].label.toLowerCase()}`).join(', ')}. See Internet (live).`, true, 12000); if (!/^\(!\)/.test(document.title)) document.title = `(!) ${document.title}`; }
  if (!S.form && !document.activeElement?.matches('input,textarea,select')) renderNet();
}
$('#bNet').addEventListener('click', loadNet);
document.addEventListener('change', (e) => {
  const c = e.target.dataset?.prov; if (!c) return;
  const w = new Set(watched()); e.target.checked ? w.add(c) : w.delete(c);
  store.saveSettings({ commProviders: PROVIDERS.map(p => p.code).filter(x => w.has(x)) }); renderNet(); loadNet();
});
document.addEventListener('click', (e) => {
  const k = e.target.dataset?.netlog; if (!k || !S.inc || !needMe()) return;
  const ent = netEnts().find(x => key(x) === k), d = NET.data[k]; if (!ent || !d) return;
  const pr = d.readings.find(r => r.source === 'ping-slash24'), bg = d.readings.find(r => r.source === 'bgp');
  log(`Communications: IODA shows an internet ${LEVEL[d.level].label.toLowerCase()} for ${ent.label} (${ent.scope}): routes ${bg?.ratio ? Math.round(bg.ratio * 100) : '?'}%, probes ${pr?.ratio ? Math.round(pr.ratio * 100) : '?'}% of the day before.`);
  toast('Logged.');
});
window.addEventListener('focus', () => { document.title = document.title.replace(/^\(!\) /, ''); });

// ── forms ───────────────────────────────────────────────────────────────
const FORM_ID = { sys: '#fSys', gear: '#fGear' };
function openForm(kind, rec = null) {
  if (!S.inc) return toast('Pick an incident first.', true);
  for (const f of Object.values(FORM_ID)) { $(f).classList.add('hidden'); $(f).innerHTML = ''; }
  S.form = kind; S.edit = rec?.id || null;
  const f = $(FORM_ID[kind]); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  if (kind === 'sys') {
    f.innerHTML = `<h3>${rec ? 'Edit system' : 'New system'}</h3>
      <div class="row"><label>Type<select id="s_kind">${Object.entries(KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'radio') ? ' selected' : ''}>${x.icon} ${x.label}</option>`).join('')}</select></label><label>Name<input id="s_name" value="${v('name')}" placeholder="County P25 system" autocomplete="off"></label></div>
      <p class="meta" id="s_hint">${esc(KINDS[r.kind || 'radio'].hint)}</p>
      <div class="row"><label>Provider or owner<input id="s_prov" value="${v('provider')}" placeholder="Carrier, vendor or agency"></label><label>Area or site<input id="s_area" value="${v('area')}" placeholder="North county, Tower 3"></label></div>
      <div class="row"><label>Who to call about it<input id="s_contact" value="${v('contact')}" placeholder="Carrier government line, radio shop on call"></label><label>Outage page<input id="s_link" type="url" value="${v('link')}" placeholder="https:// the provider's outage map"></label></div>
      ${rec ? '' : `<div class="flbl">Status now</div><div class="btns cmst">${['unknown', 'up', 'degraded', 'down'].map(x => `<button type="button" class="small${x === 'unknown' ? ' on' : ''}" data-nst="${x}" style="--c:${STATUS[x].color}">${STATUS[x].label}</button>`).join('')}</div>`}
      <div class="btns" style="margin-top:8px"><button class="primary" data-save>${rec ? 'Save' : 'Add system'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else {
    f.innerHTML = `<h3>${rec ? `Edit E${r.n}` : 'Hand out equipment'}</h3>
      <div class="row"><label>What<select id="g_kind">${GEAR_KINDS.map(k => `<option${k === r.kind ? ' selected' : ''}>${k}</option>`).join('')}</select></label><label>Radio ID, serial or number<input id="g_ident" value="${v('ident')}" placeholder="Radio 2214, sat phone 8816..."></label></div>
      <div class="row"><label>Handed to<input id="g_to" list="dirNames" value="${v('issuedTo')}" placeholder="Name" autocomplete="off"></label><label>Position or unit<input id="g_pos" value="${v('position')}" placeholder="Shelter manager, Strike Team 2"></label></div>
      <div class="row"><label>Belongs to<input id="g_owner" value="${v('owner')}" placeholder="County radio cache, borrowed from..."></label><label>Notes<input id="g_note" value="${v('note')}" placeholder="With charger and spare battery"></label></div>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Hand out'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  f.querySelector('input,select')?.focus();
}
function closeForm() { if (S.form) { $(FORM_ID[S.form]).classList.add('hidden'); $(FORM_ID[S.form]).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), ex = !!inc()?.exercise;
  if (S.form === 'sys') {
    const link = val('s_link');
    if (link && !/^https?:\/\//i.test(link)) return toast('The outage page should start with https://', true);
    const rec = { kind: val('s_kind'), name: val('s_name') || KINDS[val('s_kind')].label, provider: val('s_prov'), area: val('s_area'), contact: val('s_contact'), link };
    if (S.edit) { store.put('commsys', { id: S.edit, ...rec }); toast('System saved.'); }
    else {
      const st = $('[data-nst].on')?.dataset.nst || 'unknown';
      const s = store.put('commsys', { incidentId: S.inc, n: nextN('commsys'), status: 'unknown', exercise: ex, history: [], ...rec });
      S.open = s.id;
      if (st !== 'unknown') setStatus(s.id, st); else toast(`${esc(sysName(s))} added. Check it and mark its status.`);
    }
  } else {
    const rec = { kind: val('g_kind'), ident: val('g_ident'), issuedTo: val('g_to'), position: val('g_pos'), owner: val('g_owner'), note: val('g_note') };
    if (!rec.issuedTo && !rec.position) return toast('Who is it handed to?', true);
    if (S.edit) { store.put('commgear', { id: S.edit, ...rec }); toast('Saved.'); }
    else { const g = store.put('commgear', { incidentId: S.inc, n: nextN('commgear'), issuedAt: now(), issuedBy: me(), exercise: ex, ...rec }); log(`Communications: ${gName(g)} handed to ${[g.issuedTo, g.position].filter(Boolean).join(', ')}.`, { gearId: g.id }); toast(`E${g.n} handed out and logged.`); }
  }
  closeForm(); render();
}
/** Change a system's status: history, the log, and when the outage started. */
function setStatus(id, st) {
  const s = store.get('commsys', id); if (!s || !needMe()) return;
  const at = now(), changed = s.status !== st;
  const patch = { id, status: st, checkedAt: at, checkedBy: me(), history: [...(s.history || []), { at, status: st, by: me(), note: changed ? s.note || '' : 'checked' }] };
  if (changed) {
    patch.since = st === 'up' ? null : (s.status === 'up' || s.status === 'unknown' || !s.since ? at : s.since);
    if (st === 'up') { patch.etr = null; }
  }
  store.put('commsys', patch);
  if (changed && !(s.status === 'unknown' && st === 'up')) {
    const n = { ...s, ...patch };
    const restored = st === 'up' && s.since ? ` after ${Math.max(1, Math.round((Date.parse(at) - Date.parse(s.since)) / 60000))} min` : '';
    log(`Communications: ${sysName(s)} ${st === 'up' ? `restored${restored}` : STATUS[st].label.toLowerCase()}${st !== 'up' && n.note ? `: ${n.note}` : ''}${st !== 'up' && n.ticket ? `. Ticket ${n.ticket}` : ''}${st !== 'up' && n.etr ? `. Restoration expected ${when(n.etr)}` : ''}.`, { systemId: id });
    toast(`${esc(sysName(s))}: ${STATUS[st].label.toLowerCase()}. Logged.${st === 'down' ? ' Add the ticket and restoration time when you have them.' : ''}`);
  } else if (changed) toast(`${esc(sysName(s))}: up.`);
  else toast('Check recorded.');
  render();
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.open = null; closeForm(); store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); renderIncidents(); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#showRetired').addEventListener('change', render);
$('#showReturned').addEventListener('change', render);
document.addEventListener('click', (e) => {
  if (e.target.id === 'bStarter') {
    if (!needMe()) return;
    const ex = !!inc()?.exercise; let n = nextN('commsys');
    store.putMany('commsys', STARTER.map(x => ({ incidentId: S.inc, n: n++, status: 'unknown', exercise: ex, history: [], ...x })));
    toast(`${STARTER.length} systems added. Check each one, mark its status, and remove any you do not use.`); render(); return;
  }
  if (e.target.id === 'bStale') { const s = systems().find(x => x.status !== 'unknown' && isStale(x)); if (s) { S.open = s.id; render(); document.querySelector(`[data-open="${s.id}"]`)?.scrollIntoView({ block: 'center' }); } return; }
  const nst = e.target.closest('[data-nst]'); if (nst) { $$('[data-nst]').forEach(b => b.classList.toggle('on', b === nst)); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const pc = e.target.closest('[data-pace]');
  if (pc && !e.target.closest('.cd')) { S.paceOpen = S.paceOpen === pc.dataset.pace ? null : pc.dataset.pace; render(); return; }
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const st = e.target.closest('[data-st]')?.dataset.st; if (st) return setStatus(id, st);
  const sa = e.target.dataset.s, ga = e.target.dataset.g;
  if (sa) {
    const s = store.get('commsys', id); if (!s) return;
    if (sa === 'edit') return openForm('sys', s);
    if (sa === 'checked') return setStatus(id, s.status);
    if (!needMe()) return;
    if (sa === 'retire') { store.put('commsys', { id, retired: true }); S.open = null; toast(`${esc(sysName(s))} removed from the board. "Show removed" brings it back.`); }
    if (sa === 'restore') store.put('commsys', { id, retired: false });
    render();
  } else if (ga) {
    const g = store.get('commgear', id); if (!g) return;
    if (ga === 'edit') return openForm('gear', g);
    if (!needMe()) return;
    if (ga === 'return') { store.put('commgear', { id, returnedAt: now(), returnedTo: me() }); log(`Communications: ${gName(g)} returned by ${g.issuedTo || g.position}.`, { gearId: id }); }
    if (ga === 'reissue') { closeForm(); openForm('gear', null); $('#g_kind').value = g.kind; $('#g_ident').value = g.ident || ''; $('#g_owner').value = g.owner || ''; return; }
    render();
  }
});
document.addEventListener('change', (e) => {
  const sf = e.target.dataset.sf;
  if (sf && S.open) {
    let v = e.target.value.trim();
    if (sf === 'etr') v = v ? new Date(v).toISOString() : null;
    store.put('commsys', { id: S.open, [sf]: v });
    const s = store.get('commsys', S.open);
    if (sf === 'etr' && v && s?.status !== 'up') log(`Communications: ${sysName(s)} restoration expected ${when(v)}${s.ticket ? ` (ticket ${s.ticket})` : ''}.`, { systemId: s.id });
    return;
  }
  if (e.target.matches('#s_kind')) $('#s_hint').textContent = KINDS[e.target.value]?.hint || '';
});
document.addEventListener('input', (e) => {
  const pf = e.target.dataset.pf; if (!pf || !S.paceOpen) return;
  const row = pace().find(r => r.link === S.paceOpen);
  store.put('commpace', row ? { id: row.id, [pf]: e.target.value } : { incidentId: S.inc, link: S.paceOpen, exercise: !!inc()?.exercise, [pf]: e.target.value });
});
document.addEventListener('focusout', (e) => { if (e.target.dataset?.pf && !e.relatedTarget?.dataset?.pf) setTimeout(() => { if (!document.activeElement?.dataset?.pf) render(); }, 0); });

$('#bStatus').addEventListener('click', () => {
  if (!S.inc) return;
  const box = $('#statusBox');
  if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), systems: systems(), pace: pace(), gear: gear() });
  box.innerHTML = `<h3>Communications status</h3><textarea id="stTxt" rows="${Math.min(18, txt.split('\n').length + 1)}">${esc(txt)}</textarea>
    <div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog" title="Put this summary on the incident log as a report">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: who(), esf: 2, exercise: !!inc()?.exercise }); toast('Communications status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
$('#bCsvS').addEventListener('click', () => {
  if (!S.inc) return;
  const rows = [['System', 'Type', 'Provider', 'Area', 'Status', 'Since', 'Last checked', 'Checked by', 'Ticket', 'Restoration expected', 'Contact', 'Note', 'Removed', 'Exercise', 'History']];
  for (const s of systems(true).sort((a, b) => a.n - b.n)) rows.push([s.name, KINDS[s.kind]?.label, s.provider, s.area, STATUS[s.status]?.label, s.since || '', s.checkedAt || '', s.checkedBy || '', s.ticket, s.etr || '', s.contact, s.note, s.retired ? 'yes' : '', s.exercise ? 'yes' : '', (s.history || []).map(h => `${h.at} ${h.status}${h.by ? ` (${h.by})` : ''}`).join('; ')]);
  download(`${fileBase()}_comms_systems.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
});
$('#bCsvG').addEventListener('click', () => {
  if (!S.inc) return;
  const rows = [['No.', 'Item', 'ID or serial', 'Handed to', 'Position or unit', 'Belongs to', 'Out', 'Handed out by', 'Returned', 'Returned to', 'Notes', 'Exercise']];
  for (const g of gear().sort((a, b) => a.n - b.n)) rows.push([`E${g.n}`, g.kind, g.ident, g.issuedTo, g.position, g.owner, g.issuedAt, g.issuedBy, g.returnedAt || '', g.returnedTo || '', g.note, g.exercise ? 'yes' : '']);
  download(`${fileBase()}_comms_equipment.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
});
for (const c of ['commsys', 'commgear', 'commpace', 'channels', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form && !document.activeElement?.dataset?.pf && !document.activeElement?.dataset?.sf) render(); });
setInterval(() => { if (!S.form && !document.activeElement?.matches('input,textarea,select')) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
renderIncidents(); render(); loadNet();
setInterval(loadNet, 5 * 60000);
