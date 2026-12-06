// Watch area picker: city, county, state, this device's location, a place, or
// several places at once, each city, county and place with a buffer of 0 miles
// or more. Used in Settings (the agency default), Hazard Awareness and the
// situational awareness dashboards (each person's own choice on this device).
import * as store from './store.js';
import { esc } from './store.js';
import { agency } from './agency.js';
import { geocode } from './weather.js';
import { STATE_FIPS, STATE_NAME, KINDS, choices, specLabel, siteName, bufferOf, agencyArea } from './watcharea.js';

const RADII = [5, 10, 25, 50, 100];
const MAX_BUFFER = 500;
const ADD_KINDS = ['city', 'county', 'point'];
/**
 * mode 'agency': city, county, state or several places for the agency default.
 * mode 'personal': also the agency default, my location and a place.
 * onPick(choice): 'agency', 'device', or a spec { kind, geoid, name, st, buffer } / { kind: 'point', lat, lon, label, buffer }
 *   / { kind: 'multi', name, sites: [spec, ...] }.
 * onMapClick(buffer, done): the host lets the person click the map, then calls done(lat, lon).
 */
export function mountAreaPicker(el, { mode = 'personal', value = null, onPick, onCancel, onMapClick } = {}) {
  { const fresh = el.cloneNode(false); el.replaceWith(fresh); el = fresh; } // one set of listeners per mount
  const kinds = mode === 'agency' ? ['city', 'county', 'state', 'point', 'multi'] : ['agency', 'device', 'city', 'county', 'state', 'point', 'multi'];
  const cur = value && typeof value === 'object' ? value : null;
  let kind = value === 'device' ? 'device' : value === 'agency' ? 'agency' : cur?.kind || (mode === 'agency' ? 'county' : 'agency');
  let st = cur?.st || cur?.sites?.[0]?.st || agency().state || 'TX';
  // Several places: the list being built, and which kind of place is being added.
  let sites = cur?.kind === 'multi' ? (cur.sites || []).map(x => ({ ...x })) : [];
  let mname = cur?.kind === 'multi' ? cur.name || '' : '';
  let sub = 'city';
  const label = (k) => k === 'agency' ? 'Agency default' : KINDS[k].label;
  const k2 = () => kind === 'multi' ? sub : kind; // the kind the inputs are for
  function render() {
    const ag = agencyArea();
    el.innerHTML = `<div class="seg apk-kinds" role="group" aria-label="Watch area kind">${kinds.map(k => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${label(k)}</button>`).join('')}</div>
      <div class="apk-body">${kind === 'multi' ? multiBody() : body(kind, ag)}</div>`;
    if (k2() === 'city' || k2() === 'county') fill();
  }
  const stSel = () => `<label>State<select class="apk-st">${Object.keys(STATE_FIPS).map(s => `<option value="${s}"${s === st ? ' selected' : ''}>${esc(STATE_NAME[s] || s)}</option>`).join('')}</select></label>`;
  const btns = (useTxt = 'Use this') => `<div class="btns"><button type="button" class="small primary" data-use>${useTxt}</button>${onCancel ? '<button type="button" class="small ghost" data-cancel>Cancel</button>' : ''}</div>`;
  const bufIn = (v, hint) => `<label>Buffer (miles)<input class="apk-b" type="number" min="0" max="${MAX_BUFFER}" step="1" value="${esc(String(v))}" inputmode="numeric"></label><p class="hint apk-bh">${hint}</p>`;
  const multi = () => kind === 'multi';
  const addBtn = () => `<div class="btns"><button type="button" class="small" data-use>Add to the list</button></div>`;
  function body(k, ag) {
    if (k === 'agency') return `<p class="hint">${ag ? `The agency's area: <b>${esc(specLabel(ag))}</b>.` : 'The agency has not set a default yet (Settings, Agency).'} Set by an administrator; the same for everyone.</p>${btns('Use the agency default')}`;
    if (k === 'device') return `<p class="hint">Uses this device's location when the page opens (the browser asks first), with a radius around it and county-wide alerts for its county. Good on a laptop or phone in the field.</p>
      <label>Radius<select class="apk-r">${RADII.map(r => `<option value="${r}"${r === (+store.settings().myRadius || 10) ? ' selected' : ''}>${r} mi</option>`).join('')}</select></label>${btns()}`;
    if (k === 'state') return `${stSel()}<p class="hint">${esc(KINDS.state.hint)}.</p>${btns()}`;
    const bv = cur && cur.kind === k ? bufferOf(cur) : k === 'point' ? 25 : 0;
    const go = multi() ? addBtn() : btns();
    if (k === 'city') return `${stSel()}<label>City<input class="apk-q" list="apkCities" value="${esc(!multi() && cur?.kind === 'city' ? cur.name : '')}" placeholder="Start typing" autocomplete="off"></label><datalist id="apkCities"></datalist>
      ${bufIn(multi() ? 0 : bv, '0 watches the city limits. A buffer adds everything within that many miles of them.')}
      <p class="hint">${esc(KINDS.city.hint)}, and county-wide alerts for the counties it (and its buffer) reaches.</p><p class="apk-msg hint"></p>${go}`;
    if (k === 'county') return `${stSel()}<label>County<select class="apk-c"><option value="">Loading…</option></select></label>
      ${bufIn(multi() ? 0 : bv, '0 watches the county. A buffer adds everything within that many miles of the county line, and county-wide alerts for the neighbors it reaches.')}
      <p class="apk-msg hint"></p>${go}`;
    return `<div class="apk-row"><input class="apk-q" placeholder="Campus, address, city or lat, lon" autocomplete="off"><button type="button" class="small" data-find>Find</button>${onMapClick ? '<button type="button" class="small" data-map>Click the map</button>' : ''}</div>
      ${bufIn(multi() ? 1 : bv, '0 watches only the point itself: a warning has to cover it. Otherwise everything within that many miles.')}
      <div class="apk-res"></div>${!multi() && onCancel ? btns().replace(/<button[^>]*data-use>[^<]*<\/button>/, '') : ''}`;
  }
  function multiBody() {
    return `<p class="hint">${esc(KINDS.multi.hint)}. Good for a university, school district, hospital system or utility that looks after several sites but not everything between them. A hazard counts when it reaches any of them, and each alert says which.</p>
      <label>Name<input class="apk-mn" value="${esc(mname)}" placeholder="Campuses, Plants, School district" autocomplete="off"></label>
      <div class="flbl">Places (${sites.length})</div>
      ${sites.length ? `<ol class="apk-sites">${sites.map((x, i) => `<li><span class="apk-sn">${esc(siteName(x))}<span class="faint"> ${esc(KINDS[x.kind].label.toLowerCase())}</span></span>
        <label class="apk-sb">Buffer<input type="number" min="0" max="${MAX_BUFFER}" step="1" data-sb="${i}" value="${bufferOf(x)}" aria-label="Buffer in miles for ${esc(siteName(x))}"> mi</label>
        <button type="button" class="small ghost" data-srm="${i}" title="Remove ${esc(siteName(x))}">✕</button></li>`).join('')}</ol>` : '<p class="hint">None yet. Add the first one below.</p>'}
      <div class="apk-add"><div class="flbl">Add a place</div>
        <div class="seg apk-sub" role="group" aria-label="Kind of place to add">${ADD_KINDS.map(k => `<button type="button" data-sub="${k}" class="${k === sub ? 'on' : ''}">${KINDS[k].label}</button>`).join('')}</div>
        ${body(sub)}</div>
      <p class="apk-mmsg hint"></p>
      <div class="btns"><button type="button" class="small primary" data-usem${sites.length ? '' : ' disabled'}>Watch ${sites.length === 1 ? 'this place' : `these ${sites.length || ''} places`.replace('  ', ' ')}</button>${onCancel ? '<button type="button" class="small ghost" data-cancel>Cancel</button>' : ''}</div>`;
  }
  async function fill() {
    const msg = el.querySelector('.apk-msg'), k = k2();
    try {
      const list = await choices(k, st);
      if (k === 'city') el.querySelector('#apkCities').innerHTML = list.map(c => `<option value="${esc(c.name)}">`).join('');
      else el.querySelector('.apk-c').innerHTML = `<option value="">Pick a county</option>${list.map(c => `<option value="${c.geoid}"${!multi() && cur?.geoid === c.geoid ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}`;
      if (msg) msg.textContent = `${list.length} ${k === 'city' ? 'cities and towns' : 'counties'} in ${STATE_NAME[st] || st}.`;
    } catch (err) { if (msg) { msg.textContent = `Could not load the list: ${err.message}`; msg.className = 'apk-msg warnl'; } }
  }
  /** The buffer typed in, or null (with a message) when it is not a number from 0 up. */
  function buffer() {
    const i = el.querySelector('.apk-b'); if (!i) return 0;
    const v = i.value.trim() === '' ? 0 : +i.value;
    if (!Number.isFinite(v) || v < 0 || v > MAX_BUFFER) { const h = el.querySelector('.apk-bh'); if (h) { h.className = 'hint apk-bh warnl'; h.textContent = `The buffer is a number of miles from 0 to ${MAX_BUFFER}.`; } i.focus(); return null; }
    return Math.round(v * 10) / 10;
  }
  /** A finished spec: add it to the list (several places) or use it. */
  function take(spec) {
    if (!multi()) return onPick?.(spec);
    if (sites.some(x => siteName(x) === siteName(spec) && x.kind === spec.kind)) { const m = el.querySelector('.apk-mmsg'); if (m) { m.className = 'apk-mmsg warnl'; m.textContent = `${siteName(spec)} is already on the list.`; } return; }
    sites.push(spec); render();
  }
  async function use() {
    const k = k2();
    if (k === 'agency') return onPick?.('agency');
    if (k === 'device') { store.saveSettings({ myRadius: +el.querySelector('.apk-r').value }); return onPick?.('device'); }
    if (k === 'state') return onPick?.({ kind: 'state', geoid: STATE_FIPS[st], name: STATE_NAME[st] || st, st });
    const b = buffer(); if (b == null) return;
    const list = await choices(k, st).catch(() => []);
    if (k === 'county') { const g = el.querySelector('.apk-c').value, c = list.find(x => x.geoid === g); if (!c) return; return take({ kind: 'county', geoid: c.geoid, name: c.name, st, buffer: b }); }
    if (k === 'city') {
      const q = el.querySelector('.apk-q').value.trim().toLowerCase(), m = list.filter(x => x.name.toLowerCase() === q);
      const msg = el.querySelector('.apk-msg');
      if (m.length !== 1) { msg.className = 'apk-msg warnl'; msg.textContent = m.length ? 'More than one place has that name; pick a county instead.' : 'Pick a city from the list.'; return; }
      return take({ kind: 'city', geoid: m[0].geoid, name: m[0].name, st, buffer: b });
    }
  }
  async function find() {
    const q = el.querySelector('.apk-q').value.trim(), res = el.querySelector('.apk-res'); if (!q) return;
    res.innerHTML = '<p class="hint">Looking…</p>';
    try {
      const rs = (await geocode(q)).filter(r => r.lat > 15 && r.lat < 72 && r.lon < -60);
      res.innerHTML = rs.length ? `<div class="hzres">${rs.map(r => `<button type="button" class="small" data-pick="${esc(JSON.stringify(r))}">${esc(r.label)}</button>`).join('')}</div>` : '<p class="hint">Nothing found in the United States. Try the city and state.</p>';
    } catch (err) { res.innerHTML = `<p class="warnl">${esc(err.message)}</p>`; }
  }
  const point = (lat, lon, lbl, b) => ({ kind: 'point', lat, lon, label: lbl, buffer: b, radius: b });
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]'); if (k) { kind = k.dataset.k; render(); return; }
    const sb = e.target.closest('[data-sub]'); if (sb) { mname = el.querySelector('.apk-mn')?.value ?? mname; sub = sb.dataset.sub; render(); return; }
    const rm = e.target.closest('[data-srm]'); if (rm) { mname = el.querySelector('.apk-mn')?.value ?? mname; sites.splice(+rm.dataset.srm, 1); render(); return; }
    if (e.target.closest('[data-usem]')) { mname = el.querySelector('.apk-mn').value.trim(); if (sites.length) onPick?.({ kind: 'multi', name: mname, sites: sites.map(x => ({ ...x })) }); return; }
    if (e.target.closest('[data-use]')) { if (multi()) mname = el.querySelector('.apk-mn')?.value ?? mname; use(); }
    else if (e.target.closest('[data-cancel]')) onCancel?.();
    else if (e.target.closest('[data-find]')) find();
    else if (e.target.closest('[data-map]')) { const b = buffer(); if (b == null) return; if (multi()) mname = el.querySelector('.apk-mn')?.value ?? mname; onMapClick?.(b, (lat, lon) => take(point(lat, lon, 'Picked on the map', b))); }
    else if (e.target.dataset.pick) { const b = buffer(); if (b == null) return; if (multi()) mname = el.querySelector('.apk-mn')?.value ?? mname; const r = JSON.parse(e.target.dataset.pick); take(point(r.lat, r.lon, r.label.split(',').slice(0, 2).join(','), b)); }
  });
  el.addEventListener('change', (e) => {
    if (e.target.classList.contains('apk-st')) { if (multi()) mname = el.querySelector('.apk-mn')?.value ?? mname; st = e.target.value; render(); }
    if (e.target.dataset.sb != null) { const v = +e.target.value; if (Number.isFinite(v) && v >= 0 && v <= MAX_BUFFER) { const x = sites[+e.target.dataset.sb]; x.buffer = Math.round(v * 10) / 10; if (x.kind === 'point') x.radius = x.buffer; } else e.target.value = bufferOf(sites[+e.target.dataset.sb]); }
    if (e.target.classList.contains('apk-mn')) mname = e.target.value;
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('apk-q')) { e.preventDefault(); if (k2() === 'point') find(); else use(); } });
  render();
}
