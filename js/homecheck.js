// The home page checks the next 24 hours itself: the hazard feeds for your
// area and today's fire danger for your county, saved where the other pages
// read them (settings.hzLast and settings.wildland.nfdrs). Nothing here is
// typed or guessed: a feed that does not answer is left as it was.
import * as store from './store.js';
import * as HZ from './hazfeeds.js';
import * as NF from './nfdrsfeeds.js';
import { fetchInto, briefRecord } from './hazwatch.js';
import { currentSpec, resolve } from './watcharea.js';
import { county as countyOf } from './txcounties.js';
import { agency as myAgency } from './agency.js';

const deviceToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const D = {}, SRC = {};

/**
 * Run the hazard feeds for your area and save the levels the home shows.
 * With no area chosen yet, the county the fire danger uses stands in (its
 * center, 15 miles around), so a new device still gets a briefing.
 * Returns { ok, usedDefault }.
 */
export async function checkHazards({ county } = {}) {
  let spec = currentSpec(), usedDefault = false;
  if (!spec) { const c = fireCounty(store.settings(), county); usedDefault = c.isDefault; spec = { kind: 'point', lat: c.lat, lon: c.lon, label: `${c.name} County`, radius: 15 }; }
  const area = await resolve(spec);
  let tz;
  try { const f = area.sites?.[0] || area; tz = (await HZ.pointInfo(f.lat, f.lon))?.tz; } catch { /* the time zone only shapes wording */ }
  await fetchInto(D, SRC, area, { force: true });
  // Without the warnings feed a briefing would wrongly read "nothing above normal": keep the last good one.
  if (!SRC.alertsState?.ok) throw new Error(`the National Weather Service alerts did not answer${SRC.alertsState?.err ? ` (${SRC.alertsState.err})` : ''}`);
  store.saveSettings({ hzLast: { ...briefRecord(D, area, tz), usedDefault } });
  return { ok: true, usedDefault };
}

/**
 * The county the fire danger is for: the Wildland setting, else the agency's
 * county (this device's agency settings or the signed-in agency), else the
 * same default the Wildland Fire page uses. isDefault says which.
 */
export function fireCounty(s = store.settings(), signedCounty = '') {
  const c = countyOf(s.wildland?.county) || countyOf(myAgency().county) || countyOf(signedCounty);
  return c ? { ...c, isDefault: false } : { ...countyOf('Kaufman'), isDefault: true };
}

/**
 * Today's fire danger from the forecast (the county's lowest to highest), saved
 * the same way Wildland Readiness saves it. Returns the saved record or null.
 */
export async function checkFireDanger({ county } = {}) {
  const s = store.settings(), w = s.wildland || {}, today = deviceToday();
  const point = w.mode === 'point' && w.lat !== '' && w.lon !== '' && Number.isFinite(+w.lat) && Number.isFinite(+w.lon);
  const c = fireCounty(s, county);
  const p = point ? { lat: +w.lat, lon: +w.lon } : { lat: c.lat, lon: c.lon, county: c.name };
  const r = await NF.fireDangerToday({ ...p, countyMax: true, state: point ? (myAgency().state || '') : 'TX', stations: s.nfdrs?.stations || '', today });
  const lv = r.values?.level; if (!lv || lv.na || !lv.n || lv.valid !== today) return null;
  const lo = Number.isInteger(lv.lo) && lv.lo < lv.n ? lv.lo - 1 : null, src = `${lv.source}${lv.note ? ` (${lv.note})` : ''}, valid ${lv.valid}`;
  const cur = store.settings().wildland || {};
  const rec = { i: lv.n - 1, lo, date: today, src, setBy: 'auto' };
  if (!(cur.nfdrs?.date === today && cur.nfdrs.i === rec.i && (cur.nfdrs.lo ?? null) === lo && cur.nfdrs.setBy === 'auto' && cur.nfdrs.src === src)) store.saveSettings({ wildland: { ...cur, nfdrs: rec } });
  return rec;
}
