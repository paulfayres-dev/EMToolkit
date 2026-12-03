// Planning P page: the meeting cycle for one Operational Period, drawn as
// the P, with each meeting's time, attendees from the org chart, agenda,
// notes and decisions. Meetings held in period N plan period N+1.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf, sendMessage, toRecipient } from './messaging.js';
import { periodsOf, currentPeriodOf, planNext } from './periods.js';
import { STEPS, STEP, ensureSchedule, currentStep, dueOf, holderOf, toICS } from './planningp.js';
import { buildContext, formStatus, PRINT_CSS, FORMS } from './icsforms.js';

mountShell({ module: 'planning' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, pid: null, sel: null };
const pad2 = (n) => String(n).padStart(2, '0');
const hm = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const when = (ms) => `${new Date(ms).toDateString() === new Date().toDateString() ? '' : `${day(ms)} `}${hm(ms)}`;
const localInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4500); }
const me = () => currentUser();

// ── data ────────────────────────────────────────────────────────────────
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const per = () => S.pid && store.get('periods', S.pid);
const nextPer = () => { const p = per(); return p && periodsOf(S.inc).find(x => x.n === p.n + 1); };
const orgOf = (pid) => store.list('org', o => o.incidentId === S.inc && o.periodId === pid);
const meetings = () => store.list('meetings', m => m.periodId === S.pid && !m.deletedAt);
const mtg = (step) => meetings().find(m => m.step === step);
const place = (m) => m?.location || inc()?.meetingPlace || 'EOC conference room';
const timesOf = (ms) => Object.fromEntries(ms.map(m => [m.step, Date.parse(m.at)]));
/** Who sits in a seat: for the briefing, the people coming on next period. */
const orgFor = (s) => orgOf(s.id === 'briefing' && nextPer() ? nextPer().id : S.pid);
const who = (pos, org) => { const n = holderOf(org, pos); return n ? `${esc(pos)}: <b>${esc(n)}</b>` : `${esc(pos)}: <i>unstaffed</i>`; };
function logIt(text, extra = {}) {
  const i = inc(); if (!i) return;
  store.put('log', { incidentId: i.id, kind: 'action', text, at: new Date().toISOString(), from: me(), fromPosition: positionOf(me(), i.id), auto: true, exercise: !!i.exercise, ...extra });
}

// ── the P ───────────────────────────────────────────────────────────────
function svgP(ms, cur) {
  const W = 640, cx = 330, cy = 175, r = 135;
  const cyc = STEPS.filter(s => !s.leg), ini = STEPS.filter(s => s.leg && ms.some(m => m.step === s.id));
  const pos = {};
  cyc.forEach((s, i) => { const th = (165 - i * 37.5) * Math.PI / 180; pos[s.id] = [cx + r * Math.cos(th), cy - r * Math.sin(th), Math.cos(th), Math.sin(th)]; });
  // The stem comes down from the loop's left side; the initial leg climbs it from the bottom.
  const sx = cx - r, sy0 = cy, top = cy + r + 45;
  ini.slice().reverse().forEach((s, i) => { pos[s.id] = [sx, top + i * 44, 1, 0]; });
  const H = ini.length ? top + (ini.length - 1) * 44 + 30 : cy + r + 40;
  const state = (id) => { const m = ms.find(x => x.step === id); return id === cur ? 'cur' : m?.status === 'held' ? 'held' : m?.status === 'skipped' ? 'skip' : id === 'execute' ? 'cyc' : 'todo'; };
  const node = (s) => {
    const [x, y, c, sn] = pos[s.id], st = state(s.id), below = !s.leg && sn < -0.5, right = s.leg || (!below && c > 0.25), left = !s.leg && !below && c < -0.25;
    const m = ms.find(z => z.step === s.id), tm = m && STEP[s.id].kind !== 'step' ? hm(Date.parse(m.at)) : '';
    const tx = left ? x - 16 : right ? x + 16 : x, ty = !left && !right ? (y < cy ? y - 16 : y + 24) : y + 4, anc = left ? 'end' : right ? 'start' : 'middle';
    return `<g class="pn ${st} ${s.id === S.sel ? 'sel' : ''} k-${s.kind}" data-step="${s.id}" tabindex="0" role="button" aria-label="${esc(s.title)}">
      <circle cx="${x}" cy="${y}" r="${s.kind === 'meeting' ? 11 : 8}"/>${st === 'held' ? `<path d="M${x - 5} ${y} l3.5 3.5 l6 -7" class="ck"/>` : ''}
      <text x="${tx}" y="${ty}" text-anchor="${anc}">${esc(s.short)}${tm ? `<tspan class="tm" dx="6">${tm}</tspan>` : ''}</text></g>`;
  };
  return `<svg viewBox="0 0 ${W} ${H + 10}" class="psvg" role="img" aria-label="Planning P">
    <circle cx="${cx}" cy="${cy}" r="${r}" class="loop"/>
    ${ini.length ? `<line x1="${sx}" y1="${sy0}" x2="${sx}" y2="${H - 20}" class="stem"/>` : ''}
    <text x="${cx}" y="${cy - 6}" text-anchor="middle" class="mid">OP ${per()?.n ?? ''}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" class="mid2">plans OP ${(per()?.n ?? 0) + 1}</text>
    ${[...ini, ...cyc].map(node).join('')}</svg>`;
}

// ── render ──────────────────────────────────────────────────────────────
function renderTop() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  const ps = S.inc ? periodsOf(S.inc) : [], cur = S.inc && currentPeriodOf(S.inc);
  if (!ps.some(p => p.id === S.pid)) S.pid = cur?.id || ps[ps.length - 1]?.id || null;
  $('#per').innerHTML = ps.map(p => `<option value="${p.id}"${p.id === S.pid ? ' selected' : ''}>During OP ${p.n} (${day(Date.parse(p.start))} ${hm(Date.parse(p.start))}–${hm(Date.parse(p.end))})${p.id === cur?.id ? ', now' : Date.parse(p.start) > Date.now() ? ', planned' : ''} → plans OP ${p.n + 1}</option>`).join('') || '<option>No periods yet</option>';
  $('#place').value = inc()?.meetingPlace || '';
  document.body.classList.toggle('exercise', !!inc()?.exercise);
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  renderTop();
  const i = inc(), p = per();
  if (!i || !p) { $('#psvg').innerHTML = ''; $('#sched').innerHTML = ''; $('#now').innerHTML = ''; $('#detail').innerHTML = '<div class="emptyhint">Start an incident in the Incident Log first. The Planning P runs on its Operational Periods.</div>'; return; }
  S.busy = true; const ms = ensureSchedule(i, p, { first: p.n === 1 }); S.busy = false;
  const cur = currentStep(ms);
  if (!S.sel || !STEP[S.sel] || (S.sel !== 'execute' && !ms.some(m => m.step === S.sel))) S.sel = cur;
  const times = timesOf(ms);
  const cs = STEP[cur], cm = ms.find(m => m.step === cur);
  $('#now').innerHTML = cur === 'execute' ? `<b>Executing the plan.</b> This cycle is done; the next one starts in OP ${p.n + 1}.`
    : `Up next: <b>${esc(cs.title)}</b>${cs.kind === 'meeting' ? ` at <b>${when(Date.parse(cm.at))}</b>${Date.parse(cm.at) < Date.now() ? ' <span class="late">late</span>' : ''}` : cs.kind === 'work' && dueOf(cur, times) ? `, due ${when(dueOf(cur, times))}` : ''}`;
  $('#psvg').innerHTML = svgP(ms, cur);
  $('#sched').innerHTML = STEPS.filter(s => ms.some(m => m.step === s.id)).map(s => {
    const m = ms.find(x => x.step === s.id), t = Date.parse(m.at);
    const short = (ms2) => `${new Date(ms2).toDateString() === new Date().toDateString() ? '' : `${new Date(ms2).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} `}${hm(ms2)}`;
    const tm = s.kind === 'meeting' ? short(t) : s.kind === 'work' ? `by ${short(dueOf(s.id, times) || t)}` : '';
    return `<li class="${m.status} ${s.id === cur ? 'cur' : ''} ${s.id === S.sel ? 'sel' : ''}" data-step="${s.id}"><span class="st">${m.status === 'held' ? '✓' : m.status === 'skipped' ? '–' : s.id === cur ? '▶' : ''}</span><span class="tt">${tm}</span><span class="nm">${esc(s.title)}</span><span class="kd">${s.kind === 'work' ? 'work' : s.kind === 'step' ? 'checklist' : ''}</span></li>`;
  }).join('');
  renderDetail();
}
function renderDetail() {
  const s = STEP[S.sel], d = $('#detail');
  if (S.sel === 'execute') { d.innerHTML = `<h2>${esc(s.title)}</h2><p class="hint">Field and EOC staff carry out the approved plan while Planning tracks progress against the objectives. The cycle begins again with the objectives meeting in the next period.</p><p><a class="btnlink" href="ops.html?incident=${encodeURIComponent(S.inc)}">Open the Incident Log</a></p>`; return; }
  const m = mtg(S.sel); if (!m) { d.innerHTML = ''; return; }
  const org = orgFor(s), times = timesOf(meetings()), np = nextPer();
  const decisions = store.list('log', x => x.meetingId === m.id && x.kind === 'decision').sort((a, b) => a.at.localeCompare(b.at));
  const done = new Set(m.done || []);
  let timeHtml = '';
  if (s.kind === 'meeting') timeHtml = `<div class="mtime"><label>When<input type="datetime-local" id="mAt" value="${localInput(Date.parse(m.at))}"></label>
      <label>Minutes<select id="mDur">${[15, 30, 45, 60, 90].map(n => `<option${(m.dur || s.dur) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Where<input id="mLoc" list="places" value="${esc(m.location || '')}" placeholder="${esc(place(null))}"></label></div>
      <p class="chair">Chaired by ${who(s.chair, org)}${s.chair !== 'Planning Section Chief' ? ` · facilitated by ${who('Planning Section Chief', org)}` : ''}</p>`;
  else if (s.kind === 'work') timeHtml = `<p class="chair">Work period${dueOf(s.id, times) ? `, done by <b>${when(dueOf(s.id, times))}</b>` : ''}. Not a meeting: the sections work on their pieces.</p>`;
  d.innerHTML = `<div class="dh"><h2>${esc(s.title)}</h2>${s.alias ? `<span class="alias">${esc(s.alias)}</span>` : ''}<span class="mst ${m.status}">${m.status === 'held' ? (s.kind === 'meeting' ? 'Held' : 'Done') : m.status === 'skipped' ? 'Skipped' : 'To do'}</span></div>
    ${timeHtml}
    ${s.attend ? `<h3>Attending${s.everyone ? ` <span class="gets">everyone coming on in OP ${per().n + 1}</span>` : ''}</h3><div class="att">${[...new Set(s.attend)].map(pos => `<span class="${holderOf(org, pos) ? '' : 'un'}">${who(pos, org)}</span>`).join('')}</div>` : ''}
    <h3>${s.kind === 'meeting' ? 'Agenda' : 'Checklist'}</h3>
    <ol class="agenda">${s.agenda.map(([t, pos], i) => `<li class="${done.has(i) ? 'done' : ''}"><label><input type="checkbox" data-ag="${i}"${done.has(i) ? ' checked' : ''}><span>${esc(t)}</span></label>${pos ? `<span class="by">${holderOf(org, pos) ? esc(holderOf(org, pos)) : esc(pos)}</span>` : ''}</li>`).join('')}</ol>
    ${s.out ? `<p class="out">Produces: ${esc(s.out)}</p>` : ''}
    ${extra(s, np)}
    <h3>Notes${s.kind === 'meeting' ? ' (minutes)' : ''}</h3><textarea id="mNotes" rows="4" placeholder="What was said, who is doing what">${esc(m.notes || '')}</textarea>
    <h3>Decisions <span class="gets">→ incident log</span></h3>
    <ul class="decs">${decisions.map(x => `<li>${esc(x.text)} <span class="by">${esc(x.from || '')} ${hm(Date.parse(x.at))}</span></li>`).join('') || '<li class="none">None recorded.</li>'}</ul>
    <div class="addline"><input id="mDec" placeholder="Record a decision, e.g. Open a second shelter at Crandall High School"><button class="small" id="bDec">Add</button></div>
    <div class="dbtns">${s.attend ? `<button class="ghost" id="bNotify" title="Send the time, place and agenda to everyone attending, through Messages">${m.notifiedAt ? 'Notify again' : 'Notify attendees'}</button>` : ''}
      ${m.status === 'scheduled' ? `<button class="primary" id="bHeld">${s.kind === 'meeting' ? 'Mark held' : 'Mark done'}</button><button class="ghost" id="bSkip">Skip</button>` : '<button class="ghost" id="bReopen">Reopen</button>'}
      <button class="ghost" id="bPrint">Print ${s.kind === 'meeting' ? 'agenda and minutes' : 'checklist'}</button></div>
    ${m.notifiedAt ? `<p class="hint">Attendees notified ${when(Date.parse(m.notifiedAt))}.</p>` : ''}`;
}
/** What each step needs to show besides its agenda. */
function extra(s, np) {
  const i = inc(), link = (href, t) => `<a class="btnlink" href="${href}">${t}</a>`, q = `?incident=${encodeURIComponent(i.id)}`;
  const setup = `<div class="xbox"><p>OP ${per().n + 1} is not set up yet. Set it up to write its objectives and name who is coming on.</p><button id="bNext">Set up OP ${per().n + 1}</button></div>`;
  if (s.id === 'objectives') {
    if (!np) return setup;
    return `<div class="xbox"><h3>Objectives for OP ${np.n} <span class="gets">→ ICS 202</span></h3>
      <ol class="objs">${(np.objectives || []).map((o, k) => `<li><span>${esc(o)}</span><button class="small" data-delobj="${k}" title="Remove">✕</button></li>`).join('') || '<li class="none">None yet. Carried-over objectives appear here to revise.</li>'}</ol>
      <div class="addline"><input id="newObj" placeholder="Add an objective: specific, measurable, with a time"><button class="small" id="addObj">Add</button></div></div>`;
  }
  if (s.id === 'tactics' || s.id === 'prepTactics' || s.id === 'prepPlanning') {
    const asg = store.list('assignments', a => a.incidentId === i.id && !['complete', 'cancelled'].includes(a.status)).length;
    const rq = store.list('requests', r => r.incidentId === i.id && !['released', 'cancelled'].includes(r.status));
    return `<div class="xbox"><p>${asg} open assignment${asg === 1 ? '' : 's'} · ${rq.length} open resource request${rq.length === 1 ? '' : 's'}${rq.filter(r => r.status === 'requested' || r.status === 'approved').length ? ` (${rq.filter(r => r.status === 'requested' || r.status === 'approved').length} not yet ordered)` : ''}</p>
      <div class="row">${link(`ops.html${q}#assign`, 'Assignments')}${link(`resources.html${q}`, 'Resource requests')}${s.id === 'prepPlanning' ? link(`ops.html${q}#org`, `Org for OP ${per().n + 1}`) : link(`resources.html${q}&new=1`, '+ Request a resource')}</div></div>`;
  }
  if (s.id === 'iap' || s.id === 'briefing' || s.id === 'planning') {
    if (!np) return setup;
    const st = formStatus(ctxFor(np));
    const iap = FORMS.filter(f => f.iap);
    return `<div class="xbox"><h3>IAP for OP ${np.n}</h3><ul class="iapl">${iap.map(f => `<li class="${st[f.id]?.state}"><b>ICS ${f.id}</b> ${esc(f.title)}<span>${esc(st[f.id]?.text || '')}</span></li>`).join('')}</ul>
      ${np.iapApprovedBy ? `<p class="ok">Approved by <b>${esc(np.iapApprovedBy)}</b> ${when(Date.parse(np.iapApprovedAt))}.</p>` : s.id === 'iap' ? '<button class="primary" id="bApprove">Approve the IAP</button>' : ''}
      <div class="row">${link(`ops.html${q}#plan`, 'Edit the plan')}${link(`ops.html${q}#forms`, 'Print the IAP')}</div></div>`;
  }
  if (s.id === 'brief201') return `<div class="xbox"><div class="row">${link(`ops.html${q}#forms`, 'Print the ICS 201')}</div></div>`;
  return '';
}
function ctxFor(p) {
  const mine = (col) => store.list(col, r => r.incidentId === S.inc);
  return buildContext({ incident: inc(), period: p, from: Date.parse(p.start), to: Date.parse(p.end), roster: mine('roster'), org: orgOf(p.id), log: mine('log'), messages: mine('messages'), requests: mine('requests'), assignments: mine('assignments'), channels: mine('channels'), reports: mine('reports'), preparer: { name: me() } });
}

// ── actions ─────────────────────────────────────────────────────────────
function needMe() { if (me()) return true; toast('Type your name in "You are" first, so this is credited to you.', true); $('#me').focus(); return false; }
function notify() {
  if (!needMe()) return;
  const s = STEP[S.sel], m = mtg(S.sel), i = inc(), np = nextPer();
  const target = s.id === 'briefing' && np ? np.id : S.pid;
  const recipients = s.everyone ? [{ k: 'group', v: 'all', inc: i.id, per: target }] : [...new Set(s.attend)].map(pos => toRecipient(pos, i.id, target)).filter(r => r.k !== 'person');
  const t = Date.parse(m.at), org = orgFor(s);
  const text = `${s.title}${s.kind === 'meeting' ? ` at ${when(t)}, ${place(m)}` : ''}${s.kind === 'meeting' ? `, ${m.dur || s.dur} minutes` : ''}. Chair: ${s.chair}${holderOf(org, s.chair) ? ` (${holderOf(org, s.chair)})` : ''}.\n\nAgenda:\n${s.agenda.map(([a, pos], k) => `${k + 1}. ${a}${pos ? ` (${holderOf(org, pos) || pos})` : ''}`).join('\n')}\n\n${s.out ? `Produces: ${s.out}. ` : ''}This cycle plans OP ${per().n + 1}.`;
  try {
    sendMessage({ recipients, subject: `${s.title}, ${hm(t)}`, text, incidentId: i.id });
    store.put('meetings', { id: m.id, notifiedAt: new Date().toISOString() });
    toast(`Sent to ${s.everyone ? 'everyone' : 'the attendees'} through Messages. It is filed as an ICS 213.`);
  } catch (err) { toast(esc(err.message), true); }
}
function setStatus(status) {
  if (!needMe()) return;
  const s = STEP[S.sel], m = mtg(S.sel);
  store.put('meetings', { id: m.id, status, ...(status === 'held' ? { heldAt: new Date().toISOString(), heldBy: me() } : {}) });
  if (status === 'held') logIt(`${s.title} ${s.kind === 'meeting' ? 'held' : 'done'} (planning OP ${per().n + 1}). ${(m.done || []).length} of ${s.agenda.length} ${s.kind === 'meeting' ? 'agenda items' : 'checklist items'} covered.${m.notes ? ` Notes: ${m.notes.slice(0, 300)}` : ''}`, { meetingId: m.id });
  if (status === 'skipped') logIt(`${s.title} skipped (planning OP ${per().n + 1}).`, { meetingId: m.id });
  if (status === 'held' || status === 'skipped') S.sel = null;
  render();
}
function printAgendas(steps) {
  const i = inc(), p = per(), times = timesOf(meetings());
  const pages = steps.map(id => {
    const s = STEP[id], m = mtg(id); if (!m) return '';
    const org = orgFor(s), decs = store.list('log', x => x.meetingId === m.id && x.kind === 'decision');
    return `<section class="page">${i.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}
      <table class="ics"><tr><th class="title" colspan="3">${esc(s.title.toUpperCase())}${s.alias ? ` (${esc(s.alias)})` : ''}</th></tr>
      <tr><td class="b">Incident: <b>${esc(i.name)}</b></td><td class="b">Held during OP ${p.n}; plans OP ${p.n + 1}</td>
      <td class="b">${s.kind === 'meeting' ? `${day(Date.parse(m.at))} ${hm(Date.parse(m.at))}, ${m.dur || s.dur} min<br>${esc(place(m))}` : s.kind === 'work' && dueOf(id, times) ? `Due ${day(dueOf(id, times))} ${hm(dueOf(id, times))}` : ''}</td></tr>
      ${s.chair ? `<tr><td class="b" colspan="3">Chair: ${esc(s.chair)} ${esc(holderOf(org, s.chair))}${s.chair !== 'Planning Section Chief' && s.kind === 'meeting' ? ` &nbsp; Facilitator: Planning Section Chief ${esc(holderOf(org, 'Planning Section Chief'))}` : ''}</td></tr>` : ''}</table>
      ${s.attend ? `<table class="ics small"><tr><th>Attending</th><th>Name</th><th style="width:12%">Present</th></tr>${[...new Set(s.attend)].map(pos => `<tr><td>${esc(pos)}</td><td>${esc(holderOf(org, pos))}</td><td>☐</td></tr>`).join('')}</table>` : ''}
      <table class="ics"><tr><th style="width:5%">#</th><th>${s.kind === 'meeting' ? 'Agenda item' : 'Task'}</th><th style="width:26%">Presents</th><th style="width:7%">Done</th></tr>
      ${s.agenda.map(([t, pos], k) => `<tr><td>${k + 1}</td><td>${esc(t)}</td><td>${esc([pos, holderOf(org, pos)].filter(Boolean).join(': '))}</td><td>${(m.done || []).includes(k) ? '☒' : '☐'}</td></tr>`).join('')}</table>
      <table class="ics"><tr><td class="b">Notes:<div class="body" style="min-height:90px">${esc(m.notes || '').replace(/\n/g, '<br>')}</div></td></tr>
      <tr><td class="b">Decisions:<div class="body">${decs.map(x => `${esc(x.text)} (${esc(x.from || '')}, ${hm(Date.parse(x.at))})`).join('<br>') || '&nbsp;'}</div></td></tr></table>
      ${s.out ? `<p class="note">Produces: ${esc(s.out)}</p>` : ''}<div class="foot"><b>Planning P</b>${i.exercise ? ' · EXERCISE' : ''} · EM Toolkit</div></section>`;
  }).join('');
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print.', true); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(i.name)} Planning P OP ${p.n}</title><style>${PRINT_CSS}</style></head><body><div class="bar"><button onclick="print()">Print / save PDF</button><span>Agendas for the planning cycle during OP ${p.n}.</span></div>${pages}</body></html>`);
  w.document.close();
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.pid = null; S.sel = null; store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#per').addEventListener('change', (e) => { S.pid = e.target.value; S.sel = null; render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value));
$('#place').addEventListener('change', (e) => { if (S.inc) store.put('incidents', { id: S.inc, meetingPlace: e.target.value.trim() }); render(); });
$('#bIcs').addEventListener('click', () => {
  const i = inc(); if (!i || !per()) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toICS(meetings(), { incName: i.name, location: place(null) })], { type: 'text/calendar' }));
  a.download = `${i.name.replace(/[^\w-]+/g, '_')}_OP${per().n}_meetings.ics`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#bAll').addEventListener('click', () => { if (per()) printAgendas(STEPS.filter(s => mtg(s.id)).map(s => s.id)); });
document.addEventListener('click', (e) => {
  const st = e.target.closest('[data-step]');
  if (st) { S.sel = st.dataset.step; render(); if (innerWidth < 900) $('#detail').scrollIntoView({ behavior: 'smooth' }); return; }
  const id = e.target.id;
  if (id === 'bNotify') notify();
  else if (id === 'bHeld') setStatus('held');
  else if (id === 'bSkip') setStatus('skipped');
  else if (id === 'bReopen') setStatus('scheduled');
  else if (id === 'bPrint') printAgendas([S.sel]);
  else if (id === 'bNext') { const p = planNext(S.inc); if (p) toast(`OP ${p.n} set up, with the plan and organization copied forward.`); render(); }
  else if (id === 'bDec') addDecision();
  else if (id === 'addObj') addObjective();
  else if (id === 'bApprove') {
    if (!needMe()) return;
    const np = nextPer(); store.put('periods', { id: np.id, iapApprovedBy: me(), iapApprovedAt: new Date().toISOString() });
    store.put('log', { incidentId: S.inc, kind: 'decision', text: `Incident action plan for OP ${np.n} approved.`, at: new Date().toISOString(), from: me(), fromPosition: positionOf(me(), S.inc), meetingId: mtg('iap')?.id, exercise: !!inc().exercise });
    toast(`IAP for OP ${np.n} approved.`); render();
  } else if (e.target.dataset.delobj != null) {
    const np = nextPer(), o = [...(np.objectives || [])]; o.splice(+e.target.dataset.delobj, 1); store.put('periods', { id: np.id, objectives: o }); renderDetail();
  }
});
function addDecision() {
  const t = $('#mDec').value.trim(); if (!t || !needMe()) return;
  store.put('log', { incidentId: S.inc, kind: 'decision', text: t, at: new Date().toISOString(), from: me(), fromPosition: positionOf(me(), S.inc), meetingId: mtg(S.sel).id, exercise: !!inc().exercise });
  renderDetail(); $('#mDec').focus();
}
function addObjective() {
  const t = $('#newObj').value.trim(); if (!t) return;
  const np = nextPer(); store.put('periods', { id: np.id, objectives: [...(np.objectives || []), t] }); renderDetail(); $('#newObj').focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'mDec') { e.preventDefault(); addDecision(); }
  if (e.key === 'Enter' && e.target.id === 'newObj') { e.preventDefault(); addObjective(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('g[data-step]')) { e.preventDefault(); S.sel = e.target.closest('g[data-step]').dataset.step; render(); }
});
document.addEventListener('change', (e) => {
  const m = S.sel && mtg(S.sel); if (!m) return;
  if (e.target.dataset.ag != null) { const k = +e.target.dataset.ag, d = new Set(m.done || []); e.target.checked ? d.add(k) : d.delete(k); store.put('meetings', { id: m.id, done: [...d] }); e.target.closest('li').classList.toggle('done', e.target.checked); }
  else if (e.target.id === 'mAt') { const t = Date.parse(e.target.value); if (isFinite(t)) { store.put('meetings', { id: m.id, at: new Date(t).toISOString(), auto: false }); render(); } }
  else if (e.target.id === 'mDur') store.put('meetings', { id: m.id, dur: +e.target.value });
  else if (e.target.id === 'mLoc') store.put('meetings', { id: m.id, location: e.target.value.trim() });
});
let nt;
document.addEventListener('input', (e) => { if (e.target.id === 'mNotes') { const m = mtg(S.sel), v = e.target.value; clearTimeout(nt); nt = setTimeout(() => store.put('meetings', { id: m.id, notes: v }), 400); } });
const busy = () => document.activeElement?.closest('#detail') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
for (const c of ['incidents', 'periods', 'org', 'meetings', 'log', 'assignments', 'requests']) store.on(c, () => { if (!busy() && !S.busy) render(); });
setInterval(() => { if (!busy()) render(); }, 60000);

// Boot: ?incident=<id>, else the last incident used.
S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
$('#me').value = me();
render();
