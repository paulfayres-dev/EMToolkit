// Sharing incident records through the server: the rules, and the store merge they rely on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const L = await import('../js/recsynclib.js');
const store = await import('../js/store.js');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log(`PASS ${name}`); };

t('the collections that sync match server change 0012', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0012_incident_records.sql', import.meta.url), 'utf8');
  const list = sql.match(/col in \(([\s\S]*?)\)\),/)[1].match(/'([a-z0-9]+)'/g).map(s => s.slice(1, -1));
  assert.deepEqual([...list].sort(), [...L.SYNC_COLS].sort());
});
t('resident and patient records never sync', () => {
  for (const c of ['fatalities', 'mcitransports', 'rides', 'pickups', 'eacalls', 'settings']) assert.ok(!L.SYNC_COLS.includes(c), c);
});
t('pending: changed since last sync, not another agency\'s, not refused unless changed again', () => {
  const st = L.freshState('A');
  const recs = [{ id: '1', updatedAt: 't1', agencyId: null }, { id: '2', updatedAt: 't1', agencyId: 'A' }, { id: '3', updatedAt: 't1', agencyId: 'B' }, { id: '4', updatedAt: 't2', agencyId: 'A' }];
  L.markSynced(st, 'log', [{ id: '2', updatedAt: 't1' }]);
  L.markRejected(st, 'log', { id: '4', updatedAt: 't2' });
  assert.deepEqual(L.pending(recs, st, 'log', 'A').map(r => r.id), ['1']);
  recs[3].updatedAt = 't3'; recs[1].updatedAt = 't9';
  assert.deepEqual(L.pending(recs, st, 'log', 'A').map(r => r.id), ['1', '2', '4']);
});
t('switching agency starts the sync over (records stay on the device)', () => {
  const saved = { aid: 'A', cursor: 'x', synced: { log: { 1: 't' } }, rejected: {} };
  assert.equal(L.stateFor(saved, 'A').cursor, 'x');
  assert.deepEqual(L.stateFor(saved, 'B'), L.freshState('B'));
  assert.deepEqual(L.stateFor(null, 'B'), L.freshState('B'));
});
t('pull starts two minutes before the last change seen', () => {
  assert.equal(L.sinceFor(null), null);
  assert.equal(L.sinceFor('2027-01-01T10:05:00.000Z'), '2027-01-01T10:03:00.000Z');
});
t('server rows: grouped by collection, deletes carried over, unknown kinds skipped', () => {
  const g = L.byCol([{ col: 'log', data: { id: 'a' }, deleted_at: '2027-01-01T00:00:00Z' }, { col: 'log', data: { id: 'b' } }, { col: 'rides', data: { id: 'c' } }]);
  assert.deepEqual(Object.keys(g), ['log']);
  assert.equal(g.log[0].deletedAt, '2027-01-01T00:00:00Z');
  assert.equal(g.log[1].deletedAt, undefined);
});
t('too large to send', () => {
  assert.ok(L.tooBig({ id: 'x', s: 'a'.repeat(L.MAX_BYTES) }));
  assert.ok(!L.tooBig({ id: 'x', s: 'short' }));
});
t('status sentence: off, viewer, waiting, offline', () => {
  assert.match(L.statusText({ mode: 'off' }), /this device only/);
  assert.match(L.statusText({ mode: 'account', agencyName: 'Test OEM', at: '2027-01-01T10:00:00Z', canPush: false, waiting: 0 }), /shared with Test OEM.*you can view them/);
  assert.match(L.statusText({ mode: 'account', at: '2027-01-01T10:00:00Z', canPush: true, waiting: 3 }), /3 changes waiting/);
  assert.match(L.statusText({ mode: 'device', error: 'offline', waiting: 1 }), /cannot reach.*1 change waiting/);
});
t('store.merge: takes in newer or equal copies as they are, keeps newer local edits, no new time', () => {
  store.put('log', { id: 'm1', text: 'local' });
  const local = store.get('log', 'm1');
  assert.equal(store.merge('log', [{ ...local, text: 'older', updatedAt: '2000-01-01T00:00:00.000Z' }]), 0);
  assert.equal(store.get('log', 'm1').text, 'local');
  const newer = { ...local, text: 'from server', updatedAt: '2999-01-01T00:00:00.000Z' };
  assert.equal(store.merge('log', [newer, { id: 'm2', text: 'new one', updatedAt: '2027-01-01T00:00:00.000Z' }]), 2);
  assert.equal(store.get('log', 'm1').text, 'from server');
  assert.equal(store.get('log', 'm1').updatedAt, '2999-01-01T00:00:00.000Z');
  assert.equal(store.merge('log', [newer]), 0, 'same copy again changes nothing');
});
t('store.merge: a delete from the server hides the record; all() still has the tombstone', () => {
  store.merge('log', [{ id: 'm2', text: 'new one', updatedAt: '2027-01-02T00:00:00.000Z', deletedAt: '2027-01-02T00:00:00.000Z' }]);
  assert.equal(store.get('log', 'm2'), null);
  assert.ok(store.all('log').some(r => r.id === 'm2' && r.deletedAt));
});
console.log(`\nall ${pass} recsync tests passed`);
