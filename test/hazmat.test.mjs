// Oil and Hazardous Materials (ESF 10): notifications, reading limits, the outside-the-area flag, air clocks, Tier II, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/hazmatlib.js');
const { CHEMICALS } = await import('../js/chem/db.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const chlorine = CHEMICALS.find(c => c.id === 'chlorine'), h2s = CHEMICALS.find(c => c.id === 'h2s');

// notifications
ok(L.notifyDue({ source: 'fixed' }).length === 0, 'a small fixed-site release with nothing ticked needs no call');
ok(L.notifyDue({ source: 'fixed', reachedWater: true }).join() === 'nrc,tceq', 'oil reaching water: NRC and TCEQ');
ok(L.notifyDue({ source: 'fixed', overRq: true }).join() === 'nrc,tceq,lepc', 'above a reportable quantity: NRC, TCEQ and the LEPC');
ok(L.notifyDue({ source: 'highway' }).join() === 'phmsa,chemtrec', 'a minor truck release: PHMSA written report and CHEMTREC only');
ok(L.notifyDue({ source: 'highway', dotSerious: true }).includes('nrc'), 'a truck release with a road closed an hour or more adds NRC (49 CFR 171.15)');
ok(L.notifyDue({ source: 'pipeline' }).join() === 'nrc,rrc', 'a pipeline: NRC and the Railroad Commission');
ok(L.notifyMissing({ source: 'highway', dotSerious: true, notified: [{ to: 'nrc' }] }).length === 0, 'CHEMTREC and the 30-day PHMSA report never count as missing');
ok(L.notifyMissing({ source: 'fixed', overRq: true, notified: [{ to: 'nrc' }] }).join() === 'tceq,lepc', 'recorded calls come off the list');

// readings
ok(L.assessReading({ gas: 'lel', value: 12 }).over && L.assessReading({ gas: 'lel', value: 4 }).level === 2, '10% LEL is the limit');
ok(L.assessReading({ gas: 'o2', value: 19.0 }).term === 'Oxygen deficient' && L.assessReading({ gas: 'o2', value: 24 }).term === 'Oxygen enriched' && !L.assessReading({ gas: 'o2', value: 20.9 }).over, 'oxygen below 19.5% or above 23.5%');
ok(L.assessReading({ gas: 'chem', value: 3 }, { chem: chlorine }).term === 'Above AEGL-2', `chlorine 3 ppm is above AEGL-2 (${chlorine.aegl[1]} ppm)`);
ok(L.assessReading({ gas: 'chem', value: 25 }, { chem: chlorine }).term === 'Above AEGL-3', 'chlorine 25 ppm is above AEGL-3');
ok(L.assessReading({ gas: 'chem', value: 0.6 }, { chem: chlorine }).level === 3, 'above AEGL-1 is level 3');
ok(L.assessReading({ gas: 'h2s', value: 30 }, { gasChem: { h2s } }).over, 'hydrogen sulfide uses its own AEGLs');
ok(!L.assessReading({ gas: 'voc', value: 40 }).over && L.assessReading({ gas: 'voc', value: 40 }, { actionPpm: 25 }).term === 'Above the action level', 'VOCs use the action level set on the release');
const area = { ...base, id: 'a1', status: 'ordered', geometry: { type: 'Polygon', coordinates: [[[-96.5, 32.5], [-96.4, 32.5], [-96.4, 32.6], [-96.5, 32.6], [-96.5, 32.5]]] } };
ok(!L.outsideArea({ lat: 32.55, lon: -96.45 }, [area]), 'a reading inside the threat area is not flagged');
ok(L.outsideArea({ lat: 32.7, lon: -96.45 }, [area]), 'a reading outside is flagged');
ok(L.outsideArea({ lat: 32.55, lon: -96.45 }, [{ ...area, status: 'lifted' }]), 'a lifted area no longer covers it');
ok(!L.outsideArea({ lat: null, lon: null }, [area]), 'a reading not on the map cannot be checked');

// entries
const e = { ...base, id: 'e1', inAt: at(-20), airMin: 30 };
ok(L.onAir(e, t0) === 20 && L.airState(e, t0) === 'ok', '20 of 30 min: still working');
ok(L.airState({ ...e, inAt: at(-23) }, t0) === 'due', 'three quarters of the air: start out');
ok(L.airState({ ...e, inAt: at(-31) }, t0) === 'over', 'past the rated air');
ok(L.airState({ ...e, outAt: at(-1) }, t0) === 'out', 'out is out');
ok(L.deconTotal({ amb: 12, nonamb: 2, resp: 6 }) === 20, 'decon totals');

// Tier II
const t2 = L.tier2FromRows([
  { 'Facility Name': 'Acme Chemical', 'Street Address': '400 Industrial Blvd', City: 'Crandall', Latitude: '32.62', Longitude: '-96.45', 'Chemical Name': 'Chlorine', 'CAS Number': '7782-50-5', 'Max Amount': '2,000', EHS: 'Y', 'Emergency Phone': '972-555-0100' },
  { 'Facility Name': 'Acme Chemical', 'Street Address': '400 Industrial Blvd', City: 'Crandall', Latitude: '32.62', Longitude: '-96.45', 'Chemical Name': 'Diesel', 'CAS Number': '', 'Max Amount': '12000', EHS: 'N' },
  { 'Facility Name': 'Co-op Fertilizer', 'Street Address': 'FM 148', Latitude: '32.70', Longitude: '-96.45', 'Chemical Name': 'Ammonia, anhydrous', EHS: 'yes' },
  { 'Facility Name': '', 'Chemical Name': 'orphan row' }]);
ok(t2.length === 2 && t2[0].chems.length === 2 && t2[0].chems[0].maxLb === 2000 && t2[0].chems[0].ehs && !t2[0].chems[1].ehs && t2[0].phone === '972-555-0100', 'Tier II rows group by facility with amounts and EHS');
const near = L.tier2Near(t2, { lat: 32.61, lon: -96.45 }, 1);
ok(near.length === 1 && near[0].name === 'Acme Chemical' && near[0].mi < 1, 'facilities within a mile of a release, with distance');

// status text and dashboard
const incidents = [{ ...base, id: 'real', name: 'Chlorine release', status: 'active' }, { ...base, id: 'ex', name: 'Hazmat drill', status: 'active', exercise: true }];
const hzreleases = [{ ...base, id: 'r1', incidentId: 'real', n: 1, product: 'Chlorine', un: '1017', chemId: 'chlorine', status: 'active', location: 'Rail siding', qty: 90, unit: 'gal', source: 'rail', dotSerious: true, notified: [], lat: 32.55, lon: -96.45 },
  { ...base, id: 'r2', incidentId: 'ex', n: 1, product: 'Drill', status: 'active', exercise: true }];
const hzreadings = [{ ...base, id: 'x1', incidentId: 'real', releaseId: 'r1', gas: 'chem', value: 3, lat: 32.7, lon: -96.45, location: 'Crandall ISD' },
  { ...base, id: 'x2', incidentId: 'real', releaseId: 'r1', gas: 'chem', value: 3, lat: 32.55, lon: -96.45, location: 'In the area' }];
const hzentries = [{ ...base, id: 'e9', incidentId: 'real', team: 'HM-1 entry', inAt: at(-50), airMin: 45, backup: false }];
const areas = [{ ...area, incidentId: 'real' }];
const txt = L.statusText({ incident: incidents[0], releases: hzreleases.slice(0, 1), readings: hzreadings, entries: hzentries, areas, chemOf: () => chlorine, now: t0 });
ok(/Chlorine \(UN 1017\) at Rail siding: still releasing, 90 gallons/.test(txt) && /National Response Center/.test(txt) && /1 of them outside the threat area \(3 ppm at Crandall ISD\)/.test(txt) && /NO BACKUP TEAM/.test(txt), 'status text: release, missing calls, the flagged reading, the entry');
ok(!/—/.test(txt), 'no em dashes');
const items = opsItems({ incidents, hzreleases, hzreadings, hzentries, areas }, { ops: viewFor(10).ops, now: t0 }).filter(i => !i.exercise);
ok(items.some(i => i.kind === 'hzleak' && i.level === 3), 'dashboard: still releasing');
ok(items.filter(i => i.kind === 'hzread').length === 1 && items.find(i => i.kind === 'hzread').level === 4, 'dashboard: only the reading outside the area, at the top level');
ok(items.some(i => i.kind === 'hzentry' && i.level === 4), 'dashboard: an entry past its air');
ok(items.some(i => i.kind === 'hznotify' && /National Response Center/.test(i.detail)), 'dashboard: notifications not confirmed');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
