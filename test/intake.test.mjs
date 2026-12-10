// Public damage form and inbox: wording, checks that mirror the server, token and link, Field report, CSV.
const L = await import('../js/intakelib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

// Wording: same keys in English and Spanish, every damage level, no em or en dashes, no phone numbers but 911.
const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]).sort();
ok(JSON.stringify(keys(L.T.en)) === JSON.stringify(keys(L.T.es)), 'English and Spanish have the same strings');
ok(L.DAMAGE_IDS.every(d => L.T.en.dmg[d]?.length === 2 && L.T.es.dmg[d]?.length === 2 && L.DAMAGE_STAFF[d]), 'every damage level has a plain label and hint in both languages and a staff label');
const all = JSON.stringify(L.T);
ok(!/[–—]/.test(all), 'no em or en dashes in the public wording');
ok(!/\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}/.test(all) && (all.match(/\d{3,}/g) || []).every(n => n === '911' || n === '100' || n === '240'), 'no phone numbers other than 911');
ok(/911/.test(L.T.en.safety) && /911/.test(L.T.es.safety) && /911/.test(L.T.en.closed), 'safety line and closed message say call 911');
ok(/DisasterAssistance\.gov/.test(L.T.en.privacy.join(' ')) && /DisasterAssistance\.gov/.test(L.T.es.privacy.join(' ')), 'privacy note points to DisasterAssistance.gov');
ok(/not safe|Not safe/.test(L.T.en.dmg.major[0]) && /Still safe/.test(L.T.en.dmg.affected[0]) && /cannot get to it/.test(L.T.en.dmg.inaccessible[0]), 'damage wording: affected livable, major not livable, inaccessible');

// Validation mirrors the server.
const a = { ...L.blankAnswers(), address: '12 Oak St, Town', damage: 'minor' };
ok(Object.keys(L.validate(a)).length === 0, 'a plain report is fine');
ok(L.validate({ ...a, address: 'Oak' }).address === 'errAddress', 'address under 5 characters needs a location');
ok(!L.validate({ ...a, address: '', lat: 32.1, lon: -96.2 }).address, 'location alone is enough');
ok(L.validate({ ...a, address: 'x'.repeat(201) }).address === 'errAddressLong', 'address over 200 refused');
ok(L.validate({ ...a, damage: '' }).damage === 'errDamage' && !L.validate({ ...a, damage: 'unsure' }).damage, 'damage must be picked; not sure is allowed');
ok(L.validate({ ...a, water: 'yes', waterIn: '241' }).waterIn && L.validate({ ...a, water: 'yes', waterIn: '-1' }).waterIn && !L.validate({ ...a, water: 'yes', waterIn: '18' }).waterIn && !L.validate({ ...a, water: 'no', waterIn: '999' }).waterIn, 'water depth 0 to 240 inches, only when water got in');
ok(L.validate({ ...a, describe: 'x'.repeat(1001) }).describe && !L.validate({ ...a, describe: 'x'.repeat(1000) }).describe, 'description up to 1000');
ok(!L.validate({ ...a, callback: '(555) 010-0000' }).callback && L.validate({ ...a, callback: 'call me' }).callback && L.validate({ ...a, callback: '1'.repeat(41) }).callback && L.validate({ ...a, callback: '12' }).callback, 'callback: digits and marks, 7 or more digits, 40 max');
ok(L.validate({ ...a, photo: 'data:image/png;base64,AAA' }).photo && L.validate({ ...a, photo: 'data:image/jpeg;base64,' + 'A'.repeat(600000) }).photo && !L.validate({ ...a, photo: 'data:image/jpeg;base64,AAAA' }).photo, 'photo must be a JPEG data URL under 600,000 characters');

const p = L.payload({ ...a, lat: 32.123456789, lon: -96.5, water: 'yes', waterIn: '18', primary: 'yes', tenure: 'own', insured: 'unsure', callback: ' 555 0100 ', website: '' });
ok(p.located === 'device' && p.lat === 32.123457 && p.primary === 'true' && p.waterIn === '18' && p.callback === '555 0100' && p.website === '' && p.tenure === 'own' && p.insured === 'unsure', 'payload keys and values for the server');
const p2 = L.payload({ ...a, water: 'no', waterIn: '30', primary: '', kind: 'shed', damage: 'bogus' });
ok(p2.located === 'address' && p2.lat === '' && p2.waterIn === '' && p2.primary === '' && p2.kind === 'other' && p2.damage === 'unsure', 'payload: no location, no water, unknown kind and damage fall back');
ok(L.payload({ ...a, website: 'spam' }).website === 'spam', 'honeypot value passes through for the server to refuse');

// Photo sizing.
ok(JSON.stringify(L.fitSize(4000, 3000)) === '{"w":1280,"h":960}' && JSON.stringify(L.fitSize(800, 600)) === '{"w":800,"h":600}' && L.fitSize(1000, 5000).h === 1280, 'photo long edge at most 1280, never enlarged');
ok(L.PHOTO_STEPS[0][0] === 1280 && L.PHOTO_STEPS.every((s, i) => !i || s[0] <= L.PHOTO_STEPS[i - 1][0]), 'photo steps start at 1280 and only get smaller');

// Token and link.
const tk = L.makeToken();
ok(tk.length === 24 && /^[A-Za-z0-9_-]+$/.test(tk) && L.tokenOk(tk) && L.makeToken() !== tk, 'token: 24 URL-safe random characters');
ok(L.makeToken(24, (n) => new Uint8Array(n).fill(255)) === '_'.repeat(24) && !L.tokenOk('short') && !L.tokenOk('a b'.repeat(8)), 'token alphabet and checks');
ok(L.reportLink('https://paulfayres-dev.github.io/EMToolkit/intake.html?x=1#top', 'ABCDEFGHIJKLMNOPQRSTUVWX') === 'https://paulfayres-dev.github.io/EMToolkit/report.html?t=ABCDEFGHIJKLMNOPQRSTUVWX', 'link: same folder, report.html?t=');
ok(L.reportLink('http://localhost:8093/', 'tok_tok-tok_tok-') === 'http://localhost:8093/report.html?t=tok_tok-tok_tok-', 'link from a folder URL');

// Field report.
const row = { id: 'u1', ref: 'A1B2C3', address: '12 Oak St', lat: 32.5, lon: -96.9, located: 'device', damage: 'major', kind: 'home', tenure: 'rent', primary_res: true, insured: 'no', water_in: 30, describe: 'Roof gone', callback: '5550100', photo: 'data:image/jpeg;base64,AA', incident_name: 'May storms', exercise: true, status: 'new', created_at: '2026-12-09T10:00:00Z' };
const f = L.toFieldReport(row, { incidentId: 'inc1', seq: 7, now: '2026-12-10T00:00:00Z' });
ok(f.incidentId === 'inc1' && f.seq === 7 && f.type === 'structure' && f.source === 'public' && f.status === 'unverified' && f.damage === 'major' && f.lat === 32.5 && f.lon === -96.9 && f.locMethod === 'gps', 'Field report: structure, public, unverified, level, location');
ok(f.exercise === true && f.intakeRef === 'A1B2C3' && JSON.stringify(f.ia) === '{"tenure":"rent","primary":true,"insured":"no","waterIn":30}', 'Field report: exercise kept, ia block and intakeRef');
ok(!JSON.stringify(f).includes('5550100') && /Callback on file in Public reports, ref A1B2C3/.test(f.notes) && !('photo' in f), 'callback and photo not copied; note says where the callback is');
ok(/Roof gone/.test(f.narrative) && f.location === '12 Oak St' && f.observedAt === row.created_at, 'description, address and time carried');
const f2 = L.toFieldReport({ ...row, lat: null, lon: null, located: 'address', damage: 'inaccessible', exercise: false, water_in: null, primary_res: null }, { incidentId: 'i', seq: 1, lat: 33, lon: -97 });
ok(f2.damage === '' && /cannot get to it/.test(f2.narrative) && f2.lat === 33 && f2.locMethod === 'address' && f2.exercise === false && f2.ia.waterIn === null && f2.ia.primary === null, 'cannot reach maps to not assessed; looked-up location used');
ok(L.toFieldReport({ ...row, lat: null, lon: null }, {}).lat === null && L.fieldDamage('unsure') === '' && L.fieldDamage('destroyed') === 'destroyed', 'no location stays empty; level mapping');
const incs = [{ id: 'a', name: 'Other', exercise: true, updatedAt: '2026-12-09' }, { id: 'b', name: 'May storms', exercise: true, updatedAt: '2026-12-01' }, { id: 'c', name: 'Real', exercise: false, updatedAt: '2026-12-10' }, { id: 'd', name: 'Old', exercise: true, status: 'closed', updatedAt: '2026-12-10' }];
ok(L.incidentsFor(row, incs).map(i => i.id).join() === 'b,a,d' && L.incidentsFor({ ...row, exercise: false }, incs).map(i => i.id).join() === 'c', 'exercise reports go only to exercise incidents; matching name first');

// CSV.
const rows = [row, { ...row, ref: 'ZZZ', describe: '=HYPERLINK("x")', exercise: false, callback: '', deleted_at: null }, { ...row, ref: 'DEL', deleted_at: '2026-12-10' }];
const c1 = L.csv(rows);
ok(!/callback/.test(c1.split('\r\n')[0]) && !c1.includes('5550100') && !c1.includes('base64'), 'CSV leaves out callback and photo');
ok(c1.trim().split('\r\n').length === 3 && !c1.includes('DEL') && /EXERCISE/.test(c1) && /"'=HYPERLINK\(""x""\)"/.test(c1), 'CSV: removed rows left out, exercise marked, formulas made text');
const c2 = L.csv(rows, { withCallback: true });
ok(/,callback\r\n/.test(c2.split('\r\n')[0] + '\r\n') && c2.includes('5550100') && !c2.includes('base64'), 'CSV with callback adds the column, still no photo');

// Inbox helpers.
const T = L.tally([{ status: 'new', damage: 'major', exercise: true }, { status: 'sent', damage: 'major' }, { status: 'new', damage: 'minor', deleted_at: 'x' }]);
ok(T.total === 2 && T.new === 1 && T.exercise === 1 && T.byDamage.major === 2, 'tally skips removed');
const FR = [{ ref: 'A', status: 'new', damage: 'major', address: 'Oak' }, { ref: 'B', status: 'reviewed', damage: 'minor', address: 'Elm' }, { ref: 'C', status: 'sent', damage: 'major', address: 'Oak' }];
ok(L.filterRows(FR, { status: 'open' }).length === 2 && L.filterRows(FR, { damage: 'major' }).length === 2 && L.filterRows(FR, { q: 'elm' })[0].ref === 'B' && L.filterRows(FR, { status: 'sent', damage: 'major' }).length === 1, 'filters by status, damage and text');

// Settings.
ok(L.settingsRow({ title: 'Report damage', per_hour: 300, open: true }).row?.per_hour === 300 && L.settingsRow({ title: '', per_hour: 300 }).error && L.settingsRow({ title: 'x', per_hour: 5 }).error && L.settingsRow({ title: 'x'.repeat(121), per_hour: 50 }).error, 'settings checks title and per-hour cap');
ok(L.settingsRow({ title: 'x', per_hour: 50, closes_at: '2026-12-11T18:00' }).row.closes_at.endsWith('Z') && L.settingsRow({ title: 'x', per_hour: 50, closes_at: '' }).row.closes_at === null, 'closing time to ISO or none');

if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
