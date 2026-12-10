// Daily operations: sign-in sheet, events, the day-to-day log, and making an incident from daily items.
const L = await import('../js/dailylib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const at = (d, h) => new Date(`${d}T${h}`).toISOString();
ok(L.dayOf(new Date('2026-12-10T08:00').getTime()) === '2026-12-10', 'local day');
const { from, to } = L.dayRange('2026-12-10');
ok(to - from === 864e5 && new Date(from).getHours() === 0, 'day range is local midnight to midnight');
const S = L.signinsOn([
  { day: '2026-12-10', name: 'B', in: at('2026-12-10', '09:00'), out: at('2026-12-10', '11:30') }, { day: '2026-12-10', name: 'A', in: at('2026-12-10', '08:00') },
  { day: '2026-12-09', name: 'C', in: at('2026-12-09', '08:00') }, { day: '2026-12-10', name: 'D', in: at('2026-12-10', '07:00'), deletedAt: 'x' },
], '2026-12-10');
ok(S.length === 2 && S[0].name === 'A' && S[0].still && S[1].hours === 2.5, 'sign-ins for the day in order, who is still in, hours');
ok(/name/.test(L.signinProblem({ in: at('2026-12-10', '08:00') })) && /before/.test(L.signinProblem({ name: 'A', in: at('2026-12-10', '08:00'), out: at('2026-12-10', '07:00') })) && L.signinProblem({ name: 'A', in: at('2026-12-10', '08:00') }) === '', 'sign-in checks');
const ev = [{ title: 'Fair', start: at('2026-12-12', '09:00'), end: at('2026-12-14', '18:00') }, { title: 'Parade', start: at('2026-12-10', '10:00') }, { title: 'Old', start: at('2026-11-01', '10:00') }, { title: 'Race', start: at('2027-02-01', '08:00') }];
const E = L.eventsBetween(ev, from, from + 30 * 864e5);
ok(E.map(e => e.title).join() === 'Parade,Fair', 'events in the next 30 days, soonest first');
ok(L.eventsBetween(ev, new Date('2026-12-13T00:00').getTime(), new Date('2026-12-13T00:00').getTime() + 864e5).map(e => e.title).join() === 'Fair', 'a multi-day event shows on its middle day');
ok(/Name/.test(L.eventProblem({ title: 'x', start: at('2026-12-10', '10:00') })) && /end/.test(L.eventProblem({ title: 'Fair', start: at('2026-12-10', '10:00'), end: at('2026-12-09', '10:00') })) && L.eventProblem({ title: 'Fair', start: at('2026-12-10', '10:00'), attendance: 500 }) === '', 'event checks');
const log = [{ id: 'a', at: at('2026-12-10', '14:00'), text: 'Water over FM 148' }, { id: 'b', at: at('2026-12-10', '08:00'), text: 'Siren test' }, { id: 'c', at: at('2026-12-10', '09:00'), incidentId: 'i1', text: 'x' }, { id: 'd', at: at('2026-12-09', '09:00'), text: 'y' }];
ok(L.dailyLogOn(log, '2026-12-10').map(x => x.id).join() === 'b,a', 'daily log is day-to-day entries for the day, oldest first');
const de = L.dailyEntry({ text: ' Called TxDOT ', from: 'Pat' });
ok(de.kind === 'activity' && de.incidentId === null && de.text === 'Called TxDOT' && de.mode === 'note' && de.exercise === false, 'daily entry written like Log activity');
const T = ['Severe weather', 'Tornado', 'Flood', 'Winter storm', 'Hurricane / tropical', 'Wildland fire', 'Hazmat', 'Earthquake', 'Other'];
ok(L.guessType('Water over the low-water crossing', T) === 'Flood' && L.guessType('Grass fire near CR 210', T) === 'Wildland fire' && L.guessType('Diesel spill at the yard', T) === 'Hazmat' && L.guessType('Parade', T) === 'Other', 'type guessed from the words');
const r = L.incidentFromDaily({ name: 'FM 148 flooding', type: 'Flood', startedAt: at('2026-12-10', '14:00'), county: 'Kaufman' }, [log[0]], { by: 'Pat', note: 'Rising' });
ok(r.incident.status === 'active' && r.incident.phase === 'response' && r.incident.nextSeq === 1 && r.incident.county === 'Kaufman' && r.incident.fromDaily && !r.incident.exercise, 'incident shaped like the Incident Log makes one');
ok(r.log.length === 2 && /^\[From daily operations\] Water over FM 148/.test(r.log[0].text) && r.log[0].copiedFrom === 'a' && r.log[0].at === log[0].at && /started from daily operations by Pat: Rising\. 1 daily log entry copied/.test(r.log[1].text), 'entries copied with a note, plus a start entry');
const rx = L.incidentFromDaily({ name: '', type: 'Other', exercise: true }, []);
ok(rx.incident.exercise && /^Incident /.test(rx.incident.name) && rx.log.length === 1 && rx.log.every(l => l.exercise), 'exercise incidents keep the flag on every entry');
ok(L.csv([['a', 'b"']]) === '"a","b"""', 'CSV quoting');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
