// Map: custom basemap styles (OpenFreeMap vector tiles), terrain, 3-D buildings,
// and rendering of model results (concentration raster, threat zones, envelopes).
/* global maplibregl */
import { TERRARIUM_URL } from './terrain.js';
import { makeLocalFrame, circle } from './geo.js';
import { uncertaintySector } from './facilities.js';

const OFM = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

const PALETTES = {
  dark: { bg: '#0a0f15', land: '#0c1219', wood: '#0d1a16', resid: '#111822', indus: '#151a22', park: '#0d1a15', water: '#06111d', waterline: '#0b2033',
    road: ['#1f2834', '#2a3544', '#344256', '#3e4f66'], rail: '#2a3340', bldg: ['#18212d', '#26354a'], label: '#9fb0c4', halo: '#05080c', boundary: '#3a4a5e',
    hill: { shadow: '#000000', highlight: '#2b3f55', accent: '#0f1a25', ex: 0.45 } },
  light: { bg: '#eef1f4', land: '#f2f4f6', wood: '#dde9dd', resid: '#e8eaee', indus: '#e3e5ea', park: '#dcebd9', water: '#b9d3e6', waterline: '#a7c6de',
    road: ['#ffffff', '#ffffff', '#fbe9c6', '#f6d79a'], rail: '#b8bec8', bldg: ['#d9dde3', '#c7ced8'], label: '#3c4654', halo: '#ffffff', boundary: '#9aa6b5',
    hill: { shadow: '#5a6b7e', highlight: '#ffffff', accent: '#9aa9b9', ex: 0.3 } },
};

export function buildStyle(theme = 'dark') {
  const sat = theme === 'satellite';
  const P = PALETTES[sat ? 'dark' : theme];
  const layers = [
    { id: 'bg', type: 'background', paint: { 'background-color': P.bg } },
  ];
  if (sat) {
    layers.push({ id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-saturation': -0.15, 'raster-contrast': 0.05, 'raster-brightness-max': 0.85 } });
  } else {
    layers.push(
      { id: 'landcover-wood', type: 'fill', source: 'ofm', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['wood', 'forest']]], paint: { 'fill-color': P.wood, 'fill-opacity': 0.8 } },
      { id: 'landcover-grass', type: 'fill', source: 'ofm', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wetland']]], paint: { 'fill-color': P.park, 'fill-opacity': 0.45 } },
      { id: 'landuse-res', type: 'fill', source: 'ofm', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'neighbourhood']]], paint: { 'fill-color': P.resid, 'fill-opacity': 0.9 } },
      { id: 'landuse-ind', type: 'fill', source: 'ofm', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['industrial', 'commercial', 'retail', 'railway']]], paint: { 'fill-color': P.indus, 'fill-opacity': 0.9 } },
      { id: 'park', type: 'fill', source: 'ofm', 'source-layer': 'park', paint: { 'fill-color': P.park, 'fill-opacity': 0.6 } },
    );
  }
  layers.push({ id: 'hillshade', type: 'hillshade', source: 'hillshade-dem', paint: {
    'hillshade-shadow-color': P.hill.shadow, 'hillshade-highlight-color': P.hill.highlight, 'hillshade-accent-color': P.hill.accent,
    'hillshade-exaggeration': sat ? 0.15 : P.hill.ex } });
  if (!sat) {
    layers.push(
      { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', paint: { 'fill-color': P.water } },
      { id: 'waterway', type: 'line', source: 'ofm', 'source-layer': 'waterway', paint: { 'line-color': P.waterline, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 2.5] } },
      { id: 'aeroway', type: 'fill', source: 'ofm', 'source-layer': 'aeroway', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': P.indus, 'fill-opacity': 0.8 } },
    );
  }
  const roadW = (base) => ['interpolate', ['exponential', 1.6], ['zoom'], 6, base * 0.3, 10, base, 14, base * 3.2, 18, base * 18];
  const roads = [
    ['road-minor', ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track', 'path']]], P.road[0], 0.5, 12],
    ['road-secondary', ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]], P.road[1], 0.8, 9],
    ['road-primary', ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]], P.road[2], 1.0, 7],
    ['road-motorway', ['==', ['get', 'class'], 'motorway'], P.road[3], 1.3, 5],
  ];
  for (const [id, filter, color, w, minz] of roads) {
    layers.push({ id, type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: minz, filter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': sat ? 'rgba(255,255,255,0.35)' : color, 'line-width': roadW(w), 'line-opacity': sat ? 0.6 : 1 } });
  }
  layers.push({ id: 'rail', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 10, filter: ['==', ['get', 'class'], 'rail'],
    paint: { 'line-color': P.rail, 'line-width': 1.2, 'line-dasharray': [3, 2] } });
  layers.push({ id: 'boundary', type: 'line', source: 'ofm', 'source-layer': 'boundary', filter: ['<=', ['get', 'admin_level'], 4],
    paint: { 'line-color': P.boundary, 'line-width': 1, 'line-dasharray': [2, 2], 'line-opacity': 0.6 } });
  layers.push({ id: 'building-3d', type: 'fill-extrusion', source: 'ofm', 'source-layer': 'building', minzoom: 13,
    paint: {
      'fill-extrusion-color': sat ? '#cfd8e3' : ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, P.bldg[0], 60, P.bldg[1]],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 6]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': sat ? 0.55 : 0.88,
    } });
  const font = ['Noto Sans Regular'];
  layers.push(
    { id: 'label-road', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 13,
      layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': font, 'text-size': 10.5 },
      paint: { 'text-color': P.label, 'text-halo-color': P.halo, 'text-halo-width': 1.4, 'text-opacity': 0.85 } },
    { id: 'label-water', type: 'symbol', source: 'ofm', 'source-layer': 'water_name',
      layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Italic'], 'text-size': 11 },
      paint: { 'text-color': sat ? '#cfe8ff' : '#5f8db3', 'text-halo-color': P.halo, 'text-halo-width': 1 } },
    { id: 'label-place', type: 'symbol', source: 'ofm', 'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'hamlet', 'neighbourhood']]],
      layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Bold'],
        'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 },
      paint: { 'text-color': sat ? '#ffffff' : P.label, 'text-halo-color': P.halo, 'text-halo-width': 1.6 } },
  );
  return {
    version: 8, glyphs: GLYPHS,
    sources: {
      ofm: { type: 'vector', url: OFM, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
      'terrain-dem': { type: 'raster-dem', tiles: [TERRARIUM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>' },
      'hillshade-dem': { type: 'raster-dem', tiles: [TERRARIUM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 15 },
      ...(sat ? { satellite: { type: 'raster', tiles: [ESRI], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' } } : {}),
    },
    layers,
    sky: { 'sky-color': sat || theme === 'dark' ? '#0b1624' : '#cfe1f2', 'horizon-color': sat || theme === 'dark' ? '#1c2d44' : '#eef4fa', 'fog-color': sat || theme === 'dark' ? '#0a0f15' : '#eef1f4', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.85 },
  };
}

// Hazard colour ramp for the concentration raster: tie colours to the LOC bands.
function hex(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lerp(a, b, t) { return a + (b - a) * t; }

export function rampStops(levels) {
  // levels sorted highest → lowest, each {value, color}
  const L = [...levels].sort((a, b) => b.value - a.value);
  const lo = L[L.length - 1].value / 10;
  const stops = [[Math.log10(lo), [...hex(L[L.length - 1].color), 0]]];
  for (let k = L.length - 1; k >= 0; k--) stops.push([Math.log10(L[k].value), [...hex(L[k].color), 0.42 + 0.14 * (L.length - 1 - k)]]);
  stops.push([Math.log10(L[0].value * 10), [255, 235, 245, 0.92]]);
  return stops;
}

export function renderRaster(grid, levels) {
  const { na, nb, ppm } = grid;
  const cvs = document.createElement('canvas');
  // image x → crosswind b (left→right = bMax→bMin flipped below), y → along-wind a (top = aMax)
  cvs.width = nb; cvs.height = na;
  const g = cvs.getContext('2d');
  const img = g.createImageData(nb, na);
  const stops = rampStops(levels);
  const lut = new Uint8ClampedArray(256 * 4);
  const lmin = stops[0][0], lmax = stops[stops.length - 1][0];
  for (let k = 0; k < 256; k++) {
    const l = lmin + (lmax - lmin) * k / 255;
    let i = 0; while (i < stops.length - 2 && l > stops[i + 1][0]) i++;
    const [l0, c0] = stops[i], [l1, c1] = stops[i + 1];
    const t = Math.min(1, Math.max(0, (l - l0) / (l1 - l0)));
    lut[k * 4] = lerp(c0[0], c1[0], t); lut[k * 4 + 1] = lerp(c0[1], c1[1], t); lut[k * 4 + 2] = lerp(c0[2], c1[2], t);
    lut[k * 4 + 3] = 255 * lerp(c0[3], c1[3], t);
  }
  for (let i = 0; i < na; i++) {
    const row = na - 1 - i; // a increases upward in image
    for (let j = 0; j < nb; j++) {
      const v = ppm[i * nb + j];
      const col = nb - 1 - j; // b increases to the left (crosswind left of downwind)
      const o = (row * nb + col) * 4;
      if (!(v > 0)) { img.data[o + 3] = 0; continue; }
      const l = Math.log10(v);
      if (l < lmin) { img.data[o + 3] = 0; continue; }
      const k = Math.min(255, Math.max(0, Math.round((l - lmin) / (lmax - lmin) * 255)));
      img.data[o] = lut[k * 4]; img.data[o + 1] = lut[k * 4 + 1]; img.data[o + 2] = lut[k * 4 + 2]; img.data[o + 3] = lut[k * 4 + 3];
    }
  }
  g.putImageData(img, 0, 0);
  // upscale with smoothing for a soft look
  const up = document.createElement('canvas');
  const s = Math.max(1, Math.floor(1400 / Math.max(na, nb)));
  up.width = nb * s; up.height = na * s;
  const ug = up.getContext('2d');
  ug.imageSmoothingEnabled = true; ug.imageSmoothingQuality = 'high';
  ug.filter = 'blur(1.2px)';
  ug.drawImage(cvs, 0, 0, up.width, up.height);
  return { url: up.toDataURL('image/png'), stops };
}

// Rotate and tilt buttons (mouse: right-drag or Ctrl+drag; touch: two-finger twist / drag).
class ViewControl {
  onAdd(map) {
    this.map = map;
    const c = document.createElement('div');
    c.className = 'maplibregl-ctrl maplibregl-ctrl-group viewctl';
    const b = (txt, title, fn) => { const e = document.createElement('button'); e.type = 'button'; e.title = title; e.setAttribute('aria-label', title); e.textContent = txt; e.onclick = fn; c.appendChild(e); };
    b('⟲', 'Rotate left 15° (or right-drag the map)', () => map.easeTo({ bearing: map.getBearing() - 15, duration: 300 }));
    b('⟳', 'Rotate right 15°', () => map.easeTo({ bearing: map.getBearing() + 15, duration: 300 }));
    b('⤒', 'Tilt up (more 3-D) — or Ctrl+drag up/down', () => map.easeTo({ pitch: Math.min(80, map.getPitch() + 10), duration: 300 }));
    b('⤓', 'Tilt down (flatter)', () => map.easeTo({ pitch: Math.max(0, map.getPitch() - 10), duration: 300 }));
    b('⌂', 'Reset view: north up, flat', () => map.easeTo({ bearing: 0, pitch: 0, duration: 500 }));
    this.c = c; return c;
  }
  onRemove() { this.c.remove(); }
}

export class MapView {
  constructor(container, { center, zoom, theme = 'dark', onStyle }) {
    this.theme = theme;
    this.onStyle = onStyle;
    this.map = new maplibregl.Map({
      container, style: buildStyle(theme), center, zoom, pitch: 0, maxPitch: 80,
      attributionControl: { compact: true }, canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    this.map.addControl(new ViewControl(), 'top-right');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    this.terrainOn = false;
    this.layersState = null;
    // Keep the WebGL canvas matched to its column whenever the layout changes (panel collapse, window resize).
    if ('ResizeObserver' in window) new ResizeObserver(() => this.map.resize()).observe(this.map.getContainer());
    this.map.on('webglcontextlost', () => document.dispatchEvent(new CustomEvent('ps:glLost')));
    this.map.on('webglcontextrestored', () => document.dispatchEvent(new CustomEvent('ps:glRestored')));
    this.map.on('style.load', () => { this._installResultLayers(); if (this.terrainOn) this._applyTerrain(); onStyle?.(); });
  }

  setTheme(theme) {
    this.theme = theme;
    this.map.setStyle(buildStyle(theme), { diff: false });
  }

  setScaleUnits(units) {
    const ctl = this.map._controls.find(c => c instanceof maplibregl.ScaleControl);
    ctl?.setUnit(units === 'imperial' ? 'imperial' : 'metric');
  }

  toggle3D(on) {
    this.terrainOn = on;
    this._applyTerrain();
    this.map.easeTo({ pitch: on ? 60 : 0, bearing: on ? this.map.getBearing() || -20 : 0, duration: 1200 });
  }
  _applyTerrain() {
    if (!this.map.getSource('terrain-dem')) return;
    this.map.setTerrain(this.terrainOn ? { source: 'terrain-dem', exaggeration: 1.4 } : null);
  }

  _firstSymbol() { return this.map.getStyle().layers.find(l => l.type === 'symbol')?.id; }

  _installResultLayers() {
    const m = this.map;
    const empty = { type: 'FeatureCollection', features: [] };
    const add = (id, src) => { if (!m.getSource(id)) m.addSource(id, src); };
    add('res-zones', { type: 'geojson', data: empty });
    add('res-lines', { type: 'geojson', data: empty });
    add('res-points', { type: 'geojson', data: empty });
    add('res-erg', { type: 'geojson', data: empty });
    const below = m.getLayer('building-3d') ? 'building-3d' : this._firstSymbol();
    const top = this._firstSymbol();
    m.addLayer({ id: 'zones-fill', type: 'fill', source: 'res-zones', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.1] } }, below);
    m.addLayer({ id: 'zones-glow', type: 'line', source: 'res-zones', paint: { 'line-color': ['get', 'color'], 'line-width': 9, 'line-blur': 8, 'line-opacity': 0.45 } }, below);
    m.addLayer({ id: 'zones-line', type: 'line', source: 'res-zones', paint: { 'line-color': ['get', 'color'], 'line-width': 1.8 } }, below);
    m.addLayer({ id: 'zones-3d', type: 'fill-extrusion', source: 'res-zones', layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['coalesce', ['get', 'h'], 20], 'fill-extrusion-opacity': 0.22 } });
    m.addLayer({ id: 'lines-dash', type: 'line', source: 'res-lines', filter: ['==', ['get', 'kind'], 'envelope'],
      paint: { 'line-color': '#c8d6ea', 'line-width': 1.4, 'line-dasharray': [4, 3], 'line-opacity': 0.75 } }, top);
    m.addLayer({ id: 'lines-traj', type: 'line', source: 'res-lines', filter: ['==', ['get', 'kind'], 'trajectory'],
      paint: { 'line-color': '#ffffff', 'line-width': 1.2, 'line-dasharray': [1, 2.5], 'line-opacity': 0.55 } }, top);
    m.addLayer({ id: 'lines-ring', type: 'line', source: 'res-lines', filter: ['==', ['get', 'kind'], 'ring'],
      paint: { 'line-color': '#8fa3bd', 'line-width': 0.8, 'line-opacity': 0.35 } }, top);
    m.addLayer({ id: 'erg-fill', type: 'fill', source: 'res-erg', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 } }, top);
    m.addLayer({ id: 'erg-line', type: 'line', source: 'res-erg', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [6, 3] } }, top);
    // model comparison: agreement bands (stacked, so more members = darker), member outlines, planning-area outline
    add('cmp', { type: 'geojson', data: this.cmpFC || empty });
    m.addLayer({ id: 'cmp-band', type: 'fill', source: 'cmp', filter: ['==', ['get', 'kind'], 'band'], paint: { 'fill-color': '#9fd3ff', 'fill-opacity': ['coalesce', ['get', 'op'], 0.08] } }, top);
    m.addLayer({ id: 'cmp-member', type: 'line', source: 'cmp', filter: ['==', ['get', 'kind'], 'member'],
      paint: { 'line-color': ['get', 'color'], 'line-width': 1.8, 'line-dasharray': [3, 2], 'line-opacity': 0.95 } }, top);
    m.addLayer({ id: 'cmp-union-casing', type: 'line', source: 'cmp', filter: ['==', ['get', 'kind'], 'union'], paint: { 'line-color': '#04070b', 'line-width': 5, 'line-opacity': 0.7 } }, top);
    m.addLayer({ id: 'cmp-union', type: 'line', source: 'cmp', filter: ['==', ['get', 'kind'], 'union'], paint: { 'line-color': '#ffffff', 'line-width': 2.6 } }, top);
    m.addLayer({ id: 'pts-label', type: 'symbol', source: 'res-points',
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 0], 'text-allow-overlap': false },
      paint: { 'text-color': ['coalesce', ['get', 'color'], '#e6edf5'], 'text-halo-color': '#05080c', 'text-halo-width': 1.6 } });
    // area evacuation plan: corridors (width ∝ share of evacuating roads), routes to shelters, exit / traffic-control points
    add('plan', { type: 'geojson', data: this.planFC || empty });
    m.addLayer({ id: 'plan-corr', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'corr'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.75, 'line-width': ['interpolate', ['linear'], ['get', 'f'], 0, 1.5, 1, 9] } });
    m.addLayer({ id: 'plan-shel', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'shel'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#5ab0ff', 'line-width': 3.2, 'line-dasharray': [2, 1.5] } });
    m.addLayer({ id: 'plan-exit', type: 'circle', source: 'plan', filter: ['==', ['get', 'kind'], 'exit'],
      paint: { 'circle-radius': 10, 'circle-color': '#0b1220', 'circle-stroke-color': '#2ee6a6', 'circle-stroke-width': 2.5 } });
    m.addLayer({ id: 'plan-exit-lbl', type: 'symbol', source: 'plan', filter: ['==', ['get', 'kind'], 'exit'],
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true }, paint: { 'text-color': '#2ee6a6' } });
    // evacuation routes: dark casing, line coloured by the hazard it passes through, direction chevrons, end points
    add('routes', { type: 'geojson', data: this.routeFC || empty });
    m.addLayer({ id: 'route-casing', type: 'line', source: 'routes', filter: ['==', ['get', 'kind'], 'seg'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#04070b', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 10], 'line-opacity': 0.85 } });
    m.addLayer({ id: 'route-line', type: 'line', source: 'routes', filter: ['==', ['get', 'kind'], 'seg'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.6, 16, 6] } });
    m.addLayer({ id: 'route-arrows', type: 'symbol', source: 'routes', filter: ['==', ['get', 'kind'], 'seg'],
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 70, 'text-field': '›', 'text-font': ['Noto Sans Bold'], 'text-size': 16, 'text-keep-upright': false, 'text-rotation-alignment': 'map', 'text-allow-overlap': true },
      paint: { 'text-color': '#04070b', 'text-halo-color': 'rgba(255,255,255,.35)', 'text-halo-width': 0.5 } });
    m.addLayer({ id: 'route-link', type: 'line', source: 'routes', filter: ['==', ['get', 'kind'], 'link'], paint: { 'line-color': '#e6edf5', 'line-width': 1.4, 'line-dasharray': [1, 2] } });
    m.addLayer({ id: 'route-ends', type: 'circle', source: 'routes', filter: ['==', ['get', 'kind'], 'end'],
      paint: { 'circle-radius': 6, 'circle-color': '#2ee6a6', 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
    // critical facilities: halo for affected sites, category icon, name label when zoomed in
    add('facilities', { type: 'geojson', data: this.facFC || empty });
    this._addFacilityImages();
    const fvis = this.facVisible === false ? 'none' : 'visible';
    m.addLayer({ id: 'fac-halo', type: 'circle', source: 'facilities', filter: ['has', 'hit'], layout: { visibility: fvis },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 9, 14, 17], 'circle-color': ['get', 'hit'], 'circle-opacity': 0.28, 'circle-blur': 0.35,
        'circle-stroke-color': ['get', 'hit'], 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.95 } });
    m.addLayer({ id: 'fac-icons', type: 'symbol', source: 'facilities', layout: { visibility: fvis,
      'icon-image': ['concat', 'fac-', ['get', 'cat']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.32, 10, 0.42, 15, 0.55],
      'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'rank'],
      'text-field': ['step', ['zoom'], '', 13, ['get', 'label']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 10 },
      paint: { 'text-color': '#e6edf5', 'text-halo-color': '#05080c', 'text-halo-width': 1.4 } });
    if (this.layersState) this._restore();
  }

  /** Icon images keyed by category; supplied once by the app, re-added after every style change. */
  setFacilityIcons(images) { this.facImages = images; this._addFacilityImages(); }
  _addFacilityImages() {
    if (!this.facImages) return;
    for (const [k, img] of Object.entries(this.facImages)) if (!this.map.hasImage('fac-' + k)) this.map.addImage('fac-' + k, img, { pixelRatio: 2 });
  }
  setCompare(fc) { this.cmpFC = fc; this.map.getSource('cmp')?.setData(fc); }
  setPlan(fc) { this.planFC = fc; this.map.getSource('plan')?.setData(fc); }
  setRoutes(fc) { this.routeFC = fc; this.map.getSource('routes')?.setData(fc); }
  setFacilities(fc) { this.facFC = fc; this.map.getSource('facilities')?.setData(fc); }
  setFacilitiesVisible(on) {
    this.facVisible = on;
    for (const id of ['fac-halo', 'fac-icons']) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  _restore() {
    const s = this.layersState;
    if (s.raster) this.setRaster(s.raster.url, s.raster.coords);
    this.map.getSource('res-zones').setData(s.zones);
    this.map.getSource('res-lines').setData(s.lines);
    this.map.getSource('res-points').setData(s.points);
    if (s.erg) this.map.getSource('res-erg').setData(s.erg);
    this.setVolume(s.volume);
  }

  setRaster(url, coords) {
    const m = this.map;
    if (m.getSource('res-raster')) {
      m.getSource('res-raster').updateImage({ url, coordinates: coords });
    } else {
      m.addSource('res-raster', { type: 'image', url, coordinates: coords });
      m.addLayer({ id: 'raster', type: 'raster', source: 'res-raster', paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'zones-fill');
    }
  }
  clearRaster() {
    const m = this.map;
    if (m.getLayer('raster')) m.removeLayer('raster');
    if (m.getSource('res-raster')) m.removeSource('res-raster');
  }

  setVolume(on) {
    this.volume = on;
    if (this.map.getLayer('zones-3d')) this.map.setLayoutProperty('zones-3d', 'visibility', on ? 'visible' : 'none');
    if (this.layersState) this.layersState.volume = on;
  }

  /** Draw a full result. frame: local ENU frame at the source. */
  showResult(result, frame, levelsForRamp) {
    const zonesFC = { type: 'FeatureCollection', features: [] };
    const linesFC = { type: 'FeatureCollection', features: [] };
    const pointsFC = { type: 'FeatureCollection', features: [] };
    let raster = null;
    const ll = ([e, n]) => frame.toLngLat(e, n);
    if (result.kind === 'plume') {
      const g = result.grid;
      const corners = g.corners().map(ll);
      // image corners: top-left = (aMax, bMax), top-right = (aMax, bMin), bottom-right = (aMin, bMin), bottom-left = (aMin, bMax)
      const aM = g.aMin + g.na * g.da, bM = g.bMin + g.nb * g.db;
      const coords = [[aM, bM], [aM, g.bMin], [g.aMin, g.bMin], [g.aMin, bM]].map(([a, b]) => ll(g.toENU(a, b)));
      void corners;
      const r = renderRaster(g, levelsForRamp);
      raster = { url: r.url, coords };
      this.setRaster(r.url, coords);
      // zones, highest level drawn last (on top)
      const zs = [...result.zones].sort((a, b) => a.value - b.value);
      const Lmax = Math.max(...zs.map(z => z.reach), 200);
      const tier = Math.max(12, Math.min(110, Lmax / 120));
      zs.forEach((z, idx) => {
        // terraced "wedding-cake" volume: higher hazard levels stand taller
        const h = tier * (idx + 1);
        for (const poly of z.polys) {
          zonesFC.features.push({ type: 'Feature', properties: { name: z.name, color: z.color, h, fillOpacity: 0.05 + 0.03 * idx },
            geometry: { type: 'Polygon', coordinates: poly.map(r2 => r2.map(ll)) } });
        }
      });
      // trajectory
      linesFC.features.push({ type: 'Feature', properties: { kind: 'trajectory' }, geometry: { type: 'LineString', coordinates: result.traj.pts.map(p => ll([p.e, p.n])) } });
      // wind-uncertainty envelope (around the lowest-level zone)
      const sec = uncertaintySector(result);
      if (sec) {
        const { dirTo, half, R } = sec;
        const ring = [[0, 0]];
        for (let k = 0; k <= 40; k++) { const a = dirTo - half + 2 * half * k / 40; ring.push([R * Math.sin(a), R * Math.cos(a)]); }
        ring.push([0, 0]);
        linesFC.features.push({ type: 'Feature', properties: { kind: 'envelope' }, geometry: { type: 'LineString', coordinates: ring.map(ll) } });
      }
      // distance rings
      const maxR = Math.max(...result.zones.map(z => z.reach), 100);
      const step = niceStep(maxR / 3);
      for (let r2 = step; r2 <= maxR * 1.05; r2 += step) {
        linesFC.features.push({ type: 'Feature', properties: { kind: 'ring' }, geometry: { type: 'LineString', coordinates: circle(frame.lat0, frame.lon0, r2) } });
        const dirTo = ((result.met.windFromDeg + 180 + 90) % 360) * Math.PI / 180;
        pointsFC.features.push({ type: 'Feature', properties: { label: fmtRing(r2, this.units), color: '#8fa3bd' }, geometry: { type: 'Point', coordinates: ll([r2 * Math.sin(dirTo), r2 * Math.cos(dirTo)]) } });
      }
    } else {
      this.clearRaster();
      const c = result.blast?.center || result.center || [0, 0];
      const zones = result.thermal ? result.thermal.zones : result.blast.zones;
      const ctr = ll(c);
      const Rmax = Math.max(...zones.map(z => z.distance), 50);
      [...zones].sort((a, b) => b.distance - a.distance).forEach((z, idx) => {
        if (!(z.distance > 0)) return;
        zonesFC.features.push({ type: 'Feature', properties: { name: z.name, color: z.color, h: Math.max(8, Rmax / 25) * (idx + 1), fillOpacity: 0.06 + 0.04 * idx },
          geometry: { type: 'Polygon', coordinates: [circle(ctr[1], ctr[0], z.distance)] } });
      });
      if (result.thermal) {
        for (const [d, lab] of [[result.thermal.lethal1, '1 % lethality'], [result.thermal.lethal50, '50 % lethality']]) {
          if (d > 0) linesFC.features.push({ type: 'Feature', properties: { kind: 'envelope' }, geometry: { type: 'LineString', coordinates: circle(ctr[1], ctr[0], d) } });
          if (d > 0) pointsFC.features.push({ type: 'Feature', properties: { label: lab, color: '#c8d6ea' }, geometry: { type: 'Point', coordinates: frame.toLngLat(c[0], c[1] - d) } });
        }
      }
    }
    // VCE overlays on top of plume
    if (result.kind === 'plume' && result.blast) {
      const ctr = ll(result.blast.center);
      result.blast.zones.forEach((z, idx) => {
        if (!(z.distance > 0)) return;
        zonesFC.features.push({ type: 'Feature', properties: { name: z.name, color: z.color, h: 30, fillOpacity: 0.07 + 0.04 * idx },
          geometry: { type: 'Polygon', coordinates: [circle(ctr[1], ctr[0], z.distance)] } });
      });
    }
    this.map.getSource('res-zones').setData(zonesFC);
    this.map.getSource('res-lines').setData(linesFC);
    this.map.getSource('res-points').setData(pointsFC);
    this.layersState = { ...(this.layersState || {}), raster, zones: zonesFC, lines: linesFC, points: pointsFC, volume: this.volume };
    return { zonesFC };
  }

  clearResult() {
    const empty = { type: 'FeatureCollection', features: [] };
    this.clearRaster();
    ['res-zones', 'res-lines', 'res-points'].forEach(s => this.map.getSource(s)?.setData(empty));
    if (this.layersState) Object.assign(this.layersState, { raster: null, zones: empty, lines: empty, points: empty });
  }

  setERG(fc) {
    this.map.getSource('res-erg')?.setData(fc);
    this.layersState = { ...(this.layersState || { zones: { type: 'FeatureCollection', features: [] }, lines: { type: 'FeatureCollection', features: [] }, points: { type: 'FeatureCollection', features: [] } }), erg: fc };
  }

  fitResult(result, frame) {
    let pts = [];
    if (result.kind === 'plume') {
      for (const z of result.zones) for (const p of z.polys) for (const q of p[0]) pts.push(q);
      if (!pts.length) pts = [[-200, -200], [200, 200]];
    } else {
      const zones = result.thermal ? result.thermal.zones : result.blast.zones;
      const R = Math.max(...zones.map(z => z.distance), 50);
      const c = result.blast?.center || [0, 0];
      pts = [[c[0] - R, c[1] - R], [c[0] + R, c[1] + R]];
    }
    const lls = pts.map(p => frame.toLngLat(p[0], p[1]));
    lls.push([frame.lon0, frame.lat0]);
    const b = lls.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(lls[0], lls[0]));
    const c = this.map.getContainer();
    const roomy = c.clientWidth > 560 && c.clientHeight > 420;
    this.map.fitBounds(b, { padding: roomy ? { left: 130, right: 60, top: 100, bottom: 110 } : 36, duration: 1400, maxZoom: 17, pitch: this.map.getPitch(), bearing: this.map.getBearing() });
  }
}

function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  const f = x / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
function fmtRing(m, units) {
  if (units === 'imperial') { const mi = m / 1609.344; return mi < 0.5 ? `${Math.round(m * 3.28084 / 100) * 100} ft` : `${mi.toFixed(mi < 2 ? 2 : 1)} mi`; }
  return m < 1000 ? `${m} m` : `${m / 1000} km`;
}

export { makeLocalFrame };
