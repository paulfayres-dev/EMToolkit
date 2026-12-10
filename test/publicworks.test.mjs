// Public Works (ESF 3): PA totals and thresholds, placards, debris loads and the status text.
import { paTotals, threshold, indicatorFor, placardTally, loadCY, debrisTotals, statusText, TX_POP_2020, assetReplacement, costAge, damageEstimate, siteFromAsset, guessMap, assetsFromRows, assetRows, guessKind, FHWA_NOTE } from '../js/pwlib.js';
import { parseCSV } from '../js/facilities.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
ok(indicatorFor('2026-11-20T00:00:00Z').county === 5.03 && indicatorFor('2026-10-01').state === 2.01, 'indicator from Oct 1, 2026: $5.03 county, $2.01 state');
ok(indicatorFor('2026-09-30T23:00:00Z').county === 4.86 && indicatorFor('2025-10-01').state === 1.94, 'indicator Oct 1, 2025 to Sept 30, 2026: $4.86 and $1.94');
ok(indicatorFor('2025-06-01') === null, 'older incidents: no indicator, check the notice');
const sites = [{ cat: 'A', estimate: 400000 }, { cat: 'C', estimate: 450000 }, { cat: 'F' }, { cat: 'C', estimate: 5, deletedAt: 'x' }];
const p = paTotals(sites);
ok(p.total === 850000 && p.emergency === 400000 && p.permanent === 450000 && p.n === 3 && p.noEstimate === 1, 'PA totals, split, and sites without an estimate');
const t = threshold({ total: p.total, population: 145310, startedAt: '2026-11-20' });
ok(Math.round(t.county) === 730909 && t.pct > 1.16 && t.pct < 1.17, 'Kaufman: 145,310 x $5.03 = $730,909; 116%');
ok(Math.round(t.state) === Math.round(TX_POP_2020 * 2.01), 'Texas statewide indicator from the 2020 population');
ok(placardTally([{ placard: 'unsafe' }, { placard: 'unsafe' }, { placard: 'restricted' }, {}]).unsafe === 2, 'placard tally; no placard counts as waiting');
ok(loadCY({ capacity: 50, pct: 80 }) === 40, 'load CY = capacity x percent full');
const d = debrisTotals([{ capacity: 50, pct: 80, type: 'veg', siteId: 's' }, { capacity: 50, pct: 100, type: 'cd', siteId: 's', void: true }, { capacity: 20, pct: 50, type: 'cd', siteId: 's' }], [{ id: 's', name: 'Barn', capacity: 100 }]);
ok(d.total === 50 && d.byType.veg === 40 && d.byType.cd === 10 && d.loads === 2 && d.sites[0].full === 0.5, 'debris totals skip void loads; site fill');
const txt = statusText({ incident: { name: 'Tornado', startedAt: '2026-11-20' }, sites, insp: [{ placard: 'unsafe' }], loads: [{ capacity: 50, pct: 80, type: 'veg', siteId: 's' }], dsites: [{ id: 's', name: 'Barn', capacity: 100 }], county: { name: 'Kaufman', population: 145310 } });
ok(/Kaufman County threshold: \$730,909/.test(txt) && /1 unsafe \(red\)/.test(txt) && /Barn: open, 40 CY of 100 CY \(40% full\)/.test(txt), 'status text');
ok(!/—/.test(txt), 'no em dashes');

// federal-aid highways: FHWA Emergency Relief, not FEMA PA
const fsites = [{ cat: 'C', estimate: 300000 }, { cat: 'C', estimate: 900000, federalAid: true }, { cat: 'A', estimate: 100000 }, { cat: 'C', estimate: 50000, federalAid: true, deletedAt: 'x' }];
const fp = paTotals(fsites);
ok(fp.total === 400000 && fp.fhwa.n === 1 && fp.fhwa.cost === 900000 && fp.all === 1300000 && fp.by.C.cost === 300000 && fp.n === 2, 'federal-aid sites summed apart as FHWA ER, not in the FEMA PA total');
const ft = threshold({ total: fp.total, population: 145310, startedAt: '2026-11-20' });
ok(ft.pct < 0.56 && ft.pct > 0.54, 'only the FEMA PA total is compared with the county indicator');
const ftxt = statusText({ incident: { name: 'Flood' }, sites: fsites });
ok(/FEMA PA\): 2 sites, estimated \$400,000/.test(ftxt) && /FHWA EMERGENCY RELIEF.*1 site, estimated \$900,000/.test(ftxt), 'status text shows both totals');
ok(/FHWA Emergency Relief/.test(FHWA_NOTE) && !/—/.test(FHWA_NOTE + ftxt), 'FHWA note, no em dashes');
// inventory
const A = { id: 'a1', name: 'CR 241 at Kings Creek', kind: 'lwc', cat: 'C', size: 60, unit: 'lf', unitCost: 2500, costDate: '2023', owner: 'Road and Bridge Pct 2', federalAid: false, lat: 32.5, lon: -96.3 };
ok(assetReplacement(A) === 150000 && assetReplacement({ ...A, costOverride: true, replacementCost: 175000 }) === 175000, 'replacement cost = size x unit cost, or the typed override');
const now26 = Date.parse('2026-12-10T12:00:00Z');
ok(costAge(A, now26).stale && costAge(A, now26).years === 3 && !costAge({ costDate: 2024 }, now26).stale && costAge({}, now26).stale, 'cost age: more than 2 years old warns; no year warns');
ok(damageEstimate(A, { qty: 20 }) === 50000 && damageEstimate(A, { pct: 40 }) === 60000 && damageEstimate(A, { qty: 10, pct: 90 }) === 25000 && damageEstimate(A, {}) === 0, 'damage = damaged quantity x unit cost, or percent x replacement');
const sf = siteFromAsset({ ...A, federalAid: true });
ok(sf.assetId === 'a1' && sf.cat === 'C' && sf.lat === 32.5 && sf.federalAid === true && sf.owner === 'Road and Bridge Pct 2', 'site from asset keeps assetId, category, location, federal aid');
ok(guessKind('Main St bridge') === 'bridge' && guessKind('Low water crossing') === 'lwc' && guessKind('Lift station 3') === 'water' && guessKind('zzz') === 'other', 'kind guessed from text');
const csvText = 'Asset Name,Type,Category,FHWA,Lat,Long,Length,UOM,Cost per unit,Year,Department\r\n"FM 148, mile 3",road,C,yes,32.6,-96.2,1.5,miles,"$1,200,000",2025,TxDOT\r\nCulvert 7,,,,,,40,LF,350,2021,Pct 1\r\n,road,,,,,,,,,\r\n';
const rows = parseCSV(csvText), m = guessMap(rows[0]);
ok(m.name === 0 && m.kind === 1 && m.cat === 2 && m.federalAid === 3 && m.lat === 4 && m.lon === 5 && m.size === 6 && m.unit === 7 && m.unitCost === 8 && m.costDate === 9 && m.owner === 10, 'column map guessed from headers');
const im = assetsFromRows(rows, m);
ok(im.items.length === 2 && im.skipped === 1 && im.items[0].federalAid && im.items[0].unit === 'mi' && im.items[0].unitCost === 1200000 && im.items[0].replacementCost === 1800000 && im.items[1].kind === 'culvert' && im.items[1].unit === 'lf' && im.items[1].lat === null && im.items[1].costDate === '2021', 'CSV import: numbers, units, kinds, federal aid; rows without a name skipped');
const back = parseCSV(assetRows(im.items, now26).map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
const rt = assetsFromRows(back, guessMap(back[0]));
ok(rt.items.length === 2 && rt.items[0].name === 'FM 148, mile 3' && rt.items[0].kind === 'road' && rt.items[0].federalAid && rt.items[1].kind === 'culvert' && back[2][11] === 'yes', 'CSV export reads back in; stale cost flagged');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
