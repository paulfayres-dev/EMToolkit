// External Affairs (ESF 15, beyond the JIC): elected officials and contacts
// with their offices, community relations, the public inquiry line and social
// media monitoring. Changes go on the incident log. The officials roster is
// the agency's list; everything else is per incident. No resident, caller or
// poster names are kept.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when, localInput, toUTC } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import {
  OFFICES, LEVELS, CONTACT_KINDS, CONTACT_STATUS, contactOpen, contactOverdue, briefed,
  OUTREACH_KINDS, OUTREACH_STATUS, LANGUAGES, followOpen, outreachTotals,
  TOPICS, callsBy, rising, FAQ_STATUS, faqOpen,
  PLATFORMS, SENTIMENT, REACH, misUnsent, socialTotals, rumorFrom, statusText,
} from './eaflib.js';

mountShell({ module: 'affairs' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'off', form: null, edit: null, open: null, place: false, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: contacts, outreach, calls and posts are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+String(v ?? '').replace(/,/g, '') || 0));
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'external_affairs').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 15, exercise: isEx(), ...extra }); }
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const N = (x) => Number(Math.round(x || 0)).toLocaleString('en-US');
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const officials = () => store.list('eaofficials').sort((a, b) => Object.keys(OFFICES).indexOf(a.office) - Object.keys(OFFICES).indexOf(b.office) || (a.name || '').localeCompare(b.name || ''));
const offName = (o) => o ? `${o.name || 'Name not entered'}, ${OFFICES[o.office]?.label || ''}${o.district ? ` ${o.district}` : ''}` : 'Removed from the roster';
const offShort = (id) => { const o = store.get('eaofficials', id); return o ? (o.name || OFFICES[o.office]?.label || 'Official') : 'removed'; };
const contacts = () => mine('eacontacts').sort((a, b) => contactOpen(b) - contactOpen(a) || (b.at || '').localeCompare(a.at || ''));
const outreach = () => mine('eaoutreach').sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.at || '').localeCompare(a.at || ''));
const calls = () => mine('eacalls');
const faqs = () => mine('eafaqs').sort((a, b) => faqOpen(b) - faqOpen(a) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const posts = () => mine('easocial').sort((a, b) => (b.at || '').localeCompare(a.at || ''));

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) S.inc = store.settings().lastIncident && list.some(i => i.id === store.settings().lastIncident) ? store.settings().lastIncident : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Everything here belongs to this exercise.</p>' : '';
  $('#lnJic').href = `jic.html${S.inc ? `?incident=${S.inc}` : ''}`;
  renderRoster();
  if (!S.inc) { for (const id of ['#contacts', '#outreach', '#tapper', '#faqs', '#posts']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; for (const id of ['#eaAlert', '#tTally', '#comTot', '#callTrend', '#socTot']) $(id).innerHTML = ''; drawMap(); return; }
  renderAlert(); renderTally(); renderContacts(); renderOutreach(); renderLine(); renderSocial(); drawMap();
}
function renderAlert() {
  const L = [], t = Date.now();
  for (const c of contacts().filter(c => contactOverdue(c, t))) L.push(`<span class="hzr">Past due: ${esc(CONTACT_KINDS[c.kind].label.toLowerCase())} from ${esc((c.officials || []).map(offShort).join(', ') || 'an office')}${c.subject ? `: ${esc(c.subject)}` : ''}</span>`);
  for (const r of rising(calls(), { now: t })) L.push(`<span class="hza">Calls rising: ${esc(TOPICS[r.topic])}, ${r.n} in the last hour (${r.before} the hour before)</span>`);
  const mu = posts().filter(misUnsent); if (mu.length) L.push(`<span class="hza">${mu.length} ${mu.length === 1 ? 'post' : 'posts'} with misinformation not yet sent to rumor control</span>`);
  $('#eaAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const b = briefed(officials(), contacts()), O = officials().length, cb = callsBy(calls(), { hours: 24 }), s = socialTotals(posts()), t = outreachTotals(outreach());
  $('#tTally').innerHTML = `<span class="t${O && b.notYet.length ? ' hot' : ''}" style="--c:#ffd166"><b>${b.last.size}</b> of ${O} officials briefed</span><span class="t" style="--c:#2ee6a6"><b>${N(t.contacts + t.attendance)}</b> people reached</span><span class="t" style="--c:#4cc9f0"><b>${N(cb.reduce((x, [, c]) => x + c, 0))}</b> calls (24 h)</span><span class="t" style="--c:#ff3b5c"><b>${s.mis}</b> misinformation (24 h)</span>`;
}
function renderRoster() {
  const O = officials(), b = briefed(O, contacts());
  const byLv = {}; for (const o of O) (byLv[OFFICES[o.office]?.level || 'local'] ||= []).push(o);
  $('#briefTab').innerHTML = O.length ? Object.entries(LEVELS).filter(([k]) => byLv[k]).map(([k, lab]) => `<h3 class="eah">${esc(lab)}</h3>${byLv[k].map(o => { const last = b.last.get(o.id), on = S.open === o.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${!S.inc ? '#3a4a5e' : last ? '#2ee6a6' : '#ffd166'}" data-open="${o.id}"><div class="ch"><div class="am"><b>${esc(o.name || 'Name not entered')}</b><span>${esc(OFFICES[o.office]?.label || '')}${o.district ? ` · ${esc(o.district)}` : ''}${o.staff ? ` · staff: ${esc(o.staff)}` : ''}${o.phone ? ` · ${esc(o.phone)}` : ''}</span></div>${S.inc ? (last ? pill('#2ee6a6', `Briefed ${when(last)}`) : pill('#ffd166', 'Not briefed')) : ''}</div>
      ${on ? `<div class="cd">${o.email ? `<p class="meta">${esc(o.email)}</p>` : ''}${o.note ? `<p class="meta">${esc(o.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="official">Edit</button><button class="small ghost danger" data-del="eaofficials">Remove</button></div></div>` : ''}</div>`; }).join('')}`).join('') : '<p class="hint">No officials yet. "Start with the usual offices" adds the offices to fill in; type each name and staff contact.</p>';
  $('#tnOff').textContent = S.inc && contacts().filter(c => c.status === 'open').length ? `(${contacts().filter(c => c.status === 'open').length})` : '';
}
function renderContacts() {
  const t = Date.now();
  $('#contacts').innerHTML = contacts().map(c => { const st = CONTACT_STATUS[c.status] || CONTACT_STATUS.open, od = contactOverdue(c, t), on = S.open === c.id;
    return `<div class="ccard${on ? ' on' : ''}${contactOpen(c) ? '' : ' re'}" style="--c:${od ? '#ff3b5c' : st.color}" data-open="${c.id}"><div class="ch"><div class="am"><b>${esc(CONTACT_KINDS[c.kind]?.label || '')}: ${esc((c.officials || []).map(offShort).join(', ') || 'no one picked')}</b><span>${c.subject ? `${esc(c.subject)} · ` : ''}${esc(when(c.at))}${c.due && c.status === 'open' ? ` · due ${esc(when(c.due))}` : ''}</span></div>${c.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-cst="${c.id}" aria-label="Status">${Object.entries(CONTACT_STATUS).map(([k, v]) => `<option value="${k}"${k === c.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
      ${c.told ? `<p class="srsub">${CONTACT_KINDS[c.kind]?.inbound ? 'Asked' : 'Told'}: ${esc(c.told)}</p>` : ''}${c.answer ? `<p class="srsub">Answer: ${esc(c.answer)}</p>` : ''}
      ${on ? '<div class="cd"><div class="btns"><button class="small" data-edit="contact">Edit</button><button class="small ghost danger" data-del="eacontacts">Remove</button></div></div>' : ''}</div>`; }).join('') || '<p class="hint">No contacts with officials yet for this incident.</p>';
}
function renderOutreach() {
  const O = outreach(), t = outreachTotals(O);
  $('#tnCom').textContent = t.follow ? `(${t.follow} owed)` : O.length ? `(${O.length})` : '';
  $('#comTot').innerHTML = t.n ? `<div class="tally"><span class="t" style="--c:#4cc9f0"><b>${N(t.doors)}</b> doors</span><span class="t" style="--c:#2ee6a6"><b>${N(t.contacts)}</b> people reached</span><span class="t" style="--c:#c77dff"><b>${N(t.attendance)}</b> at meetings</span><span class="t${t.follow ? ' hot' : ''}" style="--c:#ffd166"><b>${t.follow}</b> follow-ups owed</span></div>${Object.keys(t.langs).length ? `<p class="meta">Languages used: ${Object.entries(t.langs).map(([k, c]) => `${esc(LANGUAGES[k] || k)} (${c})`).join(', ')}</p>` : ''}` : '';
  $('#outreach').innerHTML = O.map(o => { const st = OUTREACH_STATUS[o.status] || OUTREACH_STATUS.planned, fo = followOpen(o), on = S.open === o.id;
    return `<div class="ccard${on ? ' on' : ''}${o.status === 'cancelled' ? ' re' : ''}" style="--c:${fo ? '#ffd166' : st.color}" data-open="${o.id}"><div class="ch"><div class="am"><b>${esc(o.name)}</b><span>${esc(OUTREACH_KINDS[o.kind]?.label || '')}${o.team ? ` · ${esc(o.team)}` : ''}${o.at ? ` · ${esc(when(o.at))}` : ''}</span></div>${o.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-ost="${o.id}" aria-label="Status">${Object.entries(OUTREACH_STATUS).map(([k, v]) => `<option value="${k}"${k === o.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
      <p class="srsub">${[o.doors ? `${N(o.doors)} doors` : '', o.contacts ? `${N(o.contacts)} reached` : '', o.attendance ? `${N(o.attendance)} attended` : '', o.flyers ? `${N(o.flyers)} flyers` : '', (o.languages || []).length ? (o.languages || []).map(l => LANGUAGES[l] || l).join(', ') : '', fo ? `<b>${fo} follow-ups owed</b>` : (+o.followups ? 'follow-ups done' : '')].filter(Boolean).join(' · ') || 'No counts yet'}</p>
      ${o.concerns ? `<p class="srsub">Concerns: ${esc(o.concerns)}</p>` : ''}
      ${on ? `<div class="cd"><div class="btns"><button class="small" data-edit="outreach">Edit and counts</button>${fo ? '<button class="small primary-soft" data-fdone>One follow-up done</button>' : ''}<button class="small ghost danger" data-del="eaoutreach">Remove</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No outreach yet. Send canvass teams to the damaged neighborhoods with the recovery flyer in English and Spanish, and staff a table at each shelter and POD.</p>';
}
function renderLine() {
  const t = Date.now(), C = calls(), h1 = Object.fromEntries(callsBy(C, { hours: 1, now: t })), up = new Set(rising(C, { now: t }).map(r => r.topic)), d = callsBy(C, { hours: 24, now: t }), max = d[0]?.[1] || 1;
  $('#tnLine').textContent = faqs().filter(faqOpen).length ? `(${faqs().filter(faqOpen).length} to answer)` : '';
  $('#tapper').innerHTML = `<div class="eatap">${Object.entries(TOPICS).map(([k, l]) => `<button class="small${up.has(k) ? ' up' : ''}" data-tap="${k}" title="One call about ${esc(l.toLowerCase())}"><span>${esc(l)}</span><b>${h1[k] || 0}</b></button>`).join('')}</div><p class="meta">Numbers are calls in the last hour. ${C.length ? '<button class="small ghost" id="bUndo">Undo my last tap</button>' : ''}</p>`;
  $('#callTrend').innerHTML = d.length ? `<h3 class="eah">Last 24 hours by topic</h3>${d.map(([k, c]) => `<div class="eabar"><span>${esc(TOPICS[k] || k)}</span><span class="b${up.has(k) ? ' up' : ''}" style="width:${Math.max(2, Math.round(c / max * 100))}%"></span><span>${c}</span></div>`).join('')}` : '';
  $('#faqs').innerHTML = faqs().map(f => { const st = FAQ_STATUS[f.status] || FAQ_STATUS.open, on = S.open === f.id;
    return `<div class="ccard${on ? ' on' : ''}${faqOpen(f) || f.status === 'approved' ? '' : ' re'}" style="--c:${st.color}" data-open="${f.id}"><div class="ch"><div class="am"><b>${esc(f.q)}</b><span>${esc(TOPICS[f.topic] || '')}${f.asked ? ` · asked ${N(f.asked)} times` : ''}</span></div>${f.exercise ? '<span class="ex">EX</span>' : ''}${pill(st.color, st.label)}</div>
      ${f.answer ? `<p class="srsub">${esc(f.answer)}${f.approvedBy ? ` <i>(approved by ${esc(f.approvedBy)})</i>` : ''}</p>` : ''}
      ${on ? `<div class="cd"><div class="btns"><button class="small" data-edit="faq">Answer or edit</button>${f.status === 'drafted' ? '<button class="small primary-soft" data-approve>Approve for the line</button>' : ''}<button class="small ghost" data-asked>Asked again</button>${f.status === 'approved' ? '<button class="small ghost" data-retire>No longer current</button>' : ''}</div></div>` : ''}</div>`; }).join('') || '<p class="hint">No open questions.</p>';
}
function renderSocial() {
  const P = posts(), s = socialTotals(P), f = $('#sFilter').value, t = Date.now();
  $('#tnSoc').textContent = P.filter(misUnsent).length ? `(${P.filter(misUnsent).length} to send)` : '';
  $('#socTot').innerHTML = s.n || s.own ? `<div class="tally"><span class="t" style="--c:#a3b1c2"><b>${s.n}</b> posts noted (24 h)</span><span class="t" style="--c:#ff9f1c"><b>${s.sentiment.neg}</b> negative</span><span class="t" style="--c:#2ee6a6"><b>${s.sentiment.pos}</b> positive</span><span class="t" style="--c:#4cc9f0"><b>${s.own}</b> county posts${s.reach ? `, reach ${N(s.reach)}` : ''}</span></div>${s.topics.length ? `<p class="meta">Most talked about: ${s.topics.slice(0, 4).map(([k, c]) => `${esc(TOPICS[k] || k)} (${c})`).join(', ')}</p>` : ''}` : '';
  const L = P.filter(p => f === 'all' ? true : f === 'mis' ? p.misinfo : f === 'neg' ? p.sentiment === 'neg' && !p.own : f === 'own' ? p.own : Date.parse(p.at) >= t - 24 * 3600000);
  $('#posts').innerHTML = L.map(p => { const on = S.open === p.id, sn = SENTIMENT[p.sentiment] || SENTIMENT.neu;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${p.own ? '#4cc9f0' : p.misinfo ? '#ff3b5c' : sn.color}" data-open="${p.id}"><div class="ch"><div class="am"><b>${p.own ? 'County post: ' : ''}${esc(p.text)}</b><span>${esc(PLATFORMS[p.platform] || '')}${p.topic ? ` · ${esc(TOPICS[p.topic])}` : ''}${p.own ? (p.reach ? ` · reach ${N(p.reach)}` : '') : ` · ${esc(sn.label.toLowerCase())}${p.reach2 ? ` · ${esc(REACH[p.reach2].label.toLowerCase())}` : ''}`}${p.where ? ` · ${esc(p.where)}` : ''} · ${esc(when(p.at))}</span></div>${p.exercise ? '<span class="ex">EX</span>' : ''}${p.misinfo ? `<span class="eamis">${p.rumorId ? 'In rumor control' : 'Misinformation'}</span>` : ''}</div>
      ${misUnsent(p) ? '<div class="btns"><button class="small primary-soft" data-rumor>Send to rumor control</button></div>' : ''}
      ${on ? `<div class="cd">${p.link ? `<p class="meta"><a href="${esc(/^https?:\/\//.test(p.link) ? p.link : '#')}" target="_blank" rel="noopener noreferrer">Open the post</a></p>` : ''}<div class="btns"><button class="small" data-edit="${p.own ? 'own' : 'post'}">Edit</button><button class="small ghost danger" data-del="easocial">Remove</button></div></div>` : ''}</div>`; }).join('') || `<p class="hint">${P.length ? 'None with that filter.' : 'No posts noted yet. Check the county and city pages, Nextdoor and the local news comments on a schedule.'}</p>`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['contact', 'official', 'outreach', 'faq', 'post', 'own'];
const COL = { contact: 'eacontacts', official: 'eaofficials', outreach: 'eaoutreach', faq: 'eafaqs', post: 'easocial', own: 'easocial' };
const CONTACT_DEFAULT = { briefing: 'done', inquiry: 'open', request: 'open', visit: 'scheduled' };
function openForm(kind, rec = null) {
  if (kind !== 'official' && !needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'contact') { const O = officials(), sel = new Set(r.officials || []);
    f.innerHTML = `<h3>${rec ? 'Edit' : 'Briefing, inquiry or visit'}</h3>
    <div class="row three"><label>What<select id="k_kind">${opts(CONTACT_KINDS, r.kind || 'briefing')}</select></label><label>When<input id="k_at" type="datetime-local" value="${localInput(r.at || now())}"></label><label>Due back<input id="k_due" type="datetime-local" value="${r.due ? localInput(r.due) : ''}"></label></div>
    <fieldset class="eachips"><legend class="meta">Who</legend>${O.length ? O.map(o => `<label><input type="checkbox" data-off="${o.id}"${sel.has(o.id) ? ' checked' : ''}>${esc(o.name || OFFICES[o.office]?.label)}</label>`).join('') : '<span class="meta">Add officials to the roster first (below).</span>'}</fieldset>
    <label>Subject<input id="k_sub" value="${v('subject')}" placeholder="Morning situation update; debris pickup on CR 241; tour of Main St"></label>
    <label>What they were told, or what they asked<textarea id="k_told" rows="3">${v('told')}</textarea></label>
    <label>Our answer<textarea id="k_ans" rows="2">${v('answer')}</textarea></label>${save(rec ? 'Save' : 'Add')}`; }
  else if (kind === 'official') f.innerHTML = `<h3>${rec ? 'Edit official' : 'Elected official'}</h3>
    <div class="row three"><label>Office<select id="o_off">${opts(OFFICES, r.office || 'commissioner')}</select></label><label>Name<input id="o_name" value="${v('name')}" autocomplete="off"></label><label>District or place<input id="o_dist" value="${v('district')}" placeholder="Pct 2; District 4; Crandall"></label></div>
    <div class="row three"><label>Staff contact<input id="o_staff" value="${v('staff')}" placeholder="Chief of staff or district director"></label><label>Phone<input id="o_ph" type="tel" value="${v('phone')}"></label><label>Email<input id="o_em" type="email" value="${v('email')}"></label></div>
    <label>Notes<input id="o_note" value="${v('note')}" placeholder="Prefers a text before a call; Spanish speaker on staff"></label>${save(rec ? 'Save' : 'Add official')}`;
  else if (kind === 'outreach') { const L = new Set(r.languages || []);
    f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Outreach'}</h3>
    <div class="row three"><label>Kind<select id="c_kind">${opts(OUTREACH_KINDS, r.kind || 'canvass')}</select></label><label>Area or event<input id="c_name" value="${v('name')}" placeholder="Oak Ridge subdivision; First Baptist town hall"></label><label>Status<select id="c_st">${opts(OUTREACH_STATUS, r.status || 'planned')}</select></label></div>
    <div class="row three"><label>Team or lead<input id="c_team" value="${v('team')}" placeholder="CERT team 2"></label><label>When<input id="c_at" type="datetime-local" value="${localInput(r.at || now())}"></label><label>Flyers or handouts<input id="c_fly" type="number" min="0" value="${v('flyers')}"></label></div>
    <div class="row three"><label>Doors knocked<input id="c_doors" type="number" min="0" value="${v('doors')}"></label><label>People reached<input id="c_cont" type="number" min="0" value="${v('contacts')}"></label><label>Attendance<input id="c_att" type="number" min="0" value="${v('attendance')}"></label></div>
    <fieldset class="eachips"><legend class="meta">Languages used besides English</legend>${Object.entries(LANGUAGES).map(([k, l]) => `<label><input type="checkbox" data-lang="${k}"${L.has(k) ? ' checked' : ''}>${esc(l)}</label>`).join('')}</fieldset>
    <label>Concerns heard (no names)<textarea id="c_con" rows="3" placeholder="Debris pickup schedule; when power returns; FEMA registration help">${v('concerns')}</textarea></label>
    <div class="row"><label>Follow-ups owed<input id="c_fu" type="number" min="0" value="${v('followups')}"></label><label>Follow-ups done<input id="c_fd" type="number" min="0" value="${v('followupsDone')}"></label></div>${placeBtn(r)}${save(rec ? 'Save' : 'Add outreach')}`; }
  else if (kind === 'faq') f.innerHTML = `<h3>${rec ? 'Answer the question' : 'Question the line cannot answer'}</h3>
    <div class="row"><label>Question<input id="q_q" value="${v('q')}" placeholder="When will debris be picked up on my street?"></label><label>Topic<select id="q_t">${opts(TOPICS, r.topic || 'other', x => x)}</select></label></div>
    <label>Answer for the call takers<textarea id="q_a" rows="3">${v('answer')}</textarea></label><p class="hzhint">An answer is drafted here, then approved by the PIO before the line reads it.</p>${save(rec ? 'Save' : 'Add question')}`;
  else if (kind === 'post') f.innerHTML = `<h3>${rec ? 'Edit' : 'Post seen'}</h3>
    <label>What it says (the gist, no names)<textarea id="p_txt" rows="2">${v('text')}</textarea></label>
    <div class="row three"><label>Platform<select id="p_pl">${opts(PLATFORMS, r.platform || 'facebook', x => x)}</select></label><label>Topic<select id="p_t">${opts(TOPICS, r.topic || 'other', x => x)}</select></label><label>Tone<select id="p_s">${opts(SENTIMENT, r.sentiment || 'neu')}</select></label></div>
    <div class="row three"><label>Reach<select id="p_r">${opts(REACH, r.reach2 || 'few')}</select></label><label>Group or page<input id="p_w" value="${v('where')}" placeholder="Crandall Community Forum"></label><label>Link<input id="p_l" type="url" value="${v('link')}"></label></div>
    <label class="chk"><input type="checkbox" id="p_mis"${r.misinfo ? ' checked' : ''}> Misinformation</label>${save(rec ? 'Save' : 'Add')}`;
  else if (kind === 'own') f.innerHTML = `<h3>${rec ? 'Edit' : 'County post'}</h3>
    <label>What we posted<textarea id="w_txt" rows="2">${v('text')}</textarea></label>
    <div class="row three"><label>Platform<select id="w_pl">${opts(PLATFORMS, r.platform || 'facebook', x => x)}</select></label><label>Topic<select id="w_t">${opts(TOPICS, r.topic || 'other', x => x)}</select></label><label>Reach so far<input id="w_r" type="number" min="0" value="${v('reach')}"></label></div>
    <label>Link<input id="w_l" type="url" value="${v('link')}"></label>${save(rec ? 'Save' : 'Add')}`;
  f.querySelector('input, select, textarea')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', ex = { exercise: isEx() }, k = S.form;
  if (k === 'contact') {
    const kind = val('k_kind'), rec = { kind, at: toUTC(val('k_at')) || now(), due: toUTC(val('k_due')) || null, officials: $$('[data-off]:checked').map(x => x.dataset.off), subject: val('k_sub'), told: val('k_told'), answer: val('k_ans') };
    if (!rec.officials.length) return toast('Pick who.', true);
    if (S.edit) store.put('eacontacts', { id: S.edit, ...rec });
    else { const c = store.put('eacontacts', { incidentId: S.inc, by: me(), status: CONTACT_DEFAULT[kind], ...ex, ...rec }); log(`${CONTACT_KINDS[kind].label}: ${rec.officials.map(offShort).join(', ')}${rec.subject ? `, ${rec.subject}` : ''}.`, { eaContact: c.id }); }
  } else if (k === 'official') {
    const rec = { office: val('o_off'), name: val('o_name'), district: val('o_dist'), staff: val('o_staff'), phone: val('o_ph'), email: val('o_em'), note: val('o_note') };
    if (S.edit) store.put('eaofficials', { id: S.edit, ...rec }); else store.put('eaofficials', rec);
  } else if (k === 'outreach') {
    const pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {};
    const rec = { kind: val('c_kind'), name: val('c_name'), status: val('c_st'), team: val('c_team'), at: toUTC(val('c_at')) || now(), flyers: int(val('c_fly')), doors: int(val('c_doors')), contacts: int(val('c_cont')), attendance: int(val('c_att')), languages: $$('[data-lang]:checked').map(x => x.dataset.lang), concerns: val('c_con'), followups: int(val('c_fu')), followupsDone: Math.min(int(val('c_fd')), int(val('c_fu'))), ...pos };
    if (!rec.name) return toast('Name the area or event.', true);
    if (S.edit) { const old = store.get('eaoutreach', S.edit); store.put('eaoutreach', { id: S.edit, ...rec }); if (old.status !== rec.status) log(`Outreach ${rec.name}: ${OUTREACH_STATUS[rec.status].label.toLowerCase()}.`, { eaOutreach: S.edit }); }
    else { const o = store.put('eaoutreach', { incidentId: S.inc, by: me(), lat: null, lon: null, ...ex, ...rec }); log(`Outreach: ${OUTREACH_KINDS[o.kind].label.toLowerCase()}, ${o.name}${o.team ? ` (${o.team})` : ''}, ${OUTREACH_STATUS[o.status].label.toLowerCase()}.`, { eaOutreach: o.id }); }
  } else if (k === 'faq') {
    const rec = { q: val('q_q'), topic: val('q_t'), answer: val('q_a') };
    if (!rec.q) return toast('Write the question.', true);
    if (S.edit) { const old = store.get('eafaqs', S.edit); store.put('eafaqs', { id: S.edit, ...rec, ...(rec.answer !== (old.answer || '') ? { status: rec.answer ? 'drafted' : 'open', approvedBy: '' } : {}) }); }
    else { const f = store.put('eafaqs', { incidentId: S.inc, by: me(), asked: 1, status: rec.answer ? 'drafted' : 'open', ...ex, ...rec }); log(`Inquiry line question needing an answer: ${f.q}`, { eaFaq: f.id }); }
  } else if (k === 'post') {
    const rec = { text: val('p_txt'), platform: val('p_pl'), topic: val('p_t'), sentiment: val('p_s'), reach2: val('p_r'), where: val('p_w'), link: val('p_l'), misinfo: $('#p_mis').checked };
    if (!rec.text) return toast('Write what the post says.', true);
    if (S.edit) store.put('easocial', { id: S.edit, ...rec }); else { const p = store.put('easocial', { incidentId: S.inc, by: me(), own: false, at: now(), ...ex, ...rec }); if (p.misinfo) log(`Misinformation seen on ${PLATFORMS[p.platform]}: ${p.text}`, { eaPost: p.id }); }
  } else if (k === 'own') {
    const rec = { text: val('w_txt'), platform: val('w_pl'), topic: val('w_t'), reach: int(val('w_r')) || null, link: val('w_l') };
    if (!rec.text) return toast('Write what was posted.', true);
    if (S.edit) store.put('easocial', { id: S.edit, ...rec }); else store.put('easocial', { incidentId: S.inc, by: me(), own: true, at: now(), ...ex, ...rec });
  }
  closeForm(); render();
}
function starter() {
  const have = new Set(officials().map(o => o.office));
  const add = ['county_judge', 'commissioner', 'commissioner', 'commissioner', 'commissioner', 'sheriff', 'mayor', 'state_rep', 'state_sen', 'us_rep', 'us_sen', 'us_sen'].filter(o => !have.has(o));
  if (!add.length) return toast('The usual offices are already on the roster.');
  const pct = { commissioner: 0 };
  for (const o of add) store.put('eaofficials', { office: o, name: '', district: o === 'commissioner' ? `Pct ${++pct.commissioner}` : '' });
  toast(`${add.length} offices added. Type each name and staff contact.`); render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['out', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'out', type: 'circle', source: 'out', paint: { 'circle-radius': ['case', ['get', 'sel'], 11, 8], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'fo'], '#ffd166', '#04070b'], 'circle-stroke-width': ['case', ['get', 'fo'], 3, 1] } });
  map.addLayer({ id: 'outlbl', type: 'symbol', source: 'out', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top' }, paint: { 'text-color': '#e6edf5', 'text-halo-color': '#04070b', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'out' });
  layerPanel(map, { key: 'affairs', groups: [{ id: 'out', label: 'Community outreach', swatch: '#4cc9f0', layers: ['out', 'outlbl'], on: true }, ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
function drawMap() {
  if (!mapReady) return;
  const O = outreach().filter(o => o.lat != null && isFinite(o.lat));
  map.getSource('out').setData({ type: 'FeatureCollection', features: O.map(o => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+o.lon, +o.lat] }, properties: { id: o.id, sel: S.open === o.id, name: o.name, color: (OUTREACH_STATUS[o.status] || OUTREACH_STATUS.planned).color, fo: followOpen(o) > 0 } })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  if (!fitted && O.length) { fitted = true; const b = new maplibregl.LngLatBounds(); O.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 14, duration: 0 }); }
  $('#legend').innerHTML = `${Object.values(OUTREACH_STATUS).map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}<span><i style="background:#3a4a5e;outline:2px solid #ffd166"></i>Follow-ups owed</span>`;
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['out'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab('com'); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
map.on('mouseenter', 'out', () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', 'out', () => { if (!S.place) map.getCanvas().style.cursor = ''; });
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:affairsTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#sFilter').addEventListener('change', renderSocial);
$('#bStarter').addEventListener('click', starter);
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.cst) { if (!needMe()) { renderContacts(); return; } const c = store.get('eacontacts', d.cst), st = e.target.value; store.put('eacontacts', { id: c.id, status: st, [`${st}At`]: now() }); log(`${CONTACT_KINDS[c.kind].label} (${(c.officials || []).map(offShort).join(', ')}${c.subject ? `, ${c.subject}` : ''}): ${CONTACT_STATUS[st].label.toLowerCase()}.`, { eaContact: c.id }); later(); return; }
  if (d.ost) { if (!needMe()) { renderOutreach(); return; } const o = store.get('eaoutreach', d.ost), st = e.target.value; store.put('eaoutreach', { id: o.id, status: st }); log(`Outreach ${o.name}: ${OUTREACH_STATUS[st].label.toLowerCase()}.`, { eaOutreach: o.id }); later(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const tap = e.target.closest('[data-tap]')?.dataset.tap;
  if (tap) { if (!needInc() || !needMe()) return; store.put('eacalls', { incidentId: S.inc, topic: tap, n: 1, at: now(), by: me(), exercise: isEx() }); renderLine(); renderAlert(); renderTally(); return; }
  if (e.target.id === 'bUndo') { const last = calls().filter(c => c.by === me()).sort((a, b) => b.at.localeCompare(a.at))[0]; if (last) { store.put('eacalls', { id: last.id, deletedAt: now() }); toast(`Removed one ${TOPICS[last.topic].toLowerCase()} call.`); render(); } return; }
  if (e.target.closest('select, input, a, textarea, summary, label')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = e.target.closest('[data-open]')?.dataset.open || S.open; if (!id) return;
  if (e.target.closest('[data-rumor]')) { if (!needMe()) return; const p = store.get('easocial', id); const r = store.put('jicrumors', { incidentId: S.inc, n: store.list('jicrumors', x => x.incidentId === S.inc).length + 1, by: me(), exercise: isEx(), ...rumorFrom(p) }); store.put('easocial', { id, rumorId: r.id }); log(`Sent to rumor control (R${r.n}): ${p.text}`, { eaPost: id, jicRumor: r.id }); toast(`Rumor R${r.n} is on the <a href="jic.html?incident=${S.inc}">Joint Information Center</a> for the facts and a response.`); render(); return; }
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  const del = e.target.dataset.del; if (del) { if (confirm('Remove this record?')) { store.put(del, { id, deletedAt: now() }); S.open = null; render(); } return; }
  if (e.target.closest('[data-fdone]')) { if (!needMe()) return; const o = store.get('eaoutreach', id); store.put('eaoutreach', { id, followupsDone: Math.min(+o.followups || 0, (+o.followupsDone || 0) + 1) }); log(`Outreach ${o.name}: a follow-up done, ${followOpen(store.get('eaoutreach', id))} still owed.`, { eaOutreach: id }); render(); return; }
  if (e.target.closest('[data-approve]')) { if (!needMe()) return; const f = store.get('eafaqs', id); store.put('eafaqs', { id, status: 'approved', approvedBy: me(), approvedAt: now() }); log(`Inquiry line answer approved: ${f.q}`, { eaFaq: id }); render(); return; }
  if (e.target.closest('[data-asked]')) { const f = store.get('eafaqs', id); store.put('eafaqs', { id, asked: (+f.asked || 1) + 1 }); render(); return; }
  if (e.target.closest('[data-retire]')) { if (!needMe()) return; const f = store.get('eafaqs', id); store.put('eafaqs', { id, status: 'retired' }); log(`Inquiry line answer no longer current: ${f.q}`, { eaFaq: id }); render(); }
});
function exportCsv(kind) {
  if (kind !== 'official' && !needInc()) return;
  let rows, name;
  if (kind === 'official') { name = 'elected_officials'; rows = [['Office', 'Name', 'District', 'Staff contact', 'Phone', 'Email', 'Notes']]; for (const o of officials()) rows.push([OFFICES[o.office]?.label, o.name, o.district, o.staff, o.phone, o.email, o.note]); }
  if (kind === 'contact') { name = 'official_contacts'; rows = [['When', 'What', 'Who', 'Subject', 'Told or asked', 'Answer', 'Due', 'Status', 'By', 'Exercise']]; for (const c of contacts()) rows.push([c.at, CONTACT_KINDS[c.kind]?.label, (c.officials || []).map(i => offName(store.get('eaofficials', i))).join('; '), c.subject, c.told, c.answer, c.due || '', CONTACT_STATUS[c.status]?.label, c.by, c.exercise ? 'yes' : '']); }
  if (kind === 'outreach') { name = 'community_outreach'; rows = [['When', 'Kind', 'Area or event', 'Team', 'Status', 'Doors', 'People reached', 'Attendance', 'Flyers', 'Languages', 'Concerns', 'Follow-ups owed', 'Follow-ups done', 'Lat', 'Lon', 'Exercise']]; for (const o of outreach()) rows.push([o.at, OUTREACH_KINDS[o.kind]?.label, o.name, o.team, OUTREACH_STATUS[o.status]?.label, o.doors, o.contacts, o.attendance, o.flyers, (o.languages || []).map(l => LANGUAGES[l]).join('; '), o.concerns, o.followups, o.followupsDone, o.lat ?? '', o.lon ?? '', o.exercise ? 'yes' : '']); }
  if (kind === 'calls') { name = 'inquiry_line_calls'; rows = [['When', 'Topic', 'Calls', 'Logged by', 'Exercise']]; for (const c of calls().sort((a, b) => a.at.localeCompare(b.at))) rows.push([c.at, TOPICS[c.topic], c.n || 1, c.by, c.exercise ? 'yes' : '']); }
  if (kind === 'faq') { name = 'inquiry_line_questions'; rows = [['Question', 'Topic', 'Times asked', 'Answer', 'Status', 'Approved by', 'Exercise']]; for (const f of faqs()) rows.push([f.q, TOPICS[f.topic], f.asked, f.answer, FAQ_STATUS[f.status]?.label, f.approvedBy, f.exercise ? 'yes' : '']); }
  if (kind === 'post') { name = 'social_media'; rows = [['When', 'County post', 'Platform', 'Topic', 'What it says', 'Tone', 'Reach', 'Group or page', 'Misinformation', 'Rumor control', 'Link', 'Exercise']]; for (const p of posts()) rows.push([p.at, p.own ? 'yes' : '', PLATFORMS[p.platform], TOPICS[p.topic], p.text, p.own ? '' : SENTIMENT[p.sentiment]?.label, p.own ? (p.reach ?? '') : REACH[p.reach2]?.label, p.where, p.misinfo ? 'yes' : '', p.rumorId ? `R${store.get('jicrumors', p.rumorId)?.n ?? ''}` : '', p.link, p.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'));
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), officials: officials(), contacts: contacts(), outreach: outreach(), calls: calls(), faqs: faqs(), posts: posts() });
  box.innerHTML = `<h3>External affairs status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 3)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 15, exercise: isEx() }); toast('Status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['eaofficials', 'eacontacts', 'eaoutreach', 'eacalls', 'eafaqs', 'easocial', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); later(); });
setInterval(() => { if (!S.form && S.inc) { renderAlert(); if (S.tab === 'line') renderLine(); } }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:affairsTab'); if (['off', 'com', 'line', 'soc'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
