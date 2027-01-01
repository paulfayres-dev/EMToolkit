// Lifeline status map layer: each facility in the shared facilities register
// that supports a FEMA Community Lifeline, colored by that lifeline's status
// for the current incident (as last set in the Situation Report).
//
// Pure parts (lifelineGeo, lifelinePopup, lifelineCounts) are testable in Node.
import { esc } from './store.js';
import { LIFELINES, LL_STATUS } from './sitreplib.js';
import { isSensitive } from './facilities.js';

/** Facilities with a lifeline and a location, as GeoJSON points colored by status. */
export function lifelineGeo(facilities = [], now = {}, { incidentName = '' } = {}) {
  const features = [];
  for (const f of facilities) {
    if (!f || f.deletedAt || isSensitive(f) || !f.lifeline || !LIFELINES[f.lifeline]) continue;
    const lat = +f.lat, lon = +f.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const rec = now[f.lifeline], st = LL_STATUS[rec?.status] ? rec.status : 'unknown';
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { id: f.id || '', name: f.name || 'Facility', lifeline: f.lifeline, life: LIFELINES[f.lifeline].label, status: st, statusLabel: LL_STATUS[st].label,
        color: LL_STATUS[st].color, rank: LL_STATUS[st].rank, critical: !!f.critical, at: rec?.at || '', by: rec?.by || '', note: rec?.note || '', incident: incidentName } });
  }
  // unstable drawn last, on top
  features.sort((a, b) => a.properties.rank - b.properties.rank);
  return { type: 'FeatureCollection', features };
}
/** Counts by status: { total, unstable, stabilizing, stable, unknown }. */
export function lifelineCounts(geo) {
  const out = { total: 0, unstable: 0, stabilizing: 0, stable: 0, unknown: 0 };
  for (const f of geo?.features || []) { out.total++; out[f.properties.status]++; }
  return out;
}
/** Popup HTML for one facility point (properties from lifelineGeo; MapLibre may hand back strings). */
export function lifelinePopup(p = {}) {
  const when = p.at ? new Date(p.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return `<b>${esc(p.name)}</b>${String(p.critical) === 'true' ? ' <span class="tag">Critical</span>' : ''}`
    + `<br>${esc(p.life)} lifeline: <b style="color:${esc(p.color)}">${esc(p.statusLabel)}</b>`
    + (p.incident ? `<br><span class="muted">${esc(p.incident)}${when ? `, set ${esc(when)}` : ''}${p.by ? ` by ${esc(p.by)}` : ''}</span>` : '<br><span class="muted">No incident open: lifelines not assessed</span>')
    + (p.note ? `<br>${esc(p.note)}` : '')
    + '<br><a href="sitrep.html">Set lifeline status</a> · <a href="facilities.html">Facilities</a>';
}

export const LIFELINE_POPUP_LAYERS = ['life'];
/** Add the source and layer (hidden until its group turns it on). */
export function addLifelines(map, { before } = {}) {
  if (map.getSource('life')) return;
  map.addSource('life', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const b = before && map.getLayer(before) ? before : undefined;
  map.addLayer({ id: 'life', type: 'circle', source: 'life', layout: { visibility: 'none' },
    paint: { 'circle-radius': ['case', ['get', 'critical'], 7, 5], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#0b0f14', 'circle-stroke-width': 1.5 } }, b);
}
/**
 * The layer panel group. getData() returns { facilities, now, incidentName }.
 * state.counts is filled each time the layer is drawn.
 */
export function lifelineGroup({ on = false, section = 'Operations', getData, onData } = {}) {
  const g = {
    id: 'life', label: 'Lifeline Status (Facilities)', swatch: LL_STATUS.unstable.color, layers: ['life'], section, on,
    state: { counts: null },
    redraw(map) {
      const d = getData?.() || {}, geo = lifelineGeo(d.facilities, d.now, { incidentName: d.incidentName });
      map.getSource('life')?.setData(geo); g.state.counts = lifelineCounts(geo); onData?.(g.state.counts);
      return g.state.counts;
    },
    loader(map, isOn) {
      if (!isOn) return '';
      const c = g.redraw(map);
      return c.total ? `${c.total} ${c.total === 1 ? 'facility' : 'facilities'}${c.unstable ? `, ${c.unstable} unstable` : ''}` : 'No facilities with a lifeline';
    },
  };
  return g;
}
