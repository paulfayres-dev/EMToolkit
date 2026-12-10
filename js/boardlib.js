// Status boards and plays: the rules behind the Plays & Boards page and the
// Control Room, free of the DOM so they can be tested.
import { BOARDS, PACKS } from './packs.js';
import { sigPending, lifelinesNow, LIFELINES, declActive, expiring, DECL_KINDS } from './sitreplib.js';

const live = (r) => r && !r.deletedAt;
export const COL_TYPES = { text: 'Text', num: 'Number', select: 'Choice (with colors)', date: 'Date and time', check: 'Yes or no' };
export const PRIORITIES = ['urgent', 'high', 'normal'];

/** The color a cell shows: its choice's color, or none. */
export function cellColor(col, v) {
  if (col?.t !== 'select' || v == null || v === '') return null;
  return (col.o || []).find(([x]) => x === v)?.[1] || null;
}
/** Counts by the first choice column: [{ v, color, n }], in the column's order. */
export function boardSummary(board, rows = []) {
  const col = (board.cols || []).find(c => c.t === 'select'); if (!col) return { col: null, counts: [] };
  const R = rows.filter(live);
  return { col, counts: (col.o || []).map(([v, color]) => ({ v, color, n: R.filter(r => r.cells?.[col.k] === v).length })).filter(x => x.n) };
}
/** Rows in red (the last color in any choice column is red, #ff3b5c). */
export const redRows = (board, rows = []) => rows.filter(live).filter(r => (board.cols || []).some(c => cellColor(c, r.cells?.[c.k]) === '#ff3b5c'));

const fmt = (col, v) => {
  if (v == null || v === '') return '';
  if (col.t === 'check') return v ? 'Yes' : '';
  if (col.t === 'date') { const d = new Date(v); return isNaN(d) ? String(v) : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  if (col.t === 'num') return Number(v).toLocaleString('en-US');
  return String(v);
};
export const cellText = fmt;
/** A board as plain text, one line per row. */
export function boardText(board, rows = [], { incident = null, period = null, at = Date.now(), bare = false } = {}) {
  const L = [`${bare ? board.name.toUpperCase() : board.name}${incident ? `: ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}`];
  if (period && !bare) L.push(`Operational Period ${period.n}`);
  if (!bare) L.push(`As of ${new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`);
  const { counts } = boardSummary(board, rows); if (counts.length) L.push(counts.map(c => `${c.v}: ${c.n}`).join('; '));
  if (!bare) L.push('');
  for (const r of rows.filter(live)) L.push((board.cols || []).map(c => { const t = fmt(c, r.cells?.[c.k]); return t ? `${c.l}: ${t}` : ''; }).filter(Boolean).join(' · '));
  if (!rows.filter(live).length) L.push('No rows.');
  return L.join('\n');
}
/** Rows as CSV-ready arrays, header first. */
export const boardRows = (board, rows = []) => [(board.cols || []).map(c => c.l), ...rows.filter(live).map(r => (board.cols || []).map(c => c.t === 'check' ? (r.cells?.[c.k] ? 'yes' : '') : r.cells?.[c.k] ?? ''))];

// ── column editor: one column per line, "Label | type | Choice:color, Choice:color" ──
const COLORS = { green: '#2ee6a6', yellow: '#ffd166', orange: '#ff9f1c', red: '#ff3b5c', blue: '#4cc9f0', gray: '#6b7a8c', grey: '#6b7a8c' };
const NAMES = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [v, k]));
export function colsToText(cols = []) {
  return cols.map(c => [c.l, c.t, c.t === 'select' ? (c.o || []).map(([v, col]) => `${v}:${NAMES[col] || col}`).join(', ') : ''].filter((x, i) => i < 2 || x).join(' | ')).join('\n');
}
const slug = (s, used) => { let k = String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'col'; let n = k, i = 2; while (used.has(n)) n = `${k}${i++}`; used.add(n); return n; };
/** Parse the column editor. Keeps the keys of columns whose label is unchanged, so rows keep their values. */
export function textToCols(text, old = []) {
  const used = new Set(), byLabel = new Map(old.map(c => [c.l.toLowerCase(), c.k]));
  const out = [];
  for (const line of String(text || '').split('\n').map(s => s.trim()).filter(Boolean)) {
    const [l, t0 = 'text', opts = ''] = line.split('|').map(s => s.trim());
    if (!l) continue;
    const t = COL_TYPES[t0] ? t0 : Object.keys(COL_TYPES).find(k => COL_TYPES[k].toLowerCase().startsWith(t0.toLowerCase())) || 'text';
    const prev = byLabel.get(l.toLowerCase()); const k = prev && !used.has(prev) ? (used.add(prev), prev) : slug(l, used);
    const c = { k, l, t };
    if (t === 'select') c.o = opts.split(',').map(s => s.trim()).filter(Boolean).map(s => { const [v, col = 'blue'] = s.split(':').map(x => x.trim()); return [v, COLORS[col.toLowerCase()] || (/^#[0-9a-f]{6}$/i.test(col) ? col : COLORS.blue)]; });
    out.push(c);
  }
  return out;
}

// ── plays: "Position | task | priority | due in minutes", one per line ──
export function tasksToText(tasks = []) { return tasks.map(x => [x.to, x.t, x.pri || 'normal', x.due ?? ''].join(' | ')).join('\n'); }
export function textToTasks(text) {
  return String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map(line => {
    const [to, t, pri = 'normal', due = ''] = line.split('|').map(s => s.trim());
    return t && to ? { to, t, pri: PRIORITIES.includes(pri) ? pri : 'normal', due: due === '' || isNaN(+due) ? null : +due } : null;
  }).filter(Boolean);
}

// ── packs ───────────────────────────────────────────────────────────────
/**
 * What installing a pack adds to the library: board templates and plays not
 * already there (matched by `src`), so a reinstall never overwrites edits.
 */
export function packAdds(key, { tpls = [], plays = [] } = {}) {
  const P = PACKS[key]; if (!P) return { tpls: [], plays: [] };
  const haveT = new Set(tpls.filter(live).map(t => t.src)), haveP = new Set(plays.filter(live).map(p => p.src));
  const boardKeys = [...new Set([...P.boards, ...P.plays.flatMap(p => p.boards || [])])];
  return {
    tpls: boardKeys.filter(k => !haveT.has(`board:${k}`) && BOARDS[k]).map(k => ({ src: `board:${k}`, pack: key, name: BOARDS[k].name, why: BOARDS[k].why, cols: BOARDS[k].cols, rows: BOARDS[k].rows || [] })),
    plays: P.plays.filter(p => !haveP.has(`play:${p.id}`)).map(p => ({ src: `play:${p.id}`, pack: key, name: p.name, types: p.types, why: p.why, boards: (p.boards || []).map(k => `board:${k}`), objectives: p.objectives || [], tasks: p.tasks || [], alert: p.alert || null })),
  };
}
export const packInstalled = (key, { tpls = [], plays = [] } = {}) => { const a = packAdds(key, { tpls, plays }); return !a.tpls.length && !a.plays.length; };

/**
 * What running a play on an incident will do, before it is done: the tasks
 * (with due times), the boards to open (skipping ones the incident already
 * has from the same template), the objectives not already set for the period,
 * and who is messaged.
 */
export function playPlan(play, { tpls = [], boards = [], period = null, now = Date.now() } = {}) {
  const T = tpls.filter(live), have = new Set(boards.filter(live).map(b => b.tplSrc || b.tplId));
  const tplsFor = (play.boards || []).map(s => T.find(t => t.src === s || t.id === s)).filter(Boolean);
  const objs = (play.objectives || []).filter(o => !(period?.objectives || []).includes(o));
  return {
    tasks: (play.tasks || []).map(x => ({ ...x, dueAt: x.due != null ? new Date(now + x.due * 60000).toISOString() : null })),
    boards: tplsFor.filter(t => !have.has(t.src || t.id)),
    skipped: tplsFor.filter(t => have.has(t.src || t.id)),
    objectives: objs,
    alert: play.alert?.to?.length ? play.alert : null,
  };
}
/** Plays that fit an incident type first. */
export const playsFor = (plays = [], type = '') => plays.filter(live).sort((a, b) => ((b.types || []).includes(type) - (a.types || []).includes(type)) || a.name.localeCompare(b.name));

// ── Control Room ────────────────────────────────────────────────────────
const TASK_OPEN = ['new', 'working', 'blocked'];
/**
 * One incident at a glance, from the collections (arrays) in `data`:
 * the Operational Period, tasks, significant events, lifelines, requests and
 * STARs, declarations, evacuations, boards and the latest log entries.
 * `attention` counts the things that need someone now.
 */
export function incidentPicture(i, data = {}, now = Date.now()) {
  const mine = (col) => (data[col] || []).filter(r => live(r) && r.incidentId === i.id);
  const P = mine('periods').sort((a, b) => a.n - b.n);
  const per = P.find(p => now >= Date.parse(p.start) && now < Date.parse(p.end)) || [...P].reverse().find(p => Date.parse(p.start) <= now) || null;
  const T = mine('tasks').filter(t => TASK_OPEN.includes(t.status));
  const ll = lifelinesNow(mine('lifelines')), unstable = Object.keys(LIFELINES).filter(k => ll[k]?.status === 'unstable');
  const R = mine('requests').filter(r => !['released', 'cancelled'].includes(r.status));
  // An exercise declaration never counts on a real incident.
  const D = mine('declarations').filter(d => !d.exercise || !!i.exercise);
  const B = mine('boards'), rows = mine('boardrows');
  const red = B.reduce((n, b) => n + redRows(b, rows.filter(r => r.boardId === b.id)).length, 0);
  const L = mine('log').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  const out = {
    period: per ? { n: per.n, end: per.end, hoursLeft: Math.round((Date.parse(per.end) - now) / 3600000 * 10) / 10 } : null,
    tasks: { open: T.length, overdue: T.filter(t => t.due && Date.parse(t.due) < now).length, help: T.filter(t => t.status === 'blocked').length },
    sigPending: sigPending(mine('log')).length,
    unstable: unstable.map(k => LIFELINES[k].label),
    requests: { open: R.length, urgent: R.filter(r => r.priority === 'urgent').length, starNotFilled: R.filter(r => r.star?.status === 'notfilled').length },
    decls: { active: D.filter(d => declActive(d, now)).map(d => DECL_KINDS[d.kind]?.label || d.kind), expiring: D.filter(d => expiring(d, now)).length },
    evac: mine('areas').filter(a => a.status === 'ordered').length,
    boards: { n: B.length, red },
    latest: L.slice(0, 3),
  };
  out.attention = out.tasks.overdue + out.tasks.help + out.sigPending + unstable.length + out.requests.urgent + out.requests.starNotFilled + out.decls.expiring + red;
  return out;
}
