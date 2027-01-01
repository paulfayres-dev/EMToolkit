// Public Damage Reports: the agency's public damage form (link, QR code,
// flyer, open and close) and the staff inbox of what residents sent. Reports
// are on the shared server; Send to Field makes an unverified public report in
// this browser's Field collection so it shows on the Field map.
/* global maplibregl, qrcode */
import * as store from './store.js';
import * as R from './rolelib.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { buildStyle } from './mapview.js';
import { geocode } from './weather.js';
import { addPhoto } from './photos.js';
import {
  DAMAGE_IDS, DAMAGE_STAFF, DAMAGE_COLOR, KIND_STAFF, STATUS_STAFF, STATUS_COLOR, TENURE_STAFF, INSURED_STAFF, T as WORDS, LIMITS,
  makeToken, reportLink, toFieldReport, incidentsFor, csv, tally, filterRows, settingsRow,
} from './intakelib.js';

mountShell({ module: 'intake' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, intake: null, rows: [], sel: null, extra: new Map(), busy: false, known: null, lastAt: null, editSet: false, send: null };
const LIST_COLS = 'id,agency_id,ref,address,lat,lon,located,damage,kind,tenure,primary_res,insured,water_in,describe,incident_name,exercise,status,review_note,field_ref,created_at,updated_at,deleted_at';
const INTAKE_COLS = 'agency_id,token,open,title,message,incident_name,exercise,closes_at,per_hour,updated_at';
const POLL_MS = 30000;

function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const role = () => S.cur?.role || '';
const isAdmin = () => role() === 'admin';
const canEdit = () => R.canEdit(S.cur, 'incidents');
const aid = () => S.cur?.agency_id;
const EX = '<span class="intag ex" title="Exercise: not a real report">EX</span>';
const pill = (c, l) => `<span class="inpill" style="--c:${c}">${esc(l)}</span>`;
const fmt = (iso) => { if (!iso) return ''; const d = new Date(iso); const today = d.toDateString() === new Date().toDateString(); return d.toLocaleString('en-US', today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const fmtFull = (iso) => iso ? new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '';
const localInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const link = () => S.intake ? reportLink(location.href, S.intake.token) : '';
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); }

// Column grants hide the salt and sender hash, so name the columns; select('*') would be refused.
async function q(build) { const { data, error } = await build(C.db()); if (error) throw new Error(error.message || String(error)); return data; }
const getIntake = () => q(db => db.from('public_intake').select(INTAKE_COLS).eq('agency_id', aid()).maybeSingle());
const getRows = () => q(db => db.from('public_reports').select(LIST_COLS).eq('agency_id', aid()).is('deleted_at', null).order('created_at', { ascending: false }).limit(1000));
async function patchReport(id, row) {
  const d = await q(db => db.from('public_reports').update(row).eq('id', id).select(LIST_COLS));
  if (!d?.length) throw new Error('Not saved: you may not have permission to change this.');
  const i = S.rows.findIndex(r => r.id === id); if (i >= 0) S.rows[i] = d[0];
  return d[0];
}
async function patchIntake(row) {
  const d = await q(db => db.from('public_intake').update(row).eq('agency_id', aid()).select(INTAKE_COLS));
  if (!d?.length) throw new Error('Not saved: only admins can change the public form.');
  S.intake = d[0]; return d[0];
}

$('#note').innerHTML = '<b>Shared server.</b> <span>Reports from residents are stored on the shared server and seen only by signed-in members of your agency. Callback numbers and photos show only when you open a report.</span>';
$('#retention').textContent = 'Reports stay on your agency\'s server until an admin removes them. Removing hides a report from everyone in your agency.';

// ── load ─────────────────────────────────────────────────────────────────
async function load({ quiet = false } = {}) {
  try {
    S.user = await C.user();
    if (!S.user) return renderWho();
    if (!S.cur || !quiet) { S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list); }
    if (!S.cur || S.cur.role === 'partner') return renderWho();
    const [intake, rows] = await Promise.all([getIntake(), getRows()]);
    S.intake = intake || null;
    const fresh = S.known ? rows.filter(r => !S.known.has(r.id)) : [];
    S.known = new Set(rows.map(r => r.id));
    S.rows = rows; S.lastAt = new Date();
    if (fresh.length) toast(`${fresh.length} new report${fresh.length > 1 ? 's' : ''} came in.`);
  } catch (e) {
    if (quiet) { $('#lastAt').textContent = `Could not refresh: ${e.message}`; return; }
    $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. This page needs the connection; nothing here is kept offline.</p>`; hideAll(); return;
  }
  render(quiet);
}
function hideAll() { $('#setup').classList.add('hidden'); $('#inbox').classList.add('hidden'); }
function renderWho() {
  hideAll();
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>You are signed out. Sign in on the <a href="agencies.html">Agencies</a> page to see public damage reports.</p></div>'; return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`; return; }
  if (S.cur.role === 'partner') { $('#who').innerHTML = '<div class="clsec"><p>Partner accounts do not see public damage reports. Use the <a href="partner.html">Partner View</a>.</p></div>'; return; }
  const act = S.list.filter(m => m.status === 'active' && m.role !== 'partner');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === aid() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(R.roleLabel(S.cur))} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
}
function render(quiet) {
  renderWho();
  if (!S.cur || S.cur.role === 'partner') return;
  if (!(quiet && S.editSet)) renderSetup();
  // Keep a note being typed, and its focus, through the 30-second refresh.
  const n = $('#d_note'), typed = n ? { v: n.value, f: document.activeElement === n, dup: $('#d_dup')?.value } : null;
  renderInbox();
  if (typed && $('#d_note')) { $('#d_note').value = typed.v; if ($('#d_dup')) $('#d_dup').value = typed.dup || ''; if (typed.f) $('#d_note').focus(); }
}

// ── public form settings ─────────────────────────────────────────────────
function qrSvg(text, cell = 6) { if (!globalThis.qrcode) return '<p class="hint">The QR code library did not load.</p>'; const c = qrcode(0, 'M'); c.addData(text); c.make(); return c.createSvgTag(cell, 4); }
function isOpenNow(i) { return !!i?.open && (!i.closes_at || Date.parse(i.closes_at) > Date.now()); }
function renderSetup() {
  const box = $('#setup'); box.classList.remove('hidden');
  const i = S.intake;
  if (!i) {
    box.innerHTML = `<h2 id="setupH">Public damage form</h2>
      <p>Your agency has not set up a public damage form yet. It gives residents a link and QR code to report damage to homes and businesses, without signing in.</p>
      ${isAdmin() ? '<button class="primary" id="bCreate">Set up the public form</button><p class="hint">It starts closed. You choose when to open it.</p>' : '<p class="hint">An admin of your agency can set it up here.</p>'}`;
    return;
  }
  const open = isOpenNow(i), url = link();
  const state = open ? `<span class="inopen on">Open: taking reports</span>` : `<span class="inopen">Closed${i.open && i.closes_at ? ' (closing time passed)' : ''}</span>`;
  box.innerHTML = `<h2 id="setupH">Public damage form ${i.exercise ? EX : ''} ${state}
      <span class="btns">${isAdmin() ? `<button class="small ${open ? '' : 'primary'}" id="bToggle">${open ? 'Close the form' : 'Open the form'}</button>` : ''}</span></h2>
    ${i.exercise ? '<p class="inexnote">Exercise mode: the form shows an EXERCISE banner and every report is marked EX.</p>' : ''}
    <div class="inlink">
      <label>Public link<input type="text" id="pubLink" readonly value="${esc(url)}"></label>
      <div class="btns"><button class="small" id="bCopy">Copy</button><button class="small" id="bQR">QR code</button><button class="small" id="bFlyer">Print flyer</button><a class="btnlink" href="${esc(url)}" target="_blank" rel="noopener">Open the form</a></div>
    </div>
    <p class="hint">${esc(i.title)}${i.incident_name ? ` · Incident: ${esc(i.incident_name)}` : ''}${i.closes_at ? ` · Closes ${esc(fmtFull(i.closes_at))}` : ''} · Up to ${i.per_hour} reports an hour</p>
    ${isAdmin() ? `<details id="setDet"${S.editSet ? ' open' : ''}><summary>Change the form</summary>${settingsForm(i)}</details>` : '<p class="hint">Only admins can change the form or make a new link.</p>'}`;
}
function settingsForm(i) {
  return `<form id="setForm" class="insetform">
    <label class="clcheck"><input type="checkbox" id="s_open"${i.open ? ' checked' : ''}> Open: taking reports</label>
    <label>Title residents see<input type="text" id="s_title" maxlength="${LIMITS.title}" value="${esc(i.title)}"></label>
    <label>Message for residents (optional)<textarea id="s_msg" rows="3" maxlength="${LIMITS.message}" placeholder="For example: which storm, what areas, and when teams will be out">${esc(i.message)}</textarea></label>
    <label>Incident name<input type="text" id="s_inc" maxlength="${LIMITS.incident}" value="${esc(i.incident_name)}"></label>
    <div class="inrow">
      <label>Closes at (optional)<input type="datetime-local" id="s_close" value="${esc(localInput(i.closes_at))}"></label>
      <label>Most reports per hour, whole form<input type="number" id="s_per" min="${LIMITS.perHourMin}" max="${LIMITS.perHourMax}" step="10" value="${i.per_hour}"></label>
    </div>
    <label class="clcheck"><input type="checkbox" id="s_ex"${i.exercise ? ' checked' : ''}> Exercise: the form shows an EXERCISE banner and reports are marked EX</label>
    <p class="hint">Phone numbers and other details you put in the message are shown to anyone with the link.</p>
    <div class="btns"><button type="submit" class="primary small">Save</button><button type="button" class="small ghost danger" id="bRotate" title="Make a new link. The old link and printed QR codes stop working.">New link</button></div>
  </form>`;
}
async function createIntake() {
  if (!isAdmin() || S.busy) return;
  S.busy = true;
  try {
    const row = { agency_id: aid(), token: makeToken(), open: false, title: 'Report damage to your home or business', message: '', incident_name: '', exercise: false, per_hour: 300 };
    const d = await q(db => db.from('public_intake').insert(row).select(INTAKE_COLS));
    S.intake = d[0]; S.editSet = true; toast('Public form set up. It is closed until you open it.');
    renderSetup();
  } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; }
}
async function saveSettings(e) {
  e.preventDefault();
  const { row, error } = settingsRow({ open: $('#s_open').checked, title: $('#s_title').value, message: $('#s_msg').value, incident_name: $('#s_inc').value, exercise: $('#s_ex').checked, closes_at: $('#s_close').value, per_hour: $('#s_per').value });
  if (error) { toast(error, true); return; }
  if (row.open && row.closes_at && Date.parse(row.closes_at) <= Date.now()) { toast('The closing time has passed. Clear it or set a later time to open the form.', true, 8000); return; }
  if (row.exercise !== !!S.intake.exercise && !confirm(row.exercise ? 'Turn on exercise mode? New reports will be marked EX and the form will say EXERCISE.' : 'Turn off exercise mode? New reports will be treated as real.')) return;
  await busy(async () => { await patchIntake(row); S.editSet = false; toast(row.open ? 'Saved. The form is open.' : 'Saved. The form is closed.'); renderSetup(); });
}
async function toggleOpen() {
  const open = isOpenNow(S.intake);
  if (open && !confirm('Close the public form? Residents will see that it is not taking reports.')) return;
  if (!open && S.intake.exercise === false && !confirm('Open the public form? Anyone with the link can send reports.')) return;
  const row = { open: !open }; if (!open && S.intake.closes_at && Date.parse(S.intake.closes_at) <= Date.now()) row.closes_at = null;
  await busy(async () => { await patchIntake(row); toast(row.open ? 'The form is open.' : 'The form is closed.'); renderSetup(); });
}
async function rotate() {
  if (!confirm('Make a new link? The old link and any printed QR codes or flyers stop working right away.')) return;
  await busy(async () => { await patchIntake({ token: makeToken() }); toast('New link made. Share the new link or QR code.'); renderSetup(); });
}
async function busy(fn) { if (S.busy) return; S.busy = true; try { await fn(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }
function showQR() {
  const url = link();
  $('#qrbox').innerHTML = `<div class="inqrcard">${S.intake.exercise ? EX : ''}<h2>${esc(S.intake.title)}</h2><p class="meta">${esc(S.cur.agency.name)}</p>
    <div class="inqr">${qrSvg(url)}</div><p class="inqrurl">${esc(url)}</p>
    <div class="btns"><button class="small" id="bCopy2">Copy link</button><button class="small" id="bFlyer2">Print flyer</button><button class="small primary" id="bQRx">Close</button></div></div>`;
  $('#qrbox').classList.remove('hidden'); $('#bQRx').focus();
}
function flyer() {
  const i = S.intake, url = link(), en = WORDS.en, es = WORDS.es;
  const w = window.open('', '_blank');
  if (!w) { toast('The browser blocked the flyer window. Allow pop-ups for this site and try again.', true, 8000); return; }
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(i.title)}</title><style>
    body{font:16pt/1.35 Arial,sans-serif;color:#000;margin:0;padding:24px;text-align:center}
    h1{font-size:30pt;margin:8px 0}.ag{font-size:16pt;font-weight:bold}.qr{width:330px;margin:16px auto}.qr svg{width:100%;height:auto}
    .url{font:11pt monospace;word-break:break-all}.safe{border:3px solid #000;padding:10px;font-weight:bold;font-size:18pt;margin:16px 0}
    .es{margin-top:14px;font-size:14pt}.small{font-size:11pt}.ex{border:4px dashed #000;padding:8px;font-weight:bold;font-size:20pt;letter-spacing:.1em}
    .np{margin:12px}@media print{.np{display:none}}</style></head><body>
    <div class="np"><button onclick="print()">Print</button></div>
    ${i.exercise ? `<div class="ex">EXERCISE ONLY. NOT A REAL EVENT.</div>` : ''}
    <p class="ag">${esc(S.cur.agency.name)}</p>
    <h1>${esc(i.title)}</h1>
    ${i.incident_name ? `<p>${esc(i.incident_name)}</p>` : ''}
    <p>Scan with your phone camera to tell us about damage to a home or business. Do not give your name.</p>
    <div class="qr">${qrSvg(url, 8)}</div>
    <p class="url">${esc(url)}</p>
    <div class="safe">${esc(en.safety)}</div>
    <p class="es" lang="es">Escanee con la cámara de su teléfono para reportar daños a una casa o negocio. El formulario está en inglés y español.<br><b>${esc(es.safety)}</b></p>
    <p class="small">This form does not apply for FEMA help. To apply for FEMA help, go to DisasterAssistance.gov.</p>
    </body></html>`);
  w.document.close();
}

// ── inbox ────────────────────────────────────────────────────────────────
function renderInbox() {
  $('#inbox').classList.remove('hidden');
  const T = tally(S.rows);
  $('#newN').textContent = `${T.new} new`; $('#newN').classList.toggle('hidden', !T.new);
  $('#inBtns').innerHTML = `<button class="small" id="bCsv" title="Downloads the reports shown, without callback numbers or photos">CSV</button>${isAdmin() ? '<button class="small ghost" id="bCsvCb" title="Admins only. Includes callback numbers, which are private. No photos.">Export with callback numbers</button>' : ''}<button class="small ghost" id="bRef">Refresh</button>`;
  const fd = $('#fDm').value;
  $('#fDm').innerHTML = `<option value="">All</option>${DAMAGE_IDS.map(d => `<option value="${d}"${d === fd ? ' selected' : ''}>${esc(DAMAGE_STAFF[d])}${T.byDamage[d] ? ` (${T.byDamage[d]})` : ''}</option>`).join('')}`;
  $('#lastAt').textContent = S.lastAt ? `Checked ${S.lastAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. Checks again every 30 seconds.` : '';
  const L = shown();
  $('#inlist').innerHTML = L.length ? L.map(r => `<button type="button" role="listitem" class="inrowb${r.id === S.sel ? ' on' : ''}" data-open="${r.id}" style="--dc:${DAMAGE_COLOR[r.damage] || '#8b9bb0'}">
      <span class="inr1"><b class="inref">${esc(r.ref)}</b>${r.exercise ? EX : ''}${pill(DAMAGE_COLOR[r.damage], DAMAGE_STAFF[r.damage] || r.damage)}<span class="meta">${esc(KIND_STAFF[r.kind] || r.kind)}</span><span class="intime">${esc(fmt(r.created_at))}</span></span>
      <span class="inr2"><span class="inaddr">${esc(r.address || (r.lat != null ? 'Location shared, no address' : 'No address'))}</span>${pill(STATUS_COLOR[r.status], STATUS_STAFF[r.status] || r.status)}</span>
    </button>`).join('') : `<p class="hint">${S.rows.length ? 'No reports match these filters.' : S.intake ? 'No reports yet.' : 'No reports. Set up the public form to start taking reports.'}</p>`;
  renderDetail();
  refreshMap();
}
const shown = () => filterRows(S.rows, { status: $('#fSt').value, damage: $('#fDm').value, q: $('#fQ').value });

async function openRow(id) {
  S.sel = id;
  $$('#inlist [data-open]').forEach(b => b.classList.toggle('on', b.dataset.open === id));
  renderDetail();
  selectOnMap();
  if (matchMedia('(max-width: 900px)').matches) $('#detail').scrollIntoView({ block: 'start' });
  if (!S.extra.has(id)) {
    try { const d = await q(db => db.from('public_reports').select('id,photo,callback').eq('id', id).maybeSingle()); S.extra.set(id, d || { photo: '', callback: '' }); }
    catch (e) { S.extra.set(id, { error: e.message }); }
    if (S.sel === id) renderDetail();
  }
}
function fact(k, v) { return v === '' || v == null ? '' : `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`; }
function renderDetail() {
  const box = $('#detail'), r = S.rows.find(x => x.id === S.sel);
  if (!r) { box.innerHTML = '<p class="hint indempty">Pick a report to see everything the resident sent, including the photo and callback number.</p>'; return; }
  const x = S.extra.get(r.id), en = WORDS.en.dmg[r.damage];
  const fieldRec = r.field_ref ? store.get('reports', r.field_ref) : null;
  const cb = x?.callback ? `<a href="tel:${esc(x.callback.replace(/[^\d+]/g, ''))}">${esc(x.callback)}</a> <span class="hint">Call only about this report.</span>` : x ? '<span class="hint">None given</span>' : '<span class="hint">Loading...</span>';
  const ed = canEdit();
  const others = S.rows.filter(o => o.id !== r.id).slice(0, 300);
  box.innerHTML = `<div class="indh"><h3>${esc(r.ref)} ${r.exercise ? EX : ''}</h3>${pill(STATUS_COLOR[r.status], STATUS_STAFF[r.status] || r.status)}<button class="small ghost" data-close aria-label="Close the report">Close</button></div>
    ${r.exercise ? '<p class="inexnote">Exercise report. Not a real event.</p>' : ''}
    <p class="meta">Received ${esc(fmtFull(r.created_at))}${r.incident_name ? ` · ${esc(r.incident_name)}` : ''}</p>
    <dl class="infacts">
      ${fact('Damage', `${pill(DAMAGE_COLOR[r.damage], DAMAGE_STAFF[r.damage] || r.damage)} <span class="hint">Resident picked: "${esc(en?.[0] || r.damage)}"</span>`)}
      ${fact('Property', esc(KIND_STAFF[r.kind] || r.kind))}
      ${fact('Own or rent', esc(TENURE_STAFF[r.tenure ?? ''] || r.tenure))}
      ${fact('Main home', r.primary_res === true ? 'Yes' : r.primary_res === false ? 'No' : 'Not said')}
      ${fact('Insurance', esc(INSURED_STAFF[r.insured ?? ''] || r.insured))}
      ${fact('Water inside', r.water_in != null ? `${esc(r.water_in)} in` : '')}
      ${fact('Address', esc(r.address) || '<span class="hint">None given</span>')}
      ${fact('Location', r.lat != null ? `${(+r.lat).toFixed(5)}, ${(+r.lon).toFixed(5)} <span class="hint">${r.located === 'device' ? 'from the resident\'s phone' : ''}</span> <a href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lon}#map=17/${r.lat}/${r.lon}" target="_blank" rel="noopener">Map</a>` : '<span class="hint">Not shared</span>')}
      ${fact('Callback', cb)}
    </dl>
    ${r.describe ? `<div class="indesc">${esc(r.describe)}</div>` : '<p class="hint">No description.</p>'}
    ${x?.error ? `<p class="cloff">Could not load the photo and callback: ${esc(x.error)}</p>` : x?.photo ? `<a class="inphoto" href="${esc(x.photo)}" target="_blank" rel="noopener" title="Open full size"><img src="${esc(x.photo)}" alt="Photo the resident sent with report ${esc(r.ref)}"></a>` : x ? '<p class="hint">No photo.</p>' : ''}
    ${r.review_note ? `<p class="innote"><b>Note:</b> ${esc(r.review_note)}</p>` : ''}
    ${r.status === 'sent' ? `<p class="hint">${fieldRec ? `Sent to Field as #${esc(fieldRec.seq)} in ${esc(store.get('incidents', fieldRec.incidentId)?.name || 'an incident')}. <a href="field.html?incident=${encodeURIComponent(fieldRec.incidentId || '')}">Open Field</a>` : 'Sent to Field from another device (Field reports are kept in the browser that made them).'}</p>` : ''}
    ${ed ? `<div class="inacts">
      <label>Note<textarea id="d_note" rows="2" maxlength="1000" placeholder="What you checked, who you told">${esc(r.review_note)}</textarea></label>
      <div class="btns">
        ${r.status !== 'reviewed' ? '<button class="small primary-soft" data-act="reviewed">Mark reviewed</button>' : ''}
        ${r.status !== 'sent' ? `<button class="small primary" data-act="send">Send to Field</button>` : '<button class="small" data-act="send">Send to Field again</button>'}
        <button class="small" data-act="note">Save note</button>
        ${r.status !== 'new' ? '<button class="small ghost" data-act="new">Back to new</button>' : ''}
      </div>
      <div class="indup"><label>Duplicate of<select id="d_dup"><option value="">Pick the report it repeats</option>${others.map(o => `<option value="${esc(o.ref)}">${esc(o.ref)} · ${esc(o.address || 'no address')} · ${esc(fmt(o.created_at))}</option>`).join('')}</select></label><button class="small" data-act="duplicate">Mark duplicate</button></div>
      <div class="btns"><button class="small ghost danger" data-act="rejected">Reject</button>${isAdmin() ? '<button class="small ghost danger" data-act="remove">Remove</button>' : ''}</div>
    </div>` : '<p class="hint">Viewers can read reports. Editors and admins review them.</p>'}`;
}
async function act(a) {
  const r = S.rows.find(x => x.id === S.sel); if (!r) return;
  const note = ($('#d_note')?.value || '').trim().slice(0, 1000);
  if (a === 'send') return openSend(r);
  if (a === 'duplicate') {
    const of = $('#d_dup').value; if (!of) { toast('Pick which report this one repeats.', true); return; }
    const n = `Duplicate of ${of}.${note && !note.startsWith(`Duplicate of ${of}`) ? ` ${note.replace(/^Duplicate of \w+\.\s*/, '')}` : ''}`.slice(0, 1000);
    return busy(async () => { await patchReport(r.id, { status: 'duplicate', review_note: n }); toast(`${r.ref} marked a duplicate of ${of}.`); renderInbox(); });
  }
  if (a === 'rejected') {
    if (!note) { toast('Write a note saying why before you reject a report.', true); $('#d_note')?.focus(); return; }
    return busy(async () => { await patchReport(r.id, { status: 'rejected', review_note: note }); toast(`${r.ref} rejected.`); renderInbox(); });
  }
  if (a === 'remove') {
    if (!confirm(`Remove report ${r.ref}? It is hidden from everyone in your agency. This page cannot bring it back.`)) return;
    return busy(async () => { await patchReport(r.id, { deleted_at: new Date().toISOString() }); S.rows = S.rows.filter(x => x.id !== r.id); S.sel = null; toast(`${r.ref} removed.`); renderInbox(); });
  }
  if (a === 'note') return busy(async () => { await patchReport(r.id, { review_note: note }); toast('Note saved.'); renderDetail(); });
  if (a === 'reviewed' || a === 'new') return busy(async () => { await patchReport(r.id, { status: a, review_note: note }); toast(`${r.ref} marked ${a === 'new' ? 'new' : 'reviewed'}.`); renderInbox(); });
}

// ── Send to Field ────────────────────────────────────────────────────────
function openSend(r) {
  const incs = incidentsFor(r, store.list('incidents'));
  const defName = r.incident_name || (r.exercise ? 'Public damage reports (exercise)' : 'Public damage reports');
  S.send = { id: r.id, loc: r.lat != null ? { lat: +r.lat, lon: +r.lon, how: r.located === 'device' ? 'from the resident\'s phone' : 'given' } : null, looked: null };
  const x = S.extra.get(r.id);
  $('#sendbox').innerHTML = `<div class="incard">
    <h2 id="sendH">Send ${esc(r.ref)} to Field ${r.exercise ? EX : ''}</h2>
    <p class="hint">Makes an unverified public damage report on the Field map in this browser. The callback number stays here; the Field report says it is on file.</p>
    ${r.exercise ? '<p class="inexnote">Exercise report: it can only go to an exercise incident.</p>' : ''}
    <label>Field incident<select id="s_incSel">${incs.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('')}<option value="_new">New ${r.exercise ? 'exercise ' : ''}incident...</option></select></label>
    <label id="s_newWrap" class="${incs.length ? 'hidden' : ''}">New incident name<input type="text" id="s_newName" maxlength="120" value="${esc(defName)}"></label>
    <div id="s_loc"></div>
    ${x?.photo ? '<label class="clcheck"><input type="checkbox" id="s_photo" checked> Copy the photo to the Field report (kept in this browser)</label>' : ''}
    <div class="btns"><button class="primary" id="s_go">Send to Field</button><button class="ghost" id="s_cancel">Cancel</button></div>
  </div>`;
  if (!incs.length) $('#s_incSel').value = '_new';
  renderSendLoc(r);
  $('#sendbox').classList.remove('hidden');
  $('#s_incSel').focus();
}
function renderSendLoc(r) {
  const s = S.send, box = $('#s_loc');
  if (s.loc) { box.innerHTML = `<p class="hint">Location: ${s.loc.lat.toFixed(5)}, ${s.loc.lon.toFixed(5)} (${esc(s.loc.how)}).</p>`; return; }
  box.innerHTML = `<p class="cloff">No map location. Look up the address so the report shows on the Field map, or send it without one (it will be in the Field log but not on the map).</p>
    ${r.address ? `<div class="btns"><button class="small" id="s_look">Look up "${esc(r.address.slice(0, 60))}"</button></div>` : ''}
    <div id="s_res"></div>`;
}
async function lookUp(r) {
  const res = $('#s_res'); res.textContent = 'Looking up the address...';
  try {
    const g = (await geocode(r.address)).slice(0, 4);
    if (!g.length) { res.innerHTML = '<p class="hint">No match. You can send it without a location and place it on the Field map later.</p>'; return; }
    S.send.found = g;
    res.innerHTML = `<p class="hint">Pick the match (from OpenStreetMap):</p>${g.map((x, i) => `<label class="clcheck"><input type="radio" name="s_g" value="${i}"${i ? '' : ' checked'}> ${esc(x.label)}</label>`).join('')}`;
  } catch (e) { res.innerHTML = `<p class="cloff">Address lookup failed: ${esc(e.message)}</p>`; }
}
async function dataUrlToPhoto(u) {
  const blob = await (await fetch(u)).blob();
  let w = 0, h = 0; try { const b = await createImageBitmap(blob); w = b.width; h = b.height; b.close?.(); } catch { /* size unknown */ }
  return { blob, w, h };
}
async function doSend() {
  const r = S.rows.find(x => x.id === S.send?.id); if (!r || S.busy) return;
  const sel = $('#s_incSel').value;
  let loc = S.send.loc;
  if (!loc && S.send.found) { const k = +($('input[name="s_g"]:checked')?.value ?? -1); if (k >= 0) loc = { lat: S.send.found[k].lat, lon: S.send.found[k].lon, looked: true }; }
  if (!loc && !confirm('Send without a map location? It will be in the Field log but not on the map until someone places it.')) return;
  S.busy = true; $('#s_go').disabled = true;
  try {
    let inc;
    if (sel === '_new') {
      const name = ($('#s_newName').value || '').trim() || 'Public damage reports';
      inc = store.put('incidents', { name, type: 'Other', status: 'active', county: '', state: '', office: '', exercise: !!r.exercise, notes: 'Started from Public Damage Reports.', startedAt: new Date().toISOString(), nextSeq: 1 });
    } else inc = store.get('incidents', sel);
    if (!inc) throw new Error('That incident is not in this browser any more.');
    if (!!inc.exercise !== !!r.exercise) throw new Error(r.exercise ? 'Exercise reports can only go to an exercise incident.' : 'Real reports cannot go to an exercise incident.');
    // Do not make a second Field report for the same public report in the same incident.
    let rec = store.list('reports', x => x.intakeRef === r.ref && x.incidentId === inc.id)[0];
    if (!rec) {
      const maxSeen = store.list('reports', x => x.incidentId === inc.id).reduce((m, x) => Math.max(m, x.seq || 0), 0);
      const seq = Math.max(inc.nextSeq || 1, maxSeen + 1);
      store.put('incidents', { id: inc.id, nextSeq: seq + 1 });
      const f = toFieldReport(r, { incidentId: inc.id, seq, ...(loc?.looked ? { lat: loc.lat, lon: loc.lon } : {}), enteredBy: `Public form (sent by ${S.user?.email || 'staff'})` });
      rec = store.put('reports', f);
      const x = S.extra.get(r.id);
      if (x?.photo && $('#s_photo')?.checked) {
        try { await addPhoto(rec.id, await dataUrlToPhoto(x.photo), { incidentId: inc.id }); } catch (e) { toast(`Field report saved, but the photo was not: ${e.message}`, true, 8000); }
      }
    }
    const note = [r.review_note, `Sent to Field: ${inc.name} #${rec.seq}.`].filter(Boolean).join(' ').slice(0, 1000);
    try { await patchReport(r.id, { status: 'sent', field_ref: rec.id, review_note: note }); }
    catch (e) { toast(`Field report #${rec.seq} saved in this browser, but the inbox was not updated: ${e.message}`, true, 10000); closeSend(); renderInbox(); return; }
    toast(`Sent to Field as #${rec.seq} in ${inc.name}.`);
    closeSend(); renderInbox();
  } catch (e) { toast(e.message, true, 8000); if ($('#s_go')) $('#s_go').disabled = false; }
  finally { S.busy = false; }
}
function closeSend() { $('#sendbox').classList.add('hidden'); $('#sendbox').innerHTML = ''; S.send = null; }

// ── map ──────────────────────────────────────────────────────────────────
const M = { map: null, ready: false, fitted: false, failed: false };
function geo() {
  return { type: 'FeatureCollection', features: shown().filter(r => r.lat != null && r.lon != null).map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+r.lon, +r.lat] },
    properties: { id: r.id, ref: r.ref, color: DAMAGE_COLOR[r.damage] || '#8b9bb0', ex: !!r.exercise, sel: r.id === S.sel } })) };
}
function refreshMap() {
  const g = geo();
  $('#mapNote').textContent = `${g.features.length} of ${shown().length} shown reports have a location.${S.rows.some(r => r.exercise) ? ' Yellow rings are exercise reports.' : ''}`;
  if (M.failed || !globalThis.maplibregl) { $('#inmap').classList.add('hidden'); return; }
  if (!M.map) {
    try {
      M.map = new maplibregl.Map({ container: 'inmap', style: buildStyle('dark'), center: [-97.1, 32.7], zoom: 8, attributionControl: { compact: true } });
      M.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      M.map.on('load', () => {
        M.map.addSource('pr', { type: 'geojson', data: geo() });
        M.map.addLayer({ id: 'pr-ex', type: 'circle', source: 'pr', filter: ['==', ['get', 'ex'], true], paint: { 'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffd60a', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.9 } });
        M.map.addLayer({ id: 'pr-pt', type: 'circle', source: 'pr', paint: { 'circle-radius': ['case', ['get', 'sel'], 10, 7], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'sel'], '#ffffff', '#04070b'], 'circle-stroke-width': ['case', ['get', 'sel'], 3, 1.5] } });
        M.map.addLayer({ id: 'pr-ref', type: 'symbol', source: 'pr', minzoom: 12, layout: { 'text-field': ['get', 'ref'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#e6edf5', 'text-halo-color': '#04070b', 'text-halo-width': 1.5 } });
        M.map.on('click', 'pr-pt', (e) => { const id = e.features?.[0]?.properties?.id; if (id) openRow(id); });
        M.map.on('mouseenter', 'pr-pt', () => { M.map.getCanvas().style.cursor = 'pointer'; });
        M.map.on('mouseleave', 'pr-pt', () => { M.map.getCanvas().style.cursor = ''; });
        M.ready = true; refreshMap();
      });
      M.map.on('error', () => { /* tiles may fail offline; points still draw */ });
    } catch { M.failed = true; $('#inmap').classList.add('hidden'); return; }
  }
  if (!M.ready) return;
  M.map.getSource('pr')?.setData(g);
  if (!M.fitted && g.features.length) {
    M.fitted = true;
    const b = new maplibregl.LngLatBounds(); g.features.forEach(f => b.extend(f.geometry.coordinates));
    M.map.fitBounds(b, { padding: 50, maxZoom: 14, duration: 0 });
  }
}
function selectOnMap() {
  if (!M.ready) return;
  M.map.getSource('pr')?.setData(geo());
  const r = S.rows.find(x => x.id === S.sel);
  if (r?.lat != null) M.map.easeTo({ center: [+r.lon, +r.lat], zoom: Math.max(M.map.getZoom(), 13), duration: 400 });
}

// ── events ───────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-open]'); if (!t) return;
  const id = t.id;
  if (t.dataset.open) return openRow(t.dataset.open);
  if (t.dataset.act) return act(t.dataset.act);
  if (t.hasAttribute('data-close')) { S.sel = null; renderInbox(); return; }
  if (id === 'bReload' || id === 'bRef') return load();
  if (id === 'bCreate') return createIntake();
  if (id === 'bToggle') return toggleOpen();
  if (id === 'bRotate') return rotate();
  if (id === 'bCopy' || id === 'bCopy2') { try { await navigator.clipboard.writeText(link()); toast('Link copied.'); } catch { $('#pubLink')?.select(); toast('Select the link and copy it.', true); } return; }
  if (id === 'bQR') return showQR();
  if (id === 'bFlyer' || id === 'bFlyer2') return flyer();
  if (id === 'bQRx') { $('#qrbox').classList.add('hidden'); return; }
  if (id === 'bCsv') { const L = shown(); download(`public-reports-${new Date().toISOString().slice(0, 10)}.csv`, csv(L)); toast(`${L.length} report${L.length === 1 ? '' : 's'} exported, without callback numbers or photos.`); return; }
  if (id === 'bCsvCb') {
    if (!isAdmin()) return;
    if (!confirm('Export with callback numbers? The file holds private phone numbers. Keep it secure and delete it when you are done.')) return;
    const L = shown(); download(`public-reports-with-callbacks-${new Date().toISOString().slice(0, 10)}.csv`, await withCallbacks(L)); return;
  }
  if (id === 's_cancel') return closeSend();
  if (id === 's_go') return doSend();
  if (id === 's_look') { const r = S.rows.find(x => x.id === S.send?.id); if (r) lookUp(r); return; }
});
async function withCallbacks(L) {
  const ids = L.map(r => r.id), cb = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const d = await q(db => db.from('public_reports').select('id,callback').in('id', ids.slice(i, i + 200)));
    d.forEach(x => cb.set(x.id, x.callback));
  }
  return csv(L.map(r => ({ ...r, callback: cb.get(r.id) || '' })), { withCallback: true });
}
document.addEventListener('submit', (e) => { if (e.target.id === 'setForm') saveSettings(e); });
document.addEventListener('toggle', (e) => { if (e.target.id === 'setDet') S.editSet = e.target.open; }, true);
document.addEventListener('change', (e) => {
  if (e.target.id === 'curAg') { C.setAgency(e.target.value); S.cur = S.list.find(m => m.agency_id === e.target.value); S.sel = null; S.known = null; S.extra.clear(); M.fitted = false; load({ quiet: true }); }
  if (e.target.id === 'fSt' || e.target.id === 'fDm') renderInbox();
  if (e.target.id === 's_incSel') $('#s_newWrap').classList.toggle('hidden', e.target.value !== '_new');
});
$('#fQ').addEventListener('input', () => { clearTimeout($('#fQ').t); $('#fQ').t = setTimeout(renderInbox, 200); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#sendbox').classList.contains('hidden')) closeSend();
  else if (!$('#qrbox').classList.contains('hidden')) $('#qrbox').classList.add('hidden');
});
$('#qrbox').addEventListener('click', (e) => { if (e.target.id === 'qrbox') $('#qrbox').classList.add('hidden'); });
$('#sendbox').addEventListener('click', (e) => { if (e.target.id === 'sendbox') closeSend(); });
store.on('reports', () => { if (S.sel) renderDetail(); });

C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') { S.cur = null; S.known = null; load(); } });
setInterval(() => { if (!document.hidden && S.cur && !S.busy && $('#sendbox').classList.contains('hidden')) load({ quiet: true }); }, POLL_MS);
load();
