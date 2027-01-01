// Bring the old Wildland Fire app's data (wildland/index.html, keys wfms.*)
// into the Toolkit. Reads the old keys only: nothing under wfms.*,
// anchorpoint.* or fwat.* is ever changed or removed. Safe to run more than
// once: every record made here carries the old id, and a record whose old id
// is already here is skipped.
//
// Apparatus (wfms.assets.v1) goes to the shared Resource Inventory
// (server table `resources`) when this browser is signed in with an editor or
// admin role, and each unit's maintenance log goes to Equipment repairs
// (server table `repairs`). Inventory and Equipment are server only, so when
// not signed in the units go to the Firefighting page's department roster
// (local `firedepts`), which Resource Inventory brings in with its
// "From the Firefighting page" button. Maintenance entries then wait (they
// stay in the old key) until the page runs signed in.
//
// Declarations are not handled here (the Declarations page does that).
import * as store from './store.js';
import * as R from './rolelib.js';
import { validatePlan, KAUFMAN_PLAN } from './firewxlib.js';

const OLD = {
  assets: ['wfms.assets.v1', 'anchorpoint.assets.v1'],
  plan: ['wfms.responsePlan.v2', 'fwat.responsePlan.v2'],
  profile: ['wfms.profile.v1', 'anchorpoint.profile.v1'],
};
/** The first old key that holds JSON, parsed; null when none. */
export function readOld(keys, storage = globalThis.localStorage) {
  for (const k of keys) {
    let v = null; try { v = storage?.getItem(k); } catch { /* blocked */ }
    if (v == null) continue;
    try { return { key: k, value: JSON.parse(v) }; } catch { return { key: k, value: null, bad: true }; }
  }
  return null;
}
const str = (v) => String(v ?? '').trim();
const num = (v) => { const s = str(v); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const isoOf = (v) => { const s = str(v); if (!s) return null; const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// ── the mapping (spec section d.3) ──────────────────────────────────────
const CATEGORY = { engine: 'engine', brush: 'engine', tender: 'tender', rescue: 'rescue', command: 'command', dozer: 'dozer', support: 'other', other: 'other' };
const STATUS = { in: 'in_service', reserve: 'reserve', out: 'out_of_service', assigned: 'committed' };
const AVAIL = { available: 'available', request: 'limited', district: 'local', no: 'unavailable', '': 'local' };
/** NIMS type for the inventory: engines, brush and dozers keep "Type n"; tenders and others are left for the user to pick. */
function typeOf(a) {
  const n = num(a.nimsType), cat = CATEGORY[a.kind] || 'other';
  if (n == null) return '';
  if (cat === 'engine' && n >= 1 && n <= 7) return `Type ${n}`;
  if (cat === 'dozer' && n >= 1 && n <= 3) return `Type ${n}`;
  return '';
}
/** One old apparatus record to an Inventory `resources` row (agency_id added by the caller). */
export function assetToResource(a) {
  const details = { wfms_id: a.id, exercise: !!a.exercise };
  const put = (k, v) => { if (v !== null && v !== '') details[k] = v; };
  put('radio_id', str(a.radioId)); put('gallons', num(a.tankGal)); put('pump_gpm', num(a.pumpGpm)); put('drive', str(a.drive));
  put('seats', num(a.seats)); put('year', num(a.year)); put('make_model', str(a.makeModel));
  if (a.kind === 'brush') details.wfms_kind = 'brush';
  if (str(a.nimsType)) details.wfms_nims_type = str(a.nimsType);
  return {
    kind: 'apparatus', category: CATEGORY[a.kind] || 'other', type: typeOf(a), name: str(a.unit), qty: 1, station: str(a.station),
    status: STATUS[a.status] || 'in_service', availability: AVAIL[str(a.aid)] ?? 'local', notes: str(a.notes), details,
  };
}
/** Why a unit needs a look after it comes in (type not set), or ''. */
export function needsType(a) {
  if (a.kind === 'tender') return 'tender: pick Support or Tactical';
  if (a.kind === 'brush' && !typeOf(a)) return 'brush truck with no NIMS type';
  return '';
}
const tag = (m) => `(Wildland Fire log entry ${m.id})`;
/** One maintenance entry to an Equipment `repairs` row, done. */
export function maintToRepair(m, resourceId) {
  return {
    resource_id: resourceId, problem: str(m.type) || 'Maintenance', cause: '', assignee: '',
    notes: [str(m.note), str(m.byName) ? `Logged by ${str(m.byName)}.` : '', tag(m)].filter(Boolean).join(' '),
    status: 'done', done_at: isoOf(m.date) || isoOf(m.loggedAt), cost: null, out_of_service: false,
  };
}
/** Firefighting unit type for the local roster fallback. */
function fireType(a) {
  const n = num(a.nimsType);
  if ((a.kind === 'engine' || a.kind === 'brush') && n >= 1 && n <= 7) return `e${n}`;
  if (a.kind === 'tender') return 'tts';
  if (a.kind === 'rescue') return 'rescue';
  if (a.kind === 'command') return 'cmd';
  return 'other';
}
/** One old apparatus record to a Firefighting roster unit; every old field is kept under `wfms`. */
export function assetToFireUnit(a) {
  return {
    id: `wfms-${a.id}`, name: str(a.unit), type: fireType(a), gallons: num(a.tankGal) || 0, crew: num(a.seats) || 0,
    wfms: { id: a.id, kind: a.kind || '', nimsType: str(a.nimsType), radioId: str(a.radioId), station: str(a.station), status: str(a.status), aid: str(a.aid), pumpGpm: num(a.pumpGpm), drive: str(a.drive), year: num(a.year), makeModel: str(a.makeModel), notes: str(a.notes), maintenance: Array.isArray(a.maintenance) ? a.maintenance : [] },
  };
}
const assetsOf = (storage) => { const o = readOld(OLD.assets, storage); return { key: o?.key || null, list: Array.isArray(o?.value) ? o.value.filter(a => a && a.id && str(a.unit)) : [], bad: !!o?.bad }; };

/**
 * Bring in the old apparatus. `cloud` is { agencyId, select(table, build), insert(table, row) }
 * for a signed-in editor (see cloudFor), or null for the local roster.
 * Exercise units are skipped unless includeExercise. Returns a result with counts and one line of text.
 */
export async function migrateWfmsApparatus({ storage = globalThis.localStorage, cloud = null, includeExercise = false } = {}) {
  const { key, list, bad } = assetsOf(storage);
  const res = { target: cloud ? 'inventory' : 'firefighting', found: list.length, added: 0, skipped: 0, exercise: 0, repairs: 0, repairsSkipped: 0, waiting: 0, check: [], errors: [], key };
  if (bad) res.errors.push(`${key} could not be read.`);
  const units = list.filter(a => { if (a.exercise && !includeExercise) { res.exercise++; return false; } return true; });
  if (cloud) {
    const have = await cloud.select('resources', q => q.eq('agency_id', cloud.agencyId).eq('kind', 'apparatus').is('deleted_at', null));
    const byOld = new Map();
    for (const r of have) { const d = r.details || {}; const id = d.wfms_id || (String(d.fromFireUnit || '').startsWith('wfms-') ? d.fromFireUnit.slice(5) : null); if (id) byOld.set(id, r); }
    const reps = await cloud.select('repairs', q => q.eq('agency_id', cloud.agencyId).is('deleted_at', null));
    for (const a of units) {
      let r = byOld.get(a.id);
      if (r) res.skipped++;
      else {
        try { r = await cloud.insert('resources', { agency_id: cloud.agencyId, ...assetToResource(a) }); byOld.set(a.id, r); res.added++; const w = needsType(a); if (w) res.check.push(`${str(a.unit)} (${w})`); }
        catch (e) { res.errors.push(`${str(a.unit)}: ${e.message}`); continue; }
      }
      for (const m of Array.isArray(a.maintenance) ? a.maintenance : []) {
        if (!m?.id) continue;
        if (reps.some(x => x.resource_id === r.id && String(x.notes || '').includes(tag(m)))) { res.repairsSkipped++; continue; }
        try { const x = await cloud.insert('repairs', { agency_id: cloud.agencyId, ...maintToRepair(m, r.id) }); reps.push(x || { resource_id: r.id, notes: tag(m) }); res.repairs++; }
        catch (e) { res.errors.push(`${str(a.unit)} log: ${e.message}`); }
      }
    }
  } else {
    const depts = store.list('firedepts');
    const known = new Set(depts.flatMap(d => (d.units || []).map(u => u.id)));
    const groups = new Map();
    for (const a of units) {
      res.waiting += (Array.isArray(a.maintenance) ? a.maintenance.length : 0);
      if (known.has(`wfms-${a.id}`)) { res.skipped++; continue; }
      const st = str(a.station) || 'Wildland Fire apparatus';
      if (!groups.has(st)) groups.set(st, []);
      groups.get(st).push(a);
    }
    for (const [st, as] of groups) {
      const d = depts.find(x => x.legacy?.wfmsStation === st) || depts.find(x => str(x.name).toLowerCase() === st.toLowerCase());
      const add = as.map(assetToFireUnit);
      if (d) store.put('firedepts', { id: d.id, units: [...(d.units || []), ...add] });
      else store.put('firedepts', { name: st, short: '', kind: 'volunteer', esd: '', chief: '', phone: '', radio: '', addr: '', note: 'Units brought in from the old Wildland Fire app. Check the department name and kind.', units: add, lat: null, lon: null, legacy: { source: 'wfms', wfmsStation: st, migratedAt: new Date().toISOString() } });
      res.added += add.length;
      for (const a of as) if (a.kind === 'tender') res.check.push(`${str(a.unit)} (set as a support tender; change it if tactical)`); else if (fireType(a) === 'other' && a.kind === 'brush') res.check.push(`${str(a.unit)} (brush truck with no NIMS type)`);
    }
  }
  res.text = apparatusLine(res);
  return res;
}
function apparatusLine(r) {
  if (!r.found && !r.errors.length) return '';
  const where = r.target === 'inventory' ? 'Resource Inventory' : 'the Firefighting roster';
  const bits = [];
  bits.push(r.added ? `${r.added} unit${r.added === 1 ? '' : 's'} brought in to ${where}` : `apparatus already in ${where}`);
  if (r.exercise) bits.push(`${r.exercise} exercise unit${r.exercise === 1 ? '' : 's'} left out`);
  if (r.repairs) bits.push(`${r.repairs} maintenance entr${r.repairs === 1 ? 'y' : 'ies'} added to Equipment repairs`);
  if (r.target !== 'inventory' && r.waiting) bits.push(`${r.waiting} maintenance entr${r.waiting === 1 ? 'y waits' : 'ies wait'} for sign-in to go to Equipment repairs`);
  if (r.check.length) bits.push(`check: ${r.check.join(', ')}`);
  if (r.errors.length) bits.push(`problems: ${r.errors.join('; ')}`);
  return `Old Wildland Fire apparatus: ${bits.join('; ')}.`;
}

/**
 * Plan settings, custom plans and the profile name. Sets settings.wildland
 * fields that are not set yet; custom plans become `wfplans` records (invalid
 * ones are listed, not dropped silently); the old profile name becomes the
 * "You are" name only when there is none. Today's danger level is not carried
 * over (it is a daily value and may be stale).
 */
export function migrateWfmsSettings({ storage = globalThis.localStorage } = {}) {
  const res = { plans: 0, plansSkipped: 0, invalid: [], settings: [], name: false, staleLevel: false };
  const o = readOld(OLD.plan, storage)?.value;
  if (o && typeof o === 'object') {
    const ids = new Map([[KAUFMAN_PLAN.id, KAUFMAN_PLAN.id]]);
    const have = store.list('wfplans');
    for (const [oldId, p] of Object.entries(o.customPlans && typeof o.customPlans === 'object' ? o.customPlans : {})) {
      const e = validatePlan(p);
      if (e.length) { res.invalid.push(`${p?.name || oldId}: ${e.join(' ')}`); continue; }
      const cur = have.find(x => x.legacy?.id === oldId);
      if (cur) { res.plansSkipped++; ids.set(oldId, cur.id); continue; }
      const { id, ...rest } = p;
      const rec = store.put('wfplans', { ...rest, source: 'wfms', legacy: { source: 'wfms', id: oldId, migratedAt: new Date().toISOString() } });
      ids.set(oldId, rec.id); res.plans++;
    }
    const wl = { ...(store.settings().wildland || {}) }, patch = {};
    const set = (k, v, ok) => { if (ok && wl[k] === undefined) { patch[k] = v; res.settings.push(k); } };
    set('county', o.county, typeof o.county === 'string' && o.county);
    set('planId', ids.get(o.planId), ids.has(o.planId));
    set('staffStart', o.staffStart, typeof o.staffStart === 'string' && o.staffStart.trim());
    set('staffEnd', o.staffEnd, typeof o.staffEnd === 'string' && o.staffEnd.trim());
    set('circ', o.circ, o.circ && typeof o.circ === 'object');
    set('rfOverride', o.rfOverride, o.rfOverride === true || o.rfOverride === false);
    if (Object.keys(patch).length) store.saveSettings({ wildland: { ...wl, ...patch, fromWfms: true } });
    res.staleLevel = typeof o.nfdrs === 'number';
  }
  const prof = readOld(OLD.profile, storage)?.value;
  const s = store.settings();
  if (prof?.name && !s.operator && !(s.profile || {}).name) { store.saveSettings({ operator: str(prof.name) }); res.name = true; }
  const bits = [];
  if (res.settings.length) bits.push(`plan settings (${res.settings.join(', ')})`);
  if (res.plans) bits.push(`${res.plans} response plan${res.plans === 1 ? '' : 's'}`);
  if (res.name) bits.push('your name');
  if (res.invalid.length) bits.push(`plans not brought in: ${res.invalid.join('; ')}`);
  res.text = bits.length ? `Old Wildland Fire settings brought in: ${bits.join('; ')}.` : '';
  return res;
}

/** A cloud adapter for a signed-in editor or admin, or null (signed out, offline or a viewer). */
export async function cloudFor() {
  const { hasSignIn } = await import('./facilities.js');
  if (!hasSignIn()) return null;
  if (!globalThis.supabase?.createClient) {
    await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = new URL('../vendor/supabase.js', import.meta.url).href; sc.onload = res; sc.onerror = () => rej(new Error('sign-in library did not load')); document.head.appendChild(sc); });
  }
  const C = await import('./cloud.js');
  if (!(await C.user())) return null;
  const cur = C.pickAgency(await C.myAgencies());
  if (!cur || !R.canEdit(cur, 'wildland')) return null;
  return { agencyId: cur.agency_id, select: C.select, insert: C.insert };
}
/** Is there anything of the old app's to bring in? */
export const hasOldData = (storage = globalThis.localStorage) => !!(readOld(OLD.assets, storage) || readOld(OLD.plan, storage) || readOld(OLD.profile, storage));
