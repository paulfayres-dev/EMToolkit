// Partner View: who sees what, safe map points, post text from the situation report, links, request checks and conversion.
const L = await import('../js/partnerlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

ok(L.viewOf('admin') === 'staff' && L.viewOf('editor') === 'staff' && L.viewOf('viewer') === 'viewer' && L.viewOf('partner') === 'partner' && L.viewOf(undefined) === 'none', 'roles map to views');

const closures = [
  { id: 'c1', road: 'FM 148', reason: 'Flooding', status: 'closed', lat: 32.6, lon: -96.4 },
  { id: 'c2', road: 'SH 34', status: 'restricted', lat: '32.5', lon: '-96.3' },
  { id: 'c3', road: 'CR 101', status: 'reopened', lat: 32.4, lon: -96.2 },
  { id: 'c4', road: 'CR 102', status: 'closed' },
  { id: 'c5', road: 'CR 103', status: 'closed', lat: 32, lon: -96, deletedAt: 'x' },
];
const phactions = [
  { id: 'p1', kind: 'cooling', title: 'Library', lat: 32.7, lon: -96.5 },
  { id: 'p2', kind: 'boil', title: 'Water district', lat: 32.7, lon: -96.5 },
  { id: 'p3', kind: 'pod', where: 'High school', lat: 32.8, lon: -96.6, endedAt: '2026-12-01' },
  { id: 'p4', kind: 'pod', where: 'Fairgrounds', lat: 32.9, lon: -96.7 },
];
const facilities = [
  { id: 'f1', cat: 'shelter', name: 'Civic Center', lat: 32.65, lon: -96.45 },
  { id: 'f2', cat: 'steer', name: 'A resident', lat: 32.61, lon: -96.41 },
  { id: 'f3', cat: 'school', name: 'Elementary', lat: 32.62, lon: -96.42 },
  { id: 'f4', cat: 'shelter', name: 'No location' },
];
const pts = L.pointsFrom({ closures, phactions, facilities });
ok(pts.length === 5, 'five safe points: two roads, a cooling center, an open POD and a shelter');
ok(pts.some(p => p.kind === 'closure' && /FM 148 \(Flooding\)/.test(p.label)) && pts.some(p => p.kind === 'restricted' && p.lat === 32.5), 'closed and restricted roads, string coordinates read');
ok(!pts.some(p => /CR 10[123]/.test(p.label)), 'reopened, unplaced and removed closures left out');
ok(!pts.some(p => /resident|Elementary/i.test(p.label)) && pts.some(p => p.label === 'Shelter: Civic Center'), 'STEER registrants and other facilities never shared; shelters are');
ok(!pts.some(p => /Water district|High school/.test(p.label)) && pts.some(p => /Fairgrounds/.test(p.label)), 'only open site kinds (not boil notices, not ended PODs)');

const period = { n: 2, objectives: ['Keep FM 148 closed until water recedes', { text: 'Open a second shelter' }], situation: 'period text' };
const P = L.prefillPost({ incident: { name: 'December Flood' }, sitrep: { summary: 'River crested at 31 ft overnight.' }, period, closures, phactions });
ok(P.title === 'December Flood, Operational Period 2' && !P.exercise, 'title with Operational Period');
ok(/River crested/.test(P.body) && /Objectives for Operational Period 2:\n- Keep FM 148/.test(P.body) && /- Open a second shelter/.test(P.body), 'summary and objectives');
ok(/2 roads closed, 1 restricted/.test(P.body) && /1 cooling center open/.test(P.body) && /1 point of dispensing open/.test(P.body), 'counts, not names');
const E = L.prefillPost({ incident: { name: 'Tabletop', exercise: true }, period: { situation: 'Scenario only' } });
ok(E.exercise && /^EXERCISE: Tabletop$/.test(E.title) && /^EXERCISE EXERCISE EXERCISE\./.test(E.body) && /Scenario only/.test(E.body), 'exercise posts say so first');

ok(JSON.stringify(L.cleanLinks([{ label: '', url: 'https://www.weather.gov/fwd/' }, { label: 'x', url: '' }])) === JSON.stringify([{ label: 'www.weather.gov', url: 'https://www.weather.gov/fwd/' }]), 'links cleaned, blank dropped, label from host');
let threw = ''; try { L.cleanLinks([{ url: 'javascript:alert(1)' }]); } catch (e) { threw = e.message; } ok(/http or https/.test(threw), 'script links refused');
threw = ''; try { L.cleanLinks([{ url: 'not a url' }]); } catch (e) { threw = e.message; } ok(/Not a web address/.test(threw), 'bad addresses refused');

ok(L.postProblem({ title: 'Hi' }) && L.postProblem({ title: 'Update' }) && L.postProblem({ title: 'Update', body: 'Text' }) === '' && L.postProblem({ title: 'Update', points: [{}] }) === '', 'post checks');
const good = { from_org: 'County Hospital', what: 'Generator, 100 kW', qty: '1', contact: 'Facilities desk 972-555-0100' };
ok(L.requestProblem(good) === '' && /organization/.test(L.requestProblem({ ...good, from_org: '' })) && /needed/.test(L.requestProblem({ ...good, what: 'x' })) && /contact/.test(L.requestProblem({ ...good, contact: ' ' })) && /date/.test(L.requestProblem({ ...good, needed_by: 'soon' })), 'request checks');

const lr = L.toLocalRequest({ id: 'r1', ...good, qty: '2 pallets', needed_by: '2026-12-11T15:00:00Z', deliver_to: 'Hospital dock' }, 'inc1');
ok(lr.incidentId === 'inc1' && lr.qty === 2 && lr.kind === 'Generator, 100 kW' && lr.deliverTo === 'Hospital dock' && lr.requestingAgency === 'County Hospital' && /Quantity asked: 2 pallets/.test(lr.details) && lr.partnerRequestId === 'r1', 'partner request becomes a local resource request');
ok(L.toLocalRequest({ what: 'Water', qty: '' }, 'i').qty === 1 && L.toLocalRequest({ what: 'Water', qty: '40' }, 'i').details === 'Sent through Partner View', 'quantity defaults to 1; a plain number is not repeated');

const rows = L.requestRows([{ created_at: '2026-12-10T10:00:00Z', ...good, status: 'new' }, { created_at: '2026-12-10T12:00:00Z', from_org: 'ISD', what: 'Buses', status: 'filled', exercise: true }, { created_at: 'x', what: 'gone', deleted_at: 'y' }]);
ok(rows.length === 3 && rows[1][1] === 'ISD' && rows[1][7] === 'Filled' && rows[1][9] === 'yes' && rows[2][7] === 'New', 'CSV rows newest first, removed left out');
ok(L.csv([['a"b', 1]]) === '"a""b","1"', 'CSV quoting');

if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
