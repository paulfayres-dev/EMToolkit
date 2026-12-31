// Risk management: likelihood bands, worst-impact consequence, L x C regions, ALARP rules,
// treatment strategy, residual risk, money estimates, hira migration, NRI parsing and CSV.
import { readFileSync } from 'node:fs';
const L = await import('../js/risklib.js');
const H = await import('../js/hiralib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

// likelihood from annual frequency
ok(L.suggestLikelihood(2) === 5 && L.suggestLikelihood(1.01) === 5, 'more than once a year is almost certain (5)');
ok(L.suggestLikelihood(1) === 4 && L.suggestLikelihood(0.5) === 4 && L.suggestLikelihood(1 / 3) === 4, 'once in 1 to 3 years is likely (4)');
ok(L.suggestLikelihood(0.2) === 3 && L.suggestLikelihood(0.1) === 3, 'once in 3 to 10 years is possible (3)');
ok(L.suggestLikelihood(0.05) === 2 && L.suggestLikelihood(0.01) === 2, 'once in 10 to 100 years is unlikely (2)');
ok(L.suggestLikelihood(0.005) === 1, 'rarer than once in 100 years is rare (1)');
ok(L.suggestLikelihood(null) === null && L.suggestLikelihood('') === null && L.suggestLikelihood(0) === null && L.suggestLikelihood('x') === null, 'no suggestion without a usable frequency');
ok(L.LIKELIHOOD.length === 5 && L.LIKELIHOOD.every(l => l.band), 'every likelihood level has a stated band');

// consequence = worst enabled impact
const oc = L.overallConsequence({ life: 2, property: 4, financial: 4, trust: 1 }, ['life', 'property', 'financial', 'trust']);
ok(oc.c === 4 && oc.keys.join() === 'property,financial', 'overall consequence is the worst impact (not the average), with which types set it');
ok(L.overallConsequence({ life: 2, financial: 5 }, ['life']).c === 2, 'a disabled impact type does not count');
ok(L.overallConsequence({}, L.IMPACT_KEYS).c === null, 'no consequence when nothing is scored');
ok(L.IMPACTS.length === 8 && L.IMPACTS.every(i => i.scale.length === 5) && L.LIFELINES.length === 8, 'eight impact types, each with a written 1 to 5 scale; eight lifelines');
ok(L.enabledImpacts({ profile: 'business' }).includes('financial') && !L.enabledImpacts({ profile: 'le' }).includes('environment'), 'profiles set the default impact types');
ok(L.enabledImpacts({ impacts: { financial: true } }).join() === 'financial', 'an agency can turn impact types on or off');

// score and regions
ok(L.score(3, 4) === 12 && L.score(5, 5) === 25 && L.score(null, 3) === null, 'score = L x C');
ok(L.region(15).k === 'intolerable' && L.region(14).k === 'alarp' && L.region(5).k === 'alarp' && L.region(4).k === 'acceptable' && L.region(null) === null, 'default regions: 15+ intolerable, 5 to 14 ALARP, below 5 broadly acceptable');
const T = { intolerable: 20, acceptable: 8 };
ok(L.region(16, T).k === 'alarp' && L.region(20, T).k === 'intolerable' && L.region(6, T).k === 'acceptable', 'custom thresholds');
ok(L.thresholdProblem({ intolerable: 10, acceptable: 12 }) && L.thresholdProblem({ intolerable: 30, acceptable: 4 }) && !L.thresholdProblem(T), 'threshold checks');
ok(L.thresholds({ intolerable: 4, acceptable: 9 }).intolerable === 15, 'bad thresholds fall back to the defaults');

// risk records and ALARP
const S = { profile: 'em', th: L.DEFAULT_THRESHOLDS };
const risk = (o) => ({ ...L.blankRisk({ key: 'flood', label: 'Flood' }), id: 'r1', ...o });
const r1 = risk({ L: 4, cons: { life: 3, property: 4 } });
let f = L.riskFigures(r1, S);
ok(f.inherent === 16 && f.inhRegion.k === 'intolerable' && f.current === 16 && !f.resSet, 'inherent score and region');
const r2 = risk({ L: 4, cons: { life: 3, property: 4 }, resL: 2, resC: 4 });
f = L.riskFigures(r2, S);
ok(f.residual === 8 && f.resRegion.k === 'alarp' && f.current === 8 && f.change === 8 && f.inherent === 16, 'residual vs inherent: current uses the residual, change shown');
const cAdopt = { id: 'c1', riskId: 'r1', text: 'Elevate the lift station', level: 'engineering', decision: 'adopt', status: 'inplace', effectL: 1, effectC: 1 };
const cOpen = { id: 'c2', riskId: 'r1', text: 'Buyouts in the floodway', level: 'elimination', decision: '' };
const cRejNo = { id: 'c3', riskId: 'r1', text: 'Levee', level: 'engineering', decision: 'reject', justification: '' };
const cRejOk = { ...cRejNo, justification: 'Cost of 40 million dollars against an avoided loss of 50 thousand a year: grossly disproportionate.' };
ok(L.controlProblems(cRejNo).some(p => /justification/.test(p)) && !L.controlProblems(cRejOk).length, 'a rejected control requires a written justification');
ok(L.controlProblems({ text: 'x', status: 'rejected' }).length === 1, 'status rejected also needs the justification');
ok(L.alarpProblems(r2, [cAdopt, cOpen], S).some(p => /not decided/.test(p)), 'cannot demonstrate ALARP while a candidate control is undecided');
ok(L.alarpProblems(r2, [cAdopt, cRejNo], S).some(p => /justification/.test(p)), 'cannot demonstrate ALARP with an unjustified rejection');
ok(L.alarpProblems(r1, [cAdopt, cRejOk], S).some(p => /intolerable/.test(p)), 'cannot demonstrate ALARP while the residual (here unset, inherent 16) is intolerable');
ok(L.alarpProblems(risk({ L: 4, cons: { life: 4 }, resL: 4, resC: 4 }), [cAdopt], S).some(p => /still intolerable/.test(p)), 'an intolerable residual blocks ALARP');
ok(L.alarpProblems(r2, [], S).some(p => /No candidate/.test(p)), 'no candidate controls: not demonstrable');
ok(!L.alarpProblems(r2, [cAdopt, cRejOk], S).length, 'all candidates decided or justified and residual tolerable: no problems');
let d = L.demonstrateAlarp(r2, [cAdopt, cRejOk], S, { by: '' });
ok(!d.ok && /You are/.test(d.problems[0]), 'demonstrating ALARP needs a typed name');
d = L.demonstrateAlarp(r2, [cAdopt, cRejOk], S, { by: 'Planner A', at: '2026-12-01T10:00:00Z' });
ok(d.ok && d.alarp.by === 'Planner A' && d.alarp.typed && d.alarp.score === 8, 'ALARP recorded with the typed name and the score');
const r2d = { ...r2, alarp: d.alarp };
ok(L.alarpStatus(r2d, [cAdopt, cRejOk], S).k === 'demonstrated', 'status: demonstrated');
const st = L.alarpStatus(r2d, [cAdopt, cRejOk, { ...cOpen, id: 'c9' }], S);
ok(st.k === 'not' && st.lapsed, 'a new undecided candidate makes a demonstrated ALARP lapse');
ok(L.alarpStatus(risk({ L: 1, cons: { life: 2 } }), [], S).k === 'na', 'broadly acceptable: ALARP not applicable');
ok(!L.demonstrateAlarp(risk({ L: 1, cons: { life: 2 } }), [], S, { by: 'x' }).ok, 'broadly acceptable cannot be marked ALARP');
ok(L.alarpStatus(risk({}), [], S).k === 'unscored', 'unscored risk');

// strategy
ok(L.strategyProblems({ ...r1, strategy: 'accept', strategyReason: 'Budget' }, S).some(p => /intolerable/.test(p)), 'accept strategy refused for an intolerable risk');
ok(L.strategyProblems({ ...r2, strategy: 'accept', strategyReason: '' }, S).some(p => /reason/.test(p)), 'accept needs a reason');
ok(!L.strategyProblems({ ...r2, strategy: 'accept', strategyReason: 'Residual is tolerable and further cost is disproportionate' }, S).length, 'accept allowed for a tolerable residual with a reason');
ok(!L.strategyProblems({ ...r1, strategy: 'reduce' }, S).length, 'reduce is always allowed');

// hierarchy and residual suggestion
ok(L.HIERARCHY.map(h => h.k).join() === 'elimination,substitution,engineering,administrative,ppe' && L.HIERARCHY.every(h => h.ex.em && h.ex.fire && h.ex.le && h.ex.business), 'hierarchy of controls ladder with examples for each discipline');
ok(/higher level/.test(L.hierarchyNudge([{ level: 'administrative' }, { level: 'ppe' }])) && !L.hierarchyNudge([{ level: 'administrative' }, { level: 'engineering' }]), 'nudge toward higher levels');
ok(Object.keys(L.FIVE_ES).length === 5, 'the 5 Es');
const sr = L.suggestedResidual(r1, [cAdopt, cOpen], S);
ok(sr.L === 3 && sr.C === 3, 'residual suggested from in-place controls only');

// money
ok(L.expectedAnnualLoss(0.2, 500000) === 100000 && L.expectedAnnualLoss(null, 5) === null, 'expected annual loss = frequency x loss per event');
ok(Math.abs(L.chanceWithin(100, 30) - 0.26) < 0.005, 'a 1-in-100-year event has about a 26 percent chance in 30 years');
let bc = L.benefitCost({ avoided: 10000, years: 10, costOnce: 50000 });
ok(bc.benefit === 100000 && bc.cost === 50000 && bc.bcr === 2, 'benefit-cost ratio without discounting');
bc = L.benefitCost({ avoided: 10000, years: 10, rate: 0.07, costOnce: 50000, costYear: 1000 });
ok(Math.abs(L.pvFactor(10, 0.07) - 7.0236) < 0.001 && bc.benefit === 70236 && bc.cost === 57024 && bc.bcr === 1.23, 'discounted benefit and yearly cost');
ok(L.benefitCost({ avoided: 10000, years: 10 }) === null && L.benefitCost({ costOnce: 5, years: 10 }) === null, 'no ratio without both benefit and cost');

// findings and review
ok(L.findingProblems({ sourceType: 'investigation', title: 'Unattended cooking', riskIds: [] }).some(p => /Link/.test(p)), 'a finding links to a risk');
ok(L.findingProblems({ sourceType: 'inspection', title: 'Blocked exits, Mr. Jones', riskIds: ['r1'] }).some(p => /names/.test(p)), 'names of people are refused in findings');
ok(!L.findingProblems({ sourceType: 'aar', title: 'Warning reached few Spanish speakers', riskIds: ['r1'], location: '100 block of Main St' }).length, 'a good finding passes');
ok(L.reviewState({ review: { next: '2026-01-01' } }, '2026-06-01').overdue && !L.reviewState({ review: { next: '2027-01-01' } }, '2026-06-01').overdue, 'overdue reviews');
const fc = L.freqFromCounts({ 2022: 1, 2024: 2, 2026: 1 }, 2026);
ok(fc.n === 4 && fc.years === 5 && fc.perYear === 0.8, 'annual frequency from incident counts');

// hira migration
const asmt = { id: 'h1', title: 'Hazard analysis 2025', year: 2025, rows: [
  { ...H.blankRow(H.HAZARDS[0]), prob: 2, human: 1, property: 3, ops: 0, prep: 2, internal: 1, external: 3, notes: 'Two floods since 2015' },
  { ...H.blankRow(H.HAZARDS[1]), prob: 0, human: null, property: null, ops: null },
  { ...H.blankRow(H.HAZARDS[2]) },
] };
const older = { id: 'h0', title: 'Old', year: 2023, rows: [] };
ok(L.latestHira([older, asmt]).id === 'h1', 'latest hira assessment by year');
const mig = L.fromHira(asmt, [{ key: 'wind', label: 'Severe wind' }]);
const m0 = mig[0].risk;
ok(m0.L === 3 && m0.cons.life === 2 && m0.cons.property === 4 && m0.cons.continuity === 1, 'hira mapping: prob 2 to L 3; human 1, property 3, ops 0 to life 2, property 4, continuity 1');
ok(/Preparedness 2 of 3/.test(m0.capability) && /external support 3 of 3/.test(m0.capability) && !('prep' in m0.cons), 'readiness goes to the capability notes, not the score');
ok(m0.carried.note === L.CARRIED_NOTE && /review/.test(m0.carried.note) && m0.origin === 'hira', 'marked carried over; review');
ok(mig[1].risk.L === 1 && !Object.keys(mig[1].risk.cons).length && mig[2].skip && !mig[0].skip, 'prob 0 maps to 1; blanks stay blank; a hazard already in the register is skipped');
ok(L.mapHiraScore(0) === 1 && L.mapHiraScore(3) === 4 && L.mapHiraScore(null) === null, '0 to 3 maps to 1 to 4');

// NRI parsing (hand-made fixture with NRI field names; the values are made up, not FEMA data)
const CSVFIX = 'NRI_ID,STATE,STATEABBRV,COUNTY,COUNTYTYPE,STCOFIPS,TRND_AFREQ,TRND_EVNTS,TRND_EALT,RFLD_AFREQ,RFLD_EVNTS,RFLD_EALT,HAIL_AFREQ,WFIR_AFREQ\n'
  + 'C99001,Example State,EX,Sample,County,99001,0.45,31,"1,234,567",1.2,80,250000,3.1,0.004\n'
  + 'C99003,Example State,EX,Other,County,99003,0.1,5,1000,,,,,\n';
const recs = L.parseNriCsv(CSVFIX);
ok(recs.length === 2 && recs[0].COUNTY === 'Sample', 'NRI CSV rows parsed (quoted values kept whole)');
const cty = L.nriCounty(recs, { fips: '99001' });
ok(cty?.COUNTY === 'Sample' && L.nriCounty(recs, { county: 'Other County', state: 'EX' })?.STCOFIPS === '99003', 'county found by FIPS or by name and state');
const hz = L.nriHazards(cty);
const trnd = hz.find(h => h.prefix === 'TRND');
ok(trnd.afreq === 0.45 && trnd.events === 31 && trnd.key === 'tornado' && hz.find(h => h.prefix === 'RFLD').key === 'flood', 'TRND_AFREQ, TRND_EVNTS mapped to the tornado hazard; RFLD to flood');
ok(trnd.ealt === 1234567 && hz.find(h => h.prefix === 'WFIR').afreq === 0.004, 'EALT read, thousands separators allowed');
ok(L.suggestLikelihood(trnd.afreq) === 4 && L.suggestLikelihood(hz.find(h => h.prefix === 'HAIL').afreq) === 5, 'NRI frequency feeds the likelihood suggestion');
const JFIX = JSON.stringify({ features: [{ attributes: { STCOFIPS: '99001', COUNTY: 'Sample', STATEABBRV: 'EX', TRND_AFREQ: 0.45, TRND_EVNTS: 31, TRND_EALT: 120000, IFLD_AFREQ: 0.9 } }] });
const jr = L.parseNri(JFIX), jh = L.nriHazards(L.nriCounty(jr, { fips: '99001' }));
ok(jh.find(h => h.prefix === 'TRND').ealt === 120000 && jh.find(h => h.prefix === 'RFLD').afreq === 0.9, 'NRI JSON (ArcGIS features) parsed; IFLD read as inland flooding');
ok(L.NRI_HAZARDS.length === 18 && /natural hazards only/.test(L.NRI_NOTE), '18 NRI natural hazards, said plainly');
const nf = await L.fetchNri('99001');
ok(!nf.ok && /Could not reach FEMA/.test(nf.reason), 'NRI fetch falls back clearly when no host is wired');
const nf2 = await L.fetchNri('99001', { source: { url: (x) => `http://example.invalid/${x}` }, fetchImpl: async () => { throw new Error('offline'); } });
ok(!nf2.ok && /Could not reach FEMA/.test(nf2.reason), 'NRI fetch falls back when the request fails');
const nf3 = await L.fetchNri('99001', { source: { url: (x) => x }, fetchImpl: async () => ({ ok: true, text: async () => JFIX }) });
ok(nf3.ok && nf3.record.COUNTY === 'Sample', 'NRI fetch reads a county once a host is wired');

// register, matrix and CSV
const risks = [r2d, risk({ id: 'r3', key: 'hail', label: 'Hail', L: 5, cons: { property: 3 }, exercise: true }), risk({ id: 'r4', key: 'x', label: 'Unscored' })];
const R = L.ranked(risks, S);
ok(R[0].r.id === 'r3' && R[1].r.id === 'r1' && R[2].rank === null, 'register ranked by current score, unscored last');
const M = L.matrix(risks, S, 'inherent'), MR = L.matrix(risks, S, 'residual');
ok(M[4][4] === 1 && M[5][3] === 1 && MR[2][4] === 1 && MR[5][3] === 1, 'heat map cell counts, inherent and residual');
const RR = L.registerRows(risks, [cAdopt, cRejOk], S);
const col = (n) => RR[0].indexOf(n);
ok(RR.length === 4 && RR[2][col('Hazard')] === 'Flood' && RR[2][col('Residual score')] === 8 && RR[2][col('ALARP status')] === 'ALARP demonstrated' && RR[1][col('Exercise')] === 'yes', 'register CSV rows');
ok(RR[0].includes('ALARP recorded by (typed, not verified)') && RR[2][col('Set by')] === 'Property', 'CSV marks typed names and which impact set the consequence');
const CR = L.controlRows([cAdopt, { ...cRejOk, avoided: 10000, years: 10, costOnce: 50000 }], risks, S);
ok(CR.length === 3 && CR[1][CR[0].indexOf('Hierarchy level')] === 'Engineering' && CR[2][CR[0].indexOf('Benefit-cost ratio (estimate)')] === 2, 'controls CSV rows with hierarchy level and benefit-cost ratio');
const FR = L.findingRows([{ date: '2026-11-02', sourceType: 'investigation', title: 'Unattended cooking', riskIds: ['r1'], changed: { likelihood: true } }], risks);
ok(FR[1][1].startsWith('Investigation') && FR[1][7] === 'Flood' && FR[1][8] === 'yes', 'findings CSV rows');
ok(L.csv([['a', 'b"']]) === '"a","b"""', 'CSV quoting');
ok(Object.keys(L.PROFILES).join() === 'em,fire,le,business' && L.PROFILES.em.hazards.length === H.HAZARDS.length, 'four agency profiles; emergency management starts from the hira hazard list');

// no em dashes in the page files
for (const p of ['risk.html', 'js/risk.js', 'js/risklib.js', 'css/risk.css', 'test/risk.test.mjs']) {
  const t = readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  ok(!t.includes('\u2014'), `no em dash in ${p}`);
}
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
