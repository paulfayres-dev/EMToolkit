// The guided "Enact a Burn Ban" workflow on a burn ban order: a stepper and
// one panel per step, from the recommendation to the signed order in effect,
// with live countdowns. Rules and timers are in js/burnbanlib.js (tested);
// the order text is decllib's burn ban template. Names people type here are
// typed, not verified. Attached files stay on this device (js/filestore.js).
import { esc } from './store.js';
import * as L from './burnbanlib.js';
import * as BB from './burnban.js';
import { buildDoc, docText, banEnds, banNotice, fileName, attorneyApproved, fmt, banBasis } from './decllib.js';
import { docxBytes } from './docxlib.js';
import { putFile, getFile, deleteFile, fileProblem, sizeText, FILE_NOTE } from './filestore.js';
import { localInput, toUTC } from './when.js';
import { EMAIL_NOTE } from './brieflib.js';
import { currentUser } from './messaging.js';

const $ = (s, r = document) => r.querySelector(s);
const val = (id) => ($(`#${id}`)?.value ?? '').trim();
const me = () => currentUser() || '';
const typed = '<span class="typed">typed, not verified</span>';
const when = (t) => (t ? esc(fmt(t)) : '');
const hm = (d) => L.timeText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);

function stepper(d, now) {
  const n = L.caseStep(d), top = L.mostUrgent(BB.timersFor(d, now));
  return `<ol class="bbsteps" aria-label="Burn ban steps">${L.STEPS.map((s, i) => `<li class="${i < n ? 'done' : i === n ? 'cur' : ''}"${i === n ? ' aria-current="step"' : ''}><a href="#bbs-${s.k}"><span class="bbn">${i < n ? '✓' : i + 1}</span><span class="bbl">${esc(s.short)}</span></a></li>`).join('')}</ol>
    <p class="bbnow"><b>Step ${n + 1} of ${L.STEPS.length}: ${esc(L.STEPS[n].label)}</b> ${BB.timerHTML(top)}</p>`;
}
function panel(d, i, body, timers = []) {
  const n = L.caseStep(d), s = L.STEPS[i];
  return `<section class="bbstep ${i < n ? 'done' : i === n ? 'cur' : 'todo'}" id="bbs-${s.k}"><h3><span class="bbn">${i < n ? '✓' : i + 1}</span> ${esc(s.label)}</h3>
    ${timers.length ? `<div class="bbtimers">${timers.map(t => BB.timerHTML(t)).join('')}</div>` : ''}${body}</section>`;
}
function agendaFor(d) {
  const c = d.bbCase;
  return L.agendaText({ kind: c.renewal ? 'renew' : 'adopt', county: d.jurisdiction || '', adopted: c.renewalOf || d.renewalOf || null, mode: c.mode || 'prohibit' });
}
function memoFor(d) {
  if (d.bbCase.memo) return d.bbCase.memo;
  const h = BB.history(), k = h[h.length - 1];
  return k ? L.memoText({ county: d.jurisdiction || '', kbdi: k, trend: L.kbdiTrend(h), threshold: BB.rules().threshold }) : `KBDI not checked. ${L.VERIFY}`;
}
/** Checks on the order before it goes to the court: [{ ok, text }]. */
export function orderChecks(d) {
  const t = docText(buildDoc(d)), b = banBasis(d);
  const blanks = (t.match(/\[[^\]]+\]/g) || []).filter(x => !/VERIFY|county attorney|^\[brackets\]$/i.test(x));
  return [
    { ok: !!d.jurisdiction, text: d.jurisdiction ? `County: ${d.jurisdiction}` : 'County not named (Details, County)' },
    { ok: b.c1 ? !!d.bbKbdi : !!d.bbC2Facts, text: b.c1 ? (d.bbKbdi ? `Basis (c)(1) drought conditions: KBDI ${d.bbKbdi}` : 'Basis (c)(1): add the average KBDI and its date in Details') : (d.bbC2Facts ? 'Basis (c)(2): hazard facts filled in' : 'Basis (c)(2): add the facts in Details') },
    { ok: !d.until || !d.signedAt || L.expiryOk(d.signedAt, d.until), text: 'Ends no later than 90 days after adoption (checked again when the adoption is recorded)' },
    { ok: blanks.length === 0, text: blanks.length ? `${blanks.length} [bracketed] blank${blanks.length === 1 ? '' : 's'} left to fill or remove` : 'No blanks left' },
    { ok: attorneyApproved(d), text: attorneyApproved(d) ? 'County attorney review recorded as approved' : 'County attorney review not recorded yet (Steps, below)' },
  ];
}

/** The workflow section for a burn ban order with a case. */
export function caseHTML(d, now = new Date()) {
  const c = d.bbCase, body = BB.bodyFor(c), dl = L.caseDeadlines(c, body), n = L.caseStep(d), timers = BB.timersFor(d, now);
  const tOf = (...ks) => timers.filter(t => ks.includes(t.k));
  const meeting = dl ? `${esc(c.target.body || 'Commissioners Court')}, ${esc(L.dateText(dl.meeting))} at ${esc(hm(dl.meeting))}` : 'no meeting picked (add the Commissioners Court meeting days in Burn Ban Settings)';
  const P = [];
  P.push(panel(d, 0, `<p>${esc(c.why || 'Started by hand.')}</p>
    <p>Target meeting: <b>${meeting}</b>.${dl ? ` Ask the clerk by ${esc(L.dtText(dl.requestBy))}; the agenda must be posted by ${esc(L.dtText(dl.postBy))} (${esc(L.CITE.toma)}).` : ''}</p>
    <p class="hint">Started ${when(c.startedAt)}${c.startedBy ? ` by ${esc(c.startedBy)} ${typed}` : ''}.${(c.history || []).length ? ` Carried forward from: ${c.history.map(h => `${h.meeting ? esc(L.dateText(h.meeting)) : 'no date'} (${esc(h.result === 'not' ? 'not adopted' : h.result)})`).join('; ')}.` : ''}</p>`, n === 0 ? timers : []));

  const sent = c.agenda?.sentAt;
  P.push(panel(d, 1, sent
    ? `<p>Agenda request sent ${when(sent)}${c.agenda.sentBy ? ` by <b>${esc(c.agenda.sentBy)}</b> ${typed}` : ''}.</p><details><summary>Wording Sent</summary><p class="bbq">${esc(c.agenda.text || '')}</p></details>${n <= 2 ? '<div class="btns"><button type="button" class="small ghost" data-bbc="unsend">Undo</button></div>' : ''}`
    : `<div class="row"><label>The order will<select id="bbMode"><option value="prohibit"${c.mode !== 'restrict' ? ' selected' : ''}>Prohibit outdoor burning</option><option value="restrict"${c.mode === 'restrict' ? ' selected' : ''}>Restrict outdoor burning</option></select></label>
      <label>New or renewal<select id="bbRenew"><option value="0"${c.renewal ? '' : ' selected'}>A new order</option><option value="1"${c.renewal ? ' selected' : ''}>A renewal when the current order expires</option></select></label></div>
      <label class="wide">Agenda item wording<textarea id="bbAgenda" rows="4">${esc(agendaFor(d))}</textarea></label>
      <label class="wide">Supporting memo<textarea id="bbMemo" rows="5">${esc(memoFor(d))}</textarea></label>
      <div class="btns"><button type="button" class="small" data-bbc="copyAgenda">Copy the Wording</button><button type="button" class="small" data-bbc="eml">Email to the Clerk (.eml)</button></div>
      <div class="row"><label>Sent<input type="datetime-local" id="bbSentAt" value="${localInput(Date.now())}"></label><label>Sent by<input id="bbSentBy" value="${esc(me())}" placeholder="Your name" autocomplete="off"></label></div>
      <div class="btns"><button type="button" class="small primary" data-bbc="sent">I Sent the Agenda Request</button></div>
      <p class="hint">Nothing is emailed from here. ${esc(EMAIL_NOTE)}</p>`, n <= 1 ? tOf('request', 'post') : []));

  const po = c.posted, chk = po?.at && dl ? L.postedCheck(po.at, dl.meeting, body) : null;
  P.push(panel(d, 2, po?.at
    ? `<p>On the posted agenda: posted ${when(po.at)}${po.item ? `, item <b>${esc(po.item)}</b>` : ''}${po.by ? `, recorded by ${esc(po.by)} ${typed}` : ''}.${po.link ? ` <a href="${esc(po.link)}" target="_blank" rel="noopener">Posted agenda</a>` : ''}</p>
      ${po.file ? `<div class="btns"><button type="button" class="small ghost" data-bbc="viewFile" data-id="${esc(po.file.id)}">View ${esc(po.file.name)}</button></div>` : ''}
      ${chk ? `<p class="${chk.ok ? 'bbok' : 'bbwarn'}">${chk.ok ? '✓' : '⚠'} ${esc(chk.text)}</p>${chk.ok ? '' : '<div class="btns"><button type="button" class="small primary-soft" data-bbc="carry">Carry to the Next Meeting</button></div>'}` : ''}
      ${!d.signedAt ? '<div class="btns"><button type="button" class="small ghost" data-bbc="unpost">Undo</button></div>' : ''}`
    : n < 2 ? '<p class="hint">After the agenda request is sent.</p>'
      : `<div class="row"><label>Posted<input type="datetime-local" id="bbPostAt" value="${localInput(Date.now())}"></label><label>Agenda item number<input id="bbItem" placeholder="for example 7" autocomplete="off"></label></div>
      <label class="wide">Link to the posted agenda (optional)<input id="bbLink" type="url" placeholder="https://" autocomplete="off"></label>
      <label class="wide">Posted agenda file (optional, PDF or picture)<input id="bbPostFile" type="file" accept="application/pdf,image/*"></label>
      <div class="btns"><button type="button" class="small primary" data-bbc="posted">It Is on the Posted Agenda</button></div>
      <p class="hint">The posted time is checked against the three-business-day deadline. Typed, not verified. ${esc(FILE_NOTE)}</p>`, n === 2 ? tOf('post') : []));

  const dr = c.drafted;
  P.push(panel(d, 3, `${n < 3 && !dr ? '<p class="hint">You can start on the order now; mark it ready once the agenda is confirmed.</p>' : ''}
    <ul class="bbchecks">${orderChecks(d).map(x => `<li class="${x.ok ? 'ok' : 'no'}">${x.ok ? '✓' : '○'} ${esc(x.text)}</li>`).join('')}</ul>
    <p class="hint">The order is filled from this case and the Details form below: basis, KBDI, prohibit or restrict, exceptions, grace period, who may end it early, renewal. A template for county attorney review.</p>
    <div class="btns"><button type="button" class="small" data-act="gen">Preview</button><button type="button" class="small" data-act="print">Print / Save as PDF</button><button type="button" class="small" data-act="pdf">Download PDF</button><button type="button" class="small" data-bbc="docx">Download Word (.docx)</button></div>
    ${dr?.at ? `<p>Marked ready ${when(dr.at)}${dr.by ? ` by ${esc(dr.by)} ${typed}` : ''}.</p>${!d.signedAt ? '<div class="btns"><button type="button" class="small ghost" data-bbc="undraft">Undo</button></div>' : ''}`
      : n >= 3 ? '<div class="btns"><button type="button" class="small primary" data-bbc="drafted">The Order Is Ready for the Court</button></div>' : ''}`));

  const a = c.action, eff = d.effectiveAt || d.signedAt, start = dl ? dl.meeting : new Date();
  P.push(panel(d, 4, d.signedAt
    ? `<p><b>Adopted</b> ${when(d.signedAt)}${d.number ? `, ${esc(d.number)}` : ''}${a?.vote ? `, vote ${esc(a.vote)}` : ''}${a?.by ? `, recorded by ${esc(a.by)} ${typed}` : ''}. Takes effect ${when(eff)}; expires ${when(d.until || banEnds(d.signedAt))}.</p>`
    : a && a.result !== 'adopted'
      ? `<p><b>${a.result === 'tabled' ? 'Tabled' : 'Not adopted'}</b> ${when(a.at)}${a.vote ? `, vote ${esc(a.vote)}` : ''}${a.by ? `, recorded by ${esc(a.by)} ${typed}` : ''}.</p><div class="btns"><button type="button" class="small primary" data-bbc="carry">Carry to the Next Meeting</button><button type="button" class="small ghost" data-bbc="close">Close This Case</button><button type="button" class="small ghost" data-bbc="unaction">Undo</button></div>`
      : n < 4 ? '<p class="hint">After the order is ready for the court.</p>'
        : `<div class="row"><label>What the court did<select id="bbRes"><option value="adopted">Adopted</option><option value="not">Not adopted</option><option value="tabled">Tabled</option></select></label>
          <label>Meeting date and time<input type="datetime-local" id="bbActAt" value="${localInput(start)}"></label><label>Vote (typed)<input id="bbVote" placeholder="for example 5 to 0" autocomplete="off"></label></div>
          <div class="row"><label>Court order number<input id="bbNo" placeholder="Court Order No." autocomplete="off"></label><label>Takes effect<input type="datetime-local" id="bbEff" value="${localInput(start)}"></label><label>Expires <span class="hint">90 days at most</span><input type="datetime-local" id="bbUntil" value="${localInput(banEnds(start.toISOString()))}"></label></div>
          <div class="row"><label>Recorded by<input id="bbActBy" value="${esc(me())}" autocomplete="off"></label></div>
          <div class="btns"><button type="button" class="small primary" data-bbc="action">Record the Court's Action</button></div>`, n === 4 ? tOf('meeting') : []));

  const sf = c.signedFile;
  P.push(panel(d, 5, !d.signedAt ? '<p class="hint">After the court adopts the order.</p>'
    : `${sf?.id ? `<p>Signed order: <b>${esc(sf.name)}</b>, ${esc(sizeText(sf.size))}, attached ${when(sf.at)}${sf.by ? ` by ${esc(sf.by)} ${typed}` : ''}.</p><div class="btns"><button type="button" class="small" data-bbc="viewFile" data-id="${esc(sf.id)}">View</button></div>` : ''}
      <label class="wide">${sf?.id ? 'Replace with another scan' : 'Signed order scan (PDF or picture, up to 10 MB)'}<input type="file" id="bbSigned" accept="application/pdf,image/*"></label>
      <p class="hint">${esc(FILE_NOTE)}</p>`));

  const rw = d.signedAt && !d.endedAt ? BB.renewal(now) : null;
  P.push(panel(d, 6, !d.signedAt ? '<p class="hint">After the court adopts the order.</p>'
    : `${d.endedAt ? `<p>Ended ${when(d.endedAt)}.</p>` : `<p class="bbon">Burn ban in effect from ${when(eff)} until ${when(d.until || banEnds(d.signedAt))}.</p>`}
      <label class="wide">Public notice<textarea id="bbNotice" rows="5" readonly>${esc(banNotice(d))}</textarea></label><div class="btns"><button type="button" class="small" data-bbc="copyNotice">Copy the Notice</button></div>
      ${rw ? `<p class="${rw.show ? 'bbwarn' : 'hint'}">${rw.inWindow ? esc(rw.show ? `Renewal recommended: ${rw.reason}` : rw.reason || '') : `The renewal watch starts ${L.RENEW_WATCH_DAYS} days before the order expires.`}</p>${rw.show ? '<div class="btns"><a class="small btnlink" href="declarations.html?bbstart=renew">Start the Renewal</a></div>' : ''}` : ''}`,
  d.signedAt && !d.endedAt ? timers : []));
  return `<h2>Enact a Burn Ban</h2>${stepper(d, now)}<div class="bbpanels">${P.join('')}</div>`;
}

/** Click and file handlers for the workflow. ctx: { cur, save, toast, rerender, syncBurnBan }. */
export function mountCase(root, ctx) {
  const done = (msg) => { if (msg) ctx.toast(msg); ctx.rerender(); };
  root.addEventListener('change', async (e) => {
    const d = ctx.cur(); if (!d?.bbCase) return;
    if (e.target.id === 'bbMode' || e.target.id === 'bbRenew') {
      const c = { ...d.bbCase, mode: val('bbMode') || 'prohibit', renewal: val('bbRenew') === '1' };
      const r = ctx.save(d, { bbCase: c, restriction: c.mode === 'restrict' ? (d.restriction || '[state the restriction]') : '', clauses: { ...(d.clauses || {}), bbRenewal: c.renewal } });
      $('#bbAgenda').value = agendaFor(r); return;
    }
    if (e.target.id === 'bbSigned') {
      const f = e.target.files?.[0], p = fileProblem(f); if (p) return ctx.toast(p, true);
      try {
        const old = d.bbCase.signedFile?.id, meta = await putFile(f, d.id);
        ctx.save(ctx.cur(), { bbCase: { ...ctx.cur().bbCase, signedFile: { ...meta, by: me(), at: new Date().toISOString() } } }, old ? 'signed order scan replaced' : 'signed order scan attached');
        if (old) deleteFile(old).catch(() => {});
        done(`Attached ${meta.name}.`);
      } catch (err) { ctx.toast(err.message, true); }
    }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bbc]'); if (!b) return;
    const d = ctx.cur(); if (!d?.bbCase) return;
    const c = d.bbCase, a = b.dataset.bbc, body = BB.bodyFor(c), dl = L.caseDeadlines(c, body);
    if (a === 'copyAgenda' || a === 'copyNotice') {
      const el = $(a === 'copyAgenda' ? '#bbAgenda' : '#bbNotice');
      try { await navigator.clipboard.writeText(el.value); ctx.toast('Copied.'); } catch { el.select(); ctx.toast('Select and copy the text (the browser did not allow copying).', true); }
      return;
    }
    if (a === 'eml') {
      const m = BB.agendaEmail({ body: c.target.body, clerkEmail: body ? L.bodyOf(body).clerkEmail : '', meeting: dl?.meeting, agenda: val('bbAgenda'), memo: val('bbMemo'), postBy: dl?.postBy });
      BB.download(m.name, m.eml, 'message/rfc822'); return ctx.toast(`Email file downloaded. ${EMAIL_NOTE}`);
    }
    if (a === 'docx') {
      const name = fileName(d, 'docx');
      BB.download(name, docxBytes(buildDoc(d)), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      return ctx.toast(`Downloaded ${name}.`);
    }
    if (a === 'viewFile') {
      const f = await getFile(b.dataset.id).catch(() => null);
      if (!f) return ctx.toast('That file is not on this device (attachments stay on the device that added them).', true);
      const u = URL.createObjectURL(f.blob), w = window.open(u, '_blank'); if (!w) ctx.toast('Allow pop-ups to view the file.', true);
      setTimeout(() => URL.revokeObjectURL(u), 60000); return;
    }
    if (a === 'sent') {
      const at = toUTC(val('bbSentAt')), by = val('bbSentBy');
      if (!at || !by) return ctx.toast('Give when it was sent and your name.', true);
      ctx.save(d, { bbCase: { ...c, agenda: { text: val('bbAgenda'), memo: val('bbMemo'), sentAt: at, sentBy: by } } }, 'agenda request sent to the clerk');
      return done('Agenda request recorded.');
    }
    if (a === 'unsend') { ctx.save(d, { bbCase: { ...c, agenda: null } }, 'agenda request record cleared'); return done(); }
    if (a === 'posted') {
      const at = toUTC(val('bbPostAt')); if (!at) return ctx.toast('Enter when the agenda was posted.', true);
      let file = null; const f = $('#bbPostFile')?.files?.[0];
      if (f) { try { file = await putFile(f, d.id); } catch (err) { return ctx.toast(err.message, true); } }
      const chk = dl ? L.postedCheck(at, dl.meeting, body) : null;
      ctx.save(d, { agendaAt: dl ? dl.meeting.toISOString() : d.agendaAt, bbCase: { ...c, posted: { at, item: val('bbItem'), link: val('bbLink'), file, by: me(), recordedAt: new Date().toISOString(), meetsDeadline: chk ? chk.ok : null } } }, 'on the posted agenda');
      return done(chk && !chk.ok ? 'Recorded. It was posted late for this meeting: see the warning.' : 'Recorded.');
    }
    if (a === 'unpost') { if (c.posted?.file?.id) deleteFile(c.posted.file.id).catch(() => {}); ctx.save(d, { bbCase: { ...c, posted: null } }, 'posted agenda record cleared'); return done(); }
    if (a === 'drafted') { ctx.save(d, { bbCase: { ...c, drafted: { at: new Date().toISOString(), by: me() } } }, 'order ready for the court'); return done('Order marked ready.'); }
    if (a === 'undraft') { ctx.save(d, { bbCase: { ...c, drafted: null } }); return done(); }
    if (a === 'carry') {
      if (!body) return ctx.toast('Add the Commissioners Court meeting days in Burn Ban Settings first.', true);
      const nc = L.carryForward(c, { body, now: new Date(), reason: c.posted && c.posted.meetsDeadline === false ? 'posted late' : '' });
      const to = nc.target.meeting ? L.dateText(nc.target.meeting) : 'the next meeting';
      ctx.save(d, { bbCase: nc, agendaAt: nc.target.meeting }, `carried to ${to}`);
      return done(`Carried to ${to}. Send a new agenda request.`);
    }
    if (a === 'close') { if (!confirm('Close this burn ban case? It stays in the list as not adopted.')) return; ctx.save(d, { bbCase: { ...c, closedAt: new Date().toISOString(), closedBy: me() } }, 'burn ban case closed'); return done(); }
    if (a === 'unaction') { ctx.save(d, { bbCase: { ...c, action: null } }); return done(); }
    if (a === 'action') {
      const res = val('bbRes'), at = toUTC(val('bbActAt')), by = val('bbActBy');
      if (!at || !by) return ctx.toast('Give the meeting date and your name.', true);
      if (Date.parse(at) > Date.now() + 5 * 60000) return ctx.toast('That time is in the future. Record it once the court has acted.', true);
      const action = { result: res, at, vote: val('bbVote'), by };
      if (res !== 'adopted') { ctx.save(d, { bbCase: { ...c, action } }, res === 'tabled' ? 'tabled by the Commissioners Court' : 'not adopted by the Commissioners Court'); return done(); }
      const eff = toUTC(val('bbEff')) || at, until = toUTC(val('bbUntil'));
      if (!until) return ctx.toast('Enter when the order expires.', true);
      if (!L.expiryOk(at, until)) return ctx.toast('The order can run at most 90 days after adoption (Local Government Code 352.081(d)). Pick an earlier expiry.', true);
      if (Date.parse(until) <= Date.parse(eff)) return ctx.toast('The expiry must be after the order takes effect.', true);
      const r = ctx.save(d, { signedAt: at, adoptedAt: at, effectiveAt: eff, until, number: val('bbNo'), signedBy: by, bbCase: { ...c, action } }, 'signed');
      ctx.syncBurnBan(r); return done('Adoption recorded. The burn ban clock is running.');
    }
  });
}
