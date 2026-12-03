// Time-zone helpers built on Intl (no tz database shipped).

/** Offset (ms) of `timeZone` from UTC at instant `t` (ms since epoch). */
export function tzOffset(timeZone, t) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, +x.value]));
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUTC - Math.floor(t / 1000) * 1000;
}

/** Wall-clock "YYYY-MM-DDTHH:MM" in `timeZone` → Date. Handles DST (two-pass). */
export function zonedToDate(local, timeZone) {
  const [d, hm] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = (hm || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  let t = guess - tzOffset(timeZone, guess);
  t = guess - tzOffset(timeZone, t);
  return new Date(t);
}

/** Date → wall-clock "YYYY-MM-DDTHH:MM" in `timeZone`. */
export function dateToZoned(date, timeZone) {
  const t = date.getTime() + tzOffset(timeZone, date.getTime());
  return new Date(t).toISOString().slice(0, 16);
}

/** Start of the calendar day containing `date`, in `timeZone`. */
export function startOfDayIn(date, timeZone) {
  return zonedToDate(dateToZoned(date, timeZone).slice(0, 10) + 'T00:00', timeZone);
}

/** Short zone label at an instant, e.g. "CST" / "GMT-6". */
export function tzAbbrev(timeZone, date = new Date()) {
  try { return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(date).find(p => p.type === 'timeZoneName')?.value || timeZone; }
  catch { return timeZone; }
}

export function deviceTimeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } }
