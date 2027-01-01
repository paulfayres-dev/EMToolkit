// Burn ban timing: when the governing body meets, when the agenda must be
// posted, where the drought index is heading, and what to put on the agenda.
// Pure: no DOM, no storage, no network, so the rules can be tested.
//
// The law it follows (cited on screen; ask the county attorney):
// - Texas Local Government Code 352.081. (c)(1) The commissioners court may
//   by order prohibit or restrict outdoor burning in the unincorporated area
//   if drought conditions are determined to exist, as defined by the Texas
//   Forest Service using the Keetch-Byram Drought Index (KBDI); (c)(2) or on
//   a court finding that circumstances present create a public safety hazard
//   that would be exacerbated by outdoor burning. (d) The order states its
//   period, at most 90 days after adoption; a new order may be adopted to
//   take effect when the previous one expires. (e) It expires early when
//   drought conditions no longer exist, or for (c)(2) when the court (or the
//   county judge or fire marshal, if designated) determines so. (h) A
//   violation is a Class C misdemeanor.
// - Drought threshold: the Texas A&M Forest Service guideline treats an
//   average KBDI of 575 or higher as drought conditions. Editable, default 575.
// - Texas Open Meetings Act, Government Code 551.043(a) as amended in 2025
//   (HB 1522, 89th Legislature, effective September 1, 2025): notice is
//   posted at least three business days before the scheduled meeting day.
//   Counted conservatively (Texas Association of Counties guidance): three
//   full business days between the posting day and the meeting day, skipping
//   weekends and days the office is closed. Tuesday meeting: post by close of
//   business the Wednesday before; Thursday: the Friday before; a Monday
//   holiday moves it a day earlier.
// - Government Code 551.045: an emergency meeting needs at least one hour's
//   notice and only for an emergency or urgent public necessity. Suggested
//   only with "ask the county attorney".
//
// KBDI comes from the Texas A&M Forest Service: the county map service
// (average, min, max; the Wildland Fire page reads it) and the daily county
// file kbdisummary.txt (County,Min,Max,Average,Change, where Change is the
// signed change in the county average since the day before). KBDI only falls
// when rain passes a threshold, and it tops out at 800.
//
// Dates are in the device's local time, like the meeting schedule itself.

export const DEFAULT_THRESHOLD = 575;
export const THRESHOLD_LABEL = 'Texas A&M Forest Service guideline: an average KBDI of 575 or higher means drought conditions';
export const KBDI_FILE = 'https://twc.tamu.edu/tfs/kbdi_daily/kbdisummary.txt';
export const POST_DAYS = 3;
export const DEFAULT_LEAD = 2;
export const DEFAULT_CLOSE = '17:00';
export const KBDI_MAX = 800;
/** Significant rain: a 60 percent or higher chance in any hour before the meeting. The NWS forecast the app reads has chances, not amounts. */
export const RAIN_POP = 60;
export const URGENT_DAYS = 3;
export const BODY_KINDS = { court: 'Commissioners Court', council: 'City Council', other: 'Other' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEK_NAMES = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th' };
export const CITE = {
  law: 'Texas Local Government Code 352.081',
  c1: 'Local Government Code 352.081(c)(1)',
  c2: 'Local Government Code 352.081(c)(2)',
  d: 'Local Government Code 352.081(d)',
  toma: 'Government Code 551.043(a), as amended by HB 1522 (2025): posted at least three business days before the meeting',
  emergency: 'Government Code 551.045',
};
export const VERIFY = '[VERIFY with the county attorney]';
export const CITY_CITE = '[cite the city ordinance or fire code section, VERIFY with the city attorney]';

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (d, hhmm) => { const [h, m] = String(hhmm || '00:00').split(':').map(Number); const x = new Date(d); x.setHours(h || 0, m || 0, 0, 0); return x; };
const dayOnly = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const toDate = (t) => (t instanceof Date ? new Date(t) : new Date(typeof t === 'string' && /^\d{4}-\d\d-\d\d$/.test(t) ? `${t}T00:00:00` : t));

// ── governing bodies and their meetings ─────────────────────────────────
/** A governing body with defaults: { id, name, kind, days [0-6], time 'HH:MM', weeks [] (empty: every week), closed ['YYYY-MM-DD'], leadDays, closeTime, clerkEmail }. */
export function bodyOf(b = {}) {
  return {
    id: b.id || '', kind: BODY_KINDS[b.kind] ? b.kind : 'court',
    name: String(b.name || '').trim() || BODY_KINDS[BODY_KINDS[b.kind] ? b.kind : 'court'],
    days: Array.isArray(b.days) && b.days.length ? [...new Set(b.days.map(Number).filter(n => n >= 0 && n <= 6))] : [2],
    time: /^\d\d:\d\d$/.test(b.time || '') ? b.time : '09:00',
    weeks: Array.isArray(b.weeks) ? [...new Set(b.weeks.map(Number).filter(n => n >= 1 && n <= 5))].sort() : [],
    closed: Array.isArray(b.closed) ? b.closed.filter(x => /^\d{4}-\d\d-\d\d$/.test(x)) : [],
    leadDays: b.leadDays !== '' && b.leadDays != null && Number.isFinite(+b.leadDays) ? Math.max(0, Math.min(10, Math.round(+b.leadDays))) : DEFAULT_LEAD,
    closeTime: /^\d\d:\d\d$/.test(b.closeTime || '') ? b.closeTime : DEFAULT_CLOSE,
    clerkEmail: String(b.clerkEmail || '').trim(),
  };
}
export function timeText(hhmm) { const [h, m] = String(hhmm).split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; }
/** "Tuesdays at 9:00 AM" or "1st and 3rd Tuesday at 9:00 AM". */
export function scheduleText(b) {
  const x = bodyOf(b), days = x.days.map(d => WEEKDAYS[d]);
  if (!x.weeks.length) return `${days.map(d => `${d}s`).join(' and ')} at ${timeText(x.time)}`;
  return `${x.weeks.map(w => WEEK_NAMES[w]).join(' and ')} ${days.join(' and ')} at ${timeText(x.time)}`;
}
export const weekOfMonth = (d) => Math.ceil(d.getDate() / 7);

/** The next n meetings after `from`, as Dates. */
export function nextMeetings(body, from = new Date(), n = 4) {
  const b = bodyOf(body), out = [], f = toDate(from), start = dayOnly(f);
  for (let i = 0; i < 400 && out.length < n; i++) {
    const d = addDays(start, i);
    if (!b.days.includes(d.getDay())) continue;
    if (b.weeks.length && !b.weeks.includes(weekOfMonth(d))) continue;
    const m = at(d, b.time);
    if (m > f) out.push(m);
  }
  return out;
}
export const isBusinessDay = (d, closed = []) => d.getDay() !== 0 && d.getDay() !== 6 && !closed.includes(ymd(d));
/** Latest time to post the notice: close of business on the day that leaves three full business days before the meeting day. */
export function postingDeadline(meeting, closed = [], closeTime = DEFAULT_CLOSE) {
  let d = addDays(dayOnly(toDate(meeting)), -1), count = 0;
  while (count < POST_DAYS) { if (isBusinessDay(d, closed)) count++; d = addDays(d, -1); }
  while (!isBusinessDay(d, closed)) d = addDays(d, -1);
  return at(d, closeTime);
}
/** When to ask the clerk for the agenda item: leadDays business days before the posting deadline, at close of business. */
export function agendaRequestDeadline(meeting, body) {
  const b = bodyOf(body);
  let d = dayOnly(postingDeadline(meeting, b.closed, b.closeTime)), left = b.leadDays;
  while (left > 0) { d = addDays(d, -1); if (isBusinessDay(d, b.closed)) left--; }
  return at(d, b.closeTime);
}
/** Business days after a's day up to and including b's day (0 when b is today or past). */
export function businessDaysUntil(a, b, closed = []) {
  let d = dayOnly(toDate(a)), n = 0; const end = dayOnly(toDate(b));
  while (d < end) { d = addDays(d, 1); if (isBusinessDay(d, closed)) n++; }
  return n;
}

// ── KBDI readings ───────────────────────────────────────────────────────
const signed = (s) => { const t = String(s ?? '').trim(); if (!/^[+-]?\d+$/.test(t)) return null; return parseInt(t, 10); };
/**
 * The Forest Service daily county file, or one line of it: County,Min,Max,Average,Change.
 * Returns Map(county lower case, { county, min, max, avg, change }). Lines that do not fit are skipped.
 */
export function parseKbdiFile(text) {
  const out = new Map();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const cells = raw.split(',').map(c => c.trim());
    if (cells.length < 4 || /^county$/i.test(cells[0])) continue;
    const [county, min, max, avg, change] = cells;
    const n = [min, max, avg].map(v => (/^\d+$/.test(v) ? +v : null));
    if (!county || n.some(v => v == null || v > KBDI_MAX)) continue;
    out.set(county.toLowerCase(), { county, min: n[0], max: n[1], avg: n[2], change: change == null || change === '' ? null : signed(change) });
  }
  return out;
}
/** One county from a pasted file or line; a single pasted line is taken whatever its county. */
export function kbdiForCounty(text, county = '') {
  const m = parseKbdiFile(text);
  if (!m.size) return null;
  const want = String(county || '').trim().toLowerCase().replace(/\s+county$/, '');
  if (want && m.has(want)) return m.get(want);
  return m.size === 1 ? [...m.values()][0] : null;
}
/** "593 (+1)", "240 (0)", "604". */
export function kbdiText(o) {
  if (!o || !Number.isFinite(+o.avg)) return '';
  const c = Number.isInteger(o.change) ? ` (${o.change > 0 ? '+' : ''}${o.change})` : '';
  return `${Math.round(o.avg)}${c}`;
}
/** History cleaned: one reading per day (the last one given), by date, average 0 to 800. Older { value } entries read as avg. */
export function cleanHistory(history = []) {
  const m = new Map();
  for (const h of history || []) {
    const v = +(h?.avg ?? h?.value);
    if (!h || !/^\d{4}-\d\d-\d\d$/.test(h.date || '') || !Number.isFinite(v) || v < 0 || v > KBDI_MAX) continue;
    m.set(h.date, { date: h.date, avg: Math.round(v), min: Number.isFinite(+h.min) && h.min !== null ? +h.min : null, max: Number.isFinite(+h.max) && h.max !== null ? +h.max : null, change: Number.isInteger(h.change) ? h.change : null, source: h.source || '' });
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}
/** Add a reading (once per day; a later one that day replaces it, keeping a change it already had). Keeps 60 days. */
export function addObservation(history = [], obs) {
  const h = cleanHistory(history), prev = h.find(x => x.date === obs.date);
  const o = { ...obs, change: Number.isInteger(obs.change) ? obs.change : null };
  if (!Number.isInteger(o.change)) {
    const y = h.filter(x => x.date < obs.date).pop();
    if (y && Math.round((toDate(obs.date) - toDate(y.date)) / DAY) === 1) o.change = Math.round(+(obs.avg ?? obs.value)) - y.avg;
    else if (prev && prev.avg === Math.round(+(obs.avg ?? obs.value))) o.change = prev.change;
  }
  return cleanHistory([...h, o]).slice(-60);
}
/**
 * The daily rate: the least-squares slope over the last 14 days of readings when there are at least 3,
 * else today's Change from the Forest Service file. { slope, n, from, to, basis: 'history'|'change' } or null.
 */
export function kbdiTrend(history = [], window = 14) {
  const h = cleanHistory(history); if (!h.length) return null;
  const last = h[h.length - 1], lastD = toDate(last.date), pts = h.filter(x => (lastD - toDate(x.date)) / DAY < window);
  if (pts.length >= 3) {
    const xs = pts.map(p => Math.round((toDate(p.date) - lastD) / DAY)), ys = pts.map(p => p.avg);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    if (sxx) return { slope: Math.round((xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx) * 10) / 10, n: pts.length, from: pts[0].date, to: last.date, basis: 'history' };
  }
  if (Number.isInteger(last.change)) return { slope: last.change, n: 1, from: last.date, to: last.date, basis: 'change' };
  return null;
}
export const trendBasis = (t) => (!t ? '' : t.basis === 'change' ? 'based on today\'s change only' : `least-squares trend over ${t.n} days of readings`);
/** KBDI at a date by straight-line trend from a reading on its date, kept within 0 to 800. */
export function projectKbdi(current, slope, date) {
  const days = Math.max(0, (dayOnly(toDate(date)) - toDate(current.date)) / DAY);
  return Math.round(Math.max(0, Math.min(KBDI_MAX, (current.avg ?? current.value) + (slope || 0) * days)));
}
/** What the saved rain forecast says up to a time: { checked, significant, maxPop, through, partial }. */
export function rainOutlook(rain, until) {
  if (!rain || !Array.isArray(rain.hours) || !rain.hours.length) return { checked: false };
  const u = toDate(until).getTime(), hs = rain.hours.filter(h => Date.parse(h.t) <= u);
  const maxPop = Math.max(0, ...hs.map(h => +h.pop || 0)), last = rain.hours[rain.hours.length - 1].t;
  return { checked: true, significant: maxPop >= RAIN_POP, maxPop, through: last, partial: Date.parse(last) < u, at: rain.at };
}

// ── words ───────────────────────────────────────────────────────────────
export const dateText = (d) => toDate(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const dtText = (d) => { const x = toDate(d); return `${x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${timeText(`${pad(x.getHours())}:${pad(x.getMinutes())}`)}`; };
const longDate = (d) => toDate(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const countyName = (c) => (c ? `${String(c).replace(/\s+county$/i, '')} County` : '[County] County');

/** The agenda item wording. kind: adopt, renew or city. */
export function agendaText({ kind = 'adopt', county = '', adopted = null, city = '', mode = '' } = {}) {
  const verb = mode === 'prohibit' ? 'prohibiting' : mode === 'restrict' ? 'restricting' : 'prohibiting [or restricting]';
  if (kind === 'city') return `Discuss, consider and take action on an ordinance or order restricting outdoor burning within the city limits of ${city || '[City]'}, pursuant to ${CITY_CITE}.`;
  if (kind === 'renew') return `Discuss, consider and take action on a new order ${verb} outdoor burning in the unincorporated area of ${countyName(county)}, to take effect upon expiration of the current order adopted ${adopted ? longDate(adopted) : '[date]'}, for a period not to exceed 90 days, pursuant to Texas Local Government Code Section 352.081.`;
  return `Discuss, consider and take action on an order ${verb} outdoor burning in the unincorporated area of ${countyName(county)} for a period not to exceed 90 days, pursuant to Texas Local Government Code Section 352.081.`;
}
/** The supporting memo paragraph: facts only, estimates called estimates. */
export function memoText({ county = '', kbdi, trend = null, projected = null, meeting = null, rain = { checked: false }, threshold = DEFAULT_THRESHOLD, fireDanger = '', redFlag = false, fires = null } = {}) {
  const s = [];
  s.push(`The average Keetch-Byram Drought Index (KBDI) for ${countyName(county)} is ${kbdiText(kbdi)}${kbdi.min != null && kbdi.max != null ? `, county range ${kbdi.min} to ${kbdi.max}` : ''} (${kbdi.source || 'source not noted'}, ${kbdi.date}).`);
  if (trend) s.push(trend.basis === 'change' ? `It changed ${trend.slope > 0 ? '+' : ''}${trend.slope} from the day before.` : `Over the last ${trend.n} days of readings it has ${trend.slope > 0 ? 'risen' : trend.slope < 0 ? 'fallen' : 'held'} about ${Math.abs(trend.slope)} a day.`);
  if (projected != null && meeting) s.push(`At that rate it would be about ${projected} by ${dateText(meeting)}. This is a straight-line estimate (${trendBasis(trend)}), not a forecast.`);
  s.push(rain.checked ? (rain.significant ? `The National Weather Service forecast shows up to a ${rain.maxPop}% chance of rain before the meeting, which could lower the index.` : `The National Weather Service forecast shows no more than a ${rain.maxPop}% chance of rain${rain.partial ? ' as far as it goes' : ' before the meeting'}.`) : 'The rain forecast has not been checked.');
  s.push(`The Texas A&M Forest Service guideline treats an average KBDI of ${threshold} or higher as drought conditions under Local Government Code 352.081(c)(1).`);
  if (fireDanger) s.push(`Fire danger today: ${fireDanger}${redFlag ? ', with a Red Flag Warning' : ''}.`);
  else if (redFlag) s.push('A Red Flag Warning is in effect.');
  if (fires != null) s.push(`Wildland fire incidents recorded in the last 7 days: ${fires}.`);
  s.push(VERIFY);
  return s.join(' ');
}

// ── the recommendation ──────────────────────────────────────────────────
/**
 * The first meeting whose agenda request deadline has not passed. `tight` is an earlier one whose
 * request deadline passed but whose posting deadline has not; `missed` is the very next one when skipped.
 */
function target(body, now) {
  const b = bodyOf(body), ms = nextMeetings(b, now, 8);
  const pd = (m) => postingDeadline(m, b.closed, b.closeTime);
  const i = ms.findIndex(m => agendaRequestDeadline(m, b) > now);
  if (i < 0) return null;
  const m = ms[i];
  return { body: b, meeting: m, postBy: pd(m), requestBy: agendaRequestDeadline(m, b), missed: i > 0 ? ms[0] : null, tight: ms.slice(0, i).find(x => pd(x) > now) || null, next: ms.slice(i) };
}
const keyOf = (kind, t) => `bb-${kind}:${t ? `${t.body.id || t.body.name}:${ymd(t.meeting)}` : 'none'}`;
/**
 * Burn ban recommendations: { lines (honest status lines), recs: [{ k, kind, title, why, body, meeting, requestBy, postBy, urgent, missed, agenda, memo, estimate, optional }] }.
 * kbdi: a reading { date, avg, min, max, change, source } or null. activeBan: { adopted, ends } or null.
 */
export function recommend({ kbdi = null, history = [], rainForecast = null, threshold = DEFAULT_THRESHOLD, activeBan = null, bodies = [], now = new Date(), fireDanger = '', fireDangerIdx = null, redFlag = false, county = '', fires = null } = {}) {
  const thr = Number.isFinite(+threshold) && +threshold > 0 ? +threshold : DEFAULT_THRESHOLD;
  const lines = [], recs = [], N = toDate(now);
  const all = (bodies || []).map(bodyOf), courts = all.filter(b => b.kind === 'court'), others = all.filter(b => b.kind !== 'court');
  const k = kbdi && Number.isFinite(+(kbdi.avg ?? kbdi.value)) ? cleanHistory([kbdi])[0] : null;
  if (!k) { lines.push('KBDI not checked. Open Wildland Fire to read it, paste today\'s Forest Service line, or type today\'s value.'); return { lines, recs }; }
  const hist = cleanHistory([...(history || []), k]);
  const trend = kbdiTrend(hist);
  lines.push(`KBDI ${kbdiText(k)} on ${k.date}${k.min != null && k.max != null ? ` (county ${k.min} to ${k.max})` : ''}${trend ? `, ${trend.slope > 0 ? 'rising' : trend.slope < 0 ? 'falling' : 'flat'} about ${Math.abs(trend.slope)} a day, ${trendBasis(trend)}` : ', no trend yet (3 days of readings or today\'s change needed)'}. Threshold ${thr}.`);
  if (!courts.length) lines.push('Add the Commissioners Court meeting days in Burn ban settings to see agenda deadlines.');
  const mk = (kind, t, extra) => {
    const projected = trend && t ? projectKbdi(k, trend.slope, t.meeting) : null, rain = rainOutlook(rainForecast, t ? t.meeting : N);
    return {
      kind, body: t?.body.name || '', meeting: t?.meeting || null, requestBy: t?.requestBy || null, postBy: t?.postBy || null,
      urgent: t ? businessDaysUntil(N, t.requestBy, t.body.closed) <= URGENT_DAYS : false, missed: t?.missed || null, rain, clerkEmail: t?.body.clerkEmail || '',
      memo: memoText({ county, kbdi: k, trend, projected: kind === 'adopt' || kind === 'city' ? null : projected, meeting: t?.meeting, rain, threshold: thr, fireDanger, redFlag, fires }),
      ...extra,
    };
  };
  const late = (t, emergency) => {
    if (!t?.missed) return '';
    if (t.tight) return ` The request deadline for ${dateText(t.tight)} has passed, but its posting deadline (${dtText(postingDeadline(t.tight, t.body.closed, t.body.closeTime))}) has not: ask the clerk today whether it can still be added.`;
    return ` The posting deadline for ${dateText(t.missed)} has passed.${emergency ? ` For an emergency or urgent public necessity, ${CITE.emergency} allows a meeting on one hour's notice: ask the county attorney.` : ''}`;
  };

  if (activeBan?.ends) {
    const ends = toDate(activeBan.ends);
    lines.push(`Burn ban in effect until ${longDate(ends)}.`);
    for (const b of courts) {
      const t = target(b, N); if (!t) continue;
      const afterNext = t.next[1] || t.next[0], projEnd = trend ? projectKbdi(k, trend.slope, ends) : k.avg;
      if (!(ends < afterNext && (k.avg >= thr || projEnd >= thr))) continue;
      // The last meeting before the order runs out whose agenda can still be posted, else the first one after.
      const before = nextMeetings(t.body, N, 12).filter(m => m < ends && postingDeadline(m, t.body.closed, t.body.closeTime) > N).pop();
      const tt = before ? { ...t, meeting: before, postBy: postingDeadline(before, t.body.closed, t.body.closeTime), requestBy: agendaRequestDeadline(before, t.body), missed: null } : t;
      const gap = before ? (tt.requestBy <= N ? ' The agenda request deadline has passed, but the posting deadline has not: ask the clerk today.' : '') : ' No meeting before the order expires can still be posted, so the ban will lapse until a new order is adopted.';
      recs.push(mk('renew', tt, {
        k: keyOf('renew', tt), title: `Put a new burn ban order on the ${dateText(tt.meeting)} agenda`,
        why: `The current order ends ${longDate(ends)}; KBDI ${kbdiText(k)}${trend && k.avg < thr ? `, projected ${projEnd} by then (estimate, ${trendBasis(trend)})` : ''}. Request by ${dtText(tt.requestBy)}; posting deadline ${dtText(tt.postBy)}. ${CITE.d}.${gap}`,
        agenda: agendaText({ kind: 'renew', county, adopted: activeBan.adopted }),
      }));
    }
    return { lines, recs };
  }
  if (k.avg >= thr) {
    for (const b of courts) {
      const t = target(b, N); if (!t) continue;
      recs.push(mk('adopt', t, { k: keyOf('adopt', t), title: `Put a burn ban order on the ${dateText(t.meeting)} ${t.body.name} agenda`,
        why: `KBDI ${kbdiText(k)}, at or above ${thr}. Request by ${dtText(t.requestBy)}; posting deadline ${dtText(t.postBy)}.${late(t, true)}`, agenda: agendaText({ kind: 'adopt', county }) }));
    }
    if (!courts.length) recs.push(mk('adopt', null, { k: keyOf('adopt', null), title: 'Consider a burn ban order', why: `KBDI ${kbdiText(k)}, at or above ${thr}. Add the court's meeting days to see the agenda deadline.`, agenda: agendaText({ kind: 'adopt', county }) }));
  } else if (trend && trend.slope > 0) {
    for (const b of courts) {
      const t = target(b, N); if (!t) continue;
      const p = projectKbdi(k, trend.slope, t.meeting), rain = rainOutlook(rainForecast, t.meeting);
      if (p < thr) continue;
      if (rain.checked && rain.significant) { lines.push(`Projected KBDI about ${p} by ${dateText(t.meeting)}, but the forecast shows up to a ${rain.maxPop}% chance of rain first, so the projection may not hold.`); continue; }
      recs.push(mk('proactive', t, {
        k: keyOf('proactive', t), title: `Get ahead: burn ban item for the ${dateText(t.meeting)} ${t.body.name}`,
        why: `KBDI ${kbdiText(k)} and rising about ${trend.slope} a day; projected ${p} by ${dateText(t.meeting)} (estimate, ${trendBasis(trend)}). Request by ${dtText(t.requestBy)}; posting deadline ${dtText(t.postBy)}.${rain.checked ? '' : ' Rain forecast not checked.'}${t.tight ? late(t, false) : ''}`,
        agenda: agendaText({ kind: 'adopt', county }), estimate: { projected: p, slope: trend.slope, n: trend.n, basis: trend.basis },
      }));
    }
  }
  if (recs.some(r => r.kind === 'adopt' || r.kind === 'proactive')) {
    for (const b of others) {
      const t = target(b, N); if (!t) continue;
      recs.push(mk('city', t, { k: keyOf('city', t), optional: true, title: `${t.body.name}: outdoor burning item for ${dateText(t.meeting)}`, why: `Optional; ${CITE.law} applies to the county's unincorporated area. Request by ${dtText(t.requestBy)}; posting deadline ${dtText(t.postBy)}.`, agenda: agendaText({ kind: 'city' }) }));
    }
  }
  if (k.avg < thr && ((Number.isInteger(fireDangerIdx) && fireDangerIdx >= 2) || redFlag)) {
    recs.push({ k: 'bb-c2', kind: 'c2', optional: true, urgent: false, title: 'Optional: a public safety hazard finding', why: `KBDI ${kbdiText(k)} is below ${thr}, but ${redFlag ? 'a Red Flag Warning is in effect' : `fire danger is ${fireDanger}`}. The court may find a public safety hazard under ${CITE.c2}. ${VERIFY}`, agenda: '', memo: '' });
  }
  return { lines, recs };
}

// ── the burn ban case: steps, duplicate guard, carry forward, timers ────
// A case is the burn ban order record (declarations collection, kind
// 'burnban') with a bbCase object: { target: { meeting, bodyId, body },
// recKey, why, startedAt, startedBy, mode, renewal, agenda: { sentAt, sentBy },
// posted: { at, item, link, file, by }, drafted: { at, by }, action: { result,
// at, vote, by }, signedFile: { id, name, size, type, by, at }, history: [] }.
// Adoption itself is kept where the order flow already keeps it (signedAt,
// adoptedAt, number, until) so the clocks and the Firefighting card follow.
export const STEPS = [
  { k: 'recommended', label: 'Why a Burn Ban', short: 'Why' },
  { k: 'request', label: 'Send the Agenda Request', short: 'Agenda Request' },
  { k: 'posted', label: 'Confirm the Posted Agenda', short: 'Posted Agenda' },
  { k: 'drafted', label: 'Draft the Order', short: 'Order' },
  { k: 'action', label: "Record the Court's Action", short: 'Court Action' },
  { k: 'signed', label: 'Attach the Signed Order', short: 'Signed Order' },
  { k: 'effect', label: 'Burn Ban in Effect', short: 'In Effect' },
];
export const RENEW_WATCH_DAYS = 14;
const DAYMS = 86400000;
/** The step a case is on, 0 to 6 (index into STEPS). */
export function caseStep(d) {
  const c = d?.bbCase;
  if (!c) return 0;
  if (!c.agenda?.sentAt) return 1;
  if (!c.posted?.at) return 2;
  if (!c.drafted?.at) return 3;
  if (!d.signedAt) return 4;
  if (!c.signedFile?.id) return 5;
  return 6;
}
/** Still being worked: started, not adopted, not ended or deleted. */
export const caseOpen = (d) => !!d?.bbCase && !d.bbCase.closedAt && !d.signedAt && !d.endedAt && !d.deletedAt;
/**
 * The case to reuse instead of starting another: an open case for the same governing body
 * (whatever meeting it targets, so a recommendation never makes a second one), or a renewal
 * case for the same order. null when a new case is right.
 */
export function findCase(decls = [], { bodyId = '', meeting = null, renewalOf = null } = {}) {
  const open = decls.filter(d => d.kind === 'burnban' && caseOpen(d) && !d.exercise);
  const day = meeting ? ymd(toDate(meeting)) : '';
  return open.find(d => renewalOf && d.bbCase.renewalOf === renewalOf)
    || open.find(d => d.bbCase.target?.bodyId === bodyId && day && d.bbCase.target?.meeting && ymd(toDate(d.bbCase.target.meeting)) === day)
    || open.find(d => !renewalOf && !d.bbCase.renewalOf && (d.bbCase.target?.bodyId || '') === (bodyId || ''))
    || null;
}
/** A new case object for a recommendation. */
export function newCase({ rec = {}, body = null, by = '', now = new Date(), renewalOf = null } = {}) {
  const b = body ? bodyOf(body) : null;
  return {
    target: { meeting: rec.meeting ? toDate(rec.meeting).toISOString() : null, bodyId: b?.id || '', body: b?.name || rec.body || '' },
    recKey: rec.k || '', kind: rec.kind || 'adopt', why: rec.why || '', startedAt: toDate(now).toISOString(), startedBy: by,
    mode: 'prohibit', renewal: !!renewalOf || rec.kind === 'renew', renewalOf: renewalOf || null,
    agenda: null, posted: null, drafted: null, action: null, signedFile: null, history: [],
  };
}
/** The case moved to the next meeting (the first after the current target whose agenda can still be posted) after Not adopted, Tabled or a late posting: back to the agenda request. */
export function carryForward(c, { body, now = new Date(), reason = '' } = {}) {
  const b = bodyOf(body), after = c.target?.meeting ? new Date(Math.max(toDate(c.target.meeting).getTime(), toDate(now).getTime())) : toDate(now);
  const next = nextMeetings(b, after, 8).find(m => postingDeadline(m, b.closed, b.closeTime) > toDate(now)) || nextMeetings(b, after, 1)[0];
  return {
    ...c, target: { ...c.target, meeting: next ? next.toISOString() : null, bodyId: b.id, body: b.name },
    history: [...(c.history || []), { meeting: c.target?.meeting || null, result: c.action?.result || reason || 'carried', vote: c.action?.vote || '', agenda: c.agenda || null, posted: c.posted || null, carriedAt: toDate(now).toISOString() }],
    agenda: null, posted: null, action: null,
  };
}
/** Deadlines for the case's target meeting: { meeting, requestBy, postBy } from the body as it is now. */
export function caseDeadlines(c, body) {
  if (!c?.target?.meeting) return null;
  const b = bodyOf(body || {}), m = toDate(c.target.meeting);
  return { meeting: m, requestBy: agendaRequestDeadline(m, b), postBy: postingDeadline(m, b.closed, b.closeTime) };
}
/** Was the notice posted in time under 551.043(a)? { ok, deadline, text }. */
export function postedCheck(postedAt, meeting, body) {
  const b = bodyOf(body || {}), dl = postingDeadline(meeting, b.closed, b.closeTime), p = toDate(postedAt);
  if (!Number.isFinite(p.getTime())) return { ok: null, deadline: dl, text: 'Enter when the agenda was posted.' };
  const ok = p <= dl;
  return { ok, deadline: dl, text: ok
    ? `Posted ${dtText(p)}, on or before the deadline of ${dtText(dl)}: meets ${CITE.toma}.`
    : `Posted ${dtText(p)}, after the deadline of ${dtText(dl)}: this does not meet ${CITE.toma}. Carry the item to the next meeting, or ask the county attorney.` };
}
/** Countdown words: "2 d 4 h", "5 h 12 min", "12 min", or "passed". */
export function countdownText(ms) {
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'passed';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d >= 1) return `${d} d ${h} h`;
  if (h >= 1) return `${h} h ${mm} min`;
  return `${Math.max(1, mm)} min`;
}
/** Urgency: more than 3 days calm, 1 to 3 days amber, under 24 hours red, passed. */
export function urgency(ms) {
  if (!Number.isFinite(ms)) return 'none';
  if (ms <= 0) return 'passed';
  if (ms < DAYMS) return 'red';
  if (ms <= 3 * DAYMS) return 'amber';
  return 'calm';
}
export const URGENCY_COLORS = { calm: '#2ee6a6', amber: '#ffb020', red: '#ff3b5c', passed: '#7d8a9a', none: '#7d8a9a' };
/** One timer: { k, label, at, ms, text, urgency }. */
export function timer(k, label, at, now = new Date()) {
  const t = toDate(at), ms = t.getTime() - toDate(now).getTime();
  return { k, label, at: t.toISOString(), ms, text: countdownText(ms), urgency: urgency(ms) };
}
/** The last meeting before an order ends, and its agenda request and posting deadlines. */
export function renewalMeeting(ends, body, now = new Date()) {
  const b = bodyOf(body || {}), e = toDate(ends);
  const ms = nextMeetings(b, now, 30).filter(m => m < e);
  const m = ms[ms.length - 1];
  return m ? { meeting: m, requestBy: agendaRequestDeadline(m, b), postBy: postingDeadline(m, b.closed, b.closeTime) } : null;
}
/** The timers for a case: steps 1 to 3 the target meeting; once adopted, the expiry and the renewal request. */
export function caseTimers(d, body, now = new Date()) {
  const c = d?.bbCase, out = [];
  if (!c) return out;
  if (d.signedAt && !d.endedAt) {
    const ends = d.until || new Date(toDate(d.signedAt).getTime() + 90 * DAYMS).toISOString();
    out.push(timer('expiry', 'Order Expires', ends, now));
    const r = body ? renewalMeeting(ends, body, now) : null;
    if (r) out.push(timer('renewReq', `Renewal Agenda Request for ${dateText(r.meeting)}`, r.requestBy, now));
    return out;
  }
  if (d.endedAt) return out;
  const dl = caseDeadlines(c, body);
  if (!dl) return out;
  const step = caseStep(d);
  if (step <= 1) out.push(timer('request', 'Agenda Request Deadline', dl.requestBy, now));
  if (step <= 2) out.push(timer('post', 'Posting Deadline (551.043)', dl.postBy, now));
  out.push(timer('meeting', 'Meeting Starts', dl.meeting, now));
  return out;
}
/** The most urgent running timer (soonest not passed), else the latest passed one, else null. */
export function mostUrgent(timers = []) {
  const live = timers.filter(t => t.ms > 0).sort((a, b) => a.ms - b.ms);
  return live[0] || timers.filter(t => t.ms <= 0).sort((a, b) => b.ms - a.ms)[0] || null;
}
/**
 * The renewal watch for an order in effect: from 14 days before it ends, recommend a renewal
 * when KBDI is still at or above the threshold, or projected to be at expiry.
 * { show, inWindow, daysLeft, reason, meeting, requestBy, postBy }.
 */
export function renewalWatch({ ends, now = new Date(), kbdi = null, history = [], threshold = DEFAULT_THRESHOLD, body = null } = {}) {
  if (!ends) return { show: false, inWindow: false };
  const left = toDate(ends) - toDate(now), daysLeft = Math.ceil(left / DAYMS);
  const inWindow = left > 0 && left <= RENEW_WATCH_DAYS * DAYMS;
  if (!inWindow) return { show: false, inWindow, daysLeft };
  if (!kbdi) return { show: false, inWindow, daysLeft, reason: 'KBDI not checked, so no renewal recommendation.' };
  const k = cleanHistory([kbdi])[0], tr = kbdiTrend(cleanHistory([...(history || []), k]));
  const proj = tr ? projectKbdi(k, tr.slope, ends) : k.avg, thr = +threshold || DEFAULT_THRESHOLD;
  const show = k.avg >= thr || proj >= thr;
  const r = body ? renewalMeeting(ends, body, now) : null;
  return { show, inWindow, daysLeft, reason: show ? `KBDI ${kbdiText(k)}${k.avg < thr ? `, projected ${proj} by expiry (estimate, ${trendBasis(tr)})` : ''}, threshold ${thr}.` : `KBDI ${kbdiText(k)} is below ${thr} and not projected to reach it.`, ...(r || {}) };
}
/** Expiry at most 90 days after adoption (Local Government Code 352.081(d)). */
export const expiryOk = (adopted, until) => !until || !adopted || toDate(until).getTime() <= toDate(adopted).getTime() + 90 * DAYMS + 60000;
