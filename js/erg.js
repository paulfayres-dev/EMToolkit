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

// ── Table 2: water-reactive materials that produce TIH gases ──
import { ERG_TABLE2, ERG_TABLE2_GASES } from './erg-tables.js';
export function table2(un) { return ERG_TABLE2.filter(r => r[0] === String(un).replace(/^(UN|NA)/i, '')); }
export function gasName(sym) { return ERG_TABLE2_GASES[sym] || sym; }
export function table2Text(un) {
  const rows = table2(un);
  if (!rows.length) return '';
  const gases = [...new Set(rows.flatMap(r => r[3]))];
  return gases.map(g => `${gasName(g)} (${g})`).join(', ');
}

const escH = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * HTML section for the printed report: every Table 1 entry for the UN number (small and large spill,
 * day and night), Table 3 for the matching container, Table 2 gases, and the overlay actually drawn.
 * @param {object} o { un, units, period, presetId, wind, overlay }
 */
export function ergReportSection(o) {
  const us = o.units === 'imperial';
  const rows = o.un ? table1(o.un) : [];
  const iso = (d) => us ? `${d[1]} ft (${d[0]} m)` : `${d[0]} m (${d[1]} ft)`;
  const pad = (km, mi) => us ? `${mi} mi (${km} km)` : `${km} km (${mi} mi)`;
  let h = `<h2>ERG 2024 protective distances</h2>`;
  if (!rows.length) {
    h += `<p class="sub">UN${escH(o.un || '—')} is not listed in ERG Table 1 (not a toxic-inhalation hazard). Use the initial isolation distance in the orange guide.</p>`;
  } else {
    h += `<table class="zt"><tr><th>Material (Table 1)</th><th>Spill</th><th>Isolate — all directions</th><th>Protect downwind — day</th><th>Protect downwind — night</th></tr>`;
    for (const r of rows) {
      for (const [lbl, d] of [['Small', r[3]], ['Large', r[4]]]) {
        h += d === 'T3' ? `<tr><td>UN${escH(r[0])} ${escH(r[2])} · Guide ${escH(r[1])}</td><td>${lbl}</td><td colspan="3">See Table 3 below</td></tr>`
          : `<tr><td>UN${escH(r[0])} ${escH(r[2])} · Guide ${escH(r[1])}</td><td>${lbl}</td><td>${iso(d)}</td><td>${pad(d[2], d[3])}</td><td>${pad(d[4], d[5])}</td></tr>`;
      }
    }
    h += '</table>';
    const t3 = rows.some(r => r[4] === 'T3') ? table3(rows[0][0]) : null;
    if (t3) {
      const ci = t3ContainerFor(t3, o.presetId || '');
      h += `<p class="sub" style="margin-top:8px">Table 3 — ${escH(t3.title)}, large spills (protect downwind, low / moderate / high wind):</p>
        <table class="zt"><tr><th>Transport container</th><th>Isolate</th><th>Day</th><th>Night</th></tr>
        ${t3.rows.map((r, i) => `<tr${i === ci ? ' style="font-weight:600"' : ''}><td>${escH(r[0])}${i === ci ? ' ◂' : ''}</td><td>${iso(r[1])}</td><td>${r[2].map(d => pad(d[0], d[1])).join(' / ')}</td><td>${r[3].map(d => pad(d[0], d[1])).join(' / ')}</td></tr>`).join('')}</table>`;
    }
  }
  const t2 = o.un ? table2Text(o.un) : '';
  if (t2) h += `<p class="sub" style="margin-top:8px">Table 2 — when spilled in water this material produces: <b>${escH(t2)}</b>.</p>`;
  if (o.overlay) {
    const ov = o.overlay;
    // Quote the ERG's own printed figures when the overlay came from the tables (it rounds its imperial values).
    const fromErg = ov.iso && ov.iso.m.v === ov.isoM && ov.pad.km.v === ov.padKm;
    const isoTxt = fromErg ? (us ? `${ov.iso.ft.raw} ft (${ov.iso.m.raw} m)` : `${ov.iso.m.raw} m (${ov.iso.ft.raw} ft)`) : (us ? `${Math.round(ov.isoM * 3.28084).toLocaleString()} ft` : `${ov.isoM} m`);
    const padTxt = fromErg ? (us ? `${ov.pad.mi.raw} mi (${ov.pad.km.raw} km)` : `${ov.pad.km.raw} km (${ov.pad.mi.raw} mi)`) : (us ? `${(ov.padKm / 1.609344).toFixed(1)} mi` : `${ov.padKm} km`);
    h += `<p class="sub" style="margin-top:8px"><b>Drawn on the map:</b> isolation ${isoTxt} (red circle), downwind protective-action zone ${padTxt} (violet square) — ${escH(fromErg ? ov.source : 'manual entry')}.</p>`;
  }
  h += `<p class="sub">Source: ${escH(ERG_TABLES_META.edition)} Tables 1–3, Transport Canada web edition (retrieved ${escH(ERG_TABLES_META.retrieved)}). Distances are for the first 30 minutes of a release and assume the ERG's own scenarios; adjust for actual conditions.</p>`;
  return h;
}
