// After-action and improvement: capabilities, ratings, action states, summary, timeline from the local store, CSV rows.
const L = await import('../js/aarlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

ok(L.CAPABILITIES.length === 32 && new Set(L.CAPABILITIES.map(c => c.name)).size === 32, '32 distinct core capabilities');
ok(L.COMMON.join('|') === 'Planning|Public Information and Warning|Operational Coordination', 'three capabilities common to every mission area');
const by = L.capabilitiesByArea();
ok(Object.values(by).flat().length === 32 && by.Response.length === 12 && by.Recovery.length === 4 && by.Mitigation.length === 4 && by['All mission areas'].length === 3, 'picker groups hold every capability once');
ok(L.CAPABILITIES.find(c => c.name === 'Infrastructure Systems').areas.join() === 'Response,Recovery', 'Infrastructure Systems is Response and Recovery');
ok(Object.keys(L.RATINGS).join('') === 'PSMU' && /some challenges/.test(L.RATINGS.S.label) && /Unable/.test(L.RATINGS.U.label), 'HSEEP ratings P, S, M, U');

const now = Date.parse('2026-12-10T15:00:00');
ok(L.actionState('2026-12-09', 'open', now) === 'overdue' && L.actionState('2026-12-10', 'open', now) === 'soon' && L.actionState('2026-12-24', 'doing', now) === 'soon' && L.actionState('2026-12-25', 'open', now) === 'ok', 'overdue after the due day; due within 14 days is soon');
ok(L.actionState('2026-01-01', 'done', now) === 'done' && L.actionState('2026-01-01', 'dropped', now) === 'dropped' && L.actionState('', 'open', now) === 'nodue', 'done, dropped and no due date');
ok(L.daysUntil('2026-12-13', now) === 3 && L.daysUntil('2026-12-01', now) === -9, 'days until due');

const acts = [
  { title: 'Train shelter staff', status: 'open', due: '2026-11-30', owner: 'Ann', source: 'aar' },
  { title: 'Update annex F', status: 'doing', due: '2026-12-20', owner: 'Ann', source: 'plan' },
  { title: 'Buy radios', status: 'done', due: '2026-10-01', owner: 'Bob', source: 'aar' },
  { title: 'Fix EOC map wall', status: 'open', due: '', owner: '', source: 'meeting' },
];
const s = L.summarizeActions(acts, now);
ok(s.total === 4 && s.open === 2 && s.doing === 1 && s.done === 1 && s.overdue === 1 && s.soon === 1 && s.nodue === 1, 'summary counts by status and state');
ok(s.byOwner.Ann === 2 && s.byOwner['No owner'] === 1 && !s.byOwner.Bob && s.bySource.aar === 2, 'open actions by owner; by source');
ok(L.sortActions(acts, now).map(a => a.title).join('|') === 'Train shelter staff|Update annex F|Fix EOC map wall|Buy radios', 'overdue first, done last');

// a store-like object
const data = {
  incidents: [{ id: 'i1', name: 'Flood 26', type: 'Flood', startedAt: '2026-05-01T10:00:00Z', closedAt: '2026-05-03T18:00:00Z' }],
  log: [
    { incidentId: 'i1', at: '2026-05-01T11:00:00Z', kind: 'action', text: 'Shelter opened at Crandall High', from: 'Ann', fromPosition: 'Mass Care' },
    { incidentId: 'i1', at: '2026-05-01T12:00:00Z', kind: 'decision', text: 'Close FM 148', from: 'Dir' },
    { incidentId: 'i1', at: '2026-05-01T10:30:00Z', kind: 'action', text: 'RR-1 approved', requestId: 'r1', auto: true },
    { incidentId: 'i1', at: '2026-05-01T10:45:00Z', kind: 'action', text: 'Task T1 to Ops', taskId: 't1', auto: true },
    { incidentId: 'i2', at: '2026-05-01T10:45:00Z', kind: 'action', text: 'Other incident' },
    { incidentId: 'i1', at: '2026-05-01T13:00:00Z', kind: 'action', text: 'Deleted', deletedAt: 'x' },
  ],
  messages: [{ incidentId: 'i1', at: '2026-05-01T14:00:00Z', subject: 'Need sandbags', text: 'long body', to: ['Logistics'], from: 'Bob', msgNo: 3 }],
  periods: [{ incidentId: 'i1', n: 1, start: '2026-05-01T10:00:00Z', end: '2026-05-01T22:00:00Z' }],
  reports: [{ incidentId: 'i1', at: '2026-05-01T10:50:00Z', narrative: 'Caller Jane Doe trapped' }],
};
const st = { list: (c, f) => (data[c] || []).filter(r => !r.deletedAt).filter(f || (() => true)), get: (c, id) => (data[c] || []).find(r => r.id === id) || null };
const tl = L.buildTimeline(st, 'i1');
ok(tl.length === 8, `timeline has incident start and close, 4 log entries, 1 message, 1 period (${tl.length})`);
ok(tl.map(t => t.at).join() === [...tl.map(t => t.at)].sort().join(), 'timeline in time order');
ok(tl.find(t => /FM 148/.test(t.text)).src === 'decision' && tl.find(t => /RR-1/.test(t.text)).src === 'request' && tl.find(t => /T1/.test(t.text)).src === 'task', 'decisions, request and task actions tagged');
ok(/Message #3 to Logistics: Need sandbags/.test(tl.find(t => t.src === 'message').text) && !tl.some(t => /long body/.test(t.text)), 'messages by subject, not body');
ok(!tl.some(t => /Jane Doe|Other incident|Deleted/.test(t.text)), 'field reports, other incidents and deleted entries left out');
ok(tl.find(t => /Shelter opened/.test(t.text)).by === 'Ann, Mass Care' && /Operational Period 1 begins/.test(tl.find(t => t.src === 'period').text), 'who and Operational Period');
ok(L.buildTimeline(st, '').length === 0 && L.buildTimeline(st, 'nope').length === 0, 'no incident, no timeline');

const rep = { title: 'Flood AAR', incident_name: 'Flood 26', exercise: false, status: 'draft', timeline: tl, capabilities: [
  { cap: 'Mass Care Services', rating: 'S', obs: [{ kind: 'strength', text: 'Shelter opened in 1 hour' }, { kind: 'area', text: 'Cots arrived late', analysis: 'No pre-staged contract' }] },
  { cap: 'Operational Communications', rating: 'P', obs: [] }] };
const c = L.reportCounts(rep);
ok(c.caps === 2 && c.strengths === 1 && c.areas === 1 && c.timeline === 8, 'report counts');
const rr = L.reportRows(rep);
ok(rr.some(r => r[0] === 'Mass Care Services' && r[2] === 'Area for improvement' && r[4] === 'No pre-staged contract') && rr.some(r => r[0] === 'Operational Communications' && /without challenges/.test(r[1])), 'report rows: observations and a rated capability with none');
const ar = L.actionRows([{ title: 'Pre-stage cots', status: 'open', due: '2026-12-01', owner: 'Ann', source: 'aar', aar_id: 'a1', plan_id: 'p1', exercise: true }], { aars: [{ id: 'a1', title: 'Flood AAR' }], plans: [{ id: 'p1', title: 'Annex C' }], now });
ok(ar[0].length === L.ACTION_HEAD.length && ar[1][2] === 'Overdue' && ar[1][9] === 'Flood AAR' && ar[1][10] === 'Annex C' && ar[1][11] === 'yes', 'action rows with state, report, plan and exercise');
ok(L.csv([['a,b', 'say "hi"'], [1, null]]) === '"a,b","say ""hi"""\r\n1,', 'CSV quoting');

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
