// The no-login daily department check-in page: checkin.html?k=<key>.
// (js/checkin.js is the Incident Log typing check; this is a different page.)
//
// Each department has its own private link from the county fire marshal's
// office. The key in the link is the only thing that lets this page read the
// department's name and saved unit list and send today's status; the server
// keeps only a hash of it (wf_checkin_info and wf_submit_checkin, migration
// 0010). There is no login and no account: whoever holds the link can send,
// so the name typed here is shown everywhere as "sent by link, not verified".
//
// Small on purpose for a slow phone signal: no sign-in library, one fetch to
// read and one to send.
import { SUPABASE_URL, SUPABASE_KEY } from './cloud.js';
import { esc, UNIT_KINDS, UNIT_STATUS, DEFAULT_QUALS, kindOf, checkinProblem, checkinPayload, friendlyError } from './checkinlib.js';

const key = new URLSearchParams(location.search).get('k') || '';
const NAME_KEY = 'emt.checkin.name';
const $ = (s) => document.querySelector(s);
const view = (html) => { $('#view').innerHTML = html; };
const S = { info: null, units: [], busy: false, sent: null };

async function call(fn, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = null; }
  if (!r.ok) throw new Error(j?.message || `The server answered ${r.status}.`);
  return j;
}
const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }); };
const dayText = (d) => { const p = String(d || '').split('-').map(Number); return p.length === 3 ? new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''; };

async function load() {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(key)) return view(state('bad', 'This link is not complete.', "<p>Open the full link from the fire marshal's office's message, or ask them for your department's link.</p>"));
  try { S.info = await call('wf_checkin_info', { key }); }
  catch (e) { return view(state('bad', 'Could not reach the county server.', `<p>${esc(friendlyError(e.message))}</p><p><button type="button" id="retry">Try again</button></p>`)), $('#retry')?.addEventListener('click', load); }
  if (S.info?.state === 'off') return view(state('warn', 'This link has been turned off.', "<p>The fire marshal's office turned off this department's link. Ask them for a new one, or call your status in.</p>"));
  if (S.info?.state !== 'valid') return view(state('bad', 'This link is not working.', "<p>It may have been replaced with a new one. Ask the fire marshal's office for your department's current link.</p>"));
  const t = S.info.today;
  const byUnit = new Map((t?.units || []).map(u => [String(u.unit).toLowerCase(), u]));
  S.units = (S.info.roster || []).map(u => {
    const was = byUnit.get(String(u.unit).toLowerCase());
    return { unit: u.unit, kind: u.kind || kindOf(`${u.type || ''} ${u.unit}`), type: u.type || '', status: was?.status || '', reason: was?.reason || '' };
  });
  for (const u of t?.units || []) if (!S.units.some(x => x.unit.toLowerCase() === String(u.unit).toLowerCase())) S.units.push({ ...u, added: true });
  form();
}
const state = (cls, title, body) => `<div class="ckstate ${cls}"><b>${esc(title)}</b>${body}</div>`;

function unitRow(u, i) {
  const name = `st${i}`;
  return `<div class="ckunit" data-i="${i}"><div class="un"><b>${esc(u.unit)}</b><small>${esc([UNIT_KINDS[u.kind]?.label, u.type].filter(Boolean).join(', '))}${u.added ? ' · added today' : ''}</small>${u.added ? `<button type="button" class="small" data-rm="${i}" aria-label="Remove ${esc(u.unit)}">Remove</button>` : ''}</div>
    <div class="seg3" role="radiogroup" aria-label="${esc(u.unit)} status">${Object.entries(UNIT_STATUS).map(([k, s]) => `<label class="${s.cls}"><input type="radio" name="${name}" value="${k}"${u.status === k ? ' checked' : ''}><span>${esc(s.label)}</span></label>`).join('')}</div>
    <label class="ckf${u.status === 'out_of_service' ? '' : ' hidden'}" data-why="${i}">Why out of service<input data-reason="${i}" maxlength="200" value="${esc(u.reason || '')}" placeholder="Pump repair, no driver"></label></div>`;
}
function form() {
  const I = S.info, t = I.today, quals = I.quals?.length ? I.quals : DEFAULT_QUALS;
  view(`${I.exercise ? '<div class="exbar"><span class="ckex">EX</span>Exercise department: what you send here is practice, not a real status.</div>' : ''}
    <h1>${esc(I.department)}</h1>
    <div class="ckmeta">${esc(I.county || '')}${I.county ? ' · ' : ''}${esc(dayText(I.day))}</div>
    ${t ? state('good', `Today's status was sent at ${hm(t.submitted_at)}.`, '<p class="cknote">Sending again replaces it for today (the earlier one is kept in the history).</p>') : ''}
    <form id="f" novalidate autocomplete="on">
      <h2>Units</h2>
      <div id="units">${S.units.length ? S.units.map(unitRow).join('') : '<p class="ckhint">No saved units yet. Add each unit below.</p>'}</div>
      <div class="ckadd"><div class="ckgrid"><label class="ckf">Add a unit<input id="nu" maxlength="40" placeholder="Brush 2"></label>
        <label class="ckf">Kind<select id="nk">${Object.entries(UNIT_KINDS).map(([k, x]) => `<option value="${k}">${esc(x.label)}</option>`).join('')}</select></label></div>
        <div class="ckgrid"><label class="ckf">Type <small>(optional)</small><input id="nt" maxlength="40" placeholder="Type 6"></label><div class="ckf"><span>&nbsp;</span><button type="button" id="addU">Add unit</button></div></div></div>
      <h2>Staffing</h2>
      <div class="ckgrid"><label class="ckf">People available now<input id="avail" type="number" inputmode="numeric" min="0" max="999" value="${esc(t?.staffing?.available ?? '')}"></label>
        <label class="ckf">Available until<input id="until" type="time" value="${esc(t?.available_until ? String(t.available_until).slice(0, 5) : '')}"></label></div>
      <p class="cknote">How many of those people hold each qualification (leave blank if you do not know):</p>
      <div class="ckgrid3">${quals.map((q, i) => `<label class="ckf">${esc(q)}<input data-q="${esc(q)}" id="q${i}" type="number" inputmode="numeric" min="0" max="999" value="${esc(t?.staffing?.quals?.[q] ?? '')}"></label>`).join('')}</div>
      <label class="ckf">Note <small>(optional)</small><textarea id="note" maxlength="1000" placeholder="Anything the county should know today">${esc(t?.note || '')}</textarea></label>
      <label class="ckf">Your name <small>(sent by link, not verified)</small><input id="nm" maxlength="120" autocomplete="name" value="${esc(localStorage.getItem(NAME_KEY) || '')}"></label>
      <label class="hp" aria-hidden="true">Website<input id="website" tabindex="-1" autocomplete="off"></label>
      <div class="ckerr" id="err" role="alert"></div>
      <button class="primary" id="send" type="submit">Send today's status</button>
      <p class="cknote">This goes to the county fire marshal's office on the shared server. Anyone with this link can send, so please do not forward it.</p>
    </form>`);
  wire();
}
function readUnits() {
  document.querySelectorAll('.ckunit').forEach(el => {
    const i = +el.dataset.i, u = S.units[i]; if (!u) return;
    u.status = el.querySelector('input[type=radio]:checked')?.value || '';
    u.reason = el.querySelector('[data-reason]')?.value || '';
  });
}
function wire() {
  $('#units').addEventListener('change', (e) => {
    if (e.target.type !== 'radio') return;
    const i = +e.target.closest('.ckunit').dataset.i;
    document.querySelector(`[data-why="${i}"]`).classList.toggle('hidden', e.target.value !== 'out_of_service');
  });
  $('#units').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    readUnits(); S.units.splice(+b.dataset.rm, 1); rerenderUnits();
  });
  $('#addU').addEventListener('click', () => {
    const n = $('#nu').value.trim(); if (!n) { $('#nu').focus(); return; }
    readUnits();
    if (S.units.some(u => u.unit.toLowerCase() === n.toLowerCase())) { $('#err').textContent = `${n} is already on the list.`; return; }
    S.units.push({ unit: n.slice(0, 40), kind: $('#nk').value, type: $('#nt').value.trim(), status: 'in_service', reason: '', added: true });
    $('#nu').value = ''; $('#nt').value = ''; $('#err').textContent = '';
    rerenderUnits();
  });
  $('#f').addEventListener('submit', send);
}
function rerenderUnits() { $('#units').innerHTML = S.units.length ? S.units.map(unitRow).join('') : '<p class="ckhint">No units on the list.</p>'; }

async function send(e) {
  e.preventDefault(); if (S.busy) return;
  readUnits();
  const quals = {}; document.querySelectorAll('[data-q]').forEach(el => { quals[el.dataset.q] = el.value; });
  const p = checkinPayload({ name: $('#nm').value, units: S.units, available: $('#avail').value, quals, availableUntil: $('#until').value, note: $('#note').value, exercise: !!S.info.exercise });
  const problem = checkinProblem(p);
  if (problem) { $('#err').textContent = problem; $('#err').scrollIntoView({ block: 'center' }); return; }
  if ($('#website').value) p.website = $('#website').value;
  S.busy = true; $('#send').disabled = true; $('#send').textContent = 'Sending…'; $('#err').textContent = '';
  try {
    const r = await call('wf_submit_checkin', { key, payload: p });
    localStorage.setItem(NAME_KEY, p.name);
    S.sent = { ...r, payload: p };
    done();
  } catch (err) {
    $('#err').textContent = `Not sent. ${friendlyError(err.message)}`;
    $('#send').disabled = false; $('#send').textContent = "Send today's status";
  } finally { S.busy = false; }
}
function done() {
  const r = S.sent, p = r.payload;
  const c = (s) => p.units.filter(u => u.status === s);
  const line = (s, lab) => c(s).length ? `<li><b>${c(s).length}</b> ${esc(lab)}: ${esc(c(s).map(u => u.unit + (u.reason ? ` (${u.reason})` : '')).join(', '))}</li>` : '';
  view(`${r.exercise ? '<div class="exbar"><span class="ckex">EX</span>Exercise: practice status, not real.</div>' : ''}
    ${state('good', 'Received by the county server.', `<p>${esc(r.department)}: status for ${esc(dayText(r.day))}, received at ${esc(hm(r.submitted_at))}. The fire marshal's office sees it on the county board now.</p>
    <ul class="cksum">${line('in_service', 'in service')}${line('out_of_service', 'out of service')}${line('committed', 'committed')}
    ${p.staffing.available != null ? `<li><b>${p.staffing.available}</b> people available${p.available_until ? ` until ${esc(p.available_until)}` : ''}</li>` : ''}</ul>
    <p class="cknote">Sent by ${esc(p.name)} (sent by link, not verified).</p>`)}
    <button type="button" id="again">Change something and send again</button>`);
  $('#again').addEventListener('click', () => { S.sent = null; load(); });
  window.scrollTo(0, 0);
}
load();
