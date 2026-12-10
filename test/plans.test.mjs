// Plans & Reviews: review dates, versions, open actions and continuity readiness.
const L = await import('../js/planlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
ok(L.addMonths('2026-01-31', 1) === '2026-02-28' && L.addMonths('2028-01-31', 1) === '2028-02-29' && L.addMonths('2026-08-31', 6) === '2027-02-28' && L.addMonths('2026-06-15', 6) === '2026-12-15' && L.addMonths('', 6) === '', 'add months holds to the end of shorter months');
const today = '2026-12-10';
ok(L.reviewState({ next_review: '2026-12-01' }, today).state === 'overdue' && L.reviewState({ next_review: '2026-12-01' }, today).days === -9, 'overdue with days');
ok(L.reviewState({ next_review: '2027-01-05' }, today).state === 'soon' && L.reviewState({ next_review: '2027-01-15' }, today).state === 'ok', 'due within 30 days is soon');
ok(L.reviewState({}, today).state === 'never' && L.reviewState({ approved_on: '2026-03-01', review_months: 6 }, today).due === '2026-09-01' && L.reviewState({ approved_on: '2026-03-01', review_months: 6 }, today).state === 'overdue', 'never reviewed; due worked out from approval');
const r = L.markReviewed({ review_months: 12 }, '2026-02-29'.replace('29', '28'));
ok(r.last_review === '2026-02-28' && r.next_review === '2027-02-28' && L.markReviewed({}, today).next_review === '2027-06-10', 'mark reviewed sets last and next (6 months by default)');
ok(L.nextVersion('2') === '3' && L.nextVersion('2.1') === '2.2' && L.nextVersion('v1.9') === 'v1.10' && L.nextVersion('') === '1.0' && L.nextVersion('Rev A') === 'Rev A.1', 'next version suggestion');
const v = L.addVersion({ versions: [{ v: '1.0' }] }, { v: '1.1', on: today, by: 'Planner', note: 'Shelter annex updated' });
ok(v.version === '1.1' && v.versions.length === 2 && v.versions[1].note === 'Shelter annex updated', 'new version appended to the history');
const acts = [{ status: 'open', due: '2026-12-01' }, { status: 'doing', due: '2027-01-01' }, { status: 'done', due: '2026-11-01' }, { status: 'open' }, { status: 'open', due: '2026-01-01', deleted_at: 'x' }];
const oa = L.openActions(acts, today);
ok(oa.open.length === 3 && oa.overdue.length === 1, 'open and overdue actions; done and removed left out');
const coop = {
  functions: [
    { name: 'Payroll', priority: 3, rto_hours: 72, lead: 'Auditor', alt_site: 'Annex B', dependencies: ['Payroll system'] },
    { name: '911 dispatch', priority: 1, rto_hours: 0, lead: 'Sheriff', alt_site: 'Backup PSAP', dependencies: ['Radio', 'CAD'] },
    { name: 'Permits', priority: 4, lead: '', alt_site: '', dependencies: [] },
  ],
  sites: [{ name: 'Backup PSAP', ready: true }],
  succession: [{ position: 'Sheriff', successors: ['Chief Deputy'] }],
  delegations: [{ authority: 'auditor', to: 'First Assistant Auditor' }],
  records: [],
};
ok(L.coopScore(coop) === 67 && L.coopScore({}) === null, 'readiness: 2 of 3 functions complete');
ok(L.functionGaps(coop.functions[2], coop).join('|') === 'recovery time (RTO)|alternate site|dependencies|lead position', 'gaps for an empty function');
ok(L.functionGaps({ ...coop.functions[0], lead: 'Treasurer' }, coop).join() === 'successor or delegation for Treasurer', 'lead position without a successor or delegation');
const g = L.coopGaps(coop);
ok(g.some(x => x.gap === 'No vital records listed') && g.filter(x => x.fn === 'Permits').length === 4 && !g.some(x => /alternate site marked/.test(x.gap)), 'plan-wide gaps');
ok(L.byRto(coop.functions).map(f => f.name).join() === '911 dispatch,Payroll,Permits', 'functions sorted by RTO, none last');
ok(L.coopOf({ coop: { functions: [{}] } }).sites.length === 0 && L.coopOf(null).functions.length === 0, 'missing continuity parts default to empty');
ok(L.splitList('a, b\nc,a') .join() === 'a,b,c' && L.csv([['a', 'b"']]) === '"a","b"""', 'lists and CSV');
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
