// Joint Information Center (ESF 15): approvals tied to versions, exercise wrapping, media deadlines, rumors, briefings.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const J = await import('../js/jiclib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };

let m = { ...base, id: 'm1', incidentId: 'real', title: 'Shelter open', kind: 'release', body: 'A shelter is open.', bodyEs: '', status: 'draft', versions: [{ v: 1, body: 'A shelter is open.' }] };
ok(!J.canDeliver(m), 'a draft cannot be delivered');
m = { ...m, status: 'review' };
m = { ...m, ...J.decide(m, { decision: 'approve', by: 'Judge Smith', title: 'County Judge' }, at(5)) };
ok(m.status === 'approved' && J.canDeliver(m) && J.standingApproval(m).by === 'Judge Smith', 'an approval lets the message be delivered');
const e = J.editMessage(m, { title: m.title, kind: m.kind, audience: '', body: 'A shelter is open at the high school.' }, 'PIO', at(9));
ok(e.reset && e.fields.status === 'draft' && e.fields.versions.length === 2, 'changing approved words makes a new version and sends it back to draft');
const m2 = { ...m, ...e.fields, status: 'approved' };
ok(!J.canDeliver(m2), 'the old approval does not stand for the new words even if the status is forced');
const e2 = J.editMessage(m, { title: 'New title', kind: m.kind, audience: '', body: m.body }, 'PIO', at(9));
ok(!e2.reset && !e2.changed, 'a title-only change keeps the approval');
const r = J.decide({ ...m2, status: 'review' }, { decision: 'return', by: 'Mayor', comment: 'Add the address' }, at(12));
ok(r.status === 'returned' && r.approvals.at(-1).v === 2, 'a return is recorded against the current version');

const x = J.outText('Shelter open.', true);
ok(x.startsWith(J.EX_LINE) && x.endsWith(J.EX_LINE), 'exercise text starts and ends with the exercise line');
ok(J.outText(x, true) === x, 'wrapping twice does not double the lines');
ok(J.outText('Shelter open.', false) === 'Shelter open.', 'real text is not wrapped');
ok(J.charCheck('social', 'x'.repeat(281)).over && !J.charCheck('release', 'x'.repeat(5000)).over, 'character limits follow the kind');
ok(J.charCheck('alert', 'x'.repeat(100)).legacyOver, 'alerts over 90 characters are flagged for older phones');

const q = { ...base, id: 'q1', incidentId: 'real', outlet: 'WFAA', question: 'How many homes?', status: 'new', deadline: at(30) };
ok(!J.overdue(q, t0) && J.overdue(q, t0 + 31 * 60000), 'a media inquiry turns overdue after its deadline');
ok(!J.overdue({ ...q, status: 'answered' }, t0 + 99 * 60000), 'an answered inquiry is never overdue');
ok(J.minsLeft(q, t0) === 30, 'minutes left counts down');

const ru = { ...base, id: 'r1', incidentId: 'real', heard: 'the dam failed.', facts: 'the dam is intact and inspected', spread: 'high', status: 'verified' };
const d = J.rumorDraft(ru);
ok(d.body.includes('the dam failed') && d.body.includes('The facts: the dam is intact') && !d.body.includes('—'), 'a rumor response is drafted from the verified facts, with no em dashes');

const bs = [{ ...base, id: 'b1', at: at(60), status: 'scheduled', kind: 'press' }, { ...base, id: 'b2', at: at(20), status: 'cancelled' }, { ...base, id: 'b3', at: at(120), status: 'scheduled' }];
ok(J.nextBriefing(bs, t0)?.id === 'b1', 'the next briefing skips cancelled ones');

const incidents = [{ ...base, id: 'real', name: 'Flood', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];
const data = { incidents, jicmsgs: [{ ...m, status: 'review' }, { ...base, id: 'm9', incidentId: 'ex', exercise: true, title: 'Drill msg', status: 'review' }], jicmedia: [q], jicrumors: [ru] };
const items = opsItems(data, { ops: viewFor(15).ops, now: t0 + 40 * 60000 });
ok(items.filter(i => i.kind === 'jicreview').length === 2, 'messages awaiting the Policy Group show in the ESF 15 view');
ok(items.find(i => i.title.includes('Drill msg'))?.exercise === true, 'an exercise message is marked exercise');
ok(items.some(i => i.kind === 'jicmedia') && items.some(i => i.kind === 'jicrumor' && i.level === 3), 'overdue media and widespread rumors show');
const st = J.statusText({ incident: incidents[0], msgs: data.jicmsgs.slice(0, 1), media: [q], rumors: [ru], briefings: bs, now: t0 });
ok(st.includes('awaiting the Policy Group') && st.includes('Next: Press conference') && !st.includes('—'), 'the status text reads plainly');

console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
