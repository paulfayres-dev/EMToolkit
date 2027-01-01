// Briefings page: compose briefings from templates for distribution lists,
// the daily Fire Weather Analysis, significant wildland fires, and the
// bilingual burn ban flyer. The rules live in brieflib.js; this is the page.
// The Toolkit never sends email: it builds an .eml file the user opens and
// sends in their own email program.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf, sendMessage } from './messaging.js';
import { agency } from './agency.js';
import { encode as qrEncode } from './qr.js';
import * as L from './brieflib.js';

mountShell({ module: 'briefings' });

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const now = () => new Date().toISOString();
const today = () => L.localYmd(Date.now());
const me = () => currentUser() || '';
const uid = () => store.uuid();
const nowText = () => new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function toast(msg, err, ms = 6000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const fail = (e) => { console.warn(e); toast(e?.message || String(e), true, 9000); };
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the record shows who prepared it.', true); $('#me').focus(); return false; };

// Libraries that belong to other pages are loaded on demand and checked export by export.
const lazy = (p) => { let x; return () => (x ||= import(p).catch((e) => { console.warn(p, e); return {}; })); };
const firewxlib = lazy('./firewxlib.js'), firewxfeeds = lazy('./firewxfeeds.js'), nfdrsLib = lazy('./nfdrsfeeds.js'), txLib = lazy('./txcounties.js'), watchLib = lazy('./watcharea.js'), photosLib = lazy('./photos.js'), richtext = lazy('./richtext.js'), cloudLib = lazy('./cloud.js');
const fnOf = (m, k) => (typeof m?.[k] === 'function' ? m[k] : null);

// ── state and settings ─────────────────────────────────────────────────
const S = {
  tab: 'compose', inc: '',
  c: { tplId: '', values: {}, manual: {}, picked: null, mode: 'each', overrides: {}, files: [], attOff: {}, session: null, fwaId: '', editing: {} },
  fwa: null, fires: { year: String(new Date().getFullYear()), edit: null }, fd: null, fdTried: {},
  tplEdit: null, listEdit: null, bulletins: null,
};
const BS = () => L.withDefaults(store.settings().briefings || {});
const saveBS = (patch) => store.saveSettings({ briefings: { ...(store.settings().briefings || {}), ...patch } });
const incOf = (id) => (id ? store.get('incidents', id) : null);
const curInc = () => (S.inc ? incOf(S.inc) : null);
const ex = () => { const i = curInc(); return i ? !!i.exercise : !!store.settings().briefingsExercise; };
const templates = () => store.list('brieftemplates').sort((a, b) => (L.isShipped(b) - L.isShipped(a)) || String(a.title).localeCompare(String(b.title)));
const lists = () => store.list('brieflists').sort((a, b) => String(a.name).localeCompare(String(b.name)));
const analyses = () => store.list('fwanalyses');
const sigfires = () => store.list('sigfires');

function seed() {
  const raw = new Map(store.list('brieftemplates').map(t => [t.id, t]));
  const up = L.SHIPPED.filter(t => !raw.has(t.id) || (raw.get(t.id).version || 0) < t.version);
  if (up.length) store.putMany('brieftemplates', up.map(t => JSON.parse(JSON.stringify(t))));
  if (!store.settings().briefListsSeeded) {
    if (!store.list('brieflists').length) store.putMany('brieflists', L.DEFAULT_LISTS.map(l => ({ ...l, entries: [] })));
    store.saveSettings({ briefListsSeeded: true });
  }
}

function logEntry(text, { esf = 4, extra = {} } = {}) {
  const inc = curInc();
  store.put('log', { incidentId: inc ? inc.id : null, kind: 'action', text, at: now(), from: me(), fromPosition: positionOf(me(), inc ? inc.id : null) || '', key: false, auto: true, esf, exercise: ex(), ...extra });
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}
const safeName = (s) => String(s || 'file').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'file';
const dataUrlBytes = (u) => { const m = String(u || '').match(/^data:[^;,]+;base64,(.*)$/); if (!m) return null; const b = atob(m[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const blobBytes = async (b) => new Uint8Array(await b.arrayBuffer());

// ── top bar ────────────────────────────────────────────────────────────
function renderTop() {
  const list = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  $('#inc').innerHTML = `<option value="">Day to day (no incident)</option>${list.map(i => `<option value="${esc(i.id)}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('')}`;
  if (S.inc && !list.some(i => i.id === S.inc)) S.inc = '';
  $('#inc').value = S.inc;
  if (document.activeElement !== $('#me')) $('#me').value = me();
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  const inc = curInc();
  $('#exDay').checked = ex(); $('#exDay').disabled = !!inc;
  $('#exWrap').title = inc ? 'Set by the incident' : 'Marks briefings made with no incident as exercise';
  $('#exNote').innerHTML = ex() ? '<div class="brnote ex">EXERCISE. Everything prepared here carries EXERCISE in the subject and at the top and bottom of the message.</div>' : '';
}

// ── auto-filled values ─────────────────────────────────────────────────
function latestAnalysis() {
  const id = S.c.fwaId; const pick = id ? store.get('fwanalyses', id) : null;
  if (pick) return pick;
  return analyses().filter(a => !!a.exercise === ex() || !a.exercise).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}
const levelText = (n) => { const l = L.levelN(n); return l ? `Level ${l.n}: ${l.name}` : ''; };
function autoValue(from, { email = false } = {}) {
  const s = store.settings(), b = BS(), a = latestAnalysis(), fa = a ? `Fire Weather Analysis ${L.longDate(a.date)}` : '';
  const at = (x) => (x ? new Date(x).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  switch (from) {
    case 'today': return { value: today(), source: 'Today' };
    case 'agency.county': { const c = agency().county || s.wildland?.county || ''; return c ? { value: String(c).replace(/\s+county$/i, ''), source: 'Agency settings' } : null; }
    case 'burnban.start': return s.burnBan?.active && s.burnBan.ordered ? { value: s.burnBan.ordered, source: 'Burn ban (Declarations or Firefighting)', at: at(s.burnBan.setAt) } : null;
    case 'kbdi.avg': if (a && a.fuel?.kbdiAvg !== '' && a.fuel?.kbdiAvg != null) return { value: a.fuel.kbdiAvg, source: fa, at: at(a.updatedAt) };
      return s.fireDanger?.kbdi ? { value: s.fireDanger.kbdi, source: 'Firefighting fire danger', at: at(s.fireDanger.setAt) } : null;
    case 'kbdi.max': return a && a.fuel?.kbdiMax !== '' && a.fuel?.kbdiMax != null ? { value: a.fuel.kbdiMax, source: fa, at: at(a.updatedAt) } : null;
    case 'fwa.ercPct': return a && a.fuel?.ercPct !== '' && a.fuel?.ercPct != null ? { value: a.fuel.ercPct, source: fa, at: at(a.updatedAt) } : null;
    case 'fwa.level': if (a?.nfdrs) return { value: levelText(a.nfdrs), source: fa, at: at(a.updatedAt) };
      { const n = nfdrsFromSettings(today()); return n ? { value: levelText(n.n), source: n.source } : null; }
    case 'plan.category': return a?.response?.category ? { value: a.response.category, source: fa, at: at(a.updatedAt) } : null;
    case 'plan.actions': return a?.response?.actions?.length ? { value: a.response.actions, source: fa, at: at(a.updatedAt) } : null;
    case 'fwa.dayDate': return a ? { value: L.dayDate(a.date), source: fa } : null;
    case 'fwa.html': return a ? { value: fwaBody(a, { email }).html, source: fa, at: at(a.updatedAt) } : null;
    default: if (/^settings\./.test(from)) { const k = from.slice(9), v = b[k]; return v ? { value: v, source: 'Briefings settings on this device' } : null; }
  }
  return null;
}
function nfdrsFromSettings(date) {
  const s = store.settings();
  if (s.wildland?.nfdrs?.date === date && Number.isInteger(s.wildland.nfdrs.i)) return { n: s.wildland.nfdrs.i + 1, source: 'Wildland Fire page (set today)' };
  const keys = ['low', 'moderate', 'high', 'veryhigh', 'extreme'], k = keys.indexOf(s.fireDanger?.rating);
  if (k >= 0 && String(s.fireDanger?.date || s.fireDanger?.setAt || '').slice(0, 10) === date) return { n: k + 1, source: 'Firefighting fire danger (set today)' };
  return null;
}
/** Values for a template: what the user typed, else auto, else the default. */
function valuesFor(t, { email = false } = {}) {
  const v = { __manual: { ...S.c.manual } }, meta = {};
  for (const p of t.placeholders || []) {
    if (S.c.manual[p.key]) { v[p.key] = S.c.values[p.key]; meta[p.key] = { typed: true }; continue; }
    const a = p.from ? autoValue(p.from, { email }) : null;
    if (a && a.value !== '' && a.value != null) { v[p.key] = a.value; meta[p.key] = { auto: true, source: a.source, at: a.at }; continue; }
    if (p.default != null) { v[p.key] = p.default; meta[p.key] = { def: true }; }
  }
  return { values: L.resolveValues(t, v), meta };
}

// ── Fire Weather Analysis body (shared by compose and the FWA tab) ──────
const photoCache = new Map(); // sigfire id -> {url, bytes}
async function loadPhotos(fires) {
  const P = await photosLib(); const listPhotos = fnOf(P, 'listPhotos'); if (!listPhotos) return;
  for (const f of fires) {
    if (photoCache.has(f.id)) continue;
    try { const ph = (await listPhotos(`sigfire:${f.id}`))[0]; photoCache.set(f.id, ph ? { url: URL.createObjectURL(ph.blob), bytes: await blobBytes(ph.blob), id: ph.id } : null); } catch { photoCache.set(f.id, null); }
  }
}
function firesOf(a) {
  const all = sigfires();
  if (Array.isArray(a.sigfireIds)) return a.sigfireIds.map(id => all.find(f => f.id === id)).filter(Boolean).sort((x, y) => String(x.start).localeCompare(String(y.start)));
  return L.defaultFires(all, a.date, !!a.exercise);
}
function fwaBody(a, { email = false } = {}) {
  const s = BS(), fires = firesOf(a), trend = L.kbdiTrend(a.date, a.fuel?.kbdiAvg, analyses());
  const photos = {}, inline = [];
  for (const f of fires) { const p = photoCache.get(f.id); if (!p) continue; if (email) { const cid = `photo-${f.id}@emt`; photos[f.id] = `cid:${cid}`; inline.push({ cid, name: `${safeName(f.name)}.jpg`, type: 'image/jpeg', bytes: p.bytes }); } else photos[f.id] = p.url; }
  const logos = {};
  for (const k of ['logoL', 'logoR']) { if (!s[k]) continue; if (email) { const cid = `${k}@emt`, bytes = dataUrlBytes(s[k]); if (bytes) { logos[k] = `cid:${cid}`; inline.push({ cid, name: `${k}.jpg`, type: 'image/jpeg', bytes }); } } else logos[k] = s[k]; }
  const html = L.analysisHtml(a, { settings: s, trend, fires, photos, logos, exercise: !!a.exercise, email });
  return { html, inline, fires, trend };
}
function fwaPdf(a) {
  const s = BS(), fires = firesOf(a), trend = L.kbdiTrend(a.date, a.fuel?.kbdiAvg, analyses());
  const photos = {}; for (const f of fires) { const p = photoCache.get(f.id); if (p) photos[f.id] = p.bytes; }
  return L.analysisPdf(a, { settings: s, trend, fires, exercise: !!a.exercise, images: { logoL: dataUrlBytes(s.logoL), logoR: dataUrlBytes(s.logoR), photos } });
}
function wireMapFallback(root) {
  for (const img of $$('img.fwmap', root)) {
    const fall = () => { const sp = document.createElement('span'); sp.className = 'fwmapfail'; sp.textContent = `${img.alt || 'Map'}: the picture did not load here. Open the link.`; img.replaceWith(sp); };
    if (img.complete && img.naturalWidth === 0 && img.src) fall(); else img.addEventListener('error', fall, { once: true });
  }
}
function printHtml(html, { flyer = false } = {}) {
  const area = $('#printArea'); area.innerHTML = html; area.classList.toggle('flyer', flyer); wireMapFallback(area);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); area.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { try { window.print(); } finally { setTimeout(() => { if (!window.matchMedia?.('print').matches) done(); }, 1500); } }, 60);
}

// ── Compose ────────────────────────────────────────────────────────────
const tplOf = () => store.get('brieftemplates', S.c.tplId) || store.get('brieftemplates', 'shipped-burnban-update') || templates()[0] || null;
function pickedLists() {
  const all = lists();
  if (!S.c.picked) { const t = tplOf(); S.c.picked = new Set(all.filter(l => t?.audiences?.includes(l.audience)).map(l => l.id)); }
  return all.filter(l => S.c.picked.has(l.id));
}
/** The messages to build: one per list, or one combined. */
function messagesPlan(t) {
  const pl = pickedLists();
  if (S.c.mode === 'all' || !pl.length) return [{ key: 'all', label: pl.length ? pl.map(l => l.name).join(', ') : 'No list picked', lists: pl, sections: L.sectionsFor(t, null), reach: L.reach(pl) }];
  return pl.map(l => ({ key: l.id, label: l.name, lists: [l], sections: L.sectionsFor(t, l.audience || null), reach: L.reach([l]) }));
}
function buildMessages(t, { email = false } = {}) {
  const { values } = valuesFor(t, { email }), s = BS();
  return messagesPlan(t).map(m => ({ ...m, ...L.renderMessage(t, values, m.sections, { settings: s, exercise: ex(), overrides: S.c.overrides, audienceLabel: m.label }) }));
}
function phField(p, v, meta) {
  const id = `ph_${p.key}`, val = v[p.key], typ = p.type;
  const chip = meta?.auto ? `<span class="tag auto" title="Filled in for you. Change it if it is wrong.">auto</span> <span class="src">${esc(meta.source || '')}${meta.at ? `, ${esc(meta.at)}` : ''}</span>`
    : meta?.typed ? '<span class="tag typed">typed</span>' : p.compute ? '<span class="src">worked out from the ERC percentile</span>' : meta?.def ? '<span class="src">starting wording</span>' : '';
  const label = `<span class="lh">${esc(p.label || p.key)} ${chip}</span>`;
  if (typ === 'html') return `<label class="wide">${label}<span class="hint">${val ? 'From the saved analysis. Change it on the Fire Weather Analysis tab.' : 'Nothing saved yet. Build it on the Fire Weather Analysis tab.'}</span></label>`;
  if (typ === 'list') return `<label class="wide">${label}<textarea id="${id}" data-ph="${esc(p.key)}" rows="3">${esc((Array.isArray(val) ? val : String(val ?? '').split('\n')).join('\n'))}</textarea><span class="hint">One per line.</span></label>`;
  const it = typ === 'date' ? 'date' : typ === 'number' ? 'text' : typ === 'url' ? 'url' : typ === 'email' ? 'email' : 'text';
  return `<label>${label}<input id="${id}" data-ph="${esc(p.key)}" type="${it}" ${typ === 'number' ? 'inputmode="decimal"' : ''} value="${esc(val ?? '')}" placeholder="[${esc(p.label || p.key)}]"></label>`;
}
function renderCompose() {
  const box = $('#tab-compose'), t = tplOf();
  if (!t) { box.innerHTML = '<p class="hint">No templates. Reload the page.</p>'; return; }
  S.c.tplId = t.id;
  const { values, meta } = valuesFor(t), all = lists(), picked = pickedLists(), plan = messagesPlan(t);
  const usesFwa = (t.placeholders || []).some(p => /^fwa\./.test(p.from || '')) || (t.attachments || []).some(a => a.kind === 'fwa');
  const an = analyses().sort((a, b) => b.date.localeCompare(a.date)), aCur = latestAnalysis();
  const atts = (t.attachments || []).map((a, i) => {
    const off = S.c.attOff[i], s = BS();
    let note = '';
    if (a.kind === 'file') note = 'Add this file below (the Toolkit does not keep your plan documents).';
    if (a.kind === 'qr') note = s[a.key] ? `Made from ${esc(s[a.key])}` : 'Add the link in Settings first.';
    if (a.kind === 'fwa') note = aCur ? `From the analysis for ${esc(L.longDate(aCur.date))}` : 'Save an analysis first.';
    if (a.kind === 'flyer') note = 'Made from the Burn Ban Flyer tab.';
    return `<label class="chk"><input type="checkbox" data-att="${i}" ${off || a.kind === 'file' || (a.kind === 'qr' && !s[a.key]) || (a.kind === 'fwa' && !aCur) ? '' : 'checked'} ${a.kind === 'file' ? 'disabled' : ''}> ${esc(a.name)} <span class="hint">${note}</span></label>`;
  }).join('');
  const reachAll = L.reach(picked);
  box.innerHTML = `<div class="clsec">
    <h2>1. Template</h2>
    <div class="row"><label>Template<select id="c_tpl">${templates().map(x => `<option value="${esc(x.id)}" ${x.id === t.id ? 'selected' : ''}>${esc(x.title)}${L.isShipped(x) ? '' : ' (yours)'}${x.draft ? ' (draft)' : ''}</option>`).join('')}</select></label>
    ${usesFwa ? `<label>Analysis<select id="c_fwa">${an.length ? an.map(a => `<option value="${esc(a.id)}" ${aCur?.id === a.id ? 'selected' : ''}>${a.exercise ? 'EXERCISE · ' : ''}${esc(L.dayDate(a.date))}</option>`).join('') : '<option value="">None saved yet</option>'}</select></label>` : ''}</div>
    ${t.note ? `<p class="hint">${esc(t.note)}</p>` : ''}${t.draft ? '<div class="brnote warn">Starting draft. Read it and edit it before use. Bracketed text is for you to fill.</div>' : ''}
  </div>
  <div class="clsec"><h2>2. Fill the blanks</h2><p class="hint">Values marked <span class="tag auto">auto</span> were filled in from where it says. Change any of them; your change is marked typed. Leave one blank and it shows as [brackets] in the message.</p>
    <div class="brph">${(t.placeholders || []).map(p => phField(p, values, meta[p.key])).join('')}</div>
    ${Object.keys(S.c.manual).length ? '<div class="btns"><button class="small" id="c_reset">Go back to the filled-in values</button></div>' : ''}
  </div>
  <div class="clsec"><h2>3. Who it is for</h2>
    <div class="brpick">${all.map(l => { const r = L.reach([l]); return `<label class="chk"><input type="checkbox" data-pick="${esc(l.id)}" ${S.c.picked.has(l.id) ? 'checked' : ''}> ${esc(l.name)} <span class="hint">${r.emails.length} email, ${r.names.length} in-system${r.agencies.length ? `, ${r.agencies.length} agencies` : ''}</span></label>`; }).join('') || '<p class="hint">No lists yet. Add them on the Lists tab.</p>'}</div>
    <div class="row" style="margin-top:8px"><label class="chk"><input type="radio" name="c_mode" value="each" ${S.c.mode === 'each' ? 'checked' : ''}> A separate message for each list, with only its sections</label>
    <label class="chk"><input type="radio" name="c_mode" value="all" ${S.c.mode === 'all' ? 'checked' : ''}> One combined message with every section</label></div>
    <p class="hint">Reaches ${reachAll.emails.length} email addresses, ${reachAll.names.length} in-system names${reachAll.agencies.length ? ` and ${reachAll.agencies.length} partner agencies` : ''}. Lists with no addresses can still get the copied text.</p>
  </div>
  <div class="clsec"><h2>4. Sections</h2><p class="hint">Leave a section out, or change its wording for this briefing only. The template does not change.</p>
    <div class="brsecs">${(t.sections || []).map(sec => { const o = S.c.overrides[sec.id] || {}; return `<div class="brsec"><div class="hd"><label class="chk"><input type="checkbox" data-secon="${esc(sec.id)}" ${o.off ? '' : 'checked'}> ${esc(sec.heading ? L.fill(sec.heading, t, values) : L.htmlToText(L.fill(sec.body, t, values)).slice(0, 60) + '...')}</label>
      <span class="hint">${sec.audiences?.length ? sec.audiences.map(a => esc(L.AUDIENCES[a] || a)).join(', ') : 'Everyone'}</span>${o.body != null ? '<span class="tag typed">changed</span>' : ''}
      <button class="small" data-secedit="${esc(sec.id)}">${S.c.editing[sec.id] ? 'Done' : 'Change wording'}</button>${o.body != null ? `<button class="small" data-secundo="${esc(sec.id)}">Use the template wording</button>` : ''}</div>
      ${S.c.editing[sec.id] ? `<div class="ed" id="ed_${esc(sec.id)}"></div><p class="hint">Keep {placeholders} as they are; they fill in from the blanks above.</p>` : ''}</div>`; }).join('')}</div>
  </div>
  <div class="clsec"><h2>5. Attachments</h2>${atts || '<p class="hint">This template has no attachments.</p>'}
    <label>Add files<input type="file" id="c_files" multiple></label>
    ${S.c.files.map((f, i) => `<div class="row"><span>${esc(f.name)} <span class="hint">${Math.round(f.bytes.length / 1024)} KB</span></span><button class="small" data-unfile="${i}">Remove</button></div>`).join('')}
    <p class="hint">Attachments go in the email file only. Messages and bulletins list them by name.</p>
  </div>
  <div class="clsec"><h2>6. Preview and send</h2>
    <div class="brnote">${esc(L.EMAIL_NOTE)} Everyone on the lists goes on the Bcc line. Check To and Bcc in your email program before you press Send.</div>
    <div class="btns"><button class="primary" id="c_eml">Download email file${plan.length > 1 ? 's' : ''} (.eml)</button><button id="c_insys">Post to Messages</button><button id="c_bull">Share as a bulletin</button><button class="small" id="c_new">Start a new briefing</button></div>
    <div id="c_prev">${plan.map(() => '').join('')}</div>
  </div>`;
  renderPreview(t);
  for (const sec of t.sections || []) if (S.c.editing[sec.id]) mountSecEditor(sec);
}
async function mountSecEditor(sec) {
  const R = await richtext(); const host = $(`#ed_${CSS.escape(sec.id)}`); if (!host) return;
  const ce = fnOf(R, 'createEditor');
  const cur = S.c.overrides[sec.id]?.body ?? sec.body;
  if (!ce) { host.innerHTML = `<textarea rows="6">${esc(cur)}</textarea>`; host.firstChild.addEventListener('input', (e) => { setOverride(sec.id, e.target.value); }); return; }
  const ed = ce(host, { html: L.sanitize(cur), label: sec.heading || 'Section', minRows: 5 });
  ed.el?.addEventListener?.('input', () => setOverride(sec.id, ed.html()));
  host.addEventListener('input', () => setOverride(sec.id, ed.html()));
}
function setOverride(id, body) { S.c.overrides[id] = { ...(S.c.overrides[id] || {}), body: L.sanitize(body) }; renderPreview(tplOf()); }
function renderPreview(t) {
  const box = $('#c_prev'); if (!box || !t) return;
  const msgs = buildMessages(t);
  box.innerHTML = msgs.map((m, i) => {
    const blanks = L.blanksIn(m.text);
    return `<div class="brmsg"><h3>${esc(m.label)}${ex() ? ' <span class="tag ex">EXERCISE</span>' : ''}</h3>
      <div class="brmeta"><b>Subject:</b> ${esc(m.subject)}<br><b>Bcc:</b> ${m.reach.emails.length ? esc(m.reach.emails.join(', ')) : 'nobody (no email addresses on this list)'}<br><b>In-system:</b> ${m.reach.names.length ? esc(m.reach.names.join(', ')) : 'nobody'}</div>
      ${blanks.length ? `<div class="brblank">Still blank: ${esc(blanks.slice(0, 12).join(' '))}${blanks.length > 12 ? ' and more' : ''}</div>` : ''}
      <div class="btns"><button class="small" data-copy="${i}">Copy as formatted text</button><button class="small" data-mailto="${i}">Open in email program (short text)</button><button class="small" data-eml1="${i}">Download this one (.eml)</button></div>
      <div class="paper paperwrap" data-msg="${i}">${m.html}</div></div>`;
  }).join('');
  wireMapFallback(box);
}

/** One briefings record per compose session; each way it went out is added to it. */
function recordBriefing(method, msgs, extra = {}) {
  const t = tplOf(), pl = [...new Map(msgs.flatMap(m => m.lists).map(l => [l.id, l])).values()];
  const r = L.reach(pl), prev = S.c.session ? store.get('briefings', S.c.session) : null;
  const rec = store.put('briefings', {
    ...(prev ? { id: prev.id } : {}), templateId: t.id, templateTitle: t.title, subject: msgs[0]?.subject || t.title, subjects: msgs.map(m => m.subject),
    lists: pl.map(l => ({ id: l.id, name: l.name, audience: l.audience || '' })), count: r.emails.length + r.names.length, mode: S.c.mode,
    methods: [...new Set([...(prev?.methods || []), method])], at: prev?.at || now(), lastAt: now(), by: me(), byTyped: true,
    incidentId: curInc()?.id || null, exercise: ex(), attachments: msgs[0]?.attNames || prev?.attachments || [], ...extra,
  });
  S.c.session = rec.id;
  logEntry(L.briefingLogText({ ...rec, methods: [method] }), { esf: t.esf || 4, extra: { briefing: rec.id } });
  return rec;
}

async function qrPng(url, scale = 8) {
  const q = qrEncode(url, { ecl: 'M' }), n = q.size + 8, c = document.createElement('canvas');
  c.width = c.height = n * scale; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  q.modules.forEach((r, y) => r.forEach((on, x) => { if (on) g.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale); }));
  const b = await new Promise(res => c.toBlob(res, 'image/png'));
  return blobBytes(b);
}
async function attachmentsFor(t) {
  const out = [], s = BS(), skipped = [];
  for (const [i, a] of (t.attachments || []).entries()) {
    if (S.c.attOff[i] || a.kind === 'file') continue;
    try {
      if (a.kind === 'flyer') out.push({ name: 'Burn Ban Flyer.pdf', type: 'application/pdf', bytes: L.flyerPdf(flyerOpts()) });
      if (a.kind === 'qr') { if (!s[a.key]) { skipped.push(a.name); continue; } out.push({ name: `${safeName(a.name)}.png`, type: 'image/png', bytes: await qrPng(s[a.key]) }); }
      if (a.kind === 'fwa') { const an = latestAnalysis(); if (!an) { skipped.push(a.name); continue; } await loadPhotos(firesOf(an)); out.push({ name: `Fire Weather Analysis ${an.date}.pdf`, type: 'application/pdf', bytes: fwaPdf(an) }); }
    } catch (e) { console.warn(e); skipped.push(a.name); }
  }
  for (const f of S.c.files) out.push(f);
  return { out, skipped };
}
async function doEml(only = null) {
  const t = tplOf(); if (!t) return;
  const a = latestAnalysis(); if (a) await loadPhotos(firesOf(a));
  const msgs = buildMessages(t, { email: true }), s = BS();
  const inline = (t.placeholders || []).some(p => p.from === 'fwa.html') && a ? fwaBody(a, { email: true }).inline : [];
  const { out, skipped } = await attachmentsFor(t);
  const from = L.validEmail(s.email) ? { name: s.senderName, email: s.email.trim() } : null;
  const pick = only == null ? msgs : [msgs[only]];
  for (const m of pick) {
    const eml = L.buildEml({ from, to: s.toSender && from ? [from] : [], bcc: m.reach.emails, subject: m.subject, html: m.html, text: m.text, inline, attachments: out, id: uid() });
    download(`${safeName(`${m.subject}${pick.length > 1 || msgs.length > 1 ? ` - ${m.label}` : ''}`)}.eml`, eml, 'message/rfc822');
    m.attNames = out.map(x => x.name);
  }
  recordBriefing('eml', pick);
  toast(`${pick.length === 1 ? 'Email file downloaded' : `${pick.length} email files downloaded`}. ${L.EMAIL_NOTE}${skipped.length ? ` Left out: ${skipped.join(', ')}.` : ''}`, false, 10000);
}
async function doCopy(i) {
  const t = tplOf(), m = buildMessages(t)[i]; if (!m) return;
  try {
    if (navigator.clipboard?.write && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([m.html], { type: 'text/html' }), 'text/plain': new Blob([m.text], { type: 'text/plain' }) })]);
    else throw new Error('no clipboard');
  } catch {
    const d = document.createElement('div'); d.contentEditable = 'true'; d.style.cssText = 'position:fixed;left:-9999px;top:0;background:#fff;color:#000'; d.innerHTML = m.html; document.body.append(d);
    const r = document.createRange(); r.selectNodeContents(d); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* none */ } sel.removeAllRanges(); d.remove();
    if (!ok) return toast('This browser would not copy. Select the preview and copy it by hand.', true);
  }
  recordBriefing('copied', [m]);
  toast('Copied. Paste it into your email program. The subject is not copied: it is above the preview.');
}
function doMailto(i) {
  const t = tplOf(), m = buildMessages(t)[i]; if (!m) return;
  const u = L.mailtoLink({ to: [], bcc: m.reach.emails, subject: m.subject, text: m.text });
  if (!u) return toast('Too long for a plain email link. Use Download email file, or Copy as formatted text.', true);
  const a = document.createElement('a'); a.href = u; document.body.append(a); a.click(); a.remove();
  recordBriefing('mailto', [m]);
  toast('Opened a plain text message in your email program (if one is set up). Check it and send it there.');
}
function doInSystem() {
  if (!needMe()) return;
  const t = tplOf(), msgs = buildMessages(t).filter(m => m.reach.names.length);
  if (!msgs.length) return toast('None of the picked lists has in-system names. Add them on the Lists tab.', true);
  let n = 0;
  try { for (const m of msgs) { sendMessage({ from: me(), to: m.reach.names, subject: m.subject, text: m.text, incidentId: curInc()?.id || null }); n += m.reach.names.length; } }
  catch (e) { return fail(e); }
  recordBriefing('insystem', msgs);
  toast(`Posted to Messages for ${n} name${n === 1 ? '' : 's'} in this browser. They see it when they open Messages here.`);
}
async function cloudReady() {
  const C = await cloudLib();
  if (!fnOf(C, 'hasStoredSession') || !C.hasStoredSession()) return { C, err: 'Sign in on the Accounts page to share bulletins.' };
  try { await C.loadLib(); const u = await C.user(); if (!u) return { C, err: 'Sign in on the Accounts page to share bulletins.' }; return { C, u }; }
  catch (e) { return { C, err: `The shared server could not be reached: ${e.message || e}` }; }
}
async function doBulletin() {
  if (!needMe()) return;
  const t = tplOf(), msgs = buildMessages(t);
  const { C, err } = await cloudReady(); if (err) return toast(err, true, 9000);
  try {
    const mine = C.pickAgency(await C.myAgencies()); if (!mine) return toast('Your account is not an active member of an agency yet.', true);
    let n = 0;
    for (const m of msgs) {
      const row = L.bulletinRow({ agencyId: mine.agency_id, title: m.subject, html: m.html, audiences: m.lists.map(l => l.audience || l.name), recipients: m.reach.agencies.map(a => a.id), exercise: ex(), incidentId: curInc()?.id || null, attachments: [], byName: me() });
      await C.insert('bulletins', row); n++;
    }
    recordBriefing('bulletin', msgs);
    toast(`Shared ${n} bulletin${n === 1 ? '' : 's'}. The Sent tab shows who opened them.`);
  } catch (e) { if (L.missingTable(e)) return toast('Shared bulletins need the server update. Ask your administrator to apply it.', true, 9000); fail(e); }
}

// ── Fire Weather Analysis tab ──────────────────────────────────────────
function fwaFor(date) {
  const a = analyses().find(x => x.date === date && !!x.exercise === ex());
  if (a) return JSON.parse(JSON.stringify(a));
  const b = { ...L.blankAnalysis(date), exercise: ex() }, n = nfdrsFromSettings(date);
  if (n) { b.nfdrs = n.n; b.nfdrsSrc = n.source; }
  return b;
}
const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); const t = ks.reduce((x, k) => (x[k] ||= {}), o); t[last] = v; };
/** Where an automatic value came from, in one line: source, station(s), model, date, when fetched. */
const srcText = (s) => [s.source, (s.stations || []).join('; '), s.model, s.valid ? `valid ${s.valid}` : '', s.at].filter(Boolean).join(', ');
const BANDS = { pct: ['0-49th', '50-74th', '75-89th', '90-96th', '97th+'], fm: ['51-100th', '26-50th', '11-25th', '4-10th', '3rd or below'] };
function fIn(path, label, { unit = '', link = '', lvl = '', src = '', kind = '' } = {}) {
  const a = S.fwa, v = getPath(a, path) ?? '', s = a.src?.[src || path], na = S.fd?.na?.[path];
  const chip = s?.auto ? `<span class="tag auto">auto</span> <span class="src">${esc(srcText(s))}</span>` : s?.typed ? '<span class="tag typed">typed</span>' : na ? `<span class="src na">${esc(na)}</span>` : '';
  const opt = (l) => `${l.n} ${l.name}${kind ? ` (${BANDS[kind][l.n - 1]} pct)` : ''}`;
  const lv = lvl ? `<select class="lvl" data-fp="${esc(lvl)}" aria-label="${esc(label)} ${kind ? 'class' : 'level'}"><option value="">${kind ? 'Class' : 'Level'}</option>${L.LEVELS.map(l => `<option value="${l.n}" ${+getPath(a, lvl) === l.n ? 'selected' : ''}>${esc(opt(l))}</option>`).join('')}</select>` : '';
  return `<label><span class="lh">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(label)}</a>` : esc(label)}${unit ? ` (${esc(unit)})` : ''} ${chip}</span><span class="brfield"><input data-fp="${esc(path)}" value="${esc(v)}" ${/dryness|sfp/.test(path) ? '' : 'inputmode="decimal"'}>${lv}</span></label>`;
}
function renderFwa() {
  const box = $('#tab-fwa');
  if (!S.fwa || !!S.fwa.exercise !== ex()) S.fwa = fwaFor(S.fwa?.date || today());
  const a = S.fwa, s = BS(), saved = analyses().find(x => x.id === a.id);
  const fires = sigfires().sort((x, y) => String(y.start).localeCompare(String(x.start))), chosen = new Set(firesOf(a).map(f => f.id));
  const hist = analyses().sort((x, y) => y.date.localeCompare(x.date));
  box.innerHTML = `<div class="clsec"><h2>Fire Weather Analysis</h2>
    <p class="hint">The daily product: forecast fire danger, the response category, fuels and the afternoon weather, with significant fires and the reference page. Values marked <span class="tag auto">auto</span> came from the source, station and fuel model named; change any of them and it is marked <span class="tag typed">typed</span>. In Texas the values come from the Texas A&amp;M Forest Service; elsewhere from USFS FEMS (fuel model Y). Significant Fire Potential comes from NWCG. Anything not available is left for you to type.</p>
    <div class="row"><label>Date<input type="date" id="f_date" value="${esc(a.date)}"></label>
    <div class="btns"><button class="primary" id="f_save">Save</button><button id="f_print">Print</button><button id="f_pdf">Download PDF</button><button id="f_mail">Send it (Compose)</button></div></div>
    ${saved ? `<p class="hint">Saved ${esc(new Date(saved.updatedAt).toLocaleString())}${a.exercise ? ' as an EXERCISE analysis' : ''}.</p>` : '<p class="hint">Not saved yet.</p>'}
  </div>
  <div class="brcols"><div>
  <div class="clsec"><h2>Forecast fire danger (NFDRS)</h2>
    <div class="btns" id="f_nfdrs">${L.LEVELS.map(l => `<button class="small${a.nfdrs === l.n ? ' primary' : ''}" data-nfdrs="${l.n}" aria-pressed="${a.nfdrs === l.n}" style="border-left:6px solid ${l.color}">${l.n} ${esc(l.name)}</button>`).join('')}</div>
    <p class="hint">${a.src?.nfdrs?.auto ? '<span class="tag auto">auto</span> ' : ''}${a.nfdrsSrc ? `From ${esc(a.nfdrsSrc)}. ` : ''}${S.fd?.r && !S.fd.r.texas ? 'Texas only: the' : 'Check it on the'} <a href="${esc(s.links.tfs)}" target="_blank" rel="noopener">TFS forecast fire danger map</a>${S.fd?.na?.nfdrs ? `. ${esc(S.fd.na.nfdrs)}: pick it by hand` : ''}.</p>
  </div>
  <div class="clsec"><h2>Accentuating circumstances</h2>
    ${L.CIRCUMSTANCES.map(c => `<label class="chk"><input type="checkbox" data-circ="${esc(c.k)}" ${a.circ?.[c.k] ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}
    <label class="chk"><input type="checkbox" id="f_rf" ${a.redFlag ? 'checked' : ''}> Red Flag Warning in effect</label>
    <label>Other (optional)<input data-fp="circOther" value="${esc(a.circOther || '')}"></label>
    <p class="hint"><a href="${esc(s.links.hwo)}" target="_blank" rel="noopener">Hazardous Weather Outlook</a></p>
  </div>
  <div class="clsec"><h2>Response category</h2>
    <div class="row"><label>Category<select id="f_cat"><option value="">Not set</option>${L.CATEGORY_NAMES.map(n => `<option ${a.response?.category === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <div class="btns"><button class="small" id="f_plan">Work it out from the plan</button></div></div>
    ${a.response?.source === 'plan' ? `<p class="hint"><span class="tag auto">auto</span> From the response plan${a.response.reasons?.length ? `, raised for: ${esc(a.response.reasons.join('; '))}` : ''}.</p>` : ''}
    <label>Plan actions (one per line)<textarea id="f_acts" rows="4">${esc((a.response?.actions || []).join('\n'))}</textarea></label>
  </div>
  <div class="clsec"><h2>Fuel analysis</h2>
    <div class="btns"><button class="small" id="f_fdget">Get fire danger data</button><button class="small" id="f_kbdi">Get KBDI</button><span class="hint">${esc(agency().county || store.settings().wildland?.county || 'Set the county in Agency settings')}</span></div>
    <div id="f_fdstat" class="brfd">${fdStatusHtml()}</div>
    <div class="brph">${fIn('fuel.kbdiAvg', 'KBDI average', { link: L.FUEL_SOURCES.kbdi, src: 'kbdi' })}${fIn('fuel.kbdiMin', 'KBDI low', { src: 'kbdi' })}${fIn('fuel.kbdiMax', 'KBDI high', { src: 'kbdi' })}
    ${fIn('fuel.fm1', '1-hour fuel moisture', { unit: '%', link: L.FUEL_SOURCES.fm1 })}${fIn('fuel.fm10', '10-hour fuel moisture', { unit: '%', link: L.FUEL_SOURCES.fm10, lvl: 'fuel.levels.fm10', kind: 'fm' })}${fIn('fuel.fm100', '100-hour fuel moisture', { unit: '%', link: L.FUEL_SOURCES.fm100, lvl: 'fuel.levels.fm100', kind: 'fm' })}${fIn('fuel.fm1000', '1000-hour fuel moisture', { unit: '%', link: L.FUEL_SOURCES.fm1000, lvl: 'fuel.levels.fm1000', kind: 'fm' })}
    ${fIn('fuel.dryness', 'Forecast fuel dryness', { link: L.FUEL_SOURCES.dryness, lvl: 'fuel.levels.dryness' })}${fIn('fuel.erc', 'ERC', { link: L.FUEL_SOURCES.erc, lvl: 'fuel.ercClass', kind: 'pct' })}${fIn('fuel.ercPct', 'ERC percentile (exact, if you have it)')}
    ${fIn('fuel.bi', 'Burning Index (BI)', { link: L.FUEL_SOURCES.bi, lvl: 'fuel.biClass', kind: 'pct' })}${fIn('fuel.biPct', 'BI percentile (exact, if you have it)')}${fIn('fuel.sfp', 'Significant fire potential', { link: L.FUEL_SOURCES.sfp, lvl: 'fuel.levels.sfp' })}</div>
    ${a.fuel?.sfpDays?.length ? `<div class="brsfp" aria-label="7-day Significant Fire Potential">${a.fuel.sfpDays.map(d => `<span class="brsfpd" style="--c:${esc(d.color || '#bdbdbd')}"><b>${esc(sfpDay(d))}</b>${esc(d.na ? 'n/a' : d.valid === false ? 'not issued' : d.word)}${d.trigger ? `<i>${esc(d.trigger.type)} trigger: ${esc(d.trigger.text.toLowerCase())}</i>` : ''}</span>`).join('')}</div>` : ''}
  </div>
  <div class="clsec"><h2>Weather (afternoon, ${esc(hourText(s.afternoonFrom))} to ${esc(hourText(s.afternoonTo))})</h2>
    <div class="btns"><button class="small" id="f_nws">Get the NWS forecast</button><span class="hint">${pointOf() ? `Forecast point ${esc(pointOf().lat)}, ${esc(pointOf().lon)}` : 'Set the forecast point in Settings'}</span></div>
    <div class="brph">${fIn('wx.tmax', 'Max temperature', { unit: '°F', src: 'wx' })}${fIn('wx.rhmin', 'Min relative humidity', { unit: '%', src: 'wx' })}${fIn('wx.wind', 'Sustained wind', { unit: 'mph', src: 'wx', lvl: 'wx.levels.wind' })}${fIn('wx.gust', 'Gusts', { unit: 'mph', src: 'wx', lvl: 'wx.levels.gust' })}
    ${fIn('wx.wind20', '20-ft wind', { unit: 'mph', src: 'wx' })}${fIn('wx.skyMin', 'Cloud cover low', { unit: '%', src: 'wx', lvl: 'wx.levels.sky' })}${fIn('wx.skyMax', 'Cloud cover high', { unit: '%', src: 'wx' })}${fIn('wx.haines', 'Haines Index', { src: 'wx', lvl: 'wx.levels.haines' })}</div>
    <p class="hint"><a href="${esc(s.links.nwsFire)}" target="_blank" rel="noopener">NWS fire weather</a> · <a href="${esc(s.links.spcPage)}" target="_blank" rel="noopener">SPC Day 1 fire weather outlook</a></p>
  </div>
  <div class="clsec"><h2>Significant fires to include</h2>
    ${fires.length ? fires.map(f => `<label class="chk"><input type="checkbox" data-sf="${esc(f.id)}" ${chosen.has(f.id) ? 'checked' : ''}> ${f.exercise ? '<span class="tag ex">EXERCISE</span> ' : ''}${esc(f.name || 'Unnamed fire')} <span class="hint">${esc(L.fireWhen(f.start))}, ${esc(f.acres || '?')} acres</span></label>`).join('') : '<p class="hint">None recorded. Add them on the Significant Fires tab.</p>'}
    <p class="hint">${Array.isArray(a.sigfireIds) ? 'Your own pick.' : 'By default: this calendar year.'}</p>
  </div>
  </div><div>
  <div class="clsec"><h2>Preview</h2><div id="f_prev" class="paperwrap"></div></div>
  </div></div>
  <div class="clsec"><h2>Saved analyses</h2>
    <div class="btns"><button class="small" id="f_csv">Download history (CSV)</button></div>
    <div class="brscroll"><table class="brt"><tr><th>Date</th><th>Fire danger</th><th>Response</th><th>KBDI</th><th></th></tr>
    ${hist.map(h => `<tr><td>${h.exercise ? '<span class="tag ex">EX</span> ' : ''}${esc(L.dayDate(h.date))}</td><td>${esc(levelText(h.nfdrs) || 'Not rated')}</td><td>${esc(h.response?.category || '')}</td><td>${esc(h.fuel?.kbdiAvg ?? '')}</td><td><button class="small" data-fopen="${esc(h.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="5" class="hint">None yet.</td></tr>'}</table></div>
  </div>`;
  renderFwaPreview();
  // Fill a new analysis automatically once per date (never over typed values).
  if (!saved && !S.fdTried[a.date] && a.date === today()) { S.fdTried[a.date] = true; fwaFireData({ quiet: true }).catch(fail); }
}
const sfpDay = (d) => { const t = new Date(`${d.date}T12:00:00Z`); return d.date && !isNaN(t) ? t.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }) : `Day ${d.day}`; };
// ── fire danger data (js/nfdrsfeeds.js) ────────────────────────────────
const nfSettings = () => store.settings().nfdrs || {};
const normSt = (s) => { const t = String(s || '').trim().toUpperCase(); return t === 'TEXAS' ? 'TX' : /^[A-Z]{2}$/.test(t) ? t : ''; };
/** The place the fire danger data is for: the forecast point, else the agency watch area, else the county center. */
async function nfPlace() {
  const a = agency(), wa = a.watchArea || null, st = normSt(a.state || wa?.st || '');
  const p = pointOf(); if (p) return { lat: +p.lat, lon: +p.lon, state: st, label: `forecast point ${p.lat}, ${p.lon}` };
  if (wa?.kind === 'point' && isFinite(+wa.lat) && isFinite(+wa.lon)) return { lat: +wa.lat, lon: +wa.lon, state: st, label: wa.label || 'the agency watch area' };
  if (wa && ['county', 'city', 'state', 'multi'].includes(wa.kind)) {
    try { const r = await (await watchLib()).resolve?.(wa); if (r && isFinite(r.lat)) return { lat: r.lat, lon: r.lon, state: st || normSt(r.st), label: `${r.label} (center)` }; } catch { /* fall through */ }
  }
  const cn = String(a.county || store.settings().wildland?.county || '').replace(/\s+county$/i, '').trim(), T = await txLib();
  if (cn && (!st || st === 'TX')) { const c = T.county?.(cn); if (c) return { lat: c.lat, lon: c.lon, state: 'TX', label: `${c.name} County, TX (center)` }; }
  return null;
}
function fdStatusHtml() {
  const d = S.fd, links = `<a href="https://twc.tamu.edu/tfs/rawsd/" target="_blank" rel="noopener">TFS fire danger maps</a> · <a href="https://fems.fs2c.usda.gov/" target="_blank" rel="noopener">USFS FEMS</a> · <a href="https://fsapps.nwcg.gov/psp/npsg/forecast/" target="_blank" rel="noopener">NWCG 7-day outlook</a>`;
  if (!d) return `<p class="hint">ERC, BI, fuel moisture, fuel dryness, SFP and the NFDRS level for the place in Settings. ${links}</p>`;
  if (d.busy) return `<p class="hint">Getting fire danger data for ${esc(d.place?.label || 'the place')}...</p>`;
  if (d.err) return `<p class="brnote warn">${esc(d.err)}</p><p class="hint">${links}</p>`;
  const r = d.r, st = r.stations || [];
  const stn = st.length ? `${r.family === 'TFS' ? 'TFS' : 'FEMS'} stations: ${st.map(x => `${esc(x.name || x.id)} (${esc(x.id)}${x.distMi != null ? `, ${esc(x.distMi)} mi` : ''})${x.used ? ' <b>used</b>' : ''}`).join(', ')}${st[0]?.manual ? ' (your list)' : ' (nearest)'}. Change them in Settings.` : 'No station values.';
  const na = Object.entries(d.na || {}), days = (r.days || []).filter(x => !x.na && x.n);
  return `<p class="hint">For ${esc(d.place.label)}${r.texas ? ' (Texas: Texas A&amp;M Forest Service)' : ' (outside Texas: USFS FEMS, fuel model Y)'}, fetched ${esc(d.at)}. ${stn}</p>
    ${days.length ? `<p class="hint">Coming days: ${days.map(x => `${esc(sfpDay(x))} ${esc(L.levelN(x.n) ? `Level ${x.n} ${L.levelN(x.n).name}` : '')}`).join(' · ')} <span class="src">(${esc(days[0].source)}${days[0].how === 'computed' ? ', computed from the ERC percentile' : ''})</span></p>` : ''}
    ${(d.off || []).length ? `<p class="brnote warn">Not filled, the data is for another day: ${esc(d.off.join('; '))}.</p>` : ''}
    ${na.length ? `<p class="brnote warn">Not available, type these if you have them: ${esc(na.map(([k, m]) => `${FD_LABEL[k] || k} (${m})`).join('; '))}.</p>` : ''}
    ${(r.notes || []).map(x => `<p class="hint">${esc(x)}</p>`).join('')}
    <p class="hint">${links}</p>`;
}
const FD_LABEL = { nfdrs: 'Fire danger level', 'fuel.erc': 'ERC', 'fuel.bi': 'BI', 'fuel.fm1': '1-hour', 'fuel.fm10': '10-hour', 'fuel.fm100': '100-hour', 'fuel.fm1000': '1000-hour', 'fuel.dryness': 'Fuel dryness', 'fuel.sfp': 'SFP', 'fuel.kbdiAvg': 'KBDI' };
function renderFdStatus() { const b = $('#f_fdstat'); if (b) b.innerHTML = fdStatusHtml(); }
const blank = (x) => x === '' || x == null;
/** Put the fetched values into the analysis: only into empty fields or ones filled automatically before, never over typed ones. */
function applyFd(a, r) {
  const na = {}, off = [], V = r.values; let changed = false;
  const meta = (v) => ({ auto: true, source: v.source, stations: v.stations || [], model: v.model || '', valid: v.valid || '', family: v.family || '', via: v.via || '', url: v.url || '', note: v.note || '', at: nowText() });
  const usable = (path, v) => {
    if (!v || v.na) { na[path] = v?.msg || 'not available'; return false; }
    if (v.valid && v.valid !== a.date) { off.push(`${FD_LABEL[path] || path} is for ${v.valid}`); return false; }
    if (!v.valid && a.date !== today()) { off.push(`${FD_LABEL[path] || path} (no date given)`); return false; }
    return true;
  };
  const free = (path, key = path) => { const s = a.src?.[key]; return blank(getPath(a, path)) || (s?.auto && !s.typed); };
  const put = (path, v, value, extra = {}) => {
    if (!usable(path, v) || !free(path)) return;
    setPath(a, path, value); (a.src ||= {})[path] = meta(v);
    for (const [p2, v2] of Object.entries(extra)) setPath(a, p2, v2);
    changed = true;
  };
  put('fuel.erc', V.erc, V.erc?.value, { 'fuel.ercClass': V.erc?.n || '' });
  put('fuel.bi', V.bi, V.bi?.value, { 'fuel.biClass': V.bi?.n || '' });
  put('fuel.fm1', V.fm1, V.fm1?.value);
  for (const k of ['fm10', 'fm100', 'fm1000']) put(`fuel.${k}`, V[k], V[k]?.value, { [`fuel.levels.${k}`]: V[k]?.n || '' });
  put('fuel.dryness', V.dryness, V.dryness?.label || V.dryness?.value, { 'fuel.levels.dryness': V.dryness?.n || '' });
  const days = (r.sfpDays || []).map(d => ({ day: d.day, date: d.date || '', code: d.code ?? '', word: d.word || '', color: d.color || '', valid: d.na ? null : d.valid, trigger: d.trigger || null, na: !!d.na }));
  put('fuel.sfp', V.sfp, V.sfp?.label, { 'fuel.sfpCode': V.sfp?.n ?? '', 'fuel.sfpDays': days });
  if (usable('nfdrs', V.level) && (a.nfdrs == null || (a.src?.nfdrs?.auto && !a.src.nfdrs.typed))) {
    a.nfdrs = V.level.n; (a.src ||= {}).nfdrs = meta(V.level); changed = true;
    a.nfdrsSrc = `${V.level.source}${V.level.note ? ` (${V.level.note})` : ''}${V.level.stations?.length ? `, ${V.level.stations.join('; ')}` : ''}, ${V.level.model}, valid ${V.level.valid || 'date not given'}, fetched ${nowText()}`;
  }
  if (blank(a.fuel.kbdiAvg) && !r.texas && usable('fuel.kbdiAvg', V.kbdi)) {
    a.fuel.kbdiAvg = Math.round(V.kbdi.value); (a.src ||= {}).kbdi = { ...meta(V.kbdi), source: `${V.kbdi.source}, station KBDI, not a county average` }; changed = true;
  }
  return { changed, na, off };
}
/** Fetch the fire danger data and fill the analysis. quiet: no toast (the automatic run when the tab opens). */
async function fwaFireData({ quiet = false } = {}) {
  const N = await nfdrsLib(); if (typeof N.fireDangerToday !== 'function') { if (!quiet) toast('Fire danger data is not available here. Type the values.', true); return; }
  const a = S.fwa, place = await nfPlace();
  if (!place) { S.fd = { err: 'Set the forecast point (latitude and longitude) in Settings, or the agency county, to get fire danger data.' }; renderFdStatus(); if (!quiet) toast(S.fd.err, true); return; }
  S.fd = { busy: true, place }; renderFdStatus();
  let r;
  try { r = await N.fireDangerToday({ lat: place.lat, lon: place.lon, county: place.county, countyMax: true, state: place.state, stations: nfSettings().stations || '', today: a.date }); }
  catch (e) { S.fd = { err: `Fire danger data did not load: ${e.message || e}. Type the values.`, place }; renderFdStatus(); if (!quiet) toast(S.fd.err, true, 9000); return; }
  if (S.fwa !== a) return;   // another analysis was opened meanwhile
  const { changed, na, off } = applyFd(a, r);
  S.fd = { r, place, at: nowText(), na, off };
  if (r.texas && blank(a.fuel.kbdiAvg)) await fwaKbdi({ quiet: true });
  if (S.fwa !== a) return;
  if (changed) renderFwa(); else { renderFdStatus(); fwaChanged(); }
  if (!quiet) toast(Object.keys(na).length ? `Filled in what was available. Not available: ${Object.keys(na).map(k => FD_LABEL[k] || k).join(', ')}.` : 'Fire danger data filled in.', !!Object.keys(na).length, 8000);
}
const hourText = (h) => { h = +h || 0; return h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`; };
function pointOf() {
  const s = BS(), w = store.settings().wildland || {};
  const lat = s.lat !== '' ? s.lat : w.lat, lon = s.lon !== '' ? s.lon : w.lon;
  return isFinite(parseFloat(lat)) && isFinite(parseFloat(lon)) ? { lat: (+lat).toFixed(4), lon: (+lon).toFixed(4) } : null;
}
async function renderFwaPreview() {
  const box = $('#f_prev'); if (!box) return;
  await loadPhotos(firesOf(S.fwa));
  box.innerHTML = fwaBody(S.fwa).html; wireMapFallback(box);
}
function fwaChanged() { clearTimeout(fwaChanged.h); fwaChanged.h = setTimeout(renderFwaPreview, 250); }
function saveFwa({ quiet = false } = {}) {
  const a = S.fwa; a.date ||= today();
  const dup = analyses().find(x => x.date === a.date && !!x.exercise === !!a.exercise && x.id !== a.id);
  if (dup) a.id = dup.id;
  const first = !a.id;
  const rec = store.put('fwanalyses', { ...a, exercise: !!a.exercise, by: me(), byTyped: !!me() });
  S.fwa = JSON.parse(JSON.stringify(rec));
  if (first || !quiet) logEntry(`${rec.exercise ? 'EXERCISE: ' : ''}Fire Weather Analysis for ${L.dayDate(rec.date)} saved: fire danger ${levelText(rec.nfdrs) || 'not rated'}, ${rec.response?.category || 'no response category'}${me() ? `, by ${me()} (typed)` : ''}.`, { extra: { fwanalysis: rec.id } });
  return rec;
}
async function fwaPlan() {
  const a = S.fwa; if (!a.nfdrs) return toast('Pick the forecast fire danger first.', true);
  const F = await firewxlib(), responseOf = fnOf(F, 'responseOf'), planActions = fnOf(F, 'planActions'), bumpReasons = fnOf(F, 'bumpReasons');
  if (!responseOf || !F.KAUFMAN_PLAN) return toast('The response plan is not available here. Pick the category and type the actions.', true);
  const w = store.settings().wildland || {}, plan = [F.KAUFMAN_PLAN, ...store.list('wfplans')].find(p => p.id === w.planId) || F.KAUFMAN_PLAN;
  const circ = { ...(a.circ || {}) }, bumped = !!a.redFlag || Object.values(circ).some(Boolean);
  const r = responseOf(plan, a.nfdrs - 1, bumped); if (!r) return toast('The plan gave no category for that level.', true);
  const acts = planActions ? planActions(r, w.staffStart || plan.staffStart, w.staffEnd || plan.staffEnd) : (r.cat.acts || []);
  const reasons = bumpReasons ? bumpReasons({ rfOverride: a.redFlag ? true : null, circ }, plan) : (bumped ? ['Accentuating circumstances'] : []);
  a.response = { category: r.cat.n, actions: acts, source: 'plan', reasons: a.redFlag && !reasons.length ? ['Red Flag Warning'] : reasons, plan: plan.name || '' };
  renderFwa();
}
/** Save the county reading in the burn ban watch's KBDI history (one per day). */
function keepKbdi(r) { import('./burnban.js').then(B => B.recordKbdi({ date: r.date, avg: r.mean, min: r.min, max: r.max, change: r.change, source: `Texas A&M Forest Service, ${r.source || 'KBDI'}` })).catch(() => {}); }
async function fwaKbdi({ quiet = false } = {}) {
  const county = String(agency().county || store.settings().wildland?.county || '').replace(/\s+county$/i, '').trim();
  if (!county) return quiet ? null : toast('Set the county in Agency settings first.', true);
  const X = await firewxfeeds(), k = fnOf(X, 'kbdiCounty');
  if (!k) return quiet ? null : toast('The KBDI feed is not available here. Type the values from the KBDI map.', true);
  if (quiet) { try { const r = await k(county); keepKbdi(r); Object.assign(S.fwa.fuel, { kbdiAvg: r.mean != null ? Math.round(r.mean) : '', kbdiMin: r.min != null ? Math.round(r.min) : '', kbdiMax: r.max != null ? Math.round(r.max) : '' }); (S.fwa.src ||= {}).kbdi = { auto: true, source: `${r.source || 'TFS'}, ${county} County${r.date ? ` ${r.date}` : ''}`, at: nowText() }; renderFwa(); } catch (e) { (S.fd ||= {}).na = { ...(S.fd.na || {}), 'fuel.kbdiAvg': `not available: ${e.message || e}` }; renderFdStatus(); } return null; }
  toast('Getting KBDI...');
  try {
    const r = await k(county); keepKbdi(r);
    Object.assign(S.fwa.fuel, { kbdiAvg: r.mean != null ? Math.round(r.mean) : '', kbdiMin: r.min != null ? Math.round(r.min) : '', kbdiMax: r.max != null ? Math.round(r.max) : '' });
    (S.fwa.src ||= {}).kbdi = { auto: true, source: `${r.source || 'TFS'}${r.date ? ` ${r.date}` : ''}`, at: nowText() };
    renderFwa(); toast('KBDI filled in.');
  } catch (e) { toast(`KBDI did not load (${e.message || e}). Type the values from the KBDI map.`, true, 9000); }
}
async function fwaNws() {
  const p = pointOf(); if (!p) return toast('Set the forecast point (latitude and longitude) in Settings first.', true);
  toast('Getting the NWS forecast...');
  try {
    const get = async (u) => { const r = await fetch(u, { headers: { accept: 'application/geo+json' } }); if (!r.ok) throw new Error(`NWS ${r.status}`); return r.json(); };
    const pt = (await get(`https://api.weather.gov/points/${p.lat},${p.lon}`)).properties || {};
    if (!pt.forecastGridData) throw new Error('NWS gave no gridpoint data for this point');
    const g = (await get(pt.forecastGridData)).properties || {}, s = BS();
    const d = L.gridDay(g, S.fwa.date, pt.timeZone || undefined, { from: +s.afternoonFrom || 12, to: +s.afternoonTo || 20 });
    const w = S.fwa.wx; for (const k of ['tmax', 'rhmin', 'wind', 'gust', 'wind20', 'skyMin', 'skyMax', 'haines']) if (d[k] != null) w[k] = d[k];
    (S.fwa.src ||= {}).wx = { auto: true, source: `NWS gridpoint forecast ${pt.gridId || ''} ${pt.gridX ?? ''},${pt.gridY ?? ''}`.trim(), at: nowText() };
    renderFwa();
    const miss = d.missing.filter(k => !['haines'].includes(k));
    toast(miss.length ? `Filled in. No NWS value for: ${miss.join(', ')}. Type those if you have them.` : 'Weather filled in from the NWS forecast.', !!miss.length);
  } catch (e) { toast(`The NWS forecast did not load (${e.message || e}). Type the values.`, true, 9000); }
}

// ── Significant fires tab ──────────────────────────────────────────────
const SF_LABELS = { name: 'Fire name', start: 'Start', acres: 'Acres', cause: 'Cause', temp: 'Temperature (°F)', rh: 'Humidity (%)', wind: 'Wind (mph)', gust: 'Gusts (mph)', departments: 'Departments', brush: 'Brush trucks', engines: 'Engines', tenders: 'Tenders', dozers: 'Dozers or graders', air: 'Air support', units: 'Unit numbers' };
async function renderFires() {
  const box = $('#tab-fires'), y = S.fires.year, all = sigfires();
  const years = [...new Set([String(new Date().getFullYear()), ...all.map(f => String(f.start || '').slice(0, 4)).filter(Boolean)])].sort().reverse();
  const shown = all.filter(f => !y || String(f.start || '').startsWith(y)).sort((a, b) => String(b.start).localeCompare(String(a.start)));
  await loadPhotos(shown);
  const wild = store.list('incidents').filter(i => /wild|grass|brush/i.test(i.type || ''));
  const e = S.fires.edit;
  box.innerHTML = `<div class="clsec"><h2>Significant wildland fires</h2>
    <p class="hint">Each fire gets a page in the Fire Weather Analysis. Photos stay on this device (not in Backup), shrunk to under 300 KB.</p>
    <div class="row"><label>Year<select id="sf_year"><option value="">All</option>${years.map(x => `<option ${x === y ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    <label>Add from an incident<select id="sf_inc"><option value="">Pick a wildland fire incident</option>${wild.map(i => `<option value="${esc(i.id)}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled')}</option>`).join('')}</select></label>
    <div class="btns"><button class="primary" id="sf_new">Add a fire</button><button class="small" id="sf_csv">Download CSV</button></div></div>
  </div>
  ${e ? sfForm(e) : ''}
  <div class="clsec">${shown.map(f => { const p = photoCache.get(f.id); return `<div class="ccard" style="--c:${f.exercise ? '#ff9f1c' : '#d99594'}"><div class="ch">${p ? `<img class="thumb" src="${esc(p.url)}" alt="">` : ''}<div class="am"><b>${f.exercise ? '<span class="tag ex">EXERCISE</span> ' : ''}${esc(f.name || 'Unnamed fire')}</b><span>${esc(L.fireWhen(f.start))} · ${f.approx ? '~' : ''}${esc(f.acres || '?')} acres · ${esc(f.cause || 'cause not set')}</span><span>${esc(f.departments || '')}</span></div><div class="btns"><button class="small" data-sfedit="${esc(f.id)}">Edit</button></div></div></div>`; }).join('') || '<p class="hint">No fires recorded for this year.</p>'}</div>`;
}
function sfForm(f) {
  const p = f.id ? photoCache.get(f.id) : null;
  return `<div class="cform" id="sf_form"><h3>${f.id ? 'Edit fire' : 'New fire'}</h3><div class="brph">
    ${['name', 'start', 'acres', 'cause', 'temp', 'rh', 'wind', 'gust', 'departments', 'brush', 'engines', 'tenders', 'dozers', 'air', 'units'].map(k => `<label class="${['departments', 'units'].includes(k) ? 'wide' : ''}">${esc(SF_LABELS[k])}<input data-sff="${k}" ${k === 'start' ? 'type="datetime-local"' : ''} value="${esc(f[k] ?? '')}"></label>`).join('')}</div>
    <label class="chk"><input type="checkbox" data-sff="approx" ${f.approx ? 'checked' : ''}> Acres are approximate</label>
    <label class="chk"><input type="checkbox" data-sff="exercise" ${f.exercise ? 'checked' : ''} ${f.incidentId ? 'disabled' : ''}> This is an exercise fire</label>
    <div class="row">${p ? `<img class="thumb" src="${esc(p.url)}" alt="Fire photo">` : ''}<label>Photo (optional)<input type="file" id="sf_photo" accept="image/*"></label>${p ? '<button class="small" id="sf_nophoto">Remove photo</button>' : ''}</div>
    <div class="btns"><button class="primary" id="sf_save">Save</button><button id="sf_cancel">Cancel</button>${f.id ? '<button class="small" id="sf_del">Delete</button>' : ''}</div></div>`;
}
async function shrinkUnder(file, max) {
  const P = await photosLib(), shrink = fnOf(P, 'shrink'); if (!shrink) throw new Error('Photos are not available in this browser.');
  for (const [side, q] of [[1600, 0.8], [1280, 0.72], [1024, 0.65], [800, 0.6], [640, 0.55]]) { const r = await shrink(file, side, q); if (r.blob.size <= max) return r; }
  throw new Error('That picture could not be made small enough. Try another.');
}

// ── Flyer tab ──────────────────────────────────────────────────────────
function flyerOpts() {
  const s = BS(), bb = store.settings().burnBan;
  return { date: S.flyerDate || (bb?.active && bb.ordered) || today(), hotline: s.hotline, qrUrl: s.qrUrl, qrLabel: s.qrLabel, exercise: ex() };
}
function renderFlyer() {
  const o = flyerOpts(), s = BS();
  $('#tab-flyer').innerHTML = `<div class="clsec"><h2>Bilingual burn ban flyer</h2>
    <p class="hint">English and Spanish side by side, to print and post at local businesses. It prints on one landscape page.</p>
    <div class="brnote warn">${esc(L.SPANISH_NOTE)}</div>
    <div class="brph"><label>Start date<input type="date" id="fl_date" value="${esc(o.date)}"></label>
    <label>Hotline number (saved on this device)<input id="fl_hot" data-s="hotline" value="${esc(s.hotline)}" placeholder="Burn ban hotline"></label>
    <label>QR code link<input id="fl_qr" data-s="qrUrl" type="url" value="${esc(s.qrUrl)}" placeholder="https://"></label>
    <label>QR code label<input data-s="qrLabel" value="${esc(s.qrLabel)}"></label></div>
    <div class="btns"><button id="fl_print">Print</button><button id="fl_pdf">Download PDF</button></div>
  </div><div class="clsec"><div id="fl_prev">${L.flyerHtml(o)}</div></div>`;
}

// ── Templates tab ──────────────────────────────────────────────────────
function renderTemplates() {
  const box = $('#tab-templates'), e = S.tplEdit;
  box.innerHTML = `<div class="clsec"><h2>Templates</h2><p class="hint">Shipped templates cannot be changed: make a copy and change the copy. Placeholders are words in {braces}; each has a label and, if it can, a place it fills in from.</p>
    ${templates().map(t => `<div class="ccard" style="--c:${L.isShipped(t) ? '#4cc9f0' : '#2ee6a6'}"><div class="ch"><div class="am"><b>${esc(t.title)} ${L.isShipped(t) ? '<span class="tag ship">shipped</span>' : '<span class="tag">yours</span>'}${t.draft ? ' <span class="tag draft">draft</span>' : ''}</b><span>${esc(t.note || '')}</span><span>${(t.sections || []).length} sections · for ${(t.audiences || []).map(a => esc(L.AUDIENCES[a] || a)).join(', ') || 'everyone'}</span></div>
      <div class="btns"><button class="small" data-tuse="${esc(t.id)}">Use</button><button class="small" data-tcopy="${esc(t.id)}">Make a copy</button>${L.isShipped(t) ? '' : `<button class="small" data-tedit="${esc(t.id)}">Edit</button><button class="small" data-tdel="${esc(t.id)}">Delete</button>`}</div></div></div>`).join('')}
  </div>${e ? tplForm(e) : ''}`;
  if (e) for (const sec of e.sections) mountTplEditor(sec);
}
function tplForm(t) {
  const keys = L.usedKeys(t), phs = keys.map(k => (t.placeholders || []).find(p => p.key === k) || { key: k, label: k, type: 'text' });
  const audBox = (sel, attr) => Object.entries(L.AUDIENCES).map(([k, v]) => `<label class="chk"><input type="checkbox" ${attr}="${k}" ${sel.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('');
  return `<div class="cform" id="t_form"><h3>Edit template</h3>
    <div class="brph"><label>Title<input id="t_title" value="${esc(t.title)}"></label><label class="wide">Subject<input id="t_subj" value="${esc(t.subject)}"></label></div>
    <div class="flbl">Usually for</div><div class="brpick">${audBox(t.audiences || [], 'data-taud')}</div>
    <div class="flbl">Sections</div>
    ${t.sections.map((sec, i) => `<div class="brsec"><div class="brph"><label>Heading (optional)<input data-tsh="${i}" value="${esc(sec.heading || '')}"></label></div>
      <div class="hint">For (none ticked: everyone)</div><div class="brpick">${Object.entries(L.AUDIENCES).map(([k, v]) => `<label class="chk"><input type="checkbox" data-tsa="${i}" value="${k}" ${sec.audiences?.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <div class="ed" id="ted_${i}"></div><div class="btns"><button class="small" data-tsup="${i}">Move up</button><button class="small" data-tsdel="${i}">Remove section</button></div></div>`).join('')}
    <div class="btns"><button class="small" id="t_addsec">Add a section</button></div>
    <div class="flbl">Placeholders</div>
    ${phs.length ? `<div class="brscroll"><table class="brt"><tr><th>{key}</th><th>Label</th><th>Type</th><th>Fills in from</th><th>Starting value</th></tr>${phs.map(p => `<tr><td>{${esc(p.key)}}</td><td><input data-tpl="${esc(p.key)}" value="${esc(p.label || '')}"></td><td><select data-tpt="${esc(p.key)}">${['text', 'date', 'number', 'url', 'email', 'list', 'html'].map(x => `<option ${p.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td><select data-tpf="${esc(p.key)}"><option value="">Typed each time</option>${FROMS.map(([k, v]) => `<option value="${k}" ${p.from === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></td><td><input data-tpd="${esc(p.key)}" value="${esc(Array.isArray(p.default) ? p.default.join(' / ') : (p.default ?? ''))}"></td></tr>`).join('')}</table></div>` : '<p class="hint">No {placeholders} in the subject or sections.</p>'}
    <label class="chk"><input type="checkbox" id="t_draft" ${t.draft ? 'checked' : ''}> Mark as a draft (reminds you to edit before use)</label>
    <div class="btns"><button class="primary" id="t_save">Save template</button><button id="t_cancel">Cancel</button></div></div>`;
}
const FROMS = [['today', 'Today'], ['agency.county', 'County (Agency settings)'], ['burnban.start', 'Burn ban start'], ['kbdi.avg', 'KBDI average'], ['kbdi.max', 'KBDI high'], ['fwa.ercPct', 'ERC percentile (analysis)'], ['fwa.level', 'Fire danger (analysis)'], ['plan.category', 'Response category (analysis)'], ['plan.actions', 'Plan actions (analysis)'], ['fwa.dayDate', 'Analysis date'], ['fwa.html', 'Whole analysis'], ['settings.signEmail', 'Sign request email (Settings)'], ['settings.permitSystem', 'Permit system (Settings)'], ['settings.violatorForm', 'Violator form link (Settings)'], ['settings.hotline', 'Hotline (Settings)'], ['settings.qrUrl', 'Outdoor burning link (Settings)']];
async function mountTplEditor(sec) {
  const host = $(`#ted_${S.tplEdit.sections.indexOf(sec)}`); if (!host) return;
  const R = await richtext(), ce = fnOf(R, 'createEditor');
  if (!ce) { host.innerHTML = `<textarea rows="6">${esc(sec.body)}</textarea>`; host.firstChild.addEventListener('input', (e) => { sec.body = e.target.value; }); return; }
  const ed = ce(host, { html: L.sanitize(sec.body), label: sec.heading || 'Section', minRows: 4 });
  host.addEventListener('input', () => { sec.body = ed.html(); });
}
function readTplForm() {
  const t = S.tplEdit; if (!t) return;
  t.title = $('#t_title')?.value.trim() || t.title; t.subject = $('#t_subj')?.value ?? t.subject;
  t.audiences = $$('[data-taud]').filter(x => x.checked).map(x => x.dataset.taud);
  t.draft = !!$('#t_draft')?.checked;
  t.sections.forEach((sec, i) => { const h = $(`[data-tsh="${i}"]`); if (h) sec.heading = h.value; sec.audiences = $$(`[data-tsa="${i}"]`).filter(x => x.checked).map(x => x.value); });
  const keys = L.usedKeys(t), old = new Map((t.placeholders || []).map(p => [p.key, p]));
  t.placeholders = keys.map(k => {
    const p = { ...(old.get(k) || { key: k, type: 'text' }) };
    const lab = $(`[data-tpl="${CSS.escape(k)}"]`), ty = $(`[data-tpt="${CSS.escape(k)}"]`), fr = $(`[data-tpf="${CSS.escape(k)}"]`), df = $(`[data-tpd="${CSS.escape(k)}"]`);
    if (lab) p.label = lab.value.trim() || k; if (ty) p.type = ty.value; if (fr) { if (fr.value) p.from = fr.value; else delete p.from; }
    if (df) { const v = df.value; if (p.type === 'list' && Array.isArray(old.get(k)?.default) && v === old.get(k).default.join(' / ')) { /* unchanged */ } else if (v === '') delete p.default; else p.default = p.type === 'list' ? v.split(' / ') : v; }
    return p;
  });
}

// ── Lists tab ──────────────────────────────────────────────────────────
function renderLists() {
  const box = $('#tab-lists'), e = S.listEdit;
  box.innerHTML = `<div class="clsec"><h2>Distribution lists</h2>
    <p class="hint">Who gets each kind of briefing. Each entry can have an email address, an in-system name (for Messages) and a partner agency (for shared bulletins). Saved on this device.</p>
    <div class="btns"><button class="primary" id="l_new">New list</button><button class="small" id="l_csv">Download CSV</button><label class="small" style="display:inline-flex;flex-direction:row;align-items:center;gap:6px;margin:0">Import CSV<input type="file" id="l_imp" accept=".csv,text/csv" style="width:auto"></label></div>
    <p class="hint">CSV columns: ${esc(L.LIST_COLS.join(', '))}. Rows join the list with the same name, or make a new one.</p>
    ${lists().map(l => { const r = L.reach([l]); return `<div class="ccard"><div class="ch"><div class="am"><b>${esc(l.name)}</b><span>${esc(L.AUDIENCES[l.audience] || 'No audience')} · ${(l.entries || []).length} entries · ${r.emails.length} email · ${r.names.length} in-system · ${r.agencies.length} agencies</span></div><div class="btns"><button class="small" data-ledit="${esc(l.id)}">Edit</button></div></div></div>`; }).join('')}
  </div>${e ? listForm(e) : ''}`;
}
function listForm(l) {
  return `<div class="cform" id="l_form"><h3>${esc(l.name || 'New list')}</h3>
    <div class="brph"><label>Name<input id="l_name" value="${esc(l.name)}"></label><label>Audience (picks its sections)<select id="l_aud"><option value="">None (every section)</option>${Object.entries(L.AUDIENCES).map(([k, v]) => `<option value="${k}" ${l.audience === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
    <div class="brscroll"><table class="brt"><tr><th>Organization</th><th>Role</th><th>Email</th><th>In-system name</th><th></th></tr>
    ${(l.entries || []).map((x, i) => `<tr><td><input data-le="${i}" data-k="org" value="${esc(x.org || '')}" aria-label="Organization">${x.ref ? `<span class="hint">${esc(x.ref.kind)}</span>` : ''}</td><td><input data-le="${i}" data-k="role" value="${esc(x.role || '')}" aria-label="Role"></td><td><input data-le="${i}" data-k="email" type="email" value="${esc(x.email || '')}" aria-label="Email">${x.email && !L.validEmail(x.email) ? '<span class="brblank">Check this address</span>' : ''}</td><td><input data-le="${i}" data-k="inSystem" list="dirNames" value="${esc(x.inSystem || '')}" aria-label="In-system name"></td><td><button class="small" data-ledel="${i}">Remove</button></td></tr>`).join('')}</table></div>
    <div class="btns"><button class="small" id="l_add">Add a row</button><button class="small" id="l_fd">Add fire departments</button><button class="small" id="l_dir">Add names from Messages</button><button class="small" id="l_ag">Add partner agencies</button><button class="small" id="l_ppl">Add people from Readiness</button></div>
    <p class="hint">Fire departments and partner agencies come in without email addresses: add the address each one wants briefings at.</p>
    <div class="btns"><button class="primary" id="l_save">Save list</button><button id="l_cancel">Cancel</button>${store.get('brieflists', l.id) ? '<button class="small" id="l_del">Delete list</button>' : ''}</div></div>`;
}
function readListForm() {
  const l = S.listEdit; if (!l) return;
  l.name = $('#l_name')?.value.trim() ?? l.name; l.audience = $('#l_aud')?.value ?? l.audience;
  for (const inp of $$('[data-le]')) { const e = l.entries[+inp.dataset.le]; if (e) e[inp.dataset.k] = inp.value.trim(); }
}
function addEntries(rows) {
  readListForm(); const l = S.listEdit, seen = new Set(l.entries.map(e => (e.ref ? `${e.ref.kind}:${e.ref.id}` : `${e.org}|${e.inSystem}`).toLowerCase()));
  let n = 0;
  for (const r of rows) { const k = (r.ref ? `${r.ref.kind}:${r.ref.id}` : `${r.org}|${r.inSystem}`).toLowerCase(); if (seen.has(k)) continue; seen.add(k); l.entries.push({ id: uid(), org: '', role: '', email: '', inSystem: '', ...r }); n++; }
  renderLists(); toast(n ? `Added ${n}.` : 'Nothing new to add.');
}

// ── Sent tab ───────────────────────────────────────────────────────────
function renderSent() {
  const b = store.list('briefings').sort((x, y) => String(y.lastAt || y.at).localeCompare(String(x.lastAt || x.at)));
  $('#tab-sent').innerHTML = `<div class="clsec"><h2>Prepared briefings</h2>
    <p class="hint">What was prepared here and how. An email file is not proof of sending: the Toolkit cannot see your email program. Names are typed, not verified.</p>
    <div class="btns"><button class="small" id="s_csv">Download CSV</button></div>
    <div class="brscroll"><table class="brt"><tr><th>When</th><th>Subject</th><th>How</th><th>Lists</th><th>By</th></tr>
    ${b.map(x => `<tr><td>${esc(new Date(x.lastAt || x.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${x.exercise ? '<span class="tag ex">EXERCISE</span> ' : ''}${esc(x.subject)}</td><td>${esc((x.methods || []).map(m => L.METHODS[m] || m).join(', '))}</td><td>${esc((x.lists || []).map(l => l.name).join(', '))} <span class="hint">(${x.count || 0})</span></td><td>${esc(x.by || '')}${x.by ? ' <span class="tag typed">typed</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="hint">Nothing yet.</td></tr>'}</table></div>
  </div><div class="clsec"><h2>Shared bulletins</h2><div id="s_bull"><p class="hint">Bulletins live on the shared server. <button class="small" id="s_load">Load bulletins</button></p></div></div>`;
}
async function loadBulletins() {
  const box = $('#s_bull'); box.innerHTML = '<p class="hint">Loading...</p>';
  const { C, err } = await cloudReady(); if (err) { box.innerHTML = `<p class="hint">${esc(err)}</p>`; return; }
  try {
    const mine = C.pickAgency(await C.myAgencies());
    const rows = await C.select('bulletins', q => q.is('deleted_at', null).order('created_at', { ascending: false }).limit(50));
    const u = await C.user();
    const reads = await C.select('bulletin_reads', q => q.eq('user_id', u.id)).catch(() => []);
    const readSet = new Set(reads.map(r => r.bulletin_id));
    const sent = rows.filter(r => mine && r.agency_id === mine.agency_id), got = rows.filter(r => !mine || r.agency_id !== mine.agency_id);
    const readers = {};
    for (const r of sent.slice(0, 20)) readers[r.id] = await C.rpc('bulletin_readers', { bulletin: r.id }).catch(() => []);
    box.innerHTML = `<h3>Sent by your agency</h3>${sent.map(r => `<div class="brmsg"><h3>${r.exercise ? '<span class="tag ex">EXERCISE</span> ' : ''}${esc(r.title)}</h3><div class="brmeta">${esc(new Date(r.created_at).toLocaleString())} · by ${esc(r.sent_by_name || 'unknown')} (typed) · opened by ${(readers[r.id] || []).length ? (readers[r.id] || []).map(x => `${esc(x.display_name || 'a member')} (${esc(new Date(x.read_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))})`).join(', ') : 'nobody yet'}</div><p class="hint">Opened means the person opened it here. It does not show who else saw it.</p><button class="small" data-bwd="${esc(r.id)}">Withdraw</button></div>`).join('') || '<p class="hint">None.</p>'}
      <h3>Received</h3>${got.map(r => `<div class="brmsg"><h3>${r.exercise ? '<span class="tag ex">EXERCISE</span> ' : ''}${esc(r.title)} ${readSet.has(r.id) ? '<span class="tag">opened</span>' : ''}</h3><div class="brmeta">${esc(new Date(r.created_at).toLocaleString())} · by ${esc(r.sent_by_name || 'unknown')} (typed)</div><details data-bopen="${esc(r.id)}"><summary>Open</summary><div class="paper">${L.sanitize(r.body_html)}</div></details></div>`).join('') || '<p class="hint">None.</p>'}`;
    S.bulletins = { C };
  } catch (e) { box.innerHTML = `<p class="hint">${esc(L.missingTable(e) ? 'Shared bulletins need the server update.' : `Could not load bulletins: ${e.message || e}`)}</p>`; }
}

// ── Settings tab ───────────────────────────────────────────────────────
function renderSettings() {
  const s = BS(), inp = (k, label, o = {}) => `<label class="${o.wide ? 'wide' : ''}">${esc(label)}${o.area ? `<textarea data-s="${k}" rows="${o.rows || 3}">${esc(s[k])}</textarea>` : `<input data-s="${k}" type="${o.type || 'text'}" value="${esc(s[k])}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`}</label>`;
  $('#tab-settings').innerHTML = `<div class="clsec"><h2>Sender and signature</h2>
    <p class="hint">Saved in this browser on this device, never in the Toolkit's code. Phone numbers and personal contact details belong here only. They go into the signature, letterhead and flyer.</p>
    <div class="brph">${inp('senderName', 'Name')}${inp('senderTitle', 'Title')}${inp('office', 'Office (one line each)', { area: true, rows: 2 })}${inp('address', 'Address', { area: true, rows: 2 })}
    ${inp('phone1Label', 'Phone 1 label')}${inp('phone1', 'Phone 1', { type: 'tel' })}${inp('phone2Label', 'Phone 2 label')}${inp('phone2', 'Phone 2', { type: 'tel' })}
    ${inp('email', 'Your email (the From line)', { type: 'email' })}${inp('signature', 'Signature (replaces the lines above if filled)', { area: true, wide: true })}${inp('disclaimer', 'Disclaimer (optional)', { area: true, wide: true, rows: 2 })}</div>
    <label class="chk"><input type="checkbox" data-s="toSender" ${s.toSender ? 'checked' : ''}> Put my own address on the To line (everyone else stays on Bcc)</label>
    <div class="flbl">Logos (letterhead, left and right)</div>
    <div class="row">${['logoL', 'logoR'].map(k => `<label>${k === 'logoL' ? 'Left logo' : 'Right logo'}${s[k] ? `<img class="logoprev" src="${esc(s[k])}" alt="">` : ''}<input type="file" accept="image/*" data-logo="${k}">${s[k] ? `<button class="small" data-nologo="${k}">Remove</button>` : ''}</label>`).join('')}</div>
    <p class="hint">Shrunk to a small JPEG under ${Math.round(L.LOGO_MAX_BYTES / 1000)} KB.</p>
  </div>
  <div class="clsec"><h2>Burn ban details</h2><div class="brph">
    ${inp('hotline', 'Burn ban hotline (flyer)', { type: 'tel' })}${inp('qrUrl', 'Outdoor burning rules link (flyer QR)', { type: 'url', ph: 'https://' })}${inp('qrLabel', 'QR label')}
    ${inp('permitsUrl', 'Permits link (QR)', { type: 'url', ph: 'https://' })}${inp('violatorForm', 'Report a violator form link', { type: 'url', ph: 'https://' })}${inp('signEmail', 'Email for sign requests', { type: 'email' })}${inp('permitSystem', 'Permit system name')}</div></div>
  <div class="clsec"><h2>Fire Weather Analysis</h2><div class="brph">
    ${inp('lat', 'Forecast point latitude', { ph: store.settings().wildland?.lat ? `Wildland Fire: ${store.settings().wildland.lat}` : '' })}${inp('lon', 'Forecast point longitude', { ph: store.settings().wildland?.lon ? `Wildland Fire: ${store.settings().wildland.lon}` : '' })}
    <label>Afternoon from (hour, 0 to 23)<input data-s="afternoonFrom" inputmode="numeric" value="${esc(s.afternoonFrom)}"></label><label>Afternoon to<input data-s="afternoonTo" inputmode="numeric" value="${esc(s.afternoonTo)}"></label></div>
    <div class="flbl">Fire danger stations</div>
    <div class="brph"><label class="wide">Stations to use, by station number, first one used first (leave blank for the nearest 3)<input data-nf="stations" value="${esc(nfSettings().stations || '')}" placeholder="For example 419703, 419701" inputmode="numeric"></label></div>
    <div class="btns"><button class="small" id="s_nfnear">Show the nearest stations</button></div><div id="s_nflist" class="hint"></div>
    <p class="hint">Texas places use Texas A&amp;M Forest Service stations (fuel model V/Y); other places use USFS FEMS weather stations (fuel model Y). The two give different numbers for the same station, so they are never mixed. Also used on the Wildland Fire page.</p>
    <div class="flbl">Page one maps</div><div class="brph">${L.TFS_MAPS.map((m, i) => `<label class="wide">${esc(m.label)}<input data-map="${i}" type="url" value="${esc(s.maps[i] || '')}"></label>`).join('')}</div>
    <div class="flbl">Links</div><div class="brph">${Object.keys(L.DEFAULT_LINKS).map(k => `<label class="wide">${esc(L.LINK_LABELS[k] || k)}<input data-link="${k}" type="url" value="${esc(s.links[k] || '')}" placeholder="https://"></label>`).join('')}</div>
  </div>`;
}
async function shrinkLogo(file) {
  const P = await photosLib(), shrink = fnOf(P, 'shrink'); if (!shrink) throw new Error('Pictures are not available in this browser.');
  for (const [side, q] of [[400, 0.85], [300, 0.8], [220, 0.75], [160, 0.7]]) {
    const r = await shrink(file, side, q);
    if (r.blob.size <= L.LOGO_MAX_BYTES * 0.74) return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('Could not read the picture.')); fr.readAsDataURL(r.blob); });
  }
  throw new Error('That logo could not be made small enough.');
}

// ── tabs and events ────────────────────────────────────────────────────
const RENDER = { compose: renderCompose, fwa: renderFwa, fires: renderFires, flyer: renderFlyer, templates: renderTemplates, lists: renderLists, sent: renderSent, settings: renderSettings };
function showTab(tab) {
  if (!RENDER[tab]) tab = 'compose';
  S.tab = tab;
  for (const b of $$('.brtabs [data-tab]')) { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false'); }
  for (const s of $$('.brtab')) s.classList.toggle('hidden', s.id !== `tab-${tab}`);
  const u = new URL(location.href); u.searchParams.set('tab', tab); history.replaceState(null, '', u);
  Promise.resolve(RENDER[tab]()).catch(fail);
}
const render = () => { renderTop(); showTab(S.tab); };

$('.brtabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
$('#inc').addEventListener('change', (e) => {
  S.inc = e.target.value; if (S.inc) store.saveSettings({ lastIncident: S.inc });
  const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); else u.searchParams.delete('incident'); history.replaceState(null, '', u);
  S.c.session = null; render();
});
$('#me').addEventListener('change', (e) => { setCurrentUser(e.target.value.trim()); });
$('#exDay').addEventListener('change', (e) => { store.saveSettings({ briefingsExercise: e.target.checked }); S.c.session = null; render(); });

// Compose events
const C$ = $('#tab-compose');
C$.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'c_tpl') { S.c = { ...S.c, tplId: t.value, values: {}, manual: {}, picked: null, overrides: {}, attOff: {}, session: null, editing: {} }; return renderCompose(); }
  if (t.id === 'c_fwa') { S.c.fwaId = t.value; return renderCompose(); }
  if (t.dataset.pick) { t.checked ? S.c.picked.add(t.dataset.pick) : S.c.picked.delete(t.dataset.pick); return renderCompose(); }
  if (t.name === 'c_mode') { S.c.mode = t.value; return renderCompose(); }
  if (t.dataset.secon) { const o = S.c.overrides[t.dataset.secon] ||= {}; o.off = !t.checked; return renderPreview(tplOf()); }
  if (t.dataset.att != null) { S.c.attOff[t.dataset.att] = !t.checked; return; }
  if (t.dataset.ph) return renderCompose();
  if (t.id === 'c_files') {
    for (const f of t.files) { if (f.size > 15e6) { toast(`${f.name} is over 15 MB. Email programs often refuse files that big.`, true); continue; } S.c.files.push({ name: f.name, type: f.type || 'application/octet-stream', bytes: await blobBytes(f) }); }
    return renderCompose();
  }
});
C$.addEventListener('input', (e) => {
  const t = e.target; if (!t.dataset.ph) return;
  const tp = tplOf(), p = (tp.placeholders || []).find(x => x.key === t.dataset.ph);
  S.c.values[t.dataset.ph] = p?.type === 'list' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value;
  S.c.manual[t.dataset.ph] = true;
  renderPreview(tp);
});
C$.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 'c_reset') { S.c.values = {}; S.c.manual = {}; return renderCompose(); }
    if (b.id === 'c_new') { S.c = { ...S.c, values: {}, manual: {}, picked: null, overrides: {}, files: [], attOff: {}, session: null, editing: {} }; toast('Started a new briefing.'); return renderCompose(); }
    if (b.id === 'c_eml') return await doEml();
    if (b.dataset.eml1 != null) return await doEml(+b.dataset.eml1);
    if (b.id === 'c_insys') return doInSystem();
    if (b.id === 'c_bull') return await doBulletin();
    if (b.dataset.copy != null) return await doCopy(+b.dataset.copy);
    if (b.dataset.mailto != null) return doMailto(+b.dataset.mailto);
    if (b.dataset.secedit) { S.c.editing[b.dataset.secedit] = !S.c.editing[b.dataset.secedit]; return renderCompose(); }
    if (b.dataset.secundo) { delete S.c.overrides[b.dataset.secundo]?.body; S.c.editing[b.dataset.secundo] = false; return renderCompose(); }
    if (b.dataset.unfile != null) { S.c.files.splice(+b.dataset.unfile, 1); return renderCompose(); }
  } catch (err) { fail(err); }
});

// FWA events
const F$ = $('#tab-fwa');
/** A value the user changed is no longer "auto": mark it typed (the chip changes on the next render). */
function markTyped(path, { fromClass = false } = {}) {
  const key = /^fuel\.kbdi/.test(path) ? 'kbdi' : path, s = S.fwa.src?.[key];
  if (s?.auto) {
    S.fwa.src[key] = { typed: true, was: s.source || '' };
    // a typed value must not keep the source's class beside it: clear the class for the user to pick
    const cl = { 'fuel.erc': 'fuel.ercClass', 'fuel.bi': 'fuel.biClass', 'fuel.fm10': 'fuel.levels.fm10', 'fuel.fm100': 'fuel.levels.fm100', 'fuel.fm1000': 'fuel.levels.fm1000', 'fuel.dryness': 'fuel.levels.dryness' }[path];
    if (cl && !fromClass) { setPath(S.fwa, cl, ''); const sel = F$.querySelector(`select[data-fp="${cl}"]`); if (sel) sel.value = ''; } const lab = F$.querySelector(`[data-fp="${CSS.escape(path)}"]`)?.closest('label')?.querySelector('.lh'); if (lab) { lab.querySelector('.tag.auto')?.replaceWith(Object.assign(document.createElement('span'), { className: 'tag typed', textContent: 'typed' })); lab.querySelector('.src')?.remove(); } }
}
F$.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.fp && t.tagName !== 'SELECT') { const v = t.value.trim(); setPath(S.fwa, t.dataset.fp, v); const g = t.dataset.fp.split('.'); if (g[0] === 'wx' && S.fwa.src?.wx) S.fwa.src.wx.edited = true; markTyped(t.dataset.fp); return fwaChanged(); }
  if (t.id === 'f_acts') { S.fwa.response = { ...(S.fwa.response || {}), actions: t.value.split('\n').map(x => x.trim()).filter(Boolean), source: 'manual' }; return fwaChanged(); }
});
F$.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'f_date') { if (!t.value) return; S.fwa = fwaFor(t.value); S.fd = null; return renderFwa(); }
  if (t.dataset.fp && t.tagName === 'SELECT') { setPath(S.fwa, t.dataset.fp, t.value ? +t.value : ''); markTyped(t.dataset.fp.replace(/^fuel\.levels\./, 'fuel.').replace(/^fuel\.(erc|bi)Class$/, 'fuel.$1'), { fromClass: true }); return fwaChanged(); }
  if (t.dataset.circ) { (S.fwa.circ ||= {})[t.dataset.circ] = t.checked; return fwaChanged(); }
  if (t.id === 'f_rf') { S.fwa.redFlag = t.checked; return fwaChanged(); }
  if (t.id === 'f_cat') { S.fwa.response = { ...(S.fwa.response || {}), category: t.value, source: 'manual', reasons: [] }; return renderFwa(); }
  if (t.dataset.sf) { const cur = firesOf(S.fwa).map(f => f.id).filter(id => id !== t.dataset.sf); S.fwa.sigfireIds = t.checked ? [...cur, t.dataset.sf] : cur; return renderFwaPreview(); }
});
F$.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.nfdrs) { const n = +b.dataset.nfdrs; S.fwa.nfdrs = S.fwa.nfdrs === n ? null : n; S.fwa.nfdrsSrc = ''; if (S.fwa.src?.nfdrs) S.fwa.src.nfdrs = { typed: true }; return renderFwa(); }
    if (b.id === 'f_fdget') return await fwaFireData();
    if (b.id === 'f_plan') return await fwaPlan();
    if (b.id === 'f_kbdi') return await fwaKbdi();
    if (b.id === 'f_nws') return await fwaNws();
    if (b.id === 'f_save') { saveFwa(); toast('Saved.'); return renderFwa(); }
    if (b.id === 'f_print') { await loadPhotos(firesOf(S.fwa)); return printHtml(fwaBody(S.fwa).html); }
    if (b.id === 'f_pdf') { await loadPhotos(firesOf(S.fwa)); download(`Fire Weather Analysis ${S.fwa.date}.pdf`, fwaPdf(S.fwa), 'application/pdf'); return toast('PDF downloaded. Outside map pictures are links in the PDF.'); }
    if (b.id === 'f_mail') { const r = saveFwa({ quiet: true }); S.c = { ...S.c, tplId: 'shipped-fwa', fwaId: r.id, values: {}, manual: {}, picked: null, overrides: {}, attOff: {}, session: null, editing: {} }; return showTab('compose'); }
    if (b.id === 'f_csv') return download(`Fire Weather Analyses ${today()}.csv`, L.analysesCsv(analyses()), 'text/csv');
    if (b.dataset.fopen) { const a = store.get('fwanalyses', b.dataset.fopen); if (a) { S.fwa = JSON.parse(JSON.stringify(a)); S.fd = null; renderFwa(); } }
  } catch (err) { fail(err); }
});

// Fires events
const SF$ = $('#tab-fires');
SF$.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'sf_year') { S.fires.year = t.value; return renderFires(); }
  if (t.id === 'sf_inc' && t.value) {
    const inc = incOf(t.value);
    S.fires.edit = L.sigfireFromIncident(inc, { depts: store.list('firedepts'), statuses: store.list('firestatus'), mutual: store.list('firemutual') });
    toast('Filled in from the incident. Add acres, cause and weather.'); return renderFires();
  }
  if (t.dataset.sff) { S.fires.edit[t.dataset.sff] = t.type === 'checkbox' ? t.checked : t.value; return; }
  if (t.id === 'sf_photo' && t.files[0]) { try { S.fires.photo = await shrinkUnder(t.files[0], L.PHOTO_MAX_BYTES); toast(`Photo ready (${Math.round(S.fires.photo.blob.size / 1024)} KB). Save to keep it.`); } catch (err) { fail(err); } }
});
SF$.addEventListener('input', (e) => { const t = e.target; if (t.dataset.sff && t.type !== 'checkbox') S.fires.edit[t.dataset.sff] = t.value; });
SF$.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 'sf_new') { S.fires.edit = { ...L.blankSigfire(), exercise: ex() }; S.fires.photo = null; return renderFires(); }
    if (b.dataset.sfedit) { S.fires.edit = { ...store.get('sigfires', b.dataset.sfedit) }; S.fires.photo = null; return renderFires(); }
    if (b.id === 'sf_cancel') { S.fires.edit = null; return renderFires(); }
    if (b.id === 'sf_save') {
      const f = S.fires.edit; if (!String(f.name || '').trim()) return toast('Give the fire a name.', true);
      const inc = f.incidentId ? incOf(f.incidentId) : null; if (inc) f.exercise = !!inc.exercise;
      const rec = store.put('sigfires', f);
      if (S.fires.photo) {
        const P = await photosLib();
        for (const old of await P.listPhotos(`sigfire:${rec.id}`)) await P.deletePhoto(old.id);
        await P.addPhoto(`sigfire:${rec.id}`, S.fires.photo, { caption: rec.name }); photoCache.delete(rec.id);
      }
      if (!f.id) logEntry(`${rec.exercise ? 'EXERCISE: ' : ''}Significant wildland fire recorded: ${rec.name}${rec.acres ? `, ${rec.approx ? 'about ' : ''}${rec.acres} acres` : ''}${me() ? `, by ${me()} (typed)` : ''}.`, { extra: { sigfire: rec.id } });
      S.fires.edit = null; S.fires.photo = null; toast('Saved.'); return renderFires();
    }
    if (b.id === 'sf_nophoto') { const P = await photosLib(); for (const old of await P.listPhotos(`sigfire:${S.fires.edit.id}`)) await P.deletePhoto(old.id); photoCache.delete(S.fires.edit.id); return renderFires(); }
    if (b.id === 'sf_del') { if (!confirm('Delete this fire? Its photo is deleted too.')) return; const id = S.fires.edit.id; store.remove('sigfires', id); const P = await photosLib(); for (const old of await (P.listPhotos?.(`sigfire:${id}`) || [])) await P.deletePhoto(old.id); photoCache.delete(id); S.fires.edit = null; return renderFires(); }
    if (b.id === 'sf_csv') { const P = await photosLib(); const m = fnOf(P, 'photoCounts') ? await P.photoCounts() : new Map(); const ids = new Set(sigfires().filter(f => m.get(`sigfire:${f.id}`)).map(f => f.id)); return download(`Significant Fires ${today()}.csv`, L.sigfiresCsv(sigfires(), ids), 'text/csv'); }
  } catch (err) { fail(err); }
});

// Flyer events
const FL$ = $('#tab-flyer');
FL$.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'fl_date') S.flyerDate = t.value;
  if (t.dataset.s) saveBS({ [t.dataset.s]: t.value.trim() });
  $('#fl_prev').innerHTML = L.flyerHtml(flyerOpts());
});
FL$.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'fl_print') return printHtml(L.flyerHtml(flyerOpts()), { flyer: true });
  if (b.id === 'fl_pdf') { download(`Burn Ban Flyer ${flyerOpts().date}.pdf`, L.flyerPdf(flyerOpts()), 'application/pdf'); toast(`PDF downloaded. ${L.SPANISH_NOTE}`); }
});

// Templates events
const T$ = $('#tab-templates');
T$.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tuse) { S.c = { ...S.c, tplId: b.dataset.tuse, values: {}, manual: {}, picked: null, overrides: {}, attOff: {}, session: null, editing: {} }; return showTab('compose'); }
  if (b.dataset.tcopy) { const src = store.get('brieftemplates', b.dataset.tcopy); const c = store.put('brieftemplates', L.copyTemplate(src, uid())); S.tplEdit = JSON.parse(JSON.stringify(c)); toast('Copied. Change the copy below.'); return renderTemplates(); }
  if (b.dataset.tedit) { S.tplEdit = JSON.parse(JSON.stringify(store.get('brieftemplates', b.dataset.tedit))); return renderTemplates(); }
  if (b.dataset.tdel) { if (confirm('Delete this template?')) { store.remove('brieftemplates', b.dataset.tdel); if (S.c.tplId === b.dataset.tdel) S.c.tplId = ''; S.tplEdit = null; } return renderTemplates(); }
  if (b.id === 't_cancel') { S.tplEdit = null; return renderTemplates(); }
  if (b.id === 't_addsec') { readTplForm(); S.tplEdit.sections.push({ id: uid().slice(0, 8), heading: '', audiences: [], body: '<p></p>' }); return renderTemplates(); }
  if (b.dataset.tsdel != null) { readTplForm(); S.tplEdit.sections.splice(+b.dataset.tsdel, 1); return renderTemplates(); }
  if (b.dataset.tsup != null) { readTplForm(); const i = +b.dataset.tsup; if (i > 0) { const s = S.tplEdit.sections; [s[i - 1], s[i]] = [s[i], s[i - 1]]; } return renderTemplates(); }
  if (b.id === 't_save') {
    readTplForm(); const t = S.tplEdit; if (L.isShipped(t)) return toast('Shipped templates cannot be changed. Make a copy.', true);
    t.sections = t.sections.map(s => ({ ...s, body: L.sanitize(s.body) }));
    store.put('brieftemplates', { ...t, source: 'user' }); S.tplEdit = null; toast('Template saved.'); return renderTemplates();
  }
});
T$.addEventListener('change', (e) => { if (e.target.dataset.tpt || e.target.dataset.tpf) readTplForm(); });

// Lists events
const L$ = $('#tab-lists');
L$.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 'l_new') { S.listEdit = { id: uid(), name: 'New list', audience: '', entries: [] }; return renderLists(); }
    if (b.dataset.ledit) { S.listEdit = JSON.parse(JSON.stringify(store.get('brieflists', b.dataset.ledit))); S.listEdit.entries ||= []; return renderLists(); }
    if (b.id === 'l_cancel') { S.listEdit = null; return renderLists(); }
    if (b.id === 'l_add') { readListForm(); S.listEdit.entries.push({ id: uid(), org: '', role: '', email: '', inSystem: '' }); return renderLists(); }
    if (b.dataset.ledel != null) { readListForm(); S.listEdit.entries.splice(+b.dataset.ledel, 1); return renderLists(); }
    if (b.id === 'l_save') {
      readListForm(); const l = S.listEdit; if (!l.name) return toast('Give the list a name.', true);
      l.entries = l.entries.filter(x => x.org || x.email || x.inSystem || x.role);
      store.put('brieflists', l); S.listEdit = null; if (S.c.picked) S.c.picked = new Set([...S.c.picked]); toast('List saved.'); return renderLists();
    }
    if (b.id === 'l_del') { if (confirm('Delete this list?')) { store.remove('brieflists', S.listEdit.id); S.c.picked?.delete(S.listEdit.id); S.listEdit = null; } return renderLists(); }
    if (b.id === 'l_fd') return addEntries(store.list('firedepts').map(d => ({ org: d.name || d.short || 'Fire department', role: 'Fire department', ref: { kind: 'firedept', id: d.id, label: d.name } })));
    if (b.id === 'l_dir') return addEntries(directory().names.map(n => ({ org: '', role: '', inSystem: n })));
    if (b.id === 'l_ag' || b.id === 'l_ppl') {
      const { C, err } = await cloudReady(); if (err) return toast(err, true);
      if (b.id === 'l_ag') { const rows = await C.select('agencies', q => q.order('name')); const mine = C.pickAgency(await C.myAgencies()); return addEntries(rows.filter(r => r.id !== mine?.agency_id).map(r => ({ org: r.name, role: C.AGENCY_KINDS?.[r.kind] || '', ref: { kind: 'agency', id: r.id, label: r.name } }))); }
      const rows = await C.select('people', q => q.is('deleted_at', null).order('name')); return addEntries(rows.map(r => ({ org: r.name || '', role: r.title || r.rank || '', ref: { kind: 'person', id: r.id, label: r.name } })));
    }
    if (b.id === 'l_csv') return download(`Briefing lists ${today()}.csv`, L.listsCsv(lists()), 'text/csv');
  } catch (err) { fail(err); }
});
L$.addEventListener('change', async (e) => {
  if (e.target.id !== 'l_imp' || !e.target.files[0]) return;
  try {
    const { lists: got, skipped } = L.listsFromCsv(await e.target.files[0].text(), uid);
    const have = new Map(lists().map(l => [l.name.toLowerCase(), l])); let n = 0;
    for (const g of got) { const h = have.get(g.name.toLowerCase()); n += g.entries.length; if (h) store.put('brieflists', { id: h.id, entries: [...(h.entries || []), ...g.entries], audience: h.audience || g.audience }); else store.put('brieflists', { id: uid(), name: g.name, audience: L.AUDIENCES[g.audience] ? g.audience : '', entries: g.entries }); }
    toast(`Imported ${n} entries${skipped ? `, skipped ${skipped} rows` : ''}.`); renderLists();
  } catch (err) { fail(err); }
});

// Sent events
const S$ = $('#tab-sent');
S$.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 's_csv') return download(`Briefings ${today()}.csv`, L.briefingsCsv(store.list('briefings')), 'text/csv');
    if (b.id === 's_load') return await loadBulletins();
    if (b.dataset.bwd && S.bulletins) { if (!confirm('Withdraw this bulletin? Partner agencies stop seeing it.')) return; await S.bulletins.C.update('bulletins', { id: b.dataset.bwd }, { deleted_at: now() }); return await loadBulletins(); }
  } catch (err) { fail(err); }
});
S$.addEventListener('toggle', async (e) => {
  const d = e.target; if (!d.dataset?.bopen || !d.open || !S.bulletins) return;
  try { await S.bulletins.C.db().from('bulletin_reads').insert({ bulletin_id: d.dataset.bopen }); } catch { /* already recorded or not allowed */ }
}, true);

// Settings events (shared by the flyer tab inputs that carry data-s)
const ST$ = $('#tab-settings');
ST$.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.dataset.s) { const k = t.dataset.s; let v = t.type === 'checkbox' ? t.checked : t.value.trim(); if (['afternoonFrom', 'afternoonTo'].includes(k)) v = Math.max(0, Math.min(24, parseInt(v, 10) || 0)); saveBS({ [k]: v }); return; }
    if (t.dataset.link) { saveBS({ links: { ...BS().links, [t.dataset.link]: t.value.trim() } }); return; }
    if (t.dataset.nf) { store.saveSettings({ nfdrs: { ...nfSettings(), [t.dataset.nf]: t.value.trim() } }); S.fdTried = {}; return; }
    if (t.dataset.map != null) { const m = [...BS().maps]; m[+t.dataset.map] = t.value.trim(); saveBS({ maps: m }); return; }
    if (t.dataset.logo && t.files[0]) { const u = await shrinkLogo(t.files[0]); saveBS({ [t.dataset.logo]: u }); toast('Logo saved on this device.'); return renderSettings(); }
  } catch (err) { fail(err); }
});
ST$.addEventListener('click', (e) => { const b = e.target.closest('[data-nologo]'); if (b) { e.preventDefault(); saveBS({ [b.dataset.nologo]: '' }); renderSettings(); } if (e.target.closest('#s_nfnear')) nearestList().catch(fail); });
/** List the stations near the place (Settings), with their numbers to copy. */
async function nearestList() {
  const box = $('#s_nflist'), N = await nfdrsLib(), place = await nfPlace();
  if (!place) { box.textContent = 'Set the forecast point above, or the agency county, first.'; return; }
  box.textContent = 'Looking up stations...';
  try {
    const r = await N.fireDangerToday({ lat: place.lat, lon: place.lon, state: place.state, stations: '', n: 6 });
    box.innerHTML = r.stations.length ? `Near ${esc(place.label)} (${r.family === 'TFS' ? 'Texas A&amp;M Forest Service' : 'USFS FEMS'}): ${r.stations.map(x => `${esc(x.name || 'Station')} <b>${esc(x.id)}</b> (${esc(x.distMi)} mi)`).join(', ')}` : `No stations found near ${esc(place.label)}.`;
  } catch (e) { box.textContent = `Station list not available: ${e.message || e}`; }
}

// Keep the page in step with other tabs and pages.
for (const col of ['brieftemplates', 'brieflists', 'fwanalyses', 'sigfires', 'incidents']) store.on(col, () => { clearTimeout(render.h); render.h = setTimeout(() => { if (!document.querySelector('.cform, .rte-ed:focus') && !document.activeElement?.closest?.('.brtab')) render(); }, 300); });

// ── start ──────────────────────────────────────────────────────────────
seed();
{
  const q = new URLSearchParams(location.search), qi = q.get('incident'), li = store.settings().lastIncident;
  const inc = (qi && incOf(qi)) || (li && incOf(li)); S.inc = inc && inc.status !== 'closed' ? inc.id : (qi && incOf(qi) ? qi : '');
  S.tab = q.get('tab') || 'compose';
  if (q.get('template')) S.c.tplId = q.get('template');
}
render();
