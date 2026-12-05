// Map layers panel: one "Layers" button on any map that turns groups of
// layers on and off, remembered per page. Also the jurisdictional
// boundaries for Texas (state line, counties, city limits) from the Census
// Bureau's TIGERweb service, downloaded the first time they are turned on.
import * as store from './store.js';
import { esc } from './store.js';

const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb';
const TX = '48';
const EMPTY = { type: 'FeatureCollection', features: [] };
const BOUNDS = {
  state: { url: `${TIGER}/State_County/MapServer/0/query?where=STATE%3D%27${TX}%27&outFields=NAME&maxAllowableOffset=0.002&geometryPrecision=4&f=geojson` },
  county: { url: `${TIGER}/State_County/MapServer/1/query?where=STATE%3D%27${TX}%27&outFields=NAME,BASENAME,GEOID&maxAllowableOffset=0.002&geometryPrecision=4&f=geojson` },
  city: { url: `${TIGER}/Places_CouSub_ConCity_SubMCD/MapServer/4/query?where=STATE%3D%27${TX}%27&outFields=NAME,BASENAME,GEOID&maxAllowableOffset=0.0005&geometryPrecision=5&f=geojson` },
};
const cache = {};
async function boundary(k) {
  if (!cache[k]) cache[k] = fetch(BOUNDS[k].url).then(r => { if (!r.ok) throw new Error(`Census TIGERweb answered ${r.status}`); return r.json(); }).catch(err => { delete cache[k]; throw err; });
  return cache[k];
}

/** Add the Texas boundary layers to a map (empty and hidden until turned on). Call after the style loads. */
export function addBoundaries(map, { before } = {}) {
  for (const k of ['state', 'county', 'city']) if (!map.getSource(`bd-${k}`)) map.addSource(`bd-${k}`, { type: 'geojson', data: EMPTY });
  const add = (l) => { if (!map.getLayer(l.id)) map.addLayer({ ...l, layout: { ...(l.layout || {}), visibility: 'none' } }, before); };
  add({ id: 'bd-city-fill', type: 'fill', source: 'bd-city', paint: { 'fill-color': '#c77dff', 'fill-opacity': 0.06 } });
  add({ id: 'bd-city', type: 'line', source: 'bd-city', paint: { 'line-color': '#c77dff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 12, 1.8], 'line-opacity': 0.9 } });
  add({ id: 'bd-county', type: 'line', source: 'bd-county', paint: { 'line-color': '#e8edf3', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 2], 'line-opacity': 0.7, 'line-dasharray': [4, 2] } });
  add({ id: 'bd-state', type: 'line', source: 'bd-state', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 10, 3.5], 'line-opacity': 0.9 } });
  add({ id: 'bd-county-lbl', type: 'symbol', source: 'bd-county', minzoom: 6.5, layout: { 'text-field': ['get', 'BASENAME'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'symbol-placement': 'point' }, paint: { 'text-color': '#e8edf3', 'text-opacity': 0.75, 'text-halo-color': '#04070b', 'text-halo-width': 1.2 } });
  add({ id: 'bd-city-lbl', type: 'symbol', source: 'bd-city', minzoom: 9, layout: { 'text-field': ['get', 'BASENAME'], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#e0c3ff', 'text-halo-color': '#04070b', 'text-halo-width': 1.2 } });
}
/** Groups for the panel: state line, counties, city limits. */
export const BOUNDARY_GROUPS = [
  { id: 'bd-state', label: 'Texas state line', swatch: '#ffffff', line: true, layers: ['bd-state'], load: 'state', section: 'Boundaries' },
  { id: 'bd-county', label: 'County lines', swatch: '#e8edf3', line: true, dash: true, layers: ['bd-county', 'bd-county-lbl'], load: 'county', section: 'Boundaries' },
  { id: 'bd-city', label: 'City limits', swatch: '#c77dff', line: true, layers: ['bd-city-fill', 'bd-city', 'bd-city-lbl'], load: 'city', section: 'Boundaries' },
];

/**
 * A "Layers" button and panel on the map. groups: [{ id, label, layers: [map layer ids],
 * swatch, line, section, on (default), load: boundary key }]. Choices are remembered
 * under `key`. Returns { set(id, on), isOn(id), apply(), refresh() }.
 */
export function layerPanel(map, { key, groups, onToggle, title = 'Layers', inline = null }) {
  const saved = store.settings().mapLayers?.[key] || {};
  const st = Object.fromEntries(groups.map(g => [g.id, saved[g.id] ?? !!g.on]));
  const status = {}, live = {};
  const wrap = document.createElement('div'); wrap.className = 'mlx';
  // inline: rows go into an existing layer box instead of a button and panel of their own.
  if (inline) { wrap.className = 'mlinline'; wrap.innerHTML = '<div class="mlpanel" role="group" aria-label="Boundaries"></div><button class="mlbtn" hidden></button>'; inline.appendChild(wrap); }
  else { wrap.innerHTML = `<button class="mlbtn" aria-expanded="false" title="Turn map layers on and off">☰ ${esc(title)}</button><div class="mlpanel hidden" role="group" aria-label="Map layers"></div>`; map.getContainer().appendChild(wrap); }
  const btn = wrap.querySelector('.mlbtn'), panel = wrap.querySelector('.mlpanel');
  const save = () => { const all = store.settings().mapLayers || {}; store.saveSettings({ mapLayers: { ...all, [key]: st } }); };
  function render() {
    let sec = null, h = '';
    for (const g of groups) {
      if (g.hidden) continue;
      if (g.section !== sec) { sec = g.section; if (sec) h += `<div class="mlsec">${esc(sec)}</div>`; }
      const s = status[g.id];
      h += `<label class="mlrow"><input type="checkbox" data-g="${g.id}"${st[g.id] ? ' checked' : ''}><i class="${g.line ? `ln${g.dash ? ' dash' : ''}` : 'sq'}" style="--c:${g.swatch || '#ccc'}"></i><span>${esc(g.label)}${s ? ` <em class="${s.err ? 'warnl' : 'faint'}">${esc(s.text)}</em>` : ''}</span></label>`;
    }
    if (!inline) h += '<div class="mlfoot"><button class="small ghost" data-all="0">All off</button><button class="small ghost" data-all="1">All on</button></div>';
    panel.innerHTML = h;
  }
  async function load(g) {
    // A group with its own loader (transportation layers): run it each time it is turned on.
    if (g.loader) {
      if (status[g.id]?.text === 'loading…') return;
      status[g.id] = { text: 'loading…' }; render();
      try { status[g.id] = { done: true, text: await g.loader(map, () => !!st[g.id], (text, err) => { status[g.id] = err ? { err: true, text } : { done: true, text }; render(); }) }; } catch (err) { status[g.id] = { err: true, text: err.message }; }
      render(); return;
    }
    if (!g.load) return;
    // Already downloaded: put it back (a basemap change empties the source).
    if (status[g.id]?.done) { boundary(g.load).then(d => map.getSource(`bd-${g.load}`)?.setData(d)); return; }
    if (status[g.id]?.text === 'loading…') return;
    status[g.id] = { text: 'loading…' }; render();
    try {
      const d = await boundary(g.load);
      map.getSource(`bd-${g.load}`)?.setData(d);
      status[g.id] = { done: true, text: g.load === 'city' ? `${d.features.length} cities` : g.load === 'county' ? `${d.features.length} counties` : '' };
    } catch (err) { status[g.id] = { err: true, text: err.message }; }
    render();
  }
  function apply() {
    for (const g of groups) {
      for (const l of g.layers) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', st[g.id] ? 'visible' : 'none');
      if (g.loader) { if (st[g.id] && !live[g.id]) { live[g.id] = true; load(g); } else if (!st[g.id]) live[g.id] = false; }
      else if (st[g.id]) load(g);
    }
  }
  function set(id, on, { quiet = false } = {}) { if (!(id in st)) return; st[id] = !!on; if (!quiet) save(); apply(); render(); }
  btn.addEventListener('click', () => { const open = panel.classList.toggle('hidden') === false; btn.setAttribute('aria-expanded', open); if (open) render(); });
  panel.addEventListener('change', (e) => { const id = e.target.dataset.g; if (!id) return; set(id, e.target.checked); onToggle?.(id, st[id]); });
  panel.addEventListener('click', (e) => { const a = e.target.dataset.all; if (a == null) return; for (const g of groups) if (!g.hidden) st[g.id] = a === '1'; save(); apply(); render(); onToggle?.(null); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.classList.contains('hidden')) { panel.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); } });
  render(); apply();
  return { set, isOn: (id) => !!st[id], apply, refresh: render, state: st };
}
