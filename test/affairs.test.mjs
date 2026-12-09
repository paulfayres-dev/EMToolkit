// External Affairs (ESF 15): officials briefed, overdue inquiries, outreach totals, calls by topic and rising, social totals, rumor hand-off, status text, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/eaflib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = new Date(2026, 11, 9, 15, 0).getTime(), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Tornado', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];

// officials
const off = [{ ...base, id: 'j', office: 'county_judge', name: 'Judge A' }, { ...base, id: 'c1', office: 'commissioner', name: 'Comm B' }, { ...base, id: 'r', office: 'state_rep', name: 'Rep C' }, { ...base, id: 'gone', office: 'mayor', name: 'X', deletedAt: at(0) }];
const con = [
  { ...base, id: 'b1', incidentId: 'real', kind: 'briefing', officials: ['j', 'c1'], at: at(-120), status: 'done' },
  { ...base, id: 'b2', incidentId: 'real', kind: 'briefing', officials: ['j'], at: at(-30), status: 'done' },
  { ...base, id: 'i1', incidentId: 'real', kind: 'inquiry', officials: ['r'], at: at(-90), due: at(-10), status: 'open', subject: 'Shelter capacity' },
  { ...base, id: 'i2', incidentId: 'real', kind: 'request', officials: ['r'], at: at(-90), due: at(60), status: 'open' },
  { ...base, id: 'i3', incidentId: 'real', kind: 'inquiry', officials: ['r'], at: at(-90), due: at(-60), status: 'answered' },
  { ...base, id: 'v1', incidentId: 'real', kind: 'visit', officials: ['r'], at: at(120), status: 'scheduled', subject: 'Tour of Main St' },
];
const b = L.briefed(off, con);
ok(b.last.get('j') === at(-30) && b.last.has('c1') && !b.last.has('r'), 'latest briefing for each official; a scheduled visit is not a briefing');
ok(b.notYet.length === 1 && b.notYet[0].id === 'r', 'officials not yet briefed (removed ones left out)');
ok(L.contactOverdue(con[2], t0) && !L.contactOverdue(con[3], t0) && !L.contactOverdue(con[4], t0), 'an open inquiry past its due time is overdue; answered is not');

// outreach
const out = [{ ...base, id: 'o1', status: 'done', doors: 120, contacts: 70, flyers: 150, languages: ['es'], followups: 5, followupsDone: 2 }, { ...base, id: 'o2', status: 'out', attendance: 85, languages: ['es', 'vi'] }, { ...base, id: 'o3', status: 'cancelled', doors: 999 }];
const ot = L.outreachTotals(out);
ok(ot.n === 2 && ot.out === 1 && ot.doors === 120 && ot.contacts === 70 && ot.attendance === 85 && ot.follow === 3 && ot.langs.es === 2 && ot.langs.vi === 1, 'outreach totals: cancelled left out, follow-ups owed 3, languages counted');
ok(L.followOpen({ followups: 2, followupsDone: 5 }) === 0, 'follow-ups owed never negative');

// calls
const C = (topic, m, x = {}) => ({ ...base, id: `${topic}${m}${Math.random()}`, incidentId: 'real', topic, at: at(m), n: 1, ...x });
const calls = [...Array(8)].map((_, i) => C('shelter', -5 - i)).concat([C('shelter', -70), C('shelter', -80), C('debris', -10), C('debris', -20), ...[...Array(6)].map((_, i) => C('power', -10 - i)), ...[...Array(5)].map((_, i) => C('power', -65 - i)), C('roads', -60 * 30), C('aid', -3, { deletedAt: at(0) })]);
const by = L.callsBy(calls, { hours: 24, now: t0 });
ok(by[0][0] === 'power' && by[0][1] === 11 && by.find(x => x[0] === 'shelter')[1] === 10 && !by.find(x => x[0] === 'roads') && !by.find(x => x[0] === 'aid'), 'calls by topic in 24 hours, older and removed left out');
const rs = L.rising(calls, { now: t0 });
ok(rs.length === 1 && rs[0].topic === 'shelter' && rs[0].n === 8 && rs[0].before === 2, 'rising: shelter 8 against 2 the hour before; power 6 against 5 is not rising; debris under 5');

// social
const P = [{ ...base, id: 's1', at: at(-10), platform: 'facebook', topic: 'shelter', sentiment: 'neg', reach2: 'wide', misinfo: true, text: 'The shelter is turning people away', where: 'Crandall Forum' }, { ...base, id: 's2', at: at(-20), topic: 'shelter', sentiment: 'pos' }, { ...base, id: 's3', at: at(-30), topic: 'power', sentiment: 'neg', misinfo: true, rumorId: 'r1' }, { ...base, id: 's4', at: at(-15), own: true, reach: 4200 }, { ...base, id: 's5', at: at(-60 * 30), sentiment: 'neg' }];
const st = L.socialTotals(P, { now: t0 });
ok(st.n === 3 && st.sentiment.neg === 2 && st.sentiment.pos === 1 && st.mis === 2 && st.own === 1 && st.reach === 4200 && st.topics[0][0] === 'shelter', 'social totals for 24 hours, county posts apart');
ok(L.misUnsent(P[0]) && !L.misUnsent(P[2]) && !L.misUnsent(P[3]), 'misinformation not yet sent');
const r = L.rumorFrom(P[0]);
ok(r.heard === P[0].text && r.source === 'Facebook, Crandall Forum' && r.spread === 'high' && r.status === 'open', 'rumor control record from a post: wide reach is widespread');

// status
const txt = L.statusText({ incident: incidents[0], officials: off, contacts: con, outreach: out, calls, faqs: [{ ...base, q: 'When is debris pickup?', status: 'open' }], posts: P, now: t0 });
ok(/2 briefed, 1 not yet \(Rep C\)/.test(txt) && /2 inquiries or requests waiting on us, 1 PAST DUE/.test(txt) && /Visits scheduled: Tour of Main St/.test(txt), 'status: officials');
ok(/120 doors, 70 people reached, 85 at meetings, 150 flyers; 3 follow-ups owed/.test(txt) && /23 calls/.test(txt) && /Rising: shelters and housing/.test(txt) && /When is debris pickup\?/.test(txt) && /1 not yet sent to rumor control/.test(txt) && !/—/.test(txt), 'status: community, line, social; no em dashes');

// dashboard
const data = { incidents, eacontacts: [...con, { ...con[2], id: 'xi', incidentId: 'ex', exercise: true }], easocial: P.map(p => ({ ...p, incidentId: 'real' })), eacalls: calls, eaoutreach: out.map(o => ({ ...o, incidentId: 'real' })) };
const items = opsItems(data, { ops: viewFor(15).ops, now: t0 });
ok(items.filter(i => i.kind === 'eainq').length === 2 && items.find(i => i.kind === 'eainq' && !i.exercise).title.includes('Shelter capacity') && items.some(i => i.kind === 'eainq' && i.exercise), 'past-due inquiries, the drill marked exercise');
ok(items.filter(i => i.kind === 'eamis').length === 1 && items.find(i => i.kind === 'eamis').level === 3, 'unsent misinformation with wide reach is level 3');
ok(items.some(i => i.kind === 'eacalls' && /Shelters and housing/.test(i.title)) && items.some(i => i.kind === 'eafollow' && /3 community follow-ups/.test(i.title)), 'calls rising and follow-ups owed');

console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
