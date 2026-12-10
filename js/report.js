// Public damage form (report.html?t=TOKEN). Residents are not signed in: the
// page asks the server whether the agency's form is open, then sends one report
// through submit_public_report(). Nothing is kept in this browser except an
// unsent draft (no photo), which is cleared when the report is sent.
import * as C from './cloud.js';
import { t, blankAnswers, validate, payload, fitSize, PHOTO_STEPS, LIMITS, DAMAGE_IDS, tokenOk } from './intakelib.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOKEN = (new URL(location.href).searchParams.get('t') || '').trim();
const DRAFT = `emt:reportDraft:${TOKEN.slice(0, 64)}`;
const S = { lang: pickLang(), info: null, view: 'loading', A: blankAnswers(), err: {}, busy: false, ref: '', photoBusy: false, locBusy: false, locMsg: '', sendErr: '', draftNote: false };

function pickLang() {
  const q = new URL(location.href).searchParams.get('lang');
  if (q === 'es' || q === 'en') return q;
  try { const v = localStorage.getItem('emt:reportLang'); if (v === 'es' || v === 'en') return v; } catch { /* storage blocked */ }
  return /^es\b/i.test(navigator.language || '') ? 'es' : 'en';
}
const L = () => t(S.lang);

// ── draft (unsent answers only, never the photo) ─────────────────────────
function saveDraft() {
  if (S.view !== 'form') return;
  const { photo, website, ...rest } = S.A;
  try { localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), a: rest })); } catch { /* storage blocked or full */ }
}
function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
    if (!d || !d.a || Date.now() - d.at > 7 * 864e5) return false;
    Object.assign(S.A, blankAnswers(), d.a, { photo: '', website: '' });
    return Object.entries(d.a).some(([k, v]) => !['kind'].includes(k) && v !== '' && v != null);
  } catch { return false; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT); } catch { /* storage blocked */ } }
let draftT = 0;
const draftSoon = () => { clearTimeout(draftT); draftT = setTimeout(saveDraft, 400); };

// ── page chrome ──────────────────────────────────────────────────────────
function chrome() {
  const l = L();
  document.documentElement.lang = S.lang;
  $('#lang').textContent = l.lang;
  $('#lang').setAttribute('lang', S.lang === 'en' ? 'es' : 'en');
  $('#lang').setAttribute('aria-label', S.lang === 'en' ? 'Ver en español' : 'View in English');
  $('#safety').textContent = l.safety;
  $('#agency').textContent = S.info?.agency || '';
  const ex = !!S.info?.exercise && S.view !== 'closed';
  $('#exban').classList.toggle('hidden', !ex);
  $('#exban').textContent = ex ? l.exercise : '';
  document.body.classList.toggle('isex', ex);
}
function render() {
  chrome();
  const l = L(), app = $('#app');
  if (S.view === 'loading') { app.innerHTML = `<p class="rmsg">${esc(l.loading)}</p>`; return; }
  if (S.view === 'nolink') { app.innerHTML = `<div class="rcard rstop"><p>${esc(l.noLink)}</p><p><b>${esc(l.closed)}</b></p></div>`; return; }
  if (S.view === 'closed') { app.innerHTML = `<div class="rcard rstop"><p><b>${esc(l.closed)}</b></p></div>`; return; }
  if (S.view === 'offline') { app.innerHTML = `<div class="rcard rstop"><p>${esc(l.offline)}</p><button type="button" class="rbtn" id="retry">${esc(l.retry)}</button><p class="rsub">${esc(l.closed)}</p></div>`; $('#retry').onclick = start; return; }
  if (S.view === 'done') { app.innerHTML = doneHtml(); $('#another').onclick = another; $('#refbox')?.focus(); return; }
  app.innerHTML = formHtml();
  bindForm();
}

function doneHtml() {
  const l = L();
  return `<div class="rcard rdone">
    <h1>${esc(l.doneH)}</h1>
    <p class="rsub">${esc(l.ref)}</p>
    <p class="rref" id="refbox" tabindex="-1">${esc(S.ref)}</p>
    <p><b>${esc(l.keep)}</b></p>
    ${S.info?.exercise ? `<p class="rexnote">${esc(l.doneEx)}</p>` : ''}
    <p class="rsub">${esc(l.privacy[2])} <a href="https://www.disasterassistance.gov/" rel="noopener noreferrer" target="_blank">${esc(l.fema)}</a></p>
    <button type="button" class="rbtn rbig" id="another">${esc(l.another)}</button>
  </div>`;
}

// ── form ─────────────────────────────────────────────────────────────────
const errP = (k) => S.err[k] ? `<p class="rerr" id="e_${k}">${esc(L()[S.err[k]])}</p>` : '';
const inv = (k) => S.err[k] ? ` aria-invalid="true" aria-describedby="e_${k}"` : '';
function choices(name, items, cur, { big = false, mid = false } = {}) {
  return `<div class="rchoices${big ? ' big' : ''}${mid ? ' mid' : ''}" role="radiogroup">${items.map(([v, label, hint]) =>
    `<label class="rchoice${cur === v ? ' on' : ''}"><input type="radio" name="${name}" value="${esc(v)}"${cur === v ? ' checked' : ''}><span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span></label>`).join('')}</div>`;
}
function formHtml() {
  const l = L(), A = S.A, i = S.info;
  const hasLoc = A.lat != null && A.lon != null;
  const yn = [['yes', l.yes], ['no', l.no]];
  const left = LIMITS.describe - (A.describe || '').length;
  return `<form id="f" novalidate>
    <h1>${esc(i.title || '')}</h1>
    ${i.incident ? `<p class="rinc">${esc(i.incident)}</p>` : ''}
    ${i.message ? `<p class="rmessage">${esc(i.message)}</p>` : ''}
    <p class="rintro">${esc(l.intro)}</p>
    ${S.draftNote ? `<p class="rdraft">${esc(l.draftKept)} <button type="button" class="rlink" id="clear">${esc(l.clear)}</button></p>` : ''}

    <fieldset class="rq${S.err.address ? ' bad' : ''}"><legend>${esc(l.where)} <span class="req">${esc(l.required)}</span></legend>
      <label class="rl" for="address">${esc(l.address)}</label>
      <p class="rhint" id="h_address">${esc(l.addressHint)}</p>
      <input id="address" name="address" type="text" autocomplete="street-address" maxlength="${LIMITS.address}" value="${esc(A.address)}"${inv('address')} aria-describedby="h_address${S.err.address ? ' e_address' : ''}">
      <div class="rloc">
        ${hasLoc ? `<p class="rok">✓ ${esc(l.locOk)}: ${(+A.lat).toFixed(5)}, ${(+A.lon).toFixed(5)}${A.acc ? ` (${esc(l.locAbout)} ${Math.max(10, Math.round(A.acc * 3.28084 / 10) * 10).toLocaleString('en-US')} ${esc(l.feet)})` : ''}</p>
          <button type="button" class="rbtn ghost" id="locOff">${esc(l.locRemove)}</button>`
        : `<button type="button" class="rbtn ghost" id="locOn"${S.locBusy ? ' disabled' : ''}>📍 ${esc(S.locBusy ? l.locWorking : l.useLoc)}</button><p class="rhint">${esc(l.locOnlyHere)}</p>`}
        ${S.locMsg ? `<p class="rerr">${esc(l[S.locMsg])}</p>` : ''}
      </div>
      ${errP('address')}
    </fieldset>

    <fieldset class="rq"><legend>${esc(l.kind)}</legend>
      ${choices('kind', Object.entries(l.kinds).map(([k, v]) => [k, v]), A.kind, { mid: true })}
    </fieldset>

    <fieldset class="rq${S.err.damage ? ' bad' : ''}" id="q_damage"><legend>${esc(l.damage)} <span class="req">${esc(l.required)}</span></legend>
      ${choices('damage', DAMAGE_IDS.map(d => [d, l.dmg[d][0], l.dmg[d][1]]), A.damage, { big: true })}
      ${errP('damage')}
    </fieldset>

    <fieldset class="rq"><legend>${esc(l.tenure)} <span class="opt">${esc(l.optional)}</span></legend>
      ${choices('tenure', [['own', l.own], ['rent', l.rent]], A.tenure)}
    </fieldset>

    ${A.kind !== 'business' ? `<fieldset class="rq"><legend>${esc(l.primary)} <span class="opt">${esc(l.optional)}</span></legend>
      ${choices('primary', yn, A.primary)}
    </fieldset>` : ''}

    <fieldset class="rq"><legend>${esc(l.insured)} <span class="opt">${esc(l.optional)}</span></legend>
      ${choices('insured', [['yes', l.yes], ['no', l.no], ['unsure', l.notSure]], A.insured)}
    </fieldset>

    <fieldset class="rq${S.err.waterIn ? ' bad' : ''}"><legend>${esc(l.water)} <span class="opt">${esc(l.optional)}</span></legend>
      ${choices('water', yn, A.water)}
      ${A.water === 'yes' ? `<label class="rl" for="waterIn">${esc(l.waterIn)}</label><p class="rhint">${esc(l.waterHint)}</p>
        <input id="waterIn" name="waterIn" type="number" inputmode="decimal" min="0" max="${LIMITS.waterMax}" step="1" class="rshort" value="${esc(A.waterIn)}"${inv('waterIn')}>${errP('waterIn')}` : ''}
    </fieldset>

    <fieldset class="rq${S.err.describe ? ' bad' : ''}"><legend>${esc(l.describe)} <span class="opt">${esc(l.optional)}</span></legend>
      <p class="rhint">${esc(l.describeHint)}</p>
      <textarea id="describe" name="describe" rows="4" maxlength="${LIMITS.describe}" aria-label="${esc(l.describe)}"${inv('describe')}>${esc(A.describe)}</textarea>
      <p class="rcount" id="count">${left} ${esc(l.left)}</p>
      ${errP('describe')}
    </fieldset>

    <fieldset class="rq${S.err.photo ? ' bad' : ''}"><legend>${esc(l.photo)} <span class="opt">${esc(l.optional)}</span></legend>
      <p class="rhint">${esc(l.photoHint)}</p>
      ${A.photo ? `<div class="rphoto"><img src="${A.photo}" alt=""><div><p class="rok">✓ ${esc(l.photoReady)}</p><button type="button" class="rbtn ghost" id="photoOff">${esc(l.photoRemove)}</button></div></div>`
        : `<label class="rbtn ghost rfile${S.photoBusy ? ' busy' : ''}">📷 ${esc(S.photoBusy ? l.photoWorking : l.photoBtn)}<input type="file" id="photo" accept="image/*"${S.photoBusy ? ' disabled' : ''}></label>`}
      ${errP('photo')}
    </fieldset>

    <fieldset class="rq${S.err.callback ? ' bad' : ''}"><legend>${esc(l.callback)} <span class="opt">${esc(l.optional)}</span></legend>
      <p class="rhint" id="h_callback">${esc(l.callbackHint)}</p>
      <input id="callback" name="callback" type="tel" inputmode="tel" autocomplete="tel" maxlength="${LIMITS.callback}" class="rmid" value="${esc(A.callback)}" aria-label="${esc(l.callback)}"${inv('callback')}>
      ${errP('callback')}
    </fieldset>

    <div class="rhp" aria-hidden="true"><label>Website <input type="text" name="website" id="website" tabindex="-1" autocomplete="off" value=""></label></div>

    <section class="rpriv"><h2>${esc(l.privacyH)}</h2>${l.privacy.map(p => `<p>${esc(p)}</p>`).join('')}
      <p><a href="https://www.disasterassistance.gov/" rel="noopener noreferrer" target="_blank">${esc(l.fema)}</a></p></section>

    ${Object.keys(S.err).length ? `<p class="rerr rsum" role="alert">${esc(l.fix)}</p>` : ''}
    ${S.sendErr ? `<p class="rerr rsum" role="alert">${esc(l.errSend)} ${esc(S.sendErr)}</p>` : ''}
    <button type="submit" class="rbtn rbig" id="send"${S.busy || S.photoBusy ? ' disabled' : ''}>${esc(S.busy ? l.sending : l.send)}</button>
    <p class="rsafe2">${esc(l.safety)}</p>
  </form>`;
}

function bindForm() {
  const f = $('#f');
  f.addEventListener('input', (e) => {
    const n = e.target.name;
    if (['address', 'describe', 'callback', 'waterIn'].includes(n)) {
      S.A[n] = e.target.value;
      if (n === 'describe') $('#count').textContent = `${LIMITS.describe - e.target.value.length} ${L().left}`;
      draftSoon();
    }
  });
  f.addEventListener('change', (e) => {
    const el = e.target;
    if (el.type === 'radio') {
      S.A[el.name] = el.value;
      if (el.name === 'damage' && S.err.damage) delete S.err.damage;
      draftSoon();
      // Questions that appear or go away with this answer need a redraw; otherwise just mark the choice.
      if (['water', 'kind'].includes(el.name)) { const y = scrollY; render(); scrollTo(0, y); $(`input[name="${el.name}"][value="${el.value}"]`)?.focus(); }
      else $$(`input[name="${el.name}"]`).forEach(x => x.closest('.rchoice').classList.toggle('on', x.checked));
    }
    if (el.id === 'photo' && el.files?.[0]) takePhoto(el.files[0]);
  });
  f.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('#locOn')?.addEventListener('click', getLoc);
  $('#locOff')?.addEventListener('click', () => { Object.assign(S.A, { lat: null, lon: null, acc: null }); S.locMsg = ''; draftSoon(); redraw(); });
  $('#photoOff')?.addEventListener('click', () => { S.A.photo = ''; delete S.err.photo; redraw(); });
  $('#clear')?.addEventListener('click', () => { if (!confirm(L().clearAsk)) return; S.A = blankAnswers(); S.err = {}; S.draftNote = false; S.sendErr = ''; clearDraft(); render(); scrollTo(0, 0); });
}
function redraw() { const y = scrollY; render(); scrollTo(0, y); }

function getLoc() {
  if (!navigator.geolocation) { S.locMsg = 'locNo'; redraw(); return; }
  S.locBusy = true; S.locMsg = ''; redraw();
  navigator.geolocation.getCurrentPosition((p) => {
    S.locBusy = false;
    Object.assign(S.A, { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || null });
    if (S.err.address) delete S.err.address;
    draftSoon(); redraw();
  }, () => { S.locBusy = false; S.locMsg = 'locNo'; redraw(); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
}

// ── photo: shrink to at most 1280 px, JPEG, smaller until it fits ────────
async function readImage(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* older browsers */ }
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad image')); }; i.src = u; });
}
export async function shrinkToDataUrl(file) {
  const img = await readImage(file);
  const w0 = img.width, h0 = img.height;
  if (!w0 || !h0) throw new Error('bad image');
  const c = document.createElement('canvas'), g = c.getContext('2d');
  let out = '';
  for (const [side, q] of PHOTO_STEPS) {
    const { w, h } = fitSize(w0, h0, side);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h); }
    out = c.toDataURL('image/jpeg', q);
    if (out.startsWith('data:image/jpeg;base64,') && out.length <= LIMITS.photoTarget) break;
  }
  img.close?.();
  c.width = c.height = 0;
  if (!out.startsWith('data:image/jpeg;base64,') || out.length > LIMITS.photoTarget) throw new Error('too big');
  return out;
}
async function takePhoto(file) {
  S.photoBusy = true; delete S.err.photo; redraw();
  try {
    if (!/^image\//.test(file.type || 'image/')) throw new Error('not image');
    S.A.photo = await shrinkToDataUrl(file);
  } catch { S.A.photo = ''; S.err.photo = 'photoBad'; }
  S.photoBusy = false; redraw();
}

// ── send ─────────────────────────────────────────────────────────────────
async function send() {
  if (S.busy || S.photoBusy) return;
  S.A.website = $('#website')?.value || '';
  S.err = validate(S.A); S.sendErr = '';
  if (Object.keys(S.err).length) {
    redraw();
    const first = $('.rq.bad');
    first?.scrollIntoView({ block: 'start' });
    first?.querySelector('input:not([type=radio]), textarea, input[type=radio]')?.focus({ preventScroll: true });
    return;
  }
  S.busy = true; redraw();
  try {
    const r = await C.rpc('submit_public_report', { tok: TOKEN, r: payload(S.A) });
    if (!r?.ref) throw new Error('No report number came back. Please try again.');
    S.ref = r.ref; S.view = 'done'; S.A = blankAnswers(); S.draftNote = false;
    clearDraft();
    render(); scrollTo(0, 0);
  } catch (e) {
    S.sendErr = /fetch|network|load failed/i.test(e.message) ? L().offline : e.message;
    redraw();
    $('.rsum')?.scrollIntoView({ block: 'center' });
  } finally {
    S.busy = false;
    if (S.view === 'form') { const b = $('#send'); if (b) { b.disabled = false; b.textContent = L().send; } }
  }
}
function another() { S.view = 'form'; S.ref = ''; S.A = blankAnswers(); S.err = {}; S.sendErr = ''; render(); scrollTo(0, 0); $('#address')?.focus(); }

// ── start ────────────────────────────────────────────────────────────────
async function start() {
  if (!tokenOk(TOKEN)) { S.view = 'nolink'; render(); return; }
  S.view = 'loading'; render();
  try {
    const i = await C.rpc('public_intake_info', { tok: TOKEN });
    S.info = i?.found ? i : null;
    if (!i?.found || !i.open) { S.view = 'closed'; render(); return; }
    document.title = i.title ? `${i.title}` : 'Report Damage';
    S.view = 'form';
    S.draftNote = loadDraft();
    render();
  } catch { S.view = 'offline'; render(); }
}
$('#lang').addEventListener('click', () => {
  S.lang = S.lang === 'en' ? 'es' : 'en';
  try { localStorage.setItem('emt:reportLang', S.lang); } catch { /* storage blocked */ }
  redraw();
});
window.addEventListener('pagehide', saveDraft);
start();
