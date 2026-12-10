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
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
