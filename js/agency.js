// Agency-wide settings. One record for now, saved on this device; it carries
// the platform fields so it becomes the agency's shared record once accounts exist.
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
