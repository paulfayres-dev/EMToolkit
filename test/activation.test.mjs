// Activations (EOC, Policy Group, JIC, MAC) for an incident, and the grouped header menu.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const store = await import('../js/store.js');
const A = await import('../js/activation.js');
const E = await import('../js/eocstatus.js');
const N = await import('../js/nav.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

// elapsed and duration
ok(A.duration(0) === '0 min' && A.duration(42 * 60000) === '42 min' && A.duration((3 * 60 + 12) * 60000) === '3 h 12 min' && A.duration((14 * 60 + 20) * 60000) === '14 h 20 min' && A.duration((52 * 60 + 5) * 60000) === '2 d 4 h', 'durations read 42 min, 3 h 12 min, 2 d 4 h');
ok(A.elapsed({ activatedAt: '2026-12-10T10:00:00Z' }, Date.parse('2026-12-10T13:12:30Z')) === '3 h 12 min' && A.elapsed({ activatedAt: '2026-12-10T10:00:00Z', deactivatedAt: '2026-12-11T00:20:00Z' }, Date.parse('2026-12-20T00:00:00Z')) === '14 h 20 min', 'elapsed runs to now, or to deactivation');

// a new incident from the Office home
store.saveSettings({ operator: 'Ann Lee' });
const inc = A.createIncident({ name: 'River Flood', type: 'Flood', location: 'Low water crossings, north county', ic: 'Chief Ruiz', by: 'Ann Lee' });
ok(inc.status === 'active' && inc.phase === 'response' && inc.nextSeq === 1 && inc.nextMsg === 1 && inc.type === 'Flood' && inc.ic === 'Chief Ruiz' && inc.icTyped && !inc.exercise && inc.id && inc.createdAt && inc.agencyId === null && inc.deletedAt === null, 'incident has the Incident Log record shape, status active, typed IC');
ok(store.settings().lastIncident === inc.id, 'new incident becomes the current one');
ok(store.list('periods', p => p.incidentId === inc.id && p.n === 1).length === 1, 'first Operational Period is set up');
ok(store.list('log', x => x.incidentId === inc.id && /Incident created: River Flood \(Flood\)/.test(x.text) && /Chief Ruiz \(typed\)/.test(x.text)).length === 1, 'log has "Incident created"');

// activate the EOC
const eoc = A.activate({ incidentId: inc.id, kind: 'eoc', level: 'escalated', location: 'County EOC, 100 N Washington', reason: 'River above flood stage', authority: 'County Judge', by: 'Ann Lee' });
ok(eoc.kind === 'eoc' && eoc.level === 'escalated' && eoc.activatedBy === 'Ann Lee' && eoc.activatedByVerified === false && eoc.exercise === false && eoc.checklist.length >= 5 && eoc.checklist.every(c => !c.done) && eoc.notified.length === 0, 'EOC activation record: level, typed name not verified, checklist');
ok(['id', 'agencyId', 'createdAt', 'updatedAt', 'deletedAt', 'exercise'].every(k => k in eoc), 'record carries the platform fields');
const lg = store.list('log', x => x.incidentId === inc.id && x.activationId === eoc.id);
ok(lg.length === 1 && lg[0].kind === 'decision' && lg[0].key === true && lg[0].auto === true && lg[0].esf === 5 && lg[0].from === 'Ann Lee'
  && lg[0].text === 'EOC activated at Level II Escalated Response by Ann Lee (typed) at County EOC, 100 N Washington. Authorized by County Judge. Reason: River above flood stage', 'key decision on the incident log, same shape as EOC status entries');
ok(E.current().level === 'escalated' && E.current().by === 'Ann Lee', 'real EOC status set to Level II');
ok(store.list('log', x => x.incidentId === inc.id && /EOC status/.test(x.text)).length === 0, 'no duplicate EOC status entry on this incident');
ok(throws(() => A.activate({ incidentId: inc.id, kind: 'eoc', level: 'increased', by: 'Bo' }), /already active/), 'a second EOC activation on the same incident is refused');
ok(throws(() => A.activate({ incidentId: inc.id, kind: 'jic', by: '' }), /name/), 'a name is required');
ok(throws(() => A.activate({ incidentId: inc.id, kind: 'eoc', level: 'normal', by: 'Bo' })) , 'Level IV is not an activation');

// level change
const up = A.setLevel(eoc.id, 'emergency', 'Bo Diaz');
ok(up.level === 'emergency' && up.levelChanges.length === 1 && up.levelChanges[0].from === 'escalated' && up.levelChanges[0].to === 'emergency' && up.levelChanges[0].by === 'Bo Diaz', 'level change kept in levelChanges');
ok(E.current().level === 'emergency', 'EOC status follows the level');
ok(store.list('log', x => x.activationId === eoc.id && /EOC level changed to Level I Emergency Conditions \(was Level II Escalated Response\) by Bo Diaz \(typed\)/.test(x.text)).length === 1, 'level change logged');

// Policy Group and JIC, checklist, notify, summary
const pg = A.activate({ incidentId: inc.id, kind: 'policy', location: 'Commissioners Court room', by: 'Ann Lee' });
const jic = A.activate({ incidentId: inc.id, kind: 'jic', location: 'County EOC media room', by: 'Ann Lee' });
ok(pg.level === '' && /Policy Group convened by Ann Lee \(typed\)/.test(store.list('log', x => x.activationId === pg.id)[0].text), 'Policy Group convened and logged');
ok(A.summary(inc.id) === 'EOC I · Policy · JIC', 'summary chip text');
const c1 = A.checkItem(eoc.id, 'c1', true, 'Bo Diaz').checklist[0];
ok(c1.done && c1.by === 'Bo Diaz' && c1.at, 'checklist item records who and when');
ok(A.addCheckItem(eoc.id, 'Open the shelter hotline desk').checklist.length === eoc.checklist.length + 1, 'checklist items can be added');
const n = A.notify(jic.id, { to: ['Public Information Officer', 'Dana Cho'], from: 'Ann Lee' });
const m = store.get('messages', n.message.id);
ok(m && m.incidentId === inc.id && m.recipients.some(r => r.k === 'position' && r.v === 'Public Information Officer') && m.recipients.some(r => r.k === 'person' && r.v === 'Dana Cho') && /Joint Information Center activated/.test(m.subject), 'in-app message sent through messaging.js to a seat and a person');
ok(store.get('activations', jic.id).notified.length === 1 && store.get('activations', jic.id).notified[0].kind === 'message' && n.note === A.NOTIFY_NOTE && /has not set up/.test(n.note), 'notification recorded; note says texts and calls were not sent');
const href = A.calloutHref(jic, inc);
ok(href.startsWith('readiness.html?callout=new&') && new URLSearchParams(href.split('?')[1]).get('incident') === inc.id && !/exercise=1/.test(href), 'callout link opens a prefilled Readiness callout');
A.recordCallout(jic.id, href);
ok(store.get('activations', jic.id).notified[1].kind === 'callout', 'opening the callout is recorded');

// deactivate
const t0 = Date.parse(store.get('activations', jic.id).activatedAt);
const d = A.deactivate(jic.id, { by: 'Ann Lee', note: 'Holding statements handed to the PIO.', at: t0 + (14 * 60 + 20) * 60000 });
ok(d.deactivatedAt && d.deactivatedBy === 'Ann Lee' && A.activeOf(inc.id, 'jic') === null, 'JIC deactivated');
ok(store.list('log', x => x.activationId === jic.id && x.text === 'Joint Information Center deactivated after 14 h 20 min by Ann Lee (typed). Holding statements handed to the PIO.').length === 1, 'deactivation logged with duration');
ok(throws(() => A.deactivate(jic.id, { by: 'Ann Lee' }), /Already/), 'cannot deactivate twice');
const jic2 = A.activate({ incidentId: inc.id, kind: 'jic', by: 'Ann Lee' });
ok(jic2 && A.history(inc.id).filter(a => a.kind === 'jic').length === 2, 'a kind can be activated again after it ends; history keeps both');

// exercise isolation
const ex = A.createIncident({ name: 'Tabletop Hazmat', type: 'Hazmat', exercise: true, by: 'Eve' });
const exe = A.activate({ incidentId: ex.id, kind: 'eoc', level: 'increased', by: 'Eve' });
ok(exe.exercise === true && E.current().level === 'emergency' && E.exerciseStatus()?.level === 'increased', 'exercise EOC activation sets the exercise status, never the real one');
ok(store.list('log', x => x.incidentId === ex.id && x.activationId === exe.id)[0].text.startsWith('EXERCISE: EOC activated at Level III Increased Readiness'), 'exercise log entry marked EXERCISE');
ok(store.list('log', x => x.incidentId === inc.id && /EXERCISE/.test(x.text)).length === 0, 'exercise entries never land on the real incident');
A.deactivate(exe.id, { by: 'Eve' });
ok(E.exerciseStatus() === null && E.current().level === 'emergency', 'ending the exercise activation resets only the exercise status');

// a real EOC on a second incident keeps the status up when the first stands down
const inc2 = A.createIncident({ name: 'Grass Fire', type: 'Wildland fire', by: 'Ann Lee' });
const eoc2 = A.activate({ incidentId: inc2.id, kind: 'eoc', level: 'increased', by: 'Ann Lee' });
A.deactivate(eoc.id, { by: 'Ann Lee' });
ok(E.current().level === 'increased', 'EOC status stays up while another real EOC activation is open');
A.deactivate(eoc2.id, { by: 'Ann Lee' });
ok(E.current().level === 'normal', 'EOC status back to Level IV Normal Conditions when the last EOC activation ends');

// CSV
const csv = A.activationCsv(A.history(inc.id));
const lines = csv.split('\n');
ok(lines.length === 1 + A.history(inc.id).length && /Activated by \(typed, not verified\)/.test(lines[0]) && /"River Flood"/.test(csv) && /"Level I: Emergency Conditions"/.test(csv) && /14 h 20 min/.test(csv), 'CSV has a row per activation, durations, typed names marked');
const exCsv = A.activationCsv(A.history(ex.id));
ok(/"EXERCISE"/.test(exCsv), 'exercise rows marked in CSV');

// menu groups
const MODS = [{ id: 'home', label: 'Office', href: './', icon: 'h' }, { id: 'incident', label: 'Incident', href: 'incident.html', icon: 'i', incident: true }, { id: 'ops', label: 'Incident Log', href: 'ops.html', icon: 'o', incident: true },
  { id: 'daily', label: 'Daily Operations', href: 'daily.html', icon: 'd' }, { id: 'sitrep', label: 'Situation Report', href: 'sitrep.html', icon: 's', incident: true }, { id: 'policy', label: 'Policy Room', href: 'policy.html', icon: 'p', incident: true },
  { id: 'jic', label: 'Joint Information Center', href: 'jic.html', icon: 'j', incident: true }, { id: 'partner', label: 'Partner View', href: 'partner.html', icon: 'pv' }];
let g = N.menuGroups({ modules: MODS });
ok(g.map(x => x.id).join() === 'office,all' && g[0].items[0].label === 'Office home' && g[1].collapsed && !g[1].items.some(i => i.id === 'eocview'), 'no incident: Office and All tools only');
const fake = { id: 'I1', name: 'Flood', status: 'active' };
g = N.menuGroups({ incident: fake, activations: [], modules: MODS });
ok(g.map(x => x.id).join() === 'office,incident,all' && g[1].label === 'Incident: Flood' && g[1].items[0].id === 'incident' && g[1].items[0].href === 'incident.html?incident=I1', 'incident group, Incident page first, links carry the incident');
g = N.menuGroups({ incident: fake, activations: [{ kind: 'eoc', incidentId: 'I1' }, { kind: 'jic', incidentId: 'I1' }], modules: MODS });
const eg = g.find(x => x.id === 'eoc');
ok(g.map(x => x.id).join() === 'office,incident,eoc,jic,all' && eg.items.some(i => i.href === 'index.html?view=eoc&incident=I1') && !eg.items.some(i => i.id === 'policy'), 'EOC and JIC groups when active; Policy Room only with the Policy Group');
g = N.menuGroups({ incident: fake, activations: [{ kind: 'eoc', incidentId: 'I1' }, { kind: 'policy', incidentId: 'I1' }, { kind: 'mac', incidentId: 'I1' }, { kind: 'jic', incidentId: 'I1', deactivatedAt: 'x' }], modules: MODS });
ok(g.find(x => x.id === 'eoc').items.some(i => i.id === 'policy') && g.some(x => x.id === 'mac') && !g.some(x => x.id === 'jic'), 'Policy Room with the Policy Group; MAC group; ended JIC hidden');
ok(N.menuGroups({ incident: { ...fake, status: 'closed' }, activations: [{ kind: 'eoc', incidentId: 'I1' }], modules: MODS }).map(x => x.id).join() === 'office,all', 'closed incident: no incident groups');
const hits = N.searchItems(N.menuGroups({ incident: fake, modules: MODS }), 'sit');
ok(hits[0].id === 'sitrep' && hits[0].href === 'sitrep.html?incident=I1' && !hits.some(h => h.id === 'ops'), 'search finds pages; incident links win');
ok(N.searchItems(g, 'log')[0].id === 'ops' && N.searchItems(g, '').length === 0 && N.searchItems(g, 'zzz').length === 0, 'search: words anywhere in the label; empty finds nothing');

ok(!/—/.test(JSON.stringify([...mem.values()]) + JSON.stringify(A.KINDS) + JSON.stringify(A.CHECKLISTS) + A.NOTIFY_NOTE), 'no em dashes');
ok(!/\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/.test(JSON.stringify(A.CHECKLISTS) + JSON.stringify(A.KINDS)), 'no phone numbers in the checklists');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
