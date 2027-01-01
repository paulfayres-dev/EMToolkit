// Burn bans on a map: the Texas A&M Forest Service county burn ban layer,
// with this agency's own order laid over its county.
//
// Source: gis.tfs.tamu.edu EOC/BurnBan FeatureServer layer 0
// (TXFireGeodatabase.dbo.vw_BurnBanStatus). One polygon per Texas county with
// County, BurnBan ('Yes' or 'No') and StartDate (epoch ms). The Forest Service
// updates it daily as a public service; counties set and lift their own bans,
// so the county's order is what governs. The server allows browser requests.
//
// The last good copy is kept on this device so the layer still shows, marked
// with its age, when the server cannot be reached.

export const TFS_BURNBAN_URL = 'https://gis.tfs.tamu.edu/arcgis/rest/services/EOC/BurnBan/FeatureServer/0/query';
export const TFS_BURNBAN_PAGE = 'https://tfsweb.tamu.edu/burnbans/';
export const BAN_COLOR = '#d62828';
const CACHE_KEY = 'emt:tfsBurnBan';
const REFRESH_MS = 30 * 60 * 1000;
const EMPTY = { type: 'FeatureCollection', features: [] };

export function queryUrl() {
  const p = new URLSearchParams({ f: 'geojson', where: '1=1', outFields: 'County,BurnBan,StartDate', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.005', geometryPrecision: '4' });
  return `${TFS_BURNBAN_URL}?${p}`;
}

/** "Kaufman County" / "kaufman" / "Kaufman" all become "kaufman". */
export const countyKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+county$/, '').replace(/\s+/g, ' ');

/**
 * Pure: the Forest Service GeoJSON to map features.
 * Each feature gets { county, ban: 'yes' | 'no' | 'local', start, mine, local }.
 * 'local' means this agency's order is in effect but the Forest Service map does not show it yet.
 * local: { adopted, ends, id } from burnban.activeBan(), or null.
 */
export function toBanGeo(fc, { myCounty = '', local = null } = {}) {
  const mine = countyKey(myCounty);
  const features = (fc?.features || []).filter(f => f && f.geometry && f.properties).map(f => {
    const p = f.properties, county = String(p.County || '').trim();
    const yes = /^y/i.test(String(p.BurnBan || ''));
    const isMine = !!mine && countyKey(county) === mine;
    const ban = yes ? 'yes' : isMine && local ? 'local' : 'no';
    const start = typeof p.StartDate === 'number' && p.StartDate > 0 ? new Date(p.StartDate).toISOString() : '';
    return { type: 'Feature', geometry: f.geometry, properties: { county, ban, start, mine: isMine, local: isMine && local ? JSON.stringify(local) : '' } };
  });
  return { type: 'FeatureCollection', features };
}

/** Pure: how many counties show a ban, and whether yours does. */
export function banCounts(geo, myCounty = '') {
  const fs = geo?.features || [], mine = countyKey(myCounty);
  const m = mine ? fs.find(f => countyKey(f.properties.county) === mine) : null;
  return { total: fs.length, banned: fs.filter(f => f.properties.ban !== 'no').length, mine: m ? m.properties.ban : null };
}

const dateText = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Pure: popup HTML for one county feature. */
export function banPopup(p, { fetchedAt = '' } = {}) {
  const name = `${escH(p.county)} County`;
  let local = null; try { local = p.local ? JSON.parse(p.local) : null; } catch { local = null; }
  const lines = [];
  if (p.ban === 'yes') lines.push(`<b>${name}: Burn Ban in Effect</b>${p.start ? `<br>Since ${escH(dateText(p.start))} (Forest Service map)` : ''}`);
  else if (p.ban === 'local') lines.push(`<b>${name}: Burn Ban in Effect</b><br>Your order is recorded here; the Forest Service map does not show it yet.`);
  else lines.push(`<b>${name}: No Burn Ban</b><br>The Forest Service map shows no ban.`);
  if (p.mine) {
    if (local) lines.push(`Your order: adopted ${escH(dateText(local.adopted) || 'date not recorded')}${local.ends ? `, ends ${escH(dateText(local.ends))}` : ''}. <a href="declarations.html#burnban">Open the order</a>`);
    else if (p.ban === 'yes') lines.push('No order is recorded here for your county. <a href="declarations.html#burnban">Record it</a>');
    else lines.push('<a href="declarations.html#burnban">Burn ban and KBDI</a>');
  }
  lines.push(`<span class="faint">Texas A&amp;M Forest Service, updated daily as a public service${fetchedAt ? `; loaded ${escH(new Date(fetchedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}` : ''}. The county's order governs.</span>`);
  return lines.join('<br>');
}

function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; } }
function writeCache(v) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(v)); } catch { /* full: keep going without a copy */ } }

/** The Forest Service layer, or the last saved copy if the server cannot be reached. { fc, fetchedAt, stale } */
export async function fetchBurnBans({ fetchFn = fetch } = {}) {
  try {
    const r = await fetchFn(queryUrl(), { cache: 'no-store' });
    if (!r.ok) throw new Error(`Forest Service map answered ${r.status}`);
    const fc = await r.json();
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) throw new Error('Forest Service map sent no counties');
    const v = { fc, fetchedAt: new Date().toISOString() };
    writeCache(v);
    return { ...v, stale: false };
  } catch (err) {
    const c = readCache();
    if (c?.fc) return { ...c, stale: true, error: err.message };
    throw err;
  }
}

/** Add the source and layers. before: a layer id to draw under. */
export function addBurnBans(map, { before } = {}) {
  if (map.getSource('bban')) return;
  map.addSource('bban', { type: 'geojson', data: EMPTY, attribution: 'Burn bans: Texas A&M Forest Service' });
  const b = before && map.getLayer(before) ? before : undefined;
  map.addLayer({ id: 'bban', type: 'fill', source: 'bban', filter: ['!=', ['get', 'ban'], 'no'], paint: { 'fill-color': BAN_COLOR, 'fill-opacity': 0.22 } }, b);
  map.addLayer({ id: 'bban-l', type: 'line', source: 'bban', filter: ['!=', ['get', 'ban'], 'no'], paint: { 'line-color': '#ff6b6b', 'line-width': 1.2 } }, b);
  // Your county: a heavier outline whatever its status.
  map.addLayer({ id: 'bban-mine', type: 'line', source: 'bban', filter: ['==', ['get', 'mine'], true], paint: { 'line-color': '#ffffff', 'line-width': 2 } }, b);
}

export const BURNBAN_POPUP_LAYERS = ['bban'];

/**
 * The layer-panel group. getLocal() returns { myCounty, local } at load time.
 * The loader fetches when the layer is turned on and again every 30 minutes while it stays on.
 */
export function burnBanGroup({ on = true, section = 'Hazards', getLocal = () => ({}), onData = () => {} } = {}) {
  let timer = null, last = null;
  const state = { fetchedAt: '', counts: null };
  async function fill(map, report) {
    const res = await fetchBurnBans();
    const { myCounty = '', local = null } = getLocal() || {};
    const geo = toBanGeo(res.fc, { myCounty, local });
    last = geo; state.fetchedAt = res.fetchedAt; state.counts = banCounts(geo, myCounty);
    map.getSource('bban')?.setData(geo);
    onData(state);
    const text = `${state.counts.banned} of ${state.counts.total} counties${res.stale ? `, saved copy from ${new Date(res.fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}`;
    report?.(text, false);
    return text;
  }
  return {
    id: 'bban', label: 'Burn Bans (Texas A&M Forest Service)', swatch: BAN_COLOR, layers: ['bban', 'bban-l', 'bban-mine'], section, on,
    state,
    redraw(map) { if (last) map.getSource('bban')?.setData(last); },
    async loader(map, isOn, report) {
      clearInterval(timer);
      timer = setInterval(() => { if (!isOn()) { clearInterval(timer); return; } fill(map, report).catch(err => report?.(err.message, true)); }, REFRESH_MS);
      return fill(map, report);
    },
  };
}
