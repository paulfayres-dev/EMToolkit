// Facilities register: category defaults, CSV, sync matching and planning (pure parts), STEAR never pushed.
import assert from 'node:assert/strict';

// a tiny localStorage so the storage functions run in Node
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; }, clear: () => mem.clear(),
};
const F = await import('../js/facilities.js');
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };

// ── lists ──
ok(F.CI_SECTORS.length === 16 && F.CI_SECTORS.some(c => c.label === 'Government Services and Facilities'), '16 CISA sectors, current government name');
ok(F.LIFELINES.length === 8 && F.LIFELINES.map(l => l.id).join() === 'safety,food,health,energy,comms,transport,hazmat,water', '8 lifelines with the server ids');
ok(F.lifelineId('Health and Medical') === 'health' && F.lifelineId('Food, Hydration, Shelter') === 'food' && F.lifelineId('nope') === '', 'lifeline from a label');
ok(F.sectorId('Water and Wastewater Systems') === 'water' && F.sectorId('Government Facilities') === 'government' && F.sectorId('energy') === 'energy', 'sector from a label or the old name');
ok(F.FAC_CATS.steer.label.startsWith('STEAR'), 'STEAR label');
ok(F.classify('STEAR export') === 'steer' && F.classify('steer registrant') === 'steer', 'classifier matches STEAR and older STEER files');

// ── defaults ──
const hd = F.facilityDefaults('hospital');
ok(hd.critical && hd.ciSector === 'health' && hd.lifeline === 'health', 'hospital: critical, Healthcare and Public Health, Health and Medical');
ok(F.facilityDefaults('water').ciSector === 'water' && F.facilityDefaults('water').lifeline === 'water', 'water defaults');
ok(F.facilityDefaults('power').lifeline === 'energy' && F.facilityDefaults('fire').ciSector === 'emergency' && F.facilityDefaults('fire').lifeline === 'safety', 'power and fire defaults');
ok(F.facilityDefaults('shelter').lifeline === 'food' && F.facilityDefaults('school').ciSector === 'government', 'shelter and school defaults');
ok(F.facilityDefaults('nonsense').critical === false, 'unknown category: not critical');
const kept = F.withDefaults({ cat: 'hospital', critical: false });
ok(kept.critical === false && kept.lifeline === undefined, 'withDefaults leaves a record the user already set alone');
ok(F.withDefaults({ cat: 'power' }).critical === true, 'withDefaults fills a new record');

// ── storage: defaults on load, tombstones on delete, add/update ──
mem.set('plumescope:facilities', JSON.stringify([{ id: 'u:1', name: 'Old Hospital', cat: 'hospital', lat: 32.6, lon: -96.4 }]));
let L = F.loadFacilities();
ok(L[0].critical === true && L[0].lifeline === 'health', 'older device records get the category defaults on load');
const a = F.addFacility({ name: 'Crandall ISD', cat: 'school', lat: 32.62, lon: -96.45 });
ok(a.critical === true && a.ciSector === 'government' && a.updatedAt, 'addFacility fills defaults and stamps updatedAt');
const t0 = a.updatedAt;
await new Promise(r => setTimeout(r, 5));
F.updateFacility(a.id, { lifeline: 'food' });
ok(F.facilityById(a.id).lifeline === 'food' && F.facilityById(a.id).updatedAt > t0, 'updateFacility changes and restamps');
let heard = 0; const off = F.onFacilities(() => heard++);
F.deleteFacility('u:1');
ok(!F.facilityById('u:1') && F.loadDeleted().some(g => g.id === 'u:1'), 'delete keeps a tombstone for the sync');
ok(heard >= 1, 'onFacilities hears changes'); off();
F.addFacility({ name: 'Resident', cat: 'steer', lat: 32.6, lon: -96.4, addr: '1 Elm' });
F.deleteFacility(F.loadFacilities().find(f => f.cat === 'steer').id);
ok(!F.loadDeleted().some(g => g.cat === 'steer'), 'no tombstone for a STEAR registrant (never shared)');

// ── linking page records ──
const reg = [{ id: 'u:h', name: 'County Hospital', cat: 'hospital', lat: 32.7, lon: -96.3, addr: '5 Main' }];
const w = F.withRegister({ id: 'p1', fromLib: 'u:h', name: 'old copy', lat: 1, lon: 2 }, reg);
ok(w.facilityId === 'u:h' && w.name === 'County Hospital' && w.lat === 32.7, 'a page record copied from the library resolves to the register');
ok(F.withRegister({ id: 'p2', name: 'own' }, reg).name === 'own', 'an unlinked page record is untouched');
ok(F.withRegister({ id: 'p3', libId: 'gone', name: 'kept' }, reg).name === 'kept', 'a link to a deleted facility keeps the page copy');

// ── matching ──
ok(F.sameFacility({ name: 'Lone Star Elementary', lat: 32.6, lon: -96.4 }, { name: 'lone star  elementary.', lat: 32.6002, lon: -96.4 }), 'same name within 100 ft matches');
ok(!F.sameFacility({ name: 'Lone Star Elementary', lat: 32.6, lon: -96.4 }, { name: 'Lone Star Elementary', lat: 32.601, lon: -96.4 }), 'same name 360 ft apart does not');
ok(!F.sameFacility({ name: 'A', lat: 1, lon: 1 }, { name: 'B', lat: 1, lon: 1 }), 'different names do not');

// ── server rows ──
const row = F.toServerRow({ id: 'u:x', name: '  Plant ', cat: 'power', lat: 32, lon: -96, pop: 12.6, capacity: { beds: '', generator: 1, fuelDays: 3 }, critical: true, lifeline: 'energy', ciSector: 'energy', src: 'x'.repeat(90) }, 'ag1');
ok(row.agency_id === 'ag1' && row.local_id === 'u:x' && row.name === 'Plant' && row.pop === 13 && row.capacity.generator === true && row.capacity.fuelDays === 3 && !('beds' in row.capacity) && row.src.length === 60, 'device record to server row');
ok(F.toServerRow({ id: 'y', name: 'q', cat: 'bogus', lat: 0, lon: 0, lifeline: 'zzz' }, 'a').cat === 'other' && F.toServerRow({ id: 'y', name: 'q', cat: 'bogus', lat: 0, lon: 0, lifeline: 'zzz' }, 'a').lifeline === '', 'unknown category and lifeline cleaned');
assert.throws(() => F.toServerRow({ id: 's', name: 'r', cat: 'steer', lat: 0, lon: 0 }, 'a')); n++;
const back = F.fromServerRow({ id: 'srv1', local_id: 'u:x', name: 'Plant', cat: 'power', lat: 32, lon: -96, addr: '', critical: true, ci_sector: 'energy', lifeline: 'energy', pop: null, capacity: {}, afn: false, pets: false, contact: '', notes: '', src: '', updated_at: '2026-12-01T00:00:00Z' });
ok(back.id === 'u:x' && back.cloudId === 'srv1' && back.addr === undefined && back.capacity === undefined && back.updatedAt === '2026-12-01T00:00:00Z', 'server row to device record');

// ── planSync ──
const T1 = '2026-12-01T10:00:00Z', T2 = '2026-12-01T11:00:00Z', T3 = '2026-12-01T12:00:00Z';
const srv = (o) => ({ id: o.id, local_id: o.local_id ?? '', name: o.name, cat: o.cat || 'school', lat: o.lat ?? 32.6, lon: o.lon ?? -96.4, addr: '', critical: !!o.critical, ci_sector: '', lifeline: o.lifeline || '', pop: null, capacity: {}, afn: false, pets: false, contact: '', notes: '', src: '', updated_at: o.updated_at || T1, deleted_at: o.deleted_at || null });
const device = [
  { id: 'u:a', name: 'Alpha School', cat: 'school', lat: 32.6, lon: -96.4, updatedAt: T3, lifeline: 'safety' },          // newer here: push update
  { id: 'u:b', name: 'Bravo School', cat: 'school', lat: 32.61, lon: -96.4, updatedAt: T1 },                            // older here: take server
  { id: 'u:c', name: 'Charlie Clinic', cat: 'clinic', lat: 32.62, lon: -96.4 },                                         // legacy, matched by name+place
  { id: 'u:d', name: 'Delta Plant', cat: 'power', lat: 32.63, lon: -96.4, updatedAt: T2 },                              // device only: insert
  { id: 'u:s', name: 'Jane Doe', cat: 'steer', lat: 32.64, lon: -96.4, updatedAt: T3 },                                 // STEAR: never
  { id: 'u:e', name: 'Echo Shelter', cat: 'shelter', lat: 32.65, lon: -96.4, cloudId: 's-e', updatedAt: T1 },           // deleted on server later
];
const gone = [{ id: 'u:f', cloudId: 's-f', deletedAt: T3, name: 'Foxtrot' }, { id: 'u:g', cloudId: null, deletedAt: T1, name: 'Never shared', lat: 1, lon: 1 }];
const server = [
  srv({ id: 's-a', local_id: 'u:a', name: 'Alpha School', updated_at: T2 }),
  srv({ id: 's-b', local_id: 'u:b', name: 'Bravo School (renamed)', lat: 32.61, updated_at: T2, critical: true }),
  srv({ id: 's-c', local_id: 'dev2:c', name: 'Charlie Clinic', cat: 'clinic', lat: 32.62001, updated_at: T1 }),
  srv({ id: 's-e', local_id: 'u:e', name: 'Echo Shelter', cat: 'shelter', updated_at: T1, deleted_at: T2 }),
  srv({ id: 's-f', local_id: 'u:f', name: 'Foxtrot', updated_at: T1 }),
  srv({ id: 's-h', local_id: 'dev3:h', name: 'Hotel Hospital', cat: 'hospital', updated_at: T1 }),
  srv({ id: 's-i', local_id: '', name: 'India Water', cat: 'water', updated_at: T1 }),
  srv({ id: 's-j', local_id: 'dev3:j', name: 'Juliet (deleted)', updated_at: T1, deleted_at: T2 }),
];
const P = F.planSync({ device, gone, server, canEdit: true });
const by = Object.fromEntries(P.device.map(f => [f.id, f]));
ok(P.updates.length === 1 && P.updates[0].cloudId === 's-a' && P.updates[0].record.lifeline === 'safety', 'newer device edit is pushed as an update');
ok(by['u:b'].name === 'Bravo School (renamed)' && by['u:b'].critical === true && by['u:b'].cloudId === 's-b', 'newer server edit wins and keeps the device id');
ok(by['u:c'].cloudId === 's-c', 'legacy record matched by name and place within 100 ft');
ok(P.inserts.map(f => f.id).join() === 'u:d', 'device-only facility is inserted; STEAR is not');
ok(!P.inserts.some(F.isSensitive) && !P.updates.some(u => F.isSensitive(u.record)) && by['u:s'], 'STEAR stays on the device and is never pushed');
ok(!by['u:e'] && P.gone.some(g => g.id === 'u:e' && g.synced), 'a server deletion newer than the device copy removes it here');
ok(P.deletes.length === 1 && P.deletes[0].cloudId === 's-f' && !by['u:f'], 'a device deletion newer than the server row is pushed as a soft delete');
ok(by['dev3:h'] && by['dev3:h'].cloudId === 's-h' && by['c:s-i'], 'new server rows are pulled in (with the origin id, or c: + server id)');
ok(!Object.values(by).some(f => f.name.startsWith('Juliet')), 'rows deleted on the server are not pulled');
ok(!P.gone.some(g => g.id === 'u:g'), 'an old tombstone of a never-shared facility is dropped');
// a device delete older than a server edit brings the facility back
const P2 = F.planSync({ device: [], gone: [{ id: 'u:f', cloudId: 's-f', deletedAt: '2026-11-01T00:00:00Z' }], server: [srv({ id: 's-f', local_id: 'u:f', name: 'Foxtrot', updated_at: T1 })], canEdit: true });
ok(P2.device.length === 1 && P2.device[0].id === 'u:f' && !P2.deletes.length, 'server edit newer than a device delete wins');
// a device edit newer than a server delete restores the row
const P3 = F.planSync({ device: [{ id: 'u:e', name: 'Echo', cat: 'shelter', lat: 1, lon: 1, cloudId: 's-e', updatedAt: T3 }], server: [srv({ id: 's-e', local_id: 'u:e', name: 'Echo', updated_at: T1, deleted_at: T2 })], canEdit: true });
ok(P3.updates.length === 1 && P3.updates[0].restore, 'device edit newer than the server delete restores it');
// viewers: nothing pushed
const P4 = F.planSync({ device, gone, server, canEdit: false });
ok(!P4.inserts.length && !P4.updates.length && !P4.deletes.length && P4.localOnly >= 2 && P4.device.some(f => f.id === 'u:d'), 'a viewer pushes nothing and keeps device-only facilities');
// idempotent: syncing the result again changes nothing
const server2 = server.map(r => r.id === 's-f' ? { ...r, deleted_at: T3 } : r.id === 's-a' ? { ...r, updated_at: T3, lifeline: 'safety' } : r)
  .concat([srv({ id: 's-d', local_id: 'u:d', name: 'Delta Plant', cat: 'power', lat: 32.63, updated_at: T2 })]);
const again = F.planSync({ device: P.device.map(f => f.id === 'u:d' ? { ...f, cloudId: 's-d' } : f), gone: P.gone, server: server2, canEdit: true });
ok(!again.inserts.length && !again.updates.length && !again.deletes.length, 'a second sync with nothing changed does nothing');

// ── CSV ──
const csv = F.registerCSV([{ id: 'u:1', name: 'Smith, "Big" Hospital', cat: 'hospital', lat: 32.1, lon: -96.2, critical: true, lifeline: 'health', ciSector: 'health', capacity: { beds: 40, generator: true } },
  { id: 'u:2', name: 'Jane Doe', cat: 'steer', lat: 32, lon: -96 }]);
ok(csv.split('\r\n').length === 2 && !/Jane/.test(csv), 'CSV leaves STEAR registrants out');
ok(csv.includes('"Smith, ""Big"" Hospital",hospital,yes,Health and Medical,Healthcare and Public Health,32.100000,-96.200000') && csv.includes(',40,,yes,'), 'CSV columns and quoting');
// round trip through the importer (needs no DOMParser for CSV)
const { items } = F.parseFacilityFile('reg.csv', csv);
ok(items.length === 1 && items[0].cat === 'hospital' && items[0].critical === true && items[0].lifeline === 'health' && items[0].ciSector === 'health' && items[0].capacity.beds === 40 && items[0].capacity.generator === true, 'register CSV imports back with critical, lifeline, sector and capacity');
const imp = F.parseFacilityFile('x.csv', 'name,type,latitude,longitude,phone\nCity Water Plant,water treatment plant,32.5,-96.5,555 0100\n').items[0];
ok(imp.cat === 'water' && imp.critical === true && imp.lifeline === 'water' && imp.contact === '555 0100', 'an imported row without critical columns gets the category defaults; phone goes to contact');
const imp2 = F.parseFacilityFile('x.csv', 'name,type,latitude,longitude,critical,lifeline\nBig Box,store,32.5,-96.5,no,\n').items[0];
ok(imp2.critical === false && imp2.lifeline === '', 'an explicit critical = no is kept');
// facilitiesCSV (plume impact list) has the critical and lifeline columns
const fcsv = F.facilitiesCSV([{ f: { name: 'H', cat: 'hospital', lat: 1, lon: 2, critical: true, lifeline: 'health' }, dist: 10, brg: 90, zone: { name: 'AEGL-2', color: '#f00' }, rank: 0 }]);
ok(/^name,category,critical,lifeline,ci_sector/.test(fcsv) && fcsv.includes('H,Hospital,yes,Health and Medical'), 'plume facilities CSV has critical and lifeline');
ok(!/—/.test(fcsv + csv + F.publicName({ cat: 'steer', addr: '1 Elm' })), 'no em dashes in outputs');

console.log(`facilities: ${n} checks passed`);
