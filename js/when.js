// One way to show time everywhere: stored as UTC (ISO 8601 with Z), shown
// as local time on a 24-hour clock with the time zone named.
import { tzAbbrev, deviceTimeZone } from './tz.js';

const pad2 = (n) => String(n).padStart(2, '0');
const ms = (x) => x == null || x === '' ? NaN : typeof x === 'number' ? x : x instanceof Date ? x.getTime() : Date.parse(x);

/** The zone this device shows, e.g. "America/Chicago". */
export const zone = () => deviceTimeZone();
/** Short zone name at an instant, e.g. "CST" or "CDT". */
export const zoneAbbr = (t = Date.now()) => tzAbbrev(zone(), new Date(ms(t)));
/** Offset from UTC at an instant, e.g. "UTC−6". */
export function utcOffset(t = Date.now()) {
  const m = -new Date(ms(t)).getTimezoneOffset();
  if (!m) return 'UTC';
  const a = Math.abs(m);
  return `UTC${m > 0 ? '+' : '−'}${Math.floor(a / 60)}${a % 60 ? `:${pad2(a % 60)}` : ''}`;
}
/** "14:37" (24-hour, local). */
export function hm(t) { const n = ms(t); if (!isFinite(n)) return ''; const d = new Date(n); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
/** "Dec 3" (local). */
export function md(t) { const n = ms(t); return isFinite(n) ? new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; }
/** "Thu, Dec 3" (local). */
export function day(t) { const n = ms(t); return isFinite(n) ? new Date(n).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''; }
const today = (n) => new Date(n).toDateString() === new Date().toDateString();
/** "14:37 CST" today, else "Dec 3 14:37 CST". */
export function when(t, { zone: z = true } = {}) {
  const n = ms(t); if (!isFinite(n)) return '';
  return `${today(n) ? '' : `${md(n)} `}${hm(n)}${z ? ` ${zoneAbbr(n)}` : ''}`;
}
/** "Thu, Dec 3 2026 14:37 CST": always with the date. */
export function full(t, { zone: z = true, year = true } = {}) {
  const n = ms(t); if (!isFinite(n)) return '';
  const d = new Date(n);
  return `${day(n)}${year ? ` ${d.getFullYear()}` : ''} ${hm(n)}${z ? ` ${zoneAbbr(n)}` : ''}`;
}
/** Value for a datetime field: local "YYYY-MM-DDTHH:MM". */
export function localInput(t) { const n = ms(t); if (!isFinite(n)) return ''; const d = new Date(n); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
/** A datetime field's local value to a UTC ISO string for storage. */
export function toUTC(local) { const n = Date.parse(local); return isFinite(n) ? new Date(n).toISOString() : null; }
/** "Times shown in CST (UTC−6)". */
export const zoneNote = (t = Date.now()) => `Times shown in ${zoneAbbr(t)} (${utcOffset(t)}), 24-hour clock. Saved in UTC.`;
