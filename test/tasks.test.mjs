// Tasks: time entries (start and stop work), totals by person, the ICS 214 lines on the log.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const store = await import('../js/store.js');
const T = await import('../js/tasks.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

ok(T.entryHours({ start: '2026-12-09T14:00:00Z', end: '2026-12-09T16:30:00Z' }) === 2.5 && T.entryHours({ start: '2026-12-09T14:00:00Z' }, Date.parse('2026-12-09T15:15:00Z')) === 1.25 && T.entryHours({ start: 'x' }) === 0, 'hours in an entry; open entries count to now');
const E = [{ who: 'Ann', start: '2026-12-09T14:00:00Z', end: '2026-12-09T16:00:00Z', position: 'Laborer' }, { who: 'ann', start: '2026-12-09T17:00:00Z' }, { who: 'Bo', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z' }];
const tt = T.timeTotals(E, Date.parse('2026-12-09T18:00:00Z'));
ok(tt.hours === 4 && tt.open === 1 && tt.people.length === 2 && tt.people[0].who === 'Ann' && tt.people[0].hours === 3 && tt.people[0].open && tt.people[1].hours === 1 && !tt.people[1].open, 'totals per task and per person (names matched without case)');

const inc = store.put('incidents', { name: 'Flood', exercise: true });
store.saveSettings({ operator: 'Ann' });
const t = T.createTask({ incidentId: inc.id, title: 'Sandbag Main St', to: { k: 'person', v: 'Bo' }, paCat: 'B' }, 'Ann');
ok(t.paCat === 'B' && t.exercise === true, 'task carries an optional PA category; exercise from the incident');
const e1 = T.startWork(t.id, { who: 'Ann', position: 'Laborer' }, '2026-12-09T14:00:00.000Z');
T.startWork(t.id, { who: 'Bo' }, '2026-12-09T14:30:00.000Z');
let threw = false; try { T.startWork(t.id, { who: 'ann' }); } catch { threw = true; }
ok(threw && e1.whoTyped === true && T.openEntryOf(store.get('tasks', t.id), 'Bo'), 'several people can each have one open entry; names are marked typed');
const d = T.stopWork(t.id, 'Ann', 'Ann', '2026-12-09T16:15:00.000Z');
T.stopWork(t.id, 'Bo', 'Ann', '2026-12-09T15:30:00.000Z');
const r = store.get('tasks', t.id);
ok(d.hours === 2.25 && r.time.length === 2 && r.time.every(x => x.end) && r.time[1].stoppedBy === 'Ann', 'stop closes the entry with hours; who stopped it is kept');
ok(r.time.every(x => !('lat' in x) && !('location' in x)), 'no location recorded');
const log = store.list('log', x => x.taskId === t.id && /work on task/.test(x.text));
ok(log.length === 4 && log.filter(x => x.from === 'Bo').length === 2 && log.every(x => x.exercise && x.incidentId === inc.id && x.kind === 'action') && /Stopped work on task T1: Sandbag Main St \(1 h\)\. Stopped by Ann\./.test(log.find(x => x.from === 'Bo' && /Stopped/.test(x.text)).text), 'start and stop go on the incident log from the worker, for their ICS 214');
const rows = T.time214Rows(r);
ok(rows.length === 5 && /typed, not verified/.test(rows[0][1]) && rows[1][1] === 'Ann' && /Started work on task T1/.test(rows[1][3]) && rows[4][4] === 2.25 && rows[4][5] === 'yes', '214 lines for the task, in time order, exercise marked');
const day = T.createTask({ title: 'Fix sign', to: { k: 'person', v: 'Bo' } }, 'Ann');
T.startWork(day.id, { who: 'Ann' }); T.stopWork(day.id, 'Ann');
ok(store.list('log', x => x.taskId === day.id).length === 0 && store.get('tasks', day.id).time.length === 1, 'day-to-day task: time kept on the task, nothing on an incident log');
ok(!/—/.test(JSON.stringify([...mem.values()]) + T.TIME_WHO_NOTE), 'no em dashes');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
