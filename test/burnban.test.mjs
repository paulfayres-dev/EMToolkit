// Burn ban watch: meeting days, Open Meetings Act posting deadlines (three
// business days, counted conservatively), the agenda request lead, the KBDI
// daily file and its signed change, trend and projection, each
// recommendation branch, the rain caveat, the honest "not checked" line, and
// the order template (90-day limit, basis wording). All numbers are made up.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/burnbanlib.js');
const D = await import('../js/decllib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const at = (s) => new Date(s);  // local time
const ymdhm = (d) => `${L.ymd(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// ── meetings and deadlines ──────────────────────────────────────────────
const court = { id: 'c1', name: 'Commissioners Court', kind: 'court', days: [2], time: '09:00' };
const m = L.nextMeetings(court, at('2027-01-04T08:00'), 3);
ok(m.map(ymdhm).join(',') === '2027-01-05 09:00,2027-01-12 09:00,2027-01-19 09:00', 'weekly Tuesday 9:00 AM: next three meetings');
ok(L.nextMeetings(court, at('2027-01-05T09:30'), 1).map(L.ymd)[0] === '2027-01-12', 'a meeting that has started is not "next"');
ok(ymdhm(L.postingDeadline(at('2027-01-12T09:00'))) === '2027-01-06 17:00', 'Tuesday 9 AM meeting: post by close of business the Wednesday before');
ok(ymdhm(L.postingDeadline(at('2027-01-14T09:00'))) === '2027-01-08 17:00', 'Thursday meeting: post by close of business the Friday before');
ok(ymdhm(L.postingDeadline(at('2027-01-19T09:00'), ['2027-01-18'])) === '2027-01-12 17:00', 'Monday holiday: the Tuesday deadline moves a day earlier (to the Tuesday before)');
ok(ymdhm(L.postingDeadline(at('2027-01-19T09:00'))) === '2027-01-13 17:00', 'same meeting without the holiday: the Wednesday before');
ok(ymdhm(L.postingDeadline(at('2027-01-12T09:00'), ['2027-01-06'])) === '2027-01-05 17:00', 'posting day itself closed: the business day before it');
ok(ymdhm(L.agendaRequestDeadline(at('2027-01-12T09:00'), court)) === '2027-01-04 17:00', 'agenda request lead 2 business days: Monday before the Wednesday posting');
ok(ymdhm(L.agendaRequestDeadline(at('2027-01-12T09:00'), { ...court, leadDays: 0 })) === '2027-01-06 17:00', 'lead 0: the request deadline is the posting deadline');
const firstThird = { ...court, weeks: [1, 3] };
ok(L.nextMeetings(firstThird, at('2027-02-01T00:00'), 3).map(L.ymd).join(',') === '2027-02-02,2027-02-16,2027-03-02', '1st and 3rd Tuesdays');
ok(L.nextMeetings(court, at('2027-02-01T00:00'), 3).map(L.ymd).join(',') === '2027-02-02,2027-02-09,2027-02-16', 'weekly differs from 1st and 3rd');
ok(L.scheduleText(firstThird) === '1st and 3rd Tuesday at 9:00 AM' && L.scheduleText(court) === 'Tuesdays at 9:00 AM', 'schedule text');
ok(L.bodyOf({}).days.join() === '2' && L.bodyOf({}).time === '09:00' && L.bodyOf({}).leadDays === 2, 'defaults: Tuesday 9:00 AM, 2 business days lead');

// ── the Forest Service daily file ───────────────────────────────────────
const FILE = 'County,Min,Max,Average,Change\r\nAlpha,630,774,729,0\r\nBravo,45,416,240,+2\r\nDeaf Smith,100,300,210,-12\r\n Red River , 400 , 650 , 593 , +1 \r\nbad line\r\n';
const P = L.parseKbdiFile(FILE);
ok(P.size === 4, 'file: four county rows, header and junk skipped');
ok(P.get('alpha').change === 0 && P.get('bravo').change === 2 && P.get('deaf smith').change === -12, 'change: 0, +N and -N');
ok(JSON.stringify(P.get('red river')) === JSON.stringify({ county: 'Red River', min: 400, max: 650, avg: 593, change: 1 }), 'spaces, CRLF and county names with spaces');
ok(L.kbdiForCounty(FILE, 'Red River County').avg === 593, 'pick the county from the saved setting ("County" suffix ignored)');
ok(L.kbdiForCounty('Bravo,45,416,240,+2', '').avg === 240, 'one pasted line works without a county');
ok(L.kbdiForCounty(FILE, 'Nowhere') === null, 'county not in the file: null');
ok(L.kbdiText({ avg: 593, change: 1 }) === '593 (+1)' && L.kbdiText({ avg: 240, change: -3 }) === '240 (-3)' && L.kbdiText({ avg: 604, change: null }) === '604', 'shown as "593 (+1)"');
const F2 = await import('../js/firewxlib.js');
ok(F2.kbdiFromTable(FILE, 'Bravo').mean === 240 && F2.kbdiFromTable(FILE, 'Bravo').change === 2, 'the existing table reader understands the CSV file');

// ── history, trend, projection ──────────────────────────────────────────
const hist = (start, n, v0, step) => Array.from({ length: n }, (_, i) => { const d = at(`${start}T00:00`); d.setDate(d.getDate() + i); return { date: L.ymd(d), avg: v0 + step * i, source: 'test' }; });
const h7 = hist('2026-12-29', 7, 520, 5);  // 520 .. 550 on Jan 4
const tr = L.kbdiTrend(h7);
ok(tr && tr.slope === 5 && tr.n === 7 && tr.basis === 'history', 'least-squares slope over the readings');
ok(L.kbdiTrend(h7.slice(0, 2)) === null, 'two readings and no change: no trend');
const one = [{ date: '2027-01-04', avg: 560, change: 4 }];
ok(L.kbdiTrend(one).slope === 4 && L.kbdiTrend(one).basis === 'change' && L.trendBasis(L.kbdiTrend(one)) === "based on today's change only", 'fewer than 3 days: today\'s Change as the rate, and said so');
const long = [...hist('2026-12-01', 10, 700, -10), ...hist('2026-12-20', 10, 400, 2)];
ok(L.kbdiTrend(long).slope === 2 && L.kbdiTrend(long).n === 10, 'only the last 14 days count');
ok(L.projectKbdi({ date: '2027-01-04', avg: 550 }, 5, at('2027-01-12T09:00')) === 590, 'projection: 550 + 5 a day for 8 days');
ok(L.projectKbdi({ date: '2027-01-04', avg: 790 }, 5, '2027-01-12') === 800 && L.projectKbdi({ date: '2027-01-04', avg: 10 }, -5, '2027-01-12') === 0, 'projection stays within 0 to 800');
const ho = L.addObservation(L.addObservation([{ date: '2027-01-03', avg: 548 }], { date: '2027-01-04', avg: 550 }), { date: '2027-01-04', avg: 551 });
ok(ho.length === 2 && ho[1].avg === 551 && ho[1].change === 3, 'one reading per day; the change is worked out from the day before');

// ── recommendations ─────────────────────────────────────────────────────
const NOW = at('2027-01-04T08:00');  // a Monday
const base = { history: h7, kbdi: h7[6], bodies: [court], now: NOW, threshold: 575, county: 'Sample' };
let r = L.recommend({ ...base, kbdi: null, history: [] });
ok(r.recs.length === 0 && /KBDI not checked/.test(r.lines[0]), 'no data: no recommendation and an honest "KBDI not checked" line');

r = L.recommend(base);
const pro = r.recs.find(x => x.kind === 'proactive');
ok(!!pro && L.ymd(pro.meeting) === '2027-01-12', 'below threshold, rising, no rain: PROACTIVE for the next meeting with time to request');
ok(pro && /projected 590/.test(pro.why) && /estimate/.test(pro.why) && /7 days/.test(pro.why), 'the projection is shown as an estimate with its basis');
ok(pro && ymdhm(pro.requestBy) === '2027-01-04 17:00' && ymdhm(pro.postBy) === '2027-01-06 17:00' && pro.urgent, 'deadlines given; request due today is urgent');
ok(pro && /Rain forecast not checked/.test(pro.why) && /rain forecast has not been checked/i.test(pro.memo), 'no forecast saved: "rain forecast not checked"');
ok(pro && /Local Government Code Section 352\.081/.test(pro.agenda) && /Sample County/.test(pro.agenda) && /not to exceed 90 days/.test(pro.agenda), 'agenda wording cites 352.081');
ok(pro && /VERIFY with the county attorney/.test(pro.memo) && /550/.test(pro.memo) && /about 590/.test(pro.memo), 'memo: KBDI, projection and [VERIFY]');

const wet = { at: NOW.toISOString(), hours: [{ t: '2027-01-08T12:00:00', pop: 70 }] };
r = L.recommend({ ...base, rainForecast: wet });
ok(!r.recs.some(x => x.kind === 'proactive') && r.lines.some(l => /may not hold/.test(l) && /70%/.test(l)), 'significant rain in the forecast: caveat, no proactive item');
const dry = { at: NOW.toISOString(), hours: [{ t: '2027-01-08T12:00:00', pop: 20 }] };
r = L.recommend({ ...base, rainForecast: dry });
ok(r.recs.some(x => x.kind === 'proactive' && !/not checked/.test(x.why)) && /no more than a 20% chance/.test(r.recs[0].memo), 'dry forecast: proactive, memo says the chance');

const flat = hist('2026-12-29', 7, 540, 0);
ok(L.recommend({ ...base, history: flat, kbdi: flat[6] }).recs.length === 0, 'flat below threshold: nothing');

const high = hist('2026-12-29', 7, 590, 1);
r = L.recommend({ ...base, history: high, kbdi: high[6] });
const ad = r.recs.find(x => x.kind === 'adopt');
ok(ad && L.ymd(ad.meeting) === '2027-01-12' && /at or above 575/.test(ad.why), 'at or above threshold: adopt at the next meeting with time to request');
ok(ad && /posting deadline for Tuesday, January 5 has passed/.test(ad.why) && /551\.045/.test(ad.why) && /county attorney/.test(ad.why), 'the missed meeting is named with the emergency meeting option (ask the county attorney)');
r = L.recommend({ ...base, history: high, kbdi: high[6], now: at('2027-01-05T10:00') });
const ad2 = r.recs.find(x => x.kind === 'adopt');
ok(ad2 && L.ymd(ad2.meeting) === '2027-01-19' && /request deadline for Tuesday, January 12 has passed, but its posting deadline/.test(ad2.why), 'request deadline passed but posting open: say so and offer the following meeting');

r = L.recommend({ ...base, activeBan: { adopted: '2026-10-20T15:00:00Z', ends: '2027-01-18T15:00:00Z' }, history: high, kbdi: high[6] });
const rn = r.recs.find(x => x.kind === 'renew');
ok(r.lines.some(l => /in effect until January 18, 2027/.test(l)), 'active ban: expiry shown');
ok(rn && L.ymd(rn.meeting) === '2027-01-12' && /upon expiration of the current order adopted October 20, 2026/.test(rn.agenda), 'expires before the meeting after next and KBDI high: renewal taking effect at expiry');
r = L.recommend({ ...base, now: at('2027-03-30T12:00'), activeBan: { adopted: '2027-01-12T09:00:00', ends: '2027-04-12T09:00:00' }, history: [], kbdi: { date: '2027-03-30', avg: 640, change: 2 } });
const rn2 = r.recs.find(x => x.kind === 'renew');
ok(rn2 && L.ymd(rn2.meeting) === '2027-04-06' && /ask the clerk today/.test(rn2.why), 'renewal: the last meeting before expiry that can still be posted, even when its request deadline passed');
r = L.recommend({ ...base, activeBan: { adopted: '2026-12-20T15:00:00Z', ends: '2027-03-20T15:00:00Z' }, history: high, kbdi: high[6] });
ok(r.recs.length === 0, 'active ban with time left: no renewal yet');
r = L.recommend({ ...base, activeBan: { adopted: '2026-10-20T15:00:00Z', ends: '2027-01-18T15:00:00Z' }, history: flat.map(x => ({ ...x, avg: 300 })), kbdi: { ...flat[6], avg: 300 } });
ok(r.recs.length === 0, 'active ban ending, KBDI low and flat: no renewal');

r = L.recommend({ ...base, history: flat, kbdi: flat[6], fireDanger: 'Very High', fireDangerIdx: 3 });
const c2 = r.recs.find(x => x.kind === 'c2');
ok(c2 && c2.optional && /352\.081\(c\)\(2\)/.test(c2.why) && r.recs.length === 1, '(c)(2) listed only as an option when fire danger is high and KBDI is below');
r = L.recommend({ ...base, history: flat, kbdi: flat[6], redFlag: true });
ok(r.recs.some(x => x.kind === 'c2' && /Red Flag/.test(x.why)), '(c)(2) option on a Red Flag Warning');

const city = { id: 'x', name: 'City Council', kind: 'council', days: [1], time: '18:00' };
r = L.recommend({ ...base, bodies: [court, city], history: high, kbdi: high[6] });
const ci = r.recs.find(x => x.kind === 'city');
ok(ci && /VERIFY with the city attorney/.test(ci.agenda) && !/352\.081/.test(ci.agenda) && ci.optional, 'city council: generic wording, no 352.081');
r = L.recommend({ ...base, bodies: [city], history: high, kbdi: high[6] });
ok(!r.recs.some(x => x.kind === 'city') || r.recs.some(x => x.kind === 'adopt'), 'a city council alone does not get the county order');
ok(r.lines.some(l => /Add the Commissioners Court/.test(l)), 'no court set up: says how to add it');

const one2 = L.recommend({ ...base, history: [], kbdi: { date: '2027-01-04', avg: 560, change: 3 } });
ok(one2.recs.some(x => x.kind === 'proactive' && /today's change only/.test(x.why)), 'one reading with a change: projection says it is based on today\'s change only');

// ── the order template ──────────────────────────────────────────────────
const order = (o) => D.docText(D.buildDoc({ kind: 'burnban', jurisdiction: 'Sample', signedAt: '2027-01-12T15:00:00Z', ...o }));
const t1 = order({});
ok(/ORDER PROHIBITING OUTDOOR BURNING/.test(t1) && /IN THE COMMISSIONERS COURT OF SAMPLE COUNTY, TEXAS/.test(t1) && /Court Order No\. _+/.test(t1), 'caption, order number blank, court');
ok(/352\.081\(c\)\(1\)/.test(t1) && /575 or higher/.test(t1) && !/352\.081\(c\)\(2\), the Commissioners Court finds/.test(t1), 'default basis (c)(1) drought: KBDI and the 575 guideline');
const t2 = order({ clauses: { bbC1: false, bbC2: true }, bbC2Facts: '9 wildfires in 14 days', bbDesignate: 'marshal' });
ok(!/352\.081\(c\)\(1\)/.test(t2) && /352\.081\(c\)\(2\)/.test(t2) && /9 wildfires in 14 days/.test(t2) && /County Fire Marshal, who is designated/.test(t2), 'basis (c)(2): the hazard finding WHEREAS and the designation clause');
const t3 = order({ clauses: { bbC2: true } });
ok(/\(c\)\(1\)/.test(t3) && /\(c\)\(2\)/.test(t3) && /drought conditions no longer exist, or when the Commissioners Court/.test(t3), 'both bases: both WHEREAS clauses and both early-expiry tests');
ok(/firefighter training/.test(t1) && /natural gas pipeline/.test(t1) && /agricultural crops/.test(t1) && /153\.047/.test(t1) && /153\.048/.test(t1), 'the 352.081(f) exceptions');
ok(/Class C misdemeanor/.test(t1) && /\$500 \(Penal Code 12\.23\)/.test(t1) && /352\.081\(g\)/.test(t1), 'penalty and injunctive relief');
ok(/expires on Apr 12, 2027/.test(t1) && /90th day after adoption/.test(t1), 'expiry computed 90 days after adoption');
ok(/upon expiration of the order adopted/.test(order({ clauses: { bbRenewal: true }, renewalOf: '2026-10-20' })), 'renewal clause (352.081(d))');
ok(/12:01 a\.m\. on the 3rd day after adoption/.test(order({ graceDays: 3 })), 'grace period clause');
ok(/enclosed grills/.test(order({ clauses: { exGrills: true } })) && !/enclosed grills/.test(t1), 'local exception only when checked');
ok(/Precinct 4/.test(t1) && /ATTEST/.test(t1) && /vote of ____ to ____/.test(t1), 'signature block, attest and vote');
ok(/PUBLIC NOTICE/.test(t1) && /tires/.test(t1) && /TEMPLATE FOR COUNTY ATTORNEY REVIEW/.test(t1), 'public notice, always-illegal list and the template label');
ok(D.banEndOk('2027-01-12T15:00:00Z', '2027-04-12T15:00:00Z') && !D.banEndOk('2027-01-12T15:00:00Z', '2027-04-13T15:00:00Z'), '90-day validation: day 90 passes, day 91 fails');
ok(D.declGaps({ kind: 'burnban', jurisdiction: 'Sample', signedAt: '2027-01-12T15:00:00Z', until: '2027-04-20T00:00:00Z' }).some(g => /more than 90 days/.test(g)), 'a later end date is flagged');


// ── the burn ban case: steps, duplicates, carry forward, timers ─────────
const caseAt = (over = {}, d = {}) => ({ kind: 'burnban', id: 'x', ...d, bbCase: { ...L.newCase({ rec: { k: 'bb-proactive:c1:2027-01-12', kind: 'proactive', meeting: at('2027-01-12T09:00'), why: 'w' }, body: court, by: 'Pat Sample', now: NOW }), ...over } });
ok(L.caseStep({ kind: 'burnban' }) === 0 && L.caseStep(caseAt()) === 1, 'steps: no case is step 1 (index 0); a new case waits for the agenda request');
ok(L.caseStep(caseAt({ agenda: { sentAt: 'x' } })) === 2 && L.caseStep(caseAt({ agenda: { sentAt: 'x' }, posted: { at: 'y' } })) === 3, 'agenda sent, then posted');
ok(L.caseStep(caseAt({ agenda: { sentAt: 'x' }, posted: { at: 'y' }, drafted: { at: 'z' } })) === 4, 'order drafted: court action next');
ok(L.caseStep(caseAt({ agenda: { sentAt: 'x' }, posted: { at: 'y' }, drafted: { at: 'z' } }, { signedAt: '2027-01-12T15:00:00Z' })) === 5, 'adopted: attach the signed order next');
ok(L.caseStep(caseAt({ agenda: { sentAt: 'x' }, posted: { at: 'y' }, drafted: { at: 'z' }, signedFile: { id: 'f' } }, { signedAt: '2027-01-12T15:00:00Z' })) === 6, 'signed order attached: in effect');
ok(L.STEPS.map(x => x.label).join('|') === "Why a Burn Ban|Send the Agenda Request|Confirm the Posted Agenda|Draft the Order|Record the Court's Action|Attach the Signed Order|Burn Ban in Effect", 'step names in Title Case');
const c1 = caseAt();
ok(L.findCase([c1], { bodyId: 'c1', meeting: at('2027-01-12T09:00') }) === c1, 'duplicate guard: same body and meeting reuses the case');
ok(L.findCase([c1], { bodyId: 'c1', meeting: at('2027-01-19T09:00') }) === c1, 'duplicate guard: an open case for the same body is reused for a later meeting');
ok(L.findCase([{ ...c1, signedAt: 'x' }], { bodyId: 'c1', meeting: at('2027-01-12T09:00') }) === null, 'an adopted order is not an open case');
ok(L.findCase([{ ...c1, bbCase: { ...c1.bbCase, closedAt: 'x' } }], { bodyId: 'c1' }) === null, 'a closed case is not reused');
ok(L.findCase([c1], { bodyId: 'c1', renewalOf: '2026-10-20T15:00:00Z' }) === null, 'a renewal is a separate case from a new order');
const cf = L.carryForward({ ...c1.bbCase, agenda: { sentAt: 'a' }, posted: { at: 'b' }, action: { result: 'tabled', vote: '3 to 2' } }, { body: court, now: at('2027-01-12T11:00') });
ok(L.ymd(new Date(cf.target.meeting)) === '2027-01-19' && !cf.agenda && !cf.posted && !cf.action && cf.history[0].result === 'tabled', 'carry forward: next meeting, back to the agenda request, history kept');
ok(L.caseStep({ kind: 'burnban', bbCase: cf }) === 1, 'carried case is on the agenda request step');
const cf2 = L.carryForward(cf, { body: court, now: at('2027-01-19T11:00') });
ok(L.ymd(new Date(cf2.target.meeting)) === '2027-01-26' && cf2.history.length === 2, 'carry forward again from the 19th: the 26th');
let pc = L.postedCheck(at('2027-01-06T16:30'), at('2027-01-12T09:00'), court);
ok(pc.ok && /meets Government Code 551\.043\(a\)/.test(pc.text), 'posted Wednesday 4:30 PM for Tuesday: meets 551.043');
pc = L.postedCheck(at('2027-01-07T08:00'), at('2027-01-12T09:00'), court);
ok(pc.ok === false && /does not meet/.test(pc.text) && /next meeting/.test(pc.text) && /county attorney/.test(pc.text), 'posted Thursday for Tuesday: late, with the next meeting and county attorney');
ok(L.postedCheck(at('2027-01-12T08:00'), at('2027-01-19T09:00'), { ...court, closed: ['2027-01-18'] }).ok === true && L.postedCheck(at('2027-01-13T08:00'), at('2027-01-19T09:00'), { ...court, closed: ['2027-01-18'] }).ok === false, 'holiday Monday moves the posting check earlier');
const H = 3600000, DY = 24 * H;
ok(L.countdownText(2 * DY + 4 * H + 5 * 60000) === '2 d 4 h' && L.countdownText(5 * H + 12 * 60000) === '5 h 12 min' && L.countdownText(12 * 60000) === '12 min' && L.countdownText(-1) === 'passed', 'countdown words');
ok(L.urgency(4 * DY) === 'calm' && L.urgency(3 * DY) === 'amber' && L.urgency(DY + 1) === 'amber' && L.urgency(23 * H) === 'red' && L.urgency(0) === 'passed', 'urgency: calm, amber 1 to 3 days, red under 24 hours, passed');
ok(L.URGENCY_COLORS.red && L.URGENCY_COLORS.passed, 'urgency colors');
let tm = L.caseTimers(c1, court, NOW);
ok(tm.map(t => t.k).join() === 'request,post,meeting' && tm[0].urgency === 'red', 'steps 1 to 3: request, posting and meeting timers; request due today is red');
ok(L.mostUrgent(tm).k === 'request', 'most urgent: the agenda request');
tm = L.caseTimers(c1, court, at('2027-01-05T08:00'));
ok(tm[0].urgency === 'passed' && L.mostUrgent(tm).k === 'post' && L.mostUrgent(tm).urgency === 'amber', 'request passed: grey, and the posting deadline (33 hours) is now the most urgent, amber');
const sentCase = caseAt({ agenda: { sentAt: 'x' }, posted: { at: 'y' } });
ok(L.caseTimers(sentCase, court, NOW).map(t => t.k).join() === 'meeting', 'after posting: only the meeting timer');
const adopted = caseAt({}, { signedAt: '2027-01-12T15:00:00Z', until: '2027-04-12T15:00:00Z' });
tm = L.caseTimers(adopted, court, at('2027-03-30T12:00'));
ok(tm[0].k === 'expiry' && tm[0].urgency === 'calm' && tm[1]?.k === 'renewReq' && /April 6/.test(tm[1].label), 'adopted: expiry and the renewal request for the last meeting before expiry');
ok(L.renewalMeeting('2027-04-12T15:00:00Z', court, at('2027-03-30T12:00')).meeting.getDate() === 6, 'last meeting before expiry');
const hot = { date: '2027-03-30', avg: 620 };
let rw = L.renewalWatch({ ends: '2027-04-12T15:00:00Z', now: at('2027-03-20T12:00'), kbdi: hot, body: court });
ok(!rw.show && !rw.inWindow, 'renewal watch: quiet more than 14 days out');
rw = L.renewalWatch({ ends: '2027-04-12T15:00:00Z', now: at('2027-03-30T12:00'), kbdi: hot, body: court });
ok(rw.show && rw.inWindow && rw.daysLeft === 14 && L.ymd(rw.meeting) === '2027-04-06', 'renewal watch at 14 days with KBDI high: recommend, with the meeting');
rw = L.renewalWatch({ ends: '2027-04-12T15:00:00Z', now: at('2027-03-30T12:00'), kbdi: { date: '2027-03-30', avg: 400 }, history: hist('2027-03-24', 6, 400, 0), body: court });
ok(!rw.show && /below/.test(rw.reason), 'renewal watch: KBDI low and flat, no renewal');
rw = L.renewalWatch({ ends: '2027-04-12T15:00:00Z', now: at('2027-03-30T12:00'), kbdi: { date: '2027-03-30', avg: 560, change: 3 }, body: court });
ok(rw.show && /projected/.test(rw.reason), 'renewal watch: projected to reach the threshold by expiry');
ok(L.expiryOk('2027-01-12T15:00:00Z', '2027-04-12T15:00:00Z') && !L.expiryOk('2027-01-12T15:00:00Z', '2027-04-13T15:00:00Z'), 'court action: expiry at most 90 days after adoption');
ok(/order restricting outdoor burning/.test(L.agendaText({ mode: 'restrict', county: 'Sample' })) && /new order prohibiting outdoor burning/.test(L.agendaText({ kind: 'renew', mode: 'prohibit' })), 'agenda wording: prohibit or restrict, new or renewal');

// ── Word document ───────────────────────────────────────────────────────
const X = await import('../js/docxlib.js');
const bytes = X.docxBytes(D.buildDoc({ kind: 'burnban', jurisdiction: '', signedAt: null }));
const str = new TextDecoder().decode(bytes);
ok(bytes[0] === 0x50 && bytes[1] === 0x4b && /word\/document\.xml/.test(str) && /\[Content_Types\]\.xml/.test(str), '.docx is a zip with word/document.xml');
ok(/\[COUNTY\] COUNTY, TEXAS/.test(str) && /352\.081/.test(str), 'document.xml has the county blank and the 352.081 citation');
ok(X.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926, 'zip CRC-32');

// ── house rules ─────────────────────────────────────────────────────────
const fs = await import('node:fs');
const src = ['js/burnbanlib.js', 'js/burnban.js', 'js/bbcase.js', 'js/docxlib.js', 'js/filestore.js'].map(f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('');
ok(!/\u2014/.test(src) && !/\u2014/.test(t1), 'no em dashes');

console.log(fail ? `\n${fail} FAILED` : '\nAll burn ban tests passed');
process.exit(fail ? 1 : 0);
