// Readiness page: qualification dates and required qualifications, on-call
// shifts and minimum staffing, training and exercise attendance with hours,
// callouts with responses and escalation, and opt-in live location. All of
// it lives on the shared server and is seen only by your own agency.
/* global maplibregl */
import { esc } from './store.js';
import * as R from './rolelib.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { when } from './when.js';
import { QUALS, PERSON_STATUS } from './invlib.js';
import { buildStyle } from './mapview.js';
import {
  DAY, SEVERITY, TRAIN_KINDS, ATTEND, OPTION_SETS, qualState, qualAlerts, missingRequired, occurrences, onCallAt, coverageAt, staffingGaps, ruleLabel,
  trainHours, hoursByPerson, attendSummary, grantsFromTraining, recipients, calloutStatus, calloutText, phoneDigits, smsLink, mailLink, locAge, locStale, miles, shouldSend, csv,
  readParams, sheetRows,
} from './readinesslib.js';

mountShell({ module: 'readiness' });
/* global qrcode */
const ASK = readParams(location.search);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, people: [], defs: [], rules: [], shifts: [], trainings: [], callouts: [], locs: [], me: null, tab: 'today', form: null, edit: null, open: null, offline: false, busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const canEdit = () => !S.offline && R.canEdit(S.cur, 'people');
const mineId = () => S.cur?.agency_id;
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const EX = '<span class="cltag ex">EX</span>';
const opts = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const pname = (id) => S.people.find(p => p.id === id)?.name || 'Removed person';
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const localDay = (t = Date.now()) => localInput(t).slice(0, 10);
const dt = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const tm = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayName = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
const stamp = () => new Date().toISOString();
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }
const allQuals = () => [...new Set([...S.defs.map(d => d.code), ...Object.keys(QUALS), ...S.people.flatMap(p => p.quals || [])])].sort();
const allGroups = () => [...new Set(S.people.flatMap(p => p.groups || []).concat(S.rules.map(r => r.grp).filter(Boolean)))].sort();
const qualLabel = (k) => S.defs.find(d => d.code === k)?.label || QUALS[k]?.label || '';
const STATE_C = { ok: '#2ee6a6', soon: '#ffd23f', expired: '#ff3b5c', nodate: '#6b7a8c' };

$('#note').innerHTML = `<b>Shared server.</b> <span>Stored on the shared server and seen only by members of your own agency. Agencies you share inventory with do not see any of this page.</span>`;

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) { renderWho(); return; }
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur) { renderWho(); return; }
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [people, defs, rules, shifts, trainings, callouts, locs, me] = await Promise.all([
      C.select('people', x => live(x).order('name')), C.select('qual_defs', x => live(x).order('code')), C.select('readiness_rules', live),
      C.select('shifts', live), C.select('trainings', x => live(x).order('starts')), C.select('callouts', x => live(x).order('created_at', { ascending: false }).limit(60)),
      C.select('locations', x => x.eq('agency_id', a)), C.rpc('my_person').catch(() => []),
    ]);
    Object.assign(S, { people, defs, rules, shifts, trainings, callouts, locs, me: (me || []).find(p => p.agency_id === a) || null, offline: false });
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. Readiness needs the connection; nothing here is kept offline.</p>`; hideTabs(); return; }
  render();
  await handleAsk();
  const h = location.hash.match(/callout=([\w-]+)/); if (h && S.callouts.some(c => c.id === h[1])) { S.open = h[1]; setTab('callouts'); renderCallouts(); history.replaceState(null, '', location.pathname); }
}

function renderWho() {
  if (!S.user) { $('#who').innerHTML = `<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use Readiness.${ASK.checkin ? ' Then scan the check-in code again.' : ''}</p></div>`; hideTabs(); return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`; hideTabs(); return; }
  const act = S.list.filter(m => m.status === 'active');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}${S.me ? ` · you are ${esc(S.me.name)} on the roster` : ' · no person on the roster has your email'}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); $('#mine').innerHTML = ''; }
function render() {
  renderWho(); if (!S.cur) return;
  setTab(S.tab);
  renderMine(); renderToday(); renderPeople(); renderSetup(); renderOncall(); renderTrainings(); renderHours(); renderCallouts(); renderLocs();
}

// ── callouts sent to me ────────────────────────────────────────────────
function renderMine() {
  const L = S.me ? S.callouts.filter(c => !c.closed_at && (c.recipients || []).includes(S.me.id)) : [];
  $('#mine').innerHTML = L.map(c => { const my = c.responses?.[S.me.id], sv = SEVERITY[c.severity];
    return `<div class="rdmine" style="--c:${sv.color}"><div><b>${c.exercise ? EX : ''}${esc(sv.label)}: ${esc(c.title)}</b><span class="meta">${esc(when(c.created_at))}</span>${c.body ? `<p>${esc(c.body)}</p>` : ''}</div>
      <div class="btns">${c.options.map(o => `<button class="small${my?.r === o ? ' primary' : ''}" data-answer="${c.id}" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}${c.options.includes('Responding') ? `<label class="rdeta">ETA min<input type="number" min="0" step="5" id="eta-${c.id}" value="${esc(my?.eta ?? '')}"></label>` : ''}</div>
      ${my ? `<p class="meta">You answered ${esc(my.r)} ${esc(when(my.at))}.</p>` : ''}</div>`; }).join('');
}

// ── today ──────────────────────────────────────────────────────────────
function renderToday() {
  const now = Date.now(), on = onCallAt(S.shifts, now), cov = coverageAt(S.people, S.shifts, S.rules, S.defs, now);
  const gaps = staffingGaps(S.people, S.shifts, S.rules, S.defs, now, now + 7 * DAY), alerts = qualAlerts(S.people, S.defs, now), miss = missingRequired(S.people, S.rules, S.defs, now);
  const g24 = gaps.filter(g => g.from < now + DAY), openC = S.callouts.filter(c => !c.closed_at), next = S.trainings.filter(t => Date.parse(t.ends) >= now).slice(0, 4);
  const bad = cov.filter(c => c.short).length + alerts.filter(a => a.state === 'expired').length + openC.filter(c => calloutStatus(c, now).escalate).length;
  $('#tnToday').textContent = bad ? `(${bad})` : '';
  const onP = S.people.filter(p => on.has(p.id));
  $('#today').innerHTML = `<div class="rdgrid">
    <div class="clsec"><h2>On call now <span class="meta">${onP.length}</span></h2>${onP.length ? `<p>${onP.map(p => `<span class="chip">${esc(p.name)}${p.status === 'unavailable' ? ' (unavailable)' : ''}</span>`).join(' ')}</p>` : '<p class="hint">No one is on a shift right now. Add shifts on the On call tab.</p>'}
      ${cov.length ? `<table class="cltab"><tr><th>Minimum</th><th class="num">On call</th><th class="num">Needed</th></tr>${cov.map(c => `<tr class="${c.short ? 'rdbad' : ''}"><td>${esc(ruleLabel(c.rule))}</td><td class="num">${c.have}</td><td class="num">${c.need}</td></tr>`).join('')}</table>` : '<p class="hint">No minimum staffing rules yet (People and qualifications, then Qualification rules).</p>'}</div>
    <div class="clsec"><h2>Staffing gaps, next 24 hours <span class="meta">${g24.length}</span></h2>${g24.length ? g24.map(g => `<p class="rdgap"><b>${esc(dt(g.from))} to ${esc(dt(g.to))}</b> ${esc(ruleLabel(g.rule))}: ${g.have} of ${g.need}</p>`).join('') : `<p class="hint">${S.rules.some(r => r.kind === 'min') ? 'Every minimum is met for the next 24 hours.' : 'Set a minimum to check for gaps.'}</p>`}${gaps.length > g24.length ? `<p class="hint">${gaps.length - g24.length} more in the next 7 days on the <a href="#" data-gotab="oncall">On call tab</a>.</p>` : ''}</div>
    <div class="clsec"><h2>Callouts open <span class="meta">${openC.length}</span></h2>${openC.length ? openC.map(c => { const s = calloutStatus(c, now); return `<p>${c.exercise ? EX : ''}<a href="#" data-gocall="${c.id}"><b>${esc(c.title)}</b></a> <span class="meta">${s.answered} of ${s.total} answered · ${esc(when(c.created_at))}</span>${s.escalate ? ` <span class="rdesc">${s.none.length} not answered: escalate</span>` : ''}</p>`; }).join('') : '<p class="hint">None.</p>'}</div>
    <div class="clsec"><h2>Qualifications <span class="meta">${alerts.length + miss.length}</span></h2>${alerts.slice(0, 10).map(a => `<p>${pill(STATE_C[a.state], a.state === 'expired' ? 'Expired' : a.state === 'soon' ? 'Due soon' : 'No date')} <b>${esc(a.person.name)}</b> ${esc(a.code)}${a.expires ? ` <span class="meta">${a.state === 'expired' ? 'expired' : 'expires'} ${esc(a.expires)}</span>` : ''}</p>`).join('')}${miss.slice(0, 8).map(m => `<p>${pill('#ff9f1c', m.why === 'expired' ? 'Required, expired' : 'Required, missing')} <b>${esc(m.person.name)}</b> ${esc(m.qual)}${m.grp ? ` <span class="meta">for ${esc(m.grp)}</span>` : ''}</p>`).join('')}${!alerts.length && !miss.length ? '<p class="hint">Nothing expired, due soon, or missing.</p>' : ''}</div>
    <div class="clsec"><h2>Coming up</h2>${next.length ? next.map(t => `<p>${t.kind === 'exercise' ? EX : ''}<b>${esc(t.title)}</b> <span class="meta">${esc(TRAIN_KINDS[t.kind])} · ${esc(dt(t.starts))}${t.location ? ` · ${esc(t.location)}` : ''} · ${attendSummary(t).attending + attendSummary(t).invited} invited</span></p>`).join('') : '<p class="hint">No training or exercises planned.</p>'}</div>
  </div>`;
}

// ── people ─────────────────────────────────────────────────────────────
function renderPeople() {
  const ed = canEdit(), now = Date.now(), fg = $('#pGrp').value, show = $('#pShow').value, fk = $('#pKind').value;
  const alertIds = new Set(qualAlerts(S.people, S.defs, now).filter(a => a.state !== 'nodate').map(a => a.person.id)), missIds = new Set(missingRequired(S.people, S.rules, S.defs, now).map(m => m.person.id));
  $('#tnPeople').textContent = S.people.length ? `(${S.people.length})` : '';
  $('#peopleBtns').innerHTML = `${ed ? '<button class="small primary" data-add="person">+ Person</button>' : ''}<button class="small" data-csv="people">CSV</button>`;
  $('#pGrp').innerHTML = `<option value="">All</option>${allGroups().map(g => `<option${g === fg ? ' selected' : ''}>${esc(g)}</option>`).join('')}`;
  const L = S.people.filter(p => (!fk || (p.kind || 'staff') === fk) && (!fg || (p.groups || []).includes(fg)) && (!show || (show === 'alerts' ? alertIds.has(p.id) : missIds.has(p.id))));
  $('#people').innerHTML = L.map(p => { const on = S.open === p.id, st = (p.quals || []).map(k => qualState(p, k, S.defs, now)), worst = st.find(s => s.state === 'expired') ? 'expired' : st.find(s => s.state === 'soon') ? 'soon' : 'ok';
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${missIds.has(p.id) ? '#ff9f1c' : STATE_C[worst]}" data-open="${p.id}"><div class="ch"><div class="am"><b>${esc(p.name)}${p.kind === 'volunteer' ? ' <span class="chip vk">Volunteer</span>' : ''}</b><span class="chips">${(p.groups || []).map(g => `<span class="chip g">${esc(g)}</span>`).join('')}${st.map(s => `<span class="chip" style="border-color:${STATE_C[s.state]}" title="${esc(qualLabel(s.code))}${s.expires ? ` · expires ${esc(s.expires)}` : ''}">${esc(s.code)}</span>`).join('')}</span></div>${pill('#6b7a8c', PERSON_STATUS[p.status] || p.status)}</div>
      ${on ? `<div class="cd">${p.phone ? `<p class="meta">Phone: <a href="tel:${esc(phoneDigits(p.phone) || p.phone)}">${esc(p.phone)}</a></p>` : ''}${p.email ? `<p class="meta">Email: ${esc(p.email)}</p>` : '<p class="meta">No email: this person cannot answer callouts in the app.</p>'}
        ${st.length ? `<table class="cltab rdq"><tr><th>Qualification</th><th>Issued</th><th>Expires</th><th>State</th></tr>${st.map(s => `<tr><td><b>${esc(s.code)}</b> <span class="meta">${esc(qualLabel(s.code))}</span></td><td>${ed ? `<input type="date" data-qd="${p.id}" data-code="${esc(s.code)}" data-f="issued" value="${esc(s.issued)}">` : esc(s.issued)}</td><td>${ed ? `<input type="date" data-qd="${p.id}" data-code="${esc(s.code)}" data-f="expires" value="${esc(p.qual_dates?.[s.code]?.expires || '')}" placeholder="${esc(s.expires)}">` : esc(s.expires)}${ed && s.expires && !p.qual_dates?.[s.code]?.expires ? `<span class="meta"> ${esc(s.expires)} from the issue date</span>` : ''}</td><td>${pill(STATE_C[s.state], s.state === 'ok' ? 'Current' : s.state === 'soon' ? `${s.daysLeft} days left` : s.state === 'expired' ? 'Expired' : 'Needs a date')}</td></tr>`).join('')}</table>` : ''}
        ${p.notes ? `<p class="meta">${esc(p.notes)}</p>` : ''}${ed ? `<div class="btns"><button class="small" data-pedit="${p.id}">Edit</button><button class="small ghost danger" data-pdel="${p.id}">Remove</button></div>` : ''}</div>` : ''}</div>`; }).join('') || `<p class="hint">${S.people.length ? 'No one matches.' : 'No people yet. Add them here or on the Resource Inventory page.'}</p>`;
}
function openPerson(p = null) {
  closeForm(); setTab('people'); S.form = 'person'; S.edit = p?.id || null;
  const f = $('#f-person'), v = (k) => esc(p?.[k] ?? '');
  f.innerHTML = `<h3>${p ? `Edit ${esc(p.name)}` : 'Person'}</h3>
    <div class="row" style="grid-template-columns:1.4fr 1fr 1.4fr 1fr"><label>Name<input id="p_name" value="${v('name')}" autocomplete="off"></label><label>Phone<input id="p_phone" type="tel" value="${v('phone')}"></label><label>Email (to answer callouts)<input id="p_email" type="email" value="${v('email')}" autocomplete="off"></label><label>Status<select id="p_st">${opts(PERSON_STATUS, p?.status || 'available')}</select></label></div>
    <div class="row" style="grid-template-columns:1fr 3fr"><label>Kind<select id="p_kind">${opts({ staff: 'Staff', volunteer: 'Volunteer' }, p?.kind || 'staff')}</select></label><p class="hint" style="align-self:end">Volunteers also show on the <a href="volunteers.html">Volunteers</a> page, with their status, background check and hours.</p></div>
    <div class="row" style="grid-template-columns:1fr 1.5fr"><label>Groups (commas)<input id="p_grp" list="dlGrp" value="${esc((p?.groups || []).join(', '))}" placeholder="Swiftwater, EOC, Engine 1"></label><label>Qualifications (commas)<input id="p_q" list="dlQual" value="${esc((p?.quals || []).join(', '))}" placeholder="EMT, SWT, FFT2"></label></div>
    <datalist id="dlGrp">${allGroups().map(g => `<option value="${esc(g)}">`).join('')}</datalist><datalist id="dlQual">${allQuals().map(g => `<option value="${esc(g)}">${esc(qualLabel(g))}</option>`).join('')}</datalist>
    <label>Notes<input id="p_notes" value="${v('notes')}"></label><p class="hint">Dates for each qualification go on the person's card once saved.</p>${saveBtns(p ? 'Save' : 'Add person')}`;
  f.classList.remove('hidden'); $('#p_name').focus();
}
const splitList = (s) => [...new Set(String(s || '').split(',').map(x => x.trim()).filter(Boolean))];
const saveBtns = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;

function renderSetup() {
  const ed = canEdit();
  $('#setupBody').innerHTML = `<h3>Qualifications</h3><p class="hint">How long each lasts from its issue date, and how many days ahead to warn.</p>
    <table class="cltab"><tr><th>Code</th><th>Name</th><th class="num">Valid (months)</th><th class="num">Warn (days)</th>${ed ? '<th></th>' : ''}</tr>${S.defs.map(d => `<tr><td><b>${esc(d.code)}</b></td><td>${esc(d.label)}</td><td class="num">${d.months ?? 'No expiry'}</td><td class="num">${d.remind_days}</td>${ed ? `<td><button class="small ghost danger" data-ddel="${d.id}">Remove</button></td>` : ''}</tr>`).join('')}
    ${ed ? `<tr><td><input id="d_code" list="dlQual2" placeholder="EMT"></td><td><input id="d_label" placeholder="EMT-Basic"></td><td><input id="d_months" type="number" min="1" step="1" placeholder="24"></td><td><input id="d_remind" type="number" min="0" step="1" value="30"></td><td><button class="small primary" id="bDef">Add</button></td></tr>` : ''}</table>
    <datalist id="dlQual2">${allQuals().map(g => `<option value="${esc(g)}">${esc(qualLabel(g))}</option>`).join('')}</datalist>
    <h3>Rules</h3><p class="hint">Required: everyone in a group (or everyone) must hold a qualification. Minimum: how many must be on call, team-wide, in a group, or holding a qualification.</p>
    <table class="cltab"><tr><th>Rule</th><th>Group</th><th>Qualification</th><th class="num">Minimum</th>${ed ? '<th></th>' : ''}</tr>${S.rules.map(r => `<tr><td>${r.kind === 'min' ? 'Minimum on call' : 'Required'}</td><td>${esc(r.grp || 'Everyone')}</td><td>${esc(r.qual || 'Any')}</td><td class="num">${r.kind === 'min' ? r.min : ''}</td>${ed ? `<td><button class="small ghost danger" data-rudel="${r.id}">Remove</button></td>` : ''}</tr>`).join('')}
    ${ed ? `<tr><td><select id="u_kind"><option value="min">Minimum on call</option><option value="require">Required</option></select></td><td><input id="u_grp" list="dlGrp2" placeholder="Everyone"></td><td><input id="u_qual" list="dlQual2" placeholder="Any"></td><td><input id="u_min" type="number" min="0" step="1" value="2"></td><td><button class="small primary" id="bRule">Add</button></td></tr>` : ''}</table>
    <datalist id="dlGrp2">${allGroups().map(g => `<option value="${esc(g)}">`).join('')}</datalist>`;
}

// ── on call ────────────────────────────────────────────────────────────
function renderOncall() {
  const ed = canEdit(), now = Date.now(), start = new Date(); start.setHours(0, 0, 0, 0);
  const on = onCallAt(S.shifts, now), gaps = staffingGaps(S.people, S.shifts, S.rules, S.defs, now, now + 7 * DAY);
  $('#tnOncall').textContent = on.size ? `(${on.size} now)` : '';
  $('#oncallBtns').innerHTML = `${ed ? '<button class="small primary" data-add="shift">+ Shift</button>' : ''}<button class="small" data-csv="shifts">CSV</button>`;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const f = start.getTime() + i * DAY, t = f + DAY;
    const occ = S.shifts.flatMap(s => occurrences(s, f, t)).sort((a, b) => a.starts - b.starts);
    const g = gaps.filter(x => x.from < t && x.to > f);
    days.push(`<div class="clgrp"><h3>${esc(dayName(f))} <span>${occ.length} on call${g.length ? ` · <b class="rdesc">${g.length} gap${g.length > 1 ? 's' : ''}</b>` : ''}</span></h3>${occ.map(o => `<div class="rdshift${o.starts <= now && o.ends > now ? ' now' : ''}"><b>${esc(pname(o.shift.person_id))}</b><span class="meta">${esc(tm(o.starts))} to ${esc(o.ends - o.starts >= DAY ? dt(o.ends) : tm(o.ends))}${o.shift.repeat ? ` · repeats ${esc(o.shift.repeat)}${o.shift.repeat_until ? ` until ${esc(o.shift.repeat_until)}` : ''}` : ''}${o.shift.note ? ` · ${esc(o.shift.note)}` : ''}</span>${ed ? `<button class="small ghost danger" data-sdel="${o.shift.id}" title="Remove this shift${o.shift.repeat ? ' and its repeats' : ''}">Remove</button>` : ''}</div>`).join('')}${g.map(x => `<p class="rdgap">${esc(tm(Math.max(x.from, f)))} to ${esc(x.to >= t ? 'midnight' : tm(x.to))}: ${esc(ruleLabel(x.rule))} has ${x.have} of ${x.need}</p>`).join('')}${!occ.length && !g.length ? '<p class="hint">No shifts.</p>' : ''}</div>`);
  }
  $('#oncall').innerHTML = days.join('');
}
function openShift() {
  closeForm(); setTab('oncall'); S.form = 'shift';
  const s = new Date(); s.setMinutes(0, 0, 0); s.setHours(s.getHours() + 1);
  $('#f-shift').innerHTML = `<h3>Shift</h3><div class="row" style="grid-template-columns:1.3fr 1fr 1fr"><label>Person<select id="s_p">${S.people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Starts<input id="s_s" type="datetime-local" value="${localInput(s)}"></label><label>Ends<input id="s_e" type="datetime-local" value="${localInput(s.getTime() + 12 * 3600000)}"></label></div>
    <div class="row" style="grid-template-columns:1fr 1fr 1.5fr"><label>Repeats<select id="s_r"><option value="">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></label><label>Until<input id="s_u" type="date"></label><label>Note<input id="s_n" placeholder="Primary duty officer"></label></div>${saveBtns('Add shift')}`;
  $('#f-shift').classList.remove('hidden');
}

// ── training and exercises ─────────────────────────────────────────────
function renderTrainings() {
  const ed = canEdit(), now = Date.now(), show = $('#tShow').value, fk = $('#tKind').value;
  $('#tKind').innerHTML = `<option value="">All</option>${opts(TRAIN_KINDS, fk)}`;
  $('#trainBtns').innerHTML = `${ed ? '<button class="small primary" data-add="training">+ Training</button><button class="small" data-add="exercise">+ Exercise</button>' : ''}`;
  let L = S.trainings.filter(t => (!fk || t.kind === fk) && (show === 'all' || (show === 'up' ? Date.parse(t.ends) >= now - DAY : Date.parse(t.ends) < now)));
  if (show !== 'up') L = L.slice().reverse();
  $('#tnTraining').textContent = S.trainings.filter(t => Date.parse(t.ends) >= now).length ? `(${S.trainings.filter(t => Date.parse(t.ends) >= now).length} ahead)` : '';
  $('#trainings').innerHTML = L.map(t => { const on = S.open === t.id, c = attendSummary(t), past = Date.parse(t.ends) < now;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${t.kind === 'exercise' ? '#b98cff' : past ? '#6b7a8c' : '#4ea8ff'}" data-open="${t.id}"><div class="ch"><div class="am"><b>${t.kind === 'exercise' ? EX : ''}${esc(t.title)}</b><span>${esc(TRAIN_KINDS[t.kind])} · ${esc(dt(t.starts))} to ${esc(tm(t.ends))} · ${trainHours(t)} h${t.location ? ` · ${esc(t.location)}` : ''}${t.qual ? ` · earns ${esc(t.qual)}` : ''}</span></div>${t.approved_at ? pill('#2ee6a6', 'Approved') : pill('#6b7a8c', `${c.attended} attended · ${c.invited + c.attending} invited`)}</div>
      ${on ? `<div class="cd">${t.notes ? `<p class="meta">${esc(t.notes)}</p>` : ''}
        <table class="cltab"><tr><th>Person</th><th>Status</th><th class="num">Hours</th>${ed ? '<th></th>' : ''}</tr>${(t.attendance || []).map((a, i) => `<tr><td>${esc(pname(a.person_id))}${a.via === 'self' ? ` <span class="meta" title="Checked in themselves ${esc(when(a.at))}">(checked in)</span>` : ''}</td><td>${ed && !t.approved_at ? `<select data-att="${t.id}" data-i="${i}">${opts(ATTEND, a.status)}</select>` : esc(ATTEND[a.status])}</td><td class="num">${ed && !t.approved_at ? `<input type="number" min="0" step="0.25" data-atth="${t.id}" data-i="${i}" value="${esc(a.hours ?? '')}" placeholder="${trainHours(t)}">` : esc(a.hours ?? (a.status === 'attended' ? trainHours(t) : ''))}</td>${ed && !t.approved_at ? `<td><button class="small ghost danger" data-attdel="${t.id}" data-i="${i}">Remove</button></td>` : ''}</tr>`).join('')}</table>
        ${ed && !t.approved_at ? `<div class="clfilters"><label>Invite<select id="inv-${t.id}"><option value="">Person or group</option><optgroup label="Groups">${allGroups().map(g => `<option value="g:${esc(g)}">${esc(g)}</option>`).join('')}<option value="g:*">Everyone</option></optgroup><optgroup label="People">${S.people.filter(p => !(t.attendance || []).some(a => a.person_id === p.id)).map(p => `<option value="p:${p.id}">${esc(p.name)}</option>`).join('')}</optgroup></select></label><button class="small" data-invite="${t.id}">Add</button><button class="small" data-allatt="${t.id}">Mark all attended</button></div>` : ''}
        ${t.approved_at ? `<p class="meta">Approved ${esc(when(t.approved_at))}${t.qual ? `; attendees were given ${esc(t.qual)}` : ''}.</p>` : ''}
        ${ed ? `<div class="btns">${!t.approved_at ? `<button class="small primary" data-approve="${t.id}">Approve attendance${t.qual ? ` and give ${esc(t.qual)}` : ''}</button><button class="small" data-tedit="${t.id}">Edit</button>` : ''}<button class="small" data-tqr="${t.id}">Check-in QR</button><button class="small" data-tsheet="${t.id}">Print sign-in sheet</button><button class="small" data-tcsv="${t.id}">Attendance CSV</button><button class="small ghost danger" data-tdel="${t.id}">Remove</button></div>` : `<div class="btns"><button class="small" data-tqr="${t.id}">Check-in QR</button><button class="small" data-tsheet="${t.id}">Print sign-in sheet</button><button class="small" data-tcsv="${t.id}">Attendance CSV</button></div>`}</div>` : ''}</div>`; }).join('') || '<p class="hint">Nothing to show.</p>';
}
function openTraining(kind = 'training', t = null) {
  closeForm(); setTab('training'); S.form = 'training'; S.edit = t?.id || null;
  const s = new Date(); s.setDate(s.getDate() + 7); s.setHours(9, 0, 0, 0);
  $('#f-train').innerHTML = `<h3>${t ? 'Edit' : kind === 'exercise' ? 'Exercise' : 'Training'}</h3><div class="row" style="grid-template-columns:1.6fr 1fr"><label>Title<input id="t_title" value="${esc(t?.title || '')}" placeholder="${kind === 'exercise' ? 'Flood tabletop exercise' : 'Swiftwater refresher'}"></label><label>Kind<select id="t_kind">${opts(TRAIN_KINDS, t?.kind || kind)}</select></label></div>
    <div class="row" style="grid-template-columns:1fr 1fr 1.3fr 1fr"><label>Starts<input id="t_s" type="datetime-local" value="${localInput(t?.starts || s)}"></label><label>Ends<input id="t_e" type="datetime-local" value="${localInput(t?.ends || s.getTime() + 3 * 3600000)}"></label><label>Location<input id="t_loc" value="${esc(t?.location || '')}"></label><label>Earns qualification<input id="t_q" list="dlQualT" value="${esc(t?.qual || '')}" placeholder="None"></label></div>
    <datalist id="dlQualT">${allQuals().map(g => `<option value="${esc(g)}">${esc(qualLabel(g))}</option>`).join('')}</datalist>
    <label>${kind === 'exercise' || t?.kind === 'exercise' ? 'Scope, objectives and evaluators' : 'Notes'}<textarea id="t_notes" rows="3">${esc(t?.notes || '')}</textarea></label>${saveBtns(t ? 'Save' : 'Add')}`;
  $('#f-train').classList.remove('hidden'); $('#t_title').focus();
}
function renderHours() {
  if (!$('#hFrom').value) { $('#hFrom').value = `${new Date().getFullYear()}-01-01`; $('#hTo').value = localDay(); }
  const H = hoursByPerson(S.trainings, Date.parse(`${$('#hFrom').value}T00:00`), Date.parse(`${$('#hTo').value}T23:59:59`)), kinds = Object.keys(TRAIN_KINDS).filter(k => Object.values(H).some(h => h.byKind[k]));
  const rows = Object.entries(H).sort((a, b) => b[1].total - a[1].total);
  $('#hours').innerHTML = rows.length ? `<div class="clscroll"><table class="cltab"><tr><th>Person</th>${kinds.map(k => `<th class="num">${esc(TRAIN_KINDS[k])}</th>`).join('')}<th class="num">Sessions</th><th class="num">Total hours</th></tr>${rows.map(([id, h]) => `<tr><td>${esc(pname(id))}</td>${kinds.map(k => `<td class="num">${h.byKind[k] ? Math.round(h.byKind[k] * 100) / 100 : ''}</td>`).join('')}<td class="num">${h.count}</td><td class="num"><b>${h.total}</b></td></tr>`).join('')}</table></div>` : '<p class="hint">No attended hours in this range.</p>';
  return { H, kinds, rows };
}

// ── callouts ───────────────────────────────────────────────────────────
function renderCallouts() {
  const ed = canEdit(), now = Date.now(), openN = S.callouts.filter(c => !c.closed_at).length;
  $('#tnCallouts').textContent = openN ? `(${openN} open)` : '';
  $('#callBtns').innerHTML = ed ? '<button class="small primary" data-add="callout">+ Callout</button>' : '';
  $('#callNote').innerHTML = 'The app records who a callout went to and how they answered. <b>It does not send texts or place calls on its own</b>: use the text, email and call links to reach people from your own phone, and they answer here when signed in, or you record what they tell you.';
  $('#callouts').innerHTML = S.callouts.map(c => { const s = calloutStatus(c, now), sv = SEVERITY[c.severity], on = S.open === c.id;
    const ids = (c.recipients || []).slice().sort((a, b) => !!c.responses?.[a] - !!c.responses?.[b] || pname(a).localeCompare(pname(b)));
    const text = calloutText(c, `${location.origin}${location.pathname}#callout=${c.id}`);
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${c.closed_at ? '#6b7a8c' : sv.color}" data-open="${c.id}"><div class="ch"><div class="am"><b>${c.exercise ? EX : ''}${esc(sv.label)}: ${esc(c.title)}</b><span>${esc(dt(c.created_at))} · ${s.answered} of ${s.total} answered${Object.entries(s.counts).filter(([, n]) => n).map(([o, n]) => ` · ${esc(o)} ${n}`).join('')}${c.incident ? ` · ${esc(c.incident)}` : ''}</span></div>${c.closed_at ? pill('#6b7a8c', 'Closed') : s.escalate ? pill('#ff3b5c', `${s.none.length} to chase`) : s.escalateIn != null && s.none.length ? pill('#ffd23f', `chase in ${s.escalateIn} min`) : pill(sv.color, 'Open')}</div>
      ${on ? `<div class="cd">${c.body ? `<p>${esc(c.body)}</p>` : ''}
        ${s.escalate ? `<p class="rdesc">${s.none.length} have not answered in ${c.escalate_min} minutes. Call them, or send to the next group.</p>` : ''}
        <div class="btns"><button class="small" data-copy="${c.id}">Copy text</button>${(() => { const m = mailLink(ids.filter(id => !c.responses?.[id]).map(id => S.people.find(p => p.id === id)?.email), `${c.exercise ? 'EXERCISE: ' : ''}${c.title}`, text); return m ? `<a class="btn small" href="${esc(m)}">Email those not answered</a>` : ''; })()}<button class="small" data-copynums="${c.id}">Copy numbers not answered</button><button class="small" data-ccsv="${c.id}">CSV</button>${ed ? (c.closed_at ? `<button class="small" data-reopen="${c.id}">Reopen</button>` : `<button class="small" data-close="${c.id}">Close</button>`) : ''}</div>
        <table class="cltab"><tr><th>Person</th><th>Answer</th><th class="hide-s">When</th><th>Reach</th></tr>${ids.map(id => { const p = S.people.find(x => x.id === id), r = c.responses?.[id], sms = p && smsLink(p.phone, text), tel = p && phoneDigits(p.phone);
          return `<tr class="${!r && s.escalate ? 'rdbad' : ''}"><td>${esc(pname(id))}</td><td>${ed && !c.closed_at ? `<select data-rec="${c.id}" data-pid="${id}"><option value="">No answer</option>${c.options.map(o => `<option${r?.r === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>` : esc(r?.r || 'No answer')}${r?.eta != null ? ` <span class="meta">ETA ${r.eta} min</span>` : ''}${r?.via === 'recorded' ? ' <span class="meta">(recorded)</span>' : ''}</td><td class="hide-s">${r ? esc(tm(r.at)) : ''}</td><td>${sms ? `<a href="${esc(sms)}">Text</a> ` : ''}${tel ? `<a href="tel:${esc(tel)}">Call</a>` : ''}${!sms && !tel ? '<span class="meta">No phone</span>' : ''}</td></tr>`; }).join('')}</table></div>` : ''}</div>`; }).join('') || '<p class="hint">No callouts yet.</p>';
}
function openCallout() {
  closeForm(); setTab('callouts'); S.form = 'callout';
  const gs = allGroups(), qs = allQuals().filter(k => S.people.some(p => (p.quals || []).includes(k)));
  $('#f-callout').innerHTML = `<h3>Callout</h3><div class="row" style="grid-template-columns:1.6fr 1fr"><label>Title<input id="c_title" placeholder="Water rescue, FM 148 at Cedar Creek"></label><label>Level<select id="c_sev">${Object.entries(SEVERITY).map(([k, x]) => `<option value="${k}"${k === 'respond' ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label></div>
    <label>Details<textarea id="c_body" rows="2" placeholder="Where to report, what to bring"></textarea></label>
    <p class="meta" style="margin:8px 0 4px">Send to</p><div class="qualpick">${gs.map(g => `<label><input type="checkbox" data-cg="${esc(g)}"><b>${esc(g)}</b> <span class="meta">group</span></label>`).join('')}${qs.map(k => `<label><input type="checkbox" data-cq="${esc(k)}"><b>${esc(k)}</b> <span class="meta">${esc(qualLabel(k))}</span></label>`).join('')}</div>
    <details class="rdpick"><summary>People by name</summary><div class="qualpick">${S.people.map(p => `<label><input type="checkbox" data-cp="${p.id}">${esc(p.name)}</label>`).join('')}</div></details>
    <div class="row" style="grid-template-columns:1fr 1.4fr 1fr 1fr"><label class="clcheck"><input type="checkbox" id="c_on"> Only who is on call now</label><label>Answers (commas)<input id="c_opts" value="${esc(OPTION_SETS.respond.join(', '))}"></label><label>Chase after (min)<input id="c_esc" type="number" min="0" step="1" value="10"></label><label>Incident<input id="c_inc" placeholder="Optional"></label></div>
    <label class="clcheck"><input type="checkbox" id="c_ex"> Exercise (text starts with EXERCISE and it is tagged EX)</label>
    <p class="meta" id="c_count"></p>${saveBtns('Record callout')}`;
  $('#f-callout').classList.remove('hidden'); countCallout(); $('#c_title').focus();
}
function calloutTargets() { return { groups: $$('[data-cg]').filter(x => x.checked).map(x => x.dataset.cg), quals: $$('[data-cq]').filter(x => x.checked).map(x => x.dataset.cq), people: $$('[data-cp]').filter(x => x.checked).map(x => x.dataset.cp), oncall: $('#c_on').checked }; }
function countCallout() { const ids = recipients(calloutTargets(), S.people, S.shifts, S.defs); const noPhone = ids.filter(id => !phoneDigits(S.people.find(p => p.id === id)?.phone)).length, noMail = ids.filter(id => !S.people.find(p => p.id === id)?.email).length; $('#c_count').textContent = `Goes to ${ids.length} ${ids.length === 1 ? 'person' : 'people'}${ids.length && !calloutTargets().groups.length && !calloutTargets().quals.length && !calloutTargets().people.length ? ' (everyone, nothing picked)' : ''}.${noPhone ? ` ${noPhone} without a usable phone.` : ''}${noMail ? ` ${noMail} without an email, who can only be recorded.` : ''}`; }

// ── where people are ───────────────────────────────────────────────────
const GEO = { watch: null, last: null, map: null, markers: new Map() };
function renderLocs() {
  const now = Date.now(), L = S.locs.slice().sort((a, b) => a.name.localeCompare(b.name)), mine = S.locs.find(l => l.user_id === S.user?.id);
  $('#tnMap').textContent = L.length ? `(${L.filter(l => !locStale(l, now)).length})` : '';
  $('#mapBtns').innerHTML = GEO.watch != null ? '<button class="small danger" id="bStopLoc">Stop sharing my location</button>' : `<button class="small primary" id="bShareLoc">Share my location</button>${mine ? '<button class="small ghost" id="bStopLoc">Remove my last position</button>' : ''}`;
  const me = GEO.last;
  $('#locs').innerHTML = L.length ? `<table class="cltab"><tr><th>Who</th><th>Updated</th><th class="num">Accuracy</th>${me ? '<th class="num">From you</th>' : ''}<th></th></tr>${L.map(l => `<tr class="${locStale(l, now) ? 'rdstale' : ''}"><td>${esc(l.name || 'Member')}${l.user_id === S.user?.id ? ' (you)' : ''}</td><td>${locAge(l, now) < 1 ? 'just now' : `${locAge(l, now)} min ago`}${locStale(l, now) ? ' (stale)' : ''}</td><td class="num">${l.accuracy != null ? `${Math.round(l.accuracy * 3.281)} ft` : ''}</td>${me ? `<td class="num">${miles(me, l).toFixed(1)} mi</td>` : ''}<td><a href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lon}" target="_blank" rel="noopener">Directions</a></td></tr>`).join('')}</table>` : '<p class="hint">No one is sharing a location.</p>';
  drawMap();
}
function drawMap() {
  if (S.tab !== 'map' || !globalThis.maplibregl) return;
  if (!GEO.map) { try { GEO.map = new maplibregl.Map({ container: 'rdmap', style: buildStyle('dark'), center: [-96.3, 32.6], zoom: 9, attributionControl: { compact: true } }); GEO.map.addControl(new maplibregl.NavigationControl(), 'top-right'); } catch { return; } }
  const now = Date.now(), seen = new Set();
  for (const l of S.locs) {
    seen.add(l.user_id);
    let m = GEO.markers.get(l.user_id);
    const el = m?.getElement() || document.createElement('div');
    el.className = `rdpin${locStale(l, now) ? ' stale' : ''}${l.user_id === S.user?.id ? ' me' : ''}`; el.textContent = (l.name || 'M').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); el.title = `${l.name || 'Member'}, ${locAge(l, now)} min ago`;
    if (!m) { m = new maplibregl.Marker({ element: el }).setLngLat([l.lon, l.lat]).addTo(GEO.map); GEO.markers.set(l.user_id, m); } else m.setLngLat([l.lon, l.lat]);
  }
  for (const [id, m] of GEO.markers) if (!seen.has(id)) { m.remove(); GEO.markers.delete(id); }
  if (S.locs.length && !GEO.fitted) { GEO.fitted = true; const b = new maplibregl.LngLatBounds(); S.locs.forEach(l => b.extend([l.lon, l.lat])); GEO.map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 0 }); }
  setTimeout(() => GEO.map?.resize(), 50);
}
function shareLoc() {
  if (!navigator.geolocation) return toast('This browser cannot share a location.', true);
  if (!confirm('Share your location with the members of your agency while this page is open? You can stop at any time, and stopping removes it from the server.')) return;
  GEO.watch = navigator.geolocation.watchPosition(async (pos) => {
    const next = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: stamp() };
    if (!shouldSend(GEO.sent, next)) { GEO.last = next; return; }
    GEO.last = next; GEO.sent = next;
    const row = { user_id: S.user.id, agency_id: mineId(), name: S.me?.name || 'Member', lat: next.lat, lon: next.lon, accuracy: pos.coords.accuracy ?? null, at: next.at };
    const { error } = await C.db().from('locations').upsert(row); if (error) toast(error.message, true);
    else { const i = S.locs.findIndex(l => l.user_id === row.user_id); if (i < 0) S.locs.push(row); else S.locs[i] = row; renderLocs(); }
  }, (e) => { toast(`Location: ${e.message}`, true); stopLoc(); }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
  renderLocs();
}
async function stopLoc() {
  if (GEO.watch != null) navigator.geolocation.clearWatch(GEO.watch);
  GEO.watch = null; GEO.sent = null;
  try { await C.remove('locations', { user_id: S.user.id }); S.locs = S.locs.filter(l => l.user_id !== S.user.id); } catch (e) { toast(e.message, true); }
  renderLocs();
}

// ── check-in QR, sign-in sheet and links from other pages ───────────────
const checkinUrl = (id) => `${location.origin}${location.pathname}?checkin=${encodeURIComponent(id)}`;
function qrSvg(text) { if (!globalThis.qrcode) return '<p class="hint">The QR code library did not load.</p>'; const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag(6, 4); }
function showQr(id) {
  const t = S.trainings.find(x => x.id === id); if (!t) return;
  $('#qrbox').innerHTML = `<div class="vqrcard" role="dialog" aria-modal="true" aria-label="Check-in QR code"><h2>${t.kind === 'exercise' ? EX : ''}${esc(t.title)}</h2><p class="meta">${esc(dt(t.starts))} to ${esc(tm(t.ends))}${t.location ? ` · ${esc(t.location)}` : ''}</p>
    <div class="vqr">${qrSvg(checkinUrl(id))}</div><p class="vqrhow">Scan with your phone camera and sign in with the email on your roster record to check yourself in. Opens 2 hours before the start and closes 2 hours after the end.</p>
    <p class="meta vqrurl">${esc(checkinUrl(id))}</p><div class="btns"><button class="small" id="bPrintQr">Print</button><button class="small ghost" data-qrclose>Close</button></div>
    <p class="hint">A check-in is the person's own claim that they came. Staff still approve attendance before hours and qualifications count.</p></div>`;
  $('#qrbox').classList.remove('hidden');
}
function printSheet(id) {
  const t = S.trainings.find(x => x.id === id); if (!t) return;
  const rows = sheetRows(t, pname, 12);
  $('#sheet').innerHTML = `<h1>${t.kind === 'exercise' ? 'EXERCISE ' : ''}Sign-in sheet</h1><p><b>${esc(t.title)}</b> · ${esc(TRAIN_KINDS[t.kind])}</p><p>${esc(new Date(t.starts).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }))}, ${esc(tm(t.starts))} to ${esc(tm(t.ends))}${t.location ? ` · ${esc(t.location)}` : ''}</p><p>${esc(S.cur.agency.name)}</p>
    <table><tr><th>#</th><th>Name</th><th>Agency or team</th><th>Time in</th><th>Time out</th><th>Signature</th></tr>${rows.map((n, i) => `<tr><td>${i + 1}</td><td>${esc(n)}</td><td></td><td></td><td></td><td></td></tr>`).join('')}</table>
    <p class="meta">Printed ${esc(new Date().toLocaleString('en-US'))}. Keep the signed sheet with the training or reimbursement file.</p>`;
  document.body.classList.add('rdprintsheet'); window.print(); setTimeout(() => document.body.classList.remove('rdprintsheet'), 500);
}
let asked = false;
async function handleAsk() {
  if (asked) return; asked = true;
  const clear = () => history.replaceState(null, '', location.pathname + location.hash);
  if (ASK.tab && ['today', 'people', 'oncall', 'training', 'callouts', 'map'].includes(ASK.tab)) setTab(ASK.tab);
  if (ASK.checkin) {
    clear();
    try { const r = await C.rpc('checkin_training', { tid: ASK.checkin }); $('#checkin').innerHTML = `<div class="clsec vckin ok"><b>Checked in</b> to ${esc(r.title)} as ${esc(r.name)}, ${esc(tm(Date.now()))}. Staff approve attendance afterwards.</div>`; await load(); }
    catch (e) { $('#checkin').innerHTML = `<div class="clsec vckin bad"><b>Not checked in.</b> ${esc(e.message)}</div>`; }
    return;
  }
  if (ASK.callout) {
    clear(); const a = ASK.callout;
    if (!canEdit()) { toast('Only admins and editors record callouts. Ask one of them to start it.', true, 8000); return; }
    openCallout();
    $('#c_title').value = a.title; $('#c_inc').value = a.incident; $('#c_ex').checked = a.exercise;
    const missing = [];
    for (const g of a.groups) { const box = $$('[data-cg]').find(x => x.dataset.cg.toLowerCase() === g.toLowerCase()); if (box) box.checked = true; else missing.push(g); }
    countCallout();
    toast(`Callout filled in${missing.length ? `. No one is in ${missing.join(', ')} yet, so pick who it goes to` : '. Check who it goes to'}, then record it.`, !!missing.length, 9000);
  }
}

// ── forms ──────────────────────────────────────────────────────────────
function closeForm() { for (const id of ['#f-person', '#f-shift', '#f-train', '#f-callout']) { $(id).classList.add('hidden'); $(id).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'person') {
    const quals = splitList(val('p_q')), prev = S.people.find(p => p.id === S.edit);
    const rec = { name: val('p_name'), phone: val('p_phone'), email: val('p_email').toLowerCase(), status: val('p_st'), kind: val('p_kind') || 'staff', groups: splitList(val('p_grp')), quals, notes: val('p_notes') };
    if (rec.kind === 'volunteer' && !prev?.vol_status) rec.vol_status = 'active';
    if (rec.name.length < 2) return toast('Give the name.', true);
    if (rec.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rec.email)) return toast('That email does not look right.', true);
    if (prev) rec.qual_dates = Object.fromEntries(Object.entries(prev.qual_dates || {}).filter(([k]) => quals.includes(k)));
    return run(() => S.edit ? C.update('people', { id: S.edit }, rec) : C.insert('people', { agency_id: mineId(), ...rec }), 'Saved.');
  }
  if (S.form === 'shift') {
    const s = Date.parse(val('s_s')), e = Date.parse(val('s_e'));
    if (!val('s_p')) return toast('Add people first.', true);
    if (!(e > s)) return toast('The shift must end after it starts.', true);
    if (val('s_u') && !val('s_r')) return toast('Pick how it repeats, or clear the until date.', true);
    return run(() => C.insert('shifts', { agency_id: mineId(), person_id: val('s_p'), starts: new Date(s).toISOString(), ends: new Date(e).toISOString(), repeat: val('s_r'), repeat_until: val('s_u') || null, note: val('s_n') }), 'Shift added.');
  }
  if (S.form === 'training') {
    const s = Date.parse(val('t_s')), e = Date.parse(val('t_e'));
    const rec = { title: val('t_title'), kind: val('t_kind'), starts: new Date(s).toISOString(), ends: new Date(e).toISOString(), location: val('t_loc'), qual: val('t_q'), notes: val('t_notes') };
    if (rec.title.length < 3) return toast('Give it a title.', true);
    if (!(e >= s)) return toast('It must end after it starts.', true);
    return run(() => S.edit ? C.update('trainings', { id: S.edit }, rec) : C.insert('trainings', { agency_id: mineId(), ...rec }), 'Saved.');
  }
  if (S.form === 'callout') {
    const targets = calloutTargets(), ids = recipients(targets, S.people, S.shifts, S.defs), options = splitList(val('c_opts'));
    if (val('c_title').length < 3) return toast('Give it a title.', true);
    if (!ids.length) return toast('No one matches who it is sent to.', true);
    if (!options.length) return toast('Give at least one answer.', true);
    const rec = { agency_id: mineId(), title: val('c_title'), body: val('c_body'), severity: val('c_sev'), targets, recipients: ids, options, escalate_min: Math.max(0, Math.round(+val('c_esc') || 0)), incident: val('c_inc'), exercise: $('#c_ex').checked };
    return run(async () => { const c = await C.insert('callouts', rec); S.open = c.id; }, `Callout recorded for ${ids.length}. Now reach them with the text, email and call links.`);
  }
}
async function freshCallout(id) { return (await C.select('callouts', x => x.eq('id', id)))[0]; }
async function editAttendance(id, fn) { const t = S.trainings.find(x => x.id === id); const att = fn((t.attendance || []).map(a => ({ ...a }))); return run(() => C.update('trainings', { id }, { attendance: att }), null, true); }

// ── CSV ────────────────────────────────────────────────────────────────
function exportCsv(which, id) {
  const ag = (S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_');
  if (which === 'people') { const rows = [['Name', 'Kind', 'Phone', 'Email', 'Status', 'Groups', 'Qualification', 'Issued', 'Expires', 'State']]; for (const p of S.people) { const st = (p.quals || []).map(k => qualState(p, k, S.defs)), k0 = p.kind === 'volunteer' ? 'Volunteer' : 'Staff'; if (!st.length) rows.push([p.name, k0, p.phone, p.email, p.status, (p.groups || []).join(' '), '', '', '', '']); for (const s of st) rows.push([p.name, k0, p.phone, p.email, p.status, (p.groups || []).join(' '), s.code, s.issued, s.expires, s.state]); } return download(`${ag}_readiness_people.csv`, csv(rows)); }
  if (which === 'shifts') { const f = new Date(); f.setHours(0, 0, 0, 0); const rows = [['Person', 'Starts', 'Ends', 'Repeats', 'Until', 'Note']]; for (const o of S.shifts.flatMap(s => occurrences(s, f.getTime(), f.getTime() + 28 * DAY)).sort((a, b) => a.starts - b.starts)) rows.push([pname(o.shift.person_id), new Date(o.starts).toISOString(), new Date(o.ends).toISOString(), o.shift.repeat, o.shift.repeat_until || '', o.shift.note]); return download(`${ag}_on_call_4_weeks.csv`, csv(rows)); }
  if (which === 'hours') { const { H, kinds, rows: R } = renderHours(); const rows = [['Person', ...kinds.map(k => TRAIN_KINDS[k]), 'Sessions', 'Total hours', 'From', 'To']]; for (const [pid, h] of R) rows.push([pname(pid), ...kinds.map(k => h.byKind[k] || 0), h.count, h.total, $('#hFrom').value, $('#hTo').value]); void H; return download(`${ag}_hours.csv`, csv(rows)); }
  if (which === 'training') { const t = S.trainings.find(x => x.id === id); const rows = [['Session', 'Kind', 'Starts', 'Ends', 'Location', 'Person', 'Status', 'Hours', 'Signature']]; for (const a of t.attendance || []) rows.push([t.title, TRAIN_KINDS[t.kind], t.starts, t.ends, t.location, pname(a.person_id), ATTEND[a.status], a.hours ?? (a.status === 'attended' ? trainHours(t) : ''), '']); return download(`${ag}_${t.title.replace(/[^\w-]+/g, '_')}_attendance.csv`, csv(rows)); }
  if (which === 'callout') { const c = S.callouts.find(x => x.id === id); const rows = [['Callout', 'Level', 'Exercise', 'Sent', 'Person', 'Answer', 'ETA (min)', 'Answered at', 'How']]; for (const pid of c.recipients || []) { const r = c.responses?.[pid]; rows.push([c.title, SEVERITY[c.severity].label, c.exercise ? 'yes' : 'no', c.created_at, pname(pid), r?.r || 'No answer', r?.eta ?? '', r?.at || '', r ? (r.via === 'self' ? 'In the app' : 'Recorded by staff') : '']); } return download(`${ag}_callout_responses.csv`, csv(rows)); }
}

// ── events ─────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:rdTab', t); } catch { /* none */ } if (t === 'map') drawMap(); }
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add;
  if (add) return add === 'person' ? openPerson() : add === 'shift' ? openShift() : add === 'callout' ? openCallout() : openTraining(add);
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (d.gotab) { e.preventDefault(); return setTab(d.gotab); }
  if (d.gocall) { e.preventDefault(); S.open = d.gocall; setTab('callouts'); return renderCallouts(); }
  if (d.answer) { const eta = $(`#eta-${d.answer}`)?.value; return run(() => C.rpc('respond_callout', { cid: d.answer, answer: d.opt, eta: eta === '' || eta == null ? null : Math.round(+eta) }), `Answered ${d.opt}.`, true); }
  if (d.pedit) return openPerson(S.people.find(p => p.id === d.pedit));
  if (d.pdel) { if (!confirm('Remove this person? Their shifts stay in the record but no longer count.')) return; return run(() => C.update('people', { id: d.pdel }, { deleted_at: stamp() }), 'Removed.'); }
  if (t.id === 'bDef') { const code = $('#d_code').value.trim().toUpperCase(); if (!code) return toast('Give the code.', true); if (S.defs.some(x => x.code === code)) return toast('That qualification is already listed.', true); const m = $('#d_months').value; return run(() => C.insert('qual_defs', { agency_id: mineId(), code, label: $('#d_label').value.trim() || QUALS[code]?.label || '', months: m ? Math.max(1, Math.round(+m)) : null, remind_days: Math.max(0, Math.round(+$('#d_remind').value || 0)) }), 'Added.', true); }
  if (d.ddel) return run(() => C.update('qual_defs', { id: d.ddel }, { deleted_at: stamp() }), 'Removed.', true);
  if (t.id === 'bRule') { const kind = $('#u_kind').value, qual = $('#u_qual').value.trim().toUpperCase(), grp = $('#u_grp').value.trim(); if (kind === 'require' && !qual) return toast('Pick the qualification that is required.', true); return run(() => C.insert('readiness_rules', { agency_id: mineId(), kind, grp, qual, min: kind === 'min' ? Math.max(0, Math.round(+$('#u_min').value || 0)) : 0 }), 'Added.', true); }
  if (d.rudel) return run(() => C.update('readiness_rules', { id: d.rudel }, { deleted_at: stamp() }), 'Removed.', true);
  if (d.sdel) { const s = S.shifts.find(x => x.id === d.sdel); if (!confirm(`Remove ${pname(s.person_id)}'s shift${s.repeat ? ' and all its repeats' : ''}?`)) return; return run(() => C.update('shifts', { id: d.sdel }, { deleted_at: stamp() }), 'Removed.', true); }
  if (d.tedit) { const x = S.trainings.find(y => y.id === d.tedit); return openTraining(x.kind, x); }
  if (d.tdel) { if (!confirm('Remove this session and its attendance?')) return; return run(() => C.update('trainings', { id: d.tdel }, { deleted_at: stamp() }), 'Removed.'); }
  if (d.tcsv) return exportCsv('training', d.tcsv);
  if (d.tqr) return showQr(d.tqr);
  if (d.tsheet) return printSheet(d.tsheet);
  if (t.closest('[data-qrclose]')) { $('#qrbox').classList.add('hidden'); $('#qrbox').innerHTML = ''; return; }
  if (t.id === 'bPrintQr') { document.body.classList.add('rdprintqr'); window.print(); document.body.classList.remove('rdprintqr'); return; }
  if (d.invite) { const v = $(`#inv-${d.invite}`).value; if (!v) return; const ids = v.startsWith('p:') ? [v.slice(2)] : S.people.filter(p => v === 'g:*' || (p.groups || []).includes(v.slice(2))).map(p => p.id); return editAttendance(d.invite, (att) => { for (const id of ids) if (!att.some(a => a.person_id === id)) att.push({ person_id: id, status: 'invited' }); return att; }); }
  if (d.allatt) return editAttendance(d.allatt, (att) => att.map(a => a.status === 'absent' ? a : { ...a, status: 'attended' }));
  if (d.attdel) return editAttendance(d.attdel, (att) => att.filter((_, i) => i !== +d.i));
  if (d.approve) { const tr = S.trainings.find(x => x.id === d.approve), g = grantsFromTraining(tr, S.people, S.defs), n = attendSummary(tr).attended;
    if (!n) return toast('Mark who attended first.', true);
    if (!confirm(`Approve ${n} attended${tr.qual ? ` and give ${tr.qual} to ${g.length}` : ''}? Attendance is then locked.`)) return;
    return run(async () => { for (const x of g) await C.update('people', { id: x.id }, { quals: x.quals, qual_dates: x.qual_dates }); await C.update('trainings', { id: tr.id }, { approved_at: stamp(), approved_by: S.user.id }); }, 'Approved.', true); }
  if (d.copy) { const c = S.callouts.find(x => x.id === d.copy); try { await navigator.clipboard.writeText(calloutText(c, `${location.origin}${location.pathname}#callout=${c.id}`)); toast('Copied.'); } catch { toast('Copy blocked by the browser.', true); } return; }
  if (d.copynums) { const c = S.callouts.find(x => x.id === d.copynums); const n = (c.recipients || []).filter(id => !c.responses?.[id]).map(id => phoneDigits(S.people.find(p => p.id === id)?.phone)).filter(Boolean); if (!n.length) return toast('No numbers to copy.', true); try { await navigator.clipboard.writeText(n.join(', ')); toast(`${n.length} numbers copied.`); } catch { toast('Copy blocked by the browser.', true); } return; }
  if (d.ccsv) return exportCsv('callout', d.ccsv);
  if (d.close) return run(() => C.update('callouts', { id: d.close }, { closed_at: stamp() }), 'Closed.', true);
  if (d.reopen) return run(() => C.update('callouts', { id: d.reopen }, { closed_at: null }), 'Reopened.', true);
  if (t.id === 'bShareLoc') return shareLoc();
  if (t.id === 'bStopLoc') return stopLoc();
  if (t.closest('select, input, a, button, table, textarea, label')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (t.id === 'pGrp' || t.id === 'pShow' || t.id === 'pKind') return renderPeople();
  if (t.id === 'tShow' || t.id === 'tKind') return renderTrainings();
  if (t.id === 'hFrom' || t.id === 'hTo') return renderHours();
  if (t.closest('#f-callout')) return countCallout();
  if (d.qd) { const p = S.people.find(x => x.id === d.qd), qd = { ...(p.qual_dates || {}) }, cur = { ...(qd[d.code] || {}) }; if (t.value) cur[d.f] = t.value; else delete cur[d.f]; qd[d.code] = cur; return run(() => C.update('people', { id: p.id }, { qual_dates: qd }), 'Saved.', true); }
  if (d.att) return editAttendance(d.att, (att) => { att[+d.i].status = t.value; return att; });
  if (d.atth) return editAttendance(d.atth, (att) => { if (t.value === '') delete att[+d.i].hours; else att[+d.i].hours = Math.max(0, +t.value); return att; });
  if (d.rec) return run(async () => { const c = await freshCallout(d.rec), res = { ...(c.responses || {}) }; if (t.value) res[d.pid] = { r: t.value, at: stamp(), via: 'recorded' }; else delete res[d.pid]; await C.update('callouts', { id: c.id }, { responses: res }); }, 'Recorded.', true);
});
document.addEventListener('input', (e) => { if (e.target.closest('#f-callout') && e.target.id !== 'c_title') countCallout(); if (e.target.id === 'c_sev') $('#c_opts').value = (OPTION_SETS[e.target.value] || OPTION_SETS.respond).join(', '); });
document.addEventListener('change', (e) => { if (e.target.id === 'c_sev') { $('#c_opts').value = (OPTION_SETS[e.target.value] || OPTION_SETS.respond).join(', '); } });

// Answers and positions arrive live; timers redraw every 30 seconds.
let chan = null;
function live() { try { if (chan) return; const go = () => { if (!S.form) { clearTimeout(live.t); live.t = setTimeout(load, 400); } }; chan = C.db().channel('rd').on('postgres_changes', { event: '*', schema: 'public', table: 'callouts' }, go).on('postgres_changes', { event: '*', schema: 'public', table: 'locations' }, go).subscribe(); } catch { /* offline */ } }
setInterval(() => { if (!S.form && S.cur && !document.activeElement?.closest?.('.cd, .rdset')) { renderMine(); renderToday(); renderCallouts(); renderLocs(); } }, 30000);
window.addEventListener('pagehide', () => { if (GEO.watch != null) navigator.geolocation.clearWatch(GEO.watch); });
try { const t = localStorage.getItem('emt:rdTab'); if (['today', 'people', 'oncall', 'training', 'callouts', 'map'].includes(t)) S.tab = t; } catch { /* none */ }
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); live(); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
