// Date and time fields with a calendar button and a 24-hour clock.
// Every <input type="datetime-local|date|time"> on the page is upgraded in
// place: the original input stays (hidden) and keeps its value format, so
// code that reads or sets .value is unchanged. A visible text field shows
// "YYYY-MM-DD HH:MM" with the time zone, accepts typing (e.g. "1437",
// "12/3 0700"), and the 📅 button opens a small calendar with hour and
// minute pickers. Values are local wall-clock times; callers save them as
// UTC (toISOString). Set data-tz on an input to show it in another zone.
import { tzAbbrev, zonedToDate, deviceTimeZone } from './tz.js';
import * as store from './store.js';
import { agency } from './agency.js';
import { currentPeriodOf, periodsOf, periodLen } from './periods.js';
import { STEP, scheduleTimes } from './planningp.js';

const pad2 = (n) => String(n).padStart(2, '0');
const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const KINDS = ['datetime-local', 'date', 'time'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let pop = null, popFor = null;

const get = (inp) => desc.get.call(inp);
const kindOf = (inp) => inp.dataset.dtKind || inp.type;
function set(inp, v) {
  if (get(inp) === v) { show(inp); return; }
  desc.set.call(inp, v);
  show(inp);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Wall-clock parts of the input's value, or null. */
function parts(inp) {
  const v = get(inp), k = kindOf(inp);
  let m;
  if (k === 'time') return (m = /^(\d{2}):(\d{2})/.exec(v)) ? { h: +m[1], mi: +m[2] } : null;
  if (!(m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v))) return null;
  return { y: +m[1], mo: +m[2] - 1, d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0) };
}
const compose = (k, p) => k === 'time' ? `${pad2(p.h)}:${pad2(p.mi)}`
  : k === 'date' ? `${p.y}-${pad2(p.mo + 1)}-${pad2(p.d)}`
  : `${p.y}-${pad2(p.mo + 1)}-${pad2(p.d)}T${pad2(p.h)}:${pad2(p.mi)}`;
/** Zone name for the input's value (or now): device zone unless data-tz. */
function abbr(inp) {
  const tz = inp.dataset.tz || deviceTimeZone(), p = parts(inp), k = kindOf(inp);
  let at = new Date();
  if (p && k === 'datetime-local') at = inp.dataset.tz ? zonedToDate(compose(k, p), tz) : new Date(p.y, p.mo, p.d, p.h, p.mi);
  else if (p && k === 'date') at = new Date(p.y, p.mo, p.d, 12);
  return tzAbbrev(tz, at);
}
function nowParts(inp) {
  const tz = inp.dataset.tz;
  if (tz) { const s = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()); const o = Object.fromEntries(s.map(x => [x.type, x.value])); return { y: +o.year, mo: +o.month - 1, d: +o.day, h: +o.hour % 24, mi: +o.minute }; }
  const d = new Date();
  return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
}
/** Wall-clock parts of an instant in the input's zone. */
function partsAt(inp, ms) {
  const tz = inp.dataset.tz || deviceTimeZone();
  const o = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +o.year, mo: +o.month - 1, d: +o.day, h: +o.hour % 24, mi: +o.minute };
}
/** The incident the page is about: ?incident=, else the last one opened, else the latest open one. */
function pageIncident() {
  try {
    const open = store.list('incidents', i => i.status !== 'closed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const want = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident;
    return open.find(i => i.id === want) || open[0] || null;
  } catch { return null; }
}
/** Shift changes: the agency's shift change time (07:00 if unset), every Operational Period length through the day. */
function shiftTimes(inc) {
  let a = {}; try { a = agency(); } catch { /* storage unavailable */ }
  const len = inc ? periodLen(inc.id) / 3600000 : Math.max(1, +a.opHours || 12);
  const m = String(a.opShift || '').match(/^(\d{1,2}):?(\d{2})$/), h0 = m ? +m[1] : 7, m0 = m ? +m[2] : 0;
  const out = [];
  for (let k = 0; k * len < 24 && out.length < 6; k++) { const t = (h0 * 60 + m0 + k * len * 60) % 1440; out.push(`${pad2(Math.floor(t / 60))}:${pad2(Math.round(t % 60))}`); }
  return { len, set: !!m, times: [...new Set(out)].sort() };
}
const SHORT = { admin: 'Policy', brief201: '201 brief', initial: 'Initial cmd', objectives: 'Objectives', cgs: 'C&GS', tactics: 'Tactics', planning: 'Planning', briefing: 'Briefing' };
/** Meetings on the incident's Planning P for the current Operational Period (stored times, else the template's). */
function meetingTimes(inc) {
  if (!inc) return null;
  try {
    const per = currentPeriodOf(inc.id); if (!per) return null;
    const ms = store.list('meetings', x => x.periodId === per.id && !x.deletedAt);
    let rows = ms.filter(x => STEP[x.step]?.kind === 'meeting' && x.status !== 'skipped').map(x => [x.step, Date.parse(x.at)]);
    if (!rows.length) {
      const first = periodsOf(inc.id)[0]?.id === per.id;
      rows = Object.entries(scheduleTimes(per, { first, incidentStart: Date.parse(inc.startedAt || inc.createdAt) })).filter(([id]) => STEP[id]?.kind === 'meeting');
    }
    return { n: per.n, rows: rows.filter(([, t]) => Number.isFinite(t)).sort((x, y) => x[1] - y[1]) };
  } catch { return null; }
}
function quickRows(inp) {
  const inc = pageIncident(), sh = shiftTimes(inc), mt = meetingTimes(inc);
  const shift = `<div class="dtp-ql">Shift change <small>${sh.len}-hour${sh.set ? '' : ', set yours in Settings'}</small></div>
    <div class="dtp-quick">${sh.times.map(t => `<button type="button" data-q="${t}" title="Shift change at ${t}">${t}</button>`).join('')}</div>`;
  const plan = mt?.rows.length ? `<div class="dtp-ql">Planning P <small>Operational Period ${mt.n}</small></div>
    <div class="dtp-quick dtp-qp">${mt.rows.map(([id, t]) => { const p = partsAt(inp, t), hm = `${pad2(p.h)}:${pad2(p.mi)}`;
      return `<button type="button" data-qt="${t}" title="${STEP[id].title}, ${compose('date', p)} ${hm}"><b>${hm}</b><span>${SHORT[id] || STEP[id].short}</span></button>`; }).join('')}</div>` : '';
  return shift + plan;
}
function text(inp) {
  const p = parts(inp), k = kindOf(inp);
  if (!p) return '';
  return k === 'time' ? `${pad2(p.h)}:${pad2(p.mi)}` : k === 'date' ? compose('date', p) : `${compose('date', p)} ${pad2(p.h)}:${pad2(p.mi)}`;
}
function show(inp) {
  const w = inp._dtp; if (!w) return;
  if (document.activeElement !== w.txt) w.txt.value = text(inp);
  w.txt.classList.remove('bad');
  w.z.textContent = kindOf(inp) === 'date' ? '' : abbr(inp);
  w.txt.disabled = w.btn.disabled = inp.disabled;
  w.txt.required = inp.required;
  if (popFor === inp) drawPop();
}

/**
 * Read what was typed. Returns parts, null for empty, or false if unreadable.
 * Dates: 2026-12-03, 12/3/2026, 12/3. Times: 14:37, 1437, 7:05. Either alone
 * keeps the other half of the current value.
 */
export function parseTyped(s, kind, base) {
  s = String(s || '').trim();
  if (!s) return null;
  const out = { ...base };
  let rest = s, m;
  if (kind !== 'time') {
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+|$)/.exec(rest))) { out.y = +m[1]; out.mo = +m[2] - 1; out.d = +m[3]; }
    else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:[ T,]+|$)/.exec(rest))) { out.mo = +m[1] - 1; out.d = +m[2]; if (m[3]) out.y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; }
    if (m) rest = rest.slice(m[0].length).trim();
    else if (kind === 'date') return false;
  }
  if (kind !== 'date' && rest) {
    if (!(m = /^(\d{1,2}):?(\d{2})$/.exec(rest.replace(/\s*(hrs?|h)$/i, '')))) return false;
    out.h = +m[1]; out.mi = +m[2];
  } else if (rest) return false;
  if (out.h > 23 || out.mi > 59 || out.mo < 0 || out.mo > 11 || out.d < 1) return false;
  if (kind !== 'time' && out.d > new Date(out.y, out.mo + 1, 0).getDate()) return false;
  return out;
}

function commit(inp) {
  const w = inp._dtp, k = kindOf(inp);
  const r = parseTyped(w.txt.value, k, parts(inp) || nowParts(inp));
  if (r === false) { w.txt.classList.add('bad'); w.txt.title = k === 'time' ? 'Use 24-hour time, e.g. 14:37 or 1437' : k === 'date' ? 'Use YYYY-MM-DD or MM/DD/YYYY' : 'e.g. 2026-12-03 14:37, 12/3 1437, or just 1437 for a time today'; return; }
  w.txt.title = '';
  set(inp, r ? compose(k, r) : '');
}

export function enhance(inp) {
  if (inp._dtp || !KINDS.includes(inp.type) || inp.dataset.dtpOff != null) return;
  const k = inp.type;
  inp.dataset.dtKind = k;
  const wrap = document.createElement('span');
  wrap.className = `dtp dtp-${k}`;
  wrap.innerHTML = `<input class="dtp-text" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="${k === 'time' ? 'HH:MM' : k === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:MM'}"><span class="dtp-z" aria-hidden="true"></span><button type="button" class="dtp-btn" aria-label="${k === 'time' ? 'Pick a time' : 'Open calendar'}" title="${k === 'time' ? 'Pick a time (24-hour)' : 'Pick from a calendar'}">${k === 'time' ? '🕒' : '📅'}</button>`;
  inp.before(wrap);
  wrap.append(inp);
  inp.classList.add('dtp-native');
  inp.tabIndex = -1;
  inp.setAttribute('aria-hidden', 'true');
  const txt = wrap.querySelector('.dtp-text'), btn = wrap.querySelector('.dtp-btn');
  if (inp.id) txt.id = `${inp.id}__t`;
  if (inp.title) txt.title = inp.title;
  if (inp.placeholder) txt.placeholder = inp.placeholder;
  const lbl = inp.getAttribute('aria-label'); if (lbl) txt.setAttribute('aria-label', lbl);
  inp._dtp = { wrap, txt, btn, z: wrap.querySelector('.dtp-z') };
  Object.defineProperty(inp, 'value', { configurable: true, get() { return get(this); }, set(v) { desc.set.call(this, v); show(this); } });
  txt.addEventListener('change', () => commit(inp));
  txt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(inp); }
    else if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); openPop(inp); }
  });
  txt.addEventListener('blur', () => { if (!txt.classList.contains('bad')) txt.value = text(inp); });
  btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); popFor === inp ? closePop() : openPop(inp); });
  new MutationObserver(() => show(inp)).observe(inp, { attributes: true, attributeFilter: ['disabled', 'required', 'data-tz', 'value'] });
  show(inp);
}

// ---- the popover ----
let view = null; // { y, mo } shown month
function openPop(inp) {
  closePop();
  popFor = inp;
  const p = parts(inp) || nowParts(inp);
  view = { y: p.y, mo: p.mo };
  pop = document.createElement('div');
  pop.className = 'dtp-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', kindOf(inp) === 'time' ? 'Pick a time' : 'Pick a date');
  document.body.append(pop);
  pop.addEventListener('click', onPopClick);
  pop.addEventListener('change', onPopChange);
  pop.addEventListener('keydown', onPopKey);
  drawPop();
  place();
  (pop.querySelector('.dtp-day.sel') || pop.querySelector('.dtp-day.today') || pop.querySelector('select, button'))?.focus();
}
export function closePop(refocus) {
  if (!pop) return;
  const inp = popFor;
  pop.remove(); pop = null; popFor = null;
  if (refocus && inp?._dtp) inp._dtp.btn.focus();
}
function place() {
  if (!pop || !popFor) return;
  const r = popFor._dtp.wrap.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth;
  const below = window.innerHeight - r.bottom >= h + 8 || r.top < h + 8;
  pop.style.top = `${Math.max(4, below ? r.bottom + 4 : r.top - h - 4)}px`;
  pop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
}
function drawPop() {
  if (!pop || !popFor) return;
  const inp = popFor, k = kindOf(inp), cur = parts(inp), now = nowParts(inp);
  let h = '';
  if (k !== 'time') {
    const first = new Date(view.y, view.mo, 1).getDay(), days = new Date(view.y, view.mo + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < first; i++) cells.push('<span></span>');
    for (let d = 1; d <= days; d++) {
      const sel = cur && cur.y === view.y && cur.mo === view.mo && cur.d === d, tod = now.y === view.y && now.mo === view.mo && now.d === d;
      cells.push(`<button type="button" class="dtp-day${sel ? ' sel' : ''}${tod ? ' today' : ''}" data-d="${d}" aria-label="${MONTHS[view.mo]} ${d}, ${view.y}"${sel ? ' aria-pressed="true"' : ''} tabindex="${sel || (!cur && tod) ? 0 : -1}">${d}</button>`);
    }
    h += `<div class="dtp-head"><button type="button" class="dtp-nav" data-nav="-1" aria-label="Previous month">‹</button><b>${MONTHS[view.mo]} ${view.y}</b><button type="button" class="dtp-nav" data-nav="1" aria-label="Next month">›</button></div>
      <div class="dtp-grid"><i>Su</i><i>Mo</i><i>Tu</i><i>We</i><i>Th</i><i>Fr</i><i>Sa</i>${cells.join('')}</div>`;
  }
  if (k !== 'date') {
    const hh = cur ? cur.h : now.h, mm = cur ? cur.mi : now.mi, step = Math.max(1, Math.round((+inp.step || 60) / 60));
    const mins = []; for (let m = 0; m < 60; m += step) mins.push(m);
    if (!mins.includes(mm)) mins.push(mm), mins.sort((a, b) => a - b);
    h += `<div class="dtp-time"><span>Time <small>24-hour</small></span><select data-h aria-label="Hour">${Array.from({ length: 24 }, (_, i) => `<option value="${i}"${i === hh ? ' selected' : ''}>${pad2(i)}</option>`).join('')}</select><b>:</b><select data-m aria-label="Minute">${mins.map(m => `<option value="${m}"${m === mm ? ' selected' : ''}>${pad2(m)}</option>`).join('')}</select><span class="dtp-pz">${abbr(inp)}</span></div>
      ${quickRows(inp)}`;
  }
  h += `<div class="dtp-foot"><button type="button" data-now>${k === 'date' ? 'Today' : 'Now'}</button>${inp.required ? '' : '<button type="button" data-clear>Clear</button>'}<button type="button" class="dtp-done" data-done>Done</button></div>`;
  pop.innerHTML = h;
}
function update(fn) {
  const inp = popFor, k = kindOf(inp);
  const p = { ...(parts(inp) || nowParts(inp)) };
  fn(p);
  set(inp, compose(k, p));
}
function onPopClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.nav) { view.mo += +d.nav; if (view.mo < 0) { view.mo = 11; view.y--; } if (view.mo > 11) { view.mo = 0; view.y++; } drawPop(); return; }
  if (d.d) { update(p => { p.y = view.y; p.mo = view.mo; p.d = +d.d; }); if (kindOf(popFor) === 'date') closePop(true); else pop.querySelector('[data-d].sel')?.focus(); return; }
  if (d.q) { const [h, m] = d.q.split(':').map(Number); update(p => { p.h = h; p.mi = m; }); return; }
  // A meeting: its date too, unless the field is time only.
  if (d.qt) { const t = partsAt(popFor, +d.qt); update(p => { if (kindOf(popFor) !== 'time') { p.y = t.y; p.mo = t.mo; p.d = t.d; view = { y: t.y, mo: t.mo }; } p.h = t.h; p.mi = t.mi; }); return; }
  if (d.now != null) { const n = nowParts(popFor); view = { y: n.y, mo: n.mo }; set(popFor, compose(kindOf(popFor), n)); return; }
  if (d.clear != null) { set(popFor, ''); closePop(true); return; }
  if (d.done != null) closePop(true);
}
function onPopChange(e) {
  if (e.target.matches('[data-h]')) update(p => { p.h = +e.target.value; });
  if (e.target.matches('[data-m]')) update(p => { p.mi = +e.target.value; });
  pop?.querySelector(e.target.matches('[data-h]') ? '[data-h]' : '[data-m]')?.focus();
}
function onPopKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); return; }
  const b = e.target.closest('.dtp-day'); if (!b) return;
  const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  if (!mv) return;
  e.preventDefault();
  const dt = new Date(view.y, view.mo, +b.dataset.d + mv);
  view = { y: dt.getFullYear(), mo: dt.getMonth() };
  drawPop();
  pop.querySelector(`[data-d="${dt.getDate()}"]`)?.focus();
}

export function enhanceAll(root = document) {
  root.querySelectorAll?.(KINDS.map(k => `input[type="${k}"]`).join(',')).forEach(enhance);
}
function boot() {
  enhanceAll();
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('input')) enhance(n); else enhanceAll(n); } })
    .observe(document.body, { childList: true, subtree: true });
  document.addEventListener('pointerdown', (e) => { if (pop && !e.target.closest('.dtp-pop, .dtp-btn')) closePop(); }, true);
  window.addEventListener('resize', place);
  document.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) place(); }, true);
  if (!document.getElementById('dtp-css')) {
    const l = document.createElement('link'); l.id = 'dtp-css'; l.rel = 'stylesheet';
    l.href = new URL('../css/dtpick.css', import.meta.url).href;
    document.head.append(l);
  }
}
if (typeof document !== 'undefined') { if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot); }
