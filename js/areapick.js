// Watch area picker: city, county, state, this device's location or a place.
// Used in Settings (the agency default), Hazard Awareness and the situational
// awareness dashboards (each person's own choice on this device).
import * as store from './store.js';
import { esc } from './store.js';
import { agency } from './agency.js';
import { geocode } from './weather.js';
import { STATE_FIPS, STATE_NAME, KINDS, choices, specLabel, agencyArea } from './watcharea.js';

const RADII = [5, 10, 25, 50, 100];
/**
 * mode 'agency': city, county or state for the agency default.
 * mode 'personal': also the agency default, my location and a place.
 * onPick(choice): 'agency', 'device', or a spec { kind, geoid, name, st } / { kind: 'point', lat, lon, label, radius }.
 */
export function mountAreaPicker(el, { mode = 'personal', value = null, onPick, onCancel, onMapClick } = {}) {
  { const fresh = el.cloneNode(false); el.replaceWith(fresh); el = fresh; } // one set of listeners per mount
  const kinds = mode === 'agency' ? ['city', 'county', 'state'] : ['agency', 'device', 'city', 'county', 'state', 'point'];
  const cur = value && typeof value === 'object' ? value : null;
  let kind = value === 'device' ? 'device' : value === 'agency' ? 'agency' : cur?.kind || (mode === 'agency' ? 'county' : 'agency');
  let st = cur?.st || agency().state || 'TX';
  const label = (k) => k === 'agency' ? 'Agency default' : KINDS[k].label;
  function render() {
    const ag = agencyArea();
    el.innerHTML = `<div class="seg apk-kinds" role="group" aria-label="Watch area kind">${kinds.map(k => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${label(k)}</button>`).join('')}</div>
      <div class="apk-body">${body(ag)}</div>`;
    if (kind === 'city' || kind === 'county') fill();
  }
  const stSel = () => `<label>State<select class="apk-st">${Object.keys(STATE_FIPS).map(s => `<option value="${s}"${s === st ? ' selected' : ''}>${esc(STATE_NAME[s] || s)}</option>`).join('')}</select></label>`;
  const btns = (useTxt = 'Use this') => `<div class="btns"><button type="button" class="small primary" data-use>${useTxt}</button>${onCancel ? '<button type="button" class="small ghost" data-cancel>Cancel</button>' : ''}</div>`;
  function body(ag) {
    if (kind === 'agency') return `<p class="hint">${ag ? `The agency's area: <b>${esc(specLabel(ag))}</b>.` : 'The agency has not set a default yet (Settings, Agency).'} Set by an administrator; the same for everyone.</p>${btns('Use the agency default')}`;
    if (kind === 'device') return `<p class="hint">Uses this device's location when the page opens (the browser asks first), with a radius around it and county-wide alerts for its county. Good on a laptop or phone in the field.</p>
      <label>Radius<select class="apk-r">${RADII.map(r => `<option value="${r}"${r === (+store.settings().myRadius || 10) ? ' selected' : ''}>${r} mi</option>`).join('')}</select></label>${btns()}`;
    if (kind === 'state') return `${stSel()}<p class="hint">${esc(KINDS.state.hint)}.</p>${btns()}`;
    if (kind === 'city') return `${stSel()}<label>City<input class="apk-q" list="apkCities" value="${esc(cur?.kind === 'city' ? cur.name : '')}" placeholder="Start typing" autocomplete="off"></label><datalist id="apkCities"></datalist>
      <p class="hint">${esc(KINDS.city.hint)}, and county-wide alerts for the county or counties it sits in. The city is the map's focal point.</p><p class="apk-msg hint"></p>${btns()}`;
    if (kind === 'county') return `${stSel()}<label>County<select class="apk-c"><option value="">Loading…</option></select></label><p class="hint">${esc(KINDS.county.hint)}.</p><p class="apk-msg hint"></p>${btns()}`;
    return `<div class="apk-row"><input class="apk-q" placeholder="City, address or lat, lon" autocomplete="off"><button type="button" class="small" data-find>Find</button>${onMapClick ? '<button type="button" class="small" data-map>Click the map</button>' : ''}</div>
      <label>Radius<select class="apk-r">${RADII.map(r => `<option value="${r}"${r === 25 ? ' selected' : ''}>${r} mi</option>`).join('')}</select></label><div class="apk-res"></div>${onCancel ? btns().replace(/<button[^>]*data-use>[^<]*<\/button>/, '') : ''}`;
  }
  async function fill() {
    const msg = el.querySelector('.apk-msg');
    try {
      const list = await choices(kind, st);
      if (kind === 'city') el.querySelector('#apkCities').innerHTML = list.map(c => `<option value="${esc(c.name)}">`).join('');
      else el.querySelector('.apk-c').innerHTML = `<option value="">Pick a county</option>${list.map(c => `<option value="${c.geoid}"${cur?.geoid === c.geoid ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}`;
      if (msg) msg.textContent = `${list.length} ${kind === 'city' ? 'cities and towns' : 'counties'} in ${STATE_NAME[st] || st}.`;
    } catch (err) { if (msg) { msg.textContent = `Could not load the list: ${err.message}`; msg.className = 'apk-msg warnl'; } }
  }
  async function use() {
    if (kind === 'agency') return onPick?.('agency');
    if (kind === 'device') { store.saveSettings({ myRadius: +el.querySelector('.apk-r').value }); return onPick?.('device'); }
    if (kind === 'state') return onPick?.({ kind: 'state', geoid: STATE_FIPS[st], name: STATE_NAME[st] || st, st });
    const list = await choices(kind, st).catch(() => []);
    if (kind === 'county') { const g = el.querySelector('.apk-c').value, c = list.find(x => x.geoid === g); if (!c) return; return onPick?.({ kind: 'county', geoid: c.geoid, name: c.name, st }); }
    if (kind === 'city') {
      const q = el.querySelector('.apk-q').value.trim().toLowerCase(), m = list.filter(x => x.name.toLowerCase() === q);
      const msg = el.querySelector('.apk-msg');
      if (m.length !== 1) { msg.className = 'apk-msg warnl'; msg.textContent = m.length ? 'More than one place has that name; pick a county instead.' : 'Pick a city from the list.'; return; }
      return onPick?.({ kind: 'city', geoid: m[0].geoid, name: m[0].name, st });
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
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]'); if (k) { kind = k.dataset.k; render(); return; }
    if (e.target.closest('[data-use]')) use();
    else if (e.target.closest('[data-cancel]')) onCancel?.();
    else if (e.target.closest('[data-find]')) find();
    else if (e.target.closest('[data-map]')) onMapClick?.(+el.querySelector('.apk-r').value);
    else if (e.target.dataset.pick) { const r = JSON.parse(e.target.dataset.pick); onPick?.({ kind: 'point', lat: r.lat, lon: r.lon, label: r.label.split(',').slice(0, 2).join(','), radius: +el.querySelector('.apk-r').value }); }
  });
  el.addEventListener('change', (e) => { if (e.target.classList.contains('apk-st')) { st = e.target.value; render(); } });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('apk-q')) { e.preventDefault(); if (kind === 'point') find(); else use(); } });
  render();
}
