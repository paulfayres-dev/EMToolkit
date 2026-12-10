// Readiness rules: qualification dates, required qualifications, shifts and minimum staffing, hours, grants from training, callouts, locations.
const L = await import('../js/readinesslib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-10T18:00:00Z'), H = 3600000, D = L.DAY, iso = (t) => new Date(t).toISOString();
const defs = [{ code: 'EMT', months: 24, remind_days: 30 }, { code: 'SWT', months: 12, remind_days: 60 }, { code: 'CPR', months: 24, remind_days: 30 }];
const P = (id, x) => ({ id, name: id, status: 'available', quals: [], groups: [], qual_dates: {}, ...x });
const people = [
  P('ann', { quals: ['EMT', 'SWT'], groups: ['Swiftwater'], qual_dates: { EMT: { issued: '2025-06-01' }, SWT: { issued: '2026-01-20' } } }),
  P('bob', { quals: ['EMT'], groups: ['Swiftwater'], qual_dates: { EMT: { expires: '2026-12-01' } } }),
  P('cat', { quals: ['CPR'], groups: ['EOC'] }),
  P('dan', { quals: ['SWT'], groups: ['Swiftwater'], status: 'unavailable', qual_dates: { SWT: { expires: '2027-08-01' } } }),
];
const s = (id, x) => L.qualState(people.find(p => p.id === id), x, defs, t0);
ok(s('ann', 'EMT').expires === '2027-06-01' && s('ann', 'EMT').state === 'ok', 'expiry worked out from the issue date and valid months');
ok(s('ann', 'SWT').expires === '2027-01-20' && s('ann', 'SWT').state === 'soon', 'due within the 60-day reminder window');
ok(s('bob', 'EMT').state === 'expired' && s('cat', 'CPR').state === 'nodate', 'past the date is expired; a dated qualification without dates needs a date');
ok(L.qualState(P('x', { quals: ['FFT2'] }), 'FFT2', defs, t0).state === 'ok', 'a qualification with no expiry rule is current');
const al = L.qualAlerts(people, defs, t0);
ok(al.length === 3 && al[0].state === 'expired' && al[1].state === 'soon' && al[2].state === 'nodate', 'alerts sorted expired, soon, no date');
const rules = [{ kind: 'require', grp: 'Swiftwater', qual: 'SWT' }, { kind: 'min', grp: '', qual: 'EMT', min: 1 }, { kind: 'min', grp: 'Swiftwater', qual: '', min: 2 }];
const miss = L.missingRequired(people, rules, defs, t0);
ok(miss.length === 1 && miss[0].person.id === 'bob' && miss[0].why === 'missing', 'Swiftwater requires SWT: Bob is missing it');
ok(L.addMonths('2026-01-31', 1) === '2026-03-03' || L.addMonths('2026-01-31', 1) === '2026-02-28' || L.addMonths('2026-01-31', 1).startsWith('2026-03'), 'month math stays in range');

// shifts
const sh = [
  { id: 's1', person_id: 'ann', starts: iso(t0 - 2 * H), ends: iso(t0 + 10 * H), repeat: 'daily', repeat_until: '2026-12-12' },
  { id: 's2', person_id: 'bob', starts: iso(t0 - 1 * H), ends: iso(t0 + 3 * H), repeat: '' },
  { id: 's3', person_id: 'dan', starts: iso(t0 - 7 * D), ends: iso(t0 - 7 * D + 4 * H), repeat: 'weekly' },
];
const occ = L.occurrences(sh[0], t0, t0 + 5 * D);
ok(occ.length === 3 && occ[0].starts === t0 - 2 * H, 'daily shift repeats until its end date (3 in range)');
ok(L.occurrences(sh[2], t0 - H, t0 + H).length === 1 && L.occurrences(sh[2], t0 + 5 * H, t0 + 6 * H).length === 0, 'weekly shift lands on the same hours a week later');
const on = L.onCallAt(sh, t0);
ok(on.has('ann') && on.has('bob') && on.has('dan') && !on.has('cat'), 'on call now');
const cov = L.coverageAt(people, sh, rules, defs, t0);
ok(cov[0].have === 1 && !cov[0].short && cov[1].have === 2 && !cov[1].short, 'EMT minimum met by Ann (Bob expired); Swiftwater 2 met (Dan unavailable does not count)');
const gaps = L.staffingGaps(people, sh, rules, defs, t0, t0 + D);
ok(gaps.length >= 2 && gaps.some(g => g.rule === rules[2] && g.from === t0 + 3 * H && g.have === 1) && gaps.some(g => g.rule === rules[1] && g.from === t0 + 10 * H && g.have === 0), 'gaps found at shift changes with how many are on');
ok(L.staffingGaps(people, sh, [], defs, t0, t0 + D).length === 0, 'no rules, no gaps');
ok(L.ruleLabel(rules[1]) === 'holding EMT' && L.ruleLabel({ grp: '', qual: '' }) === 'team-wide', 'rule labels');

// trainings
const tr = [
  { id: 't1', kind: 'training', starts: iso(t0 - 30 * D), ends: iso(t0 - 30 * D + 4 * H), qual: 'SWT', attendance: [{ person_id: 'bob', status: 'attended' }, { person_id: 'cat', status: 'attended', hours: 2 }, { person_id: 'dan', status: 'absent' }] },
  { id: 't2', kind: 'exercise', starts: iso(t0 - 10 * D), ends: iso(t0 - 10 * D + 3 * H), attendance: [{ person_id: 'bob', status: 'attended' }] },
  { id: 't3', kind: 'training', starts: iso(t0 - 400 * D), ends: iso(t0 - 400 * D + H), attendance: [{ person_id: 'bob', status: 'attended' }] },
];
const hrs = L.hoursByPerson(tr, t0 - 60 * D, t0);
ok(hrs.bob.total === 7 && hrs.bob.byKind.exercise === 3 && hrs.bob.count === 2 && hrs.cat.total === 2 && !hrs.dan, 'hours by person and kind; own hours override; absent not counted; range applied');
ok(L.attendSummary(tr[0]).attended === 2 && L.attendSummary(tr[0]).absent === 1 && L.trainHours(tr[0]) === 4, 'attendance summary and session length');
const g = L.grantsFromTraining(tr[0], people, defs);
const gb = g.find(x => x.id === 'bob');
ok(g.length === 2 && gb.quals.includes('SWT') && gb.quals.includes('EMT') && gb.qual_dates.SWT.issued === '2026-11-10' && gb.qual_dates.SWT.expires === '2027-11-10' && gb.qual_dates.EMT, 'approval gives SWT to attendees with dates, keeping other qualifications');
ok(L.grantsFromTraining({ ...tr[0], qual: '' }, people, defs).length === 0 && L.grantsFromTraining(tr[0], [P('bob', { quals: ['SWT'], qual_dates: { SWT: { issued: '2026-12-01' } } })], defs).length === 0, 'no qualification or a newer one already: no change');

// callouts
ok(L.recipients({ groups: ['Swiftwater'] }, people, sh, defs, t0).length === 3, 'group callout');
ok(L.recipients({ quals: ['EMT'] }, people, sh, defs, t0).join() === 'ann', 'qualification callout skips expired holders');
ok(L.recipients({ groups: ['Swiftwater'], oncall: true }, people, sh, defs, t0 + 5 * H).join() === 'ann', 'on call only');
ok(L.recipients({ people: ['cat'] }, people, sh, defs, t0).join() === 'cat' && L.recipients({}, people, sh, defs, t0).length === 4, 'named people only; nothing picked means everyone');
const c = { title: 'Water rescue', body: 'FM 148', severity: 'respond', options: ['Responding', 'Delayed', 'Not available'], recipients: ['ann', 'bob', 'dan'], responses: { ann: { r: 'Responding', at: iso(t0 + 60000), eta: 15 } }, escalate_min: 10, created_at: iso(t0), exercise: true };
const st = L.calloutStatus(c, t0 + 5 * 60000), st2 = L.calloutStatus(c, t0 + 11 * 60000);
ok(st.answered === 1 && st.counts.Responding === 1 && !st.escalate && st.escalateIn === 5, 'status before the chase time');
ok(st2.escalate && st2.none.join() === 'bob,dan' && !L.calloutStatus({ ...c, closed_at: iso(t0) }, t0 + 60 * 60000).escalate, 'escalate after 10 minutes to those not answered; closed callouts do not');
const txt = L.calloutText(c, 'https://x/r#callout=1');
ok(txt.startsWith('EXERCISE EXERCISE EXERCISE. RESPOND: Water rescue') && txt.includes('Responding / Delayed / Not available') && txt.includes('#callout=1'), 'exercise text says so first');
ok(L.phoneDigits('(972) 555-0100') === '+19725550100' && L.phoneDigits('1-972-555-0100') === '+19725550100' && L.phoneDigits('555-0100') === '' && L.smsLink('', 'x') === '', 'phone numbers for links');
ok(L.smsLink('972 555 0100', 'a b').startsWith('sms:+19725550100?&body=a%20b') && L.mailLink(['a@x.org', '', 'b@x.org'], 'S', 'T').startsWith('mailto:?bcc=a%40x.org,b%40x.org&subject=S'), 'text and email links');

// locations
const a = { lat: 32.6, lon: -96.45, at: iso(t0) }, b = { lat: 32.7, lon: -96.45, at: iso(t0) };
ok(Math.abs(L.miles(a, b) - 6.9) < 0.1, 'miles between points');
ok(L.shouldSend(null, a, t0) && !L.shouldSend(a, { ...a, lat: 32.6001 }, t0 + 30000) && L.shouldSend(a, b, t0 + 30000) && L.shouldSend(a, a, t0 + 3 * 60000), 'send when moved or after 2 minutes');
ok(L.locStale({ at: iso(t0) }, t0 + 16 * 60000) && !L.locStale({ at: iso(t0) }, t0 + 60000), 'stale after 15 minutes');
ok(L.csv([['a', 'b"c']]) === '"a","b""c"', 'CSV quoting');
// links, check-in and sign-in sheets
const cl = L.calloutLink({ title: 'Flood: CERT to EOC', incident: 'i-1', exercise: true, groups: ['CERT', ' Swiftwater '] });
ok(cl === 'readiness.html?callout=new&title=Flood%3A+CERT+to+EOC&incident=i-1&exercise=1&groups=CERT%2CSwiftwater', 'callout link in the shared format');
const rp = L.readParams(cl.split('?')[1]);
ok(rp.callout.title === 'Flood: CERT to EOC' && rp.callout.exercise && rp.callout.groups.join('|') === 'CERT|Swiftwater' && rp.callout.incident === 'i-1' && !rp.checkin, 'prefilled callout read back');
ok(L.readParams('?checkin=abc&tab=training').checkin === 'abc' && L.readParams('?checkin=abc').callout === null && L.readParams('?tab=training').tab === 'training' && L.readParams('').callout === null, 'check-in and tab read');
const sr = L.sheetRows({ attendance: [{ person_id: 'b', status: 'invited' }, { person_id: 'a', status: 'attended' }, { person_id: 'c', status: 'absent' }] }, (id) => ({ a: 'Ann', b: 'Bob', c: 'Cat' })[id], 3);
ok(sr.join('|') === 'Ann|Bob|||', 'sign-in sheet: invited and attended by name, absent left off, blank lines');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
