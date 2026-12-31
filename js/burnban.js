// Burn ban watch on this device: the governing bodies and their meeting days,
// the KBDI readings the app has seen (or someone pasted or typed), the rain
// chances the Wildland Fire page read, and the recommendations from
// js/burnbanlib.js. Shown on the Declarations page (with its settings), on
// the home page's Recommended tasks and on the Wildland readiness morning.
//
// Saved in this browser's settings:
//   burnRules  { threshold, bodies: [governing body] }   (Declarations page, Burn ban settings)
//   kbdiHist   [{ date, avg, min, max, change, source }] one reading per day
//   rainFcst   { at, hours: [{ t, pop }] }               the NWS hourly chance of rain
// The Forest Service daily file cannot be read from the browser (that server
// does not allow it), so its line can be pasted; the county map service can,
// and the Wildland Fire page records what it reads.
import * as store from './store.js';
import { esc } from './store.js';
import { agency } from './agency.js';
import * as L from './burnbanlib.js';
import { declActive, declEnds } from './decllib.js';
import { banState } from './firelib.js';
import { buildEml, EMAIL_NOTE } from './brieflib.js';
import { dangerIdxOf } from './wfreadylib.js';
import { NFDRS } from './firewxlib.js';

const today = () => L.ymd(new Date());
export const rules = () => ({ threshold: L.DEFAULT_THRESHOLD, bodies: [], ...(store.settings().burnRules || {}) });
export const saveRules = (patch) => store.saveSettings({ burnRules: { ...rules(), ...patch } });
export const history = () => L.cleanHistory(store.settings().kbdiHist || []);
export function county() { const s = store.settings(); return (s.wildland?.mode !== 'point' && s.wildland?.county) || agency().county || ''; }

/** Save a KBDI reading for its day. obs: { date?, avg, min?, max?, change?, source }. */
export function recordKbdi(obs) {
  const v = Math.round(+(obs?.avg));
  if (!Number.isFinite(v) || v < 0 || v > L.KBDI_MAX) return null;
  let date = obs.date || today();
  const m = String(date).match(/^(\d\d)-(\d\d)-(\d{4})$/); if (m) date = `${m[3]}-${m[1]}-${m[2]}`;  // map service: MM-DD-YYYY
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) date = today();
  const rec = { date, avg: v, min: Number.isFinite(+obs.min) && obs.min !== null ? Math.round(+obs.min) : null, max: Number.isFinite(+obs.max) && obs.max !== null ? Math.round(+obs.max) : null, change: Number.isInteger(obs.change) ? obs.change : null, source: obs.source || '' };
  store.saveSettings({ kbdiHist: L.addObservation(store.settings().kbdiHist || [], rec) });
  return rec;
}
/** Save the hourly chance of rain from the NWS forecast hours ({ t: Date, POP }). */
export function recordRain(hours = []) {
  const hs = hours.filter(h => h && h.t && Number.isFinite(+h.POP)).map(h => ({ t: new Date(h.t).toISOString(), pop: Math.round(+h.POP) }));
  if (hs.length) store.saveSettings({ rainFcst: { at: new Date().toISOString(), hours: hs } });
}

/** The burn ban in effect, from an adopted order on the Declarations page or the Firefighting card. */
export function activeBan(now = Date.now()) {
  const d = store.list('declarations', x => x.kind === 'burnban' && !x.exercise && declActive(x, now)).sort((a, b) => (b.signedAt || '').localeCompare(a.signedAt || ''))[0];
  if (d) return { adopted: d.signedAt, ends: declEnds(d), id: d.id };
  const b = store.settings().burnBan, st = banState(b, now);
  return st.active && b.expires ? { adopted: b.ordered || null, ends: `${b.expires}T23:59:00` } : null;
}

/** Everything the recommendation reads, from this device. */
export function compute(now = new Date()) {
  const s = store.settings(), h = history(), r = rules();
  const last = h[h.length - 1] || null;
  const stale = last && (Date.parse(`${today()}T00:00:00`) - Date.parse(`${last.date}T00:00:00`)) / 86400000 > 2;
  const di = dangerIdxOf(s, today());
  const hz = s.hzLast, rf = s.wildland?.rfOverride === true || (!!hz && Date.now() - Date.parse(hz.at) < 3 * 3600000 && (hz.items || []).some(x => x.id === 'fire' && /red flag warning/i.test(`${x.term} ${x.summary}`)));
  const fires = store.list('incidents', i => !i.exercise && /wildland/i.test(i.type || '') && Date.parse(i.startedAt || i.createdAt) > Date.now() - 7 * 86400000).length;
  const out = L.recommend({ kbdi: stale ? null : last, history: h, rainForecast: s.rainFcst, threshold: r.threshold, activeBan: activeBan(now.getTime()), bodies: r.bodies, now, fireDanger: di == null ? '' : NFDRS.levels[di], fireDangerIdx: di, redFlag: rf, county: county(), fires });
  if (stale) out.lines.unshift(`The last KBDI reading is from ${last.date}, more than 2 days old.`);
  return out;
}

/** Recommended tasks for the home page (fire marshal and emergency manager views). */
export function homeTasks({ role = 'em', done = [] } = {}) {
  if (!['fm', 'em'].includes(role)) return [];
  let res; try { res = compute(); } catch { return []; }
  return res.recs.filter(r => !done.includes(r.k) && (r.kind !== 'city' && r.kind !== 'c2')).map(r => ({ k: r.k, title: r.title, why: r.why, href: 'declarations.html#burnban', urgent: !!r.urgent && !!r.requestBy, incident: false }));
}
/** One line for the Wildland readiness morning's "Consider a burn ban" item, or null. */
export function summary() {
  let res; try { res = compute(); } catch { return null; }
  const r = res.recs.find(x => x.kind !== 'city' && x.kind !== 'c2');
  if (r) return { text: r.requestBy ? `${r.title}. Request by ${L.dtText(r.requestBy)}; posting deadline ${L.dtText(r.postBy)}.` : r.title, href: 'declarations.html#burnban', urgent: !!r.urgent };
  return { text: res.lines[0] || '', href: 'declarations.html#burnban', urgent: false };
}

// ── the Declarations page panel ──────────────────────────────────────────
function download(name, data, type) {
  const blob = new Blob([data], { type }), u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
const DAYS = L.WEEKDAYS.map(d => d.slice(0, 3));
function bodyForm(b, i) {
  const x = L.bodyOf(b), id = `bb${i}`;
  return `<fieldset class="bbbody" data-i="${i}"><legend>${esc(x.name)}</legend>
    <div class="row"><label>Name <span class="hint">typed, for example Commissioners Court</span><input data-b="name" value="${esc(x.name)}" autocomplete="off"></label>
      <label>Kind<select data-b="kind">${Object.entries(L.BODY_KINDS).map(([k, l]) => `<option value="${k}"${k === x.kind ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Meets at<input type="time" data-b="time" value="${esc(x.time)}"></label></div>
    <div class="bbdays" role="group" aria-label="Meeting days">${DAYS.map((d, n) => `<label class="chk"><input type="checkbox" data-bday="${n}"${x.days.includes(n) ? ' checked' : ''}> ${d}</label>`).join('')}</div>
    <div class="bbdays" role="group" aria-label="Which weeks of the month">${[1, 2, 3, 4, 5].map(w => `<label class="chk"><input type="checkbox" data-bweek="${w}"${x.weeks.includes(w) ? ' checked' : ''}> ${L.WEEK_NAMES[w]}</label>`).join('')}<span class="hint">no weeks checked: every week</span></div>
    <div class="row"><label>Agenda request lead <span class="hint">business days before the posting deadline</span><input type="number" min="0" max="10" data-b="leadDays" value="${x.leadDays}"></label>
      <label>Office closes<input type="time" data-b="closeTime" value="${esc(x.closeTime)}"></label>
      <label>Agenda clerk email <span class="hint">optional, this device</span><input type="email" data-b="clerkEmail" value="${esc(x.clerkEmail)}" autocomplete="off"></label></div>
    <label class="wide">Days the office is closed <span class="hint">one date per line (YYYY-MM-DD); add the county holidays</span><textarea data-b="closed" rows="3" id="${id}c">${esc(x.closed.join('\n'))}</textarea></label>
    <p class="hint">${esc(L.scheduleText(x))}. Next: ${L.nextMeetings(x, new Date(), 2).map(m => `${esc(L.dtText(m))} (post by ${esc(L.dtText(L.postingDeadline(m, x.closed, x.closeTime)))})`).join('; ') || 'none'}.</p>
    <button type="button" class="small ghost" data-bdel="${i}">Remove</button></fieldset>`;
}
function recHTML(r, i) {
  const email = r.agenda ? `<button type="button" class="small" data-bbeml="${i}">Email to the clerk (.eml)</button>` : '';
  return `<div class="bbrec${r.urgent ? ' urg' : ''}${r.optional ? ' opt' : ''}"><b>${esc(r.title)}</b><p>${esc(r.why)}</p>
    ${r.agenda ? `<label class="wide">Agenda item wording<textarea readonly rows="3" data-bbagenda="${i}">${esc(r.agenda)}</textarea></label>
    <label class="wide">Supporting memo<textarea readonly rows="5" data-bbmemo="${i}">${esc(r.memo)}</textarea></label>
    <div class="btns"><button type="button" class="small primary-soft" data-bbcopy="agenda" data-i="${i}">Copy the agenda item</button><button type="button" class="small" data-bbcopy="memo" data-i="${i}">Copy the memo</button>${email}<a class="small btnlink" href="declarations.html?new=burnban">Draft the order</a></div>` : ''}</div>`;
}
/** The Burn ban watch panel and its settings, in el. toast(msg, err) shows messages. */
export function mountPanel(el, toast = () => {}) {
  let res = null;
  const render = () => {
    res = compute();
    const r = rules(), h = history().slice(-7).reverse();
    el.innerHTML = `<h2 id="burnban">Burn ban watch</h2>
      <div class="bblines">${res.lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>
      ${res.recs.length ? res.recs.map(recHTML).join('') : '<p class="hint">No burn ban item to recommend from the readings on this device.</p>'}
      <details class="bbkb"><summary>KBDI readings</summary>
        <p class="hint">The Wildland Fire page records the county average from the Texas A&amp;M Forest Service map service each time it loads. The daily file with the day's change (<a href="${L.KBDI_FILE}" target="_blank" rel="noopener">kbdisummary.txt</a>) cannot be read from the browser, so paste its line or the whole file here. County: ${esc(county() || 'not set (set it on Wildland Fire or in Settings, Agency)')}.</p>
        <label class="wide">Paste today's KBDI line or file<textarea id="bbPaste" rows="3" placeholder="County,Min,Max,Average,Change"></textarea></label>
        <div class="btns"><button type="button" class="small primary-soft" id="bbPasteGo">Save from the pasted text</button></div>
        <div class="row"><label>Or type today's average<input type="number" min="0" max="800" id="bbTyped" placeholder="for example 560"></label><label>Change since yesterday <span class="hint">optional, like +3</span><input id="bbTypedCh" placeholder="+3" autocomplete="off"></label></div>
        <div class="btns"><button type="button" class="small" id="bbTypedGo">Save typed value</button></div>
        ${h.length ? `<ul class="bbhist">${h.map(x => `<li><b>${esc(L.kbdiText(x))}</b> ${esc(x.date)}${x.min != null && x.max != null ? `, county ${x.min} to ${x.max}` : ''} <span class="hint">${esc(x.source || '')}</span></li>`).join('')}</ul>` : '<p class="hint">No readings saved yet.</p>'}
      </details>
      <details class="bbset"><summary>Burn ban settings</summary>
        <label>Drought threshold (average KBDI) <span class="hint">${esc(L.THRESHOLD_LABEL)}</span><input type="number" min="1" max="800" id="bbThr" value="${esc(r.threshold)}"></label>
        <h3>Governing bodies</h3>${(r.bodies || []).map(bodyForm).join('') || '<p class="hint">None yet. Add the Commissioners Court with its meeting days.</p>'}
        <div class="btns"><button type="button" class="small" id="bbAdd">Add a governing body</button></div>
      </details>
      <p class="hint">The rules: ${esc(L.CITE.law)} ((c)(1) drought conditions by the Forest Service KBDI, (c)(2) a public safety hazard finding, orders up to 90 days, renewal to take effect when the current order expires, Class C misdemeanor). Agenda posting: ${esc(L.CITE.toma)}, counted as full business days between the posting day and the meeting day. Emergency meetings: ${esc(L.CITE.emergency)}, one hour's notice for an emergency or urgent public necessity; ask the county attorney. Projections are straight-line estimates, not forecasts. ${esc(L.VERIFY)}</p>`;
  };
  const saveBody = (i, patch) => { const bs = [...(rules().bodies || [])]; bs[i] = { ...L.bodyOf(bs[i]), ...patch }; saveRules({ bodies: bs }); };
  el.addEventListener('change', (e) => {
    const t = e.target, fs = t.closest('[data-i]'), i = fs ? +fs.dataset.i : -1;
    if (t.id === 'bbThr') { const v = +t.value; if (v > 0 && v <= 800) saveRules({ threshold: v }); else toast('The threshold is a KBDI value from 1 to 800.', true); return render(); }
    if (t.dataset.b) { const v = t.dataset.b === 'closed' ? t.value.split(/[\s,]+/).filter(x => /^\d{4}-\d\d-\d\d$/.test(x)) : t.value; saveBody(i, { [t.dataset.b]: v }); return render(); }
    if (t.dataset.bday) { const days = [...fs.querySelectorAll('[data-bday]:checked')].map(x => +x.dataset.bday); saveBody(i, { days: days.length ? days : [2] }); return render(); }
    if (t.dataset.bweek) { saveBody(i, { weeks: [...fs.querySelectorAll('[data-bweek]:checked')].map(x => +x.dataset.bweek) }); return render(); }
  });
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'bbAdd') { saveRules({ bodies: [...(rules().bodies || []), { id: store.uuid(), name: 'Commissioners Court', kind: 'court', days: [2], time: '09:00' }] }); render(); el.querySelector('details.bbset').open = true; return; }
    if (t.dataset.bdel != null) { const bs = [...(rules().bodies || [])]; bs.splice(+t.dataset.bdel, 1); saveRules({ bodies: bs }); render(); el.querySelector('details.bbset').open = true; return; }
    if (t.id === 'bbPasteGo') {
      const k = L.kbdiForCounty(el.querySelector('#bbPaste').value, county());
      if (!k) return toast(county() ? `No line for ${county()} in the pasted text. Paste the line or the whole file.` : 'Set the county first, or paste just one line.', true);
      recordKbdi({ ...k, source: 'Texas A&M Forest Service daily file (pasted)' }); toast(`Saved ${k.county}: KBDI ${L.kbdiText(k)}.`); return render();
    }
    if (t.id === 'bbTypedGo') {
      const v = el.querySelector('#bbTyped').value, ch = el.querySelector('#bbTypedCh').value.trim();
      if (v === '' || !(+v >= 0 && +v <= 800)) return toast('Type a KBDI from 0 to 800.', true);
      recordKbdi({ avg: +v, change: /^[+-]?\d+$/.test(ch) ? parseInt(ch, 10) : null, source: 'typed on this device, not verified' }); toast('Saved.'); return render();
    }
    if (t.dataset.bbcopy) {
      const r = res.recs[+t.dataset.i], txt = t.dataset.bbcopy === 'agenda' ? r.agenda : r.memo;
      try { await navigator.clipboard.writeText(txt); toast('Copied.'); } catch { el.querySelector(`[data-bb${t.dataset.bbcopy}="${t.dataset.i}"]`)?.select(); toast('Select and copy the text (the browser did not allow copying).', true); }
      return;
    }
    if (t.dataset.bbeml != null) {
      const r = res.recs[+t.dataset.bbeml], when = r.meeting ? L.dateText(r.meeting) : 'the next meeting';
      const text = `Please place the following item on the agenda for ${r.body || 'the Commissioners Court'}, ${when}.\n\n${r.agenda}\n\n${r.memo}\n\nPosting deadline: ${r.postBy ? L.dtText(r.postBy) : '[date]'}.`;
      const eml = buildEml({ to: r.clerkEmail ? [r.clerkEmail] : [], subject: `Agenda item request: outdoor burning order, ${when}`, text, html: text.split('\n\n').map(p => `<p>${esc(p)}</p>`).join('') });
      download(`agenda-request-burn-ban-${r.meeting ? L.ymd(r.meeting) : 'next'}.eml`, eml, 'message/rfc822');
      toast(`Email file downloaded. ${EMAIL_NOTE}`);
    }
  });
  store.on('settings', () => { if (!el.contains(document.activeElement)) render(); });
  store.on('declarations', render);
  render();
  return { render };
}
