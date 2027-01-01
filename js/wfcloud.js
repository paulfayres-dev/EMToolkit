// Wildland readiness data: on the shared server (migration 0010) when signed
// in with an agency, else in this browser (store.js) so the county board is
// usable today. The two stores keep the same shapes (wfreadylib.js
// fromServerDept / fromServerRow), so the page does not care which it has.
//
// Department link keys only exist on the server path: wf_rotate_link returns
// a key once, and this module never saves it anywhere. The page holds it in
// memory to show it and build the morning request, and forgets it on reload.
import * as store from './store.js';
import * as R from './rolelib.js';
import * as C from './cloud.js';
import { fromServerDept, fromServerRow, DEFAULT_QUALS, DEFAULT_PAR, TZ } from './wfreadylib.js';

const DEPT_COLS = 'id, agency_id, name, kind, linked_agency_id, email, roster, sort_order, link_enabled, link_rotated_at, exercise, created_at, updated_at, deleted_at';
const ROW_COLS = 'id, department_id, agency_id, day, units, staffing, available_until, note, source, submitted_name, submitted_at, exercise, created_at, updated_at, deleted_at';
const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

export const DEFAULT_SETTINGS = { tz: TZ, quals: DEFAULT_QUALS, checklist: {}, locations: [], parMinutes: DEFAULT_PAR };

/** Device store: departments, statuses and mornings in this browser. */
export function deviceStore() {
  const S = () => ({ ...DEFAULT_SETTINGS, ...(store.settings().wfready || {}) });
  return {
    cloud: false, label: 'This device only',
    async settings() { return S(); },
    async saveSettings(patch) { store.saveSettings({ wfready: { ...(store.settings().wfready || {}), ...patch } }); return S(); },
    async depts() { return store.list('wfdepts').sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name)); },
    async saveDept(d) { return store.put('wfdepts', { ...d, roster: d.roster || [], kind: d.kind || 'volunteer' }); },
    async removeDept(id) { store.remove('wfdepts', id); },
    async statuses(from, to) { return store.list('wfstatus', r => r.day >= from && r.day <= to); },
    async postStatus(row) { return store.put('wfstatus', { ...row, source: row.source || 'fmo', submittedAt: new Date().toISOString() }); },
    async removeStatus(id) { store.remove('wfstatus', id); },
    async morning(day, exercise) { return store.list('wfmorning', m => m.day === day && !!m.exercise === !!exercise)[0] || null; },
    async saveMorning(rec) { const cur = await this.morning(rec.day, rec.exercise); return store.put('wfmorning', { ...(cur ? { id: cur.id } : {}), ...rec }); },
    async rotateLink() { throw new Error('Department links need the shared server. Sign in to the shared server to make them.'); },
    async disableLink() { throw new Error('Department links need the shared server.'); },
  };
}

/** Shared server store for one agency (the county FMO). */
export function cloudStore(m) {
  const agencyId = m.agency_id, db = () => C.db();
  const toSettings = (r) => r ? { tz: r.tz, quals: r.quals, checklist: r.checklist, locations: r.locations, parMinutes: r.par_minutes } : { ...DEFAULT_SETTINGS };
  return {
    cloud: true, agencyId, membership: m, role: m.role, label: m.agency?.name || 'Shared server',
    canEdit: R.canEdit(m, 'wildland'),
    async settings() { const { data, error } = await db().from('wf_settings').select('*').eq('agency_id', agencyId).maybeSingle(); fail(error); return toSettings(data); },
    async saveSettings(p) {
      const row = { agency_id: agencyId, ...(p.tz != null ? { tz: p.tz } : {}), ...(p.quals ? { quals: p.quals } : {}), ...(p.checklist ? { checklist: p.checklist } : {}), ...(p.locations ? { locations: p.locations } : {}), ...(p.parMinutes ? { par_minutes: p.parMinutes } : {}) };
      const { data, error } = await db().from('wf_settings').upsert(row, { onConflict: 'agency_id' }).select('*').single(); fail(error); return toSettings(data);
    },
    async depts() {
      const { data, error } = await db().from('wf_departments').select(DEPT_COLS).is('deleted_at', null).order('sort_order').order('name'); fail(error);
      return (data || []).map(fromServerDept);
    },
    async saveDept(d) {
      const row = { name: d.name, kind: d.kind || 'volunteer', email: d.email || '', roster: d.roster || [], sort_order: d.sort || 0, exercise: !!d.exercise, linked_agency_id: d.linkedAgencyId || null };
      const q = d.id ? db().from('wf_departments').update(row).eq('id', d.id) : db().from('wf_departments').insert({ ...row, agency_id: agencyId });
      const { data, error } = await q.select(DEPT_COLS); fail(error);
      if (!data?.length) throw new Error('Not saved: you may not have permission to change this.');
      return fromServerDept(data[0]);
    },
    async removeDept(id) { const { error } = await db().from('wf_departments').update({ deleted_at: new Date().toISOString() }).eq('id', id); fail(error); },
    async statuses(from, to) {
      const { data, error } = await db().from('wf_daily_status').select(ROW_COLS).gte('day', from).lte('day', to).order('submitted_at', { ascending: false }).limit(2000); fail(error);
      return (data || []).map(fromServerRow);
    },
    async postStatus(r) {
      const row = { department_id: r.deptId, day: r.day, units: r.units || [], staffing: r.staffing || {}, available_until: r.availableUntil || null, note: r.note || '', submitted_name: r.submittedName || '', exercise: !!r.exercise };
      const { data, error } = await db().from('wf_daily_status').insert(row).select(ROW_COLS); fail(error); return fromServerRow(data[0]);
    },
    async removeStatus(id) { const { error } = await db().from('wf_daily_status').update({ deleted_at: new Date().toISOString() }).eq('id', id); fail(error); },
    async morning(day, exercise) {
      const { data, error } = await db().from('wf_morning').select('*').eq('agency_id', agencyId).eq('day', day).eq('exercise', !!exercise).maybeSingle(); fail(error);
      return data ? { id: data.id, day: data.day, exercise: data.exercise, danger: data.danger, category: data.category, checklist: data.checklist, prestage: data.prestage, notes: data.notes, updatedByName: data.updated_by_name, updatedAt: data.updated_at } : null;
    },
    async saveMorning(rec) {
      const row = { agency_id: agencyId, day: rec.day, exercise: !!rec.exercise, danger: rec.danger || '', category: rec.category || '', checklist: rec.checklist || {}, prestage: rec.prestage || [], notes: rec.notes || '', updated_by_name: rec.updatedByName || '' };
      const { data, error } = await db().from('wf_morning').upsert(row, { onConflict: 'agency_id,day,exercise' }).select('*').single(); fail(error);
      return { ...rec, id: data.id, updatedAt: data.updated_at };
    },
    async rotateLink(id) { return C.rpc('wf_rotate_link', { dept: id }); },
    async disableLink(id) { return C.rpc('wf_disable_link', { dept: id }); },
    /** Agencies this one has an active agreement with (for linking a portal department). Empty if the list cannot be read. */
    async partners() {
      try {
        const { data, error } = await db().from('agreements').select('agency_a, agency_b, status').eq('status', 'active'); fail(error);
        const ids = [...new Set((data || []).map(a => a.agency_a === agencyId ? a.agency_b : a.agency_b === agencyId ? a.agency_a : null).filter(Boolean))];
        if (!ids.length) return [];
        const { data: ag } = await db().from('agencies').select('id, name').in('id', ids);
        return ids.map(id => ({ id, name: ag?.find(a => a.id === id)?.name || id }));
      } catch { return []; }
    },
    /** A portal department's units from its own Resource Inventory (public.resources, apparatus). */
    async myApparatus(agency) {
      try { const { data, error } = await db().from('resources').select('id, name, type, category, status, details').eq('agency_id', agency).eq('kind', 'apparatus').is('deleted_at', null); fail(error); return data || []; } catch { return []; }
    },
  };
}

/**
 * Which store to use: the shared server when signed in with an active agency, else this device.
 * Returns { st, why, memberships }.
 */
export async function pickStore() {
  if (!C.hasStoredSession()) return { st: deviceStore(), why: 'signed-out' };
  try {
    await C.loadLib();
    const list = await C.myAgencies();
    const m = C.pickAgency(list);
    if (!m) return { st: deviceStore(), why: 'no-agency' };
    return { st: cloudStore(m), why: 'cloud', memberships: list };
  } catch (e) { return { st: deviceStore(), why: 'error', error: e.message }; }
}
