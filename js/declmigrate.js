// Bring the old Wildland Fire tool's disaster declarations into the toolkit's
// 'declarations' collection. Read only: the old keys are never edited or
// removed (Settings removes them once the user has checked). Safe to run
// again: a declaration already brought in (same old id, whether still listed
// or later removed here) is skipped.
//
// Old keys (research notes, wildland rebuild spec, a.5 and d.3):
//   wfms.declarations.v1    the list
//   wfms.declaration.v1     the single declaration an earlier build kept,
//   anchorpoint.declaration.v1  and its older name; read only when the list
//                           is empty, as the old tool did.
import * as store from './store.js';
import { logText } from './decllib.js';

export const OLD_KEYS = { list: 'wfms.declarations.v1', single: 'wfms.declaration.v1', singleOld: 'anchorpoint.declaration.v1' };
const COLLECTION_KEY = 'emt:declarations.v1';
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const nz = (v) => (v === '' || v === undefined ? null : v);
const isoOrNull = (v) => { if (!v) return null; const n = Date.parse(v); return isFinite(n) ? new Date(n).toISOString() : null; };

/** The old records from storage, as the old tool would have loaded them. */
export function readOld(ls = globalThis.localStorage) {
  const list = parse(ls.getItem(OLD_KEYS.list));
  const out = Array.isArray(list) ? list.filter(o => o && typeof o === 'object') : [];
  if (out.length) return out;
  const one = parse(ls.getItem(OLD_KEYS.single) ?? ls.getItem(OLD_KEYS.singleOld));
  if (one && typeof one === 'object' && one.county) out.push({ ...one, id: one.id || 'wfms.declaration.v1', signedAt: one.signedAt || one.issued || '', single: true });
  return out;
}

/** One old record mapped to the toolkit's record shape (no id: the store gives a UUID). */
export function mapOld(o, { migratedAt = new Date().toISOString() } = {}) {
  const t = (v) => isoOrNull(nz(v));
  const created = t(o.createdAt) || t(o.signedAt) || migratedAt;
  return {
    kind: 'county', hazard: 'wildfire', template: 'county-wildfire', templateVersion: 1,
    incidentId: null, exercise: !!o.exercise,
    jurisdiction: String(o.county || ''), signer: String(o.judge || ''), signerTitle: 'County Judge', signerEmail: String(o.judgeEmail || ''), basis: String(o.basis || ''), threat: 'imminent',
    clauses: { burning: o.burning === undefined ? true : !!o.burning, fireworks: !!o.fireworks, evacuation: !!o.evacuation, ingress: !!o.ingress, plan418173: !!o.plan418173 },
    sentAt: t(o.sentAt), sentTo: String(o.sentTo || ''), signedAt: t(o.signedAt), signedBy: String(o.signedBy || ''),
    filedAt: t(o.filedAt), filedBy: String(o.filedBy || ''), publicizedAt: t(o.publicizedAt), publicizedBy: String(o.publicizedBy || ''), publicizedWhere: '',
    renewals: [], fireworksExtension: null, hearingAt: null, endedAt: t(o.rescindedAt), endedBy: '', termination: null,
    number: '', programs: [], until: null, note: o.single ? 'Brought in from the Wildland Fire tool (earlier single declaration).' : 'Brought in from the Wildland Fire tool.',
    generated: null, by: 'Wildland Fire tool',
    src: 'wfms', srcId: String(o.id), legacy: { source: 'wfms', id: String(o.id), migratedAt },
    agencyId: o.agencyId ?? null, createdAt: created, updatedAt: t(o.updatedAt) || created, deletedAt: null,
  };
}

/** Old ids already in the collection, removed records included. */
export function importedIds(ls = globalThis.localStorage) {
  const all = parse(ls.getItem(COLLECTION_KEY));
  const ids = new Set();
  for (const r of Array.isArray(all) ? all : []) { const id = r?.legacy?.source === 'wfms' ? r.legacy.id : r?.src === 'wfms' ? r.srcId : null; if (id) ids.add(String(id)); }
  return ids;
}

/** Which old records to add and how many are already here. Pure. */
export function plan(old, have = new Set()) {
  const add = [], seen = new Set(); let skipped = 0;
  for (const o of old) {
    const id = String(o?.id ?? '');
    if (!id || have.has(id) || seen.has(id)) { skipped++; continue; }
    seen.add(id); add.push(o);
  }
  return { add, skipped };
}

/**
 * Run the import. Returns { imported, skipped, found, errors }. Each new
 * record keeps its old createdAt and updatedAt and gets one day-to-day log
 * entry saying it was brought in.
 */
export function migrateWfmsDeclarations({ ls = globalThis.localStorage, now = new Date().toISOString() } = {}) {
  const res = { imported: 0, skipped: 0, found: 0, errors: [] };
  let old;
  try { old = readOld(ls); } catch (e) { res.errors.push(String(e?.message || e)); return res; }
  res.found = old.length;
  if (!old.length) return res;
  const { add, skipped } = plan(old, importedIds(ls));
  res.skipped = skipped;
  if (!add.length) return res;
  const recs = [];
  for (const o of add) { try { recs.push({ ...mapOld(o, { migratedAt: now }), id: store.uuid() }); } catch (e) { res.errors.push(`${o?.id}: ${e?.message || e}`); } }
  // restore() keeps the old created and updated times; put() would stamp them now.
  store.restore({ app: 'em-toolkit', collections: { declarations: recs } }, { mode: 'merge' });
  store.putMany('log', recs.map(d => ({
    incidentId: null, kind: 'action', auto: true, esf: 5, exercise: d.exercise, declaration: d.id, at: now, from: 'Wildland Fire tool', fromPosition: '',
    text: `${d.exercise ? 'EXERCISE: ' : ''}Brought in from Wildland Fire: ${logText('created', { ...d, exercise: false }).replace(/ drafted\.$/, '')}${d.signedAt ? `, signed ${new Date(d.signedAt).toLocaleString('en-US')}` : ', not signed'}${d.filedAt ? `, filed ${new Date(d.filedAt).toLocaleString('en-US')}` : ''}${d.endedAt ? `, rescinded ${new Date(d.endedAt).toLocaleString('en-US')}` : ''}.`,
  })));
  res.imported = recs.length;
  try { store.saveSettings({ declMigration: { at: now, imported: res.imported, skipped: res.skipped, found: res.found, errors: res.errors } }); } catch { /* settings are extra */ }
  return res;
}
