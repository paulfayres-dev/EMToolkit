// Resource typing checklists for check-in: does the unit that arrived meet
// the type it was ordered as? Optional at check-in. Built-in lists follow the
// NWCG engine and water tender typing used for NIMS fire resources, and the
// TIFMAS deployment rules; an agency can add its own lists (Settings).
//
// VERIFY: these minimums were written from the sources named below, not
// copied from them. Check them against the current NWCG PMS 200 tables, the
// FEMA Resource Typing Library Tool (RTLT) and the current TIFMAS Business and
// Mobilization Procedures before relying on them for a deployment decision.
import { agency } from './agency.js';

export const SOURCES = {
  nwcg: { label: 'NIMS / NWCG', long: 'NWCG Standards for Wildland Fire Resource Typing (PMS 200): engine and water tender minimums, the typing NIMS uses for fire apparatus. Check FEMA RTLT for other resources.' },
  tifmas: { label: 'TIFMAS', long: 'Texas Intrastate Fire Mutual Aid System: Business and Mobilization Procedures (v6.2, 2022) staffing rules, and the engine stocking levels (NUS Appendix M, 2018) it posts for deployments.' },
  agency: { label: 'Agency', long: 'Checklists your agency added in Settings.' },
};
export const VERIFY_NOTE = 'Built-in minimums are a working aid, written from NWCG PMS 200 and TIFMAS documents. Confirm against the current NWCG tables, FEMA RTLT and TIFMAS procedures.';

// Numeric fields a unit reports at check-in.
export const FIELDS = {
  tank: { label: 'Tank', unit: 'gal' },
  pump: { label: 'Pump', unit: 'gpm' },
  hose25: { label: '2½" hose', unit: 'ft' },
  hose15: { label: '1½" hose', unit: 'ft' },
  hose1: { label: '1" hose', unit: 'ft' },
  personnel: { label: 'Personnel', unit: '' },
  tools: { label: 'Hand tools', unit: '' },
};
const n = (field, min, extra = '') => ({ id: field, kind: 'num', field, min, text: `${FIELDS[field].label} at least ${min.toLocaleString('en-US')}${FIELDS[field].unit ? ` ${FIELDS[field].unit}` : ''}${extra}` });
const c = (id, text) => ({ id, kind: 'chk', text });

// NWCG engine minimums, Types 1 to 7. Pump flow is at the rated pressure noted.
const ENG = {
  1: { tank: 300, pump: [1000, 150], hose25: 1200, hose15: 500, personnel: 4, ladders: true, master: true },
  2: { tank: 300, pump: [500, 150], hose25: 1000, hose15: 500, personnel: 3, ladders: true },
  3: { tank: 500, pump: [150, 250], hose15: 1000, hose1: 500, personnel: 3 },
  4: { tank: 750, pump: [50, 100], hose15: 300, hose1: 300, personnel: 2 },
  5: { tank: 400, pump: [50, 100], hose15: 300, hose1: 300, personnel: 2 },
  6: { tank: 150, pump: [50, 100], hose15: 300, hose1: 300, personnel: 2 },
  7: { tank: 50, pump: [10, 100], hose1: 200, personnel: 2 },
};
function engineItems(t) {
  const e = ENG[t], out = [n('tank', e.tank), n('pump', e.pump[0], ` at ${e.pump[1]} psi`)];
  for (const h of ['hose25', 'hose15', 'hose1']) if (e[h]) out.push(n(h, e[h]));
  if (e.ladders) out.push(c('ladders', 'Ladders per NFPA 1901'));
  if (e.master) out.push(c('master', 'Master stream, 500 gpm or more'));
  out.push(n('personnel', e.personnel));
  return out;
}
// NWCG water tenders: support (S) and tactical (T).
const TENDER = {
  S1: { tank: 4000, pump: 300, personnel: 1 }, S2: { tank: 2500, pump: 200, personnel: 1 }, S3: { tank: 1000, pump: 200, personnel: 1 },
  T1: { tank: 2000, pump: 250, personnel: 2 }, T2: { tank: 1000, pump: 250, personnel: 2 },
};
const readiness = [
  c('manifest', 'Crew manifest: names, positions and qualifications'),
  c('ppe', 'PPE for every member, right for the assignment'),
  c('radios', 'Radios work and can be programmed for incident channels'),
  c('vehicle', 'Vehicle mechanically ready, fueled'),
  c('selfsuff', 'Self-sufficient for the period on the order (food, water, lodging plan)'),
];
const tifmasStock = (tools) => [n('tools', tools, ' (NUS Appendix M stocking)'), c('firstaid', 'First aid kit'), c('flashlight', 'Flashlights'), c('sheeting', 'Plastic sheeting'), c('ducttape', 'Duct tape'), c('inventory', 'Equipment inventory list on the engine')];

export const BUILT_IN = [
  ...[1, 2, 3, 4, 5, 6, 7].map(t => ({ id: `nwcg-engine-${t}`, src: 'nwcg', family: 'engine', rank: t, label: `Engine, Type ${t}${t <= 2 ? ' (structure)' : ' (wildland)'}`, match: new RegExp(`engine|brush|pumper|quint`, 'i'), items: engineItems(t) })),
  ...Object.entries(TENDER).map(([k, v], i) => ({ id: `nwcg-tender-${k}`, src: 'nwcg', family: 'tender', rank: i, label: `Water tender, ${k[0] === 'S' ? 'support' : 'tactical'} Type ${k.slice(1)}`, match: /tender|tanker/i,
    items: [n('tank', v.tank), n('pump', v.pump), n('personnel', v.personnel)] })),
  { id: 'tifmas-engine-1', src: 'tifmas', family: 'engine', rank: 1, label: 'TIFMAS structure engine (Type 1)', match: /engine|pumper|quint/i,
    items: [...engineItems(1), c('officer', 'Qualified company officer'), c('operator', 'Qualified driver/operator'), c('ffs', 'Firefighters qualified for the assignment'), c('staffpol', 'Department has a minimum staffing policy on file with TIFMAS')] },
  { id: 'tifmas-engine-3', src: 'tifmas', family: 'engine', rank: 3, label: 'TIFMAS wildland engine (Type 3)', match: /engine|brush/i,
    items: [...engineItems(3).map(i => i.id === 'personnel' ? n('personnel', 3, ' (TIFMAS: 3 to 5)') : i), c('engb', 'One qualified Engine Boss (ENGB) or higher'), c('staffpol', 'Department has a minimum staffing policy on file with TIFMAS'), ...tifmasStock(8)] },
  { id: 'tifmas-engine-6', src: 'tifmas', family: 'engine', rank: 6, label: 'TIFMAS wildland engine (Type 6)', match: /engine|brush/i,
    items: [...engineItems(6).map(i => i.id === 'personnel' ? n('personnel', 2, ' (TIFMAS: 2 to 3)') : i), c('engb', 'Qualified Engine Boss (ENGB) or crew lead per the order'), c('staffpol', 'Department has a minimum staffing policy on file with TIFMAS'), ...tifmasStock(5)] },
];
export const READINESS = readiness;

/** Agency lists from the agency record (Settings, Typing checklists). Format per list: { id, label, items: [...] }. */
export function agencyLists() {
  return (agency().typing?.custom || []).map(l => ({ ...l, src: 'agency', family: l.family || 'custom', match: l.match ? new RegExp(l.match, 'i') : null }));
}
export function allLists() {
  const hidden = new Set(agency().typing?.hidden || []);
  return [...BUILT_IN.filter(l => !hidden.has(l.id)), ...agencyLists()];
}
export const listById = (id) => allLists().find(l => l.id === id) || BUILT_IN.find(l => l.id === id) || null;
/** Lists that fit a typed-in kind, e.g. "Engine Type 3" picks the Type 3 lists first. */
export function suggest(kind = '') {
  const all = allLists(), m = /type\s*([1-7]|[st][1-3])\b/i.exec(kind), t = m ? m[1].toUpperCase() : null;
  const fits = all.filter(l => !l.match || l.match.test(kind));
  const score = (l) => (t && (String(l.rank) === t || l.id.endsWith(`-${t}`)) ? 0 : 1);
  return (fits.length ? fits : all).slice().sort((a, b) => score(a) - score(b));
}

/**
 * Check answers against a list. answers: { values: {field: number}, checks: {id: true|false} }.
 * Returns { result: 'meets'|'below'|'incomplete', short: [item text], open: [item text] }.
 */
export function evaluate(list, { values = {}, checks = {} } = {}, extra = []) {
  const short = [], open = [];
  for (const it of [...(list?.items || []), ...extra]) {
    if (it.kind === 'num') {
      const v = values[it.field];
      if (v === '' || v == null || !isFinite(+v)) open.push(it.text);
      else if (+v < it.min) short.push(`${it.text} (has ${(+v).toLocaleString('en-US')})`);
    } else if (checks[it.id] === false) short.push(it.text);
    else if (checks[it.id] !== true) open.push(it.text);
  }
  return { result: short.length ? 'below' : open.length ? 'incomplete' : 'meets', short, open };
}
/** The highest type in the same family the numbers meet, for "meets Type 4 instead". */
export function bestFit(list, values = {}) {
  if (!list || !['engine', 'tender'].includes(list.family)) return null;
  const fam = BUILT_IN.filter(l => l.src === 'nwcg' && l.family === list.family).sort((a, b) => a.rank - b.rank);
  if (list.family === 'engine') {
    // Structure and wildland engines are different kinds: look within the same group.
    const structure = list.rank <= 2;
    const group = fam.filter(l => (l.rank <= 2) === structure);
    return group.find(l => l.items.filter(i => i.kind === 'num').every(i => isFinite(+values[i.field]) && values[i.field] !== '' && +values[i.field] >= i.min)) || null;
  }
  return fam.find(l => l.items.filter(i => i.kind === 'num').every(i => isFinite(+values[i.field]) && values[i.field] !== '' && +values[i.field] >= i.min)) || null;
}
export const RESULT = {
  meets: { label: 'Meets type', icon: '✓', cls: 'ok' },
  below: { label: 'Below type', icon: '⚠', cls: 'warn' },
  incomplete: { label: 'Check incomplete', icon: '…', cls: 'part' },
  none: { label: 'Not type-checked', icon: '', cls: 'none' },
};
export const resultOf = (r) => r?.typing?.result || 'none';
/** Short line for cards and the 211: "Engine, Type 3 (NWCG): meets". */
export function typingLine(r) {
  const t = r?.typing; if (!t?.listId) return '';
  const l = listById(t.listId);
  return `${t.listLabel || l?.label || 'Typing check'} (${SOURCES[t.src || l?.src]?.label || ''}): ${RESULT[t.result]?.label.toLowerCase() || t.result}${t.result === 'below' && t.bestFit ? `, meets ${t.bestFit}` : ''}`;
}

/** Agency lists as text: one item per line; "Tank >= 500 gal" is a number check. */
export function listToText(l) { return (l.items || []).map(i => i.kind === 'num' ? `${FIELDS[i.field]?.label || i.field} >= ${i.min}` : i.text).join('\n'); }
export function textToItems(text) {
  const byLabel = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [f.label.toLowerCase().replace(/[^a-z0-9]/g, ''), k]));
  return String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map((s, i) => {
    const m = /^(.+?)\s*(?:>=|≥|at least)\s*([\d,.]+)/i.exec(s);
    const f = m && byLabel[m[1].toLowerCase().replace(/[^a-z0-9]/g, '')];
    return f ? n(f, +m[2].replace(/,/g, '')) : c(`i${i}`, s);
  });
}
