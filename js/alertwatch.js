// How often each hazard feed is checked, and the alarm for a new or upgraded
// NWS alert in the area. The app has no server, so nothing is pushed to it:
// the page asks each source on its own schedule, fast for warnings and
// watches, slow for outlooks that come out a few times a day.
import * as store from './store.js';
import { esc } from './store.js';
import * as H from './hazfeeds.js';
import { currentSpec, resolve, inArea, specKey, sitesHit } from './watcharea.js';

const MIN = 60000;
/** Check intervals in ms, by source key (hazwatch.fetchInto keys, plus tfr and ioda). */
export const TIERS = {
  alertsState: 1 * MIN, watches: 1 * MIN,                          // change minute to minute
  mds: 2 * MIN, radarAt: 2 * MIN, lsr: 3 * MIN, quakes: 5 * MIN, ioda: 5 * MIN,
  otlk1: 15 * MIN, otlk2: 15 * MIN, otlk3: 15 * MIN, fire1: 15 * MIN, fire2: 15 * MIN,   // issued at set times
  gauges: 15 * MIN, tropical: 15 * MIN, tfr: 15 * MIN,
  volcanoes: 30 * MIN,
};
/** A failed source is tried again after this long, whatever its tier. */
export const RETRY_MS = 1 * MIN;
/** How often the page looks for anything due. */
export const TICK_MS = 15000;
/** NWS alerts older than this read as stale. */
export const STALE_MS = 3 * MIN;

/** Whether a source is due: never fetched, past its interval, or failed last time and past the retry. */
export function due(src, key, now = Date.now()) {
  const s = src[key]; if (!s?.at) return true;
  const every = TIERS[key] ?? 5 * MIN;
  // A few seconds' slack so a 60-second source is not pushed to the next 15-second tick.
  return now - Date.parse(s.at) >= (s.ok ? every : Math.min(every, RETRY_MS)) - 5000;
}

/** The NWS alerts check, for the "last checked" stamp: { text, stale }. */
export function freshness(src, now = Date.now()) {
  const s = src.alertsState;
  if (!s?.at) return { text: 'NWS alerts: not checked yet', stale: false };
  const age = Math.max(0, now - Date.parse(s.at)), sec = Math.round(age / 1000);
  const when = sec < 60 ? `${sec} s ago` : `${Math.round(sec / 60)} min ago`;
  if (!s.ok) return { text: `NWS alerts: last check failed ${when} (${s.err || 'no answer'}). Retrying every minute. Do not read this as no warnings.`, stale: true };
  if (age > STALE_MS) return { text: `NWS alerts last checked ${when}. Not current: check the connection. Do not read this as no warnings.`, stale: true };
  return { text: `NWS alerts checked ${when}, every minute`, stale: false };
}

/**
 * New or upgraded alerts since the last look. `seen` maps alert id to level
 * (null on the first look, which only records what is there). An alert whose
 * id is new and that updates none we have seen is new; one that updates an
 * alert we have seen counts only if its level went up (a damage threat added,
 * a Tornado Emergency). Advisories and statements (level 1) never alarm.
 * Returns { fresh: [{ a, level, why: 'new'|'upgraded' }], seen }.
 */
/**
 * How serious an alert is, for spotting upgrades: the level, then the damage
 * threat tag (considerable, destructive, catastrophic). A Tornado Warning is
 * already top level, so the tags are what show its upgrade to a considerable
 * damage threat or a Tornado Emergency.
 */
export function alertRank(a) {
  const p = a.parameters || {}, tags = [...(p.tornadoDamageThreat || []), ...(p.thunderstormDamageThreat || []), ...(p.flashFloodDamageThreat || [])].join(' ');
  const tag = /CATASTROPHIC/i.test(tags) ? 3 : /DESTRUCTIVE/i.test(tags) ? 2 : /CONSIDERABLE/i.test(tags) ? 1 : 0;
  const pds = /particularly dangerous situation/i.test(`${a.headline || ''} ${a.description || ''}`) ? 1 : 0;
  return H.alertLevel(a) * 10 + tag + pds;
}
export function newAlerts(seen, alerts = []) {
  const next = new Map(alerts.map(a => [a.id, alertRank(a)]));
  if (!seen) return { fresh: [], seen: next };
  const fresh = [];
  for (const a of alerts) {
    if (seen.has(a.id)) continue;
    const rank = next.get(a.id), level = Math.floor(rank / 10); if (level < 2) continue;
    const prior = (a.references || []).filter(r => seen.has(r));
    if (!prior.length) fresh.push({ a, level, rank, why: 'new' });
    else if (rank > Math.max(...prior.map(r => seen.get(r)))) fresh.push({ a, level, rank, why: 'upgraded' });
  }
  // Keep what we saw before too, so an alert that drops out and comes back is not new.
  for (const [k, v] of seen) if (!next.has(k)) next.set(k, v);
  fresh.sort((x, y) => y.rank - x.rank);
  return { fresh, seen: next };
}

// What was seen is kept on this device for a while, so reloading the page
// does not sound the alarm again, and a warning issued during a reload still does.
const SEEN_KEY = 'emt:alertSeen.v2';
export function loadSeen(areaKey, now = Date.now()) {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null');
    if (v && v.area === areaKey && now - v.at < 15 * MIN) return new Map(Object.entries(v.ids));
  } catch { /* storage unavailable */ }
  return null;
}
export function saveSeen(areaKey, seen) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ area: areaKey, at: Date.now(), ids: Object.fromEntries([...seen].slice(-400)) })); } catch { /* storage unavailable */ }
}

// ── sound ──────────────────────────────────────────────────────────────
// Browsers allow sound only after someone has clicked or typed on the page.
let ctx = null;
function unlock() {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch { ctx = null; }
}
if (typeof document !== 'undefined') for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, unlock, { capture: true });
export const soundOn = () => store.settings().alarmSound !== false;
export const soundReady = () => !!ctx && ctx.state === 'running';
/** Warning: three falling two-tone pulses. Watch: one soft chime. */
function tone(level) {
  if (!soundOn() || !soundReady()) return;
  const t0 = ctx.currentTime, beep = (f, at, len, vol) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    o.start(t0 + at); o.stop(t0 + at + len + 0.05);
  };
  if (level >= 3) for (let i = 0; i < 3; i++) { beep(1050, i * 0.7, 0.3, 0.35); beep(850, i * 0.7 + 0.32, 0.3, 0.35); }
  else beep(880, 0, 0.6, 0.18);
}

// ── banner ─────────────────────────────────────────────────────────────
let open = [], repeat = null, baseTitle = null, lastOnOpen = null;
// Across tabs: every open page shows the banner, one plays the sound, and
// acknowledging in any tab clears it in all of them.
const TAB = Math.random().toString(36).slice(2);
const ACK_KEY = 'emt:alarmAck', TONE_KEY = 'emt:alarmTone';
function claimTone(id) {
  // Only a tab that can play sound (someone has clicked in it) claims the alert.
  if (!soundOn() || !soundReady()) return false;
  try {
    const c = JSON.parse(localStorage.getItem(TONE_KEY) || '{}');
    if (c.id === id && c.tab !== TAB && Date.now() - c.at < 10 * MIN) return false;
    localStorage.setItem(TONE_KEY, JSON.stringify({ id, tab: TAB, at: Date.now() }));
  } catch { /* storage unavailable: just play */ }
  return true;
}
function broadcastAck(ids) { try { localStorage.setItem(ACK_KEY, JSON.stringify({ ids, at: Date.now(), tab: TAB })); } catch { /* storage unavailable */ } }
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== ACK_KEY || !e.newValue || !open.length) return;
  try { const { ids } = JSON.parse(e.newValue); open = open.filter(o => !ids.includes(o.a.id)); draw(lastOnOpen); } catch { /* ignore */ }
});
const REPEAT_MS = 20000, MAX_REPEATS = 15;
const until = (a, tz) => a.expires ? ` until ${new Date(a.expires).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) })}` : '';
/** One line for an alert in the banner and the browser notification. */
export function alarmLine({ a, why }, area, tz) {
  return `${why === 'upgraded' ? 'Upgraded: ' : 'New: '}${H.alertTerm(a)}${a.sites?.length ? ` for ${a.sites.join('; ')}` : area ? ` for ${area}` : ''}${until(a, tz)}`;
}
function stop() { clearInterval(repeat); repeat = null; }
function draw(onOpen) {
  lastOnOpen = onOpen;
  let el = document.getElementById('alarm');
  if (!open.length) { el?.remove(); stop(); if (baseTitle != null) { document.title = baseTitle; baseTitle = null; } return; }
  if (!el) { el = document.createElement('div'); el.id = 'alarm'; el.setAttribute('role', 'alert'); document.body.prepend(el); }
  const top = open[0];
  el.style.setProperty('--c', top.a.color || '#ff3b5c');
  el.className = `alarm${top.level >= 3 ? ' warn' : ''}`;
  el.innerHTML = `<div class="alarmtx">${open.map(f => `<div><b>${esc(f.line)}</b>${f.a.headline ? `<span>${esc(f.a.headline)}</span>` : ''}</div>`).join('')}
    ${soundOn() && !soundReady() ? '<em>Click anywhere on the page so alerts can sound.</em>' : ''}</div>
    <div class="alarmbtn">${onOpen ? '<button class="small" data-al="open">Open</button>' : ''}<button class="small" data-al="ack">Acknowledge</button></div>`;
  el.onclick = (e) => {
    const k = e.target.dataset.al; if (!k) return;
    if (k === 'open') onOpen?.(top.a);
    broadcastAck(open.map(o => o.a.id));
    open = []; draw(onOpen);
  };
}
/**
 * Sound and show the alarm for new or upgraded alerts. It stays until someone
 * acknowledges it; a warning repeats its tone every 20 seconds until then.
 */
export function raise(fresh, { area, tz, onOpen } = {}) {
  if (!fresh.length) return;
  const add = fresh.map(f => ({ ...f, line: alarmLine(f, area, tz) }));
  open = [...add, ...open.filter(o => !add.some(n => n.a.id === o.a.id))].sort((x, y) => y.level - x.level);
  if (baseTitle == null) baseTitle = document.title;
  document.title = `⚠ ${H.alertTerm(open[0].a)} · ${baseTitle}`;
  draw(onOpen);
  if (!claimTone(open[0].a.id)) return notify(add);
  tone(open[0].level);
  if (open[0].level >= 3 && !repeat) { let n = 0; repeat = setInterval(() => { if (!open.length || ++n > MAX_REPEATS) return stop(); tone(open[0].level); }, REPEAT_MS); }
  notify(add);
}
// The tag is the alert id, so several tabs showing the same alert make one notification.
function notify(add) {
  try {
    if (window.Notification?.permission === 'granted') for (const f of add.slice(0, 3)) new Notification(f.line, { body: f.a.headline || '', tag: f.a.id, requireInteraction: f.level >= 3 });
  } catch { /* not allowed here */ }
}
/** Whether the alarm is showing (for tests). */
export const raised = () => open.map(o => o.line);

/** Controls for the update line: sound on or off, and browser notifications. */
export function alarmControls() {
  const n = window.Notification && Notification.permission === 'default' ? '<button class="small ghost" data-alc="notif" title="Show a desktop notification for a new warning or watch, even when this tab is in the background">Desktop alerts</button>' : '';
  return `<button class="small ghost" data-alc="sound" aria-pressed="${soundOn()}" title="Sound for a new or upgraded warning or watch in the area">${soundOn() ? '🔔 Sound on' : '🔕 Sound off'}</button>${n}`;
}
/** Handle a click on alarmControls(); returns true when it was one of them. */
export function alarmControlClick(e, rerender) {
  const k = e.target.closest?.('[data-alc]')?.dataset.alc; if (!k) return false;
  if (k === 'sound') { store.saveSettings({ alarmSound: !soundOn() }); unlock(); if (soundOn()) tone(2); rerender(); }
  else if (k === 'notif') Notification.requestPermission().then(rerender);
  return true;
}

// ── every other page ───────────────────────────────────────────────────
/**
 * The alarm on pages other than Hazard Awareness and Situational Awareness
 * (which run their own): checks NWS alerts for the watch area every minute
 * while the page is open, in the background too. Started from the page header.
 * A watch area of "my location" is left to the hazard pages, so other pages
 * never ask for the device's location.
 */
export async function watchEverywhere() {
  const spec = currentSpec();
  if (!spec || spec.kind === 'device') return;
  let area; try { area = await resolve(spec); } catch { return; }
  if (!area?.st) return;
  const key = area.label, src = {};
  let seen = loadSeen(key), busy = false;
  const check = async () => {
    if (busy || !due(src, 'alertsState')) return;
    busy = true;
    try {
      const here = (await H.alertsIn(area.sts?.length ? area.sts : [area.st])).filter(a => H.real(a) && inArea(a, area));
      if (area.sites) for (const a of here) a.sites = sitesHit(a, area);
      src.alertsState = { ok: true, at: new Date().toISOString() };
      const r = newAlerts(seen, here); seen = r.seen; saveSeen(key, seen);
      raise(r.fresh, { area: area.label, onOpen: () => { location.href = 'hazards.html'; } });
    } catch (err) { src.alertsState = { ok: false, at: new Date().toISOString(), err: err.message }; }
    busy = false;
  };
  check(); setInterval(check, TICK_MS);
  return { area: key, specKey: specKey(spec) };
}
