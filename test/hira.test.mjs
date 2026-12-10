// Hazard analysis: scoring, relative risk, ranking, local incident counts, new assessments and CSV.
const L = await import('../js/hiralib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const row = (id, s) => ({ ...L.blankRow(L.HAZARDS.find(h => h.id === id)), ...s });
ok(L.HAZARDS.length >= 16 && ['flood', 'tornado', 'wind', 'hail', 'lightning', 'winter', 'heat', 'drought', 'wildfire', 'soils', 'earthquake', 'dam', 'hazmat', 'pandemic', 'cyber', 'terrorism'].every(id => L.HAZARDS.some(h => h.id === id)), 'Texas county hazard list');
ok(L.riskOf(row('flood', { prob: 3, human: 3, property: 3, ops: 3, prep: 3, internal: 3, external: 3 })).risk === 100, 'worst case is 100 percent');
const f = L.riskOf(row('flood', { prob: 2, human: 2, property: 3, ops: 2, prep: 1, internal: 1, external: 0 }));
ok(f.severity === 9 && f.risk === 33.3, 'severity sum and relative risk = (2/3) x (9/18) x 100 = 33.3');
ok(L.riskOf(row('hail', { prob: 2, human: 1 })).risk === null && !L.scored(row('hail', { prob: 2 })), 'partly scored rows have no risk');
ok(L.riskOf(row('soils', { prob: 0, human: 3, property: 3, ops: 3, prep: 3, internal: 3, external: 3 })).risk === 0, 'probability 0 means no relative risk');
ok(L.band(45).k === 'high' && L.band(20).k === 'mod' && L.band(5).k === 'low' && L.band(0).k === 'min' && L.band(null).k === 'none', 'color bands');
const rows = [row('hail', {}), row('flood', { prob: 2, human: 2, property: 3, ops: 2, prep: 1, internal: 1, external: 0 }), row('tornado', { prob: 2, human: 3, property: 3, ops: 3, prep: 2, internal: 2, external: 1 })];
const R = L.ranked(rows);
ok(R[0].r.id === 'tornado' && R[0].rank === 1 && R[1].r.id === 'flood' && R[2].r.id === 'hail' && R[2].rank === null, 'ranked by risk, unscored last without a rank');
const incs = [
  { type: 'Flood', startedAt: '2025-05-02T10:00:00Z' }, { type: 'Flood', startedAt: '2025-06-02T10:00:00Z' }, { type: 'Flood', startedAt: '2024-06-02T10:00:00Z' },
  { type: 'Flood', startedAt: '2025-07-01T10:00:00Z', exercise: true }, { type: 'Tornado', startedAt: '2026-04-01T10:00:00Z', deletedAt: 'x' }, { type: 'Other', startedAt: '2026-01-01T10:00:00Z' },
];
const C = L.incidentCounts(incs, rows);
ok(C.flood[2025] === 2 && C.flood[2024] === 1 && !C.tornado[2026] && L.totalOf(C.flood) === 3, 'counts by hazard and year; exercises and removed incidents left out');
ok(L.incidentCounts(incs, rows, { exercise: true }).flood[2025] === 3, 'exercise incidents counted when asked');
ok(L.countYears(C).join() === '2025,2024', 'years with counts, newest first');
ok(L.scoreProblem('') === '' && L.scoreProblem('2') === '' && /0 to 3/.test(L.scoreProblem('4')) && /0 to 3/.test(L.scoreProblem('1.5')), 'score checks');
const a1 = L.newAssessment({ year: 2026 });
ok(a1.rows.length === L.HAZARDS.length && a1.title === 'Hazard analysis 2026' && a1.rows.every(r => r.prob === null), 'new assessment from the list, unscored');
const a2 = L.newAssessment({ year: 2027, from: { rows: [{ ...rows[1], rescore: true, rescoreNote: 'AAR' }] } });
ok(a2.rows[0].prob === 2 && a2.rows[0].rescore === false && a2.rows[0].rescoreNote === '', 'next year carries scores forward and clears rescore flags');
const T = L.assessmentRows({ rows }, C);
ok(T[0].includes('Relative risk (%)') && T[0].includes('Incidents 2025') && T[1][1] === 'Tornado' && T[2][T[0].indexOf('Incidents, all years')] === 3, 'CSV table ranked with incident counts');
ok(L.csv([['a', 'b"']]) === '"a","b"""', 'CSV quoting');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
