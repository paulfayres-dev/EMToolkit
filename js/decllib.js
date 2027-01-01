// Declarations and orders: the rules behind the Declarations page, free of the
// DOM so they can be tested. Local disaster declarations by the County Judge
// or Mayor (Texas Government Code 418.108), their continuation and
// termination, burn ban orders (Local Government Code 352.081), fireworks
// orders (Local Government Code 352.051) and other orders, plus the records
// the Situation Report already keeps (the Governor's, federal and SBA).
//
// The statutory rules are the ones the old Wildland Fire tool encoded, kept
// unchanged (research notes, wildland rebuild spec, section c.3):
//   1. Every clock starts at SIGNATURE: not at drafting, sending or filing.
//   2. A local declaration lapses seven days after it is signed unless it is
//      continued or renewed by or with the consent of the commissioners court
//      (or, for a city, the governing body): 418.108(b).
//   3. A fireworks restriction in a 418.108 declaration that goes beyond
//      Local Government Code 352.051 lasts 60 hours unless the county judge
//      requests and the governor grants an extension: 418.108(i).
//   4. The declaration is given prompt and general publicity and filed
//      promptly with the county clerk (city secretary for a city), each
//      recorded with who and when: 418.108(c). So is an order ending it.
//   5. Optional clauses: evacuation 418.108(f), ingress and egress
//      418.108(g), and the 418.173 penalty when the plan adopts it.
// A burn ban order runs 90 days from adoption unless ended sooner (as the
// Firefighting page already counts it).
//
// Every template is a drafting aid, not legal advice. The county attorney
// reviews it before use; until someone records that review on this device a
// document prints "DRAFT, NOT REVIEWED". Bracketed text is for the attorney.
import { buildPdf } from './pdflib.js';

const live = (r) => !!r && !r.deletedAt;
export const H = 3600000, D = 24 * H;
export const LOCAL_DAYS = 7, FIREWORKS_HOURS = 60, BURNBAN_DAYS = 90, WARN_HOURS = 24;

// ── kinds ──────────────────────────────────────────────────────────────
// The first six keys are the Situation Report's own; readers (boardlib,
// salib, control, sa, sitrep) use `label` and `local`.
export const DECL_KINDS = {
  county: { label: 'County disaster declaration', by: 'County Judge', local: true, doc: true, authority: 'Texas Government Code 418.108', body: 'Commissioners Court', filedWith: 'County Clerk' },
  city: { label: 'City disaster declaration', by: 'Mayor', local: true, doc: true, authority: 'Texas Government Code 418.108', body: 'City Council', filedWith: 'City Secretary' },
  governor: { label: "Governor's disaster proclamation", by: 'Governor', authority: 'Texas Government Code 418.014' },
  emergency: { label: 'Federal emergency declaration (EM)', by: 'President', authority: 'Stafford Act' },
  major: { label: 'Major disaster declaration (DR)', by: 'President', authority: 'Stafford Act' },
  sba: { label: 'SBA administrative declaration', by: 'SBA', authority: '13 CFR 123.3' },
  burnban: { label: 'Burn ban order', by: 'Commissioners Court', order: true, doc: true, authority: 'Texas Local Government Code 352.081', body: 'Commissioners Court', filedWith: 'County Clerk', days: BURNBAN_DAYS },
  fireworks: { label: 'Fireworks restriction order', by: 'Commissioners Court', order: true, doc: true, authority: 'Texas Local Government Code 352.051', body: 'Commissioners Court', filedWith: 'County Clerk' },
  other: { label: 'Other order', by: '', order: true, doc: true, authority: '', filedWith: 'County Clerk' },
};
/** The kinds the Declarations page drafts (the rest are recorded on the Situation Report). */
export const PAGE_KINDS = ['county', 'city', 'burnban', 'fireworks', 'other'];
export const kindOf = (d) => DECL_KINDS[d?.kind] || DECL_KINDS.other;
/**
 * Burn ban and fireworks orders follow the county's order flow, not a
 * judge's signature: prepared (usually by the County Fire Marshal), reviewed
 * by the county attorney, placed on the Commissioners Court agenda, adopted
 * by court order (the clock starts at adoption), then filed and published.
 */
export const COURT_ORDERS = ['burnban', 'fireworks'];
export const isCourtOrder = (d) => COURT_ORDERS.includes(d?.kind);
/** True when the county attorney's review of this order is recorded as approved. */
export const attorneyApproved = (d) => d?.attorneyReview?.result === 'approved' && !!d.attorneyReview.reviewedAt;
export const isLocal = (d) => !!DECL_KINDS[d?.kind]?.local;

export const HAZARDS = {
  wildfire: { label: 'Wildfire', decl: 'the threat of large wildfires', noun: 'wildfire' },
  flood: { label: 'Flood', decl: 'flooding', noun: 'flooding', cond: (P) => `heavy rainfall has caused or threatens to cause flooding of homes, roads and other property in ${P}` },
  winter: { label: 'Winter storm', decl: 'a severe winter storm', noun: 'a severe winter storm', cond: (P) => `a winter storm with ice, snow and extreme cold has caused or threatens to cause widespread damage and loss of essential services in ${P}` },
  tornado: { label: 'Tornado', decl: 'tornadoes and severe storms', noun: 'tornadoes and severe storms', cond: (P) => `tornadoes and severe storms have caused or threaten to cause widespread damage in ${P}` },
  hurricane: { label: 'Hurricane', decl: 'a hurricane or tropical storm', noun: 'a hurricane or tropical storm', cond: (P) => `a hurricane or tropical storm has caused or threatens to cause widespread damage from wind, rain, storm surge and flooding in ${P}` },
  hazmat: { label: 'Hazardous materials release', decl: 'a release of hazardous materials', noun: 'a release of hazardous materials', cond: (P) => `a release of hazardous materials has occurred or threatens to occur in ${P}, endangering the public` },
  drought: { label: 'Drought', decl: 'extreme drought and the risk of wildfires', noun: 'drought and wildfire', cond: (P) => `${P} has had little or no rainfall for an extended period of time, creating extreme drought conditions` },
  heat: { label: 'Extreme heat', decl: 'extreme heat', noun: 'extreme heat', cond: (P) => `extreme heat in ${P} threatens the health and safety of residents, in particular older adults, people who are ill and people without cooling` },
  other: { label: 'Other', decl: '[describe the hazard]', noun: '[the hazard]', cond: (P) => `[describe the hazard and its effects in ${P}]` },
};
/** Hazards whose declaration can carry the outdoor burning and fireworks clauses. */
export const FIRE_HAZARDS = ['wildfire', 'drought'];

// ── clocks ─────────────────────────────────────────────────────────────
const ms = (t) => (t ? Date.parse(t) : NaN);
const iso = (n) => new Date(n).toISOString();
const lastRenewal = (d) => [...(d.renewals || [])].filter(r => r && r.until).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0] || null;

/**
 * When a declaration or order ends. A local declaration lapses seven days
 * after it was signed unless the governing body continues it (to the date it
 * sets). A burn ban runs to the end date on the order, or 90 days from
 * adoption. Others run to `until` if one is set. An ended one ended then.
 */
export function declEnds(d) {
  if (!live(d) || d.endedAt) return d?.endedAt || null;
  const last = lastRenewal(d);
  if (DECL_KINDS[d.kind]?.local) {
    if (last) return last.until;
    return d.signedAt ? iso(ms(d.signedAt) + LOCAL_DAYS * D) : null;
  }
  if (d.kind === 'burnban') {
    if (last) return last.until;
    return d.until || (d.signedAt ? iso(ms(d.signedAt) + BURNBAN_DAYS * D) : null);
  }
  return d.until || null;
}
export const declActive = (d, now = Date.now()) => live(d) && !d.endedAt && !!d.signedAt && Date.parse(d.signedAt) <= now && (() => { const e = declEnds(d); return !e || Date.parse(e) > now; })();
/** Hours left on an active declaration with an end, or null. */
export function hoursLeft(d, now = Date.now()) { const e = declEnds(d); return declActive(d, now) && e ? Math.round((Date.parse(e) - now) / H) : null; }
/** A local declaration lapsing within `within` hours (the dashboard warning). */
export const expiring = (d, now = Date.now(), within = WARN_HOURS) => !!DECL_KINDS[d?.kind]?.local && declActive(d, now) && hoursLeft(d, now) != null && hoursLeft(d, now) <= within;

/** The default end of a burn ban adopted at `adopted` (ISO): 90 days later. */
export const banEnds = (adopted) => adopted ? iso(ms(adopted) + BURNBAN_DAYS * D) : null;
/** True when a 418.108 declaration carries the fireworks clause. */
export const fireworksOn = (d) => isLocal(d) && !!(d.clauses?.fireworks);
/** End of the 60-hour fireworks window: the governor's extension if granted, else signature + 60 h. */
export function fireworksEnds(d) {
  if (!fireworksOn(d) || !d.signedAt) return null;
  if (d.fireworksExtension?.grantedAt && d.fireworksExtension?.until) return d.fireworksExtension.until;
  return iso(ms(d.signedAt) + FIREWORKS_HOURS * H);
}

/** "3 days 4 hours", "5 hours 20 minutes", "40 minutes". */
export function leftText(msLeft) {
  if (!(msLeft > 0)) return 'none';
  const p = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const days = Math.floor(msLeft / D), h = Math.floor(msLeft % D / H), m = Math.floor(msLeft % H / 60000);
  if (days) return h ? `${p(days, 'day')} ${p(h, 'hour')}` : p(days, 'day');
  if (h) return m ? `${p(h, 'hour')} ${p(m, 'minute')}` : p(h, 'hour');
  return p(Math.max(1, m), 'minute');
}
/** A date and time for notes and log entries, in this device's time zone. */
export const fmt = (t) => { const n = ms(t); return isFinite(n) ? new Date(n).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
export const fmtDate = (t) => { const n = ms(t); return isFinite(n) ? new Date(n).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''; };

const lapseWord = (d) => isLocal(d) ? 'Lapsed' : 'Expired';
/**
 * The running clocks, each { key, label, ends, left, state, note }. State is
 * 'not-running' before signature, 'stopped' once ended, 'lapsed' after the
 * end, 'warn' within 24 hours of it, else 'running'.
 */
export function clocks(d, now = Date.now()) {
  const K = kindOf(d), out = [];
  const mk = (key, label, ends, note) => {
    let state = 'running';
    if (!d.signedAt) state = 'not-running'; else if (d.endedAt) state = 'stopped'; else if (ends && Date.parse(ends) <= now) state = 'lapsed'; else if (ends && Date.parse(ends) - now <= WARN_HOURS * H) state = 'warn';
    out.push({ key, label, ends, left: ends && d.signedAt && !d.endedAt ? Math.max(0, Date.parse(ends) - now) : null, state, note });
  };
  if (K.local) {
    const last = lastRenewal(d), e = declEnds({ ...d, endedAt: null });
    mk('seven', last ? 'Continued to' : 'Seven-day limit', e, d.signedAt ? (last ? `Continued with the consent of the ${last.body || K.body}${last.order ? ` (${last.order})` : ''}. Lapses ${fmt(e)} unless continued again.` : `Lapses ${fmt(e)} unless the ${K.body} consents to continue it (418.108(b)).`) : 'Starts when the declaration is signed.');
    if (fireworksOn(d)) { const f = fireworksEnds(d), ext = d.fireworksExtension?.grantedAt; mk('sixty', ext ? 'Fireworks, extended to' : 'Fireworks 60 hours', f, d.signedAt ? (ext ? `The governor extended the fireworks restriction to ${fmt(f)}.` : `The fireworks restriction beyond Local Government Code 352.051 ends ${fmt(f)} unless the governor extends it (418.108(i)).`) : 'Starts when the declaration is signed.'); }
  } else if (d.kind === 'burnban') {
    const e = declEnds({ ...d, endedAt: null });
    mk('ban', 'Burn ban', e, d.signedAt ? `Expires ${fmt(e)}, 90 days after adoption unless the order sets an earlier date (Local Government Code 352.081).` : 'Starts when the Commissioners Court adopts the order.');
  } else {
    const e = declEnds({ ...d, endedAt: null });
    mk('until', d.kind === 'fireworks' ? 'Fireworks order' : 'Runs to', e, !d.signedAt ? 'Starts when it is signed or adopted.' : e ? `Ends ${fmt(e)}.` : 'Runs until ended.');
  }
  return out;
}

// ── status ─────────────────────────────────────────────────────────────
export const STATUS = {
  draft: { label: 'Draft', color: '#8b9bb0' },
  sent: { label: 'Sent for signature', color: '#4cc9f0' },
  signed: { label: 'Signed, in effect', color: '#ffd166' },
  filed: { label: 'Filed', color: '#2ee6a6' },
  publicized: { label: 'Published, not filed', color: '#ffd166' },
  published: { label: 'Filed and published', color: '#2ee6a6' },
  continued: { label: 'Continued', color: '#2ee6a6' },
  lapsed: { label: 'Lapsed', color: '#ff3b5c' },
  ended: { label: 'Ended', color: '#6b7a8c' },
  // burn ban and fireworks orders before adoption
  prepared: { label: 'Prepared', color: '#8b9bb0' },
  review: { label: 'With the county attorney', color: '#4cc9f0' },
  returned: { label: 'Returned with changes', color: '#ff9f1c' },
  approved: { label: 'Approved by the county attorney', color: '#4cc9f0' },
  agenda: { label: 'On the court agenda', color: '#4cc9f0' },
};
/** Where an order stands before adoption. */
function orderStage(d) {
  const r = d.attorneyReview;
  if (r?.reviewedAt && r.result === 'approved') return d.agendaAt ? 'agenda' : 'approved';
  if (r?.reviewedAt && r.result === 'returned') return 'returned';
  if (r?.sentAt) return 'review';
  return d.preparedAt ? 'prepared' : 'draft';
}
/** Where a record stands: ended > lapsed > continued > published > filed > signed > sent > draft. */
export function declStatus(d, now = Date.now()) {
  if (!d) return 'draft';
  if (d.endedAt) return 'ended';
  if (d.signedAt) {
    const e = declEnds(d);
    if (e && Date.parse(e) <= now) return 'lapsed';
    if ((d.renewals || []).some(r => r?.until)) return 'continued';
    if (d.filedAt && d.publicizedAt) return 'published';
    if (d.filedAt) return 'filed';
    if (d.publicizedAt) return 'publicized';
    return 'signed';
  }
  if (isCourtOrder(d)) return orderStage(d);
  return d.sentAt ? 'sent' : 'draft';
}
export const statusLabel = (d, now = Date.now()) => { const s = declStatus(d, now); return s === 'lapsed' ? lapseWord(d) : s === 'signed' && kindOf(d).order ? 'Adopted, in effect' : s === 'ended' && isCourtOrder(d) ? 'Rescinded' : STATUS[s].label; };

/** One plain sentence on where a record stands and when it ends. */
export function statusText(d, now = Date.now()) {
  const s = declStatus(d, now), e = declEnds({ ...d, endedAt: null }), K = kindOf(d);
  if (s === 'ended') return `${isCourtOrder(d) ? 'Rescinded' : 'Ended'} ${fmt(d.endedAt)}.`;
  if (!d.signedAt) return `${isCourtOrder(d) ? STATUS[s].label : s === 'sent' ? 'Sent for signature' : 'Draft'}. Not ${K.order ? 'adopted' : 'signed'}, so no clock is running.`;
  if (s === 'lapsed') return `${lapseWord(d)} ${fmt(e)}.`;
  if (!e) return 'In effect until ended.';
  const left = Date.parse(e) - now;
  const tail = K.local ? ` unless the ${K.body} consents to continue it` : '';
  const fw = fireworksOn(d) && fireworksEnds(d) ? (Date.parse(fireworksEnds(d)) > now ? ` Fireworks restriction ends in ${leftText(Date.parse(fireworksEnds(d)) - now)} (${fmt(fireworksEnds(d))}).` : ` Fireworks restriction ended ${fmt(fireworksEnds(d))}.`) : '';
  return `In effect. ${left <= WARN_HOURS * H ? 'Warning: ' : ''}${isLocal(d) ? 'Lapses' : 'Expires'} in ${leftText(left)} (${fmt(e)})${tail}.${fw}`;
}

/** What is missing, as plain sentences (the old tool's gap list plus jurisdiction, review and termination). */
export function declGaps(d, { reviewed = true, now = Date.now() } = {}) {
  const g = [], K = kindOf(d);
  if (!d.jurisdiction) g.push(`No ${d.kind === 'city' ? 'city' : 'county'} named`);
  const order = isCourtOrder(d);
  if (order) { if (!attorneyApproved(d)) g.push(d.attorneyReview?.result === 'returned' ? 'Returned by the county attorney with changes' : 'County attorney approval not recorded on this order'); }
  else if (K.doc && !reviewed) g.push('Template not reviewed by the county attorney on this device');
  if (d.endedAt) {
    if (K.local) {
      if (!d.termination?.filedAt) g.push(`Termination order not yet filed with the ${K.filedWith} (418.108(c))`);
      if (!d.termination?.publicizedAt) g.push('Publicity for the termination order not yet recorded (418.108(c))');
    }
    return g;
  }
  if (order) {
    if (!d.signedAt) {
      if (!d.preparedAt) g.push('Preparation not recorded (who prepared it)');
      else if (!d.attorneyReview?.sentAt) g.push('Not yet sent to the county attorney');
      if (!d.agendaAt) g.push('Not yet on the Commissioners Court agenda');
      g.push('Not yet adopted by court order, so no clock is running');
    } else {
      if (!d.number) g.push('No court order or minute number recorded');
      if (!d.filedAt) g.push(`Not yet filed with the ${K.filedWith}`);
      if (!d.publicizedAt) g.push('Publicity not yet recorded');
    }
    if (d.kind === 'burnban' && d.until && d.signedAt && Date.parse(d.until) > Date.parse(banEnds(d.signedAt)) + 60000) g.push('End date is more than 90 days after adoption');
    return g;
  }
  if (!d.signer) g.push(`No signing official named`);
  if (!d.signedAt && !d.sentAt) g.push('Not yet sent for signature');
  if (!d.signedAt) g.push(`Not yet ${K.order ? 'adopted' : 'signed'}, so no clock is running`);
  else if (K.local) {
    if (!d.filedAt) g.push(`Not yet filed with the ${K.filedWith} (418.108(c))`);
    if (!d.publicizedAt) g.push('Publicity not yet recorded (418.108(c))');
    const e = declEnds(d);
    if (e && Date.parse(e) > now && Date.parse(e) - now <= WARN_HOURS * H) g.push(`Lapses within 24 hours (${fmt(e)}) unless the ${K.body} consents to continue it`);
  } else if (d.kind === 'burnban' && d.until && d.signedAt && Date.parse(d.until) > Date.parse(banEnds(d.signedAt)) + 60000) g.push('End date is more than 90 days after adoption');
  return g;
}

// ── new records ────────────────────────────────────────────────────────
/** A blank record of a kind. Exercise comes from the incident when there is one. */
export function newDeclaration({ kind = 'county', hazard = 'wildfire', jurisdiction = '', incident = null, exercise = false, by = '' } = {}) {
  const K = DECL_KINDS[kind] || DECL_KINDS.other, fire = FIRE_HAZARDS.includes(hazard);
  return {
    kind, hazard, incidentId: incident?.id || null, exercise: incident ? !!incident.exercise : !!exercise,
    jurisdiction, signer: '', signerTitle: kind === 'city' ? 'Mayor' : 'County Judge', signerEmail: '', basis: '', threat: 'imminent',
    clauses: { burning: K.local && fire, fireworks: kind === 'county' && fire, evacuation: false, ingress: false, plan418173: false },
    sentAt: null, sentTo: '', signedAt: null, signedBy: '', filedAt: null, filedBy: '', publicizedAt: null, publicizedBy: '', publicizedWhere: '',
    renewals: [], fireworksExtension: null, hearingAt: null, endedAt: null, endedBy: '', termination: null,
    number: '', programs: [], until: null, note: '', title: '', body: '', area: '', restriction: '', exceptions: '', period: '', items: '',
    preparedAt: null, preparedBy: '', preparedTitle: COURT_ORDERS.includes(kind) ? 'County Fire Marshal' : '',
    attorneyReview: null, reviewHistory: [], agendaAt: null,
    generated: null, by, legacy: null,
  };
}

// ── templates ──────────────────────────────────────────────────────────
export const TEMPLATE_VERSION = 1;
export const DRAFT_BANNER = 'DRAFT TEMPLATE: have the county attorney review before use';
/** The template a document comes from: kind, hazard and which document (declaration, renewal, termination). */
export function templateId(d, doc = 'declaration') {
  if (doc === 'renewal') return `renewal-${d.kind === 'city' ? 'city' : 'county'}`;
  if (doc === 'termination') return `termination-${d.kind === 'city' ? 'city' : isLocal(d) ? 'county' : 'order'}`;
  if (isLocal(d)) return `${d.kind}-${HAZARDS[d.hazard] ? d.hazard : 'other'}`;
  return DECL_KINDS[d.kind]?.order ? d.kind : 'other';
}
export const TEMPLATE_LABELS = (id) => {
  const [a, b] = id.split('-');
  if (a === 'renewal') return `Continuation order (${b})`;
  if (a === 'termination') return `Termination order (${b})`;
  if (a === 'county' || a === 'city') return `${a === 'city' ? 'City' : 'County'} declaration: ${HAZARDS[b]?.label || b}`;
  return DECL_KINDS[a]?.label || id;
};
/** The review recorded for a template on this device, if it is for the current version. */
export function reviewOf(reviews, id) { const r = reviews?.[id]; return r && r.name && r.date && (r.version ?? TEMPLATE_VERSION) === TEMPLATE_VERSION ? r : null; }

/** 1st, 2nd, 3rd, 4th... for the witness line. */
export function ordinal(n) { const t = n % 100; if (t >= 11 && t <= 13) return `${n}th`; return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); }
function dateParts(t) {
  const n = ms(t);
  if (!isFinite(n)) return { day: '______', month: '__________', year: '20____' };
  const x = new Date(n);
  return { day: ordinal(x.getDate()), month: x.toLocaleString('en-US', { month: 'long' }), year: String(x.getFullYear()) };
}
const B = (t) => ({ t, b: true }), R = (t) => ({ t, b: false });
const P = (runs, o = {}) => ({ runs: Array.isArray(runs) ? runs : [R(runs)], ...o });
const center = (t, size = 12) => ({ runs: [B(t)], align: 'center', size });
const gap = (n) => ({ gap: n });
/** "BE IT ALSO PROCLAIMED that ..." with the lead in bold, as the old tool printed it. */
const leadBold = (p) => { const i = p.indexOf(' that '); return P(i > 0 ? [B(p.slice(0, i)), R(p.slice(i))] : [R(p)]); };

/** Words that differ between a county and a city declaration (418.108(a) to (c)). */
function who(d) {
  const city = d.kind === 'city', C = d.jurisdiction || '____________';
  return city
    ? { C, city, place: `the City of ${C}`, Place: `City of ${C}`, area: 'city', official: 'mayor', Title: d.signerTitle || 'Mayor', body: 'city council', Body: 'City Council', clerk: 'City Secretary', caption: ['STATE OF TEXAS', `CITY OF ${C.toUpperCase()}`] }
    : { C, city, place: `${C} County`, Place: `${C} County`, area: 'county', official: 'county judge', Title: d.signerTitle || 'County Judge', body: 'commissioners court', Body: 'County Commissioners Court', clerk: 'County Clerk', caption: ['STATE OF TEXAS', `COUNTY OF ${C.toUpperCase()}`] };
}

/**
 * The 418.108 declaration. Wildfire in a county is the old tool's text
 * (Texas Association of Counties model) word for word; other hazards and the
 * city wording keep the same statutory sentences with hazard-specific
 * findings, and bracketed blanks where the attorney must decide.
 */
function declarationDoc(d) {
  const w = who(d), J = d.signer || '____________________', c = d.clauses || {};
  const hz = HAZARDS[d.hazard] || HAZARDS.other, fire = FIRE_HAZARDS.includes(d.hazard);
  const fw = !w.city && !!c.fireworks && fire, burn = !!c.burning && fire;
  const whereas = [];
  if (d.hazard === 'wildfire') {
    whereas.push(
      `${w.place} has not had rainfall for an extended period of time, creating hot and dry conditions${d.basis ? ` (${d.basis})` : ''}; and`,
      'the hot and dry conditions pose the threat of large, dangerous and fast moving wildfires; and',
      'such fires have the potential of endangering lives and damaging property on a large scale; and',
      `the Texas Government Code Chapter 418 gives the ${w.official} the power to declare a local disaster within the ${w.area} "if the threat of disaster is imminent"; and`,
      'the magnitude of the potential damage and the rapidity with which such a fire could escalate to major proportions constitute an imminent threat of disaster; and',
      'declaration of such disaster authorizes the imposition of controls on activities which tend to increase the likelihood of fires; and',
      'such controls, once implemented, have the potential of protecting lives and property by mitigating the threat of dangerous fires; and');
  } else {
    whereas.push(
      `${hz.cond(w.place)}${d.basis ? ` (${d.basis})` : ''}; and`,
      'these conditions have the potential of endangering lives and damaging property on a large scale; and',
      d.threat === 'occurred'
        ? `the Texas Government Code Chapter 418 gives the ${w.official} the power to declare a local disaster within the ${w.area} [county attorney: confirm the 418.108(a) wording for a disaster that has occurred]; and`
        : `the Texas Government Code Chapter 418 gives the ${w.official} the power to declare a local disaster within the ${w.area} "if the threat of disaster is imminent"; and`);
    if (burn || fw) whereas.push('declaration of such disaster authorizes the imposition of controls on activities which tend to increase the likelihood of fires; and');
  }
  if (fw) whereas.push(`a declaration issued under Section 418.108 of the Texas Government Code may include a prohibition or restriction on the sale or use of all fireworks within the ${w.area}; and`);
  whereas.push(`a local disaster declaration expires seven days after its issuance, unless the ${w.body} consents to its renewal or continuance${fw ? '; and' : '.'}`);
  if (fw) whereas.push(`to the extent that a declaration includes a restriction on fireworks, any part that exceeds the restrictions authorized by Local Government Code § 352.051 is only effective for 60 hours, unless the ${w.official} requests and the governor authorizes an extension of the broader fireworks restriction.`);

  const restrictions = [burn ? 'the practice of outdoor burning' : null, fw ? 'the sale and use of all fireworks' : null].filter(Boolean);
  const proclaimed = [
    `BE IT THEREFORE PROCLAIMED that I, ${J}, ${w.Title} of ${w.Place}, declare a local state of disaster based on ${hz.decl} in ${w.Place}, Texas.`,
    `BE IT ALSO PROCLAIMED that this state of disaster will continue until rescinded in accordance with the above cited statute, but in no instance will this declaration continue for more than seven days without being authorized by the ${w.Body}${fw ? ', or in the event the declaration pertains to fireworks, no more than 60 hours unless an extension of the restriction on fireworks has been received from the governor' : ''}.`,
    fire
      ? `BE IT ALSO PROCLAIMED that the purpose of this order is the mitigation of the hazard posed by wildfires by curtailing ${restrictions.length ? restrictions.join(', and ') : 'activities that increase the likelihood of fire'}, which purpose is to be taken into account in any enforcement action based upon this order.`
      : `BE IT ALSO PROCLAIMED that the purpose of this order is the protection of lives and property from ${hz.noun} [list any controls this order imposes], which purpose is to be taken into account in any enforcement action based upon this order.`];
  if (c.evacuation) proclaimed.push(`BE IT ALSO PROCLAIMED that, pursuant to Section 418.108(f) of the Texas Government Code, the ${w.Title} may order the evacuation of all or part of the population from a stricken or threatened area within the ${w.area} where necessary for the preservation of life or other disaster mitigation, response, or recovery.`);
  if (c.ingress) proclaimed.push(`BE IT ALSO PROCLAIMED that, pursuant to Section 418.108(g) of the Texas Government Code, the ${w.Title} may control ingress to and egress from the disaster area and control the movement of persons and the occupancy of premises within that area.`);
  proclaimed.push(c.plan418173
    ? `BE IT ALSO PROCLAIMED that a violation of this Disaster Declaration is punishable as a Class C misdemeanor by a fine not to exceed $500.00, or as authorized by Government Code §418.173 and adopted in the ${w.area}'s emergency management plan by a fine not to exceed $1,000.00 or confinement in jail for a term not to exceed 180 days, whichever is greater.`
    : 'BE IT ALSO PROCLAIMED that a violation of this Disaster Declaration is punishable as a Class C misdemeanor by a fine not to exceed $500.00.');
  proclaimed.push(`This declaration shall be promptly publicized and filed with the ${w.clerk}.`);

  const t = dateParts(d.signedAt);
  const title = d.hazard === 'wildfire' ? 'DISASTER DECLARATION RELATED TO RISK OF WILDFIRES' : `DISASTER DECLARATION RELATED TO ${hz.label.toUpperCase()}`;
  return {
    title,
    paras: [
      ...w.caption.map(x => center(x)), gap(10), center(title), gap(14),
      ...whereas.map(x => P([B('WHEREAS, '), R(x)])), gap(8),
      ...proclaimed.map(leadBold), gap(16),
      P(`IN WITNESS WHEREOF, I affix my signature this ${t.day} day of ${t.month}, ${t.year}.`), gap(34),
      P('______________________________________'),
      P(`${d.signer || w.Title}, ${w.Title}, ${w.Place}`), gap(18),
      P(`Filed with the ${w.city ? `City Secretary of the City of ${w.C}` : `Clerk of ${w.C} County`} on ${d.filedAt ? fmtDate(d.filedAt) : '__________________'}.`),
    ],
  };
}

function renewalDoc(d, r = lastRenewal(d) || {}) {
  const w = who(d), hz = HAZARDS[d.hazard] || HAZARDS.other, t = dateParts(r.consentAt || r.at);
  const title = 'ORDER CONSENTING TO THE CONTINUATION OF A LOCAL DISASTER DECLARATION';
  const body = w.city ? 'City Council of the City of ' + w.C : `Commissioners Court of ${w.C} County`;
  return {
    title,
    paras: [
      ...w.caption.map(x => center(x)), gap(10), center(title), gap(14),
      P([B('WHEREAS, '), R(`on ${d.signedAt ? fmtDate(d.signedAt) : '__________________'}, ${d.signer || '____________________'}, ${w.Title} of ${w.Place}, declared a local state of disaster based on ${hz.decl} in ${w.Place}${d.number ? ` (${d.number})` : ''}; and`)]),
      P([B('WHEREAS, '), R(`a local disaster declaration expires seven days after its issuance, unless the ${w.body} consents to its renewal or continuance; and`)]),
      P([B('WHEREAS, '), R(`the conditions that led to the declaration continue [describe the current conditions]${d.basis ? ` (${d.basis})` : ''};`)]), gap(8),
      leadBold(`NOW, THEREFORE, BE IT ORDERED that the ${body} consents to the continuation of the local state of disaster declared on ${d.signedAt ? fmtDate(d.signedAt) : '__________________'}, until ${r.until ? fmt(r.until) : '__________________'}, unless it is ended sooner [county attorney: confirm the wording and term].`),
      P(`This order shall be promptly publicized and filed with the ${w.clerk} [county attorney: confirm under 418.108(c)].`), gap(16),
      P(`ADOPTED by the ${body} on the ${t.day} day of ${t.month}, ${t.year}${r.order ? ` (${r.order})` : ''}.`), gap(30),
      P('______________________________________'), P(`${w.Title}, ${w.Place}`), gap(22),
      P('ATTEST: ______________________________'), P(`${w.clerk}, ${w.Place}`),
    ],
  };
}

function terminationDoc(d) {
  const w = who(d), K = kindOf(d), hz = HAZARDS[d.hazard] || HAZARDS.other, t = dateParts(d.termination?.signedAt || d.endedAt);
  if (!K.local) {
    const title = `ORDER ENDING ${K.label.toUpperCase()}`;
    return { title, paras: [...w.caption.map(x => center(x)), gap(10), center(title), gap(14),
      leadBold(`BE IT ORDERED that the ${K.label.toLowerCase()}${d.number ? ` ${d.number}` : ''} adopted on ${d.signedAt ? fmtDate(d.signedAt) : '__________________'} is ended, effective ${d.endedAt ? fmt(d.endedAt) : '__________________'} [county attorney: confirm wording].`), gap(16),
      P(`ADOPTED on the ${t.day} day of ${t.month}, ${t.year}.`), gap(30), P('______________________________________'), P(`${d.signerTitle || 'County Judge'}, ${w.Place}`)] };
  }
  const title = 'ORDER TERMINATING LOCAL DISASTER DECLARATION';
  return {
    title,
    paras: [
      ...w.caption.map(x => center(x)), gap(10), center(title), gap(14),
      P([B('WHEREAS, '), R(`on ${d.signedAt ? fmtDate(d.signedAt) : '__________________'}, ${d.signer || '____________________'}, ${w.Title} of ${w.Place}, declared a local state of disaster based on ${hz.decl} in ${w.Place}; and`)]),
      P([B('WHEREAS, '), R('the conditions that required the declaration no longer exist [describe]; and')]),
      P([B('WHEREAS, '), R(`Section 418.108(c) of the Texas Government Code requires an order terminating a local state of disaster to be given prompt and general publicity and filed promptly, the same as the declaration itself;`)]), gap(8),
      leadBold(`BE IT THEREFORE PROCLAIMED that I, ${d.termination?.signer || d.signer || '____________________'}, ${w.Title} of ${w.Place}, terminate the local state of disaster declared on ${d.signedAt ? fmtDate(d.signedAt) : '__________________'}, effective ${d.endedAt ? fmt(d.endedAt) : '__________________'}.`),
      P(`This order shall be promptly publicized and filed with the ${w.clerk}.`), gap(16),
      P(`IN WITNESS WHEREOF, I affix my signature this ${t.day} day of ${t.month}, ${t.year}.`), gap(34),
      P('______________________________________'), P(`${d.termination?.signer || d.signer || w.Title}, ${w.Title}, ${w.Place}`), gap(18),
      P(`Filed with the ${w.city ? `City Secretary of the City of ${w.C}` : `Clerk of ${w.C} County`} on ${d.termination?.filedAt ? fmtDate(d.termination.filedAt) : '__________________'}.`),
    ],
  };
}

/** Who prepared the order and the county attorney's review, as recorded (typed names). */
const preparedLines = (d) => [gap(18),
  P(`Prepared by: ${d.preparedBy || '____________________'}, ${d.preparedTitle || 'County Fire Marshal'}`),
  P(`Reviewed by the County Attorney: ${attorneyApproved(d) ? `${d.attorneyReview.reviewer || '____________________'}, approved ${fmtDate(d.attorneyReview.reviewedAt)}` : '____________________, date __________'}`)];
/** Signature block for a Commissioners Court order. */
const courtSign = (w) => [P('______________________________________'), P(`County Judge, ${w.Place}`), gap(18),
  ...[1, 2, 3, 4].flatMap(n => [P(`______________________________  Commissioner, Precinct ${n}`), gap(6)]), gap(12),
  P('ATTEST: ______________________________'), P(`County Clerk, ${w.Place}`)];

/** Exceptions every 352.081 order carries (Local Government Code 352.081(f)). */
export const BAN_EXCEPTIONS = [
  'outdoor burning activities related to public health and safety that are authorized by the Texas Commission on Environmental Quality for firefighter training',
  'public utility, natural gas pipeline, or mining operations',
  'planting or harvesting of agricultural crops',
  'burns conducted by a prescribed burn manager certified under Section 153.048, Natural Resources Code, and meeting the standards of Section 153.047, Natural Resources Code',
];
/** Local exceptions a court may add; each is the court's choice. */
export const LOCAL_EXCEPTIONS = {
  exGrills: 'cooking fires in enclosed grills or smokers with lids, away from dry grass',
  exWelding: 'welding and other hot work with a fire watch and water or an extinguisher on hand',
};
/** What is still always illegal to burn under the TCEQ outdoor burning rule (30 TAC Chapter 111). */
export const ALWAYS_ILLEGAL = ['tires', 'treated or painted lumber', 'plastics and rubber', 'household trash burned on open ground where trash collection is available', 'materials brought from another property', 'electrical insulation, tar and asphalt shingles'];
/** The latest an order may run: 90 days after adoption. */
export const banEndOk = (adopted, until) => !until || !adopted || Date.parse(until) <= Date.parse(banEnds(adopted)) + 60000;
/** Which 352.081 basis the order rests on: { c1, c2 }. (c)(1) unless switched off. */
export const banBasis = (d) => { const c = d?.clauses || {}; const c1 = c.bbC1 !== false, c2 = !!c.bbC2; return { c1: c1 || !c2, c2 }; };

/**
 * The burn ban order under Local Government Code 352.081: a template for the
 * county attorney's review, with [bracketed] blanks. The basis paragraphs
 * follow the choice of (c)(1) drought conditions and/or (c)(2) a public
 * safety hazard finding.
 */
/** The companion public notice for a burn ban order (the paragraph in the template). */
export function banNotice(d) {
  const doc = burnbanDoc(d), i = doc.paras.findIndex(p => p.runs && p.runs[0]?.t === 'PUBLIC NOTICE (companion text)');
  return i < 0 ? '' : doc.paras.slice(i + 1, i + 3).map(p => p.runs.map(r => r.t).join('')).join('\n\n');
}
function burnbanDoc(d) {
  const w0 = who(d), w = d.jurisdiction ? w0 : { ...w0, C: '[County]', place: '[County] County', Place: '[County] County' };
  const t = dateParts(d.signedAt), end = declEnds({ ...d, endedAt: null }), c = d.clauses || {}, basis = banBasis(d);
  const restricted = (d.restriction || '').trim();
  const title = restricted ? 'ORDER RESTRICTING OUTDOOR BURNING' : 'ORDER PROHIBITING OUTDOOR BURNING';
  const area = d.area || `the unincorporated area of ${w.C} County`;
  const grace = +d.graceDays > 0 ? Math.round(+d.graceDays) : 0;
  const local = [...Object.entries(LOCAL_EXCEPTIONS).filter(([k]) => c[k]).map(([, v]) => v), ...((d.exceptions || '').trim() ? [d.exceptions.trim()] : [])];
  const designee = { judge: 'the County Judge', marshal: 'the County Fire Marshal', both: 'the County Judge or the County Fire Marshal' }[d.bbDesignate] || '';
  const W = (txt) => P([B('WHEREAS, '), R(txt)]);
  const whereas = [W('Section 352.081 of the Texas Local Government Code authorizes the Commissioners Court of a county, by order, to prohibit or restrict outdoor burning in the unincorporated area of the county; and')];
  if (basis.c1) whereas.push(W(`under Section 352.081(c)(1), the Commissioners Court may act when drought conditions are determined to exist, as defined by the Texas A&M Forest Service using the Keetch-Byram Drought Index (KBDI); the average KBDI for ${w.C} County is ${(d.bbKbdi || '').trim() || '[average KBDI] as of [date]'}, and the Texas A&M Forest Service guideline treats an average KBDI of 575 or higher as drought conditions${d.basis ? ` (${d.basis})` : ''}; and`));
  if (basis.c2) whereas.push(W(`under Section 352.081(c)(2), the Commissioners Court finds that circumstances present in ${area} create a public safety hazard that would be exacerbated by outdoor burning, namely: ${(d.bbC2Facts || '').trim() || '[state the facts: wildfires in the last [number] days, Red Flag days, fire danger, dry vegetation]'}; and`));
  whereas.push(W('outdoor burning under these conditions presents a threat to life and property; and'));
  whereas.push(W('the Commissioners Court finds that this order is necessary to protect public health and safety [county attorney: confirm the findings];'));
  const effective = c.bbRenewal ? `upon expiration of the order adopted ${d.renewalOf ? fmtDate(d.renewalOf) : '[date of the current order]'}, as Local Government Code 352.081(d) allows`
    : grace ? `at 12:01 a.m. on the ${grace === 1 ? 'day' : `${ordinal(grace)} day`} after adoption, to allow [state the reason, such as finishing the burning of storm debris] [county attorney: confirm]`
      : `upon adoption${d.effectiveAt ? `, ${fmt(d.effectiveAt)}` : ''}`;
  return {
    title,
    paras: [
      center(title), P(`Court Order No. ${d.number || '__________'}`, { align: 'center' }), center(`IN THE COMMISSIONERS COURT OF ${w.C.toUpperCase()} COUNTY, TEXAS`), gap(14),
      ...whereas, gap(8),
      leadBold(`NOW, THEREFORE, BE IT ORDERED that outdoor burning is ${restricted ? `restricted in ${area} as follows: ${restricted}` : `prohibited in ${area}`}.`),
      leadBold(`BE IT FURTHER ORDERED that this order takes effect ${effective}, and expires on ${end ? fmt(end) : '[date, no later than the 90th day after adoption]'}, which is no later than the 90th day after adoption (Local Government Code 352.081(d)), unless it expires sooner as provided below.`),
      leadBold(`BE IT FURTHER ORDERED that this order expires early ${basis.c1 ? 'when the Texas A&M Forest Service determines that drought conditions no longer exist' : ''}${basis.c1 && basis.c2 ? ', or ' : ''}${basis.c2 ? `when the Commissioners Court${designee ? `, or ${designee}, who is designated by this order to make that determination,` : ''} determines that the circumstances that create the public safety hazard no longer exist` : ''} (Local Government Code 352.081(e)).`),
      leadBold(`BE IT FURTHER ORDERED that, as Local Government Code 352.081(f) provides, this order does not prohibit: ${BAN_EXCEPTIONS.map((x, i) => `(${i + 1}) ${x}`).join('; ')}.`),
      ...(local.length ? [leadBold(`BE IT FURTHER ORDERED that this order also does not apply to: ${local.join('; ')} [VERIFY each local exception with the county attorney].`)] : []),
      leadBold('BE IT FURTHER ORDERED that a violation of this order is a Class C misdemeanor (Local Government Code 352.081(h)), punishable by a fine not to exceed $500 (Penal Code 12.23), and that the county may seek injunctive relief to prevent a violation (Local Government Code 352.081(g)).'),
      P('A copy of this order shall be filed with the County Clerk and given public notice [county attorney: confirm].'), gap(16),
      P(`ADOPTED by the Commissioners Court of ${w.C} County on the ${t.day} day of ${t.month}, ${t.year}, by a vote of ____ to ____, ${d.number || 'Court Order No. __________'}.`), gap(28),
      ...courtSign(w), ...preparedLines(d), gap(18),
      center('PUBLIC NOTICE (companion text)', 11),
      P(`The ${w.C} County Commissioners Court ${restricted ? 'has restricted' : 'has prohibited'} outdoor burning in ${area}${end ? ` through ${fmtDate(end)}` : ''}, unless the order ends sooner. Violations are a Class C misdemeanor with a fine of up to $500. Report a fire by calling 911. [VERIFY with the county attorney]`),
      P(`Even without a burn ban, state rules make it illegal to burn: ${ALWAYS_ILLEGAL.join('; ')} [VERIFY against the TCEQ outdoor burning rule, 30 TAC Chapter 111].`),
      P('TEMPLATE FOR COUNTY ATTORNEY REVIEW. Blanks in [brackets] must be filled or removed before adoption.'),
    ],
  };
}

function fireworksDoc(d) {
  const w = who(d), t = dateParts(d.signedAt);
  const title = 'ORDER RESTRICTING THE SALE OR USE OF CERTAIN FIREWORKS';
  return {
    title,
    paras: [
      ...w.caption.map(x => center(x)), gap(10), center(title), gap(14),
      P([B('WHEREAS, '), R(`the Commissioners Court of ${w.C} County finds that drought conditions exist in ${w.C} County${d.basis ? ` (${d.basis})` : ''} [county attorney: confirm the drought test Local Government Code 352.051 requires]; and`)]),
      P([B('WHEREAS, '), R('Section 352.051 of the Texas Local Government Code authorizes the Commissioners Court to restrict or prohibit the sale or use of certain fireworks [county attorney: confirm wording and the fireworks covered]; and')]),
      P([B('WHEREAS, '), R(`this order covers the fireworks period ${(d.period || '').trim() || '[name the fireworks period and its dates]'} [VERIFY the period dates and the adoption deadline with the county attorney];`)]), gap(8),
      leadBold(`NOW, THEREFORE, BE IT ORDERED that the sale and use of ${(d.items || '').trim() || 'skyrockets with sticks and missiles with fins'} is prohibited in ${d.area || `[the unincorporated area of] ${w.C} County`} during the period stated above.`),
      leadBold('BE IT FURTHER ORDERED that a violation of this order is punishable as provided by law [county attorney: state the penalty under Local Government Code 352.051].'),
      leadBold(`BE IT FURTHER ORDERED that this order expires at the end of the fireworks period it covers${d.until ? `, ${fmt(d.until)}` : ''}, unless the Commissioners Court ends it sooner.`),
      P('A restriction broader than Local Government Code 352.051 needs a disaster declaration under Government Code 418.108 and lasts 60 hours unless the governor extends it (418.108(i)).'), gap(16),
      P(`ADOPTED by the Commissioners Court of ${w.C} County on the ${t.day} day of ${t.month}, ${t.year}${d.number ? `, ${d.number}` : ', Order No. __________'}.`), gap(28),
      ...courtSign(w), ...preparedLines(d),
    ],
  };
}

function otherDoc(d) {
  const w = who(d), t = dateParts(d.signedAt), title = (d.title || 'ORDER').toUpperCase();
  const body = String(d.body || '[Write the order here.]').split(/\n{2,}|\r?\n/).map(s => s.trim()).filter(Boolean);
  return {
    title,
    paras: [...w.caption.map(x => center(x)), gap(10), center(title), gap(14), ...body.map(x => P(x)), gap(16),
      P(`SIGNED this ${t.day} day of ${t.month}, ${t.year}.`), gap(30),
      P('______________________________________'), P(`${d.signer || '____________________'}, ${d.signerTitle || '____________'}, ${w.Place}`)],
  };
}

/**
 * The document for a record: { id, version, title, paras, exercise, reviewed, review }.
 * `doc` is 'declaration' (the record itself), 'renewal' or 'termination'.
 */
export function buildDoc(d, { doc = 'declaration', renewal = null, reviews = {} } = {}) {
  const id = templateId(d, doc);
  const x = doc === 'renewal' ? renewalDoc(d, renewal || undefined)
    : doc === 'termination' ? terminationDoc(d)
      : isLocal(d) ? declarationDoc(d)
        : d.kind === 'burnban' ? burnbanDoc(d)
          : d.kind === 'fireworks' ? fireworksDoc(d) : otherDoc(d);
  const review = isCourtOrder(d) && doc === 'declaration' ? (attorneyApproved(d) ? { name: d.attorneyReview.reviewer, date: d.attorneyReview.reviewedAt, typed: true } : null) : reviewOf(reviews, id);
  return { id, version: TEMPLATE_VERSION, ...x, exercise: !!d.exercise, reviewed: !!review, review };
}
const runsText = (p) => (p.runs || []).map(r => r.t).join('');
/** Plain text of a document (kept as the snapshot of what went to signature). */
export function docText(doc) {
  const out = [];
  if (doc.exercise) out.push('EXERCISE ONLY - NOT AN OFFICIAL DOCUMENT', '');
  if (!doc.reviewed) out.push('DRAFT, NOT REVIEWED', '');
  for (const p of doc.paras) out.push(p.gap ? '' : runsText(p));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** The document as HTML for the on-screen preview and print. */
export function docHtml(doc) {
  const body = doc.paras.map(p => p.gap ? `<div style="height:${p.gap}px"></div>` : `<p${p.align === 'center' ? ' class="c"' : ''}>${p.runs.map(r => r.b ? `<b>${escH(r.t)}</b>` : escH(r.t)).join('')}</p>`).join('');
  return `${doc.exercise ? '<div class="ldex">EXERCISE ONLY - NOT AN OFFICIAL DOCUMENT</div><div class="ldwm" aria-hidden="true">EXERCISE</div>' : ''}${doc.reviewed ? '' : '<div class="lddraft">DRAFT, NOT REVIEWED</div>'}${body}`;
}
/** Headers and watermark the PDF and print carry. */
export function docMarks(doc) {
  const headers = [];
  if (doc.exercise) headers.push({ text: 'EXERCISE ONLY - NOT AN OFFICIAL DOCUMENT', color: [0.8, 0.1, 0.1], size: 11 });
  if (!doc.reviewed) headers.push({ text: 'DRAFT, NOT REVIEWED', color: [0.75, 0.35, 0], size: 10 });
  return { headers, watermark: doc.exercise ? { text: 'EXERCISE', size: 110, color: [0.95, 0.75, 0.72] } : null };
}
/** The PDF for a record (a string of single-byte characters; see pdflib.pdfBytes). */
export function declPdf(d, opts = {}) {
  const doc = buildDoc(d, opts);
  return buildPdf({ paras: doc.paras, title: doc.title, ...docMarks(doc) });
}
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ymd = (t) => { const n = ms(t); const x = isFinite(n) ? new Date(n) : new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
/** File name: {EXERCISE-}{jurisdiction}-{kind}-{yyyy-mm-dd}.{ext} */
export function fileName(d, ext = 'pdf', doc = 'declaration') {
  return `${d.exercise ? 'EXERCISE-' : ''}${slug(d.jurisdiction) || 'jurisdiction'}-${d.kind}${doc !== 'declaration' ? `-${doc}` : ''}-${ymd(d.signedAt || d.createdAt)}.${ext}`;
}

// ── exports ────────────────────────────────────────────────────────────
/** Title for lists and log entries: "Kaufman County disaster declaration (wildfire)". */
export function declTitle(d) {
  const K = kindOf(d), J = d.jurisdiction;
  if (d.kind === 'county') return `${J ? `${J} County` : 'County'} disaster declaration (${(HAZARDS[d.hazard]?.label || 'hazard').toLowerCase()})`;
  if (d.kind === 'city') return `${J ? `City of ${J}` : 'City'} disaster declaration (${(HAZARDS[d.hazard]?.label || 'hazard').toLowerCase()})`;
  if (d.kind === 'other') return `${d.title || 'Other order'}${J ? `, ${J}` : ''}`;
  if (isCourtOrder(d)) return `${J ? `${J} County ${K.label.toLowerCase()}` : K.label}${d.number ? ` (${d.number})` : ''}`;
  return `${J ? `${J} ` : ''}${K.label}${d.number ? ` ${d.number}` : ''}`;
}
export const CSV_HEAD = ['Kind', 'Title', 'Hazard', 'Jurisdiction', 'Incident', 'Status', 'Signer', 'Signer title', 'Signed or adopted', 'Recorded by', 'Sent', 'Sent to', 'Filed', 'Filed by', 'Published', 'Published by', 'Where published', 'Ends', 'Fireworks ends', 'Continuations', 'Hearing', 'Ended', 'Ended by', 'Termination filed', 'Termination published', 'Number', 'Note', 'Template', 'Exercise', 'Source', 'Prepared by', 'Attorney review', 'Reviewed by', 'Reviewed', 'Court agenda', 'Id'];
/** One row per record (times in ISO, UTC). */
export function csvRows(decls, { incidents = {}, now = Date.now() } = {}) {
  const rows = [CSV_HEAD];
  for (const d of decls.filter(live)) rows.push([
    kindOf(d).label, declTitle(d), HAZARDS[d.hazard]?.label || '', d.jurisdiction || '', incidents[d.incidentId]?.name || '', statusLabel(d, now),
    d.signer || '', d.signerTitle || '', d.signedAt || '', d.signedBy || '', d.sentAt || '', d.sentTo || '', d.filedAt || '', d.filedBy || '', d.publicizedAt || '', d.publicizedBy || '', d.publicizedWhere || '',
    declEnds({ ...d, endedAt: null }) || '', fireworksEnds(d) || '', (d.renewals || []).map(r => `${r.until}${r.order ? ` (${r.order})` : ''}`).join('; '), d.hearingAt || '',
    d.endedAt || '', d.endedBy || '', d.termination?.filedAt || '', d.termination?.publicizedAt || '', d.number || '', d.note || '', d.template || templateId(d), d.exercise ? 'yes' : '', d.src || d.legacy?.source || '', d.preparedBy ? `${d.preparedBy}${d.preparedTitle ? `, ${d.preparedTitle}` : ''}` : '', d.attorneyReview?.result || (d.attorneyReview?.sentAt ? 'pending' : ''), d.attorneyReview?.reviewer || '', d.attorneyReview?.reviewedAt || '', d.agendaAt || '', d.id || '']);
  return rows;
}
export const toCsv = (rows) => rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';

/** iCalendar text of the deadlines (lapse, fireworks end, burn ban end, renewal hearing), alarms 12 h and 2 h before. */
export function icsFor(decls, { now = Date.now() } = {}) {
  const z = (t) => new Date(t).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const e = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EM Toolkit//Declarations//EN', 'CALSCALE:GREGORIAN'];
  const ev = (uid, at, title, desc) => out.push('BEGIN:VEVENT', `UID:${uid}@emtoolkit`, `DTSTAMP:${z(now)}`, `DTSTART:${z(at)}`, `DTEND:${z(Date.parse(at) + 1800000)}`, `SUMMARY:${e(title)}`, `DESCRIPTION:${e(desc)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT12H', 'ACTION:DISPLAY', `DESCRIPTION:${e(title)}`, 'END:VALARM', 'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${e(title)}`, 'END:VALARM', 'END:VEVENT');
  for (const d of decls.filter(live)) {
    const xp = d.exercise ? '[EXERCISE] ' : '', T = declTitle(d), K = kindOf(d);
    if (d.hearingAt && !d.endedAt) ev(`hearing-${d.id}`, d.hearingAt, `${xp}${K.body || 'Governing body'}: continuation of the ${T}`, `Meeting to consider consent to continue the ${T}. Without consent it lapses seven days after signature (Texas Government Code 418.108(b)).`);
    if (d.agendaAt && !d.signedAt && !d.endedAt) ev(`agenda-${d.id}`, d.agendaAt, `${xp}Commissioners Court agenda: adopt the ${T}`, 'The order takes effect, and its clock starts, when the court adopts it.');
    if (!d.signedAt || d.endedAt) continue;
    const end = declEnds(d);
    if (end) ev(`${K.local ? 'seven' : 'end'}-${d.id}`, end, `${xp}${T} ${K.local ? 'lapses' : 'expires'}`, K.local ? `Seven-day limit under Texas Government Code 418.108(b). It cannot continue beyond this without the consent of the ${K.body.toLowerCase()}.` : d.kind === 'burnban' ? 'Burn ban order ends (Texas Local Government Code 352.081, 90 days from adoption unless the order sets an earlier date).' : 'End date on the order.');
    if (fireworksOn(d)) ev(`sixty-${d.id}`, fireworksEnds(d), `${xp}${T}: fireworks restriction ends`, '60-hour limit under Texas Government Code 418.108(i) for restrictions exceeding Local Government Code 352.051. Requires a request to the governor to extend.');
  }
  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

/** Text for the incident log entry a step writes. */
export function logText(step, d, x = {}) {
  const T = declTitle(d), K = kindOf(d), ex = d.exercise ? 'EXERCISE: ' : '';
  const end = declEnds({ ...d, endedAt: null });
  const t = {
    created: `${T} drafted.`,
    sent: `${T} sent for signature${d.sentTo ? ` to ${d.sentTo}` : ''}.`,
    signed: isCourtOrder(d) ? `${T} adopted by the Commissioners Court${d.number ? ` (${d.number})` : ''} ${fmt(d.signedAt)}${d.signedBy ? `; recorded by ${d.signedBy}` : ''}.${end ? ` Ends ${fmt(end)}.` : ''}` : `${T} ${K.order ? 'adopted' : 'signed'}${d.signer ? ` by ${d.signer}${d.signerTitle ? `, ${d.signerTitle}` : ''} (name typed, not verified)` : ''} ${fmt(d.signedAt)}${d.signedBy ? `; recorded by ${d.signedBy}` : ''}.${end ? ` ${K.local ? `Lapses ${fmt(end)} unless the ${K.body} consents to continue it.` : `Ends ${fmt(end)}.`}` : ''}${fireworksOn(d) ? ` Fireworks restriction ends ${fmt(fireworksEnds(d))} unless the governor extends it.` : ''}`,
    prepared: `${T} prepared by ${d.preparedBy || 'someone (no name given)'}${d.preparedTitle ? `, ${d.preparedTitle}` : ''} (name typed, not verified).`,
    tosent: `${T} sent to the county attorney for review ${fmt(d.attorneyReview?.sentAt)}.`,
    approved: `${T} approved by the county attorney${d.attorneyReview?.reviewer ? ` (${d.attorneyReview.reviewer}, name typed, not verified)` : ''} ${fmt(d.attorneyReview?.reviewedAt)}${d.attorneyReview?.comments ? `: ${d.attorneyReview.comments}` : ''}.`,
    returned: `${T} returned with changes by the county attorney${d.attorneyReview?.reviewer ? ` (${d.attorneyReview.reviewer}, name typed, not verified)` : ''} ${fmt(d.attorneyReview?.reviewedAt)}${d.attorneyReview?.comments ? `: ${d.attorneyReview.comments}` : ''}.`,
    reopened: `${T} reopened for changes; the county attorney's approval no longer applies and it must be reviewed again.`,
    agenda: `${T} placed on the Commissioners Court agenda for ${fmt(d.agendaAt)}.`,
    unadopted: `${T}: adoption record undone${x.by ? ` by ${x.by}` : ''}. No clock is running.`,
    unsigned: `${T}: signature record undone${x.by ? ` by ${x.by}` : ''}. No clock is running.`,
    filed: `${T} filed with the ${K.filedWith || 'clerk'} ${fmt(d.filedAt)}${d.filedBy ? ` by ${d.filedBy}` : ''}.`,
    published: `${T} given publicity ${fmt(d.publicizedAt)}${d.publicizedWhere ? ` (${d.publicizedWhere})` : ''}${d.publicizedBy ? ` by ${d.publicizedBy}` : ''}.`,
    continued: `${T} continued with the consent of the ${x.body || K.body}${x.order ? ` (${x.order})` : ''} to ${fmt(x.until)}.`,
    hearing: `${T}: ${K.body} meeting on continuation set for ${fmt(d.hearingAt)}.`,
    fwrequested: `${T}: extension of the fireworks restriction requested from the governor${d.fireworksExtension?.requestedBy ? ` by ${d.fireworksExtension.requestedBy}` : ''}.`,
    fwgranted: `${T}: the governor extended the fireworks restriction to ${fmt(d.fireworksExtension?.until)}.`,
    ended: `${T} ${K.local ? 'terminated' : isCourtOrder(d) ? 'rescinded by the Commissioners Court' : 'ended'}, effective ${fmt(d.endedAt)}${d.endedBy ? `; recorded by ${d.endedBy}` : ''}.${K.local ? ' The termination order needs the same publicity and filing (418.108(c)).' : ''}`,
    tfiled: `Termination of the ${T} filed with the ${K.filedWith || 'clerk'} ${fmt(d.termination?.filedAt)}${d.termination?.filedBy ? ` by ${d.termination.filedBy}` : ''}.`,
    tpublished: `Termination of the ${T} given publicity ${fmt(d.termination?.publicizedAt)}${d.termination?.publicizedBy ? ` by ${d.termination.publicizedBy}` : ''}.`,
    deleted: `${T} draft removed.`,
  }[step] || `${T}: ${step}.`;
  return ex + t;
}
