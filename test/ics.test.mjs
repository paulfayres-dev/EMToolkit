// ICS form generation from the incident record: node test/ics.test.mjs
import { entryText,  buildContext, formStatus, renderForm, packet, activityPeople, activityFor, reportTotals } from '../js/icsforms.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const T0 = Date.parse('2026-05-20T07:00:00');
const iso = (h) => new Date(T0 + h * 3600000).toISOString();
const inc = { id: 'i1', name: 'Kaufman tornado', number: 'TX-KAU-0520', type: 'Tornado', county: 'Kaufman', state: 'TX', startedAt: iso(0), exercise: true };
const p1 = { id: 'p1', n: 1, start: iso(0), end: iso(12), objectives: ['Primary search of all damaged homes by 1800', 'Restore access on SH 175'], emphasis: 'Accountability', safetyMessage: 'Treat lines as energized', medical: 'Parkland via EMS', evacuated: 40 };
const roster = [
  { id: 'r1', kind: 'person', name: 'Pat Lee', position: 'Incident Commander', agency: 'Crandall FD', checkIn: iso(0.1), contact: '555-0100' },
  { id: 'r2', kind: 'person', name: 'Sam Ortiz', position: 'Radio Operator', agency: 'ARES', callSign: 'KD5ABC', checkIn: iso(0.5) },
  { id: 'r3', kind: 'resource', name: 'Medic 2', type: 'Ambulance ALS', leader: 'Pat Lee', personnel: 2, checkIn: iso(1) },
  { id: 'r4', kind: 'person', name: 'Late Person', position: 'Safety Officer', checkIn: iso(13) },
];
const log = [
  { id: 'l1', kind: 'decision', from: 'Pat Lee', text: 'Open high school as shelter', at: iso(1), key: true },
  { id: 'l2', kind: 'message', from: 'Pat Lee', to: 'Sam Ortiz', subject: 'Net', text: 'Start a resource net', at: iso(2), msgNo: 1, reply: 'Net open on VTAC11', replyBy: 'Sam Ortiz', replyAt: iso(2.1) },
  { id: 'l3', kind: 'radio', from: 'Sam Ortiz', fromCall: 'KD5ABC', toCall: 'NET', channel: 'VTAC11', text: 'Medic 2 on scene', at: iso(3), msgNo: 2 },
  { id: 'l4', kind: 'update', from: 'Sam Ortiz', text: 'Wrong address given', at: iso(4), struck: true, strikeReason: 'duplicate' },
  { id: 'l5', kind: 'update', from: 'Pat Lee', text: 'Next period item', at: iso(14) },
  { id: 'l6', kind: 'update', from: 'Pat Lee', text: 'deleted', at: iso(5), deletedAt: iso(6) },
];
const reports = [
  { id: 'f1', seq: 1, type: 'structure', damage: 'major', trapped: 2, lat: 32.6, lon: -96.45, observedAt: iso(0.5), status: 'unverified', enteredBy: 'Sam Ortiz', source: 'ham', needsResponse: true },
  { id: 'f2', seq: 2, type: 'structure', damage: 'destroyed', lat: 32.61, lon: -96.44, observedAt: iso(1), status: 'confirmed', enteredBy: 'Pat Lee', source: 'fire' },
  { id: 'f3', seq: 3, type: 'trees', lat: 32.61, lon: -96.44, observedAt: iso(1), status: 'duplicate' },
];
const facilities = [{ cat: 'hospital', name: 'Near Hospital', lat: 32.65, lon: -96.45, addr: '1 Main' }, { cat: 'hospital', name: 'Far Hospital', lat: 35, lon: -96 }, { cat: 'school', name: 'School', lat: 32.6, lon: -96.45 }];
const chans = [{ id: 'c1', name: 'VTAC11', rx: '151.1375', function: 'Tactical' }];
const assignments = [
  { id: 'a1', n: 1, work: 'Search collapsed home', location: '12 Oak St', division: 'Div A', needs: ['f1'], resources: ['r3'], supervisor: 'Pat Lee', channel: 'VTAC11', instructions: 'Watch for gas', status: 'onscene', at: iso(1.5), statusAt: iso(2) },
  { id: 'a2', n: 2, work: 'Old job', status: 'complete', at: iso(0.2), closedAt: iso(0.3) },
  { id: 'a3', n: 3, work: 'Next period job', status: 'assigned', at: iso(14) },
];
const c = buildContext({ incident: inc, period: p1, from: Date.parse(p1.start), to: Date.parse(p1.end), roster, log, assignments, channels: chans, reports, facilities, preparer: { name: 'Sam Ortiz', position: 'Radio Operator', callSign: 'KD5ABC' } });

ok(c.entries.length === 4, `period has 4 live entries (got ${c.entries.length}); later and deleted ones excluded`);
ok(c.roster.length === 3, 'roster excludes someone who checked in after the period');
ok(c.hospitals.length === 1 && c.hospitals[0].f.name === 'Near Hospital', 'only nearby hospitals for ICS 206');
const T = reportTotals(c.allReports);
ok(T.damaged === 1 && T.destroyed === 1 && T.trapped === 2, 'duplicate report excluded from totals');
const ppl = activityPeople(c).map(p => p.name).sort();
ok(ppl.join() === 'Pat Lee,Sam Ortiz', `214 people: ${ppl}`);
const sam = activityFor(c, roster[1]).map(i => i.s);
ok(sam.some(s => /Logged field report #1/.test(s)) && sam.some(s => /<s>Wrong address/.test(s)) && sam.some(s => /Radio #2/.test(s)) && sam.some(s => /Checked in as Radio Operator/.test(s)), '214 for Sam has report, struck entry, radio and check-in');
const h202 = renderForm('202', c);
ok(h202.includes('Primary search of all damaged homes') && h202.includes('INCIDENT OBJECTIVES (ICS 202)') && h202.includes('EXERCISE'), '202 has objectives, title, exercise banner');
ok(/☒ ICS 205/.test(h202) && /☒ ICS 208/.test(h202), '202 IAP checklist ticks forms that have content');
const h203 = renderForm('203', c);
ok(/IC \(field\)[^<]*<\/td><td>Pat Lee/.test(h203), '203 lists the field IC');
const org = [
  { id: 'o1', position: 'EOC Director', name: 'Dana Cruz' }, { id: 'o2', position: 'Emergency Management Director', name: 'Judge Allen' },
  { id: 'o3', position: 'Agency Representative', name: 'Lee Park', agency: 'American Red Cross', esf: 'ESF 6 Mass Care, Housing and Human Services' },
  { id: 'o4', position: 'Planning Section Chief', name: 'Sam Ortiz' }, { id: 'o5', position: 'Incident Commander', name: 'Chief Ray', agency: 'Crandall FD, tornado scene' },
];
const co = buildContext({ incident: inc, period: p1, from: Date.parse(p1.start), to: Date.parse(p1.end), roster, org, log });
const h203o = renderForm('203', co), h207 = renderForm('207', co);
ok(/EOC Director<\/td><td>Dana Cruz/.test(h203o) && h203o.includes('American Red Cross · ESF 6') && /Chief Ray/.test(h203o), '203 from the EOC organization');
ok(h207.includes('INCIDENT ORGANIZATION CHART (ICS 207)') && h207.includes('Judge Allen') && h207.includes('Sam Ortiz') && h207.includes('Crandall FD, tornado scene') && !h207.includes('Intelligence/Investigations Section'), '207 chart, intel section hidden until staffed');
ok(co.ic.name === 'Dana Cruz', 'EOC Director approves forms');
ok(renderForm('205', c).includes('151.1375'), '205 lists channel');
ok(renderForm('205A', c).includes('Call sign KD5ABC'), '205A has call sign');
const h206 = renderForm('206', c);
ok(h206.includes('Near Hospital') && h206.includes('Medic 2') && h206.includes('Parkland'), '206 hospitals, ambulance, procedures');
const h209 = renderForm('209', c);
ok(h209.includes('TX-KAU-0520') && h209.includes('Open high school as shelter') && />40</.test(h209), '209 has number, significant event, evacuated');
ok(renderForm('211', c).includes('Ambulance ALS'), '211 lists resource');
const h213 = renderForm('213', c);
ok(h213.includes('Start a resource net') && h213.includes('Net open on VTAC11'), '213 has message and reply');
const h309 = renderForm('309', c);
ok(h309.includes('Medic 2 on scene') && h309.includes('VTAC11') && !h309.includes('Start a resource net'), '309 has radio traffic only');
ok(renderForm('201', c).includes('<svg'), '201 includes report sketch');
const h204 = renderForm('204', c);
ok(h204.includes('ASSIGNMENT LIST (ICS 204)') && h204.includes('Div A') && h204.includes('Search collapsed home') && h204.includes('Medic 2') && h204.includes('#1') && h204.includes('Watch for gas') && h204.includes('151.1375'), '204 has division, work, resource, report, instructions, channel');
ok(c.assignments.length === 2 && !h204.includes('Next period job'), '204 cuts assignments to the period');
const dms = [
  { id: 'm1', threadId: 'm1', from: 'Pat Lee', to: ['Sam Ortiz'], subject: 'Generator', text: 'Need a generator at the shelter', at: iso(5) },
  { id: 'm2', threadId: 'm1', from: 'Sam Ortiz', to: ['Pat Lee'], subject: 'Re: Generator', text: 'On order, ETA 1600', at: iso(5.5) },
  { id: 'm3', threadId: 'm1', from: 'Pat Lee', to: ['Sam Ortiz'], text: 'Thanks', at: iso(6) },
];
const cm = buildContext({ incident: inc, period: p1, from: Date.parse(p1.start), to: Date.parse(p1.end), roster, log, messages: dms });
ok(cm.msg213.length === 3 && cm.msg213.filter(x => x.digital).length === 2, 'thread of 3 makes 2 forms plus the manual one');
const pair = cm.msg213.find(x => x.id === 'm1');
ok(pair.reply === 'On order, ETA 1600' && pair.replyBy === 'Sam Ortiz', 'reply pairs with message');
const h213d = renderForm('213', cm, { id: 'm1' });
ok(h213d.includes('Need a generator') && h213d.includes('On order, ETA 1600') && h213d.includes('Sent and answered in EM Toolkit Messages') && (h213d.match(/class="page"/g) || []).length === 2, '213 for a thread');
ok(activityFor(cm, { name: 'Sam Ortiz' }).some(i => /Message to Pat Lee/.test(i.s)), 'sent messages on the 214');
const act = { id: 'x1', kind: 'activity', mode: 'call', with: 'TxDOT', text: 'FM 148 closed', from: 'Pat Lee', at: iso(7) };
ok(entryText(act) === 'Phone call with TxDOT: FM 148 closed', 'activity entry text');
const day = buildContext({ incident: { name: 'County daily operations' }, period: null, from: T0, to: T0 + 864e5, log: [act] });
ok(renderForm('214', day, { person: 'Pat Lee' }).includes('Phone call with TxDOT'), 'day-to-day 214');
const st = formStatus(c);
ok(st['204'].state === 'ok', '204 status');
ok(st['202'].state === 'ok' && st['309'].state === 'ok' && st['214'].text.startsWith('2 people'), 'status lines');
const pk = packet(['202', '203', '205', '205A', '206', '208'], c);
ok((pk.match(/class="page"/g) || []).length === 6 && pk.startsWith('<!doctype html>'), 'IAP packet has six pages');
for (const id of ['201', '202', '203', '204', '207', '205', '205A', '206', '208', '209', '211', '213', '214', '309']) {
  const empty = buildContext({ incident: { name: 'Empty', startedAt: iso(0) }, period: {}, from: T0, to: T0 + 3600000 });
  let okk = true; try { renderForm(id, empty); } catch (e) { okk = false; console.log(e); }
  ok(okk, `ICS ${id} renders with an empty record`);
}
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
