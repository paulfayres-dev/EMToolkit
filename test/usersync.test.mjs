// Per-person profile saving and per-agency inherited settings: the rules.
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const U = await import('../js/usersync.js');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log(`PASS ${name}`); };

t('server row becomes the device profile, tagged with who it belongs to', () => {
  const p = U.profileFromRow({ display_name: 'A Person', title: 'EMC', call_sign: 'KD5ABC', phone: '555' }, { email: 'a@x.test', agencyName: 'Test OEM', uid: 'u1' });
  assert.deepEqual(p, { name: 'A Person', title: 'EMC', callSign: 'KD5ABC', phone: '555', email: 'a@x.test', agency: 'Test OEM', syncedFor: 'u1' });
});
t('device profile becomes the server row; call sign upper case; older servers get name and title only', () => {
  assert.deepEqual(U.rowFromProfile({ name: ' B ', title: 'PIO', callSign: 'kd5x', phone: '1' }, { units: 'metric' }), { display_name: 'B', title: 'PIO', call_sign: 'KD5X', phone: '1', prefs: { units: 'metric' } });
  assert.deepEqual(U.rowFromProfile({ name: 'B', title: 'PIO', phone: '1' }, {}, true), { display_name: 'B', title: 'PIO' });
});
t('preferences that travel are only the personal ones', () => {
  assert.deepEqual(U.prefsOf({ myArea: 'device', myRadius: 5, meFromProfile: false, wildland: { county: 'X' } }, 'imperial'), { myArea: 'device', myRadius: 5, meFromProfile: false, units: 'imperial' });
});
t('agency payload drops this device\'s bookkeeping', () => {
  assert.deepEqual(U.agencyPayload({ id: '1', createdAt: 'a', updatedAt: 'b', name: 'OEM', county: 'Kaufman', opHours: 12 }), { name: 'OEM', county: 'Kaufman', opHours: 12 });
});
t('server wins once synced; another person\'s details never carry over', () => {
  const server = { name: 'Second User', title: 'EMC', callSign: '', phone: '' };
  assert.deepEqual(U.mergeProfile({ name: 'First User', phone: '999', syncedFor: 'u1' }, server), server);
});
t('an unsynced profile from before sign-in fills only blank server fields', () => {
  const m = U.mergeProfile({ name: 'Typed', title: 'X', phone: '555', callSign: 'K5' }, { name: 'Account Name', title: 'EMC', phone: '', callSign: '' });
  assert.deepEqual(m, { name: 'Account Name', title: 'EMC', phone: '555', callSign: 'K5' });
});
const SD = await import('../js/shareddevice.js');
const full = { name: 'Jane Walkin', agency: 'Forney FD', title: 'Firefighter', email: 'jane@forney.test', phone: '972-555-0100' };
t('shared device: all five details are required', () => {
  assert.equal(SD.personProblem(full), null);
  for (const k of Object.keys(full)) assert.equal(SD.personProblem({ ...full, [k]: '' })?.field, k, k);
  assert.equal(SD.personProblem({ ...full, email: 'jane' }).field, 'email');
  assert.equal(SD.personProblem({ ...full, phone: '555-0100' }).field, 'phone');
});
t('shared device: new records are stamped with the device name', () => {
  assert.deepEqual(SD.stampFor({ token: 't', name: 'EOC Computer 1' }), { device: 'EOC Computer 1', deviceShared: true });
  assert.equal(SD.stampFor(null), null);
});
console.log(`\nall ${pass} usersync tests passed`);
