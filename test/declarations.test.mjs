// Declarations page: the 418.108 clocks (seven days from signature,
// continuation, 60-hour fireworks rule), burn ban 90 days, status text,
// templates, CSV, calendar, PDF and the Wildland Fire migration.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/decllib.js');
const S = await import('../js/sitreplib.js');
const P = await import('../js/pdflib.js');
const M = await import('../js/declmigrate.js');
const store = await import('../js/store.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const H = 3600000, D = 24 * H;
const t0 = Date.parse('2026-12-10T18:00:00Z');
const iso = (n) => new Date(n).toISOString();
const base = { id: 'd1', createdAt: iso(t0 - 10 * D), updatedAt: iso(t0 - 10 * D), deletedAt: null };

// ── kinds stay compatible ──
ok(['county', 'city', 'governor', 'emergency', 'major', 'sba'].every(k => S.DECL_KINDS[k]?.label) && S.DECL_KINDS.county.local && S.DECL_KINDS.city.local, 'the Situation Report kinds are all still there');
ok(S.DECL_KINDS === L.DECL_KINDS && S.declEnds === L.declEnds && S.expiring === L.expiring, 'sitreplib re-exports the same rules');
ok(L.DECL_KINDS.burnban.authority.includes('352.081') && L.DECL_KINDS.fireworks.authority.includes('352.051') && !L.DECL_KINDS.burnban.local, 'burn ban and fireworks orders are new kinds, not local declarations');

// ── seven-day clock starts at signature ──
const draft = { ...base, ...L.newDeclaration({ kind: 'county', hazard: 'wildfire', jurisdiction: 'Kaufman' }), id: 'd1', sentAt: iso(t0 - 5 * D), filedAt: iso(t0 - 5 * D) };
ok(L.declEnds(draft) === null && !L.declActive(draft, t0) && L.clocks(draft, t0)[0].state === 'not-running', 'no clock before signature, even if sent or filed');
const signed = { ...draft, signedAt: iso(t0 - 2 * D) };
ok(L.declEnds(signed) === iso(t0 + 5 * D), 'lapses seven days after signature');
ok(L.declActive(signed, t0) && !L.expiring(signed, t0), 'in effect and not yet lapsing');
const near = { ...draft, signedAt: iso(t0 - 7 * D + 10 * H) };
ok(L.expiring(near, t0) && L.hoursLeft(near, t0) === 10 && L.clocks(near, t0)[0].state === 'warn', 'warned within 24 hours of lapse');
ok(/Warning: Lapses in 10 hours/.test(L.statusText(near, t0)) && /unless the Commissioners Court consents/.test(L.statusText(near, t0)), 'status text warns and names the court');
const gone = { ...draft, signedAt: iso(t0 - 8 * D) };
ok(!L.declActive(gone, t0) && L.declStatus(gone, t0) === 'lapsed' && L.statusLabel(gone, t0) === 'Lapsed' && /^Lapsed /.test(L.statusText(gone, t0)) && L.clocks(gone, t0)[0].state === 'lapsed', 'shows Lapsed after seven days');

// ── continuation with consent ──
const cont = { ...gone, signedAt: iso(t0 - 6 * D), renewals: [{ at: iso(t0 - D), consentAt: iso(t0 - D), until: iso(t0 + 30 * D), order: 'Order 2026-12', body: 'Commissioners Court', by: 'Clerk' }] };
ok(L.declEnds(cont) === iso(t0 + 30 * D) && L.declStatus(cont, t0) === 'continued' && L.clocks(cont, t0)[0].label === 'Continued to', 'continuation moves the end to the date the court set');
const city = { ...cont, kind: 'city', renewals: [] , signedAt: iso(t0 - D) };
ok(L.declEnds(city) === iso(t0 + 6 * D) && /City Council/.test(L.statusText(city, t0)), 'a city declaration has the same seven days, continued by the city council');

// ── 60-hour fireworks rule ──
const fw = { ...signed, signedAt: iso(t0 - 20 * H) };
ok(L.fireworksOn(fw) && L.fireworksEnds(fw) === iso(t0 + 40 * H), 'fireworks clause: 60 hours from signature');
ok(L.clocks(fw, t0).map(c => c.key).join() === 'seven,sixty', 'both clocks shown');
ok(!L.fireworksOn({ ...fw, clauses: { ...fw.clauses, fireworks: false } }) && L.fireworksEnds({ ...fw, clauses: { fireworks: false } }) === null, 'no 60-hour clock without the clause');
ok(L.fireworksEnds({ ...fw, fireworksExtension: { requestedAt: iso(t0), grantedAt: iso(t0), until: iso(t0 + 5 * D) } }) === iso(t0 + 5 * D), "the governor's extension moves the fireworks end");
ok(L.fireworksEnds({ ...fw, fireworksExtension: { requestedAt: iso(t0) } }) === iso(t0 + 40 * H), 'a request alone does not');
ok(L.clocks({ ...fw, signedAt: iso(t0 - 61 * H) }, t0)[1].state === 'lapsed' && L.clocks({ ...fw, signedAt: iso(t0 - 61 * H) }, t0)[0].state === 'running', 'fireworks lapses at 60 hours while the declaration runs on');

// ── burn ban 90 days ──
const ban = { ...base, ...L.newDeclaration({ kind: 'burnban', hazard: 'drought', jurisdiction: 'Kaufman' }), id: 'b1', signedAt: iso(t0 - 10 * D) };
ok(L.declEnds(ban) === iso(t0 + 80 * D) && L.banEnds(ban.signedAt) === iso(t0 + 80 * D), 'burn ban ends 90 days after adoption');
ok(L.declActive(ban, t0) && !L.expiring(ban, t0) && L.statusLabel(ban, t0) === 'Adopted, in effect', 'burn ban in effect; not on the local lapse warning');
ok(L.declStatus({ ...ban, signedAt: iso(t0 - 91 * D) }, t0) === 'lapsed' && L.statusLabel({ ...ban, signedAt: iso(t0 - 91 * D) }, t0) === 'Expired', 'burn ban shows Expired after 90 days');
ok(L.declEnds({ ...ban, until: iso(t0 + 5 * D) }) === iso(t0 + 5 * D), 'an earlier end date on the order wins');
ok(L.declGaps({ ...ban, until: iso(t0 + 100 * D) }).some(g => /more than 90 days/.test(g)), 'warns when the end is past 90 days');

// ── burn ban and fireworks order flow: prepared, attorney review, agenda, adopted by court order ──
const o0 = { ...base, ...L.newDeclaration({ kind: 'burnban', hazard: 'drought', jurisdiction: 'Kaufman' }), id: 'o1' };
ok(o0.preparedTitle === 'County Fire Marshal' && L.isCourtOrder(o0) && !L.isCourtOrder(signed) && L.declStatus(o0, t0) === 'draft', 'a new burn ban starts as a draft, prepared by the County Fire Marshal');
const o1 = { ...o0, preparedAt: iso(t0 - 5 * D), preparedBy: 'Fire Marshal Ray' };
ok(L.declStatus(o1, t0) === 'prepared' && L.declGaps(o1, { now: t0 }).some(g => /Not yet sent to the county attorney/.test(g)), 'prepared, not yet sent to the attorney');
const o2 = { ...o1, attorneyReview: { sentAt: iso(t0 - 4 * D) } };
ok(L.declStatus(o2, t0) === 'review' && L.statusLabel(o2, t0) === 'With the county attorney', 'with the county attorney');
const o3 = { ...o2, attorneyReview: { ...o2.attorneyReview, reviewedAt: iso(t0 - 3 * D), reviewer: 'C. Attorney', result: 'returned', comments: 'Fix exceptions' } };
ok(L.declStatus(o3, t0) === 'returned' && L.declGaps(o3).some(g => /Returned by the county attorney/.test(g)) && /DRAFT, NOT REVIEWED/.test(L.docText(L.buildDoc(o3))), 'returned with changes keeps DRAFT');
const o4 = { ...o3, attorneyReview: { ...o3.attorneyReview, result: 'approved', comments: '' }, agendaAt: iso(t0 + D) };
ok(L.attorneyApproved(o4) && L.declStatus(o4, t0) === 'agenda' && L.statusLabel(o4, t0) === 'On the court agenda', 'approved and on the agenda');
ok(L.buildDoc(o4).reviewed && !/DRAFT, NOT REVIEWED/.test(L.docText(L.buildDoc(o4))) && /Reviewed by the County Attorney: C\. Attorney, approved/.test(L.docText(L.buildDoc(o4))) && /Prepared by: Fire Marshal Ray, County Fire Marshal/.test(L.docText(L.buildDoc(o4))), 'approval on THIS order clears DRAFT; prepared and reviewed lines print');
ok(!L.buildDoc({ ...o0, id: 'o9' }, { reviews: { burnban: { name: 'X', date: 'y', version: 1 } } }).reviewed, 'a per-device template review does not clear an order: only its own approval does');
ok(L.declEnds(o4) === null && !L.declActive(o4, t0) && L.icsFor([o4], { now: t0 }).includes('UID:agenda-o1@emtoolkit'), 'no clock before adoption; the agenda meeting goes in the calendar');
const o5 = { ...o4, signedAt: iso(t0 - 2 * D), adoptedAt: iso(t0 - 2 * D), number: 'Court Order 2026-41' };
ok(L.declEnds(o5) === iso(t0 + 88 * D) && L.statusLabel(o5, t0) === 'Adopted, in effect', 'clock starts at adoption by the court: 90 days');
ok(L.declGaps(o5).some(g => /Not yet filed with the County Clerk/.test(g)) && !L.declGaps(o5).some(g => /signing official|attorney/.test(g)), 'after adoption: filing and publicity gaps, no judge signature gap');
ok(/adopted by the Commissioners Court \(Court Order 2026-41\)/.test(L.logText('signed', o5)) && /approved by the county attorney \(C\. Attorney, name typed, not verified\)/.test(L.logText('approved', o4)) && /prepared by Fire Marshal Ray, County Fire Marshal \(name typed, not verified\)/.test(L.logText('prepared', o1)), 'log text for each order step');
ok(/ADOPTED by the Commissioners Court of Kaufman County on the .* Court Order 2026-41\./.test(L.docText(L.buildDoc(o5))), 'order number on the adopted line');
ok(L.statusLabel({ ...o5, endedAt: iso(t0) }, t0) === 'Rescinded' && /rescinded by the Commissioners Court/.test(L.logText('ended', { ...o5, endedAt: iso(t0) })), 'rescinded');
ok(L.statusLabel({ ...o5, signedAt: iso(t0 - 91 * D), until: null }, t0) === 'Expired', 'expired after 90 days');
const fwo = { ...o5, kind: 'fireworks', until: iso(t0 + 3 * D) };
ok(L.declStatus({ ...fwo, signedAt: null }, t0) === 'agenda' && L.declEnds(fwo) === iso(t0 + 3 * D), 'fireworks order uses the same flow; ends at the end of its period');
const orow = L.csvRows([o5])[1], oh = L.CSV_HEAD;
ok(orow[oh.indexOf('Prepared by')] === 'Fire Marshal Ray, County Fire Marshal' && orow[oh.indexOf('Attorney review')] === 'approved' && orow[oh.indexOf('Court agenda')] === o5.agendaAt, 'CSV carries preparation, review and agenda');

// ── status, gaps, ending ──
ok(L.declStatus(draft, t0) === 'sent' && L.declStatus({ ...draft, sentAt: null, filedAt: null }, t0) === 'draft', 'draft and sent');
ok(L.declStatus({ ...signed, filedAt: iso(t0), publicizedAt: iso(t0) }, t0) === 'published' && L.declStatus({ ...signed, filedAt: null }, t0) === 'signed', 'signed, filed and published');
const ended = { ...signed, endedAt: iso(t0 - H) };
ok(L.declStatus(ended, t0) === 'ended' && !L.declActive(ended, t0) && L.clocks(ended, t0)[0].state === 'stopped', 'an ended declaration stops its clocks');
const g1 = L.declGaps({ ...signed, filedAt: null, signer: '' }, { reviewed: false, now: t0 });
ok(g1.some(g => /County Clerk \(418\.108\(c\)\)/.test(g)) && g1.some(g => /Publicity/.test(g)) && g1.some(g => /No signing official/.test(g)) && g1.some(g => /not reviewed/.test(g)), 'gaps: filing, publicity, signer, review');
ok(L.declGaps({ ...ended, termination: { filedAt: iso(t0) } }).some(g => /Publicity for the termination/.test(g)) && !L.declGaps({ ...ended, termination: { filedAt: iso(t0) } }).some(g => /Termination order not yet filed/.test(g)), 'termination filing and publicity tracked');
ok(L.leftText(2 * D + 3 * H) === '2 days 3 hours' && L.leftText(H + 60000) === '1 hour 1 minute' && L.leftText(0) === 'none', 'time left in plain words');

// ── templates ──
ok(L.templateId(signed) === 'county-wildfire' && L.templateId({ ...signed, kind: 'city', hazard: 'flood' }) === 'city-flood' && L.templateId(ban) === 'burnban' && L.templateId(signed, 'renewal') === 'renewal-county' && L.templateId(signed, 'termination') === 'termination-county', 'template picked by kind, hazard and document');
const wf = L.buildDoc({ ...signed, signer: 'Jane Doe', basis: 'KBDI 704' });
const wtx = L.docText(wf);
ok(wf.title === 'DISASTER DECLARATION RELATED TO RISK OF WILDFIRES' && /Kaufman County has not had rainfall for an extended period of time, creating hot and dry conditions \(KBDI 704\); and/.test(wtx), 'wildfire uses the old tool text with the conditions relied on');
ok(wtx.includes('to the extent that a declaration includes a restriction on fireworks, any part that exceeds the restrictions authorized by Local Government Code § 352.051 is only effective for 60 hours, unless the county judge requests and the governor authorizes an extension of the broader fireworks restriction.'), 'fireworks 60-hour WHEREAS word for word');
ok(wtx.includes('in no instance will this declaration continue for more than seven days without being authorized by the County Commissioners Court, or in the event the declaration pertains to fireworks, no more than 60 hours unless an extension of the restriction on fireworks has been received from the governor.'), 'seven-day proclaimed clause word for word');
ok(wtx.includes('curtailing the practice of outdoor burning, and the sale and use of all fireworks,') && /Class C misdemeanor by a fine not to exceed \$500\.00\.$/m.test(wtx) && !/418\.108\(f\)/.test(wtx), 'purpose clause and default penalty; no evacuation clause unless chosen');
const wf2 = L.docText(L.buildDoc({ ...signed, clauses: { burning: true, fireworks: false, evacuation: true, ingress: true, plan418173: true } }));
ok(/418\.108\(f\)/.test(wf2) && /418\.108\(g\)/.test(wf2) && /not to exceed \$1,000\.00 or confinement in jail for a term not to exceed 180 days, whichever is greater/.test(wf2) && !/60 hours/.test(wf2), 'optional clauses: evacuation, ingress, 418.173 penalty; no fireworks text when off');
const fl = L.docText(L.buildDoc({ ...signed, kind: 'city', hazard: 'flood', signerTitle: 'Mayor' }));
ok(/CITY OF KAUFMAN/.test(fl) && /flooding/.test(fl) && /gives the mayor the power/.test(fl) && /unless the city council consents/.test(fl) && /City Secretary/.test(fl) && !/fireworks/.test(fl), 'city flood template: mayor, council, city secretary; no fireworks');
const bb = L.docText(L.buildDoc(ban));
ok(/352\.081/.test(bb) && /\[average KBDI\]/.test(bb) && /TEMPLATE FOR COUNTY ATTORNEY REVIEW/.test(bb) && /Precinct 4/.test(bb), 'burn ban order cites 352.081 and leaves blanks for the attorney');
ok(/352\.051/.test(L.docText(L.buildDoc({ ...ban, kind: 'fireworks' }))), 'fireworks order cites 352.051');
ok(/ORDER CONSENTING TO THE CONTINUATION/.test(L.docText(L.buildDoc(cont, { doc: 'renewal' }))) && /ORDER TERMINATING/.test(L.docText(L.buildDoc(ended, { doc: 'termination' }))), 'continuation and termination documents');
ok(/DRAFT, NOT REVIEWED/.test(wtx) && !wf.reviewed, 'not reviewed until a review is recorded');
const rv = L.buildDoc(signed, { reviews: { 'county-wildfire': { name: 'A. Attorney', date: '2026-12-01', typed: true, version: L.TEMPLATE_VERSION } } });
ok(rv.reviewed && !/DRAFT, NOT REVIEWED/.test(L.docText(rv)), 'a typed review for that template clears the draft mark');
ok(!L.buildDoc(signed, { reviews: { 'county-wildfire': { name: 'A', date: '2026-01-01', version: 0 } } }).reviewed && !L.buildDoc(ban, { reviews: { 'county-wildfire': { name: 'A', date: 'x', version: 1 } } }).reviewed, 'a review of another template or an old version does not count');
ok(!/—/.test(wtx + bb + fl), 'no em dashes in template text');

// ── PDF ──
const pdf = L.declPdf({ ...signed, exercise: true });
ok(pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF') && P.pdfBytes(pdf)[0] === 0x25 && P.pdfBytes(pdf)[1] === 0x50, 'PDF bytes start with %PDF');
ok(pdf.includes('(EXERCISE) Tj') && pdf.includes('EXERCISE ONLY - NOT AN OFFICIAL DOCUMENT') && pdf.includes('DRAFT, NOT REVIEWED'), 'exercise watermark and draft mark on the PDF');
ok(pdf.includes('(\\247)') && !pdf.includes('§') && /^[\x00-\x7f]*$/.test(pdf), 'section sign in WinAnsi; file is plain bytes');
const pages = (pdf.match(/\/Type \/Page /g) || []).length, xref = +pdf.match(/startxref\n(\d+)/)[1];
ok(pages >= 2 && pdf.slice(xref, xref + 4) === 'xref' && pdf.includes(`/Count ${pages}`), 'multi-page PDF with a valid xref offset');
const parentOk = [...pdf.matchAll(/\/Parent (\d+) 0 R/g)].every(m => new RegExp(`\\n${m[1]} 0 obj\\n<< /Type /Pages`).test(pdf));
ok(parentOk, 'every page points at the page tree');
ok(!L.declPdf(signed, { reviews: { 'county-wildfire': { name: 'A', date: 'd', version: 1 } } }).includes('DRAFT, NOT REVIEWED') && !L.declPdf(signed).includes('(EXERCISE) Tj'), 'no marks on a reviewed real document');
ok(L.fileName({ ...signed, exercise: true }, 'pdf') === `EXERCISE-kaufman-county-${new Date(signed.signedAt).getFullYear()}-12-08.pdf`, 'file name with the EXERCISE prefix');
ok(P.wrap([{ t: 'a '.repeat(200), b: false }], 11, 468).every(l => l.reduce((w, r) => w + P.textWidth(r.t, 11), 0) <= 468), 'wrapped lines fit the margins');

// ── CSV and calendar ──
const rows = L.csvRows([signed, ban, { ...ban, id: 'x', deletedAt: iso(t0) }], { incidents: {}, now: t0 });
ok(rows.length === 3 && rows[0][0] === 'Kind' && rows[1][0] === 'County disaster declaration' && rows[2][5] === 'Adopted, in effect', 'CSV: one row each, deleted left out');
const csv = L.toCsv([['a"b', 'c,d']]);
ok(csv === '"a""b","c,d"\r\n', 'CSV quoting');
const ics = L.icsFor([{ ...fw, exercise: true, hearingAt: iso(t0 + D) }, ban, draft], { now: t0 });
ok(/UID:seven-d1@emtoolkit/.test(ics) && /UID:sixty-d1@emtoolkit/.test(ics) && /UID:hearing-d1@emtoolkit/.test(ics) && /UID:end-b1@emtoolkit/.test(ics), 'calendar: lapse, fireworks end, renewal hearing, burn ban end');
ok(/SUMMARY:\[EXERCISE\] Kaufman County/.test(ics) && (ics.match(/TRIGGER:-PT12H/g) || []).length === 4 && ics.includes('\r\n'), 'exercise prefix and alarms 12 h before');
ok(!/d1@emtoolkit[\s\S]*d1@emtoolkit[\s\S]*d1@emtoolkit[\s\S]*d1@emtoolkit/.test(L.icsFor([draft], { now: t0 })), 'an unsigned declaration has no lapse event');

// ── migration ──
mem.clear();
const old = [
  { id: 'a1', agencyId: null, county: 'Kaufman', judge: 'J. Judge', judgeEmail: 'j@x.test', basis: 'KBDI 704', burning: true, fireworks: true, plan418173: false, evacuation: true, ingress: false, sentAt: '2026-08-01T12:00:00.000Z', sentTo: 'j@x.test', signedAt: '2026-08-01T15:00:00.000Z', signedBy: 'EMC', filedAt: '', filedBy: '', publicizedAt: '', publicizedBy: '', rescindedAt: '', exercise: false, createdAt: '2026-08-01T10:00:00.000Z', updatedAt: '2026-08-01T15:00:00.000Z' },
  { id: 'a2', county: 'Rockwall', judge: '', burning: false, fireworks: false, signedAt: '', rescindedAt: '2026-08-03T00:00:00.000Z', exercise: true, createdAt: '2026-08-02T10:00:00.000Z', updatedAt: '2026-08-03T00:00:00.000Z' },
];
localStorage.setItem('wfms.declarations.v1', JSON.stringify(old));
const before = localStorage.getItem('wfms.declarations.v1');
const m1 = M.mapOld(old[0], { migratedAt: iso(t0) });
ok(m1.kind === 'county' && m1.hazard === 'wildfire' && m1.jurisdiction === 'Kaufman' && m1.signer === 'J. Judge' && m1.signerEmail === 'j@x.test' && m1.clauses.fireworks && m1.clauses.evacuation && !m1.clauses.ingress && m1.filedAt === null && m1.src === 'wfms' && m1.srcId === 'a1' && m1.legacy.id === 'a1', 'mapping: fields, clauses, empty strings to null, source and old id');
ok(M.mapOld(old[1]).endedAt === '2026-08-03T00:00:00.000Z' && M.mapOld(old[1]).exercise && !M.mapOld(old[1]).clauses.burning, 'rescinded maps to ended; exercise kept');
const r1 = M.migrateWfmsDeclarations({ now: iso(t0) });
const got = store.list('declarations');
ok(r1.imported === 2 && r1.skipped === 0 && got.length === 2, 'imports each old declaration');
const k = got.find(d => d.srcId === 'a1');
ok(k.createdAt === '2026-08-01T10:00:00.000Z' && k.updatedAt === '2026-08-01T15:00:00.000Z' && /^[0-9a-f-]{36}$/.test(k.id) && L.declEnds(k) === '2026-08-08T15:00:00.000Z', 'keeps its times, gets a UUID, and its seven-day clock');
ok(store.list('log').length === 2 && store.list('log').every(l => l.incidentId === null && /Brought in from Wildland Fire/.test(l.text)) && store.list('log').some(l => l.exercise && /^EXERCISE/.test(l.text)), 'one day-to-day log entry each');
ok(Array.isArray(store.backup().collections.declarations) && store.backup().collections.declarations.length === 2, 'Backup includes the declarations collection');
const r2 = M.migrateWfmsDeclarations({ now: iso(t0 + H) });
ok(r2.imported === 0 && r2.skipped === 2 && store.list('declarations').length === 2, 'running again imports nothing');
store.remove('declarations', k.id);
ok(M.migrateWfmsDeclarations().imported === 0, 'a removed import does not come back');
ok(localStorage.getItem('wfms.declarations.v1') === before, 'old key left exactly as it was');
mem.clear();
localStorage.setItem('anchorpoint.declaration.v1', JSON.stringify({ county: 'Ellis', issued: '2026-07-01T12:00:00.000Z' }));
const r3 = M.migrateWfmsDeclarations();
ok(r3.imported === 1 && store.list('declarations')[0].signedAt === '2026-07-01T12:00:00.000Z' && store.list('declarations')[0].jurisdiction === 'Ellis', 'earlier single declaration: issued becomes signed');
ok(M.migrateWfmsDeclarations().imported === 0, 'single declaration imported once');
mem.clear();
ok(M.migrateWfmsDeclarations().found === 0, 'nothing to import when the old tool was never used');

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
