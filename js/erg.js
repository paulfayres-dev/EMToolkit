// ERG 2024 Table 1 / Table 3 lookups (data: js/erg-tables.js, generated from Transport Canada's web ERG).
import { ERG_TABLE1, ERG_TABLE3, ERG_TABLES_META } from './erg-tables.js';

export { ERG_TABLES_META };
export const T3_WIND = [
  { key: 'low', label: 'Low wind (< 6 mph / < 10 km/h)' },
  { key: 'moderate', label: 'Moderate wind (6–12 mph / 10–20 km/h)' },
  { key: 'high', label: 'High wind (> 12 mph / > 20 km/h)' },
];

export function table1(un) { return ERG_TABLE1.filter(r => r[0] === String(un).replace(/^(UN|NA)/i, '')); }
export function table3(un) { const u = String(un).replace(/^(UN|NA)/i, ''); return ERG_TABLE3.find(e => e.uns.includes(u)) || null; }
export function searchTable1(q) {
  const s = String(q).trim().toLowerCase().replace(/^(un|na)\s*/, '');
  if (!s) return ERG_TABLE1;
  return ERG_TABLE1.filter(r => r[0].startsWith(s) || r[2].toLowerCase().includes(s));
}

/** "11.0+" → { v: 11, plus: true } */
export function parseD(s) { return { v: parseFloat(s), plus: /\+$/.test(s), raw: s }; }

/** ERG Table 3 wind band from the 10 m wind speed (m/s). */
export function windBand(u10) { const k = u10 * 3.6; return k < 10 ? 'low' : k <= 20 ? 'moderate' : 'high'; }

/** Pick the Table 3 container row that best matches a container preset id. */
export function t3ContainerFor(entry, presetId) {
  const names = entry.rows.map(r => r[0]);
  const want = /^rail/.test(presetId) ? /rail/i
    : /nurse/.test(presetId) ? /nurse/i
    : /^ton-container/.test(presetId) ? /single ton|ton cylinders/i
    : /^(cyl|cl-|acet)/.test(presetId) ? /small cylinders/i
    : /highway|truck|trailer/i;
  const i = names.findIndex(n => want.test(n));
  return i >= 0 ? i : 0;
}

/**
 * Resolve ERG protective distances.
 * @param {object} o { row (Table 1 row), spill: 'small'|'large', period: 'day'|'night', t3Container (index), wind: 'low'|'moderate'|'high' }
 * @returns {{iso:{m,ft}, pad:{km,mi}|null, source:string}}
 */
export function ergDistances(o) {
  const r = o.row;
  const night = o.period === 'night';
  if (o.spill === 'small' || r[4] !== 'T3') {
    const d = o.spill === 'small' ? r[3] : r[4];
    return {
      iso: { m: parseD(d[0]), ft: parseD(d[1]) },
      pad: { km: parseD(night ? d[4] : d[2]), mi: parseD(night ? d[5] : d[3]) },
      source: `ERG 2024 Table 1 — UN${r[0]} ${r[2]}, ${o.spill} spill, ${o.period}`,
    };
  }
  const e = table3(r[0]);
  const row = e.rows[o.t3Container ?? 0];
  const wi = { low: 0, moderate: 1, high: 2 }[o.wind || 'moderate'];
  const d = (night ? row[3] : row[2])[wi];
  return {
    iso: { m: parseD(row[1][0]), ft: parseD(row[1][1]) },
    pad: { km: parseD(d[0]), mi: parseD(d[1]) },
    source: `ERG 2024 Table 3 — UN${r[0]} ${r[2]}, large spill, ${row[0]}, ${o.wind} wind, ${o.period}`,
  };
}
