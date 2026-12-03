// Analytics: resource categories, counts per Operational Period, trend wording, outside help.
import { categoryOf, resourcesByPeriod, trendText, outsideHelp } from '../js/analytics.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
ok(categoryOf('Engine, Type 3 (brush)') === 'fire' && categoryOf('Ambulance (ALS)') === 'ems' && categoryOf('Swift water rescue team') === 'sar' && categoryOf('Helicopter, Type 2') === 'air' && categoryOf('Generator, 100 kW') === 'works' && categoryOf('Repair crew') === 'other', 'categories');
const P = [{ id: 'a', n: 1, start: '2026-05-01T00:00:00Z', end: '2026-05-01T12:00:00Z' }, { id: 'b', n: 2, start: '2026-05-01T12:00:00Z', end: '2026-05-02T00:00:00Z' }];
const R = [
  { kind: 'resource', type: 'Engine, Type 1', checkIn: '2026-05-01T02:00:00Z' },
  { kind: 'resource', type: 'Engine, Type 1', checkIn: '2026-05-01T03:00:00Z', checkOut: '2026-05-01T10:00:00Z' },
  { kind: 'resource', type: 'Ambulance (ALS)', checkIn: '2026-05-01T13:00:00Z' },
  { kind: 'person', name: 'Pat', checkIn: '2026-05-01T01:00:00Z' },
];
const rows = resourcesByPeriod(P, R);
ok(rows[0].total === 2 && rows[0].counts.fire === 2 && rows[1].counts.fire === 1 && rows[1].counts.ems === 1 && rows[1].total === 2, 'counted per Operational Period, people excluded, checked-out dropped');
ok(trendText(rows) === 'Operational Period 2 against 1: no change overall (2 to 2). Fire −1, EMS +1.', 'trend wording: ' + trendText(rows));
const h = outsideHelp([{ n: 2, source: 'state', requestedAt: 'x', history: [{ status: 'enroute', at: 'y' }] }, { n: 1, source: 'local' }, { n: 3, source: '', tried: ['local'] }]);
ok(h.length === 2 && h[0].r.n === 2 && h[0].enroute === 'y' && h[1].r.n === 3, 'outside help picks state and escalated requests');
console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
