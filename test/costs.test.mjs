// Cost recovery and grants: line amounts, checks, totals and shares, requests brought in, grant status and warnings.
const L = await import('../js/costlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
ok(L.lineAmount({ kind: 'labor', hours: 10, rate: 30, otHours: 4 }) === 480 && L.lineAmount({ kind: 'labor', hours: 10, rate: 30, otHours: 4, otRate: 40 }) === 460, 'labor: overtime at 1.5x unless a rate is given');
ok(L.lineAmount({ kind: 'equipment', hours: 6.5, rate: 52.25 }) === 339.63 && L.lineAmount({ kind: 'material', qty: 200, unitCost: 0.45 }) === 90 && L.lineAmount({ kind: 'contract', amount: '1250.5' }) === 1250.5, 'equipment, materials, contracts');
ok(L.lineProblem({ kind: 'labor', cat: 'B', desc: 'Crew', hours: 1, rate: 20 }) === '' && /category/.test(L.lineProblem({ kind: 'labor', cat: 'Z', desc: 'x', hours: 1, rate: 1 })) && /zero/.test(L.lineProblem({ kind: 'contract', cat: 'A', desc: 'x', amount: 0 })) && /negative/.test(L.lineProblem({ kind: 'material', cat: 'A', desc: 'x', qty: -1, unitCost: 2 })), 'line checks');
const lines = [
  { kind: 'labor', cat: 'B', hours: 10, rate: 30, periodN: 1 }, { kind: 'equipment', cat: 'A', hours: 8, rate: 100, periodN: 1 },
  { kind: 'contract', cat: 'A', amount: 5000, periodN: 2 }, { kind: 'material', cat: 'C', qty: 10, unitCost: 12 }, { kind: 'contract', cat: 'A', amount: 999, deletedAt: 'x' },
];
const T = L.costTotals(lines, 75);
ok(T.total === 6220 && T.federal === 4665 && T.local === 1555 && T.count === 4, 'totals and 75/25 shares, removed lines left out');
ok(T.byCat.A === 5800 && T.byKind.labor === 300 && T.byPeriod['OP 1'] === 1100 && T.byPeriod['No period'] === 120 && T.hours === 10 && T.equipHours === 8, 'by category, kind, Operational Period; hours');
const reqs = [
  { id: 'r1', status: 'arrived', cost: 800, source: 'mutual', qty: 2, kind: 'Engine', type: 'Type 6', n: 4, arrivedAt: '2026-12-09T12:00:00Z' },
  { id: 'r2', status: 'requested', cost: 500 }, { id: 'r3', status: 'released', cost: 0 }, { id: 'r4', status: 'ordered', cost: 1200, kind: 'Pump', supplier: 'Acme' },
];
const fr = L.linesFromRequests(reqs, [{ src: 'req:r4' }]);
ok(fr.length === 1 && fr[0].kind === 'mutualaid' && fr[0].amount === 800 && fr[0].date === '2026-12-09' && /Request #4: 2 x Engine, Type 6/.test(fr[0].desc), 'requests with a cost brought in once, mutual aid recognized');
const now = Date.parse('2026-12-10T12:00:00Z');
const g = { awarded: 100000, matchPct: 50, start: '2026-01-01', end: '2027-03-31', spend: [{ amount: 20000 }, { amount: 5000, match: true }], reports: [{ due: '2026-12-01', what: 'Q3', done: false }, { due: '2027-01-30', what: 'Q4' }] };
const s = L.grantStatus(g, now);
ok(s.spent === 20000 && s.match === 5000 && s.remaining === 80000 && s.matchNeed === 50000 && s.spentPct === 20, 'spent, match, remaining');
ok(s.timePct === 75 && s.flags.includes('behind') && s.flags.includes('reportLate') && s.next.what === 'Q3' && !s.flags.includes('over'), 'behind the calendar and a late report');
ok(L.grantStatus({ ...g, spend: [{ amount: 90000 }, { amount: 45000, match: true }], reports: [] }, now).flags.join() === '', 'on track: no warnings');
const s2 = L.grantStatus({ ...g, end: '2027-01-31', spend: [{ amount: 101000 }, { amount: 10000, match: true }], reports: [{ due: '2026-12-20', what: 'Final' }] }, now);
ok(s2.flags.includes('over') && s2.flags.includes('match') && s2.flags.includes('reportSoon') && !s2.flags.includes('ending'), 'overspent, match behind, report soon; not ending with money left');
ok(L.grantStatus({ ...g, end: '2027-01-31', spend: [{ amount: 60000 }, { amount: 30000, match: true }], reports: [] }, now).flags.includes('ending'), 'ends within 90 days with money left');
ok(L.money(1234.5) === '$1,234.50' && L.csv([['a', 'b"']]) === '"a","b"""', 'money and CSV');
// donated resources
const DL = [{ kind: 'labor', cat: 'B', hours: 10, rate: 40 }, { kind: 'donated', cat: 'B', hours: 20, rate: 30 }, { kind: 'donated', cat: 'B', amount: 50 }];
const DT = L.costTotals(DL, 75);
ok(DT.total === 400 && DT.federal === 300 && DT.local === 100 && DT.donated === 650 && DT.donatedHours === 20 && DT.credit === 100 && DT.localAfter === 0 && DT.count === 1 && !DT.byKind.donated, 'donated value stays out of the total and offsets the local share, never below zero');
const DT2 = L.costTotals([{ kind: 'labor', cat: 'B', hours: 100, rate: 40 }, { kind: 'donated', cat: 'B', hours: 10, rate: 30 }], 75);
ok(DT2.local === 1000 && DT2.credit === 300 && DT2.localAfter === 700, 'credit smaller than the local share');
ok(L.lineProblem({ kind: 'donated', cat: 'B', desc: 'CERT sandbagging', hours: 5, rate: 30 }) === '' && /zero/.test(L.lineProblem({ kind: 'donated', cat: 'B', desc: 'x', hours: 5 })), 'donated line checks');
const VH = [{ id: 'h1', person_id: 'p1', day: '2026-12-08', hours: 4, task: 'Sandbags', approved_at: 'x' }, { id: 'h2', person_id: 'p1', day: '2026-12-08', hours: 3 }, { id: 'h3', person_id: 'p2', day: '2026-12-09', hours: 2, approved_at: 'x', exercise: true }];
const vl = L.linesFromVolunteerHours(VH, [{ src: 'vh:h3' }], { rate: 30, nameOf: (id) => id === 'p1' ? 'Ann' : '?' });
ok(vl.length === 1 && vl[0].src === 'vh:h1' && vl[0].kind === 'donated' && L.lineAmount(vl[0]) === 120 && vl[0].who === 'Ann' && /Sandbags/.test(vl[0].desc), 'approved volunteer hours brought in once, unapproved left out');

// rate lists
ok(/do(es)? not ship rates/.test(L.RATE_NOTE) && /FEMA Schedule of Equipment Rates/.test(L.RATE_NOTE), 'rate note');
const LR = [{ id: 'r1', position: 'Equipment Operator', rate: 28, effective: '2026-01-01' }, { id: 'r2', position: 'equipment operator', rate: 30, otRate: 50, effective: '2026-10-01' }, { id: 'r3', position: 'Laborer', rate: 20 }, { id: 'r4', position: 'Laborer', rate: 99, deletedAt: 'x' }];
ok(L.matchRate(LR, 'Equipment Operator', '2026-12-09').id === 'r2' && L.matchRate(LR, 'Equipment Operator', '2026-06-01').id === 'r1' && L.matchRate(LR, 'Equipment Operator', '2025-06-01') === null && L.matchRate(LR, 'laborer', '2026-06-01').id === 'r3' && L.matchRate(LR, '', 'x') === null, 'rate in effect on the date, newest first; case ignored; removed left out');
ok(L.otRateOf({ rate: 20 }) === 30 && L.otRateOf({ rate: 20, otRate: 35 }) === 35, 'overtime rate defaults to 1.5x');
const ER = [{ id: 'e1', code: '8010', desc: 'Dozer', size: '105 hp', rate: 1, effective: '2026-01-01', source: 'fema' }];
ok(L.matchRate(ER, '8010', '2026-02-01', 'equipment').id === 'e1' && L.rateLabel('equipment', ER[0]) === '8010 Dozer (105 hp)', 'equipment matched by code');
const { parseCSV } = await import('../js/facilities.js');
const lrows = parseCSV('Job Title,Base Rate,OT Rate,Benefits,Effective Date\nEquipment Operator,$28.50,,includes 32% fringe,2026-01-01\nLaborer,,,,\n');
const lm = L.guessMap(lrows[0], L.LABOR_FIELDS), li = L.ratesFromRows('labor', lrows, lm);
ok(lm.position === 0 && lm.rate === 1 && lm.otRate === 2 && lm.fringe === 3 && lm.effective === 4 && li.items.length === 1 && li.skipped === 1 && li.items[0].rate === 28.5 && li.items[0].otRate === null && li.items[0].effective === '2026-01-01', 'labor rate CSV import');
const erows = parseCSV(L.csv(L.rateRows('equipment', ER))), ei = L.ratesFromRows('equipment', erows, L.guessMap(erows[0], L.EQUIP_FIELDS));
ok(ei.items.length === 1 && ei.items[0].code === '8010' && ei.items[0].source === 'fema' && ei.items[0].size === '105 hp', 'equipment rate CSV export reads back in');
// task time into labor lines
const TK = [
  { id: 't1', code: 'T1', title: 'Sandbag Main St', paCat: 'B', exercise: false, time: [
    { id: 'e1', who: 'Ann', position: 'Equipment Operator', start: '2026-12-09T14:00:00Z', end: '2026-12-09T18:30:00Z', hours: 4.5 },
    { id: 'e2', who: 'Bo', position: 'Clerk', start: '2026-12-09T14:00:00Z', end: '2026-12-09T16:00:00Z', hours: 2 },
    { id: 'e3', who: 'Cy', start: '2026-12-09T15:00:00Z', end: null, hours: null },
    { id: 'e4', who: 'Di', position: 'Laborer', start: '2026-12-08T15:00:00Z', end: '2026-12-08T16:00:00Z', hours: 1 }] },
  { id: 't2', code: 'T2', title: 'Drill task', exercise: true, time: [{ id: 'x1', who: 'Ann', position: 'Laborer', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z', hours: 1 }] },
];
const tl = L.linesFromTaskTime(TK, [{ src: 'tt:t1:e4' }], { labor: LR });
ok(tl.length === 2 && tl[0].src === 'tt:t1:e1' && tl[0].rate === 30 && tl[0].otRate === 50 && tl[0].rateId === 'r2' && tl[0].rateEff === '2026-10-01' && L.lineAmount(tl[0]) === 135 && tl[0].kind === 'labor' && tl[0].cat === 'B' && /T1: Sandbag/.test(tl[0].desc) && tl[0].who === 'Ann, Equipment Operator', 'task time to labor lines at the matched position rate; open and already-added entries left out');
ok(tl[1].needsRate && tl[1].rate === 0 && !tl[1].rateId, 'no rate for the position: comes in at $0, marked to edit');
const tlx = L.linesFromTaskTime(TK, [], { labor: LR, exercise: true });
ok(tlx.length === 1 && tlx[0].exercise && tlx[0].src === 'tt:t2:x1' && tlx[0].cat === 'B' && tl.every(l => !l.exercise), 'exercise tasks only into exercise lines, real tasks only into real lines');
ok(L.linesFromTaskTime(TK, [...tl, { src: 'tt:t1:e4' }], { labor: LR }).length === 0, 'not added twice');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
