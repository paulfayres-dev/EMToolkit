// Lifeline status map layer: which facilities show and how they are colored.
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const L = await import('../js/lifelayer.js');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log(`PASS ${name}`); };
const facs = [
  { id: 'a', name: 'Water Plant', cat: 'utility', lifeline: 'water', lat: 32.6, lon: -96.3, critical: true },
  { id: 'b', name: 'Hospital', cat: 'hospital', lifeline: 'health', lat: 32.7, lon: -96.2 },
  { id: 'c', name: 'No place', lifeline: 'energy', lat: '', lon: '' },
  { id: 'd', name: 'No lifeline', lat: 32.5, lon: -96.1 },
  { id: 'e', name: 'Registrant', cat: 'steer', lifeline: 'health', lat: 32.5, lon: -96.1 },
  { id: 'f', name: 'Gone', lifeline: 'water', lat: 32.5, lon: -96.1, deletedAt: '2027-01-01' },
];
const now = { water: { key: 'water', status: 'unstable', at: '2027-01-01T12:00:00Z', by: 'Pat', note: 'Boil notice' } };
t('only located, live, non-sensitive facilities with a lifeline', () => {
  const g = L.lifelineGeo(facs, now, { incidentName: 'Ice Storm' });
  assert.deepEqual(g.features.map(f => f.properties.id).sort(), ['a', 'b']);
});
t('colored by the lifeline status; not assessed when none is set', () => {
  const g = L.lifelineGeo(facs, now), by = Object.fromEntries(g.features.map(f => [f.properties.id, f.properties]));
  assert.equal(by.a.status, 'unstable'); assert.equal(by.b.status, 'unknown'); assert.equal(by.b.statusLabel, 'Not assessed');
  assert.equal(g.features.at(-1).properties.id, 'a', 'unstable drawn on top');
});
t('counts', () => assert.deepEqual(L.lifelineCounts(L.lifelineGeo(facs, now)), { total: 2, unstable: 1, stabilizing: 0, stable: 0, unknown: 1 }));
t('popup escapes and links to set status', () => {
  const h = L.lifelinePopup({ ...L.lifelineGeo([{ ...facs[0], name: '<b>x</b>' }], now, { incidentName: 'Ice Storm' }).features[0].properties });
  assert.ok(h.includes('&lt;b&gt;x&lt;/b&gt;') && /Water Systems lifeline/.test(h) && /Unstable/.test(h) && /sitrep\.html/.test(h) && /Ice Storm/.test(h) && !/\u2014/.test(h));
  assert.ok(/No incident open/.test(L.lifelinePopup({ name: 'x', life: 'Energy', statusLabel: 'Not assessed' })));
});
console.log(`All lifeline layer tests passed (${pass})`);
