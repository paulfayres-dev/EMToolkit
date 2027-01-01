// Agency-wide settings: one record. Signed out it lives on this device. Signed
// in, it is the agency's shared record: admins save it for everyone and every
// member inherits it as the default (js/usersync.js).
import * as store from './store.js';

const DEFAULTS = { name: '', short: '', url: '', phone: '', sender: '', city: '', county: '', state: '', nwsOffice: '', opHours: 12, opShift: '' };
const WARN_KEY = 'plumescope:agency';

export function agency() {
  const rec = store.list('agency')[0];
  if (rec) return { ...DEFAULTS, ...rec };
  // First run: pick up what the public-warning drawer already saved.
  let w = {}; try { w = JSON.parse(localStorage.getItem(WARN_KEY) || '{}'); } catch { /* ignore */ }
  return { ...DEFAULTS, name: w.agency || '', short: w.short || '', url: w.url || '', phone: w.phone || '', sender: w.sender || '' };
}
export function saveAgency(patch) {
  const cur = store.list('agency')[0];
  const rec = store.put('agency', { ...(cur ? { id: cur.id } : {}), ...patch });
  // Keep the warning drawer (PlumeScope) in step.
  try {
    let w = {}; try { w = JSON.parse(localStorage.getItem(WARN_KEY) || '{}'); } catch { /* ignore */ }
    localStorage.setItem(WARN_KEY, JSON.stringify({ ...w, agency: rec.name, short: rec.short, url: rec.url, phone: rec.phone, sender: rec.sender }));
  } catch { /* storage unavailable */ }
  // Signed in as an agency admin, js/usersync.js saves this for the whole agency.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('emt:agencysaved'));
  return { ...DEFAULTS, ...rec };
}

/** End of the first Operational Period: the next shift change, or start + length. */
export function firstPeriodEnd(startMs, a = agency()) {
  const len = Math.max(1, +a.opHours || 12) * 3600000;
  const m = String(a.opShift || '').match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return startMs + len;
  const d = new Date(startMs); d.setHours(+m[1], +m[2], 0, 0);
  let t = d.getTime();
  while (t <= startMs + 3600000) t += len;   // at least an hour long
  while (t - len > startMs + 3600000) t -= len;
  return t;
}
