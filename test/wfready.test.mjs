// Wildland readiness: the morning board's rules, the check-in form's rules,
// the morning request email, CSV, and readiness to incident with the Staging
// board's en route, arrive and PAR functions.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const store = await import('../js/store.js');
const W = await import('../js/wfreadylib.js');
const CK = await import('../js/checkinlib.js');
const SL = await import('../js/staginglib.js');
const { buildEml } = await import('../js/brieflib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

// ── days and times ──────────────────────────────────────────────────────
ok(W.localDay('America/Chicago', Date.parse('2026-07-02T03:30:00Z')) === '2026-07-01' && W.localDay('America/Chicago', Date.parse('2026-07-02T06:00:00Z')) === '2026-07-02', 'the county day is the local date (late evening UTC is still yesterday)');
ok(W.localDay('Not/A_Zone', Date.parse('2026-07-02T03:30:00Z')) === '2026-07-02', 'a bad time zone falls back to the UTC date');
ok(W.parseTime('1800') === '18:00' && W.parseTime('18:00') === '18:00' && W.parseTime('6:30') === '06:30' && W.parseTime('') === '' && W.parseTime('6pm') === null && W.parseTime('2400') === null, 'available until reads 1800, 18:00 and 6:30; refuses 6pm and 2400');

// ── fire weather: the Wildland Fire page's rules ────────────────────────
const today = '2026-07-01';
ok(W.dangerIdxOf({ wildland: { nfdrs: { i: 3, date: today } } }, today) === 3, 'danger level from the Wildland Fire page setting for today');
ok(W.dangerIdxOf({ wildland: { nfdrs: { i: 3, date: '2026-06-30' } } }, today) === null, "yesterday's danger level is not used today");
ok(W.dangerIdxOf({ fireDanger: { date: today, rating: 'high' } }, today) === 2, 'falls back to the shared fire danger rating');
let m = W.morningCategory({ settings: { wildland: { nfdrs: { i: 2, date: today } } }, today });
ok(m.category === 'Increased Awareness' && m.danger === 'High' && m.catIdx === 1 && !m.reasons.length, 'High danger is Increased Awareness under the plan');
m = W.morningCategory({ settings: { wildland: { nfdrs: { i: 2, date: today } } }, today, rfAuto: true });
ok(m.category === 'Proactive Response' && m.reasons[0] === 'NWS Red Flag Warning in effect' && m.level === 'Very High', 'an NWS Red Flag Warning raises the category one level');
m = W.morningCategory({ settings: { wildland: { nfdrs: { i: 2, date: today }, rfOverride: false } }, today, rfAuto: true });
ok(m.category === 'Increased Awareness', 'a hand set "No red flag" overrides the warning feed, as on the Wildland Fire page');
ok(W.morningCategory({ settings: {}, today }).category === '', 'no danger level: no category is made up');
const hrs = [{ t: new Date(), RH: 25, W: 22 }, { t: new Date(), RH: 33, W: 16 }, { t: new Date(), RH: 50, W: 5 }];
ok(W.redFlagHours(hrs).map(h => h.rf).join() === 'met,near', 'red flag check hours: met and near, from the shared rule');

// ── checklist ───────────────────────────────────────────────────────────
const routine = W.checklistFor(0), proactive = W.checklistFor(2), enhanced = W.checklistFor(3);
ok(routine.map(i => i.id).join() === 'equip,brief', 'Routine: equipment checks and read the briefing');
ok(W.checklistFor(1).length === 4 && W.checklistFor(1).some(i => i.id === 'brush') && W.checklistFor(1).some(i => i.id === 'share'), 'Increased Awareness adds brush units and sharing the briefing');
ok(proactive.some(i => i.id === 'precinct' && /road graders/.test(i.text)) && proactive.some(i => i.id === 'state' && i.text.includes(W.STATE_AGENCY)) && proactive.some(i => i.id === 'burnban'), 'Proactive adds precincts, operators, pre-staging, state forestry heads-up, burn ban');
ok(enhanced.length === 13 && enhanced.some(i => i.id === 'public') && enhanced.some(i => i.id === 'statepre'), 'Enhanced adds pre-staging, staffing stations, state pre-positioning, public messaging');
ok(W.checklistFor(null).length === 2, 'no category: the Routine list');
const custom = { 1: W.itemsFromText('brush: Brush units checked\nCall the precinct barns\nCall the precinct barns') };
const c1 = W.checklistFor(1, custom);
ok(c1.length === 5 && c1[2].id === 'brush' && c1[3].id !== c1[4].id && c1[2].level === 1, 'the agency can replace a level; ids stay unique');
ok(JSON.stringify(W.checklistProgress(routine, { equip: { state: 'done' }, brief: { state: 'na' } })) === JSON.stringify({ done: 1, not: 0, na: 1, open: 0, total: 2 }), 'checklist progress counts done, not done, not applicable');

// ── department status ───────────────────────────────────────────────────
const depts = [
  { id: 'd1', name: '[Department A] VFD', kind: 'volunteer', roster: [{ unit: 'Brush 1', kind: 'brush', type: 'Type 6' }, { unit: 'Engine 1', kind: 'engine', type: 'Type 1' }, { unit: 'Tender 1', type: 'Tactical Type 2' }] },
  { id: 'd2', name: '[Department B] VFD', kind: 'volunteer', roster: [{ unit: 'Brush 2', kind: 'brush', type: 'Type 6' }] },
  { id: 'd3', name: '[Department C] FD', kind: 'career', roster: [], deletedAt: '2026-06-01T00:00:00Z' },
];
const rows = [
  { id: 'r1', deptId: 'd1', day: today, submittedAt: '2026-07-01T12:00:00Z', source: 'link', submittedName: 'Typed Name', units: [{ unit: 'Brush 1', kind: 'brush', type: 'Type 6', status: 'out_of_service', reason: 'pump' }], staffing: { available: 2 } },
  { id: 'r2', deptId: 'd1', day: today, submittedAt: '2026-07-01T13:00:00Z', source: 'link', submittedName: 'Typed Name', availableUntil: '18:00',
    units: [{ unit: 'Brush 1', kind: 'brush', type: 'Type 6', status: 'in_service' }, { unit: 'Engine 1', kind: 'engine', type: 'Type 1', status: 'out_of_service', reason: 'pump repair' }, { unit: 'Tender 1', type: 'Tactical Type 2', status: 'committed' }],
    staffing: { available: 4, quals: { FFT2: 3, ENGB: 1 } } },
  { id: 'r3', deptId: 'd2', day: '2026-06-30', submittedAt: '2026-06-30T13:00:00Z', source: 'fmo', units: [{ unit: 'Brush 2', status: 'in_service' }] },
  { id: 'r4', deptId: 'd1', day: today, submittedAt: '2026-07-01T14:00:00Z', deletedAt: '2026-07-01T14:05:00Z', units: [] },
];
const latest = W.latestByDept(rows, today);
ok(latest.get('d1').id === 'r2' && !latest.has('d2'), 'the newest live row of the day is the status; removed rows and other days do not count');
const tot = W.countyTotals(depts, latest);
ok(tot.kinds.brush.in === 1 && tot.kinds.brush.unknown === 1 && tot.kinds.engine.out === 1 && tot.kinds.tender.committed === 1, 'county totals by kind: in, out, committed, and not reported');
ok(tot.kinds.engine.types['Type 1'].out === 1 && tot.kinds.brush.types['Type 6'].in === 1, 'and by type');
ok(tot.staffing.available === 4 && tot.staffing.quals.FFT2 === 3 && tot.staffing.quals.ENGB === 1, 'staffing totals by qualification');
ok(tot.notIn.length === 1 && tot.notIn[0].id === 'd2' && tot.depts.length === 2, "who has not checked in today (yesterday's status does not count); removed departments are left out");
ok(W.countLine(tot.kinds.brush) === '1 in service, 1 not reported', 'a count line in words');
ok(W.unitsToday(depts[0], null)[2].kind === 'tender' && W.kindOf('Grader 3') === 'grader' && W.kindOf('UTV 7') === 'utv', 'unit kinds are guessed from names when not given');
ok(/sent by link, not verified/.test(W.sentBy(rows[1])) && /typed, not verified/.test(W.sentBy({ submittedName: 'X Y', source: 'fmo' })), 'a typed name always says not verified');

// ── the check-in form (shared with the no-login page) ───────────────────
ok(W.checkinProblem === CK.checkinProblem && W.UNIT_KINDS === CK.UNIT_KINDS, 'the board and the phone page share one set of check-in rules');
const good = CK.checkinPayload({ name: ' Typed Name ', available: '4', quals: { FFT2: '3', ENGB: '' }, availableUntil: '1800', units: [{ unit: 'Brush 1', status: 'in_service' }, { unit: 'Engine 1', status: 'out_of_service', reason: 'pump' }, { unit: 'UTV 9', status: 'in_service', added: true, reason: 'x' }] });
ok(good.name === 'Typed Name' && good.staffing.available === 4 && good.staffing.quals.FFT2 === 3 && !('ENGB' in good.staffing.quals) && good.available_until === '18:00', 'payload: numbers as numbers, blank counts dropped, time as HH:MM');
ok(good.units[1].reason === 'pump' && !('reason' in good.units[2]) && good.units[2].added === true, 'a reason only for out of service; added units marked');
ok(CK.checkinProblem(good) === '', 'a good check-in passes');
ok(/Type your name/.test(CK.checkinProblem({ ...good, name: 'x' })), 'a name is required');
ok(/Pick In service/.test(CK.checkinProblem({ ...good, units: [{ unit: 'Brush 1', status: '' }] })), 'each unit needs a status');
ok(/time like/.test(CK.checkinProblem({ ...good, available_until: '6pm' })), 'a bad time is refused');
ok(/whole number/.test(CK.checkinProblem({ ...good, staffing: { available: -1 } })) && /whole number/.test(CK.checkinProblem({ ...good, staffing: { quals: { FFT2: 1.5 } } })), 'counts must be whole numbers');
ok(/No connection/.test(CK.friendlyError('TypeError: Failed to fetch')) && CK.friendlyError('ERROR: Too many') === 'Too many', 'errors read in plain words');

// ── links and the morning request ───────────────────────────────────────
const key = 'A'.repeat(43);
ok(W.checkinLink('https://example.org/toolkit/wfready.html?x=1#y', key) === `https://example.org/toolkit/checkin.html?k=${key}`, 'the check-in link is beside the toolkit pages');
const em = W.requestEmail({ dept: depts[0], link: W.checkinLink('https://example.org/', key), day: today, danger: 'High', category: 'Increased Awareness', from: 'County Fire Marshal' });
ok(em.subject === `Daily department check-in for ${today}: [Department A] VFD` && em.text.includes(key) && em.html.includes(`href="https://example.org/checkin.html?k=${key}"`), 'the request carries the department\'s own link');
ok(em.text.includes('Fire danger today is High (Increased Awareness)') && !/sent/i.test(em.subject), 'it gives the fire danger, and never says it was sent');
const em2 = W.requestEmail({ dept: depts[1], day: today });
ok(!em2.text.includes('checkin.html') && /link the fire marshal's office sent/.test(em2.text), 'without a key in hand: a reminder to use the saved link, no link');
const eml = buildEml({ from: '', to: [], bcc: ['dept@example.org'], subject: em.subject, html: em.html, text: em.text });
ok(/X-Unsent: 1/.test(eml) && /^Bcc: dept@example.org/m.test(eml), 'the .eml is unsent, with the department on Bcc');
ok(W.emlName(depts[0], today) === 'checkin-department-a-vfd-2026-07-01.eml', 'one .eml file per department');

// ── CSV ─────────────────────────────────────────────────────────────────
const csv = W.statusCsv(tot, { day: today });
ok(csv.split('\n').length === 1 + 3 + 1 && /Engine 1,Engine,Type 1,Out of service,pump repair/.test(csv) && /\[Department B\] VFD,Volunteer,Brush 2,Brush truck,Type 6,Not reported/.test(csv), 'day status CSV: a line per unit, unreported departments included');
const hc = W.historyCsv(rows, depts);
ok(hc.split('\n').length === 4 && hc.split('\n')[1].startsWith('2026-07-01,[Department A] VFD,2026-07-01T13:00:00Z'), 'check-in history CSV, newest first, removed rows left out');
ok(W.statusCsv({ depts: [{ dept: { name: 'Q "quote", co', kind: 'other' }, row: null, units: [] }] }).includes('"Q ""quote"", co"'), 'CSV quotes commas and quotes');

// ── readiness to incident, with the Staging board ───────────────────────
const locations = [{ id: 'L1', name: 'Staging North', desc: 'Fairground lot' }, { id: 'L2', name: 'Staging South', lat: 32.5, lon: -96.3 }];
const prestage = [{ id: 'p1', locationId: 'L1', unit: 'Brush 1', deptId: 'd1' }, { id: 'p2', locationId: 'L2', unit: 'Grader 4', dept: 'Precinct 2 Road and Bridge', kind: 'grader' }, { id: 'p3', locationId: 'L2', unit: 'Engine 1', deptId: 'd1' }];
const st = W.incidentFromToday({ day: today, totals: tot, prestage, locations, category: 'Proactive Response', danger: 'Very High', exercise: true });
ok(st.incident.type === 'Wildland fire' && st.incident.exercise === true && st.incident.stagingAreas.length === 2 && st.incident.stagingAreas[1].location === '32.5, -96.3', 'a Wildland fire incident with the staging areas');
ok(st.count === 2 && st.staged === 2, 'in-service units and pre-staged heavy equipment go on; out of service and committed units do not');
const inc = store.put('incidents', st.incident);
const recs = st.roster(inc.id);
recs.forEach(r => store.put('roster', r));
const R = store.list('roster', r => r.incidentId === inc.id);
const b1 = R.find(r => r.name === 'Brush 1'), g4 = R.find(r => r.name === 'Grader 4');
ok(b1.place === 'staging' && b1.placeName === 'Staging North' && b1.checkIn && b1.exercise === true && b1.agencyId !== undefined && b1.createdAt, 'a pre-staged unit is checked in at its staging area, marked exercise');
ok(g4.agency === 'Precinct 2 Road and Bridge' && g4.placeName === 'Staging South', 'a non-fire asset (precinct grader) goes on too');
ok(R.every(r => SL.statusOf(r, []) === 'available'), 'every unit is Available, not assigned');
ok(/2 units on the roster as available, 2 pre-staged/.test(st.text), 'the incident log line says what was done');

// Outside resources: en route, arrive, check in.
ok(throws(() => SL.addOutside(inc.id, { agency: 'State forestry agency' })) && throws(() => SL.addOutside(inc.id, { name: 'Dozer 1' })), 'an outside resource needs a unit and an agency');
const oz = SL.addOutside(inc.id, { agency: 'State forestry agency', name: 'Dozer 1', type: 'Dozer, Type 2', personnel: '2', leader: 'Unit leader', eta: '2026-07-01T18:30:00Z', reportTo: 'Staging South', origin: 'state' }, { by: 'Typed Name' });
ok(SL.statusOf(oz, []) === 'enroute' && !oz.checkIn && oz.placeName === 'Staging South' && oz.exercise === true, 'it is en route, not checked in, reporting to its staging area');
ok(SL.areasOf(inc, store.list('roster', r => r.incidentId === inc.id)).includes('Staging South'), 'its staging area is on the area list');
let logs = store.list('log', l => l.incidentId === inc.id);
ok(logs.some(l => /Dozer 1 \(State forestry agency, Dozer, Type 2\) en route, reporting to Staging South/.test(l.text)), 'the order is logged');
SL.arrive(oz.id, { by: 'Typed Name' });
const oz2 = store.get('roster', oz.id);
ok(SL.statusOf(oz2, []) === 'available' && oz2.checkIn && oz2.place === 'staging' && oz2.placeName === 'Staging South', 'on arrival it is checked in and available in staging');
ok(store.list('log', l => l.incidentId === inc.id).some(l => /Dozer 1 arrived and checked in at Staging South/.test(l.text)), 'the arrival is logged');

// PAR checks.
const a = store.put('assignments', { incidentId: inc.id, n: 1, status: 'assigned', division: 'Division A', work: 'Flank suppression', at: '2026-07-01T15:00:00Z', statusAt: '2026-07-01T15:00:00Z', resources: [b1.id] });
ok(SL.parMinutes(inc) === 30 && SL.parMinutes({ parMinutes: 20 }) === 20 && SL.parMinutes({ parMinutes: 1 }) === 5, 'PAR every 30 minutes unless the incident says otherwise (5 to 120)');
const p0 = SL.parState(a, 20, Date.parse('2026-07-01T15:25:00Z'));
ok(p0.mins === 25 && p0.due && p0.overdue === 5, 'PAR overdue 5 minutes after a 20 minute interval');
ok(SL.parState(a, 30, Date.parse('2026-07-01T15:10:00Z')).left === 20, 'next PAR in 20 minutes');
ok(SL.parAssignments([a, { ...a, id: 'x', status: 'complete' }, { ...a, id: 'y', resources: [] }, { ...a, id: 'z', status: 'requested' }]).length === 1, 'PAR only for open assignments with resources');
SL.parCheck(a.id, { ok: true, by: 'Typed Name' });
ok(SL.parState(store.get('assignments', a.id), 30).mins === 0 && store.get('assignments', a.id).parHistory.length === 1, 'a PAR check resets the timer and is kept');
SL.parCheck(a.id, { ok: false, note: 'one crew member not answering', by: 'Typed Name' });
logs = store.list('log', l => l.incidentId === inc.id);
ok(logs.some(l => /PAR A1 \(Division A\), Brush 1: all accounted for/.test(l.text)) && logs.some(l => l.key && /NOT all accounted for\. one crew member not answering/.test(l.text)), 'PAR checks are logged; a missing person is a key event');

console.log(fail ? `\n${fail} FAILED` : '\nall wildland readiness tests passed');
process.exit(fail ? 1 : 0);
