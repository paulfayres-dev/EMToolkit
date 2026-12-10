// Partner View: what the EOC publishes to partner organizations (hospitals,
// school districts, utilities, nonprofits) and the requests partners send
// back. Stored on the shared server. A member with the partner role sees only
// the posts and their own requests; the database rules keep every other record
// of the agency from them. Admins and editors publish and answer.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { when } from './when.js';
import { buildStyle } from './mapview.js';
import { currentUser } from './messaging.js';
import { currentPeriodOf } from './periods.js';
import { closuresOf } from './closures.js';
import { loadFacilities } from './facilities.js';
import { saveRequest, rrNo } from './requests.js';
import { REQ_STATUS, POINT_KINDS, viewOf, pointsFrom, prefillPost, cleanLinks, postProblem, requestProblem, toLocalRequest, requestRows, csv } from './partnerlib.js';

mountShell({ module: 'partner' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, posts: [], reqs: [], tab: 'posts', sel: null, form: null, edit: null, pts: [], busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const view = () => viewOf(S.cur?.role);
const staff = () => view() === 'staff';
const mineId = () => S.cur?.agency_id;
const EX = '<span class="cltag ex">EX</span>';
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const stamp = () => new Date().toISOString();
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) return renderWho();
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list, { partnerOk: true });
    if (!S.cur) return renderWho();
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [posts, reqs] = await Promise.all([
      C.select('partner_posts', x => live(x).order('created_at', { ascending: false }).limit(50)),
      C.select('partner_requests', x => live(x).order('created_at', { ascending: false }).limit(500)),
    ]);
    Object.assign(S, { posts, reqs });
    if (!S.posts.some(p => p.id === S.sel)) S.sel = S.posts[0]?.id || null;
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. This page needs the connection.</p>`; hideTabs(); return; }
  render();
}
function renderNote() {
  $('#note').innerHTML = staff()
    ? '<b>Shared server.</b> <span>What you publish here is seen by <b>every partner and member</b> of your agency. Partners see these posts and their own requests, and nothing else of the agency. Read each post before it goes out: no names of residents, patients, callers or staff.</span>'
    : '<b>Shared server.</b> <span>You see what the EOC publishes to its partners, and the requests your account has sent. Requests go to the EOC; they are not orders until the EOC accepts them.</span>';
}
function renderWho() {
  renderNote();
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use Partner View. Partner organizations get access when an admin of the county agency gives their account the Partner role.</p></div>'; hideTabs(); return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask the EOC to add you as a partner.</p></div>`; hideTabs(); return; }
  const act = S.list.filter(m => m.status === 'active');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
  $('#tbReqs').firstChild.textContent = staff() ? 'Requests from partners ' : 'Requests ';
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); }
function render() { renderWho(); if (!S.cur) return; setTab(S.tab); renderPosts(); renderReqs(); }

// ── posts ──────────────────────────────────────────────────────────────
function renderPosts() {
  $('#tnPosts').textContent = S.posts.length ? `(${S.posts.length})` : '';
  $('#postBtns').innerHTML = staff() ? '<button class="small primary" data-add="post">+ Publish to partners</button>' : '';
  $('#posts').innerHTML = S.posts.map(p => { const on = S.sel === p.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${p.exercise ? '#c77dff' : '#4ea8ff'}" data-open="${p.id}"><div class="ch"><div class="am"><b>${p.exercise ? EX : ''}${esc(p.title)}</b><span>${esc(when(p.updated_at))}${(p.points || []).length ? ` · ${p.points.length} on the map` : ''}${(p.links || []).length ? ` · ${p.links.length} link${p.links.length > 1 ? 's' : ''}` : ''}</span></div></div>
      ${on ? `<div class="cd">${p.body ? `<div class="pvbody">${esc(p.body)}</div>` : ''}${(p.links || []).length ? `<ul class="pvlinks">${p.links.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a></li>`).join('')}</ul>` : ''}
        ${(p.points || []).length ? `<ul class="pvpts">${p.points.map(x => `<li><i style="background:${(POINT_KINDS[x.kind] || POINT_KINDS.other).color}"></i>${esc(x.label)}</li>`).join('')}</ul>` : ''}
        ${staff() ? `<div class="btns"><button class="small" data-pedit="${p.id}">Edit</button><button class="small ghost danger" data-pdel="${p.id}">Withdraw</button></div>` : `<div class="btns"><button class="small" data-askfor="${p.id}">Send a request about this</button></div>`}</div>` : ''}</div>`; }).join('') || `<p class="hint">${staff() ? 'Nothing published yet. Publish a short update for partners: what is happening, what is closed, where shelters and PODs are.' : 'The EOC has not published anything to partners yet.'}</p>`;
  drawMap();
}
const MAP = { map: null, markers: [] };
function drawMap() {
  const p = S.posts.find(x => x.id === S.sel), pts = (p?.points || []).filter(x => Number.isFinite(+x.lat) && Number.isFinite(+x.lon));
  const box = $('#pvmap');
  if (!pts.length || typeof maplibregl === 'undefined') { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (!MAP.map) { try { MAP.map = new maplibregl.Map({ container: 'pvmap', style: buildStyle('dark'), center: [-96.3, 32.6], zoom: 9, attributionControl: { compact: true } }); MAP.map.addControl(new maplibregl.NavigationControl(), 'top-right'); } catch { box.classList.add('hidden'); return; } }
  MAP.markers.forEach(m => m.remove()); MAP.markers = [];
  const b = new maplibregl.LngLatBounds();
  for (const x of pts) {
    const el = document.createElement('div'); el.className = 'pvpin'; el.style.setProperty('--c', (POINT_KINDS[x.kind] || POINT_KINDS.other).color); el.title = x.label;
    MAP.markers.push(new maplibregl.Marker({ element: el }).setLngLat([+x.lon, +x.lat]).setPopup(new maplibregl.Popup({ offset: 12 }).setText(x.label)).addTo(MAP.map)); b.extend([+x.lon, +x.lat]);
  }
  MAP.map.resize(); MAP.map.fitBounds(b, { padding: 50, maxZoom: 13, duration: 0 });
}
function openPost(p = null) {
  closeForm(); S.form = 'post'; S.edit = p?.id || null;
  const I = incs(), incId = p?.incident || store.settings().lastIncident || I[0]?.id || '';
  $('#f-main').innerHTML = `<h3>${p ? 'Edit post' : 'Publish to partners'}</h3>
    <div class="row" style="grid-template-columns:1.4fr auto"><label>Incident on this device<select id="po_inc"><option value="">None</option>${I.map(i => `<option value="${i.id}"${i.id === incId ? ' selected' : ''}>${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}</option>`).join('')}</select></label><label style="align-self:end"><button type="button" class="small" id="bFill">Fill from the situation report</button></label></div>
    <label>Title<input id="po_title" value="${esc(p?.title || '')}" placeholder="December Flood, Operational Period 2"></label>
    <label>What partners should know<textarea id="po_body" rows="8" placeholder="What is happening, what is closed, what the EOC needs from partners.">${esc(p?.body || '')}</textarea></label>
    <p class="hint">Read it before publishing. Every partner sees it. Leave out names of residents, patients, callers and staff, and anything not yet released to the public.</p>
    <details class="rdpick" open><summary>Map points <span class="meta" id="po_ptn"></span></summary><div id="po_pts" class="qualpick"></div><p class="hint">From this device: open road closures on the incident, open PODs, cooling, warming and vaccination sites, and facilities marked as shelters. STEER registrants and other facilities are never offered.</p></details>
    <label>Links, one per line as label | address<textarea id="po_links" rows="3" placeholder="NWS Fort Worth | https://www.weather.gov/fwd/">${esc((p?.links || []).map(l => `${l.label} | ${l.url}`).join('\n'))}</textarea></label>
    <label class="clcheck"><input type="checkbox" id="po_ex"${p?.exercise ? ' checked' : ''}> Exercise: tag it EX for partners</label>
    <div class="btns"><button class="primary" data-save>${p ? 'Save' : 'Publish'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  S.pts = (p?.points || []).map(x => ({ ...x, on: true }));
  if (!p) { const i = store.get('incidents', incId); $('#po_ex').checked = !!i?.exercise; }
  offerPoints(); $('#f-main').classList.remove('hidden'); $('#f-main').scrollIntoView({ block: 'nearest' }); $('#po_title').focus();
}
function offerPoints() {
  const incId = $('#po_inc')?.value, have = new Set(S.pts.map(x => x.src || `${x.lat},${x.lon}`));
  const fresh = incId ? pointsFrom({ closures: closuresOf(incId), phactions: store.list('phactions', a => a.incidentId === incId), facilities: loadFacilities() }) : pointsFrom({ facilities: loadFacilities() });
  for (const x of fresh) if (!have.has(x.src)) S.pts.push({ ...x, on: false });
  $('#po_pts').innerHTML = S.pts.map((x, i) => `<label><input type="checkbox" data-pt="${i}"${x.on ? ' checked' : ''}><i class="pvdot" style="background:${(POINT_KINDS[x.kind] || POINT_KINDS.other).color}"></i>${esc(x.label)}</label>`).join('') || '<p class="meta">No places with a map location on this device for this incident.</p>';
  $('#po_ptn').textContent = S.pts.length ? `${S.pts.filter(x => x.on).length} of ${S.pts.length} chosen` : '';
}
function fillFromSitrep() {
  const incId = $('#po_inc').value; if (!incId) return toast('Pick the incident first.', true);
  const incident = store.get('incidents', incId), period = currentPeriodOf(incId);
  const sitrep = store.list('sitreps', r => r.incidentId === incId).sort((a, b) => (b.n || 0) - (a.n || 0) || b.updatedAt.localeCompare(a.updatedAt))[0] || null;
  const P = prefillPost({ incident, sitrep, period, closures: closuresOf(incId), phactions: store.list('phactions', a => a.incidentId === incId) });
  if (($('#po_body').value.trim() || $('#po_title').value.trim()) && !confirm('Replace the title and text with the situation report?')) return;
  $('#po_title').value = P.title; $('#po_body').value = P.body; $('#po_ex').checked = P.exercise;
  toast(sitrep || period?.situation ? 'Filled. Read it before publishing.' : 'No situation report summary yet; filled the objectives and counts.');
}
function readPost() {
  const links = cleanLinks($('#po_links').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const i = l.lastIndexOf('|'); return i < 0 ? { label: '', url: l } : { label: l.slice(0, i).trim(), url: l.slice(i + 1).trim() }; }));
  return { title: $('#po_title').value.trim(), body: $('#po_body').value.trim(), incident: $('#po_inc').value || '', exercise: $('#po_ex').checked, points: S.pts.filter(x => x.on).map(({ lat, lon, kind, label, src }) => ({ lat, lon, kind, label, src })), links };
}

// ── requests ───────────────────────────────────────────────────────────
function renderReqs() {
  const st = staff(), show = $('#rShow').value, mine = S.reqs.filter(r => r.created_by === S.user?.id);
  const L = (st ? S.reqs : view() === 'viewer' ? S.reqs : mine).filter(r => !show || r.status === show);
  const nNew = S.reqs.filter(r => r.status === 'new').length;
  $('#tnReqs').textContent = st ? (nNew ? `(${nNew} new)` : '') : (mine.length ? `(${mine.length})` : '');
  $('#reqBtns').innerHTML = `${!st ? '<button class="small primary" data-add="req">+ Send a request</button>' : ''}<button class="small" data-csv="reqs">CSV</button>`;
  $('#copyInc').innerHTML = st ? `<label>Copy into incident<select id="cpInc">${incs().map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}</option>`).join('') || '<option value="">No incidents on this device</option>'}</select></label>` : '';
  $('#reqs').innerHTML = L.map(r => { const s = REQ_STATUS[r.status] || REQ_STATUS.new;
    return `<div class="ccard" style="--c:${s.color}"><div class="ch"><div class="am"><b>${r.exercise ? EX : ''}${esc(r.what)}${r.qty ? ` · ${esc(r.qty)}` : ''}</b><span>${esc(r.from_org)} · sent ${esc(when(r.created_at))}${r.needed_by ? ` · needed by ${esc(when(r.needed_by))}` : ''}${r.deliver_to ? ` · to ${esc(r.deliver_to)}` : ''}</span></div>${pill(s.color, s.label)}</div>
      <div class="cd">${r.contact ? `<p class="meta">Contact: ${esc(r.contact)}</p>` : ''}${r.reply ? `<p class="pvreply"><b>EOC:</b> ${esc(r.reply)}</p>` : ''}
        ${st ? `<div class="row pvans" style="grid-template-columns:1fr auto"><input id="rp-${r.id}" placeholder="Reply to the partner" value=""><span class="btns">${['accepted', 'declined', 'filled'].filter(k => k !== r.status).map(k => `<button class="small${k === 'accepted' ? ' primary' : ''}" data-rset="${r.id}" data-st="${k}">${REQ_STATUS[k].label === 'Accepted' ? 'Accept' : REQ_STATUS[k].label === 'Declined' ? 'Decline' : 'Mark filled'}</button>`).join('')}<button class="small" data-rcopy="${r.id}">Copy to Resource Requests</button></span></div>` : ''}</div></div>`; }).join('') || `<p class="hint">${st ? 'No requests from partners.' : 'You have not sent any requests.'}</p>`;
}
function openReq(postId = '') {
  closeForm(); S.form = 'req'; S.ctx = { postId };
  const p = S.posts.find(x => x.id === postId), last = (() => { try { return JSON.parse(localStorage.getItem('emt:pvFrom') || '{}'); } catch { return {}; } })();
  $('#f-main').innerHTML = `<h3>Send a request to the EOC</h3>${p ? `<p class="meta">About: ${esc(p.title)}</p>` : ''}
    <div class="row" style="grid-template-columns:1.2fr 2fr 1fr"><label>Your organization<input id="rq_org" value="${esc(last.org || '')}" placeholder="County Hospital"></label><label>What you need<input id="rq_what" placeholder="Generator, 100 kW, with fuel"></label><label>How many<input id="rq_qty" placeholder="1"></label></div>
    <div class="row" style="grid-template-columns:1fr 1.4fr 1.4fr"><label>Needed by<input id="rq_need" type="datetime-local"></label><label>Deliver to<input id="rq_to" placeholder="Loading dock, 1000 Main St"></label><label>Contact (desk or role, phone)<input id="rq_contact" value="${esc(last.contact || '')}" placeholder="Facilities desk, 972-555-0100"></label></div>
    <label class="clcheck"><input type="checkbox" id="rq_ex"${p?.exercise ? ' checked' : ''}> This is for an exercise</label>
    <p class="hint">The EOC sees this and answers here. Do not include patient, student or resident names.</p>
    <div class="btns"><button class="primary" data-save>Send</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-main').classList.remove('hidden'); $('#f-main').scrollIntoView({ block: 'nearest' }); $('#rq_what').focus();
}
async function copyToLocal(id) {
  const r = S.reqs.find(x => x.id === id), incId = $('#cpInc')?.value;
  if (!incId) return toast('There is no incident on this device to copy it into. Start one on the Incident Log.', true);
  const me = currentUser(); if (!me) return toast('Type your name in "You are" on any incident page first, so the request is credited to you.', true, 7000);
  const inc = store.get('incidents', incId);
  if (!!inc?.exercise !== !!r.exercise && !confirm(r.exercise ? 'This partner request is marked as an exercise, but the incident is real. Copy it anyway?' : 'This partner request is real, but the incident is an exercise. Copy it anyway?')) return;
  let rr; try { rr = saveRequest(toLocalRequest(r, incId), { by: me }); } catch (e) { return toast(e.message, true); }
  await run(() => C.update('partner_requests', { id }, { status: r.status === 'new' ? 'accepted' : r.status, reply: r.reply || `Received. The EOC is working on it (${rrNo(rr)}).` }), `Copied as ${rrNo(rr)} on ${inc?.name || 'the incident'}.`, true);
}

// ── forms ──────────────────────────────────────────────────────────────
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; S.edit = null; S.ctx = null; }
function saveForm() {
  if (S.form === 'post') {
    let rec; try { rec = readPost(); } catch (e) { return toast(e.message, true); }
    const err = postProblem(rec); if (err) return toast(err, true);
    if (!S.edit && !confirm(`Publish "${rec.title}" to every partner of ${S.cur.agency.name}?`)) return;
    return run(async () => { const x = S.edit ? await C.update('partner_posts', { id: S.edit }, rec) : await C.insert('partner_posts', { agency_id: mineId(), ...rec }); S.sel = x.id; }, S.edit ? 'Saved.' : 'Published to partners.');
  }
  if (S.form === 'req') {
    const need = $('#rq_need').value;
    const rec = { from_org: $('#rq_org').value.trim(), what: $('#rq_what').value.trim(), qty: $('#rq_qty').value.trim(), needed_by: need ? new Date(need).toISOString() : null, deliver_to: $('#rq_to').value.trim(), contact: $('#rq_contact').value.trim(), exercise: $('#rq_ex').checked, post_id: S.ctx?.postId || null };
    const err = requestProblem(rec); if (err) return toast(err, true);
    try { localStorage.setItem('emt:pvFrom', JSON.stringify({ org: rec.from_org, contact: rec.contact })); } catch { /* none */ }
    S.tab = 'reqs';
    return run(() => C.insert('partner_requests', { agency_id: mineId(), ...rec }), 'Sent to the EOC.');
  }
}

// ── events ─────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); if (t === 'posts' && MAP.map) setTimeout(() => MAP.map.resize(), 50); }
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) { closeForm(); return setTab(tb.dataset.tab); }
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'post' ? openPost() : openReq();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  if (t.id === 'bFill') return fillFromSitrep();
  if (t.closest('[data-csv]')) { const vis = staff() || view() === 'viewer' ? S.reqs : S.reqs.filter(r => r.created_by === S.user?.id); return download(`${(S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_')}_partner_requests.csv`, csv(requestRows(vis))); }
  if (d.pedit) return openPost(S.posts.find(p => p.id === d.pedit));
  if (d.pdel) { if (!confirm('Withdraw this post? Partners will no longer see it.')) return; return run(() => C.update('partner_posts', { id: d.pdel }, { deleted_at: stamp() }), 'Withdrawn.', true); }
  if (d.askfor) { setTab('reqs'); return openReq(d.askfor); }
  if (d.rset) { const reply = $(`#rp-${d.rset}`)?.value.trim(); const r = S.reqs.find(x => x.id === d.rset); return run(() => C.update('partner_requests', { id: d.rset }, { status: d.st, ...(reply ? { reply } : {}) }), `${REQ_STATUS[d.st].label}.`, true).then(() => void r); }
  if (d.rcopy) return copyToLocal(d.rcopy);
  if (t.closest('select, input, a, button, textarea, label, .cd')) return;
  const card = t.closest('[data-open]'); if (card) { S.sel = S.sel === card.dataset.open ? null : card.dataset.open; renderPosts(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (t.id === 'rShow') return renderReqs();
  if (t.id === 'po_inc') { S.pts = S.pts.filter(x => x.on); offerPoints(); const i = store.get('incidents', t.value); if (!S.edit) $('#po_ex').checked = !!i?.exercise; return; }
  if (t.dataset.pt != null) { S.pts[+t.dataset.pt].on = t.checked; $('#po_ptn').textContent = `${S.pts.filter(x => x.on).length} of ${S.pts.length} chosen`; }
});
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
void localInput;
load();
