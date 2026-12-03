// Unit-aware quantity inputs. Values are stored and read in SI.
export const UNITS = {
  speed: { metric: 'm/s', imperial: 'mph', list: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 0.514444 } },
  temp: { metric: '°C', imperial: '°F', list: { '°C': [1, 273.15], '°F': [5 / 9, 273.15 - 32 * 5 / 9], K: [1, 0] } },
  mass: { metric: 'kg', imperial: 'lb', list: { kg: 1, t: 1000, lb: 0.45359237, 'US ton': 907.18474 } },
  rate: { metric: 'kg/s', imperial: 'lb/min', list: { 'kg/s': 1, 'kg/min': 1 / 60, 'lb/s': 0.45359237, 'lb/min': 0.45359237 / 60 } },
  length: { metric: 'm', imperial: 'ft', list: { m: 1, km: 1000, ft: 0.3048, mi: 1609.344 } },
  small: { metric: 'cm', imperial: 'in', list: { mm: 0.001, cm: 0.01, in: 0.0254, m: 1 } },
  area: { metric: 'm²', imperial: 'ft²', list: { 'm²': 1, 'ft²': 0.09290304, acre: 4046.856 } },
  duration: { metric: 'min', imperial: 'min', list: { s: 1, min: 60, h: 3600 } },
  pressure: { metric: 'kPa', imperial: 'psig', list: { kPa: 1000, bar: 1e5, psia: 6894.757, psig: [6894.757, 101325] } },
};

const registry = new Map();

function toSI(kind, unit, v) {
  const f = UNITS[kind].list[unit];
  return Array.isArray(f) ? v * f[0] + f[1] : v * f;
}
function fromSI(kind, unit, v) {
  const f = UNITS[kind].list[unit];
  return Array.isArray(f) ? (v - f[1]) / f[0] : v / f;
}
function round(v) { if (!isFinite(v)) return ''; const a = Math.abs(v); return a === 0 ? '0' : a >= 1000 ? v.toFixed(0) : a >= 10 ? +v.toFixed(2) + '' : +v.toPrecision(4) + ''; }

/** Initialise every .qty[data-kind] element under root. */
export function initQty(root, system = 'metric', onChange) {
  root.querySelectorAll('.qty[data-kind]').forEach(el => {
    const kind = el.dataset.kind;
    const def = UNITS[kind];
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = 'any';
    if (el.dataset.placeholder) inp.placeholder = el.dataset.placeholder;
    const sel = document.createElement('select');
    for (const u of Object.keys(def.list)) { const o = document.createElement('option'); o.textContent = u; sel.appendChild(o); }
    sel.value = def[system] || Object.keys(def.list)[0];
    el.append(inp, sel);
    const state = { kind, si: el.dataset.si === '' ? null : +el.dataset.si, inp, sel };
    const paint = () => { inp.value = state.si == null ? '' : round(fromSI(kind, sel.value, state.si)); };
    inp.addEventListener('input', () => { state.si = inp.value === '' ? null : toSI(kind, sel.value, +inp.value); onChange?.(el.id); });
    sel.addEventListener('change', paint);
    state.paint = paint;
    registry.set(el.id, state);
    paint();
  });
}
export function getQ(id) { return registry.get(id)?.si ?? null; }
export function setQ(id, si) { const s = registry.get(id); if (!s) return; s.si = si; s.paint(); }
export function setSystem(system) {
  for (const s of registry.values()) { const u = UNITS[s.kind][system]; if (u) { s.sel.value = u; s.paint(); } }
}

// Display formatting
export function fmtDistance(m, system) {
  if (!(m > 0)) return '—';
  if (system === 'imperial') {
    const ft = m * 3.28084;
    return ft < 1000 ? `${Math.round(ft / 10) * 10} ft` : `${(m / 1609.344).toFixed(m < 16093 ? 2 : 1)} mi`;
  }
  return m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}
export function fmtArea(m2, system) {
  if (!(m2 > 0)) return '—';
  if (system === 'imperial') { const ac = m2 / 4046.856; return ac < 640 ? `${ac.toFixed(ac < 10 ? 1 : 0)} acres` : `${(m2 / 2.58999e6).toFixed(2)} mi²`; }
  return m2 < 1e6 ? `${(m2 / 1e4).toFixed(m2 < 1e5 ? 2 : 1)} ha` : `${(m2 / 1e6).toFixed(2)} km²`;
}
export function fmtSpeed(ms, system) { return system === 'imperial' ? `${(ms / 0.44704).toFixed(1)} mph` : `${ms.toFixed(1)} m/s`; }
export function fmtMass(kg, system) {
  if (system === 'imperial') { const lb = kg / 0.45359237; return lb >= 10000 ? `${(lb / 2000).toFixed(1)} US tons` : `${round(lb)} lb`; }
  return kg >= 10000 ? `${(kg / 1000).toFixed(1)} t` : `${round(kg)} kg`;
}
export function fmtRate(kgs, system) {
  if (system === 'imperial') return `${round(kgs / 0.45359237 * 60)} lb/min`;
  return kgs < 0.1 ? `${round(kgs * 60)} kg/min` : `${round(kgs)} kg/s`;
}
export function fmtTemp(k, system) { return system === 'imperial' ? `${((k - 273.15) * 9 / 5 + 32).toFixed(0)} °F` : `${(k - 273.15).toFixed(1)} °C`; }
export function fmtPpm(v) {
  if (!(v > 0)) return '0';
  return v >= 1e4 ? `${(v / 1e4).toFixed(2)} %` : v >= 100 ? `${Math.round(v)}` : v >= 1 ? v.toFixed(1) : v.toPrecision(2);
}
export function fmtDuration(s) {
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${(s / 60).toFixed(s < 600 ? 1 : 0)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}
