// Joint Information Center (ESF 15): public messages drafted by the PIO and
// approved and delivered by the Policy Group, media inquiries, rumor control
// and the briefing schedule. Every step goes on the incident log.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, profile } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { when, localInput, toUTC } from './when.js';
import {
  MSG_KINDS, MSG_STATUS, EX_LINE, outText, charCheck, editMessage, decide, standingApproval, canDeliver,
  MEDIA_STATUS, mediaOpen, minsLeft, overdue, SPREAD, RUMOR_STATUS, rumorOpen, rumorDraft,
  BRIEF_KINDS, BRIEF_STATUS, nextBriefing, statusText,
} from './jiclib.js';

mountShell({ module: 'jic' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'msg', form: null, edit: null, open: null, deliver: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'incident').replace(/[^\w-]+/g, '_');
const of = (col) => S.inc ? store.list(col, x => x.incidentId === S.inc).sort((a, b) => a.n - b.n) : [];
const nextN = (col) => store.list(col, x => x.incidentId === S.inc).length + 1;
function log(text, extra = {}) { store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 15, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const channels = () => store.settings().jicChannels || ['County website', 'Facebook', 'X (Twitter)', 'Nextdoor', 'News release to media', 'Press conference'];
const para = (t) => esc(t).replace(/\n/g, '<br>');

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? `<p class="ffex"><b>EXERCISE.</b> Every message here is copied and delivered between "${EX_LINE}" lines.</p>` : '';
  if (!S.inc) { for (const id of ['msgs', 'medias', 'rumors', 'briefs']) $(`#${id}`).innerHTML = '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first.</p>'; renderChannels(); return; }
  renderNext(); renderMsgs(); renderMedia(); renderRumors(); renderBriefs(); renderChannels();
}
function renderNext() {
  const nb = nextBriefing(of('jicbriefings'));
  const od = of('jicmedia').filter(x => overdue(x)), aw = of('jicmsgs').filter(m => m.status === 'review');
  const bits = [];
  if (aw.length) bits.push(`<span class="jicn" style="--c:#ffd166"><b>${aw.length}</b> awaiting Policy Group</span>`);
  if (od.length) bits.push(`<span class="jicn" style="--c:#ff3b5c"><b>${od.length}</b> media past deadline</span>`);
  if (nb) { const m = Math.round((Date.parse(nb.at) - Date.now()) / 60000); bits.push(`<span class="jicn" style="--c:#4cc9f0">Next: <b>${esc(BRIEF_KINDS[nb.kind] || 'Briefing')}</b> ${esc(when(nb.at))}${m >= 0 ? ` (in ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`})` : ' (now)'}</span>`); }
  $('#next').innerHTML = bits.length ? `<div class="jicnext">${bits.join('')}</div>` : '';
}
function renderMsgs() {
  const all = of('jicmsgs'), f = $('#mFilter').value;
  const counts = Object.fromEntries(Object.keys(MSG_STATUS).map(k => [k, all.filter(m => m.status === k).length]));
  $('#tnMsg').textContent = counts.review ? `(${counts.review} to approve)` : all.length ? `(${all.length})` : '';
  $('#mTally').innerHTML = ['review', 'returned', 'approved', 'released', 'draft'].map(k => counts[k] ? `<span class="t${k === 'review' ? ' hot' : ''}" style="--c:${MSG_STATUS[k].color}"><b>${counts[k]}</b> ${esc(MSG_STATUS[k].label.toLowerCase())}</span>` : '').join('');
  const order = ['review', 'returned', 'approved', 'draft', 'released', 'withdrawn'];
  const L = all.filter(m => f === 'all' ? true : f === 'draft' ? ['draft', 'returned'].includes(m.status) : f ? m.status === f : m.status !== 'withdrawn')
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  $('#msgs').innerHTML = L.map(msgCard).join('') || `<p class="hint">${all.length ? 'None with that filter.' : 'No messages yet. Draft the first public message; it goes to the Policy Group for approval before anyone delivers it.'}</p>`;
}
function msgCard(m) {
  const on = S.open === m.id, st = MSG_STATUS[m.status], k = MSG_KINDS[m.kind] || MSG_KINDS.release, v = (m.versions || []).length;
  const appr = standingApproval(m), lastDec = (m.approvals || []).slice(-1)[0];
  let body = '';
  if (on) {
    const cc = charCheck(m.kind, outText(m.body, m.exercise));
    body = `<div class="cd">
      <div class="jicbody">${para(outText(m.body, m.exercise))}</div>
      ${m.bodyEs ? `<div class="jicbody es"><span class="faint">Español</span><br>${para(outText(m.bodyEs, m.exercise))}</div>` : ''}
      ${cc.limit ? `<p class="meta${cc.over ? ' warnl' : ''}">${cc.n} of ${cc.limit} characters${cc.over ? `: too long for ${esc(k.label.toLowerCase())}` : ''}${cc.legacyOver ? '. Older phones show only 90.' : ''}</p>` : ''}
      <p class="meta">${esc(k.label)}${m.audience ? ` · for ${esc(m.audience)}` : ''} · version ${v} · drafted by ${esc(m.by || '?')} ${esc(when(m.createdAt))}</p>
      ${m.status === 'returned' && lastDec ? `<p class="jicret"><b>Returned by ${esc(lastDec.by)}${lastDec.title ? `, ${esc(lastDec.title)}` : ''}:</b> ${esc(lastDec.comment || 'no comment')}</p>` : ''}
      ${appr ? `<p class="jicok">Approved by <b>${esc(appr.by)}</b>${appr.title ? `, ${esc(appr.title)}` : ''}, ${esc(when(appr.at))}${appr.comment ? `: ${esc(appr.comment)}` : ''}</p>` : ''}
      ${m.status === 'released' ? `<p class="jicok">Delivered by <b>${esc(m.release?.by || '?')}</b> ${esc(when(m.release?.at))}${m.release?.channels?.length ? ` via ${esc(m.release.channels.join(', '))}` : ''}</p>` : ''}
      ${m.status === 'review' ? reviewBox() : ''}
      ${S.deliver === m.id ? deliverBox() : ''}
      <div class="btns">${msgActions(m)}</div>
      ${(m.approvals || []).length || v > 1 ? `<details class="jichist"><summary>History: ${v} version${v === 1 ? '' : 's'}, ${(m.approvals || []).length} decision${(m.approvals || []).length === 1 ? '' : 's'}</summary>
        <ol>${[...(m.versions || []).map(x => ({ at: x.at, t: `Version ${x.v} by ${x.by}` })), ...(m.approvals || []).map(a => ({ at: a.at, t: `${a.decision === 'approve' ? 'Approved' : 'Returned'} (version ${a.v}) by ${a.by}${a.title ? `, ${a.title}` : ''}${a.comment ? `: ${a.comment}` : ''}` }))].sort((a, b) => a.at.localeCompare(b.at)).map(x => `<li>${esc(when(x.at))}: ${esc(x.t)}</li>`).join('')}</ol></details>` : ''}
    </div>`;
  }
  return `<div class="ccard${on ? ' on' : ''}${['released', 'withdrawn'].includes(m.status) ? ' re' : ''}" style="--c:${st.color}" data-open="${m.id}">
    <div class="ch"><span class="an">M${m.n}</span><div class="am"><b>${esc(m.title)}</b><span>${esc(k.label)}${m.audience ? ` · ${esc(m.audience)}` : ''} · v${v}${m.exercise ? ' · EXERCISE' : ''}</span></div>${pill(st.color, st.label)}</div>${body}</div>`;
}
function msgActions(m) {
  const b = [];
  if (['draft', 'returned'].includes(m.status)) b.push('<button class="small primary-soft" data-mact="submit">Send to Policy Group</button>');
  if (canDeliver(m)) b.push('<button class="small primary-soft" data-mact="deliver">Record delivery</button>');
  if (!['released', 'withdrawn'].includes(m.status)) b.push('<button class="small" data-edit="msg">Edit</button>');
  b.push('<button class="small" data-mact="copy">Copy text</button>');
  if (m.status === 'released') b.push('<button class="small" data-mact="update">Write an update</button>');
  if (!['released', 'withdrawn'].includes(m.status)) b.push('<button class="small ghost" data-mact="withdraw">Withdraw</button>');
  return b.join('');
}
function reviewBox() {
  const p = profile();
  return `<div class="jicrev"><div class="flbl">Policy Group decision</div>
    <div class="row"><label>Your name<input id="r_by" value="${esc(me() || '')}"></label><label>Title<input id="r_title" value="${esc(p.title || '')}" placeholder="County Judge, Mayor, Emergency Management Coordinator"></label></div>
    <label>Comment<input id="r_c" placeholder="Required when returning: what to change"></label>
    <div class="btns"><button class="small primary" data-mact="approve">Approve</button><button class="small" data-mact="return">Return for changes</button></div></div>`;
}
function deliverBox() {
  return `<div class="jicrev"><div class="flbl">Delivery</div>
    <div class="needs">${channels().map(c => `<label class="chk"><input type="checkbox" data-ch="${esc(c)}"> ${esc(c)}</label>`).join('')}</div>
    <div class="row"><label>Delivered by<input id="d_by" value="${esc(me() || '')}" placeholder="Policy Group member"></label><label>When<input id="d_at" type="datetime-local" value="${esc(localInput(Date.now()))}"></label></div>
    <label>Other channel<input id="d_other" placeholder="KAUF radio, school district app"></label>
    <div class="btns"><button class="small primary" data-mact="delivered">Delivered</button><button class="small ghost" data-mact="nodeliver">Cancel</button></div></div>`;
}
function renderMedia() {
  const all = of('jicmedia'), open = all.filter(mediaOpen), od = all.filter(x => overdue(x));
  $('#tnMedia').textContent = od.length ? `(${od.length} late)` : open.length ? `(${open.length})` : '';
  const L = all.sort((a, b) => mediaOpen(b) - mediaOpen(a) || (a.deadline || '9').localeCompare(b.deadline || '9'));
  $('#medias').innerHTML = L.map(x => {
    const on = S.open === x.id, st = MEDIA_STATUS[x.status], ml = minsLeft(x), late = overdue(x);
    const dl = x.deadline ? (mediaOpen(x) ? (late ? `${Math.abs(ml) < 60 ? `${Math.abs(ml)} min` : `${Math.round(Math.abs(ml) / 60)} h`} past deadline` : `deadline in ${ml < 60 ? `${ml} min` : `${Math.round(ml / 60)} h`}`) : `deadline ${when(x.deadline)}`) : 'no deadline';
    return `<div class="ccard${on ? ' on' : ''}${mediaOpen(x) ? '' : ' re'}" style="--c:${late ? '#ff3b5c' : st.color}" data-open="${x.id}">
      <div class="ch"><span class="an">Q${x.n}</span><div class="am"><b>${esc(x.outlet)}${x.reporter ? `: ${esc(x.reporter)}` : ''}</b><span>${esc(x.question.slice(0, 90))}${x.question.length > 90 ? '…' : ''}</span></div>${pill(late ? '#ff3b5c' : st.color, late ? 'Past deadline' : st.label)}</div>
      ${on ? `<div class="cd"><p>${para(x.question)}</p><p class="meta">${esc(dl)}${x.contact ? ` · ${esc(x.contact)}` : ''}${x.assignedTo ? ` · assigned to ${esc(x.assignedTo)}` : ''} · logged ${esc(when(x.createdAt))} by ${esc(x.by || '?')}</p>
        ${x.response ? `<div class="jicbody">${para(x.response)}</div><p class="meta">${esc(MEDIA_STATUS[x.status].label)} ${esc(when(x.answeredAt))}${x.answeredBy ? ` by ${esc(x.answeredBy)}` : ''}</p>` : ''}
        ${mediaOpen(x) ? `<label class="jiclbl">Answer given (or why declined)<textarea id="q_resp" rows="3"></textarea></label>` : ''}
        <div class="btns">${mediaOpen(x) ? `<button class="small" data-qact="assign">Assign</button><button class="small primary-soft" data-qact="answered">Answered</button><button class="small" data-qact="declined">Declined or referred</button>` : '<button class="small" data-qact="reopen">Reopen</button>'}<button class="small" data-edit="media">Edit</button></div></div>` : ''}</div>`;
  }).join('') || '<p class="hint">No media inquiries. Log each call or email with the outlet, the question and the deadline.</p>';
}
function renderRumors() {
  const all = of('jicrumors'), open = all.filter(rumorOpen);
  $('#tnRumor').textContent = open.length ? `(${open.length})` : '';
  const L = all.sort((a, b) => rumorOpen(b) - rumorOpen(a) || (SPREAD[b.spread]?.rank || 0) - (SPREAD[a.spread]?.rank || 0));
  $('#rumors').innerHTML = L.map(r => {
    const on = S.open === r.id, st = RUMOR_STATUS[r.status], sp = SPREAD[r.spread] || SPREAD.low, msg = r.msgId && store.get('jicmsgs', r.msgId);
    return `<div class="ccard${on ? ' on' : ''}${rumorOpen(r) ? '' : ' re'}" style="--c:${rumorOpen(r) ? sp.color : '#6b7a8c'}" data-open="${r.id}">
      <div class="ch"><span class="an">R${r.n}</span><div class="am"><b>${esc(r.heard)}</b><span>${esc(sp.label)}${r.source ? ` · heard on ${esc(r.source)}` : ''}</span></div>${pill(st.color, st.label)}</div>
      ${on ? `<div class="cd">${r.facts ? `<p><b>Facts:</b> ${para(r.facts)}</p><p class="meta">Verified${r.verifiedBy ? ` with ${esc(r.verifiedBy)}` : ''}</p>` : '<p class="meta">Facts not verified yet. Edit to add them and who confirmed them.</p>'}
        ${msg ? `<p class="meta">Response: <a href="#" data-goto="${msg.id}">M${msg.n} ${esc(msg.title)}</a> (${esc(MSG_STATUS[msg.status].label.toLowerCase())})</p>` : ''}
        <div class="btns">${rumorOpen(r) ? `${r.facts && !msg ? '<button class="small primary-soft" data-ract="draft">Draft a response</button>' : ''}${r.status !== 'responded' ? '<button class="small" data-ract="responded">Response is out</button>' : ''}<button class="small" data-ract="closed">Close</button>` : '<button class="small" data-ract="open">Reopen</button>'}<button class="small" data-edit="rumor">Edit</button></div></div>` : ''}</div>`;
  }).join('') || '<p class="hint">No rumors logged. Log what people are saying and where you heard it, then check the facts.</p>';
}
function renderBriefs() {
  const all = of('jicbriefings').sort((a, b) => a.at.localeCompare(b.at)), nb = nextBriefing(all);
  $('#tnBrief').textContent = nb ? `(next ${new Date(nb.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })})` : '';
  $('#briefs').innerHTML = all.map(b => {
    const on = S.open === b.id, st = BRIEF_STATUS[b.status], tp = b.msgId && store.get('jicmsgs', b.msgId);
    return `<div class="ccard${on ? ' on' : ''}${b.status === 'scheduled' ? '' : ' re'}${nb?.id === b.id ? ' jicnb' : ''}" style="--c:${st.color}" data-open="${b.id}">
      <div class="ch"><div class="am"><b>${esc(BRIEF_KINDS[b.kind] || 'Briefing')}: ${esc(when(b.at))}</b><span>${esc(b.place || 'Place not set')}${b.speakers ? ` · ${esc(b.speakers)}` : ''}</span></div>${pill(st.color, st.label)}</div>
      ${on ? `<div class="cd">${tp ? `<p class="meta">Talking points: <a href="#" data-goto="${tp.id}">M${tp.n} ${esc(tp.title)}</a> (${esc(MSG_STATUS[tp.status].label.toLowerCase())})</p>` : ''}${b.note ? `<p class="meta">${para(b.note)}</p>` : ''}
        <div class="btns">${b.status === 'scheduled' ? '<button class="small primary-soft" data-bact="held">Held</button><button class="small" data-bact="cancelled">Cancelled</button>' : '<button class="small" data-bact="scheduled">Back to scheduled</button>'}<button class="small" data-edit="brief">Edit</button></div></div>` : ''}</div>`;
  }).join('') || '<p class="hint">No briefings scheduled. Add press conferences, media briefings and community meetings with their speakers.</p>';
}
function renderChannels() {
  $('#channels').innerHTML = `<p class="meta">Where your messages go. These are the choices when a delivery is recorded; they are kept for the agency.</p>
    <div class="jicchs">${channels().map((c, i) => `<span class="jicch">${esc(c)}<button class="small ghost" data-chrm="${i}" title="Remove">✕</button></span>`).join('')}</div>
    <div class="row jicchadd"><input id="ch_new" placeholder="Add a channel: CodeRED, city app, KAUF radio"><button class="small" data-chadd>Add</button></div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
const COL = { msg: 'jicmsgs', media: 'jicmedia', rumor: 'jicrumors', brief: 'jicbriefings' };
function openForm(kind, rec = null, preset = null) {
  if (!S.inc) return toast('Pick an incident first.', true);
  closeForm(); S.form = kind; S.edit = rec?.id || null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || preset || {}, v = (k) => esc(r[k] ?? '');
  if (kind === 'msg') {
    f.innerHTML = `<h3>${rec ? `Edit M${r.n}` : 'New message'}</h3>
      ${rec && ['review', 'approved', 'returned'].includes(rec.status) ? '<p class="jicret">Changing the words makes a new version and sends it back to draft. It needs the Policy Group again.</p>' : ''}
      <label>Title (for the list, not published)<input id="m_title" value="${v('title')}" placeholder="Shelter open at Crandall High School" autocomplete="off"></label>
      <div class="row"><label>Kind<select id="m_kind">${Object.entries(MSG_KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'release') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label><label>Audience<input id="m_aud" value="${v('audience')}" placeholder="Public, residents of Zone 3, media"></label></div>
      <label>Message<textarea id="m_body" rows="7" placeholder="What happened, what people should do, where to get more information, when the next update comes.">${v('body')}</textarea></label>
      <p class="meta" id="m_cc"></p>
      <label>Spanish version<textarea id="m_es" rows="4" placeholder="Mensaje en español">${v('bodyEs')}</textarea></label>
      <div class="btns"><button class="primary" data-save="submit">Save and send to Policy Group</button><button data-save="draft">Save draft</button><button class="ghost" data-cancel>Cancel</button></div>`;
    ccUpdate();
  } else if (kind === 'media') {
    f.innerHTML = `<h3>${rec ? `Edit Q${r.n}` : 'Media inquiry'}</h3>
      <div class="row"><label>Outlet<input id="q_out" value="${v('outlet')}" placeholder="WFAA, Kaufman Herald" autocomplete="off"></label><label>Reporter<input id="q_rep" value="${v('reporter')}"></label></div>
      <div class="row"><label>Phone or email<input id="q_con" value="${v('contact')}"></label><label>Deadline<input id="q_dl" type="datetime-local" value="${esc(r.deadline ? localInput(r.deadline) : '')}"></label></div>
      <label>Question<textarea id="q_q" rows="3">${v('question')}</textarea></label>
      <label>Assigned to<input id="q_as" list="dirNames" value="${v('assignedTo')}" placeholder="Who calls back"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Log inquiry'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'rumor') {
    f.innerHTML = `<h3>${rec ? `Edit R${r.n}` : 'Rumor'}</h3>
      <label>What people are saying<input id="r_heard" value="${v('heard')}" placeholder="The water is unsafe to drink in Crandall" autocomplete="off"></label>
      <div class="row"><label>Where it was heard<input id="r_src" value="${v('source')}" placeholder="Facebook group, call center, shelter"></label><label>How far it has spread<select id="r_sp">${Object.entries(SPREAD).map(([k, x]) => `<option value="${k}"${k === (r.spread || 'low') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label></div>
      <label>Verified facts<textarea id="r_facts" rows="3" placeholder="What is actually true, in plain words">${v('facts')}</textarea></label>
      <label>Confirmed with<input id="r_vby" value="${v('verifiedBy')}" placeholder="City Water Utilities, Public Works Director"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Log rumor'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'brief') {
    const tps = of('jicmsgs').filter(m => m.kind === 'talking' && m.status !== 'withdrawn');
    f.innerHTML = `<h3>${rec ? 'Edit briefing' : 'Briefing'}</h3>
      <div class="row"><label>Kind<select id="b_kind">${Object.entries(BRIEF_KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'press') ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><label>When<input id="b_at" type="datetime-local" value="${esc(localInput(r.at || Date.now() + 3600000))}"></label></div>
      <label>Where<input id="b_place" value="${v('place')}" placeholder="Courthouse steps; Facebook Live"></label>
      <label>Speakers<input id="b_sp" value="${v('speakers')}" placeholder="County Judge; Fire Chief; PIO moderates"></label>
      <label>Talking points<select id="b_msg"><option value="">None linked</option>${tps.map(m => `<option value="${m.id}"${m.id === r.msgId ? ' selected' : ''}>M${m.n} ${esc(m.title)} (${esc(MSG_STATUS[m.status].label.toLowerCase())})</option>`).join('')}</select></label>
      <label>Notes<input id="b_note" value="${v('note')}"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Schedule'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  f.querySelector('input, textarea')?.focus();
}
function ccUpdate() {
  const k = $('#m_kind')?.value, b = $('#m_body')?.value; if (k == null) return;
  const c = charCheck(k, outText(b, isEx()));
  $('#m_cc').innerHTML = c.limit ? `<span class="${c.over ? 'warnl' : ''}">${c.n} of ${c.limit} characters${isEx() ? ' (with the exercise lines)' : ''}</span>. ${esc(MSG_KINDS[k].limitNote)}.` : `${c.n} characters${isEx() ? ' with the exercise lines' : ''}.`;
}
function closeForm() { for (const k of Object.keys(COL)) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm(mode) {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), col = COL[S.form];
  if (S.form === 'msg') {
    const f = { title: val('m_title'), kind: val('m_kind'), audience: val('m_aud'), body: val('m_body'), bodyEs: val('m_es') };
    if (!f.title || !f.body) return toast('Give it a title and write the message.', true);
    let id = S.edit;
    if (S.edit) {
      const m = store.get(col, S.edit), r = editMessage(m, f, me(), now());
      store.put(col, { id, ...r.fields });
      if (r.reset) log(`Public message M${m.n} "${f.title}" changed after it went to the Policy Group: version ${r.fields.versions.length}, back to draft.`, { msgId: id });
    } else {
      const m = store.put(col, { incidentId: S.inc, n: nextN(col), status: 'draft', by: me(), exercise: isEx(), ...f, versions: [{ v: 1, body: f.body, bodyEs: f.bodyEs, by: me(), at: now() }], approvals: [] });
      id = m.id; log(`Public message M${m.n} drafted: "${f.title}" (${MSG_KINDS[f.kind].label.toLowerCase()}).`, { msgId: id });
      if (S.pendingRumor) { store.put('jicrumors', { id: S.pendingRumor, msgId: id }); S.pendingRumor = null; }
    }
    S.open = id; closeForm();
    if (mode === 'submit') submit(id);
    render(); return;
  }
  if (S.form === 'media') {
    const rec = { outlet: val('q_out'), reporter: val('q_rep'), contact: val('q_con'), deadline: toUTC(val('q_dl')), question: val('q_q'), assignedTo: val('q_as') };
    if (!rec.outlet || !rec.question) return toast('Give the outlet and the question.', true);
    if (S.edit) store.put(col, { id: S.edit, ...rec });
    else { const x = store.put(col, { incidentId: S.inc, n: nextN(col), status: rec.assignedTo ? 'assigned' : 'new', by: me(), exercise: isEx(), ...rec }); S.open = x.id; log(`Media inquiry Q${x.n} from ${x.outlet}${x.reporter ? ` (${x.reporter})` : ''}${x.deadline ? `, deadline ${when(x.deadline)}` : ''}: ${x.question.slice(0, 120)}`, { mediaId: x.id }); }
  } else if (S.form === 'rumor') {
    const rec = { heard: val('r_heard'), source: val('r_src'), spread: val('r_sp'), facts: val('r_facts'), verifiedBy: val('r_vby') };
    if (!rec.heard) return toast('Say what people are saying.', true);
    if (S.edit) { const old = store.get(col, S.edit); store.put(col, { id: S.edit, ...rec, ...(rec.facts && old.status === 'open' ? { status: 'verified', verifiedAt: now() } : {}) }); if (rec.facts && !old.facts) log(`Rumor R${old.n}: facts verified${rec.verifiedBy ? ` with ${rec.verifiedBy}` : ''}.`, { rumorId: S.edit }); }
    else { const x = store.put(col, { incidentId: S.inc, n: nextN(col), status: rec.facts ? 'verified' : 'open', by: me(), exercise: isEx(), ...rec }); S.open = x.id; log(`Rumor R${x.n} logged (${SPREAD[x.spread].label.toLowerCase()}): ${x.heard}`, { rumorId: x.id }); }
  } else if (S.form === 'brief') {
    const rec = { kind: val('b_kind'), at: toUTC(val('b_at')), place: val('b_place'), speakers: val('b_sp'), msgId: val('b_msg') || null, note: val('b_note') };
    if (!rec.at) return toast('When is it?', true);
    if (S.edit) store.put(col, { id: S.edit, ...rec });
    else { const x = store.put(col, { incidentId: S.inc, n: nextN(col), status: 'scheduled', by: me(), exercise: isEx(), ...rec }); S.open = x.id; log(`${BRIEF_KINDS[x.kind]} scheduled ${when(x.at)}${x.place ? ` at ${x.place}` : ''}${x.speakers ? `; speakers ${x.speakers}` : ''}.`, { briefingId: x.id }); }
  }
  closeForm(); render();
}
function submit(id) {
  const m = store.get('jicmsgs', id);
  store.put('jicmsgs', { id, status: 'review', submittedAt: now(), submittedBy: me() });
  log(`Public message M${m.n} "${m.title}" sent to the Policy Group for approval (version ${(m.versions || []).length}).`, { msgId: id });
  toast('Sent to the Policy Group. It shows in the Policy Room until someone decides.');
}

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:jicTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.open = null; closeForm(); store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); u.searchParams.delete('msg'); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#mFilter').addEventListener('change', renderMsgs);
document.addEventListener('input', (e) => { if (['m_body', 'm_kind'].includes(e.target.id)) ccUpdate(); });
document.addEventListener('change', (e) => { if (e.target.id === 'm_kind') ccUpdate(); });
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copied.'); } catch { toast('Copy did not work here; select the text and copy it.', true); } }
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  const sv = e.target.closest('[data-save]'); if (sv) return saveForm(sv.dataset.save);
  if (e.target.closest('[data-cancel]')) { S.pendingRumor = null; return closeForm(); }
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const go = e.target.closest('[data-goto]'); if (go) { e.preventDefault(); setTab('msg'); S.open = go.dataset.goto; render(); document.querySelector(`[data-open="${S.open}"]`)?.scrollIntoView({ block: 'center' }); return; }
  if (e.target.closest('[data-chadd]')) { const v = $('#ch_new').value.trim(); if (v) { store.saveSettings({ jicChannels: [...channels().filter(c => c !== v), v] }); renderChannels(); } return; }
  const chr = e.target.closest('[data-chrm]'); if (chr) { const c = channels(); c.splice(+chr.dataset.chrm, 1); store.saveSettings({ jicChannels: c }); renderChannels(); return; }
  if (e.target.closest('input, textarea, select, label')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; S.deliver = null; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  const ma = e.target.dataset.mact;
  if (ma) {
    const m = store.get('jicmsgs', id);
    if (ma === 'copy') return copyText([outText(m.body, m.exercise), m.bodyEs ? `\n${outText(m.bodyEs, m.exercise)}` : ''].join('\n').trim());
    if (ma === 'nodeliver') { S.deliver = null; render(); return; }
    if (ma === 'deliver') { S.deliver = id; render(); return; }
    if (!needMe()) return;
    if (ma === 'submit') submit(id);
    if (ma === 'approve' || ma === 'return') {
      const by = $('#r_by').value.trim(), title = $('#r_title').value.trim(), comment = $('#r_c').value.trim();
      if (!by) return toast('Your name goes on the approval.', true);
      if (ma === 'return' && !comment) return toast('Say what needs to change.', true);
      store.put('jicmsgs', { id, ...decide(m, { decision: ma === 'approve' ? 'approve' : 'return', by, title, comment }, now()) });
      log(`Public message M${m.n} "${m.title}" ${ma === 'approve' ? 'approved' : 'returned for changes'} by ${by}${title ? `, ${title}` : ''}${comment ? `: ${comment}` : ''}.`, { msgId: id });
    }
    if (ma === 'delivered') {
      const chs = [...$$('[data-ch]:checked').map(c => c.dataset.ch), $('#d_other').value.trim()].filter(Boolean), by = $('#d_by').value.trim();
      if (!chs.length) return toast('Where did it go? Tick at least one channel.', true);
      if (!by) return toast('Who delivered it?', true);
      if (!canDeliver(m)) return toast('It needs an approval for this version first.', true);
      const at = toUTC($('#d_at').value) || now();
      store.put('jicmsgs', { id, status: 'released', release: { by, at, channels: chs, recordedBy: me() } });
      log(`Public message M${m.n} "${m.title}" delivered by ${by} via ${chs.join(', ')}.`, { msgId: id, kind: m.kind === 'alert' ? 'warning' : 'action' });
      for (const r of store.list('jicrumors', r => r.msgId === id && r.status !== 'closed')) store.put('jicrumors', { id: r.id, status: 'responded', respondedAt: at });
      S.deliver = null;
    }
    if (ma === 'withdraw') { const why = prompt(`Withdraw M${m.n}? Reason:`); if (why === null) return; store.put('jicmsgs', { id, status: 'withdrawn', withdrawnAt: now(), withdrawnBy: me(), withdrawReason: why }); log(`Public message M${m.n} "${m.title}" withdrawn${why ? `: ${why}` : ''}.`, { msgId: id }); }
    if (ma === 'update') { openForm('msg', null, { title: `Update: ${m.title}`, kind: m.kind, audience: m.audience, body: m.body, bodyEs: m.bodyEs }); return; }
    render(); return;
  }
  const qa = e.target.dataset.qact;
  if (qa) {
    if (!needMe()) return;
    const x = store.get('jicmedia', id), resp = $('#q_resp')?.value.trim() || '';
    if (qa === 'assign') { const who = prompt('Who will call back?', x.assignedTo || me()); if (!who) return; store.put('jicmedia', { id, status: 'assigned', assignedTo: who }); log(`Media inquiry Q${x.n} (${x.outlet}) assigned to ${who}.`, { mediaId: id }); }
    if (qa === 'answered' || qa === 'declined') { if (qa === 'answered' && !resp) return toast('Write the answer given, for the record.', true); store.put('jicmedia', { id, status: qa, response: resp, answeredAt: now(), answeredBy: me() }); log(`Media inquiry Q${x.n} (${x.outlet}) ${qa === 'answered' ? 'answered' : 'declined or referred'}${resp ? `: ${resp.slice(0, 160)}` : ''}.`, { mediaId: id }); }
    if (qa === 'reopen') store.put('jicmedia', { id, status: x.assignedTo ? 'assigned' : 'new' });
    render(); return;
  }
  const ra = e.target.dataset.ract;
  if (ra) {
    if (!needMe()) return;
    const r = store.get('jicrumors', id);
    if (ra === 'draft') { S.pendingRumor = id; setTab('msg'); openForm('msg', null, rumorDraft(r)); return; }
    store.put('jicrumors', { id, status: ra, [`${ra}At`]: now() });
    log(`Rumor R${r.n} ${ra === 'open' ? 'reopened' : RUMOR_STATUS[ra].label.toLowerCase()}: ${r.heard}`, { rumorId: id });
    render(); return;
  }
  const ba = e.target.dataset.bact;
  if (ba) { if (!needMe()) return; const b = store.get('jicbriefings', id); store.put('jicbriefings', { id, status: ba }); if (ba !== 'scheduled') log(`${BRIEF_KINDS[b.kind]} at ${when(b.at)} ${ba}.`, { briefingId: id }); render(); }
});
function exportCsv(kind) {
  if (!S.inc) return;
  let rows, name;
  if (kind === 'msg') { name = 'public_messages'; rows = [['No.', 'Title', 'Kind', 'Audience', 'Status', 'Version', 'Drafted by', 'Drafted', 'Approved by', 'Approver title', 'Approved', 'Delivered by', 'Delivered', 'Channels', 'Message', 'Spanish', 'Exercise']]; for (const m of of('jicmsgs')) { const a = standingApproval(m); rows.push([`M${m.n}`, m.title, MSG_KINDS[m.kind]?.label, m.audience, MSG_STATUS[m.status].label, (m.versions || []).length, m.by, m.createdAt, a?.by || '', a?.title || '', a?.at || '', m.release?.by || '', m.release?.at || '', (m.release?.channels || []).join('; '), outText(m.body, m.exercise), m.bodyEs ? outText(m.bodyEs, m.exercise) : '', m.exercise ? 'yes' : '']); } }
  if (kind === 'media') { name = 'media_inquiries'; rows = [['No.', 'Outlet', 'Reporter', 'Contact', 'Question', 'Deadline', 'Assigned to', 'Status', 'Answer', 'Answered', 'By', 'Logged', 'Exercise']]; for (const x of of('jicmedia')) rows.push([`Q${x.n}`, x.outlet, x.reporter, x.contact, x.question, x.deadline || '', x.assignedTo, MEDIA_STATUS[x.status].label, x.response || '', x.answeredAt || '', x.answeredBy || '', x.createdAt, x.exercise ? 'yes' : '']); }
  if (kind === 'rumor') { name = 'rumors'; rows = [['No.', 'What people are saying', 'Where heard', 'Spread', 'Facts', 'Confirmed with', 'Status', 'Response message', 'Logged', 'Exercise']]; for (const r of of('jicrumors')) rows.push([`R${r.n}`, r.heard, r.source, SPREAD[r.spread]?.label, r.facts, r.verifiedBy, RUMOR_STATUS[r.status].label, r.msgId ? `M${store.get('jicmsgs', r.msgId)?.n}` : '', r.createdAt, r.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  if (!S.inc) return;
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), msgs: of('jicmsgs'), media: of('jicmedia'), rumors: of('jicrumors'), briefings: of('jicbriefings') });
  box.innerHTML = `<h3>JIC status</h3><textarea id="stTxt" rows="${Math.min(14, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') copyText($('#stTxt').value);
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 15, exercise: isEx() }); toast('JIC status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['jicmsgs', 'jicmedia', 'jicrumors', 'jicbriefings', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form && !S.deliver) render(); });
setInterval(() => { if (!S.form && !S.deliver && !document.activeElement?.matches('input, textarea, select')) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
const P = new URLSearchParams(location.search);
S.inc = P.get('incident') || store.settings().lastIncident || null;
try { const t = localStorage.getItem('emt:jicTab'); if (['msg', 'media', 'rumor', 'brief'].includes(t)) setTab(t); } catch { /* none */ }
if (P.get('msg')) { setTab('msg'); S.open = P.get('msg'); }
renderIncidents(); render();
if (S.open) document.querySelector(`[data-open="${S.open}"]`)?.scrollIntoView({ block: 'center' });
