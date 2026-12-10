// Briefings: templates, audiences, email file, sanitizer, fire weather rules,
// NWS gridpoint values, QR encoder, flyer text and the PDF writer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as B from '../js/brieflib.js';
import { encode, formatBits, versionBits } from '../js/qr.js';

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}\n  ${e.stack || e.message}`); } }

// ── a small MIME reader for the tests ───────────────────────────────────
function parseMime(raw) {
  const i = raw.indexOf('\r\n\r\n'), head = raw.slice(0, i), body = raw.slice(i + 4);
  const headers = {}; for (const l of head.replace(/\r\n[ \t]/g, ' ').split('\r\n')) { const k = l.indexOf(':'); headers[l.slice(0, k).toLowerCase()] = l.slice(k + 1).trim(); }
  const ct = headers['content-type'] || '', m = ct.match(/boundary="([^"]+)"/);
  if (!m) return { headers, body };
  const parts = body.split(`--${m[1]}`).slice(1).filter(p => !p.startsWith('--')).map(p => parseMime(p.replace(/^\r\n/, '')));
  return { headers, body, boundary: m[1], parts, closed: body.includes(`--${m[1]}--`) };
}
const leaves = (p) => (p.parts ? p.parts.flatMap(leaves) : [p]);
const decodeB64 = (s) => Buffer.from(s.replace(/\r\n/g, ''), 'base64');
const decodeWords = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/g, (m, b) => Buffer.from(b, 'base64').toString('utf8'));

const burn = B.SHIPPED.find(x => x.id === 'shipped-burnban-update');

t('placeholders fill, escape, and leave blanks bracketed', () => {
  const v = B.resolveValues(burn, { county: 'Kaufman', effectiveDate: '2024-08-20', kbdiAvg: 590, kbdiMax: 697, kbdiWhen: 'over the weekend', worstArea: 'the northern half of the county', rhThreshold: 20, ercPct: 80, namingExamples: B.NAMING_EXAMPLES });
  const sit = burn.sections.find(s => s.id === 'situation');
  const html = B.fill(sit.body, burn, v, { html: true });
  assert.match(html, /effective August 20, 2024/);
  assert.match(html, /highest value is currently 697/);
  assert.match(html, /above average \(75-89th percentile\), which means that any fires that do start have the potential to become large wildfires with higher resistance to control/);
  assert.equal(B.fill('{county}', burn, { county: '<b>x</b>' }, { html: true }), '&lt;b&gt;x&lt;/b&gt;');
  assert.equal(B.fill('Email {signEmail}.', burn, {}, { html: false }), 'Email [Email for sign requests].');
  assert.match(B.fill('{violatorForm}', burn, { violatorForm: 'https://example.org/f' }, { html: true }), /^<a href="https:\/\/example.org\/f">/);
  assert.equal(B.fill('{violatorForm}', burn, { violatorForm: 'javascript:alert(1)' }, { html: true }), 'javascript:alert(1)');
  const list = B.fill('{namingExamples}', burn, v, { html: true });
  assert.equal((list.match(/<li>/g) || []).length, 3);
  assert.match(list, /\[City\] North/);
  // every placeholder used in the shipped templates is defined
  for (const tp of B.SHIPPED) for (const k of B.usedKeys(tp)) assert.ok(tp.placeholders.some(p => p.key === k), `${tp.id} uses {${k}} without defining it`);
});

t('no phone numbers or personal contact details in shipped templates', () => {
  const all = JSON.stringify(B.SHIPPED) + JSON.stringify(B.DEFAULT_SETTINGS);
  assert.doesNotMatch(all, /\d{3}[-. )]\d{3}[-. ]\d{4}/);
  assert.doesNotMatch(all, /@kaufmancounty|clickup/i);
  assert.doesNotMatch(all, /\u2014/);
});

t('audience filtering: each audience gets general sections and its own', () => {
  const each = B.plan(burn, ['fd', 'le'], 'each');
  assert.equal(each.length, 2);
  const fd = each[0].sections.map(s => s.id), le = each[1].sections.map(s => s.id);
  assert.ok(fd.includes('situation') && fd.includes('fd') && fd.includes('naming') && !fd.includes('le') && !fd.includes('dispatch'));
  assert.ok(le.includes('le') && le.includes('permits') && !le.includes('fd') && !le.includes('signs'));
  const all = B.plan(burn, ['fd', 'le'], 'all');
  assert.equal(all.length, 1); assert.equal(all[0].sections.length, burn.sections.length);
  const m = B.renderMessage(burn, { county: 'Kaufman' }, each[1].sections, { overrides: { permits: { off: true } } });
  assert.doesNotMatch(m.html, /Open Burn Permits/);
  assert.match(m.html, /Implications for Law Enforcement/);
});

t('exercise briefings carry EXERCISE in the subject and body', () => {
  const m = B.renderMessage(burn, {}, B.sectionsFor(burn, 'fd'), { exercise: true });
  assert.match(m.subject, /^EXERCISE: /);
  assert.ok(m.html.startsWith('<div') && (m.html.match(/EXERCISE EXERCISE EXERCISE/g) || []).length === 2);
  assert.ok(m.text.startsWith('EXERCISE EXERCISE EXERCISE'));
  const r = B.bulletinRow({ agencyId: 'a', title: 'Burn Ban Update', html: '<p>x</p><script>bad()</script>', exercise: true });
  assert.equal(r.title, 'EXERCISE: Burn Ban Update'); assert.equal(r.body_html, '<p>x</p>');
});

t('email file: headers, boundaries, base64 76, Bcc, UTF-8 subject, inline and attachments', () => {
  const subject = 'Prohibición de quemar: actualización del estado de la prohibición en el condado';
  const eml = B.buildEml({ from: { name: 'Fire Marshal', email: 'sender@example.org' }, to: [], bcc: ['a@example.org', 'b@example.org', 'not an email'], subject, html: '<p>Hola, información</p>', text: 'Hola, información',
    inline: [{ cid: 'logo1@emt', name: 'logo.jpg', type: 'image/jpeg', bytes: new Uint8Array(500).fill(7) }], attachments: [{ name: 'Burn Ban Flyer.pdf', type: 'application/pdf', bytes: new Uint8Array(3000).fill(1) }, { name: 'Volante en español.pdf', type: 'application/pdf', bytes: new Uint8Array(10) }], date: new Date(Date.UTC(2024, 7, 20, 15, 0, 0)), id: 'abc' });
  assert.ok(!/[^\r]\n/.test(eml), 'every line ends in CRLF');
  const msg = parseMime(eml);
  assert.equal(msg.headers['mime-version'], '1.0');
  assert.equal(msg.headers['x-unsent'], '1');
  assert.equal(msg.headers.to, '');
  assert.equal(msg.headers.bcc, 'a@example.org, b@example.org');
  assert.equal(msg.headers.date, 'Tue, 20 Aug 2024 15:00:00 +0000');
  assert.equal(msg.headers.from, '"Fire Marshal" <sender@example.org>');
  assert.equal(decodeWords(msg.headers.subject), subject);
  for (const l of eml.split('\r\n').filter(l => /^Subject:|^ =\?/.test(l))) assert.ok(l.replace(/^Subject: /, '').trim().length <= 75, 'encoded words at most 75');
  assert.match(msg.headers['content-type'], /^multipart\/mixed/);
  assert.ok(msg.closed);
  const rel = msg.parts[0]; assert.match(rel.headers['content-type'], /^multipart\/related/); assert.ok(rel.closed);
  const alt = rel.parts[0]; assert.match(alt.headers['content-type'], /^multipart\/alternative/);
  assert.equal(decodeB64(alt.parts[0].body).toString('utf8'), 'Hola, información');
  assert.match(decodeB64(alt.parts[1].body).toString('utf8'), /<p>Hola, información<\/p>/);
  assert.equal(rel.parts[1].headers['content-id'], '<logo1@emt>');
  assert.match(msg.parts[1].headers['content-disposition'], /attachment; filename="Burn Ban Flyer.pdf"/);
  assert.match(msg.parts[2].headers['content-disposition'], /filename\*=UTF-8''Volante%20en%20espa%C3%B1ol.pdf/);
  assert.equal(decodeB64(msg.parts[1].body).length, 3000);
  for (const lf of leaves(msg)) for (const l of lf.body.split('\r\n').filter(Boolean)) if (!l.startsWith('--')) assert.ok(l.length <= 76, `base64 line ${l.length}`);
  assert.ok(leaves(msg).some(lf => lf.body.split('\r\n')[0].length === 76), 'full lines are exactly 76');
  // without inline images or attachments it is a plain alternative
  const small = parseMime(B.buildEml({ subject: 'Plain', html: '<p>x</p>', text: 'x', bcc: [] }));
  assert.match(small.headers['content-type'], /^multipart\/alternative/); assert.equal(small.headers.subject, 'Plain'); assert.equal(small.headers.bcc, undefined);
  assert.equal(B.mailtoLink({ bcc: ['a@example.org'], subject: 'S', text: 'x'.repeat(3000) }), null);
  assert.match(B.mailtoLink({ bcc: ['a@example.org'], subject: 'S', text: 'Hi' }), /^mailto:\?bcc=a%40example.org&subject=S&body=Hi$/);
  assert.equal(B.base64(new TextEncoder().encode('Man')), 'TWFu'); assert.equal(B.base64(new TextEncoder().encode('Ma')), 'TWE=');
});

t('sanitizer keeps simple formatting and drops everything else', () => {
  assert.equal(B.sanitize('<p onclick="x()">Hi <b>there</b></p>'), '<p>Hi <b>there</b></p>');
  assert.equal(B.sanitize('<script>alert(1)</script><p>ok</p>'), '<p>ok</p>');
  assert.equal(B.sanitize('<style>p{}</style><iframe src="x"></iframe>text'), 'text');
  assert.equal(B.sanitize('<a href="javascript:alert(1)">x</a>'), 'x');
  assert.equal(B.sanitize('<a href="https://ex.org/?a=1&amp;b=2" target="_blank">x</a>'), '<a href="https://ex.org/?a=1&amp;b=2">x</a>');
  assert.equal(B.sanitize('<img src=x onerror=alert(1)>a'), 'a');
  assert.equal(B.sanitize('<div>one</div><div>two</div>'), '<p>one</p><p>two</p>');
  assert.equal(B.sanitize('1 < 2 & {county}'), '1 &lt; 2 &amp; {county}');
  assert.equal(B.sanitize('<ul><li>a<li>b</ul>'), '<ul><li>a<li>b</li></li></ul>');
  assert.equal(B.sanitize('<b>open'), '<b>open</b>');
  assert.equal(B.sanitize('<!-- c --><svg><script>x</script></svg>t'), 't');
  assert.equal(B.sanitize('<p>a<p>b'), '<p>a</p><p>b</p>');
  assert.equal(B.htmlToText('<p>A <a href="https://x.org">link</a></p><ul><li>one</li><li>two</li></ul><ol><li>x</li><li>y</li></ol>'), 'A link (https://x.org)\n\n* one\n* two\n\n1. x\n2. y');
});

t('ERC percentile to level and words', () => {
  assert.equal(B.levelOfPercentile(0).n, 1); assert.equal(B.levelOfPercentile(49).n, 1); assert.equal(B.levelOfPercentile(50).n, 2);
  assert.equal(B.levelOfPercentile(74).n, 2); assert.equal(B.levelOfPercentile(75).n, 3); assert.equal(B.levelOfPercentile(89).n, 3);
  assert.equal(B.levelOfPercentile(90).n, 4); assert.equal(B.levelOfPercentile(96).n, 4); assert.equal(B.levelOfPercentile(97).n, 5); assert.equal(B.levelOfPercentile(100).name, 'Extreme');
  assert.equal(B.levelOfPercentile(''), null); assert.equal(B.levelOfPercentile('x'), null);
  assert.equal(B.ercWords(80).band, '75-89th'); assert.equal(B.ercWords(80).description, 'above average');
  assert.equal(B.ercWords(98).band, '97+');
  assert.match(B.ercWords(30).meaning, /^\[/);
});

t('cell colors follow the reference thresholds, with a word', () => {
  assert.equal(B.CELL.temp(90).word, 'Critical'); assert.equal(B.CELL.temp(89).word, 'Below critical');
  assert.equal(B.CELL.rh(24).word, 'Critical'); assert.equal(B.CELL.rh(25).word, 'Elevated'); assert.equal(B.CELL.rh(29).word, 'Elevated'); assert.equal(B.CELL.rh(30).word, 'Below critical');
  assert.equal(B.CELL.wind20(20).word, 'Critical'); assert.equal(B.CELL.wind20(19).word, 'Below critical');
  assert.equal(B.CELL.kbdi(575).word, 'Drought'); assert.equal(B.CELL.kbdi(574).word, 'Below drought');
  assert.equal(B.CELL.pct(74).color, '#95b3d7'); assert.equal(B.CELL.pct(92).word, 'Level 4 Very High');
  assert.equal(B.CELL.temp(''), null);
  const a = { ...B.blankAnalysis('2023-08-22'), nfdrs: 4, wx: { tmax: 106, rhmin: 25, wind: 3, gust: '', wind20: 3, skyMin: 21, skyMax: 44, haines: 6, levels: {} } };
  const rows = B.analysisRows(a).wx;
  assert.equal(rows[0].cells[0].cell.word, 'Critical'); assert.equal(rows[1].cells[0].cell.word, 'Elevated');
  assert.equal(rows[2].cells[1].text, 'Gusts: N/A'); assert.equal(rows[4].cells[0].text, '21-44% Cloud Coverage');
  const html = B.analysisHtml(a, {});
  assert.match(html, /Level 4: Very High/); assert.match(html, /\[Critical\]/);
  assert.doesNotMatch(html, /<script/i);
});

t('KBDI trend is today minus the last saved analysis before today', () => {
  const saved = [{ date: '2023-08-20', fuel: { kbdiAvg: 740 } }, { date: '2023-08-21', fuel: { kbdiAvg: 752 } }, { date: '2023-08-22', fuel: { kbdiAvg: 999 } }, { date: '2023-08-19', fuel: { kbdiAvg: '' } }];
  assert.deepEqual(B.kbdiTrend('2023-08-22', 755, saved), { value: 3, text: '+3', from: '2023-08-21' });
  assert.equal(B.kbdiTrend('2023-08-21', 700, saved).text, '-40');
  assert.equal(B.kbdiTrend('2023-08-20', 700, saved), null);
  assert.equal(B.kbdiTrend('2023-08-22', '', saved), null);
});

t('NWS gridpoint: unit conversion and the local afternoon window', () => {
  // 2023-08-22 in Chicago (CDT, UTC-5). Afternoon window noon to 8 pm local = 17:00Z to 01:00Z.
  const props = {
    maxTemperature: { uom: 'wmoUnit:degC', values: [{ validTime: '2023-08-22T12:00:00+00:00/PT13H', value: 41.1 }, { validTime: '2023-08-23T12:00:00+00:00/PT13H', value: 30 }] },
    minRelativeHumidity: { uom: 'wmoUnit:percent', values: [{ validTime: '2023-08-22T12:00:00+00:00/PT13H', value: 25 }] },
    windSpeed: { uom: 'wmoUnit:km_h-1', values: [{ validTime: '2023-08-22T16:00:00+00:00/PT1H', value: 50 }, { validTime: '2023-08-22T17:00:00+00:00/PT2H', value: 9.656 }, { validTime: '2023-08-22T19:00:00+00:00/PT6H', value: 4.828 }, { validTime: '2023-08-23T01:00:00+00:00/PT3H', value: 80 }] },
    windGust: { uom: 'wmoUnit:km_h-1', values: [{ validTime: '2023-08-22T18:00:00+00:00/PT1H', value: null }] },
    twentyFootWindSpeed: { uom: 'wmoUnit:km_h-1', values: [{ validTime: '2023-08-22T20:00:00+00:00/PT1H', value: 4.828 }] },
    skyCover: { uom: 'wmoUnit:percent', values: [{ validTime: '2023-08-22T17:00:00+00:00/PT3H', value: 21 }, { validTime: '2023-08-22T20:00:00+00:00/PT5H', value: 44 }, { validTime: '2023-08-22T10:00:00+00:00/PT2H', value: 90 }] },
    hainesIndex: { values: [{ validTime: '2023-08-22T12:00:00+00:00/P1D', value: 6 }] },
  };
  const d = B.gridDay(props, '2023-08-22', 'America/Chicago');
  assert.equal(d.tmax, 106); assert.equal(d.rhmin, 25); assert.equal(d.wind, 6, 'the 50 km/h before noon and 80 km/h after 8 pm are outside the window');
  assert.equal(d.gust, null); assert.equal(d.wind20, 3); assert.equal(d.skyMin, 21); assert.equal(d.skyMax, 44); assert.equal(d.haines, 6);
  assert.deepEqual(d.missing, ['gust']);
  assert.equal(B.gridDay(props, '2023-08-23', 'America/Chicago').tmax, 86);
  assert.equal(B.isoHours('P1DT6H'), 30); assert.equal(B.isoHours('PT1H'), 1);
  assert.equal(Math.round(B.hourly({ uom: 'wmoUnit:m_s-1', values: [{ validTime: '2023-08-22T12:00:00+00:00/PT1H', value: 10 }] })[0].v), 22);
});

t('QR encoder: format and version bits, and the same symbols as the vendored library', () => {
  assert.equal(formatBits('M', 0), 0x5412); assert.equal(formatBits('L', 0), 0x77c4); assert.equal(formatBits('H', 0), 0x1689); assert.equal(formatBits('Q', 0), 0x355f);
  assert.equal(versionBits(7), 0x07c94);
  const ref = new Function('define', 'exports', 'module', `${fs.readFileSync(new URL('../vendor/qrcode.js', import.meta.url), 'utf8')};return qrcode;`)();
  let n = 0;
  for (const s of ['https://example.org/burn-ban', 'a', 'x'.repeat(150), 'y'.repeat(400)]) for (const e of ['L', 'M', 'Q', 'H']) {
    let r; try { r = ref(0, e); r.addData(s); r.make(); } catch { continue; }
    const q = encode(s, { ecl: e }); assert.equal(q.size, r.getModuleCount());
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) assert.equal(q.modules[y][x], r.isDark(y, x), `${s.slice(0, 10)} ${e} at ${y},${x}`);
    n++;
  }
  assert.ok(n >= 12);
  assert.equal(encode('https://example.org', { ecl: 'M' }).version, 2);
  assert.throws(() => encode('z'.repeat(3000), { ecl: 'H' }));
});

t('flyer text is correct UTF-8 in English and Spanish', () => {
  const f = B.flyerText('2024-08-20', '');
  assert.equal(f.en.begin.map(x => x[0]).join(''), 'Beginning August 20, 2024, no outdoor burning is allowed.');
  assert.equal(f.es.begin.map(x => x[0]).join(''), 'A partir del 20 de agosto de 2024, no se permite quemar al aire libre.');
  assert.equal(f.es.verify, 'Para verificar el estado de la prohibición de quemar, llame al:');
  assert.equal(f.es.scan, 'Escanee el código QR a continuación para obtener la información más actualizada sobre la quema al aire libre.');
  assert.equal(f.en.phone, '[Hotline number]');
  assert.equal(B.flyerText('2024-08-20', '555-0100').es.phone, '555-0100');
  const all = JSON.stringify(f);
  assert.doesNotMatch(all, /Ã|�|<r|6on|ﬁ/);
  const html = B.flyerHtml({ date: '2024-08-20', hotline: '', qrUrl: 'https://example.org' });
  assert.match(html, /PROHIBICIÓN DE/); assert.match(html, /<svg[^>]*QR code/); assert.match(html, /No burning/);
  assert.match(B.SPANISH_NOTE, /Spanish speaker/);
});

t('PDF writer: valid structure, WinAnsi text, xref offsets', () => {
  const check = (bytes) => {
    const s = Buffer.from(bytes).toString('latin1');
    assert.ok(s.startsWith('%PDF-1.4')); assert.ok(s.trimEnd().endsWith('%%EOF'));
    const sx = +s.match(/startxref\n(\d+)/)[1]; assert.equal(s.slice(sx, sx + 4), 'xref');
    const rows = s.slice(sx).split('\n').slice(2).filter(l => / 00000 n $/.test(l));
    rows.forEach((l, i) => { const off = +l.slice(0, 10); assert.equal(s.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`); });
    return s;
  };
  const fl = check(B.flyerPdf({ date: '2024-08-20', hotline: '', qrUrl: 'https://example.org/q' }));
  assert.match(fl, /\(PROHIBICI\\323N DE\)/);
  assert.match(fl, /informaci\\363n m\\341s/);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 20, 0, 30, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
  assert.deepEqual(B.jpegInfo(jpeg), { h: 20, w: 30, comps: 3 });
  const a = { ...B.blankAnalysis('2023-08-22'), nfdrs: 4, response: { category: 'Proactive Response', actions: ['Staff one brush truck from 12 pm to 6 pm.'], reasons: [] } };
  const fw = check(B.analysisPdf(a, { fires: [{ id: 'f1', name: 'Test Fire', start: '2023-07-27T16:03', acres: 20, approx: true }], images: { photos: { f1: jpeg } }, exercise: true }));
  assert.match(fw, /\(Level 4: Very High\)/); assert.match(fw, /EXERCISE EXERCISE EXERCISE/); assert.match(fw, /\/Subtype \/Image \/Width 30 \/Height 20/);
  assert.match(fw, /07\/27\/2023 at 4:03 p.m./);
  assert.equal(B.textWidth('Ó', 10, true), B.textWidth('O', 10, true));
});

t('lists: CSV round trip, reach without duplicates', () => {
  const lists = [{ name: 'Fire Departments', audience: 'fd', entries: [{ org: 'Station "A", East', role: 'Chief', email: 'a@example.org', inSystem: '' }, { org: 'B', email: 'A@example.org' }, { org: 'C', inSystem: 'Duty Officer', ref: { kind: 'agency', id: 'u1', label: 'C' } }] }];
  const csv = B.listsCsv(lists); const back = B.listsFromCsv(csv, () => 'id');
  assert.equal(back.lists[0].entries[0].org, 'Station "A", East'); assert.equal(back.lists[0].entries[2].ref.id, 'u1');
  const r = B.reach(lists); assert.equal(r.emails.length, 1); assert.deepEqual(r.names, ['Duty Officer']); assert.deepEqual(r.agencies, [{ id: 'u1', label: 'C' }]);
  assert.match(B.toCsv([['=SUM(A1)']]), /^"'=SUM/);
  assert.throws(() => B.listsFromCsv('a,b\n1,2'));
});

t('significant fires: prefill from an incident and defaults to this year', () => {
  const inc = { id: 'i1', name: 'CR 110 Fire', startedAt: '2023-08-06T23:34:00.000Z', exercise: false };
  const depts = [{ name: 'Elmo VFD', short: 'Elmo', units: [{ id: 'u1', name: 'B11', type: 'e6' }, { id: 'u2', name: 'T11', type: 'tts' }, { id: 'u3', name: 'E11', type: 'e1' }] }];
  const f = B.sigfireFromIncident(inc, { depts, statuses: [{ unitId: 'u1', incidentId: 'i1', status: 'committed' }, { unitId: 'u2', incidentId: 'i1', status: 'committed' }], mutual: [{ incidentId: 'i1', direction: 'in', agency: 'TAMFS' }] });
  assert.equal(f.name, 'CR 110 Fire'); assert.equal(f.brush, '1'); assert.equal(f.tenders, '1'); assert.equal(f.engines, '0');
  assert.equal(f.departments, 'Elmo, TAMFS'); assert.equal(f.units, 'B11, T11'); assert.equal(f.incidentId, 'i1');
  const list = [{ id: 'a', start: '2023-07-27T16:03' }, { id: 'b', start: '2022-07-01T10:00' }, { id: 'c', start: '2023-08-01T10:00', exercise: true }];
  assert.deepEqual(B.defaultFires(list, '2023-08-22').map(x => x.id), ['a']);
  assert.deepEqual(B.defaultFires(list, '2023-08-22', true).map(x => x.id), ['a', 'c']);
  assert.match(B.sigfiresCsv(list), /^name,start,acres/);
  assert.equal(B.fireWhen('2023-07-27T16:03'), '07/27/2023 at 4:03 p.m.'); assert.equal(B.fireWhen('2023-08-17T02:39'), '08/17/2023 at 2:39 a.m.');
});

t('briefing log text never claims delivery and marks typed names', () => {
  const s = B.briefingLogText({ subject: 'Burn Ban Update', methods: ['eml', 'insystem'], lists: [{ name: 'Fire Departments' }], count: 12, by: 'Pat', exercise: true });
  assert.match(s, /^EXERCISE: /); assert.match(s, /by Pat \(typed\)/); assert.match(s, /does not send email/); assert.doesNotMatch(s, /delivered|sent to/i);
  assert.equal(B.dayDate('2023-08-22'), 'Tuesday, August 22, 2023');
  assert.ok(B.missingTable({ message: 'relation "public.bulletins" does not exist' }));
  assert.ok(B.missingTable({ code: 'PGRST205', message: 'Could not find the table' }));
});

console.log(`briefings: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
