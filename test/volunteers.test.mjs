// Volunteers: background check age, summary counts, hours filters and totals, entry checks, callout link.
const L = await import('../js/vollib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const now = Date.parse('2026-12-10T12:00:00Z');
ok(L.bgState({ background_on: '2025-06-01' }, 24, now).state === 'ok' && L.bgState({ background_on: '2024-06-01' }, 24, now).state === 'due' && L.bgState({}, 24, now).state === 'none', 'background check ok, due after 24 months, none on file');
ok(L.bgState({ background_on: '2025-12-01' }, 12, now).months === 12 && L.bgState({ background_on: '2025-12-15' }, 12, now).state === 'ok', 'months of age, custom period');
const defs = [{ code: 'CERT', months: 24, remind_days: 30 }];
const vols = [
  { id: 'a', vol_status: 'active', quals: ['CERT'], qual_dates: { CERT: { issued: '2024-11-01' } }, background_on: '2026-01-01' },
  { id: 'b', vol_status: 'active', quals: ['CERT'], qual_dates: { CERT: { issued: '2025-12-20' } } },
  { id: 'c', vol_status: 'applied' }, { id: 'd', vol_status: 'inactive' }, { id: 'e', vol_status: 'active', deleted_at: 'x' },
];
const hours = [
  { id: 'h1', person_id: 'a', day: '2026-12-02', hours: 4, incident: 'i1', incident_name: 'Flood', approved_at: 'x' },
  { id: 'h2', person_id: 'b', day: '2026-12-03', hours: 2.5, incident: 'i1', incident_name: 'Flood' },
  { id: 'h3', person_id: 'a', day: '2026-11-20', hours: 3 },
  { id: 'h4', person_id: 'a', day: '2026-12-04', hours: 9, deleted_at: 'x' },
];
const s = L.volSummary(vols, defs, hours, { now });
ok(s.active === 2 && s.applied === 1 && s.inactive === 1, 'active, applied and inactive counts, removed left out');
ok(s.credExpired === 1 && s.credSoon === 0 && s.bgDue === 1, 'expired credential and background check missing among the active');
ok(s.hoursMonth === 6.5 && s.unapproved === 2, 'hours this month and waiting approval');
ok(L.filterHours(hours, { person: 'a' }).length === 2 && L.filterHours(hours, { month: '2026-12' }).length === 2 && L.filterHours(hours, { incident: 'i1' }).length === 2 && L.filterHours(hours, { incident: 'Flood', person: 'b' }).length === 1, 'filters by person, month and incident');
const T = L.hoursTotals(hours);
ok(T.total === 9.5 && T.approved === 4 && T.waiting === 5.5 && T.byPerson.a === 7 && T.byMonth['2026-11'] === 3 && T.byIncident.Flood === 6.5 && T.byIncident['No incident'] === 3, 'totals by person, month and incident');
ok(L.hoursProblem({ person_id: 'a', day: '2026-12-09', hours: 4 }, now) === '' && /volunteer/.test(L.hoursProblem({ day: '2026-12-09', hours: 1 }, now)) && /24/.test(L.hoursProblem({ person_id: 'a', day: '2026-12-09', hours: 25 }, now)) && /future/.test(L.hoursProblem({ person_id: 'a', day: '2026-12-20', hours: 1 }, now)) && /hours/.test(L.hoursProblem({ person_id: 'a', day: '2026-12-09', hours: 0 }, now)), 'hours entry checks');
ok(L.calloutLink({ title: 'CERT to EOC', groups: ['CERT'] }) === 'readiness.html?callout=new&title=CERT+to+EOC&groups=CERT', 'deploy link opens a prefilled callout');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
