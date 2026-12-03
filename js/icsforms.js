// ICS forms built from the incident record. Nobody fills these in directly:
// the log, roster, plan, radio channels and field reports are the source, and
// each function here lays that record out in the block order of the FEMA ICS
// form (NIMS ICS Forms Booklet, FEMA 2017 edition layouts). Output is
// printable HTML; it follows the official layout but is not the FEMA PDF.
import { haversine } from './geo.js';
import { toUSNG } from './usng.js';
import { typeOf, counts, tOf, DAMAGE, SOURCE } from './fieldlib.js';
import { ORG, ORIGINS, seatOf, groupName } from './eoc.js';
import { PRIORITY, ORDER_LABEL, RR_STATUS, sourceLabel, rrNo, qtyOf } from './requests.js';
import { fmtPhone } from './phone.js';
import { zoneAbbr } from './when.js';
/** How to reach someone: phone first, then any other contact text. */
const reach = (p) => (p ? [fmtPhone(p.phone), p.contact, p.callSign].filter(Boolean).join(' · ') : '');
const reachNoCall = (p) => (p ? [fmtPhone(p.phone), p.contact].filter(Boolean).join(' · ') : '');
const ORIGIN_LABEL = { ...ORIGINS, local: '' };

export const POSITIONS = {
  'Policy and EOC management': ['Emergency Management Director', 'Policy Group Member', 'EOC Director', 'Deputy EOC Director'],
  'Command staff': ['Public Information Officer', 'Liaison Officer', 'Safety Officer', 'Legal Advisor', 'Agency Representative'],
  Operations: ['Operations Section Chief', 'Deputy Operations Section Chief', 'Emergency Services Branch Director', 'Human Services Branch Director', 'Infrastructure Branch Director', 'Staging Area Manager', 'Branch Director', 'Division/Group Supervisor', 'Strike Team/Task Force Leader', 'Single Resource Leader', 'Air Operations Branch Director'],
  Planning: ['Planning Section Chief', 'Deputy Planning Section Chief', 'Resources Unit Leader', 'Situation Unit Leader', 'Documentation Unit Leader', 'Demobilization Unit Leader', 'Technical Specialist'],
  Logistics: ['Logistics Section Chief', 'Deputy Logistics Section Chief', 'Support Branch Director', 'Supply Unit Leader', 'Facilities Unit Leader', 'Ground Support Unit Leader', 'Service Branch Director', 'Communications Unit Leader', 'Medical Unit Leader', 'Food Unit Leader', 'Radio Operator'],
  'Finance/Admin': ['Finance/Admin Section Chief', 'Deputy Finance/Admin Section Chief', 'Time Unit Leader', 'Procurement Unit Leader', 'Comp/Claims Unit Leader', 'Cost Unit Leader'],
  'Intelligence/Investigations': ['Intelligence/Investigations Section Chief', 'Intelligence Unit Leader', 'Investigative Operations Group Supervisor'],
  'Field incident command': ['Incident Commander', 'Deputy Incident Commander'],
  Other: ['EOC Staff', 'Dispatcher', 'Volunteer', 'Other'],
};
export const ALL_POSITIONS = Object.values(POSITIONS).flat();

export const FORMS = [
  { id: '201', title: 'Incident Briefing', iap: false },
  { id: '202', title: 'Incident Objectives', iap: true },
  { id: '203', title: 'Organization Assignment List', iap: true },
  { id: '204', title: 'Assignment List', iap: true },
  { id: '207', title: 'Incident Organization Chart', iap: true },
  { id: '205', title: 'Incident Radio Communications Plan', iap: true },
  { id: '205A', title: 'Communications List', iap: true },
  { id: '206', title: 'Medical Plan', iap: true },
  { id: '208', title: 'Safety Message/Plan', iap: true },
  { id: '209', title: 'Incident Status Summary', iap: false },
  { id: '211', title: 'Incident Check-In List', iap: false },
  { id: '213', title: 'General Message', iap: false },
  { id: '213RR', title: 'Resource Request', iap: false },
  { id: '214', title: 'Activity Log', iap: false },
  { id: '309', title: 'Communications Log', iap: false },
];

export const KINDS = {
  update: { label: 'Update', verb: '' },
  action: { label: 'Action', verb: 'Action: ' },
  decision: { label: 'Decision', verb: 'Decision: ' },
  message: { label: 'Message', verb: '' },
  radio: { label: 'Radio', verb: '' },
  system: { label: 'Log', verb: '' },
  activity: { label: 'Activity', verb: '' },
  warning: { label: 'Public warning', verb: 'Public warning: ' },
};
/** What kind of activity an "activity" entry records (Log activity button). */
export const ACT_MODES = {
  note: 'Note', call: 'Phone call', email: 'Email', meeting: 'Meeting', visit: 'Site visit', training: 'Training', admin: 'Planning / admin',
};

/**
 * Turn digital messages into ICS 213s: a message and the next message in its
 * thread from someone else make one form (message and reply). Anything left
 * unanswered is a form on its own.
 */
export function pairMessages(msgs) {
  const byThread = new Map();
  for (const m of [...msgs].sort((a, b) => atOf(a) - atOf(b))) { const k = m.threadId || m.id; if (!byThread.has(k)) byThread.set(k, []); byThread.get(k).push(m); }
  const out = [];
  for (const list of byThread.values()) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i], n = list[i + 1];
      const f = { ...m, kind: 'message', digital: true, to: (m.to || []).join(', '), via: 'Messages' };
      if (n && !same(n.from, m.from)) { Object.assign(f, { reply: n.text, replyBy: n.from, replyPosition: n.fromPosition || '', replyAt: n.at }); i++; }
      out.push(f);
    }
  }
  return out.sort((a, b) => atOf(a) - atOf(b));
}

const e = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (s) => e(s).replace(/\n/g, '<br>');
const pad2 = (n) => String(n).padStart(2, '0');
export function dt(ms) { if (!ms && ms !== 0) return ''; const d = new Date(ms); return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()} ${pad2(d.getHours())}${pad2(d.getMinutes())} ${zoneAbbr(ms)}`; }
const dOnly = (ms) => { const d = new Date(ms); return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}`; };
const tOnly = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}${pad2(d.getMinutes())} ${zoneAbbr(ms)}`; };
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase() && !!(a || '').trim();
export const atOf = (x) => Date.parse(x.at || x.createdAt) || 0;

/**
 * Gather everything the forms need for one time window.
 * from/to are ms. Entries are in the window when from <= time < to.
 */
export function buildContext({ incident, period, from, to, roster = [], org = [], log = [], messages = [], requests = [], assignments = [], channels = [], reports = [], facilities = [], preparer = {}, now = Date.now() }) {
  const inW = (t) => t >= from && t < to;
  const dms = messages.filter(m => !m.deletedAt && inW(atOf(m)));
  // Each digital message is also an entry for the sender's 214.
  const entries = [...log.filter(x => !x.deletedAt && inW(atOf(x))),
    ...dms.map(m => ({ ...m, kind: 'message', digital: true, to: (m.to || []).join(', '), via: 'Messages' }))].sort((a, b) => atOf(a) - atOf(b));
  const msg213 = [...entries.filter(x => x.kind === 'message' && !x.digital), ...pairMessages(dms)].sort((a, b) => atOf(a) - atOf(b));
  const reps = reports.filter(r => !r.deletedAt && inW(tOf(r))).sort((a, b) => tOf(a) - tOf(b));
  const allReps = reports.filter(r => !r.deletedAt && tOf(r) < to);
  const onDuty = roster.filter(p => !p.deletedAt && Date.parse(p.checkIn) < to && (!p.checkOut || Date.parse(p.checkOut) >= from));
  let center = incident.lat != null ? { lat: incident.lat, lon: incident.lon } : null;
  const pts = allReps.filter(r => r.lat != null);
  if (!center && pts.length) center = { lat: pts.reduce((s, r) => s + r.lat, 0) / pts.length, lon: pts.reduce((s, r) => s + r.lon, 0) / pts.length };
  const hospitals = center ? facilities.filter(f => f.cat === 'hospital' && isFinite(f.lat))
    .map(f => ({ f, d: haversine(center.lat, center.lon, f.lat, f.lon) })).filter(h => h.d < 80000).sort((a, b) => a.d - b.d).slice(0, 6) : [];
  const orgL = org.filter(o => !o.deletedAt && o.name);
  const ic = orgL.find(o => o.position === 'EOC Director') || onDuty.find(p => p.position === 'EOC Director') || onDuty.find(p => p.position === 'Incident Commander');
  const asg = assignments.filter(a => !a.deletedAt && (Date.parse(a.at || a.createdAt) || 0) < to && (!a.closedAt || Date.parse(a.closedAt) >= from)).sort((a, b) => (a.n || 0) - (b.n || 0));
  // Requests made before the window closed and still open during it (or closed in it).
  const rqs = requests.filter(r => !r.deletedAt && Date.parse(r.requestedAt || r.createdAt) < to && !(r.releasedAt && Date.parse(r.releasedAt) < from) && !(r.cancelledAt && Date.parse(r.cancelledAt) < from)).sort((a, b) => (a.n || 0) - (b.n || 0));
  return { org: orgL, msg213, requests: rqs, assignments: asg, allRoster: roster.filter(p => !p.deletedAt), inc: incident, period, from, to, entries, reports: reps, allReports: allReps, roster: onDuty, channels: channels.filter(c => !c.deletedAt), center, hospitals,
    plan: period || {}, preparer, ic, now, exercise: !!incident.exercise };
}

function periodCells(c) {
  return `<td class="b"><span class="n">2.</span> Operational Period: <span class="sub">Date From:</span> ${dOnly(c.from)} <span class="sub">Date To:</span> ${dOnly(c.to - 1)}<br>
    <span class="sub" style="margin-left:9.5em">Time From:</span> ${tOnly(c.from)} <span class="sub">Time To:</span> ${tOnly(c.to - 1)}</td>`;
}
function head(no, title, c, extra = '') {
  return `${c.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}
  <table class="ics"><tr><th class="title" colspan="9">${e(title.toUpperCase())} (ICS ${no})</th></tr>
  <tr><td class="b"><span class="n">1.</span> Incident Name: <b>${e(c.inc.name)}</b>${c.inc.number ? `<br><span class="sub">Incident Number:</span> ${e(c.inc.number)}` : ''}</td>${periodCells(c)}${extra}</tr></table>`;
}
function prep(no, c, n, role, approve) {
  const p = c.preparer || {};
  return `<table class="ics"><tr><td class="b" style="width:22%"><b>ICS ${no}</b></td>
    <td class="b"><span class="n">${n}.</span> Prepared by: <span class="sub">Name:</span> ${e(p.name)} <span class="sub">Position/Title:</span> ${e(p.position || role || '')} <span class="sub">Signature:</span> ____________</td>
    <td class="b" style="width:24%"><span class="sub">Date/Time:</span> ${dt(c.now)}</td></tr>
    ${approve ? `<tr><td></td><td class="b" colspan="2"><span class="n">${n + 1}.</span> Approved by ${approve}: <span class="sub">Name:</span> ${e(c.plan?.iapApprovedBy || c.ic?.name || '')} <span class="sub">Signature:</span> ____________ <span class="sub">Date/Time:</span> ${c.plan?.iapApprovedAt ? dt(Date.parse(c.plan.iapApprovedAt)) : '________'}</td></tr>` : ''}</table>
    ${c.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}`;
}
const blk = (n, label, body, cls = '') => `<table class="ics ${cls}"><tr><td class="b"><span class="n">${n}.</span> ${label}<div class="body">${body || '<span class="blank">&nbsp;</span>'}</div></td></tr></table>`;
const rows = (head, data, empty = 3) => {
  const body = data.length ? data.map(r => `<tr>${r.map(v => `<td>${v ?? ''}</td>`).join('')}</tr>`).join('')
    : Array.from({ length: empty }, () => `<tr>${head.map(() => '<td>&nbsp;</td>').join('')}</tr>`).join('');
  return `<table class="grid"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
};
const page = (html) => `<section class="page">${html}</section>`;

// What an entry says, written for a log.
export function entryText(x, { withTo = true } = {}) {
  if (x.kind === 'activity') return `${ACT_MODES[x.mode] || 'Activity'}${x.with ? ` with ${x.with}` : ''}: ${x.text}`;
  if (x.kind === 'message' && x.digital) return `Message to ${x.to}${x.subject ? ` (${x.subject})` : ''}: ${x.text}`;
  if (x.kind === 'message' || x.kind === 'radio') {
    const to = withTo && x.to ? ` to ${x.to}` : '';
    return `${x.kind === 'radio' ? 'Radio' : 'Message'}${x.msgNo ? ` #${x.msgNo}` : ''}${to}${x.subject ? ` (${x.subject})` : ''}: ${x.text}${x.reply ? ` | Reply${x.replyBy ? ` from ${x.replyBy}` : ''}: ${x.reply}` : ''}`;
  }
  return `${KINDS[x.kind]?.verb || ''}${x.text}`;
}
const struck = (x, s) => (x.struck ? `<s>${s}</s> <i>[struck${x.strikeReason ? `: ${e(x.strikeReason)}` : ''}]</i>` : s);

// ── summary helpers ──────────────────────────────────────────────────────
export function reportTotals(reps) {
  const live = reps.filter(counts);
  const sum = (k) => live.reduce((s, r) => s + (+r[k] || 0), 0);
  const dmg = Object.fromEntries(DAMAGE.filter(d => d.id).map(d => [d.id, live.filter(r => r.damage === d.id).length]));
  return { n: live.length, injured: sum('injured'), trapped: sum('trapped'), fatalities: sum('fatalities'), dmg,
    damaged: dmg.affected + dmg.minor + dmg.major, destroyed: dmg.destroyed, needs: live.filter(r => r.needsResponse && !r.resolved).length };
}
export function autoSituation(c) {
  const T = reportTotals(c.allReports);
  const out = [];
  if (T.n) out.push(`${T.n} field reports received to date.`);
  if (T.damaged || T.destroyed) out.push(`Structures: ${T.damaged} damaged, ${T.destroyed} destroyed (field reports, not yet a PDA).`);
  if (T.trapped || T.injured || T.fatalities) out.push(`Reported: ${T.trapped} trapped, ${T.injured} injured, ${T.fatalities} fatalities (not reconciled).`);
  if (T.needs) out.push(`${T.needs} reports still need a response.`);
  const key = c.entries.filter(x => x.key && !x.struck).slice(-5);
  for (const k of key) out.push(`${tOnly(atOf(k))} ${entryText(k)}`);
  return out.join('\n');
}

// Schematic of report locations for ICS 201 block 4 (no basemap needed).
function sketch(c) {
  const pts = c.allReports.filter(r => r.lat != null && counts(r));
  if (!pts.length) return '<div class="blank" style="height:220px">Attach map or sketch.</div>';
  const lat0 = c.center.lat, k = Math.cos(lat0 * Math.PI / 180);
  const xy = pts.map(r => [(r.lon - c.center.lon) * 111320 * k, (r.lat - lat0) * 111320]);
  const ext = Math.max(500, ...xy.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) * 1.15;
  const W = 520, H = 300, s = Math.min(W, H) / 2 / ext;
  const nice = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(v => v * s > 60) || 50000;
  let g = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:300px;border:1px solid #999;background:#fafafa">`;
  for (const [i, p] of xy.entries()) g += `<circle cx="${(W / 2 + p[0] * s).toFixed(1)}" cy="${(H / 2 - p[1] * s).toFixed(1)}" r="4.5" fill="${typeOf(pts[i].type).color}" stroke="#000" stroke-width=".6"/>`;
  g += `<g transform="translate(${W - 28} 34)"><path d="M0 -20 L7 4 L0 -2 L-7 4 Z" fill="#000"/><text y="18" text-anchor="middle" font-size="12">N</text></g>`;
  g += `<g transform="translate(14 ${H - 16})"><line x1="0" x2="${nice * s}" stroke="#000" stroke-width="2"/><text y="-5" font-size="10">${nice >= 1609 ? `${(nice / 1609.344).toFixed(nice >= 16093 ? 0 : 1)} mi` : `${Math.round(nice * 3.281)} ft`}</text></g></svg>`;
  const types = [...new Set(pts.map(r => r.type))].map(t => `<span style="margin-right:10px"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${typeOf(t).color};border:1px solid #000"></span> ${e(typeOf(t).label)}</span>`).join('');
  return `${g}<div style="font-size:9pt;margin-top:3px">Field report locations to ${dt(c.to - 1)}. Centre ${c.center.lat.toFixed(4)}, ${c.center.lon.toFixed(4)} (USNG ${toUSNG(c.center.lat, c.center.lon, 4)}). ${types}</div>`;
}

// ── forms ────────────────────────────────────────────────────────────────
function f201(c) {
  const P = c.plan;
  const p1 = page(`${head('201', 'Incident Briefing', c, `<td class="b"><span class="n">3.</span> Date/Time Initiated:<br>${dt(Date.parse(c.inc.startedAt || c.inc.createdAt))}</td>`)
    .replace('<span class="n">2.</span> Operational Period', '<span class="n">2.</span> Briefing covers')}
    ${blk(4, 'Map/Sketch (include sketch, showing the total area of operations, the incident site/area, impacted and threatened areas, overflight results, trajectories, impacted shorelines, or other graphics depicting situational status and resource assignment):', sketch(c))}
    ${blk(5, 'Situation Summary and Health and Safety Briefing (for briefings or transfer of command):', nl(P.situation || autoSituation(c)) + (P.safetyMessage ? `<br><br><b>Safety:</b> ${nl(P.safetyMessage)}` : ''))}
    ${prep('201', c, 6)}`);
  const acts = c.entries.filter(x => ['action', 'decision'].includes(x.kind) || x.key);
  const p2 = page(`${head('201', 'Incident Briefing', c)}
    ${blk(7, 'Current and Planned Objectives:', (P.objectives || []).length ? `<ol>${P.objectives.map(o => `<li>${e(o)}</li>`).join('')}</ol>` : '')}
    ${blk(8, 'Current and Planned Actions, Strategies, and Tactics:', rows(['Time:', 'Actions:'], acts.map(x => [tOnly(atOf(x)), struck(x, e(entryText(x)))]), 6))}
    ${prep('201', c, 6)}`);
  const org = Object.entries(POSITIONS).map(([sec, ps]) => {
    const ppl = c.roster.filter(p => p.kind !== 'resource' && ps.includes(p.position));
    return ppl.length ? `<div class="orgsec"><b>${sec}</b>${ppl.map(p => `<div>${e(p.position)}: ${e(p.name)}${p.agency ? ` (${e(p.agency)})` : ''}</div>`).join('')}</div>` : '';
  }).join('');
  const p3 = page(`${head('201', 'Incident Briefing', c)}${blk(9, 'Current Organization (fill in additional organization as appropriate):', org ? `<div class="org">${org}</div>` : '')}${prep('201', c, 6)}`);
  const res = c.roster.filter(p => p.kind === 'resource');
  const p4 = page(`${head('201', 'Incident Briefing', c)}${blk(10, 'Resource Summary:', rows(['Resource', 'Resource Identifier', 'Date/Time Ordered', 'ETA', 'Arrived', 'Notes (location/assignment/status)'],
    res.map(r => [e(r.type || ''), e(r.name), '', '', r.checkIn ? `✓ ${dt(Date.parse(r.checkIn))}` : '', e([r.assignment, r.location, r.checkOut ? `released ${dt(Date.parse(r.checkOut))}` : ''].filter(Boolean).join('; '))]), 8))}${prep('201', c, 6)}`);
  return p1 + p2 + p3 + p4;
}
function f202(c) {
  const P = c.plan, has = (id) => !!({ 203: c.roster.length || c.org.length, 204: c.assignments.length, 207: c.org.length, 205: c.channels.length, '205A': c.roster.length, 206: c.hospitals.length || P.medical || c.roster.some(p => p.kind === 'resource' && /ambul|ems|medic/i.test(`${p.type} ${p.name}`)), 208: P.safetyMessage }[id]);
  const box = (on) => (on ? '☒' : '☐');
  return page(`${head('202', 'Incident Objectives', c)}
    ${blk(3, 'Objective(s):', (P.objectives || []).length ? `<ol>${P.objectives.map(o => `<li>${e(o)}</li>`).join('')}</ol>` : '')}
    ${blk(4, 'Operational Period Command Emphasis:', nl(P.emphasis) + (P.weather ? `<br><br><b>General Situational Awareness</b><br>${nl(P.weather)}` : ''))}
    ${blk(5, `Site Safety Plan Required? Yes ${box(P.sspRequired)} No ${box(!P.sspRequired)}`, P.sspLocation ? `Approved Site Safety Plan(s) Located at: ${e(P.sspLocation)}` : '')}
    ${blk(6, 'Incident Action Plan (the items checked below are included in this Incident Action Plan):',
      `<div class="cols">${['203', '204', '205', '205A', '206', '207', '208'].map(id => `<span>${box(has(id))} ICS ${id}</span>`).join('')}<span>${box(false)} Map/Chart</span><span>${box(!!P.weather)} Weather Forecast/Tides/Currents</span></div>`)}
    ${prep('202', c, 7, 'Planning Section Chief', 'Incident Commander')}`);
}

/** People holding a position: the period's EOC organization if one was set, else check-in positions. */
function holders(c, pos) {
  if (c.org.length) return c.org.filter(o => o.position === pos);
  return c.roster.filter(p => p.kind !== 'resource' && p.position === pos);
}
/** ICS 207 organization chart, drawn from the period's EOC organization. */
function f207(c) {
  const nm = (pos, short) => { const h = holders(c, pos); return `<div class="r"><span>${e(short || pos)}</span><b>${h.map(p => e(p.name)).join(', ') || '&nbsp;'}</b></div>`; };
  const list = (pos, lab) => holders(c, pos).map(p => `<div class="r"><span>${e(lab(p))}</span><b>${e(p.name)}</b></div>`).join('');
  const box = (title, inner, cls = '') => `<div class="bx ${cls}"><div class="bt">${title}</div>${inner || '<div class="r"><b>&nbsp;</b></div>'}</div>`;
  const units = (g) => [...new Set(c.org.filter(o => o.section === g.id && o.unit).map(o => o.unit))].map(u => {
    const rs = c.org.filter(o => o.section === g.id && o.unit === u), lead = rs.find(o => o.position === 'Group Supervisor');
    return `<div class="r ug"><span>${e(groupName(u))}</span><b>${e(lead?.name || '')}</b></div>${rs.filter(o => o !== lead && o.name).map(o => `<div class="r"><span>&nbsp;&nbsp;Member</span><b>${e(o.name)}</b></div>`).join('')}`;
  }).join('');
  const sec = (g) => box(e(g.title), [...(g.slots || []).map(p => nm(p)), g.extra ? list(g.extra, () => g.extra) : '', units(g)].join(''));
  const G = Object.fromEntries(ORG.map(g => [g.id, g]));
  const intelOn = holders(c, 'Intelligence/Investigations Section Chief').length || c.plan?.intel;
  return page(`${head('207', 'Incident Organization Chart', c)}
    <div class="oc">
      <div class="lv">${box('Policy group', nm('Emergency Management Director', 'Emergency Management Director') + list('Policy Group Member', () => 'Member'), 'pol')}</div>
      <div class="lv">${box('EOC management', nm('EOC Director') + nm('Deputy EOC Director', 'Deputy'), 'dir')}</div>
      <div class="lv">${box('Command staff', ['Public Information Officer', 'Liaison Officer', 'Safety Officer', 'Legal Advisor'].map(p => nm(p)).join(''))}
        ${box('Agency representatives / ESF', list('Agency Representative', p => [p.agency, p.esf].filter(Boolean).join(' · ') || 'Agency'))}</div>
      <div class="lv secs">${['ops', 'plans', 'log', 'fin', ...(intelOn ? ['intel'] : [])].map(id => sec(G[id])).join('')}</div>
      <div class="lv">${box('Field incident command supported by the EOC', list('Incident Commander', p => p.agency || 'Incident Commander'), 'fld')}</div>
    </div>
    ${prep('207', c, 4, 'Resources Unit Leader')}`);
}
function f203(c) {
  const who = (pos) => holders(c, pos).map(p => e(p.name)).join(', ');
  const unitRows = (sec) => c.org.filter(o => o.section === sec && o.unit && (o.name || o.position === 'Group Supervisor')).map(o => `<tr><td>${e(seatOf(o))}</td><td>${e(o.name || '')}</td></tr>`).join('');
  const sec = (n, title, list, id) => `<td class="b" style="vertical-align:top"><span class="n">${n}.</span> ${title}<table class="grid">${list.map(([l, pos]) => `<tr><td style="width:48%">${l}</td><td>${who(pos)}</td></tr>`).join('')}${id ? unitRows(id) : ''}</table></td>`;
  const reps = holders(c, 'Agency Representative');
  const tech = holders(c, 'Technical Specialist');
  const branches = ['Emergency Services Branch Director', 'Human Services Branch Director', 'Infrastructure Branch Director', 'Branch Director', 'Division/Group Supervisor', 'Strike Team/Task Force Leader', 'Single Resource Leader'].flatMap(pos => holders(c, pos).map(p => ({ ...p, position: pos })));
  const fieldIC = holders(c, 'Incident Commander');
  return page(`${head('203', 'Organization Assignment List', c)}
  <table class="ics"><tr>${sec(3, 'Incident Commander(s) and Command Staff:', [['Emergency Mgmt. Director', 'Emergency Management Director'], ['EOC Director', 'EOC Director'], ['Deputy', 'Deputy EOC Director'], ['Safety Officer', 'Safety Officer'], ['Public Info. Officer', 'Public Information Officer'], ['Liaison Officer', 'Liaison Officer'], ['Legal Advisor', 'Legal Advisor']]).replace('</table></td>', `${fieldIC.map(p => `<tr><td>IC (field)${p.agency ? `: ${e(p.agency)}` : ''}</td><td>${e(p.name)}</td></tr>`).join('')}</table></td>`)}
    <td class="b" style="vertical-align:top"><span class="n">7.</span> Operations Section:<table class="grid">${[['Chief', 'Operations Section Chief'], ['Deputy', 'Deputy Operations Section Chief'], ['Staging Area', 'Staging Area Manager'], ['Air Operations Branch Director', 'Air Operations Branch Director']].map(([l, p]) => `<tr><td style="width:48%">${l}</td><td>${who(p)}</td></tr>`).join('')}
    ${branches.map(p => `<tr><td>${e(p.position)}${p.assignment ? ` (${e(p.assignment)})` : ''}</td><td>${e(p.name)}</td></tr>`).join('')}${unitRows('ops')}</table></td></tr>
  <tr><td class="b" style="vertical-align:top"><span class="n">4.</span> Agency/Organization Representatives:<table class="grid"><tr><th>Agency/Organization</th><th>Name</th></tr>${(reps.length ? reps : [{}, {}]).map(p => `<tr><td>${e([p.agency, p.esf].filter(Boolean).join(' · '))}&nbsp;</td><td>${e(p.name || '')}</td></tr>`).join('')}</table></td>
    ${sec(8, 'Finance/Administration Section:', [['Chief', 'Finance/Admin Section Chief'], ['Deputy', 'Deputy Finance/Admin Section Chief'], ['Time Unit Leader', 'Time Unit Leader'], ['Procurement Unit Leader', 'Procurement Unit Leader'], ['Comp/Claims Unit Leader', 'Comp/Claims Unit Leader'], ['Cost Unit Leader', 'Cost Unit Leader']], 'fin')}</tr>
  <tr>${sec(5, 'Planning Section:', [['Chief', 'Planning Section Chief'], ['Deputy', 'Deputy Planning Section Chief'], ['Resources Unit', 'Resources Unit Leader'], ['Situation Unit', 'Situation Unit Leader'], ['Documentation Unit', 'Documentation Unit Leader'], ['Demobilization Unit', 'Demobilization Unit Leader']], 'plans').replace('</table></td>', `${tech.map(p => `<tr><td>Technical Specialist</td><td>${e(p.name)}</td></tr>`).join('')}</table></td>`)}
    ${sec(6, 'Logistics Section:', [['Chief', 'Logistics Section Chief'], ['Deputy', 'Deputy Logistics Section Chief'], ['Support Branch Director', 'Support Branch Director'], ['Supply Unit', 'Supply Unit Leader'], ['Facilities Unit', 'Facilities Unit Leader'], ['Ground Support Unit', 'Ground Support Unit Leader'], ['Service Branch Director', 'Service Branch Director'], ['Communications Unit', 'Communications Unit Leader'], ['Medical Unit', 'Medical Unit Leader'], ['Food Unit', 'Food Unit Leader']], 'log')}</tr></table>
  ${prep('203', c, 9, 'Resources Unit Leader')}`);
}

const ASG_STATUS = { assigned: 'Assigned', enroute: 'En route', onscene: 'On scene', complete: 'Complete', cancelled: 'Cancelled' };
/** ICS 204: one page per division/group, from the assignments active in the window. */
function f204(c) {
  const live = c.assignments.filter(a => a.status !== 'cancelled');
  const groups = new Map();
  for (const a of live) { const k = a.division || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
  if (!groups.size) groups.set('', []);
  const who = (pos) => c.roster.find(p => p.position === pos);
  const byId = new Map(c.allRoster.map(p => [p.id, p]));
  return [...groups.entries()].map(([div, list]) => {
    const osc = who('Operations Section Chief'), bd = who('Branch Director');
    const sup = list.map(a => a.supervisor).find(Boolean) || c.roster.find(p => p.position === 'Division/Group Supervisor' && same(p.assignment, div))?.name || '';
    const supRec = c.allRoster.find(p => same(p.name, sup));
    const resRows = [];
    for (const a of list) for (const id of a.resources || []) {
      const r = byId.get(id); if (!r) continue;
      resRows.push([e(r.name), e(r.kind === 'resource' ? r.leader : r.name), e(r.kind === 'resource' ? (r.personnel || '') : 1), e(reach(r)),
        e(`A${a.n}${a.location ? ` · ${a.location}` : ''} · ${ASG_STATUS[a.status] || a.status}${r.type ? ` · ${r.type}` : ''}`)]);
    }
    const work = list.map(a => {
      const needs = (a.needs || []).map(id => c.allReports.find(r => r.id === id)).filter(Boolean);
      return `<li><b>A${a.n}.</b> ${e(a.work)}${a.location ? ` <i>Location:</i> ${e(a.location)}.` : ''}${needs.length ? ` <i>Field report${needs.length > 1 ? 's' : ''}:</i> ${needs.map(r => `#${r.seq} ${e(typeOf(r.type).label)}`).join(', ')}.` : ''} <i>Status:</i> ${ASG_STATUS[a.status] || a.status}${a.statusAt ? ` ${tOnly(Date.parse(a.statusAt))}` : ''}.</li>`;
    }).join('');
    const instr = list.filter(a => a.instructions).map(a => `A${a.n}: ${e(a.instructions)}`).join('<br>');
    const chans = [...new Set(list.map(a => a.channel).filter(Boolean))];
    const comms = [
      ...chans.map(ch => { const k = c.channels.find(x => same(x.name, ch)); return [`Radio: ${e(ch)}${k?.function ? ` (${e(k.function)})` : ''}`, e(k ? [k.rx && `RX ${k.rx}`, k.tx && k.tx !== k.rx ? `TX ${k.tx}` : '', k.rxTone && `tone ${k.rxTone}`].filter(Boolean).join(' ') : '')]; }),
      ...[osc && ['Operations Section Chief', osc], supRec && ['Division/Group Supervisor', supRec]].filter(Boolean).map(([l, p]) => [`${l}: ${e(p.name)}`, e(reach(p))]),
    ];
    return page(`${head('204', 'Assignment List', c, `<td class="b"><span class="n">3.</span><br>Branch: ${e(bd?.assignment || '')}<br>Division/Group: <b>${e(div)}</b><br>Staging Area: </td>`)}
      <table class="ics"><tr><td class="b"><span class="n">4.</span> Operations Personnel: <table class="grid"><tr><th></th><th>Name</th><th>Contact Number(s)</th></tr>
        <tr><td>Operations Section Chief</td><td>${e(osc?.name || '')}</td><td>${e(reach(osc))}</td></tr>
        <tr><td>Branch Director</td><td>${e(bd?.name || '')}</td><td>${e(reach(bd))}</td></tr>
        <tr><td>Division/Group Supervisor</td><td>${e(sup)}</td><td>${e(reach(supRec))}</td></tr></table></td></tr></table>
      ${blk(5, 'Resources Assigned:', rows(['Resource Identifier', 'Leader', '# of Persons', 'Contact (e.g., phone, pager, radio frequency, etc.)', 'Reporting Location, Special Equipment and Supplies, Remarks, Notes, Information'], resRows, 4))}
      ${blk(6, 'Work Assignments:', work ? `<ol style="list-style:none;margin-left:0">${work}</ol>` : '')}
      ${blk(7, 'Special Instructions:', instr)}
      ${blk(8, 'Communications (radio and/or phone contact numbers needed for this assignment):', rows(['Name/Function', 'Primary Contact: indicate cell, pager, or radio (frequency/system/channel)'], comms, 2))}
      ${prep('204', c, 9, 'Operations Section Chief', 'Planning Section Chief')}`);
  }).join('');
}
function f205(c) {
  return page(`${head('205', 'Incident Radio Communications Plan', c, `<td class="b"><span class="n">3.</span> Date/Time Prepared:<br>${dt(c.now)}</td>`).replace('<span class="n">2.</span>', '<span class="n">3.</span>').replace('<span class="n">3.</span> Date/Time Prepared', '<span class="n">2.</span> Date/Time Prepared')}
    ${blk(4, 'Basic Radio Channel Use:', rows(['Zone Grp.', 'Ch #', 'Function', 'Channel Name/Trunked Radio System Talkgroup', 'Assignment', 'RX Freq N or W', 'RX Tone/NAC', 'TX Freq N or W', 'TX Tone/NAC', 'Mode (A, D, or M)', 'Remarks'],
      c.channels.map((ch, i) => [e(ch.zone), e(ch.num || i + 1), e(ch.function), e(ch.name), e(ch.assignment), e(ch.rx), e(ch.rxTone), e(ch.tx), e(ch.txTone), e(ch.mode), e(ch.remarks)]), 8), 'small')}
    ${blk(5, 'Special Instructions:', nl(c.plan.radioNotes))}
    ${prep('205', c, 6, 'Communications Unit Leader')}`);
}
function f205a(c) {
  const ppl = [...c.roster].sort((a, b) => a.name.localeCompare(b.name));
  return page(`${head('205A', 'Communications List', c)}
    ${blk(3, 'Basic Local Communications Information:', rows(['Incident Assigned Position', 'Name (Alphabetized)', 'Method(s) of Contact (phone, pager, cell, radio call sign, etc.)'],
      ppl.map(p => [e(p.position || p.type || ''), e(p.name), e([reachNoCall(p), p.callSign && `Call sign ${p.callSign}`].filter(Boolean).join(' · '))]), 8))}
    ${prep('205A', c, 4)}`);
}
function f206(c) {
  const P = c.plan;
  const med = c.roster.filter(p => p.kind === 'resource' && /ambul|ems|medic|rescue/i.test(`${p.type} ${p.name}`));
  return page(`${head('206', 'Medical Plan', c)}
    ${blk(3, 'Medical Aid Stations:', rows(['Name', 'Location', 'Contact Number(s)/Frequency', 'Paramedics on Site?'], (P.aidStations || []).map(a => [e(a.name), e(a.location), e(a.contact), e(a.paramedics)]), 3))}
    ${blk(4, 'Transportation (indicate air or ground):', rows(['Ambulance Service', 'Location', 'Contact Number(s)/Frequency', 'Level of Service'], med.map(m => [e(m.name), e(m.location || m.homeBase || ''), e(reach(m)), e(m.level || '')]), 3))}
    ${blk(5, 'Hospitals:', rows(['Hospital Name', 'Address, Latitude &amp; Longitude if Helipad', 'Contact Number(s)/ Frequency', 'Travel Time (Ground, est.)', 'Trauma Center', 'Burn Center', 'Helipad'],
      c.hospitals.map(h => [e(h.f.name), e([h.f.addr, `${h.f.lat.toFixed(4)}, ${h.f.lon.toFixed(4)}`].filter(Boolean).join(' · ')), e(h.f.phone || ''), `${Math.round(h.d * 1.3 / 1609.344 / 40 * 60)} min (${(h.d / 1609.344).toFixed(1)} mi straight line)`, '', '', '']), 4))}
    ${c.hospitals.length ? '<div class="note">Hospitals from the facilities library within 50 miles. Travel time assumes 1.3× straight-line distance at 40 mph; confirm trauma, burn and helipad status with each hospital.</div>' : ''}
    ${blk(6, 'Special Medical Emergency Procedures:', nl(P.medical))}
    ${prep('206', c, 7, 'Medical Unit Leader', 'Safety Officer')}`);
}
function f208(c) {
  const P = c.plan;
  return page(`${head('208', 'Safety Message/Plan', c)}
    ${blk(3, 'Safety Message/Expanded Safety Message, Safety Plan, Site Safety Plan:', nl(P.safetyMessage), 'tall')}
    ${blk(4, `Site Safety Plan Required? Yes ${P.sspRequired ? '☒' : '☐'} No ${P.sspRequired ? '☐' : '☒'}`, P.sspLocation ? `Approved Site Safety Plan(s) Located At: ${e(P.sspLocation)}` : '')}
    ${prep('208', c, 5, 'Safety Officer')}`);
}
function f209(c) {
  const P = c.plan, T = reportTotals(c.allReports), Tp = reportTotals(c.reports);
  const ctr = c.center;
  const sig = c.entries.filter(x => (x.key || x.kind === 'decision') && !x.struck);
  const cell = (n, label, v, w = '') => `<td class="b" ${w}><span class="n">${n}.</span> ${label}<div class="body">${v || '&nbsp;'}</div></td>`;
  const num = (v) => (v === '' || v == null ? '' : e(v));
  return page(`${c.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}<table class="ics"><tr><th class="title" colspan="6">INCIDENT STATUS SUMMARY (ICS 209)</th></tr>
    <tr>${cell(1, 'Incident Name:', `<b>${e(c.inc.name)}</b>`)}${cell(2, 'Incident Number:', e(c.inc.number))}${cell(3, 'Report Version:', e(P.reportVersion || 'Update'))}${cell(4, 'Incident Commander(s) &amp; Agency or Organization:', e(c.ic ? `${c.ic.name}${c.ic.agency ? `, ${c.ic.agency}` : ''}` : ''))}${cell(5, 'Incident Management Organization:', e(P.imt || ''))}${cell(6, 'Incident Start Date/Time:', dt(Date.parse(c.inc.startedAt || c.inc.createdAt)))}</tr>
    <tr>${cell(7, 'Current Incident Size or Area Involved:', e(P.size))}${cell(8, 'Percent (%) Contained or Completed:', e(P.contained))}${cell(9, 'Incident Definition:', e(c.inc.type))}${cell(10, 'Incident Complexity Level:', e(P.complexity))}${cell(11, 'For Time Period:', `From ${dt(c.from)}<br>To ${dt(c.to - 1)}`, 'colspan="2"')}</tr>
    <tr>${cell(16, 'State:', e(c.inc.state))}${cell(17, 'County/Parish/Borough:', e(c.inc.county))}${cell(18, 'City:', e(c.inc.city || ''))}${cell(22, 'Incident Latitude and Longitude:', ctr ? `${ctr.lat.toFixed(4)}, ${ctr.lon.toFixed(4)}` : '')}${cell(23, 'US National Grid Reference:', ctr ? toUSNG(ctr.lat, ctr.lon, 4) : '')}${cell(25, 'Short Location or Area Description:', e(P.location || c.inc.location || ''))}</tr></table>
    ${blk(28, 'Significant Events for the Time Period Reported (summarize significant progress made, evacuations, incident growth, etc.):', sig.length ? sig.map(x => `${tOnly(atOf(x))} ${e(entryText(x))}`).join('<br>') : nl(P.situation))}
    <table class="ics"><tr><td class="b" style="width:50%;vertical-align:top"><span class="n">30.</span> Damage Assessment Information (from field reports to date):
      ${rows(['Structural Summary', 'A. # Threatened (72 hrs)', 'B. # Damaged', 'C. # Destroyed'], [['All structures reported', num(P.threatened), T.damaged, T.destroyed]])}
      <div class="note">Damaged = affected + minor + major on the FEMA PDA scale. Field reports are not a formal damage assessment.</div></td>
    <td class="b" style="vertical-align:top"><span class="n">31.</span> Public Status Summary:
      ${rows(['', 'This Reporting Period', 'Total # to Date'], [['A. # Fatalities', Tp.fatalities, T.fatalities], ['B. # with Injuries', Tp.injured, T.injured], ['C. # Trapped/In Need of Rescue', Tp.trapped, T.trapped], ['D. # Missing', '', num(P.missing)], ['E. # Evacuated', '', num(P.evacuated)], ['F. # Sheltering in Place', '', num(P.sip)], ['G. # in Temporary Shelters', '', num(P.sheltered)]])}
      <div class="note">Counts add up field reports and may include duplicates until reconciled.</div></td></tr></table>
    ${blk(33, 'Life, Safety, and Health Status/Threat Remarks:', nl(P.lifeSafety || (T.needs ? `${T.needs} field reports still need a response.` : '')))}
    ${blk(35, 'Weather Concerns (synopsis of current and predicted weather; discuss related factors that may cause concern):', nl(P.weather))}
    ${blk(36, 'Projected Incident Activity, Potential, Movement, Escalation, or Spread and influencing factors during the next Operational Period:', nl(P.projected))}
    ${blk(37, 'Strategic Objectives (define planned end-state for incident):', (P.objectives || []).length ? `<ol>${P.objectives.map(o => `<li>${e(o)}</li>`).join('')}</ol>` : '')}
    ${prep('209', c, 12, '', 'Incident Commander')}`);
}
function f211(c) {
  const list = [...c.roster].sort((a, b) => Date.parse(a.checkIn) - Date.parse(b.checkIn));
  const locs = [...new Set(list.map(p => p.checkInLocation).filter(Boolean))].join(', ');
  return page(`${head('211', 'Incident Check-In List', c, `<td class="b"><span class="n">3.</span> Check-In Location: ${e(locs)}</td>`).replace('<span class="n">2.</span> Operational Period', '<span class="n">4.</span> Start Date/Time')}
    ${blk('5–16', 'Check-In Information:', rows(['5. Resource / Name (State, Agency, Category, Kind, Type, Identifier)', '7. Date/Time Check-In', '8. Leader\'s Name', '9. Total # of Personnel', '10. Incident Contact Information', '11. Home Unit or Agency', '12. Departure Point, Date and Time', '13. Method of Travel', '14. Incident Assignment', '15. Other Qualifications'],
      list.map(p => [e([p.type, p.name].filter(Boolean).join(' · ')), dt(Date.parse(p.checkIn)), e(p.kind === 'resource' ? p.leader : p.name), e(p.kind === 'resource' ? (p.personnel || '') : 1), e(reach(p)), e([p.agency, ORIGIN_LABEL[p.origin]].filter(Boolean).join(' · ')), e(p.departure || ''), e(p.travel || ''), e(p.kind === 'resource' ? p.assignment : p.position), e(p.quals || '')]), 10), 'small')}
    ${prep('211', c, 17)}`);
}
function f213one(c, x) {
  const at = atOf(x);
  return page(`${c.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}<table class="ics"><tr><th class="title" colspan="2">GENERAL MESSAGE (ICS 213)</th></tr>
    <tr><td class="b" colspan="2"><span class="n">1.</span> Incident Name (Optional): ${e(x.incidentName ?? c.inc.name)}</td></tr>
    <tr><td class="b"><span class="n">2.</span> To (Name and Position): ${e(x.to)}</td><td class="b"><span class="n">3.</span> From (Name and Position): ${e([x.from, x.fromPosition].filter(Boolean).join(', '))}</td></tr>
    <tr><td class="b"><span class="n">4.</span> Subject: ${e(x.subject || (x.text || '').slice(0, 60))}</td><td class="b"><span class="n">5.</span> Date: ${dOnly(at)} &nbsp; <span class="n">6.</span> Time: ${tOnly(at)}${x.msgNo ? ` &nbsp; Msg #${x.msgNo}` : ''}</td></tr>
    <tr><td class="b" colspan="2"><span class="n">7.</span> Message:<div class="body msg">${struck(x, nl(x.text))}</div></td></tr>
    <tr><td class="b" colspan="2"><span class="n">8.</span> Approved by: Name: ${e(x.approvedBy || '')} &nbsp; Signature: __________ &nbsp; Position/Title: ________</td></tr>
    <tr><td class="b" colspan="2"><span class="n">9.</span> Reply:<div class="body msg" style="min-height:90px">${nl(x.reply)}</div></td></tr>
    <tr><td class="b" colspan="2"><span class="n">10.</span> Replied by: Name: ${e(x.replyBy || '')} &nbsp; Position/Title: ${e(x.replyPosition || '')} &nbsp; Signature: ________ &nbsp; Date/Time: ${x.replyAt ? dt(Date.parse(x.replyAt)) : ''}</td></tr></table>
    <div class="foot"><b>ICS 213</b>${c.exercise ? ' · EXERCISE' : ''}${x.digital ? ' · Sent and answered in EM Toolkit Messages' : ''}</div>`);
}
function f213(c, opts = {}) {
  const msgs = c.msg213.filter(x => !opts.id || x.id === opts.id || x.threadId === opts.id);
  return msgs.length ? msgs.map(x => f213one(c, x)).join('') : f213one(c, { to: '', from: c.preparer?.name, text: '' });
}
/** ICS 213RR, one page per request. The logistics and finance blocks fill in as the request moves. */
function f213rrOne(c, r) {
  const at = Date.parse(r.requestedAt || r.createdAt || c.now);
  const ck = (on) => on ? '☒' : '☐';
  const units = (r.units || []).map(id => c.allRoster.find(p => p.id === id)).filter(Boolean);
  const notes = [r.mission && `Mission: ${r.mission}`, r.requestingAgency && `Requesting agency: ${r.requestingAgency}`, r.poc && `Point of contact: ${r.poc}${r.pocPhone ? ` ${fmtPhone(r.pocPhone)}` : ''}`,
    r.source && `Source: ${sourceLabel(r.source)}`, (r.tried || []).length && `Could not fill from: ${r.tried.map(sourceLabel).join(', ')}`, r.orderNote,
    units.length && `Arrived: ${units.map(u => `${u.name} (${dt(Date.parse(u.checkIn))}${u.checkOut ? `, released ${dt(Date.parse(u.checkOut))}` : ''})`).join('; ')}`,
    `Status: ${RR_STATUS[r.status]?.label || r.status}`].filter(Boolean);
  return page(`${c.exercise ? '<div class="exb">EXERCISE · EXERCISE · EXERCISE</div>' : ''}
  <table class="ics"><tr><th class="title" colspan="3">RESOURCE REQUEST MESSAGE (ICS 213 RR)</th></tr>
  <tr><td class="b"><span class="n">1.</span> Incident Name: <b>${e(c.inc.name)}</b></td><td class="b"><span class="n">2.</span> Date/Time: ${dt(at)}</td><td class="b"><span class="n">3.</span> Resource Request Number: <b>${e(rrNo(r))}</b></td></tr></table>
  <div class="vlab">Requestor</div>
  <table class="ics small"><tr><th colspan="6"><span class="n">4.</span> Order (Use additional forms when requesting different resource sources of supply.)</th></tr>
  <tr><th style="width:7%">Qty.</th><th style="width:16%">Kind</th><th style="width:12%">Type</th><th>Detailed Item Description: (Vital characteristics, brand, specs, experience, size, etc.)</th><th style="width:16%">Arrival Date and Time<br>Requested / Estimated</th><th style="width:10%">Cost</th></tr>
  <tr><td>${qtyOf(r)}</td><td>${e(r.kind || '')}</td><td>${e(r.type || '')}</td><td>${e(r.details || '')}</td><td>${r.neededBy ? dt(Date.parse(r.neededBy)) : ''}<br>${r.eta ? dt(Date.parse(r.eta)) : ''}</td><td>${e(r.cost || '')}</td></tr>
  <tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td></tr></table>
  <table class="ics"><tr><td class="b" colspan="2"><span class="n">5.</span> Requested Delivery/Reporting Location: ${e(r.deliverTo || '')}</td></tr>
  <tr><td class="b" colspan="2"><span class="n">6.</span> Suitable Substitutes and/or Suggested Sources: ${e(r.substitutes || '')}</td></tr>
  <tr><td class="b"><span class="n">7.</span> Requested by Name/Position: ${e([r.requestedBy, r.requestedPosition].filter(Boolean).join(' / '))}</td>
    <td class="b"><span class="n">8.</span> Priority: ${Object.entries(PRIORITY).map(([k, v]) => `${ck(r.priority === k)} ${v}`).join(' &nbsp; ')}</td></tr>
  <tr><td class="b" colspan="2"><span class="n">9.</span> Section Chief Approval: ${e([r.approvedBy, r.approvedPosition].filter(Boolean).join(' / '))}${r.approvedAt ? ` &nbsp; ${dt(Date.parse(r.approvedAt))}` : ''} &nbsp; Signature: ____________</td></tr></table>
  <div class="vlab">Logistics</div>
  <table class="ics"><tr><td class="b"><span class="n">10.</span> Incident Request Number: ${e(rrNo(r))}${r.orderNo ? ` &nbsp; ${e(ORDER_LABEL[r.source] || 'Logistics order number')}: <b>${e(r.orderNo)}</b>` : ''}</td>
    <td class="b"><span class="n">11.</span> Supplier Phone/Fax/Email: ${e(r.supplierContact || '')}</td></tr>
  <tr><td class="b" colspan="2"><span class="n">12.</span> Name of Supplier/POC: ${e(r.supplier || '')}</td></tr>
  <tr><td class="b" colspan="2"><span class="n">13.</span> Notes:<div class="body">${notes.map(e).join('<br>')}</div></td></tr>
  <tr><td class="b"><span class="n">14.</span> Approval Signature of Auth Logistics Rep: ${e(r.orderedBy || '')} ____________</td><td class="b"><span class="n">15.</span> Date/Time: ${r.orderedAt ? dt(Date.parse(r.orderedAt)) : ''}</td></tr>
  <tr><td class="b" colspan="2"><span class="n">16.</span> Order placed by (check box): ☐ SPUL &nbsp; ☐ PROC &nbsp; ${ck(!!r.orderedBy)} Other: ${e(r.orderedBy ? 'EOC Logistics' : '')}</td></tr></table>
  <div class="vlab">Finance</div>
  <table class="ics"><tr><td class="b" colspan="2"><span class="n">17.</span> Reply/Comments from Finance:<div class="body" style="min-height:50px">${e(r.financeNote || '')}</div></td></tr>
  <tr><td class="b"><span class="n">18.</span> Finance Section Signature: ____________</td><td class="b"><span class="n">19.</span> Date/Time:</td></tr></table>
  <div class="foot"><b>ICS 213 RR</b>${c.exercise ? ' · EXERCISE' : ''} · Built from EM Toolkit Resource Requests</div>`);
}
function f213rr(c, opts = {}) {
  const list = c.requests.filter(r => !opts.id || r.id === opts.id);
  return list.length ? list.map(r => f213rrOne(c, r)).join('') : f213rrOne(c, { n: '', units: [] });
}
/** People who did something in the window: roster plus anyone named as "from" or "entered by". */
export function activityPeople(c) {
  const map = new Map();
  for (const p of c.roster.filter(p => p.kind !== 'resource')) map.set(p.name.trim().toLowerCase(), p);
  for (const x of c.entries) if (x.from && !map.has(x.from.trim().toLowerCase())) map.set(x.from.trim().toLowerCase(), { name: x.from, position: x.fromPosition || '' });
  for (const r of c.reports) if (r.enteredBy && !/\(import\)$|^import$/i.test(r.enteredBy) && !map.has(r.enteredBy.trim().toLowerCase())) map.set(r.enteredBy.trim().toLowerCase(), { name: r.enteredBy, position: '' });
  return [...map.values()];
}
export function activityFor(c, person) {
  const items = [];
  for (const x of c.entries) if (same(x.from, person.name)) items.push({ t: atOf(x), s: struck(x, e(entryText(x))) });
  for (const r of c.reports) if (same(r.enteredBy, person.name)) items.push({ t: tOf(r), s: e(`Logged field report #${r.seq}: ${typeOf(r.type).label}${r.location ? `, ${r.location}` : ''}${r.narrative ? `. ${r.narrative}` : ''} (${SOURCE[r.source]?.label || r.source})`) });
  if (person.checkIn && Date.parse(person.checkIn) >= c.from && Date.parse(person.checkIn) < c.to) items.push({ t: Date.parse(person.checkIn), s: e(`Checked in${person.position ? ` as ${person.position}` : ''}${person.checkInLocation ? ` at ${person.checkInLocation}` : ''}.`) });
  if (person.checkOut && Date.parse(person.checkOut) >= c.from && Date.parse(person.checkOut) < c.to) items.push({ t: Date.parse(person.checkOut), s: 'Checked out.' });
  return items.sort((a, b) => a.t - b.t);
}
function f214(c, opts = {}) {
  let ppl = activityPeople(c);
  if (opts.person) ppl = ppl.filter(p => same(p.name, opts.person));
  if (!ppl.length) ppl = [{ name: c.preparer?.name || '', position: c.preparer?.position || '' }];
  return ppl.map(p => {
    const items = activityFor(c, p);
    const res = c.roster.filter(r => r.kind === 'resource' && same(r.leader, p.name));
    return page(`${head('214', 'Activity Log', c)}
      <table class="ics"><tr><td class="b"><span class="n">3.</span> Name: <b>${e(p.name)}</b></td><td class="b"><span class="n">4.</span> ICS Position: ${e(p.position || '')}</td><td class="b"><span class="n">5.</span> Home Agency (and Unit): ${e(p.agency || '')}</td></tr></table>
      ${blk(6, 'Resources Assigned:', rows(['Name', 'ICS Position', 'Home Agency (and Unit)'], res.map(r => [e(r.name), e(r.type || r.assignment || ''), e(r.agency)]), 2))}
      ${blk(7, 'Activity Log:', rows(['Date/Time', 'Notable Activities'], items.map(i => [`<span style="white-space:nowrap">${dt(i.t)}</span>`, i.s]), 12))}
      ${prep('214', c, 8).replace(e(c.preparer?.name || ''), e(p.name)).replace(e(c.preparer?.position || ''), e(p.position || ''))}`);
  }).join('');
}
function f309(c) {
  const radio = c.entries.filter(x => x.kind === 'radio' || (x.kind === 'message' && x.via === 'radio'));
  const nets = [...new Set(radio.map(x => x.channel).filter(Boolean))].join(', ');
  const p = c.preparer || {};
  return page(`${head('309', 'Communications Log', c, `<td class="b"><span class="n">3.</span> Radio Net Name or Position/Tactical Call: ${e(nets)}</td><td class="b"><span class="n">4.</span> Radio Operator (Name, Call Sign): ${e([p.name, p.callSign].filter(Boolean).join(', '))}</td>`)}
    ${blk(5, 'Communications Log:', rows(['Time', 'FROM Call Sign/ID', 'Msg #', 'TO Call Sign/ID', 'Msg #', 'Message'],
      radio.map(x => [tOnly(atOf(x)), e(x.fromCall || x.from), e(x.msgNo || ''), e(x.toCall || x.to), '', struck(x, e(`${x.subject ? `${x.subject}: ` : ''}${x.text}${x.reply ? ` | Reply: ${x.reply}` : ''}`))]), 14))}
    ${prep('309', c, 6, 'Radio Operator')}`);
}

const RENDER = { 201: f201, 202: f202, 203: f203, 204: f204, 207: f207, 205: f205, '205A': f205a, 206: f206, 208: f208, 209: f209, 211: f211, 213: f213, '213RR': f213rr, 214: f214, 309: f309 };
export function renderForm(id, c, opts) { return RENDER[id](c, opts || {}); }

/** One line per form: what the record already holds for it. */
export function formStatus(c) {
  const P = c.plan, nObj = (P.objectives || []).length;
  const ppl = activityPeople(c);
  const radio = c.entries.filter(x => x.kind === 'radio' || (x.kind === 'message' && x.via === 'radio')).length;
  const msgs = c.msg213.length, dig = c.msg213.filter(x => x.digital).length;
  const res = c.roster.filter(p => p.kind === 'resource').length;
  const S = (state, text) => ({ state, text });
  return {
    201: S(c.allReports.length || c.entries.length ? 'ok' : 'empty', `${c.entries.filter(x => ['action', 'decision'].includes(x.kind) || x.key).length} actions/decisions, ${c.roster.length} on the roster, ${res} resources, report sketch`),
    202: S(nObj ? (P.emphasis || P.weather ? 'ok' : 'part') : 'empty', nObj ? `${nObj} objective${nObj === 1 ? '' : 's'}${P.emphasis ? '' : '; no command emphasis yet'}` : 'No objectives yet (Plan tab)'),
    204: S(c.assignments.length ? 'ok' : 'empty', c.assignments.length ? `${c.assignments.length} assignment${c.assignments.length === 1 ? '' : 's'} in ${new Set(c.assignments.map(a => a.division || '')).size} division/group page${new Set(c.assignments.map(a => a.division || '')).size === 1 ? '' : 's'}` : 'No assignments in this period (Assign tab)'),
    207: S(c.org.length ? 'ok' : 'empty', c.org.length ? `${c.org.length} positions staffed (Org tab)` : 'No EOC organization set for this period (Org tab)'),
    203: S(c.roster.length || c.org.length ? 'ok' : 'empty', c.roster.length ? `${c.roster.filter(p => p.kind !== 'resource').length} people in positions` : 'Nobody checked in yet'),
    205: S(c.channels.length ? 'ok' : 'empty', c.channels.length ? `${c.channels.length} channels` : 'No channels yet (Radio tab)'),
    '205A': S(c.roster.some(p => p.phone || p.contact || p.callSign) ? 'ok' : c.roster.length ? 'part' : 'empty', `${c.roster.filter(p => p.phone || p.contact || p.callSign).length} of ${c.roster.length} with contact details`),
    206: S(c.hospitals.length ? (P.medical ? 'ok' : 'part') : 'part', `${c.hospitals.length} nearby hospital${c.hospitals.length === 1 ? '' : 's'} from facilities${P.medical ? '' : '; no special procedures'}`),
    208: S(P.safetyMessage ? 'ok' : 'empty', P.safetyMessage ? 'Safety message written' : 'No safety message yet (Plan tab)'),
    209: S(c.allReports.length || P.situation ? 'ok' : 'part', `${reportTotals(c.allReports).n} field reports to date, ${c.entries.filter(x => x.key || x.kind === 'decision').length} significant events`),
    211: S(c.roster.length ? 'ok' : 'empty', `${c.roster.length} checked in`),
    213: S(msgs ? 'ok' : 'empty', msgs ? `${msgs} message${msgs === 1 ? '' : 's'} with replies, one form each${dig ? ` (${dig} sent in Messages)` : ''}` : 'No messages in this period'),
    '213RR': S(c.requests.length ? 'ok' : 'empty', c.requests.length ? `${c.requests.length} request${c.requests.length === 1 ? '' : 's'}, ${c.requests.filter(r => !['released', 'cancelled'].includes(r.status)).length} open (Resource Requests)` : 'No resource requests in this period'),
    214: S(ppl.length ? 'ok' : 'empty', ppl.length ? `${ppl.length} ${ppl.length === 1 ? 'person' : 'people'} (one log each)` : 'No activity in this period'),
    309: S(radio ? 'ok' : 'empty', radio ? `${radio} radio contacts` : 'No radio traffic logged'),
  };
}

export const PRINT_CSS = `
  *{box-sizing:border-box} html,body{background:#fff;color:#000;margin:0} body{font:10pt/1.3 Arial,Helvetica,sans-serif;padding:18px}
  .bar{position:sticky;top:0;background:#eef3f8;border:1px solid #bcd;padding:8px 10px;margin-bottom:14px;display:flex;gap:10px;align-items:center;font-size:12px;flex-wrap:wrap}
  .bar button{font:inherit;padding:5px 12px}
  .page{max-width:8in;margin:0 auto 24px;page-break-after:always;break-after:page}
  .page:last-child{page-break-after:auto;break-after:auto}
  table.ics{width:100%;border-collapse:collapse;margin-top:-1px} table.ics td,table.ics th{border:1px solid #000;padding:4px 5px;vertical-align:top}
  th.title{font-size:12pt;text-align:center;background:#e8e8e8;padding:6px}
  .n{font-weight:bold} .sub{font-size:8.5pt;color:#333} .body{margin-top:4px;min-height:1.4em} .blank{display:block;min-height:3em}
  .tall .body{min-height:5in} .msg{min-height:2.2in;white-space:normal}
  table.grid{width:100%;border-collapse:collapse;margin-top:4px} table.grid th,table.grid td{border:1px solid #000;padding:3px 4px;font-size:9pt;text-align:left;vertical-align:top}
  table.grid th{background:#f2f2f2;font-weight:bold} .small table.grid th,.small table.grid td{font-size:8pt}
  thead{display:table-header-group} tr{page-break-inside:avoid}
  ol{margin:2px 0 0 18px;padding:0} .cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px 12px}
  .org{display:grid;grid-template-columns:1fr 1fr;gap:8px} .orgsec{border:1px solid #999;padding:4px 6px}
  .note{font-size:8pt;color:#444;margin-top:3px} .foot{font-size:9pt;margin-top:4px}
  .vlab{font-weight:700;font-size:9pt;text-transform:uppercase;letter-spacing:.05em;margin:6px 0 2px;border-bottom:1.5px solid #000}
  .exb{background:#ffd60a;text-align:center;font-weight:bold;padding:3px;letter-spacing:.1em;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .oc{display:flex;flex-direction:column;align-items:center;gap:10px;margin:8px 0 10px}
  .oc .lv{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;width:100%}
  .oc .bx{border:1.5px solid #000;min-width:150px;max-width:260px;font-size:8.5pt;background:#fff}
  .oc .secs .bx{flex:1;min-width:0;max-width:none}
  .oc .bt{background:#e8e8e8;font-weight:bold;text-align:center;padding:3px 4px;border-bottom:1px solid #000}
  .oc .r{display:flex;flex-direction:column;padding:2px 5px;border-bottom:1px dotted #999} .oc .r:last-child{border-bottom:0}
  .oc .r span{font-size:7.5pt;color:#333} .oc .r b{font-weight:bold;min-height:1.1em}
  .oc .pol{border-style:double;border-width:3px} .oc .fld{border-style:dashed}
  @media print{body{padding:0}.bar{display:none}.page{max-width:none;margin:0}@page{size:letter;margin:.45in}}`;

export function packet(ids, c, opts = {}) {
  const parts = ids.map(id => renderForm(id, c, opts[id]));
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(c.inc.name)} ICS ${ids.join(', ')}</title><style>${PRINT_CSS}</style></head><body>
    <div class="bar"><button onclick="print()">Print / save PDF</button><span>${ids.length > 1 ? `ICS ${ids.join(', ')} · ` : ''}${dt(c.from)} to ${dt(c.to - 1)}. Built from the incident log. Check before signing; signatures stay on paper.</span></div>
    ${parts.join('')}</body></html>`;
}
