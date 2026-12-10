// Plays & Boards: packs, column editor, board summaries and text, play plans, Control Room picture.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/boardlib.js');
const { PACKS, BOARDS } = await import('../js/packs.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = new Date(2026, 11, 10, 9, 0).getTime(), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };

// packs are well formed
const bad = [];
for (const [k, P] of Object.entries(PACKS)) for (const b of [...P.boards, ...P.plays.flatMap(p => p.boards)]) if (!BOARDS[b]) bad.push(`${k}:${b}`);
ok(Object.keys(PACKS).length === 10 && !bad.length, `ten packs, every board they name exists ${bad.join(' ')}`);
const allText = JSON.stringify(PACKS) + JSON.stringify(BOARDS);
ok(!/—|–/.test(allText) && !(allText.match(/1-8\d\d-\d{3}-\d{4}/g) || []).some(n => !['1-800-424-8802', '1-800-832-8224', '1-800-424-9300'].includes(n)), 'no em dashes; only the allowed phone numbers');

const a = L.packAdds('hurricane', {});
ok(a.plays.length === 2 && a.tpls.length === 5 && a.plays[0].boards.every(s => s.startsWith('board:')), 'installing the hurricane pack adds two plays and five board templates');
const again = L.packAdds('hurricane', { tpls: a.tpls.map(t => ({ ...base, ...t, name: 'Renamed' })), plays: a.plays.map(p => ({ ...base, ...p })) });
ok(!again.tpls.length && !again.plays.length && L.packInstalled('hurricane', { tpls: a.tpls.map(t => ({ ...base, ...t })), plays: a.plays.map(p => ({ ...base, ...p })) }), 'reinstalling adds nothing and never overwrites edits');
const fl = L.packAdds('flood', { tpls: a.tpls.map(t => ({ ...base, ...t })) });
ok(fl.tpls.every(t => t.src !== 'board:shelters'), 'a board shared by two packs is added once');

// column editor
const cols = L.textToCols('Shelter | text\nStatus | select | Open:green, Full:orange, Closed:gray\nCapacity | num\nPets | check\nOpened | date');
ok(cols.length === 5 && cols[1].o[1][1] === '#ff9f1c' && cols[2].t === 'num' && cols[4].t === 'date', 'column editor reads types and colors');
const renamed = L.textToCols('Shelter | text\nState | select | Open:green\nCapacity | num', cols);
ok(renamed[0].k === cols[0].k && renamed[2].k === cols[2].k && renamed[1].k !== cols[1].k, 'unchanged labels keep their keys so rows keep their values');
for (const [k, B] of Object.entries(BOARDS)) { const rt = L.textToCols(L.colsToText(B.cols), B.cols); if (JSON.stringify(rt) !== JSON.stringify(B.cols)) { ok(false, `round trip ${k}`); break; } }
ok(true, 'every pack board survives the column editor unchanged');
ok(L.textToTasks('EOC Director | Brief the Policy Group | urgent | 120\nPIO | Message\n | x').length === 2 && L.textToTasks('A | B | bogus | soon')[0].pri === 'normal', 'play task lines parse; bad priority falls back');

// boards
const b = { name: 'Shelters', cols };
const rows = [{ ...base, cells: { [cols[0].k]: 'Crandall HS', [cols[1].k]: 'Open', [cols[2].k]: 250, [cols[3].k]: true } }, { ...base, cells: { [cols[0].k]: 'Kemp MS', [cols[1].k]: 'Full' } }, { ...base, cells: {}, deletedAt: at(0) }];
ok(L.boardSummary(b, rows).counts.map(c => `${c.v}${c.n}`).join() === 'Open1,Full1', 'summary counts by the first choice column');
ok(L.cellColor(cols[1], 'Closed') === '#6b7a8c' && L.cellColor(cols[0], 'x') === null, 'cell color from its choice');
const txt = L.boardText(b, rows, { incident: { name: 'Flood' }, period: { n: 2 }, at: t0 });
ok(/Shelters: Flood/.test(txt) && /Operational Period 2/.test(txt) && /Capacity: 250/.test(txt) && /Pets: Yes/.test(txt) && !/deleted/.test(txt), 'board text');
ok(L.boardRows(b, rows).length === 3 && L.boardRows(b, rows)[1][3] === 'yes', 'board CSV rows');
const red = { name: 'X', cols: [{ k: 's', l: 'S', t: 'select', o: [['Bad', '#ff3b5c'], ['Good', '#2ee6a6']] }] };
ok(L.redRows(red, [{ ...base, cells: { s: 'Bad' } }, { ...base, cells: { s: 'Good' } }]).length === 1, 'rows in red');

// play plan
const T = a.tpls.map((t, n) => ({ ...base, id: `t${n}`, ...t }));
const play = a.plays[0];
const plan = L.playPlan(play, { tpls: T, boards: [{ ...base, tplSrc: 'board:shelters' }], period: { objectives: [play.objectives[0]] }, now: t0 });
ok(plan.tasks.length === 7 && plan.tasks[0].dueAt === at(120), 'tasks with due times from now');
ok(plan.boards.map(t => t.src).join() === 'board:decisions,board:zones' && plan.skipped.length === 1, 'boards already open are skipped');
ok(plan.objectives.length === 2 && plan.alert.to.includes('EOC Director'), 'objectives already set are skipped; message recipients');
ok(L.playsFor([{ ...base, name: 'B', types: ['Flood'] }, { ...base, name: 'A', types: ['Tornado'] }], 'Flood')[0].name === 'B', 'plays for the incident type first');

// control room
const inc = { ...base, id: 'i', name: 'Storm' };
const pic = L.incidentPicture(inc, {
  periods: [{ ...base, incidentId: 'i', n: 1, start: at(-60), end: at(660) }],
  tasks: [{ ...base, incidentId: 'i', status: 'new', due: at(-5) }, { ...base, incidentId: 'i', status: 'blocked' }, { ...base, incidentId: 'i', status: 'done', due: at(-5) }],
  log: [{ ...base, incidentId: 'i', key: true, text: 'x', at: at(-3) }, { ...base, incidentId: 'other', key: true, text: 'y', at: at(-1) }],
  lifelines: [{ ...base, incidentId: 'i', key: 'energy', status: 'unstable', at: at(-2) }],
  requests: [{ ...base, incidentId: 'i', status: 'ordered', priority: 'urgent', star: { status: 'notfilled' } }],
  declarations: [{ ...base, incidentId: 'i', kind: 'county', signedAt: at(-7 * 24 * 60 + 300) }],
  areas: [{ ...base, incidentId: 'i', status: 'ordered' }],
  boards: [{ ...base, id: 'b', incidentId: 'i', ...red }], boardrows: [{ ...base, incidentId: 'i', boardId: 'b', cells: { s: 'Bad' } }],
}, t0);
ok(pic.period.n === 1 && pic.period.hoursLeft === 11 && pic.tasks.open === 2 && pic.tasks.overdue === 1 && pic.tasks.help === 1, 'control room: period and tasks');
ok(pic.sigPending === 1 && pic.unstable[0] === 'Energy' && pic.requests.urgent === 1 && pic.requests.starNotFilled === 1 && pic.decls.expiring === 1 && pic.evac === 1 && pic.boards.red === 1, 'control room: events, lifelines, requests, declarations, evacuations, red rows');
ok(pic.attention === 8 && pic.latest.length === 1, 'attention adds up; other incidents left out');

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
