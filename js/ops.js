// Incident Log: a running log of updates, actions, decisions, messages and
// radio traffic, plus check-in, the period plan and radio channels. ICS forms
// are produced from this record (see icsforms.js); nobody fills a form in.
import { mountShell, openActivity } from './shell.js';
import { sendMessage } from './messaging.js';
import * as store from './store.js';
import { esc } from './store.js';
import { agency, firstPeriodEnd } from './agency.js';
import { profile } from './shell.js';
import { loadFacilities } from './facilities.js';
import { INCIDENT_TYPES, typeOf, tOf, SOURCE } from './fieldlib.js';
import { ORG, ESF, ORIGINS, seatOf, SECTION_OF } from './eoc.js';
import { carryOf, copyOrg as copyOrgP, planNext, periodLen, retime, lineUp } from './periods.js';
import { phoneInput, readPhone, fmtPhone } from './phone.js';
import { TX_COUNTIES, US_STATES, RESOURCE_TYPES, CHECKIN_PLACES, datalist, used, knownAgencies } from './lists.js';
// An old free-text contact that is really a phone number moves into the phone field.
const looksPhone = (s) => /^[\d\s().+-]{7,}$/.test((s || '').trim());
import { FORMS, POSITIONS, buildContext, formStatus, packet, activityPeople, autoSituation, atOf, KINDS, ACT_MODES } from './icsforms.js';
import { richHTML } from './richtext.js';
import { typingState, typingHTML, bindTyping, typingRecord } from './checkin.js';
import { RESULT, typingLine } from './typing.js';
import { PLACES, areasOf, statusOf, RSTATUS } from './staginglib.js';
import { workflowHTML, workflowFor as workflowFor_, playbookOf, TOOLS, toolHref, esfLabel } from './esf.js';
import { hm, day, localInput, zoneAbbr, full as fullT, when as whenT } from './when.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const H = 3600000;
const S = { orgPid: null, editAsg: null, asgPre: null, incId: null, inc: null, kind: 'update', editId: null, replyTo: null, planPid: null, range: 'cur', personKind: 'person', editPerson: null };

// ── helpers ──────────────────────────────────────────────────────────────
function toast(msg, err = false) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', err); t.classList.remove('hidden');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4000);
}
const pad2 = (n) => String(n).padStart(2, '0');
const dayLabel = day;
const fmtRange = (a, b) => `${dayLabel(a)} ${hm(a)} – ${new Date(a).toDateString() === new Date(b).toDateString() ? '' : `${dayLabel(b)} `}${hm(b)} ${zoneAbbr(b)}`;
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase() && !!(a || '').trim();
function colorFor(name) { let h = 0; for (const c of name || '?') h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 62%)`; }
const initials = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
const mine = (col) => store.list(col, r => r.incidentId === S.incId);

// ── who is typing (not a login) ──────────────────────────────────────────
function me() { return $('#me').value.trim(); }
function meRecord() { return mine('roster').find(p => p.kind !== 'resource' && same(p.name, me()) && !p.checkOut) || mine('roster').find(p => same(p.name, me())); }
function setMe(name) { $('#me').value = name; store.saveSettings({ operator: name }); renderPeople(); renderComposerHint(); }

// ── incidents and periods ───────────────────────────────────────────────
function incidents() { return store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.createdAt.localeCompare(a.createdAt)); }
function periods() { return mine('periods').sort((a, b) => a.n - b.n); }
function ensurePeriods() {
  if (!S.incId || periods().length) return;
  const start = Date.parse(S.inc.startedAt || S.inc.createdAt) || Date.now();
  store.put('periods', { incidentId: S.incId, n: 1, start: new Date(start).toISOString(), end: new Date(firstPeriodEnd(start)).toISOString(), objectives: [] });
}
const pStart = (p) => Date.parse(p.start), pEnd = (p) => Date.parse(p.end);
function periodAt(t) { return periods().find(p => t >= pStart(p) && t < pEnd(p)) || null; }
function currentPeriod() { const ps = periods(); return periodAt(Date.now()) || ps[ps.length - 1] || null; }
function copyOrg(fromPid, toPid) { copyOrgP(S.incId, fromPid, toPid, S.inc?.exercise); }
/** Set up the next period ahead of time, starting when this one ends, so people can be assigned and messaged before it begins. */
function planNextPeriod() {
  const p = planNext(S.incId); if (!p) return;
  S.orgPid = p.id; S.planPid = p.id;
  toast(`Operational Period ${p.n} planned, starting ${fullT(pStart(p))}. The organization was copied from OP ${p.n - 1}: change who is coming on.`);
  renderAll();
}
function startNextPeriod() {
  const ps = periods(), cur = currentPeriod(), now = Date.now();
  const next = cur && ps.find(p => p.n === cur.n + 1);
  const len = periodLen(S.incId);
  if (next) {
    // Already planned: bring it forward to now. Its organization stays as planned.
    if (pEnd(cur) > now) store.put('periods', { id: cur.id, end: new Date(now).toISOString() });
    if (pStart(next) > now) store.put('periods', { id: next.id, start: new Date(now).toISOString(), end: new Date(Math.max(pEnd(next), now + H)).toISOString() });
    S.planPid = next.id; S.orgPid = next.id; S.range = 'cur';
    toast(`Operational Period ${next.n} started, with the organization and plan as planned.`);
    renderAll(); return;
  }
  const last = ps[ps.length - 1];
  const start = last ? Math.min(pEnd(last), Math.max(pStart(last) + 1000, now)) : now;
  if (last && start < pEnd(last)) store.put('periods', { id: last.id, end: new Date(start).toISOString() });
  const p = store.put('periods', { incidentId: S.incId, n: (last?.n || 0) + 1, start: new Date(start).toISOString(), end: new Date(start + len).toISOString(), ...carryOf(last) });
  if (last) copyOrg(last.id, p.id);
  S.planPid = p.id; S.orgPid = p.id; S.range = 'cur';
  toast(`Operational Period ${p.n} started. Objectives, safety message and the EOC organization carried over: review them on the Plan and Org tabs.`);
  renderAll();
}
function selectIncident(id) {
  S.inc = store.get('incidents', id); S.incId = S.inc?.id || null;
  store.saveSettings({ lastIncident: S.incId });
  document.body.classList.toggle('exercise', !!S.inc?.exercise);
  $('#exBanner').classList.toggle('hidden', !S.inc?.exercise);
  const u = new URL(location.href); if (S.incId) u.searchParams.set('incident', S.incId); history.replaceState(null, '', u);
  $('#lnkField').href = S.incId ? `field.html?incident=${encodeURIComponent(S.incId)}` : 'field.html';
  ensurePeriods();
  S.planPid = currentPeriod()?.id || null; S.range = 'cur';
  cancelCompose();
  renderAll(true);
}
function renderIncSel() {
  $('#incSel').innerHTML = incidents().map(i => `<option value="${i.id}">${i.exercise ? '[EX] ' : ''}${esc(i.name)}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('');
  $('#incSel').value = S.incId || '';
}
function openIncModal(isNew) {
  let dl = document.getElementById('incLists');
  if (!dl) { dl = document.createElement('div'); dl.id = 'incLists'; dl.hidden = true; document.body.append(dl); }
  dl.innerHTML = datalist('txCounties', TX_COUNTIES) + datalist('usStates', US_STATES) + datalist('cityList', used('incidents', 'city', [agency().city].filter(Boolean)));
  const ag = agency();
  const i = isNew ? { name: '', type: 'Severe weather', status: 'active', startedAt: new Date().toISOString(), city: ag.city, county: ag.county, state: ag.state, exercise: S.newExercise } : S.inc;
  $('#incTitle').textContent = isNew ? 'New incident' : 'Incident';
  $('#inc_type').innerHTML = INCIDENT_TYPES.map(t => `<option>${t}</option>`).join('');
  $('#inc_name').value = i.name || ''; $('#inc_number').value = i.number || ''; $('#inc_type').value = i.type || 'Other';
  $('#inc_city').value = i.city || ''; $('#inc_county').value = i.county || ''; $('#inc_state').value = i.state || '';
  $('#inc_start').value = localInput(Date.parse(i.startedAt || i.createdAt) || Date.now()); $('#inc_status').value = i.status === 'closed' ? 'closed' : i.phase === 'recovery' ? 'recovery' : 'response'; $('#inc_ex').checked = !!i.exercise;
  $('#incModal').dataset.mode = isNew ? 'new' : 'edit';
  incFlowHint();
  $('#incModal').classList.remove('hidden'); setTimeout(() => $('#inc_name').focus(), 30);
}
/** In the incident form: what the type's first step is, and a button to go straight to it. */
function incFlowHint() {
  const isNew = $('#incModal').dataset.mode === 'new', pb = playbookOf($('#inc_type').value);
  const first = pb.steps[0] && workflowStep(pb.steps[0]);
  $('#inc_flow').innerHTML = `Lead: ${pb.lead.map(n => esc(esfLabel(n))).join(', ')}.${first ? ` First step: <b>${esc(first.title)}</b> in ${esc(TOOLS[first.tool]?.label || '')}.` : ''}`;
  const go = $('#inc_go'), show = isNew && first && first.tool !== 'ops' && first.tool !== 'assign';
  go.classList.toggle('hidden', !show);
  if (show) go.textContent = `Create and open ${TOOLS[first.tool].label} →`;
}
const workflowStep = (id) => { const w = workflowFor_({ id: '_', type: $('#inc_type').value }); return w?.steps.find(s => s.id === id); };
function saveIncident(go) {
  const isNew = $('#incModal').dataset.mode === 'new';
  const st = Date.parse($('#inc_start').value);
  const rec = { ...(isNew ? { nextSeq: 1, nextMsg: 1 } : { id: S.incId }), name: $('#inc_name').value.trim() || `Incident ${new Date().toLocaleDateString()}`,
    number: $('#inc_number').value.trim(), type: $('#inc_type').value, city: $('#inc_city').value.trim(), county: $('#inc_county').value.trim(), state: $('#inc_state').value.trim().toUpperCase(),
    startedAt: new Date(isFinite(st) ? st : Date.now()).toISOString(), status: $('#inc_status').value === 'closed' ? 'closed' : 'active', phase: $('#inc_status').value === 'closed' ? (S.inc?.phase || 'recovery') : $('#inc_status').value, exercise: $('#inc_ex').checked };
  const saved = store.put('incidents', rec);
  if (!isNew) for (const col of ['log', 'reports', 'messages', 'roster', 'assignments', 'requests', 'org', 'areas']) { const rs = store.list(col, r => r.incidentId === saved.id && !!r.exercise !== saved.exercise); if (rs.length) store.putMany(col, rs.map(r => ({ id: r.id, exercise: saved.exercise }))); }
  $('#incModal').classList.add('hidden');
  renderIncSel(); selectIncident(saved.id);
  if (go === true && isNew) { const w = workflowFor_(saved); const t = w?.steps[0]; if (t) location.href = toolHref(t.tool, saved.id); }
}
function openOpModal() {
  const ps = periods(), cur = currentPeriod();
  $('#opList').innerHTML = ps.map(p => `<div class="opr ${p.id === cur?.id ? 'cur' : ''}" data-p="${p.id}"><b>${p.id === cur?.id ? '▶ ' : ''}Operational Period ${p.n}</b>
    <label>Starts<input type="datetime-local" step="60" data-ps value="${localInput(pStart(p))}"></label><label>Ends<input type="datetime-local" step="60" data-pe value="${localInput(pEnd(p))}"></label>
    <span class="oplen">${(m => m < 60 ? `${m} min` : `${+(m / 60).toFixed(1)} h`)(Math.round((pEnd(p) - pStart(p)) / 6e4))}${pStart(p) > Date.now() ? ' · planned' : ''}</span></div>`).join('');
  $('#opCurN').textContent = cur ? `Operational Period ${cur.n}` : 'this period';
  $('#op_hours').value = Math.round(periodLen(S.incId) / H);
  if (!$('#opModal').classList.contains('hidden')) return;
  $('#op_change').value = cur ? localInput(pEnd(cur)) : '';
  $('#opModal').classList.remove('hidden');
}
/** Next time the clock reads h:00 after this period starts (at least an hour in). */
function nextClock(h) {
  const cur = currentPeriod(); if (!cur) return null;
  const d = new Date(pStart(cur) + H); d.setMinutes(0, 0, 0);
  while (d.getHours() !== h) d.setTime(d.getTime() + H);
  return d.getTime();
}
function nextMsgNo() {
  const inc = store.get('incidents', S.incId);
  const maxSeen = mine('log').reduce((m, x) => Math.max(m, x.msgNo || 0), 0);
  const n = Math.max(inc?.nextMsg || 1, maxSeen + 1);
  S.inc = store.put('incidents', { id: S.incId, nextMsg: n + 1 });
  return n;
}

// ── the feed ─────────────────────────────────────────────────────────────
function feedItems() {
  const q = $('#fq').value.trim().toLowerCase(), onlyKey = $('#onlyKey').checked;
  const items = [];
  for (const x of mine('log')) items.push({ t: atOf(x), kind: 'log', x });
  for (const p of mine('roster')) {
    if (onlyKey || !p.checkIn) continue;   // en route (ordered, not arrived): the log has the order line
    items.push({ t: Date.parse(p.checkIn), kind: 'sys', p, icon: '⇥', text: `${p.name} checked in${p.kind === 'resource' ? `${p.type ? ` (${p.type})` : ''}${p.leader ? `, leader ${p.leader}` : ''}` : p.position ? ` as ${p.position}` : ''}${p.checkInLocation ? ` at ${p.checkInLocation}` : ''}${p.kind === 'resource' && p.place ? `, sent to ${p.placeName || PLACES[p.place]?.label.toLowerCase() || p.place}` : ''}${p.typing ? `. Typing check: ${typingLine(p)}` : ''}` });
    if (p.checkOut) items.push({ t: Date.parse(p.checkOut), kind: 'sys', p, icon: '⇤', text: `${p.name} checked out` });
  }
  if ($('#showReports').checked && !onlyKey) for (const r of mine('reports')) items.push({ t: tOf(r), kind: 'rep', r });
  if (!onlyKey) for (const m of mine('messages')) items.push({ t: atOf(m), kind: 'dm', m });
  const txt = (i) => i.kind === 'dm' ? `${i.m.text} ${i.m.from} ${(i.m.to || []).join(' ')} ${i.m.subject}` : i.kind === 'log' ? `${i.x.text} ${i.x.from} ${i.x.to} ${i.x.subject} ${i.x.reply}` : i.kind === 'rep' ? `${typeOf(i.r.type).label} ${i.r.location} ${i.r.narrative} #${i.r.seq}` : i.text;
  const per = logPer();
  return items.filter(i => (!onlyKey || (i.kind === 'log' && (i.x.key || i.x.kind === 'decision'))) && (!q || txt(i).toLowerCase().includes(q)) && (!per || periodAt(i.t)?.id === per))
    .map(i => ({ ...i, sec: sectionOfItem(i) })).sort((a, b) => a.t - b.t);
}

// ── log views: by Operational Period, and by section ─────────────────────
const SECS = [
  ['cmd', 'Command', '#ff9f1c'], ['ops', 'Operations', '#ff4d6d'], ['plans', 'Planning', '#4cc9f0'], ['log', 'Logistics', '#ffd166'],
  ['fin', 'Finance/Admin', '#78dca0'], ['intel', 'Intelligence/Investigations', '#b892ff'], ['field', 'Field reports', '#8aa0b4'], ['other', 'Unassigned', '#6c7a89'],
];
const SEC_OF_GROUP = { policy: 'cmd', mgmt: 'cmd', command: 'cmd', reps: 'cmd', field: 'ops', ops: 'ops', plans: 'plans', log: 'log', fin: 'fin', intel: 'intel' };
const logView = () => ({ view: 'list', per: 'all', hide: [], ...(store.settings().opsLog || {}) });
const saveLogView = (v) => store.saveSettings({ opsLog: { ...logView(), ...v } });
function logPer() { const v = logView().per; if (v === 'all') return null; if (v === 'cur') return currentPeriod()?.id || null; return periods().some(p => p.id === v) ? v : null; }
/** Which section someone was working in at a time: their seat on that period's org chart, else their check-in position. */
function sectionOfPerson(name, pos, t) {
  if (pos && SECTION_OF[pos]) return SEC_OF_GROUP[SECTION_OF[pos]];
  const p = periodAt(t) || currentPeriod();
  const o = p && store.list('org', o => o.incidentId === S.incId && o.periodId === p.id && same(o.name, name))[0];
  const g = o && (o.section || SECTION_OF[o.position]);
  if (g) return SEC_OF_GROUP[g];
  const r = mine('roster').find(r => r.kind !== 'resource' && same(r.name, name));
  return r?.position && SECTION_OF[r.position] ? SEC_OF_GROUP[SECTION_OF[r.position]] : 'other';
}
function sectionOfItem(i) {
  if (i.kind === 'rep') return 'field';
  if (i.kind === 'dm') return sectionOfPerson(i.m.from, i.m.fromPosition, i.t);
  if (i.kind === 'sys') return i.p?.kind === 'resource' ? 'plans' : sectionOfPerson(i.p?.name, i.p?.position, i.t);
  const x = i.x;
  if (x.requestId) return 'log';
  if (x.assignmentId) return 'ops';
  if (x.meetingId) return 'plans';
  return sectionOfPerson(x.from, x.fromPosition, i.t);
}
function renderLogTools(items) {
  const v = logView(), sel = $('#fPer'), ps = periods(), cur = currentPeriod();
  sel.innerHTML = `<option value="all">All Operational Periods</option><option value="cur">Current Operational Period${cur ? ` (OP ${cur.n})` : ''}</option>${ps.map(p => `<option value="${p.id}">Operational Period ${p.n} · ${fmtRange(pStart(p), pEnd(p))}</option>`).join('')}`;
  sel.value = [...sel.options].some(o => o.value === v.per) ? v.per : 'all';
  $$('#fView [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v.view));
  const n = (k) => items.filter(i => i.sec === k).length;
  $('#fSecs').innerHTML = SECS.map(([k, l, c]) => `<button data-sec="${k}" class="${v.hide.includes(k) ? '' : 'on'}" style="--sc:${c}" title="Show or hide ${l}">${l}<i>${n(k)}</i></button>`).join('')
    + (v.hide.length ? '<button class="all" data-sec="*">Show all</button>' : '');
}

function itemHTML(i) {
  if (i.kind === 'sys') return `<div class="ent sys"><div class="av">${i.icon}</div><div class="eh"><span class="tm">${hm(i.t)}</span><span>${esc(i.text)}</span></div></div>`;
  if (i.kind === 'rep') {
    const r = i.r, t = typeOf(r.type);
    return `<div class="ent sys rep"><div class="av">${t.icon}</div><div class="eh"><span class="tm">${hm(i.t)}</span><b>Field report #${r.seq}</b><span class="pos">${esc(SOURCE[r.source]?.label || '')}${r.sourceDetail ? ` ${esc(r.sourceDetail)}` : ''}${r.enteredBy ? ` · entered by ${esc(r.enteredBy)}` : ''}</span></div>
      <div class="eb"><a href="field.html?incident=${encodeURIComponent(S.incId)}">${esc(t.label)}${r.location ? ` · ${esc(r.location)}` : ''}</a>${r.narrative ? ` · ${esc(r.narrative)}` : ''}${r.status === 'confirmed' ? ' · confirmed' : ''}</div></div>`;
  }
  if (i.kind === 'dm') {
    const m = i.m;
    return `<div class="ent dm"><div class="av" style="background:${colorFor(m.from)}">${initials(m.from)}</div>
      <div class="eh"><b>${esc(m.from)}</b>${m.fromPosition ? `<span class="pos">${esc(m.fromPosition)}</span>` : ''} <span class="to">→ ${esc((m.to || []).join(', '))}</span><span class="tm">${hm(i.t)}</span><span class="kb message">Message</span>${m.subject ? `<span class="pos"><b>${esc(m.subject)}</b>${m.msgNo ? ` · #${m.msgNo}` : ''}</span>` : ''}</div>
      <div class="eb">${esc(m.text)}</div>
      <div class="acts" style="display:flex"><a class="btnlink2" href="messages.html#t=${encodeURIComponent(m.threadId || m.id)}">Open conversation</a></div></div>`;
  }
  return entryHTML(i.x);
}
function renderFeed(scroll) {
  const f = $('#feed');
  const atBottom = f.scrollHeight - f.scrollTop - f.clientHeight < 80;
  if (!S.incId) { f.innerHTML = `<div class="emptyhint">${incidents().length ? 'Pick an incident above, or start a new one.' : 'No incident is open. The log starts when an incident does.'}<div style="margin-top:10px"><button class="primary" data-startinc>Start an incident</button></div></div>`; return; }
  const all = feedItems(), v = logView();
  renderLogTools(all);
  const items = all.filter(i => !v.hide.includes(i.sec));
  f.classList.toggle('cols', v.view === 'cols');
  if (v.view === 'cols') {
    // One column per section shown; each keeps its own scroll, newest at the bottom.
    const keepTop = new Map($$('.scol', f).map(c => [c.dataset.sec, c.querySelector('.scb').scrollTop]));
    f.innerHTML = SECS.filter(([k]) => !v.hide.includes(k)).map(([k, l, c]) => {
      const list = items.filter(i => i.sec === k);
      let html = '', lastDay = '';
      for (const i of list) { const d = new Date(i.t).toDateString(); if (d !== lastDay) { lastDay = d; html += `<div class="dayhead">${dayLabel(i.t)} <small>${zoneAbbr(i.t)}</small></div>`; } html += itemHTML(i); }
      return `<section class="scol" data-sec="${k}" style="--sc:${c}"><h4>${esc(l)}<span>${list.length}</span><button data-hidesec="${k}" title="Hide this column">✕</button></h4><div class="scb">${html || '<div class="empty">Nothing yet</div>'}</div></section>`;
    }).join('') || '<div class="emptyhint">Every section is hidden. Pick one above, or Show all.</div>';
    for (const c of $$('.scol', f)) { const b = c.querySelector('.scb'); b.scrollTop = keepTop.has(c.dataset.sec) && !scroll ? keepTop.get(c.dataset.sec) : b.scrollHeight; }
    return;
  }
  if (!items.length) {
    f.innerHTML = all.length || logPer() ? '<div class="emptyhint">Nothing matches the filters above.</div>' : `<div class="emptyhint"><b>Just start typing below.</b><br>Post what is happening, what you did and what you decided. Message someone with @name. Check people in on the People tab.<br><br>Every entry is filed under the right Operational Period and person, and the ICS forms (201, 202, 203, 205, 205A, 206, 208, 209, 211, 213, 214, 309) are ready on the ICS forms tab.</div>`;
    return;
  }
  let html = '', lastP = undefined, lastDay = '';
  for (const i of items) {
    const p = periodAt(i.t);
    if (p?.id !== lastP) { lastP = p?.id; html += `<div class="phead">${p ? `Operational Period ${p.n} · ${fmtRange(pStart(p), pEnd(p))}` : 'Outside any Operational Period'}</div>`; lastDay = ''; }
    const day = new Date(i.t).toDateString();
    if (day !== lastDay) { lastDay = day; html += `<div class="dayhead">${dayLabel(i.t)} <small>${zoneAbbr(i.t)}</small></div>`; }
    html += itemHTML(i);
  }
  f.innerHTML = html;
  if (scroll || atBottom) f.scrollTop = f.scrollHeight;
}
function entryHTML(x) {
  const k = x.kind, comm = k === 'message' || k === 'radio';
  const to = comm && (x.to || x.toCall) ? ` <span class="to">→ ${esc(x.to || x.toCall)}</span>` : '';
  const meta = [x.subject && `<b>${esc(x.subject)}</b>`, x.via && k === 'message' ? `via ${esc(x.via)}` : '', k === 'radio' && x.channel ? `on ${esc(x.channel)}` : '', x.msgNo ? `#${x.msgNo}` : ''].filter(Boolean).join(' · ');
  const edited = x.editedAt ? `<span class="edited">edited ${hm(Date.parse(x.editedAt))}</span>` : '';
  const replies = mine('log').filter(r => r.replyTo === x.id && !r.deletedAt);
  return `<div class="ent ${x.struck ? 'struck' : ''}" data-id="${x.id}">
    <div class="av" style="background:${colorFor(x.from)}">${initials(x.from)}</div>
    <div class="eh"><b>${esc(x.from || 'Unknown')}</b>${x.fromPosition ? `<span class="pos">${esc(x.fromPosition)}</span>` : ''}${k === 'radio' && x.fromCall ? `<span class="pos">${esc(x.fromCall)}</span>` : ''}${to}
      <span class="tm">${hm(atOf(x))}</span>${k !== 'update' ? `<span class="kb ${k}">${k === 'activity' ? ACT_MODES[x.mode] || 'Activity' : KINDS[k]?.label || k}</span>` : ''}${k === 'activity' && x.with ? `<span class="pos">with ${esc(x.with)}</span>` : ''}${x.key ? `<span class="star" title="Key event">★</span><a class="pos" href="sitrep.html?incident=${encodeURIComponent(x.incidentId)}" title="Significant event approval">${x.sigStatus === 'approved' ? 'approved' : x.sigStatus === 'returned' ? 'returned' : 'awaiting approval'}</a>` : ''}${meta ? `<span class="pos">${meta}</span>` : ''}${edited}</div>
    <div class="eb">${x.html ? `<div class="rich">${richHTML(x)}</div>` : esc(x.text)}${x.struck ? `  [struck${x.strikeReason ? `: ${esc(x.strikeReason)}` : ''}]` : ''}</div>
    ${x.reply && !replies.length ? `<div class="reply"><b>${esc(x.replyBy || '')}</b> replied: ${esc(x.reply)}</div>` : ''}
    <div class="acts">${comm ? '<button data-a="reply">Reply</button>' : ''}<button data-a="key">${x.key ? '☆ Unmark' : '★ Key'}</button><button data-a="edit">Edit</button><button data-a="strike">${x.struck ? 'Unstrike' : 'Strike'}</button></div>
  </div>`;
}

// ── composer ─────────────────────────────────────────────────────────────
function setKind(k) {
  S.kind = k;
  $$('.kinds [data-kind]').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
  const c = $('#composer'); c.classList.remove('k-update', 'k-action', 'k-decision', 'k-message', 'k-radio'); c.classList.add(`k-${k}`);
  $('#cText').placeholder = {
    update: "What's happening? (Enter posts, Shift+Enter for a new line. Start with @name to send a message.)",
    action: 'What was done? e.g. Requested two ambulances from Kaufman EMS to staging.',
    decision: 'What was decided, and why? e.g. Open the high school as a shelter: middle school has no power.',
    message: 'Record a message sent some other way (paper, phone, in person). It is filed as an ICS 213. To send one, start with @name or use Messages.',
    radio: 'What was said on the radio. Logged on the ICS 309 communications log.',
  }[k];
  if (k === 'radio' && !$('#cFromCall').value) $('#cFromCall').value = meRecord()?.callSign || '';
  renderComposerHint();
}
function renderComposerHint() {
  const who = me(), rec = meRecord();
  const tAt = $('#cAt').value ? `at ${$('#cAt').value.replace('T', ' ')} ${zoneAbbr(Date.parse($('#cAt').value))} (late entry)` : 'at the current time';
  $('#cHint').innerHTML = S.replyTo ? `Replying to message #${esc(S.replyTo.msgNo || '')} from ${esc(S.replyTo.from)} · <a href="#" id="cancelReply">cancel</a>`
    : S.editId ? 'Editing an entry. The log will show it was edited. <a href="#" id="cancelEdit">Cancel</a>'
      : who ? `Posting as <b>${esc(who)}</b>${rec?.position ? `, ${esc(rec.position)}` : ''} ${tAt}.` : 'Type your name in "You are" so entries go on your ICS 214 activity log.';
}
function parseAt(text) {
  // "@Name: text" or "@Name text": match a roster name first, else up to ":" or ",".
  const m = text.match(/^@(\S[^\n]*)/); if (!m) return null;
  const rest = m[1];
  const names = mine('roster').map(p => p.name).sort((a, b) => b.length - a.length);
  const hit = names.find(n => rest.toLowerCase().startsWith(n.toLowerCase()));
  if (hit) return { to: hit, text: rest.slice(hit.length).replace(/^[\s:,-]+/, '') };
  const c = rest.match(/^([^:,]{1,40})[:,]\s*([\s\S]*)$/);
  if (c) return { to: c[1].trim(), text: c[2] };
  const w = rest.match(/^(\S+)\s+([\s\S]*)$/);
  return w ? { to: w[1], text: w[2] } : null;
}
function post(e) {
  e?.preventDefault();
  if (!S.incId) { openIncModal(true); return; }
  let text = $('#cText').value.trim();
  if (!text) { $('#cText').focus(); return; }
  if (!me()) { toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return; }
  let kind = S.kind, to = $('#cTo').value.trim();
  const at = $('#cAt').value ? Date.parse($('#cAt').value) : Date.now();
  if (!S.editId) {
    const pa = parseAt(text);
    if (pa && kind !== 'message' && kind !== 'radio' && !S.replyTo) {
      try {
        sendMessage({ from: me(), to: [pa.to], text: pa.text || text, incidentId: S.incId, subject: $('#cSubject').value.trim() });
        toast(`Sent to ${esc(pa.to)}. It shows in their Messages and is filed as an ICS 213. <a href="messages.html">Messages</a>`);
      } catch (err) { toast(esc(err.message), true); return; }
      cancelCompose(true); renderFeed(true); renderForms(); return;
    }
    if (pa) { to = pa.to; text = pa.text || text; }
  }
  const rec = meRecord();
  const base = { incidentId: S.incId, kind, text, at: new Date(at).toISOString(), key: $('#cKey').checked, exercise: !!S.inc?.exercise };
  if (kind === 'message' || kind === 'radio') Object.assign(base, { to: kind === 'radio' ? ($('#cToCall').value.trim() || to) : to, subject: $('#cSubject').value.trim(),
    via: kind === 'radio' ? 'radio' : $('#cVia').value, channel: kind === 'radio' ? $('#cChan').value.trim() : '', fromCall: kind === 'radio' ? $('#cFromCall').value.trim() || rec?.callSign || '' : '',
    toCall: kind === 'radio' ? $('#cToCall').value.trim() : '' });
  if (S.editId) {
    store.put('log', { id: S.editId, ...base, editedAt: new Date().toISOString() });
    toast('Entry updated.');
  } else {
    Object.assign(base, { from: me(), fromPosition: rec?.position || '' });
    if (kind === 'message' || kind === 'radio') base.msgNo = nextMsgNo();
    if (S.replyTo) {
      base.replyTo = S.replyTo.id;
      if (!base.to) base.to = S.replyTo.from;
      if (!base.subject && S.replyTo.subject) base.subject = `Re: ${S.replyTo.subject}`;
      store.put('log', { id: S.replyTo.id, reply: text, replyBy: me(), replyPosition: rec?.position || '', replyAt: base.at });
    }
    store.put('log', base);
  }
  cancelCompose(true);
  renderFeed(true); renderForms();
}
function cancelCompose(keepKind) {
  S.editId = null; S.replyTo = null;
  for (const id of ['#cText', '#cTo', '#cSubject', '#cAt', '#cToCall']) $(id).value = '';
  $('#cKey').checked = false; $('#cVia').value = '';
  if (!keepKind || S.kind === 'decision' || S.kind === 'action') setKind('update'); else setKind(S.kind);
}
function entryAction(id, a) {
  const x = store.get('log', id); if (!x) return;
  if (a === 'key') { store.put('log', { id, key: !x.key }); renderFeed(); renderForms(); }
  else if (a === 'strike') {
    if (x.struck) store.put('log', { id, struck: false, strikeReason: '' });
    else { const why = prompt('Strike this entry? It stays in the record, crossed out (the paper-log practice). Reason (optional):', ''); if (why === null) return; store.put('log', { id, struck: true, strikeReason: why.trim(), struckBy: me() }); }
    renderFeed(); renderForms();
  } else if (a === 'edit' && x.kind === 'activity') {
    openActivity({ module: 'ops', edit: id });
  } else if (a === 'edit') {
    S.editId = id; S.replyTo = null; setKind(x.kind);
    $('#cText').value = x.text; $('#cTo').value = x.to || ''; $('#cSubject').value = x.subject || ''; $('#cVia').value = x.via && x.kind === 'message' ? x.via : '';
    $('#cChan').value = x.channel || ''; $('#cFromCall').value = x.fromCall || ''; $('#cToCall').value = x.toCall || ''; $('#cKey').checked = !!x.key; $('#cAt').value = localInput(atOf(x));
    renderComposerHint(); setMob('feed'); $('#cText').focus();
  } else if (a === 'reply') {
    S.replyTo = x; S.editId = null; setKind(x.kind === 'radio' ? 'radio' : 'message');
    $('#cTo').value = x.from || ''; if (x.kind === 'radio') { $('#cToCall').value = x.fromCall || x.from || ''; $('#cChan').value = x.channel || ''; }
    $('#cSubject').value = x.subject ? `Re: ${x.subject.replace(/^Re:\s*/i, '')}` : '';
    renderComposerHint(); setMob('feed'); $('#cText').focus();
  }
}

// ── people (check-in) ────────────────────────────────────────────────────
function renderPeople() {
  const key = S.editPerson || 'new';
  if (S.typFor !== key) { const e0 = S.editPerson ? store.get('roster', S.editPerson) : null; S.typ = typingState(e0?.typing, e0?.personnel || ''); S.typFor = key; }
  const ppl = mine('roster').sort((a, b) => (!!a.checkOut - !!b.checkOut) || (Date.parse(a.checkIn) || 9e15) - (Date.parse(b.checkIn) || 9e15));
  const isRes = S.personKind === 'resource', ed = S.editPerson ? store.get('roster', S.editPerson) : null;
  const v = (k) => esc(ed?.[k] ?? '');
  const posOpts = Object.entries(POSITIONS).map(([g, ps]) => `<optgroup label="${g}">${ps.map(p => `<option${ed?.position === p ? ' selected' : ''}>${p}</option>`).join('')}</optgroup>`).join('');
  const ph = ed ? (ed.phone || (looksPhone(ed.contact) ? ed.contact : '')) : '';
  $('#tab-people').innerHTML = `
  <div class="sec"><h3>${ed ? `Edit ${esc(ed.name)}` : 'Check in'} <span class="gets">→ ICS 211, 203, 205A, 201</span></h3>
    <div class="seg2"><button data-pk="person" class="${isRes ? '' : 'on'}">Person</button><button data-pk="resource" class="${isRes ? 'on' : ''}">Unit / team</button></div>
    ${isRes ? `
      <div class="row two"><label>Unit or team ID<input id="p_name" value="${v('name')}" placeholder="Engine 21, Ambulance 3, CERT Team B"></label><label>Kind / type<input id="p_type" value="${v('type')}" list="resTypes" placeholder="Type or pick"></label></div>
      <div class="row three"><label>Leader<input id="p_leader" value="${v('leader')}" list="meList"></label><label># people<input id="p_personnel" type="number" min="0" value="${v('personnel')}"></label><label>Agency<input id="p_agency" value="${v('agency')}" list="agList"></label></div>
      <div class="row two"><label>Radio call sign<input id="p_callSign" value="${v('callSign')}" placeholder="Medic 2, KD5ABC"></label><label>Phone${phoneInput('p_phone', ph)}</label></div>
      <div class="row two"><label>Send to<select id="p_place">${Object.entries(PLACES).map(([k, x]) => `<option value="${k}"${(ed?.place || 'staging') === k ? ' selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <label>Which one<input id="p_placeName" list="placeNames" value="${v('placeName')}" placeholder="${esc(areasOf(S.inc, mine('roster'))[0] || 'Staging Area 1')}"></label></div>
      <p class="hint">Check-in only puts the unit on the incident. Staging assigns it from there (<a href="staging.html?incident=${S.incId}">Staging board</a>).</p>
      <details class="tyck" id="p_typ"${ed?.typing ? ' open' : ''}><summary>Typing check <span class="muted">optional</span>${ed?.typing ? ` <span class="tyb ${RESULT[ed.typing.result]?.cls}">${RESULT[ed.typing.result]?.icon} ${esc(RESULT[ed.typing.result]?.label || '')}</span>` : ''}</summary><div id="p_tybody">${typingHTML(S.typ, ed?.type || '')}</div></details>`
    : `
      <div class="row two"><label>Name<input id="p_name" value="${v('name')}" placeholder="First Last"></label><label>Position<select id="p_position"><option value="">(none yet)</option>${posOpts}</select></label></div>
      <div class="row two"><label>Agency<input id="p_agency" value="${v('agency')}" list="agList"></label><label>Radio call sign<input id="p_callSign" value="${v('callSign')}" placeholder="KD5ABC"></label></div>
      <label>Phone${phoneInput('p_phone', ph)}</label>`}
    <label>Coming from<select id="p_origin"><option value="">(not recorded)</option>${Object.entries(ORIGINS).map(([k, l]) => `<option value="${k}"${ed?.origin === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="row two"><label>Checked in at<input id="p_loc" list="locList" value="${esc(ed ? ed.checkInLocation || '' : 'EOC')}" placeholder="Type or pick"></label>
    ${datalist('locList', used('roster', 'checkInLocation', CHECKIN_PLACES))}${datalist('agList', knownAgencies())}${datalist('resTypes', used('roster', 'type', RESOURCE_TYPES))}${datalist('placeNames', [...areasOf(S.inc, mine('roster')), ...used('roster', 'placeName', [])])}<label>Time<input id="p_time" type="datetime-local" step="60" value="${localInput(ed ? Date.parse(ed.checkIn) : Date.now())}"></label></div>
    <div class="row btns"><button class="primary" id="p_save">${ed ? 'Save' : 'Check in'}</button>${ed ? '<button id="p_cancel">Cancel</button>' : ''}</div>
  </div>
  <div class="sec"><h3>On the incident (${ppl.filter(p => !p.checkOut).length})</h3>
    ${ppl.length ? ppl.map(p => `<div class="person ${p.checkOut ? 'out' : ''} ${same(p.name, me()) ? 'me' : ''}">
      <div class="pn">${esc(p.name)}${p.kind === 'resource' ? ` <span class="pill">${esc(p.type || 'unit')}</span>` : ''}${same(p.name, me()) ? ' <span class="pill confirmed">you</span>' : ''}</div>
      <div class="pb">${p.checkOut ? '' : `${p.kind !== 'resource' && !same(p.name, me()) ? `<button class="small" data-pme="${p.id}">That's me</button>` : ''}<button class="small" data-pout="${p.id}">Check out</button>`}<button class="small" data-pedit="${p.id}">Edit</button></div>
      <div class="pm">${esc([p.position || p.assignment, p.agency, p.origin && p.origin !== 'local' ? ORIGINS[p.origin]?.replace(/ \(.*\)$/, '') : '', p.callSign, fmtPhone(p.phone), p.contact, p.kind === 'resource' && p.leader ? `leader ${p.leader}` : '', p.personnel ? `${p.personnel} people` : ''].filter(Boolean).join(' · '))}</div>
      ${!p.checkOut ? (() => { const a = activeFor(p.id); const st = p.kind === 'resource' ? statusOf(p, []) : 'available'; return `<div class="pm">${a ? `<span class="busy">On A${a.n} · ${ST[a.status]?.label.toLowerCase() || a.status}</span>: ${esc(a.work.slice(0, 60))}` : st === 'available' ? `<span class="free">Available</span>${p.kind === 'resource' && p.place ? ` at ${esc(p.placeName || PLACES[p.place]?.label || '')}` : ''}` : `<span class="busy">${esc(RSTATUS[st].label)}</span>${p.placeName ? ` · ${esc(p.placeName)}` : ''}${p.oosReason ? `: ${esc(p.oosReason)}` : ''}`}${p.typing ? ` <span class="tyb ${RESULT[p.typing.result]?.cls}" title="${esc(typingLine(p))}">${RESULT[p.typing.result]?.icon} ${esc(p.typing.result === 'meets' ? (p.typing.listLabel || 'Meets type') : RESULT[p.typing.result]?.label)}</span>` : ''}</div>`; })() : ''}
      <div class="pm">In ${whenT(p.checkIn)} ${p.checkInLocation ? `at ${esc(p.checkInLocation)}` : ''}${p.checkOut ? ` · out ${whenT(p.checkOut)}` : ''}</div></div>`).join('') : '<p class="muted">Nobody checked in yet.</p>'}
  </div>`;
  $('#meList').innerHTML = ppl.map(p => `<option value="${esc(p.name)}">${esc(p.position || p.type || '')}</option>`).join('');
}
function savePerson() {
  const isRes = S.personKind === 'resource';
  const g = (id) => $(id)?.value.trim() ?? '';
  const name = g('#p_name');
  if (!name) { toast('Enter a name or unit ID.', true); return; }
  const t = Date.parse(g('#p_time'));
  const rec = { incidentId: S.incId, kind: isRes ? 'resource' : 'person', name, agency: g('#p_agency'), phone: readPhone('p_phone'), contact: S.editPerson ? (() => { const o = store.get('roster', S.editPerson); return o && !o.phone && looksPhone(o.contact) ? '' : o?.contact || ''; })() : '', checkInLocation: g('#p_loc'), origin: g('#p_origin'),
    checkIn: new Date(isFinite(t) ? t : Date.now()).toISOString(), exercise: !!S.inc?.exercise,
    callSign: isRes ? g('#p_callSign') : g('#p_callSign').toUpperCase(),
    ...(isRes ? { type: g('#p_type'), leader: g('#p_leader'), personnel: g('#p_personnel'), place: g('#p_place') || 'staging', placeName: g('#p_placeName'), typing: typingRecord(S.typ, me()) } : { position: g('#p_position') }) };
  if (isRes) { const o = S.editPerson ? store.get('roster', S.editPerson) : null; if (!o || o.place !== rec.place || (o.placeName || '') !== rec.placeName) rec.placeAt = new Date().toISOString(); }
  if (S.editPerson) rec.id = S.editPerson;
  const prev = S.editPerson ? store.get('roster', S.editPerson) : null;
  store.put('roster', rec);
  const cp = currentPeriod();
  if (!isRes && cp && rec.position && !['EOC Staff', 'Dispatcher', 'Volunteer', 'Other'].includes(rec.position)) {
    const cur = orgOf(cp.id);
    if (prev?.position && prev.position !== rec.position) { const old = cur.find(o => o.position === prev.position && same(o.name, prev.name)); if (old) store.remove('org', old.id); }
    if (!cur.some(o => o.position === rec.position && same(o.name, name))) {
      const open = cur.find(o => o.position === rec.position && !o.name);
      if (open) store.put('org', { id: open.id, name }); else if (!cur.some(o => o.position === rec.position) || ORG.some(g => g.extra === rec.position)) store.put('org', { incidentId: S.incId, periodId: cp.id, position: rec.position, name, agency: rec.agency, exercise: !!S.inc?.exercise });
    }
  }
  if (!isRes && !me()) setMe(name);
  toast(`${esc(name)} ${S.editPerson ? 'updated' : 'checked in'}${isRes && !S.editPerson ? `, sent to ${esc(rec.placeName || PLACES[rec.place]?.label || 'staging')}` : ''}${rec.typing ? ` · ${esc(RESULT[rec.typing.result].label.toLowerCase())}` : ''}. <a href="staging.html?incident=${S.incId}">Staging</a>`);
  S.editPerson = null; S.typFor = null;
  renderPeople(); renderOrg(); renderFeed(true); renderForms(); renderComposerHint();
}


// ── EOC organization (per Operational Period → ICS 207, 203) ─────────────
const orgOf = (pid) => store.list('org', o => o.incidentId === S.incId && o.periodId === pid);
const recs0 = () => orgOf(orgPid());
function orgPid() { const ps = periods(); return ps.some(p => p.id === S.orgPid) ? S.orgPid : currentPeriod()?.id; }
/** Make sure someone named on the org chart is checked in; keep their check-in position current. */
function ensureCheckedIn(name, position) {
  const r = mine('roster').find(p => p.kind !== 'resource' && same(p.name, name) && !p.checkOut);
  if (r) { if (orgPid() === currentPeriod()?.id && r.position !== position) store.put('roster', { id: r.id, position }); return false; }
  store.put('roster', { incidentId: S.incId, kind: 'person', name, position, checkInLocation: 'EOC', checkIn: new Date().toISOString(), exercise: !!S.inc?.exercise });
  return true;
}
function renderOrg() {
  const el = $('#tab-org'); if (!el) return;
  if (!S.incId || !periods().length) { el.innerHTML = '<div class="emptyhint">Start an incident first.</div>'; return; }
  const pid = orgPid(), per = store.get('periods', pid), recs = orgOf(pid);
  const slot = (pos) => { const r = recs.find(o => o.position === pos); return `<div class="oslot"><span class="ol">${esc(pos)}</span><input class="oin" data-pos="${esc(pos)}" data-oid="${r?.id || ''}" value="${esc(r?.name || '')}" list="meList" placeholder="Unstaffed" autocomplete="off"></div>`; };
  const extra = (g) => recs.filter(o => o.position === g.extra).map(r => `<div class="oslot ox"><input class="oin" data-pos="${esc(g.extra)}" data-oid="${r.id}" value="${esc(r.name || '')}" list="meList" placeholder="Name" autocomplete="off">
      <input class="oag" data-oid="${r.id}" value="${esc(r.agency || '')}" placeholder="${esc(g.agencyLabel || 'Agency')}">
      ${g.id === 'reps' ? `<select class="oesf" data-oid="${r.id}"><option value="">ESF (optional)</option>${ESF.map(x => `<option${r.esf === x ? ' selected' : ''}>${x}</option>`).join('')}</select>` : ''}
      <button class="small" data-orm="${r.id}" title="Remove">✕</button></div>`).join('') + `<button class="small" data-oadd="${esc(g.extra)}">+ ${esc(g.extra)}</button>`;
  const units = (g) => [...new Set(recs.filter(o => o.unit && o.section === g.id).map(o => o.unit))];
  const grp = (g, u) => { const rs = recs.filter(o => o.section === g.id && o.unit === u), lead = rs.find(o => o.position === 'Group Supervisor'), mem = rs.filter(o => o.position !== 'Group Supervisor');
    return `<div class="ogrp"><div class="ogh"><input class="ogn" data-unit="${esc(u)}" data-sec="${g.id}" value="${esc(u)}" title="Group or team name" autocomplete="off"><button class="small" data-grm="${esc(u)}" data-sec="${g.id}" title="Remove this group">✕</button></div>
      ${lead ? `<div class="oslot ox og"><span class="ol">${esc(seatOf(lead))}</span><input class="oin" data-pos="${esc(seatOf(lead))}" data-oid="${lead.id}" value="${esc(lead.name || '')}" list="meList" placeholder="Unstaffed" autocomplete="off"></div>` : ''}
      ${mem.map(r => `<div class="oslot ox og"><input class="oin" data-pos="${esc(seatOf(r))}" data-oid="${r.id}" value="${esc(r.name || '')}" list="meList" placeholder="Name" autocomplete="off"><button class="small" data-orm="${r.id}" title="Remove">✕</button></div>`).join('')}
      <button class="small" data-gmem="${esc(u)}" data-sec="${g.id}">+ Member</button></div>`; };
  const groups = (g) => !['ops', 'plans', 'log', 'fin', 'intel'].includes(g.id) ? '' : units(g).map(u => grp(g, u)).join('') + `<button class="small" data-gnew="${g.id}" title="A group, team or desk in this section, such as Fire Suppression or Shelter Team">+ Group or team</button>`;
  const staffed = (g) => recs.filter(o => o.name && (o.section === g.id || [...(g.slots || []), g.extra].includes(o.position))).length;
  const ps = periods(), lastP = ps[ps.length - 1], planned = lastP && pStart(lastP) > Date.now();
  el.innerHTML = `<div class="sec"><h3>EOC organization <span class="gets">→ ICS 207, 203</span></h3>
    <label>Operational Period<select id="orgPer">${ps.map(p => `<option value="${p.id}"${p.id === pid ? ' selected' : ''}>OP ${p.n} · ${fmtRange(pStart(p), pEnd(p))}${pStart(p) > Date.now() ? ' · planned' : p.id === currentPeriod()?.id ? ' · current' : ''}</option>`).join('')}</select></label>
    <p class="hint">Who holds each position this period. Plan the next period ahead to name who is coming on: messages to a position or group in that period wait in their inbox. Anyone named in the current period who is not checked in is checked in at the EOC.</p>
    <div class="row btns"><button class="small" data-oform="207">Org chart (ICS 207)</button><button class="small" data-oform="203">Assignment list (ICS 203)</button>${planned ? '' : `<button class="small" data-oplan="1">Plan OP ${(lastP?.n || 0) + 1}</button>`}</div></div>
    ${ORG.map(g => g.optional && !per?.intel && !staffed(g) ? `<div class="sec orgg off"><h3>${esc(g.title)}</h3><p class="hint">${esc(g.note)}</p><button class="small" data-ointel="1">Activate this section</button></div>`
      : `<div class="sec orgg"><h3>${esc(g.title)} <span class="gets">${staffed(g)} staffed</span></h3>${g.note && !g.optional ? `<p class="hint">${esc(g.note)}</p>` : ''}
      ${(g.slots || []).map(slot).join('')}${g.extra ? extra(g) : ''}${groups(g)}</div>`).join('')}`;
}
function saveOrgName(t) {
  const name = t.value.trim(), pos = t.dataset.pos, pid = orgPid();
  if (t.dataset.oid) { if (name) store.put('org', { id: t.dataset.oid, name }); else if (!t.closest('.ox')) store.remove('org', t.dataset.oid); else store.put('org', { id: t.dataset.oid, name: '' }); }
  else if (name) store.put('org', { incidentId: S.incId, periodId: pid, position: pos, name, exercise: !!S.inc?.exercise });
  if (name && pid === currentPeriod()?.id && ensureCheckedIn(name, pos)) toast(`${esc(name)} checked in at the EOC as ${esc(pos)}.`);
  renderOrg(); renderPeople(); renderForms();
}

// ── assignments (resource tracking, ICS 204) ─────────────────────────────
const STATUS_FLOW = [
  { id: 'requested', label: 'Requested from staging' },
  { id: 'assigned', label: 'Assigned', next: 'enroute', btn: 'En route' },
  { id: 'enroute', label: 'En route', next: 'onscene', btn: 'On scene' },
  { id: 'onscene', label: 'On scene', next: 'complete', btn: 'Complete' },
  { id: 'complete', label: 'Complete' },
  { id: 'cancelled', label: 'Cancelled' },
];
const ST = Object.fromEntries(STATUS_FLOW.map(s => [s.id, s]));
const isOpen = (a) => !['complete', 'cancelled'].includes(a.status);
function assignments() { return mine('assignments').sort((a, b) => (a.n || 0) - (b.n || 0)); }
function openNeeds() {
  return mine('reports').filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate')
    .sort((a, b) => ((typeOf(b.type).life || b.trapped ? 1 : 0) - (typeOf(a.type).life || a.trapped ? 1 : 0)) || tOf(a) - tOf(b));
}
/** Current open assignment for a roster entry, if any. */
function activeFor(rid) { return assignments().find(a => isOpen(a) && (a.resources || []).includes(rid)); }
function needLabel(r) { return `#${r.seq} ${typeOf(r.type).label}${r.location ? ` · ${r.location}` : ''}`; }
function nextAsgNo() {
  const inc = store.get('incidents', S.incId);
  const n = Math.max(inc?.nextAsg || 1, assignments().reduce((m, a) => Math.max(m, a.n || 0), 0) + 1);
  S.inc = store.put('incidents', { id: S.incId, nextAsg: n + 1 });
  return n;
}
function logAuto(text, extra = {}) {
  const rec = meRecord();
  store.put('log', { incidentId: S.incId, kind: 'action', text, at: new Date().toISOString(), from: me(), fromPosition: rec?.position || '', auto: true, exercise: !!S.inc?.exercise, ...extra });
}
const resNames = (a) => (a.resources || []).map(id => store.get('roster', id)?.name).filter(Boolean).join(', ');

function renderAssign() {
  if (!S.incId) { $('#tab-assign').innerHTML = '<div class="emptyhint">Start an incident first.</div>'; return; }
  const ed = S.editAsg ? store.get('assignments', S.editAsg) : null;
  const pre = S.asgPre || {};
  const all = assignments(), open = all.filter(isOpen), done = all.filter(a => !isOpen(a));
  const needs = openNeeds();
  const taken = new Set(open.filter(a => a.id !== ed?.id).flatMap(a => a.needs || []));
  const selNeeds = new Set(ed?.needs || pre.needs || []);
  const selRes = new Set(ed?.resources || []);
  const people = mine('roster').filter(p => !p.checkOut).sort((a, b) => (a.kind !== 'resource') - (b.kind !== 'resource') || a.name.localeCompare(b.name));
  const divs = [...new Set(all.map(a => a.division).filter(Boolean))];
  const v = (k) => esc(ed?.[k] ?? pre[k] ?? '');
  $('#tab-assign').innerHTML = `
  <div class="sec"><h3>${ed ? `Edit assignment A${ed.n}` : 'New assignment'} <span class="gets">→ ICS 204, 214, 201</span></h3>
    <label>What needs doing<textarea id="a_work" rows="2" placeholder="e.g. Primary search of 400 Lake St, two reported trapped">${v('work')}</textarea></label>
    ${needs.length ? `<div class="flabel" style="margin-top:8px">Open needs from field reports</div><div class="picklist">${needs.map(r => {
      const busy = taken.has(r.id) && !selNeeds.has(r.id);
      return `<label class="pick ${typeOf(r.type).life || r.trapped ? 'life' : ''}"><input type="checkbox" data-need="${r.id}"${selNeeds.has(r.id) ? ' checked' : ''}${busy ? ' disabled' : ''}> ${typeOf(r.type).icon} ${esc(needLabel(r))}<span class="pm">${busy ? 'already assigned' : `${Math.round((Date.now() - tOf(r)) / 60000)} min ago`}</span></label>`;
    }).join('')}</div>` : ''}
    <div class="row two"><label>Where<input id="a_loc" value="${v('location')}" placeholder="Address or area"></label>
      <label>Division / group<input id="a_div" list="divList" value="${v('division')}" placeholder="e.g. Division A, Search Group"><datalist id="divList">${divs.map(d => `<option>${esc(d)}</option>`).join('')}</datalist></label></div>
    <div class="flabel" style="margin-top:8px">Ask staging for</div>
    <div class="row askrow"><label>How many<input id="a_askQty" type="number" min="1" value="${esc(ed?.ask?.qty ?? pre.askQty ?? 1)}"></label><label>Kind and type<input id="a_askKind" list="resTypesA" value="${esc(ed?.ask?.kind ?? pre.askKind ?? '')}" placeholder="Engine, Type 3 (brush)"></label></div>
    ${datalist('resTypesA', used('roster', 'type', RESOURCE_TYPES))}
    <p class="hint">Staging sends what it has and asks the EOC for the rest. Or pick specific resources below.</p>
    <div class="flabel" style="margin-top:8px">Or pick who</div>
    ${people.length ? `<div class="picklist">${people.map(p => {
      const on = activeFor(p.id);
      const busy = on && on.id !== ed?.id;
      return `<label class="pick"><input type="checkbox" data-res="${p.id}"${selRes.has(p.id) ? ' checked' : ''}> ${p.kind === 'resource' ? '🚒' : '👤'} ${esc(p.name)}<span class="pm ${busy ? 'busy' : 'free'}">${busy ? `on A${on.n} (${ST[on.status].label.toLowerCase()})` : 'available'}${p.kind === 'resource' && p.type ? ` · ${esc(p.type)}` : p.position ? ` · ${esc(p.position)}` : ''}</span></label>`;
    }).join('')}</div>` : '<p class="hint">Check in units and people on the People tab, then assign them here.</p>'}
    <div class="row two"><label>Supervisor<input id="a_sup" list="meList" value="${v('supervisor')}" placeholder="optional"></label>
      <label>Radio channel<input id="a_chan" list="chanList" value="${v('channel')}" placeholder="optional"></label></div>
    <label>Special instructions<textarea id="a_instr" rows="2" placeholder="Hazards, equipment, who to report to">${v('instructions')}</textarea></label>
    <div class="row btns"><button class="primary" id="a_save">${ed ? 'Save changes' : 'Assign'}</button>${ed || S.asgPre ? '<button id="a_cancel">Cancel</button>' : ''}</div>
  </div>
  <div class="sec"><h3>Active (${open.length})</h3>${open.length ? open.map(asgCard).join('') : '<p class="muted">No active assignments.</p>'}</div>
  ${done.length ? `<details class="sec"><summary><b>Complete or cancelled (${done.length})</b></summary>${done.map(asgCard).join('')}</details>` : ''}`;
}
function asgCard(a) {
  const s = ST[a.status] || ST.assigned;
  const needs = (a.needs || []).map(id => store.get('reports', id)).filter(Boolean);
  const since = Math.round((Date.now() - Date.parse(a.statusAt || a.createdAt)) / 60000);
  return `<div class="asg st-${a.status}">
    <div class="ah"><b>A${a.n}</b>${a.division ? `<span class="pill">${esc(a.division)}</span>` : ''}<span class="ast">${s.label}</span><span class="pm">${since < 120 ? `${since} min` : `${Math.round(since / 60)} h`}</span></div>
    <div class="aw">${esc(a.work)}</div>
    ${a.ask ? `<div class="pm">${a.status === 'requested' ? `<span class="busy">Waiting on staging</span>: ${(a.resources || []).length} of ${a.ask.qty} × ${esc(a.ask.kind)} sent` : `Asked staging for ${a.ask.qty} × ${esc(a.ask.kind)}`}${(a.requestIds || []).length ? ` · EOC asked (${a.requestIds.map(id => store.get('requests', id)).filter(Boolean).map(r => `RR-${r.n}`).join(', ')})` : ''} · <a href="staging.html?incident=${a.incidentId}">Staging</a></div>` : ''}
    <div class="pm">${esc([resNames(a) || 'No one assigned yet', a.location, a.channel && `on ${a.channel}`].filter(Boolean).join(' · '))}</div>
    ${needs.length ? `<div class="pm">For ${needs.map(r => esc(needLabel(r))).join('; ')}</div>` : ''}
    <div class="nb">${s.next ? `<button class="small primary-soft" data-astep="${a.id}">${s.btn}</button>` : ''}${isOpen(a) ? `<button class="small" data-aedit="${a.id}">Edit</button><button class="small" data-acancel="${a.id}">Cancel</button>` : ''}</div>
  </div>`;
}
function saveAssignment() {
  const work = $('#a_work').value.trim();
  if (!work) { toast('Say what needs doing.', true); $('#a_work').focus(); return; }
  if (!me()) { toast('Type your name in "You are" first, so the assignment is credited to you.', true); $('#me').focus(); return; }
  const resources = $$('[data-res]').filter(c => c.checked).map(c => c.dataset.res);
  const askKind = $('#a_askKind').value.trim(), askQty = Math.max(1, +$('#a_askQty').value || 1);
  const ask = askKind && (!S.editAsg || store.get('assignments', S.editAsg)?.status === 'requested' || !resources.length) ? { qty: askQty, kind: askKind } : null;
  const needs = $$('[data-need]').filter(c => c.checked).map(c => c.dataset.need);
  const rec = { incidentId: S.incId, work, location: $('#a_loc').value.trim(), division: $('#a_div').value.trim(), supervisor: $('#a_sup').value.trim(),
    channel: $('#a_chan').value.trim(), instructions: $('#a_instr').value.trim(), resources, needs, exercise: !!S.inc?.exercise, ...(ask ? { ask } : {}) };
  const toStaging = ask && resources.length < ask.qty;
  if (S.editAsg) {
    const old = store.get('assignments', S.editAsg);
    const added = resources.filter(r => !(old.resources || []).includes(r)).map(id => store.get('roster', id)?.name);
    const a = store.put('assignments', { id: S.editAsg, ...rec });
    logAuto(`Assignment A${a.n} updated${added.length ? `: added ${added.join(', ')}` : ''}. ${work}`, { assignmentId: a.id });
  } else {
    const now = new Date().toISOString();
    const st0 = toStaging ? 'requested' : 'assigned';
    const a = store.put('assignments', { ...rec, n: nextAsgNo(), status: st0, at: now, statusAt: now, ...(toStaging ? { requestedBy: me() } : { assignedBy: me() }), history: [{ status: st0, at: now, by: me() }] });
    if (toStaging) {
      logAuto(`A${a.n} asked of staging: ${ask.qty} × ${ask.kind} for ${work}${a.location ? ` at ${a.location}` : ''}.`, { assignmentId: a.id });
      toast(`A${a.n} sent to staging: ${ask.qty} × ${esc(ask.kind)}. <a href="staging.html?incident=${S.incId}">Staging board</a>`);
      S.editAsg = null; S.asgPre = null; renderAssign(); renderPeople(); renderFeed(true); renderForms(); return;
    }
    logAuto(`Assigned ${resNames(a) || '(no resource yet)'} to A${a.n}: ${work}${a.location ? ` at ${a.location}` : ''}${(() => { const refs = needs.map(id => `#${store.get('reports', id)?.seq}`).filter(r => !new RegExp(`${r}\\b`).test(work)); return refs.length ? ` (field report ${refs.join(', ')})` : ''; })()}.`, { assignmentId: a.id });
    toast(`Assignment A${a.n} created.`);
  }
  S.editAsg = null; S.asgPre = null;
  renderAssign(); renderPeople(); renderFeed(true); renderForms();
}
function stepAssignment(id, to) {
  const a = store.get('assignments', id); if (!a) return;
  const status = to || ST[a.status]?.next; if (!status) return;
  const now = new Date().toISOString();
  const patch = { status, statusAt: now, history: [...(a.history || []), { status, at: now, by: me() }] };
  if (!isOpen({ status })) patch.closedAt = now;
  store.put('assignments', { id, ...patch });
  logAuto(`A${a.n} ${resNames(a) ? `(${resNames(a)}) ` : ''}${ST[status].label.toLowerCase()}: ${a.work}`, { assignmentId: id });
  if (status === 'complete' && (a.needs || []).length) {
    store.putMany('reports', a.needs.map(rid => ({ id: rid, resolved: true, resolvedAt: now, resolvedBy: `A${a.n}` })));
    toast(`A${a.n} complete. ${a.needs.length} field report need${a.needs.length === 1 ? '' : 's'} marked resolved.`);
  }
  renderAssign(); renderPeople(); renderFeed(true); renderForms();
}

// ── plan for the period ──────────────────────────────────────────────────
function renderPlan() {
  const ps = periods();
  if (!ps.length) { $('#tab-plan').innerHTML = '<div class="emptyhint">Start an incident first.</div>'; return; }
  const p = store.get('periods', S.planPid) || currentPeriod();
  S.planPid = p.id;
  const ta = (k, rows, ph) => `<textarea data-pf="${k}" rows="${rows}" placeholder="${ph}">${esc(p[k] || '')}</textarea>`;
  const inp = (k, ph, type = 'text') => `<input data-pf="${k}" type="${type}" value="${esc(p[k] ?? '')}" placeholder="${ph}">`;
  $('#tab-plan').innerHTML = `
  <div class="sec"><label>Plan for<select id="planP">${ps.map(x => `<option value="${x.id}"${x.id === p.id ? ' selected' : ''}>Operational Period ${x.n} · ${fmtRange(pStart(x), pEnd(x))}</option>`).join('')}</select></label></div>
  <div class="sec pplink"><a href="planning.html?incident=${encodeURIComponent(S.incId)}">🅿 Planning P: meeting schedule, agendas and IAP approval →</a></div>
  <div class="sec"><h3>What are we trying to accomplish? <span class="gets">→ ICS 202, 201, 209</span></h3>
    <ul class="objs" id="objs">${(p.objectives || []).map((o, i) => `<li><span>${i + 1}. ${esc(o)}</span><button data-delobj="${i}" title="Remove">✕</button></li>`).join('')}</ul>
    <div class="addline"><input id="newObj" placeholder="Add an objective, e.g. Complete primary search of all damaged homes by 1800"><button class="small" id="addObj">Add</button></div></div>
  <div class="sec"><h3>Command emphasis <span class="gets">→ ICS 202</span></h3>${ta('emphasis', 2, 'What leaders should stress this period, e.g. Responder safety around downed lines; accountability at every check-in.')}</div>
  <div class="sec"><h3>Situation <span class="gets">→ ICS 201, 209</span></h3>${ta('situation', 4, 'Short summary for a briefing or handover. Leave blank to use one drafted from field reports and key events.')}
    <button class="small" id="draftSit">Draft from field reports and key events</button></div>
  <div class="sec"><h3>Weather and situational awareness <span class="gets">→ ICS 202, 209</span></h3>${ta('weather', 2, 'e.g. Clearing after 2100; north wind 15–20 mph; overnight low 38 °F.')}</div>
  <div class="sec"><h3>Safety message <span class="gets">→ ICS 208, 201</span></h3>${ta('safetyMessage', 3, 'Hazards and how to stay safe, e.g. Treat every downed line as energized. Hard hats and gloves in debris. Buddy system after dark.')}
    <label class="chk" style="margin-top:6px"><input type="checkbox" data-pf="sspRequired"${p.sspRequired ? ' checked' : ''}> A site safety plan is required</label>${p.sspRequired ? inp('sspLocation', 'Where the approved site safety plan is kept') : ''}</div>
  <div class="sec"><h3>Medical <span class="gets">→ ICS 206</span></h3>${ta('medical', 2, 'Procedure for a responder injury, e.g. Call Command on TAC 2, EMS from staging, Level I trauma: Parkland.')}
    <p class="hint">Hospitals fill in from the facilities library (PlumeScope → Facilities). Ambulances fill in from units checked in with "ambulance" or "EMS" in their type.</p></div>
  <details class="sec"${p.evacuated || p.size || p.projected ? ' open' : ''}><summary><b>Status numbers and outlook</b> <span class="gets">→ ICS 209</span></summary>
    <div class="row two"><label>Evacuated${inp('evacuated', '', 'number')}</label><label>Sheltering in place${inp('sip', '', 'number')}</label></div>
    <div class="row two"><label>In temporary shelters${inp('sheltered', '', 'number')}</label><label>Missing${inp('missing', '', 'number')}</label></div>
    <div class="row two"><label>Structures threatened (72 h)${inp('threatened', '', 'number')}</label><label>Area involved${inp('size', 'e.g. 6 mi path, 3 subdivisions')}</label></div>
    <div class="row three"><label>% complete${inp('contained', '')}</label><label>Complexity${inp('complexity', 'Type 3')}</label><label>Report version<select data-pf="reportVersion">${['Initial', 'Update', 'Final'].map(o => `<option${(p.reportVersion || 'Update') === o ? ' selected' : ''}>${o}</option>`).join('')}</select></label></div>
    <label>Life, safety and health remarks${ta('lifeSafety', 2, '')}</label>
    <label>Expected next period${ta('projected', 2, 'e.g. Search complete by noon; debris clearance begins; shelter population falling.')}</label>
  </details>`;
}
// One pending save per field, so typing in two boxes quickly never drops the first.
const planPending = new Map();
function savePlanField(k, v) {
  const pid = S.planPid;
  clearTimeout(planPending.get(k));
  planPending.set(k, setTimeout(() => { planPending.delete(k); store.put('periods', { id: pid, [k]: v }); renderForms(); }, 350));
}

// ── radio channels ───────────────────────────────────────────────────────
// Interoperability channels from the Texas Statewide Interoperability Channel Plan v24.1 (TxDPS SWIC, March 2024),
// which follows the national (NIFOG) names, plus the amateur 2 m calling frequency.
// Using them needs the agency's signed TSICP MOU with DPS.
export const PRESETS = [
  { name: 'VCALL10', function: 'Calling', rx: '155.7525', rxTone: '156.7', tx: '155.7525', txTone: '156.7', mode: 'A', remarks: 'Statewide calling; dispatch and ICPs monitor', group: 'VHF' },
  { name: 'VTAC11', function: 'Tactical', rx: '151.1375', rxTone: '156.7', tx: '151.1375', txTone: '156.7', mode: 'A', remarks: 'Generic public safety tactical', group: 'VHF' },
  { name: 'VTAC12', function: 'Tactical', rx: '154.4525', rxTone: '156.7', tx: '154.4525', txTone: '156.7', mode: 'A', remarks: 'Generic public safety tactical', group: 'VHF' },
  { name: 'VTAC13', function: 'Tactical', rx: '158.7375', rxTone: '156.7', tx: '158.7375', txTone: '156.7', mode: 'A', remarks: 'Generic public safety tactical', group: 'VHF' },
  { name: 'VTAC14', function: 'Tactical', rx: '159.4725', rxTone: '156.7', tx: '159.4725', txTone: '156.7', mode: 'A', remarks: 'Generic public safety tactical', group: 'VHF' },
  { name: 'VTAC36', function: 'Tactical repeater', rx: '151.1375', rxTone: '156.7', tx: '159.4725', txTone: '136.5', mode: 'A', remarks: 'Preferred VHF repeater', group: 'VHF' },
  { name: 'VFIRE21', function: 'Fire tactical', rx: '154.2800', rxTone: '156.7', tx: '154.2800', txTone: '156.7', mode: 'A', remarks: 'Fire tactical', group: 'VHF' },
  { name: 'VFIRE22', function: 'Fire tactical', rx: '154.2650', rxTone: '156.7', tx: '154.2650', txTone: '156.7', mode: 'A', remarks: 'Fire tactical', group: 'VHF' },
  { name: 'VFIRE23', function: 'Fire tactical', rx: '154.2950', rxTone: '156.7', tx: '154.2950', txTone: '156.7', mode: 'A', remarks: 'Fire tactical', group: 'VHF' },
  { name: 'VMED28', function: 'Medical tactical', rx: '155.3400', rxTone: '156.7', tx: '155.3400', txTone: '156.7', mode: 'A', remarks: 'Medical tactical and air to ground with medical aircraft', group: 'VHF' },
  { name: 'VMED29', function: 'Medical tactical', rx: '155.3475', rxTone: '156.7', tx: '155.3475', txTone: '156.7', mode: 'A', remarks: 'Medical tactical', group: 'VHF' },
  { name: 'VLAW31', function: 'Law tactical', rx: '155.4750', rxTone: '156.7', tx: '155.4750', txTone: '156.7', mode: 'A', remarks: 'Law enforcement tactical', group: 'VHF' },
  { name: 'VLAW32', function: 'Law tactical', rx: '155.4825', rxTone: '156.7', tx: '155.4825', txTone: '156.7', mode: 'A', remarks: 'Law enforcement tactical', group: 'VHF' },
  { name: 'TXCALL1D', function: 'Calling (mobile)', rx: '154.9500', rxTone: '156.7', tx: '154.9500', txTone: '156.7', mode: 'A', remarks: 'Texas mobile-to-mobile calling, direct', group: 'VHF' },
  { name: 'UCALL40', function: 'Calling', rx: '453.2125', rxTone: '156.7', tx: '458.2125', txTone: '156.7', mode: 'A', remarks: 'UHF calling, repeater', group: 'UHF' },
  { name: 'UCALL40D', function: 'Calling', rx: '453.2125', rxTone: '156.7', tx: '453.2125', txTone: '156.7', mode: 'A', remarks: 'UHF calling, direct', group: 'UHF' },
  { name: 'UTAC41', function: 'Tactical repeater', rx: '453.4625', rxTone: '156.7', tx: '458.4625', txTone: '156.7', mode: 'A', remarks: 'UHF tactical repeater', group: 'UHF' },
  { name: 'UTAC42', function: 'Tactical repeater', rx: '453.7125', rxTone: '156.7', tx: '458.7125', txTone: '156.7', mode: 'A', remarks: 'UHF tactical repeater', group: 'UHF' },
  { name: 'UTAC43', function: 'Tactical repeater', rx: '453.8625', rxTone: '156.7', tx: '458.8625', txTone: '156.7', mode: 'A', remarks: 'UHF tactical repeater', group: 'UHF' },
  { name: '8CALL90', function: 'Calling', rx: '851.0125', rxTone: '156.7', tx: '806.0125', txTone: '156.7', mode: 'A', remarks: '800 calling, repeater', group: '800 MHz' },
  { name: '8CALL90D', function: 'Calling', rx: '851.0125', rxTone: '156.7', tx: '851.0125', txTone: '156.7', mode: 'A', remarks: '800 calling, direct', group: '800 MHz' },
  { name: '8TAC91', function: 'Tactical repeater', rx: '851.5125', rxTone: '156.7', tx: '806.5125', txTone: '156.7', mode: 'A', remarks: 'Assigned on scene by IC or COML', group: '800 MHz' },
  { name: '8TAC92', function: 'Tactical repeater', rx: '852.0125', rxTone: '156.7', tx: '807.0125', txTone: '156.7', mode: 'A', remarks: 'Assigned on scene by IC or COML', group: '800 MHz' },
  { name: '8TAC93', function: 'Tactical repeater', rx: '852.5125', rxTone: '156.7', tx: '807.5125', txTone: '156.7', mode: 'A', remarks: 'Assigned on scene by IC or COML', group: '800 MHz' },
  { name: '8TAC94', function: 'Tactical repeater', rx: '853.0125', rxTone: '156.7', tx: '808.0125', txTone: '156.7', mode: 'A', remarks: 'Assigned on scene by IC or COML', group: '800 MHz' },
  { name: '7CALL50', function: 'Calling', rx: '769.24375', rxTone: '$F7E', tx: '799.24375', txTone: '$293', mode: 'D', remarks: '700 calling, repeater; no encryption', group: '700 MHz (P25)' },
  { name: '7CALL50D', function: 'Calling', rx: '769.24375', rxTone: '$F7E', tx: '769.24375', txTone: '$293', mode: 'D', remarks: '700 calling, direct; no encryption', group: '700 MHz (P25)' },
  { name: '7TAC51', function: 'Tactical repeater', rx: '769.14375', rxTone: '$F7E', tx: '799.14375', txTone: '$293', mode: 'D', remarks: '700 tactical repeater', group: '700 MHz (P25)' },
  { name: '7TAC52', function: 'Tactical repeater', rx: '769.64375', rxTone: '$F7E', tx: '799.64375', txTone: '$293', mode: 'D', remarks: '700 tactical repeater', group: '700 MHz (P25)' },
  { name: '7TAC53', function: 'Tactical repeater', rx: '770.14375', rxTone: '$F7E', tx: '800.14375', txTone: '$293', mode: 'D', remarks: '700 tactical repeater', group: '700 MHz (P25)' },
  { name: '7TAC54', function: 'Tactical repeater', rx: '770.64375', rxTone: '$F7E', tx: '800.64375', txTone: '$293', mode: 'D', remarks: '700 tactical repeater', group: '700 MHz (P25)' },
  { name: '2M CALL', function: 'Amateur', rx: '146.520', rxTone: '', tx: '146.520', txTone: '', mode: 'A', remarks: 'Amateur 2 m simplex calling; licensed operators only', group: 'Amateur' },
];
const CH_FIELDS = [['name', 'Channel name / talkgroup'], ['function', 'Function'], ['assignment', 'Assignment'], ['rx', 'RX freq'], ['rxTone', 'RX tone/NAC'], ['tx', 'TX freq'], ['txTone', 'TX tone/NAC'], ['mode', 'Mode A/D/M'], ['zone', 'Zone'], ['num', 'Ch #'], ['remarks', 'Remarks']];
function renderRadio() {
  const chs = mine('channels').sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
  const p = store.get('periods', S.planPid) || currentPeriod();
  $('#tab-radio').innerHTML = `
  <div class="sec"><h3>Channels <span class="gets">→ ICS 205, radio log</span></h3>
    ${chs.map(c => `<div class="chcard" data-ch="${c.id}"><div class="row three">${CH_FIELDS.slice(0, 3).map(([k, l]) => `<label>${l}<input data-cf="${k}" value="${esc(c[k] || '')}"></label>`).join('')}</div>
      <div class="row three">${CH_FIELDS.slice(3, 6).map(([k, l]) => `<label>${l}<input data-cf="${k}" value="${esc(c[k] || '')}"></label>`).join('')}</div>
      <div class="row three">${CH_FIELDS.slice(6, 9).map(([k, l]) => `<label>${l}<input data-cf="${k}" value="${esc(c[k] || '')}"></label>`).join('')}</div>
      <div class="row two" style="grid-template-columns:70px 1fr auto;align-items:end">${CH_FIELDS.slice(9).map(([k, l]) => `<label>${l}<input data-cf="${k}" value="${esc(c[k] || '')}"></label>`).join('')}<button class="small" data-chdel="${c.id}">Remove</button></div></div>`).join('') || '<p class="muted">No channels yet.</p>'}
    <div class="row btns"><button id="chAdd">+ Channel</button><select id="chPreset" style="flex:1"><option value="">Add an interoperability channel…</option>${[...new Set(PRESETS.map(x => x.group))].map(g => `<optgroup label="${g}">${PRESETS.map((x, i) => x.group === g ? `<option value="${i}">${x.name} ${x.rx}${x.function ? ` · ${x.function}` : ''}</option>` : '').join('')}</optgroup>`).join('')}</select></div>
    <p class="hint">Presets are from the Texas Statewide Interoperability Channel Plan (v24.1, March 2024), which uses the national channel names. Your agency must have signed the TSICP MOU with DPS to use them; calling channels carry no encryption. Check the current plan and your radios' programming before assigning.</p></div>
  <div class="sec"><h3>Special instructions <span class="gets">→ ICS 205</span></h3>${p ? `<textarea data-pf="radioNotes" rows="3" placeholder="e.g. Command on TAC 1; all units check in with Staging on arrival; ARES net control at the EOC.">${esc(p.radioNotes || '')}</textarea>` : ''}</div>`;
  $('#chanList').innerHTML = chs.map(c => `<option value="${esc(c.name)}">${esc(c.function || '')}</option>`).join('');
}

// ── forms ────────────────────────────────────────────────────────────────
function rangeOf(sel) {
  const ps = periods();
  if (sel === 'all') {
    const start = Date.parse(S.inc.startedAt || S.inc.createdAt);
    const times = [...mine('log').map(atOf), ...mine('reports').map(tOf), ...mine('roster').map(p => Date.parse(p.checkIn))].filter(Boolean);
    return { from: Math.min(start, ...times), to: Math.max(Date.now(), ...times) + 1, period: { ...(currentPeriod() || {}) }, label: 'Whole incident' };
  }
  if (sel === 'custom') {
    const a = Date.parse($('#rFrom')?.value), b = Date.parse($('#rTo')?.value);
    if (isFinite(a) && isFinite(b) && b > a) return { from: a, to: b, period: periodAt(a) || currentPeriod(), label: 'Custom' };
  }
  const p = (sel && ps.find(x => x.id === sel)) || currentPeriod();
  return { from: pStart(p), to: pEnd(p), period: p, label: `OP ${p.n}` };
}
function ctxFor(sel) {
  const R = rangeOf(sel);
  const rec = meRecord();
  return buildContext({ incident: S.inc, period: R.period, from: R.from, to: R.to, roster: mine('roster'), org: orgOf((R.period || currentPeriod())?.id), log: mine('log'), messages: mine('messages'), requests: mine('requests'), assignments: mine('assignments'), channels: mine('channels'), reports: mine('reports'),
    facilities: loadFacilities(), preparer: { name: me(), position: rec?.position || '', callSign: rec?.callSign || '' } });
}
function renderForms() {
  if (!S.incId || !periods().length) { $('#tab-forms').innerHTML = '<div class="emptyhint">Start an incident first.</div>'; return; }
  const sel = S.range === 'cur' ? currentPeriod().id : S.range;
  const c = ctxFor(sel), st = formStatus(c);
  const ppl = activityPeople(c), msgs = c.msg213;
  const prev = { from: $('#rFrom')?.value, to: $('#rTo')?.value };
  $('#tab-forms').innerHTML = `
  <div class="sec"><label>Forms for<select id="rangeSel">${periods().map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>Operational Period ${p.n} · ${fmtRange(pStart(p), pEnd(p))}</option>`).join('')}
    <option value="all"${sel === 'all' ? ' selected' : ''}>Whole incident so far</option><option value="custom"${sel === 'custom' ? ' selected' : ''}>Custom time range…</option></select></label>
    ${sel === 'custom' ? `<div class="row two"><label>From<input id="rFrom" type="datetime-local" step="60" value="${prev.from || localInput(Date.now() - 12 * H)}"></label><label>To<input id="rTo" type="datetime-local" step="60" value="${prev.to || localInput(Date.now())}"></label></div>` : ''}
    <p class="hint">Prepared by <b>${esc(c.preparer.name || '(set "You are")')}</b>${c.preparer.position ? `, ${esc(c.preparer.position)}` : ''}. Green: ready. Yellow: usable, something to add. Hollow: nothing recorded yet (prints blank).</p></div>
  <div class="row btns" style="margin-bottom:12px"><button class="primary" data-pack="iap">Action Plan (202, 203, 204, 205, 205A, 206, 207, 208)</button><button data-pack="all">Everything</button></div>
  ${FORMS.map(f => `<div class="frm"><span class="dot ${st[f.id].state}"></span><div class="ft">ICS ${f.id} · ${f.title}</div>
    <div class="fb">${f.id === '214' && ppl.length > 1 ? `<select data-who="214"><option value="">Everyone</option>${ppl.map(p => `<option>${esc(p.name)}</option>`).join('')}</select>` : ''}
      ${f.id === '213' && msgs.length > 1 ? `<select data-who="213"><option value="">All messages</option>${msgs.map(m => `<option value="${m.id}">#${m.msgNo || ''} ${esc((m.subject || m.text).slice(0, 30))}</option>`).join('')}</select>` : ''}
      <button class="small" data-form="${f.id}">Open</button></div>
    <div class="fs">${esc(st[f.id].text)}</div></div>`).join('')}
  <p class="hint">Forms open as printable pages laid out like the FEMA ICS forms. Print or save as PDF. Signatures stay on paper. The 214 and 309 come straight from the log: what was posted is what prints, struck entries shown crossed out.</p>`;
}
function openForms(ids, opts = {}) {
  const sel = S.range === 'cur' ? currentPeriod().id : S.range;
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to open the forms.', true); return; }
  w.document.write(packet(ids, ctxFor(sel), opts));
  w.document.close();
}

// ── layout ───────────────────────────────────────────────────────────────
function setTab(t) {
  $$('.otabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const p of ['people', 'org', 'assign', 'plan', 'radio', 'forms']) $(`#tab-${p}`).classList.toggle('hidden', p !== t);
  if (t === 'org') renderOrg();
  if (t === 'forms') renderForms();
  if (t === 'assign') renderAssign();
}
function setMob(m) {
  document.body.classList.remove('mob-feed', 'mob-people', 'mob-org', 'mob-assign', 'mob-plan', 'mob-radio', 'mob-forms');
  document.body.classList.add(`mob-${m}`);
  $$('.mobtabs [data-mob]').forEach(b => b.classList.toggle('on', b.dataset.mob === m));
  if (m !== 'feed') setTab(m);
}
function renderOpChip() {
  const cur = currentPeriod();
  if (!cur) { $('#opChip').textContent = 'OP –'; return; }
  const over = Date.now() >= pEnd(cur);
  $('#opChip').textContent = over ? `OP ${cur.n} ended · start next?` : `OP ${cur.n} · until ${hm(pEnd(cur))} ${zoneAbbr(pEnd(cur))}`;
  $('#opChip').style.borderColor = over ? 'rgba(255,59,92,.7)' : '';
}
function renderFlow() { const el = $('#wflow'); if (el) el.innerHTML = S.inc ? workflowHTML(S.inc, { esc, compact: true }) : ''; }
function renderAll(scroll) { renderFlow(); renderIncSel(); renderOpChip(); renderFeed(scroll); renderPeople(); renderOrg(); renderAssign(); renderPlan(); renderRadio(); renderForms(); renderComposerHint(); }

// ── wire up ──────────────────────────────────────────────────────────────
function wire() {
  $('#composer').addEventListener('submit', post);
  $('#cText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); post(); } if (e.key === 'Escape') cancelCompose(); });
  $('#cText').addEventListener('input', () => { const pa = $('#cText').value.startsWith('@') && parseAt($('#cText').value); $('#cHint').innerHTML = pa?.to ? `Message to <b>${esc(pa.to)}</b>, filed as an ICS 213.` : ''; if (!pa) renderComposerHint(); });
  $('#cAt').addEventListener('change', renderComposerHint);
  $$('.kinds [data-kind]').forEach(b => b.addEventListener('click', () => { setKind(b.dataset.kind); $('#cText').focus(); }));
  $('#cHint').addEventListener('click', (e) => { if (e.target.id === 'cancelReply' || e.target.id === 'cancelEdit') { e.preventDefault(); cancelCompose(); } });
  $('#feed').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) entryAction(b.closest('[data-id]').dataset.id, b.dataset.a); });
  for (const id of ['#fq', '#showReports', '#onlyKey']) $(id).addEventListener('input', () => renderFeed());
  $('#fPer').addEventListener('change', (e) => { saveLogView({ per: e.target.value }); renderFeed(true); });
  $('#fView').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) { saveLogView({ view: b.dataset.view }); renderFeed(true); } });
  $('#fSecs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sec]'); if (!b) return;
    const k = b.dataset.sec, hide = new Set(logView().hide);
    if (k === '*') hide.clear(); else hide.has(k) ? hide.delete(k) : hide.add(k);
    saveLogView({ hide: [...hide] }); renderFeed(true);
  });
  $('#feed').addEventListener('click', (e) => { const b = e.target.closest('[data-hidesec]'); if (b) { saveLogView({ hide: [...new Set([...logView().hide, b.dataset.hidesec])] }); renderFeed(); } });
  initSplit();
  $('#me').addEventListener('change', () => setMe(me()));
  $('#me').addEventListener('input', renderComposerHint);

  $('#incSel').addEventListener('change', (e) => selectIncident(e.target.value));
  $('#btnNewInc').addEventListener('click', () => openIncModal(true));
  $('#btnEditInc').addEventListener('click', () => openIncModal(!S.inc));
  $('#inc_save').addEventListener('click', () => saveIncident());
  $('#inc_go').addEventListener('click', () => saveIncident(true));
  $('#inc_type').addEventListener('change', incFlowHint);
  $('#inc_cancel').addEventListener('click', () => $('#incModal').classList.add('hidden'));
  document.addEventListener('click', (e) => { if (e.target.closest('[data-startinc]')) openIncModal(true); });
  $('#opChip').addEventListener('click', openOpModal);
  $('#op_close').addEventListener('click', () => $('#opModal').classList.add('hidden'));
  $('#opModal').addEventListener('click', (e) => { if (e.target.id === 'opModal') $('#opModal').classList.add('hidden'); });
  $('#op_next').addEventListener('click', () => { $('#opModal').classList.add('hidden'); startNextPeriod(); });
  $('#opList').addEventListener('change', (e) => {
    const row = e.target.closest('[data-p]'), t = Date.parse(e.target.value); if (!row || !isFinite(t)) return;
    try { const n = retime(S.incId, row.dataset.p, 'ps' in e.target.dataset ? { start: t } : { end: t }); if (n > 1) toast('Neighboring Operational Periods moved to stay back to back.'); }
    catch (err) { toast(esc(err.message), true); }
    openOpModal(); renderAll();
  });
  $('#opQuick').addEventListener('click', (e) => { const b = e.target.closest('[data-at]'); if (b) { const t = nextClock(+b.dataset.at); if (t) $('#op_change').value = localInput(t); } });
  $('#op_lineup').addEventListener('click', () => {
    const t = Date.parse($('#op_change').value), cur = currentPeriod();
    try { lineUp(S.incId, cur.id, t, +$('#op_hours').value); toast(`Operational Period ${cur.n} now ends ${fullT(t)}; each period after runs ${+$('#op_hours').value || 12} hours.`); }
    catch (err) { toast(esc(err.message), true); }
    openOpModal(); renderAll();
  });

  $$('.otabs [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $$('.mobtabs [data-mob]').forEach(b => b.addEventListener('click', () => setMob(b.dataset.mob)));

  const side = $('#side');
  const tyRedraw = () => { const b = $('#p_tybody'); if (b) b.innerHTML = typingHTML(S.typ, $('#p_type')?.value || ''); };
  bindTyping($('#tab-people'), new Proxy({}, { get: (_, k) => S.typ[k], set: (_, k, v) => { S.typ[k] = v; return true; } }), tyRedraw);
  $('#tab-people').addEventListener('change', (e) => {
    if (e.target.id === 'p_type' && !S.typ.listId) tyRedraw();
    if (e.target.id === 'p_personnel' && (S.typ.values.personnel === '' || S.typ.values.personnel == null || S.typ.values.personnel === S.typ._pp)) { S.typ.values.personnel = e.target.value === '' ? '' : +e.target.value; S.typ._pp = S.typ.values.personnel; tyRedraw(); }
  });
  side.addEventListener('click', (e) => {
    const t = e.target, d = t.dataset;
    if (d.pk) { S.personKind = d.pk; S.editPerson = null; S.typFor = null; renderPeople(); }
    else if (t.id === 'p_save') savePerson();
    else if (t.id === 'p_cancel') { S.editPerson = null; S.typFor = null; renderPeople(); }
    else if (d.pme) { setMe(store.get('roster', d.pme).name); toast('Entries will be credited to you.'); }
    else if (d.pout) { store.put('roster', { id: d.pout, checkOut: new Date().toISOString() }); renderPeople(); renderFeed(); renderForms(); }
    else if (d.pedit) { const p = store.get('roster', d.pedit); S.editPerson = p.id; S.personKind = p.kind === 'resource' ? 'resource' : 'person'; renderPeople(); }
    else if (t.id === 'addObj') addObjective();
    else if (d.delobj != null) { const p = store.get('periods', S.planPid); const o = [...(p.objectives || [])]; o.splice(+d.delobj, 1); store.put('periods', { id: p.id, objectives: o }); renderPlan(); renderForms(); }
    else if (t.id === 'draftSit') { const ta = $('[data-pf="situation"]'); ta.value = autoSituation(ctxFor(S.planPid)); savePlanField('situation', ta.value); }
    else if (t.id === 'chAdd') { store.put('channels', { incidentId: S.incId, order: mine('channels').length }); renderRadio(); }
    else if (d.chdel) { store.remove('channels', d.chdel); renderRadio(); renderForms(); }
    else if (d.form) { const who = t.closest('.frm').querySelector('[data-who]'); openForms([d.form], who?.value ? { [d.form]: d.form === '214' ? { person: who.value } : { id: who.value } } : {}); }
    else if (d.pack) openForms(d.pack === 'iap' ? ['202', '203', '204', '205', '205A', '206', '207', '208'] : FORMS.map(f => f.id));
    else if (d.oform) { const keep = S.range; S.range = orgPid(); openForms([d.oform]); S.range = keep; }
    else if (d.oadd) { const r = store.put('org', { incidentId: S.incId, periodId: orgPid(), position: d.oadd, name: '', exercise: !!S.inc?.exercise }); renderOrg(); $(`.oin[data-oid="${r.id}"]`)?.focus(); }
    else if (d.orm) { store.remove('org', d.orm); renderOrg(); renderForms(); }
    else if (d.oplan) planNextPeriod();
    else if (d.gnew) { const n = recs0().filter(o => o.section === d.gnew && o.unit).length; const r = store.put('org', { incidentId: S.incId, periodId: orgPid(), position: 'Group Supervisor', name: '', unit: n ? `New group ${n + 1}` : 'New group', section: d.gnew, exercise: !!S.inc?.exercise }); renderOrg(); const i = $(`.ogn[data-unit="${CSS.escape(r.unit)}"]`); i?.focus(); i?.select(); }
    else if (d.gmem) { const r = store.put('org', { incidentId: S.incId, periodId: orgPid(), position: 'Group Member', name: '', unit: d.gmem, section: d.sec, exercise: !!S.inc?.exercise }); renderOrg(); $(`.oin[data-oid="${r.id}"]`)?.focus(); }
    else if (d.grm) { const rs = recs0().filter(o => o.section === d.sec && o.unit === d.grm); if (!rs.some(o => o.name) || confirm(`Remove ${d.grm} and its ${rs.filter(o => o.name).length} people from this period's chart?`)) { for (const o of rs) store.remove('org', o.id); renderOrg(); renderForms(); } }
    else if (d.ointel) { store.put('periods', { id: orgPid(), intel: true }); renderOrg(); }
    else if (t.id === 'a_save') saveAssignment();
    else if (t.id === 'a_cancel') { S.editAsg = null; S.asgPre = null; renderAssign(); }
    else if (d.astep) stepAssignment(d.astep);
    else if (d.aedit) { S.editAsg = d.aedit; renderAssign(); $('#tab-assign').scrollTop = 0; }
    else if (d.acancel) { if (confirm('Cancel this assignment? It stays in the record as cancelled.')) stepAssignment(d.acancel, 'cancelled'); }
  });
  side.addEventListener('keydown', (e) => { if (e.target.id === 'newObj' && e.key === 'Enter') { e.preventDefault(); addObjective(); } });
  side.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.pf) savePlanField(t.dataset.pf, t.type === 'checkbox' ? t.checked : t.value);
    if (t.dataset.cf) saveChannel(t.closest('[data-ch]').dataset.ch, t.dataset.cf, t.value);
  });
  side.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.need && t.checked) {
      const r = store.get('reports', t.dataset.need);
      if (r && !$('#a_work').value.trim()) $('#a_work').value = `${typeOf(r.type).label}${r.narrative ? `: ${r.narrative}` : ''} (field report #${r.seq})`;
      if (r && !$('#a_loc').value.trim()) $('#a_loc').value = r.location || '';
    }
    if (t.id === 'planP') { S.planPid = t.value; renderPlan(); }
    else if (t.id === 'orgPer') { S.orgPid = t.value; renderOrg(); }
    else if (t.classList.contains('oin')) saveOrgName(t);
    else if (t.classList.contains('ogn')) { const nu = t.value.trim(); if (nu && nu !== t.dataset.unit) { store.putMany('org', recs0().filter(o => o.section === t.dataset.sec && o.unit === t.dataset.unit).map(o => ({ ...o, unit: nu }))); } renderOrg(); renderForms(); }
    else if (t.classList.contains('oag')) { store.put('org', { id: t.dataset.oid, agency: t.value.trim() }); renderForms(); }
    else if (t.classList.contains('oesf')) { store.put('org', { id: t.dataset.oid, esf: t.value }); renderForms(); }
    else if (t.dataset.pf === 'sspRequired') { store.put('periods', { id: S.planPid, sspRequired: t.checked }); renderPlan(); renderForms(); }
    else if (t.id === 'p_position' && t.value === 'Other') { /* free choice kept */ }
    else if (t.id === 'chPreset' && t.value !== '') { store.put('channels', { incidentId: S.incId, order: mine('channels').length, ...PRESETS[+t.value] }); renderRadio(); renderForms(); }
    else if (t.id === 'rangeSel') { S.range = t.value; renderForms(); }
    else if (t.id === 'rFrom' || t.id === 'rTo') renderForms();
  });
  store.on('reports', () => { renderFeed(); renderForms(); renderAssign(); });
  store.on('incidents', renderIncSel);
  store.on('messages', () => { renderFeed(); renderForms(); });
  store.on('org', () => { if (!document.activeElement?.closest('#tab-org')) renderOrg(); });
  store.on('log', () => { renderFeed(); renderForms(); renderFlow(); });
  for (const c of ['areas', 'roster', 'assignments', 'meetings']) store.on(c, renderFlow);
  setInterval(renderOpChip, 60000);
}
// ── resizable split: drag the line; drag to an edge to collapse that side ──
const SIDE_DEFAULT = 430, SIDE_MIN = 260, FEED_MIN = 320, SNAP = 140;
function applySplit(v = store.settings().opsSplit || {}) {
  document.body.classList.toggle('side-min', v.min === 'side');
  document.body.classList.toggle('feed-min', v.min === 'feed');
  const w = Math.max(SIDE_MIN, Math.min(v.w || SIDE_DEFAULT, innerWidth - FEED_MIN - 7));
  $('.olayout').style.setProperty('--sideW', v.w ? `${w}px` : '');
  $('#split').setAttribute('aria-valuenow', String(w));
}
function setSplit(v) { store.saveSettings({ opsSplit: { ...(store.settings().opsSplit || {}), ...v } }); applySplit(); renderFeed(); }
function initSplit() {
  const sp = $('#split');
  sp.addEventListener('pointerdown', (e) => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); document.body.classList.add('dragging');
    const move = (ev) => {
      const x = Math.max(0, Math.min(innerWidth, ev.clientX)), side = innerWidth - x - 4;
      // Past the snap point on either edge the side collapses to a rail.
      if (side < SNAP) { document.body.classList.add('side-min'); document.body.classList.remove('feed-min'); sp.dataset.min = 'side'; delete sp.dataset.w; return; }
      if (x < SNAP + 60) { document.body.classList.add('feed-min'); document.body.classList.remove('side-min'); sp.dataset.min = 'feed'; delete sp.dataset.w; return; }
      document.body.classList.remove('side-min', 'feed-min'); sp.dataset.min = '';
      const w = Math.max(SIDE_MIN, Math.min(side, innerWidth - FEED_MIN - 7));
      sp.dataset.w = w; $('.olayout').style.setProperty('--sideW', `${w}px`);
    };
    const up = () => {
      sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up);
      document.body.classList.remove('dragging');
      setSplit({ ...(sp.dataset.w ? { w: +sp.dataset.w } : {}), min: sp.dataset.min || null });
      delete sp.dataset.w; delete sp.dataset.min;
    };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
  });
  sp.addEventListener('dblclick', () => setSplit({ w: null, min: null }));
  sp.addEventListener('keydown', (e) => {
    const v = store.settings().opsSplit || {}, w = v.w || SIDE_DEFAULT;
    if (e.key === 'ArrowLeft') { e.preventDefault(); setSplit(v.min === 'side' ? { min: null } : v.min === 'feed' ? {} : { w: Math.min(w + 40, innerWidth - FEED_MIN - 7) }); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setSplit(v.min === 'feed' ? { min: null } : v.min === 'side' ? {} : w - 40 < SIDE_MIN ? { min: 'side' } : { w: w - 40 }); }
    if (e.key === 'Home') setSplit({ min: 'feed' }); if (e.key === 'End') setSplit({ min: 'side' });
  });
  $('#railSide').addEventListener('click', () => setSplit({ min: null }));
  $('#railFeed').addEventListener('click', () => setSplit({ min: null }));
  addEventListener('resize', () => applySplit());
  applySplit();
}
const chPending = new Map();
function saveChannel(id, k, v) {
  clearTimeout(chPending.get(id + k));
  chPending.set(id + k, setTimeout(() => saveChannelNow(id, k, v), 350));
}
const saveChannelNow = ((id, k, v) => { store.put('channels', { id, [k]: v }); $('#chanList').innerHTML = mine('channels').map(c => `<option value="${esc(c.name || '')}"></option>`).join(''); renderForms(); });
function addObjective() {
  const v = $('#newObj').value.trim(); if (!v) return;
  const p = store.get('periods', S.planPid);
  store.put('periods', { id: p.id, objectives: [...(p.objectives || []), v] });
  renderPlan(); renderForms(); $('#newObj').focus();
}

// ── boot ─────────────────────────────────────────────────────────────────
{ const st = store.settings(); $('#me').value = st.operator || (st.meFromProfile !== false ? profile().name : '') || ''; }
wire();
setKind('update');
{
  const want = new URL(location.href).searchParams.get('incident');
  const all = incidents();
  const pick = all.find(i => i.id === want) || all.find(i => i.id === store.settings().lastIncident) || all.find(i => i.status !== 'closed') || all[0];
  if (pick) selectIncident(pick.id); else renderAll();  // no incident: show the empty log, never open the form on its own
  const q = new URL(location.href).searchParams;
  if (q.get('new') === '1') { S.newExercise = q.get('exercise') === '1'; openIncModal(true); S.newExercise = false; }
  const ht = location.hash.slice(1);
  if (['assign', 'org', 'plan', 'forms', 'radio'].includes(ht)) { setTab(ht); setMob(ht); }
  const need = q.get('assign');
  if (need && S.incId) { const r = store.get('reports', need); if (r) { S.asgPre = { needs: [r.id], work: `${typeOf(r.type).label}${r.narrative ? `: ${r.narrative}` : ''} (field report #${r.seq})`, location: r.location || '' }; setTab('assign'); setMob('assign'); renderAssign(); } }
}
mountShell({ module: 'ops' });
