// Situation Report (ESF 5): the rules behind the page, free of the DOM so they
// can be tested. Significant events (key log entries approved for the
// situation report), FEMA Community Lifelines with status and the toolkit's
// own indicators for each, the compiled situation report for an Operational
// Period from each ESF's status report, disaster declarations (local, the
// Governor's and federal) with the local seven-day limit, the TDEM-147 list
// of local emergency management officials, and a Disaster Summary Outline
// worksheet to copy into TDEM's DSO.
//
// VERIFY: the seven-day limit on a local declaration is Texas Government Code
// 418.108(b) (county judge) and 418.108(a) (mayor); confirm renewals with the
// county attorney. The DSO and TDEM-147 field names here are a worksheet, not
// TDEM's forms: enter them in TDEM's own systems.

const live = (r) => r && !r.deletedAt;
const H = 3600000, D = 24 * H;

// ── significant events ─────────────────────────────────────────────────
export const SIG_STATUS = {
  pending: { label: 'Awaiting approval', color: '#ffd166' },
  approved: { label: 'Approved', color: '#2ee6a6' },
  returned: { label: 'Returned', color: '#ff9f1c' },
};
/** Key log entries are proposed significant events; approved ones go in the situation report. */
export const sigOf = (log = []) => log.filter(x => live(x) && x.key && !x.struck).map(x => ({ ...x, sig: x.sigStatus || 'pending' }));
export const sigPending = (log = []) => sigOf(log).filter(x => x.sig === 'pending');
export const sigApproved = (log = [], { from = 0, to = Infinity } = {}) => sigOf(log).filter(x => x.sig === 'approved' && Date.parse(x.at) >= from && Date.parse(x.at) < to).sort((a, b) => a.at.localeCompare(b.at));

// ── community lifelines ────────────────────────────────────────────────
/** FEMA Community Lifelines, with the dashboard items that bear on each. */
export const LIFELINES = {
  safety: { label: 'Safety and Security', icon: '🛡', parts: 'Law enforcement, fire, search and rescue, government service, community safety', kinds: ['evac', 'firegap', 'mutualaid', 'sarreq', 'sarpar', 'pscurfew', 'pspoint', 'psshort', 'pssec', 'unsafe'] },
  food: { label: 'Food, Hydration, Shelter', icon: '🥫', parts: 'Food, hydration, shelter, agriculture', kinds: ['bizess', 'bizsupply', 'agsite', 'agcall'] },
  health: { label: 'Health and Medical', icon: '⚕', parts: 'Medical care, public health, patient movement, medical supply chain, fatality management', kinds: ['hospdiv', 'mci', 'medfac'] },
  energy: { label: 'Energy', icon: '⚡', parts: 'Power grid, fuel', kinds: ['engrid', 'enout', 'enfac', 'engen', 'engas'] },
  comms: { label: 'Communications', icon: '📡', parts: 'Infrastructure, responder communications, alerts and warnings, 911 and dispatch, finance', kinds: ['comms', 'internet'] },
  transport: { label: 'Transportation', icon: '🛣', parts: 'Highway and roadway, mass transit, railway, aviation, maritime', kinds: ['closure', 'rides', 'debris'] },
  hazmat: { label: 'Hazardous Materials', icon: '☣', parts: 'Facilities, hazardous debris, pollutants, contaminants', kinds: ['hzleak', 'hzread', 'hzentry', 'hznotify'] },
  water: { label: 'Water Systems', icon: '🚰', parts: 'Potable water infrastructure, wastewater management', kinds: ['boil'] },
};
export const LL_STATUS = {
  unknown: { label: 'Not assessed', color: '#6b7a8c', rank: 0 },
  stable: { label: 'Stable', color: '#2ee6a6', rank: 1 },
  stabilizing: { label: 'Stabilizing', color: '#ffd166', rank: 2 },
  unstable: { label: 'Unstable', color: '#ff3b5c', rank: 3 },
};
const WATER_RE = /^(Drinking water|Wastewater)/;
/** Which lifeline a dashboard item bears on. Lifeline outages split by sector. */
export function lifelineOf(item) {
  if (item.kind === 'bizlife') return WATER_RE.test(item.title) ? 'water' : 'comms';
  for (const [k, L] of Object.entries(LIFELINES)) if (L.kinds.includes(item.kind)) return k;
  return null;
}
/**
 * Indicators for each lifeline from the dashboard items, and a suggested
 * status: anything at level 3 or more suggests Unstable, level 2 Stabilizing,
 * nothing Stable. Only a suggestion: a person sets the status.
 */
export function indicators(items = []) {
  const out = Object.fromEntries(Object.keys(LIFELINES).map(k => [k, { items: [], level: 0 }]));
  for (const it of items) { const k = lifelineOf(it); if (!k) continue; out[k].items.push(it); out[k].level = Math.max(out[k].level, it.level || 0); }
  for (const v of Object.values(out)) { v.items.sort((a, b) => b.level - a.level); v.suggest = v.level >= 3 ? 'unstable' : v.level === 2 ? 'stabilizing' : 'stable'; }
  return out;
}
/** The latest status set for each lifeline, from a list of status records. */
export function lifelinesNow(recs = []) {
  const out = {};
  for (const r of recs.filter(live)) if (!out[r.key] || r.at > out[r.key].at) out[r.key] = r;
  return out;
}

// ── declarations ───────────────────────────────────────────────────────
export const DECL_KINDS = {
  county: { label: 'County disaster declaration', by: 'County Judge', local: true },
  city: { label: 'City disaster declaration', by: 'Mayor', local: true },
  governor: { label: "Governor's disaster proclamation", by: 'Governor' },
  emergency: { label: 'Federal emergency declaration (EM)', by: 'President' },
  major: { label: 'Major disaster declaration (DR)', by: 'President' },
  sba: { label: 'SBA administrative declaration', by: 'SBA' },
};
export const LOCAL_DAYS = 7;
/**
 * When a declaration ends: a local one lapses seven days after it was signed
 * or last renewed unless the governing body continues it (to the date it
 * sets); others run until ended.
 */
export function declEnds(d) {
  if (!live(d) || d.endedAt) return d?.endedAt || null;
  if (!DECL_KINDS[d.kind]?.local) return d.until || null;
  const last = [...(d.renewals || [])].sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0];
  if (last?.until) return last.until;
  return d.signedAt ? new Date(Date.parse(d.signedAt) + LOCAL_DAYS * D).toISOString() : null;
}
export const declActive = (d, now = Date.now()) => live(d) && !d.endedAt && !!d.signedAt && Date.parse(d.signedAt) <= now && (() => { const e = declEnds(d); return !e || Date.parse(e) > now; })();
/** Hours left on an active local declaration, or null. */
export function hoursLeft(d, now = Date.now()) { const e = declEnds(d); return declActive(d, now) && e ? Math.round((Date.parse(e) - now) / H) : null; }
/** A local declaration lapsing within `within` hours. */
export const expiring = (d, now = Date.now(), within = 24) => !!DECL_KINDS[d?.kind]?.local && declActive(d, now) && hoursLeft(d, now) != null && hoursLeft(d, now) <= within;

// ── TDEM-147: key local emergency management officials ────────────────
export const ROLES_147 = {
  director: 'Emergency Management Director (County Judge or Mayor)',
  coordinator: 'Emergency Management Coordinator',
  deputy: 'Deputy Emergency Management Coordinator',
  pio: 'Public Information Officer',
  other: 'Other key official',
};

// ── Disaster Summary Outline worksheet ─────────────────────────────────
const n0 = (x) => Math.max(0, +x || 0);
/**
 * The figures TDEM asks for first, from the toolkit's records. Field reports
 * count only when not false or duplicate; structures by the damage level
 * given. This is a worksheet: confirm each number before it goes to TDEM.
 */
export function dsoFigures({ reports = [], pwsites = [], biz = [], closures = [], outage = null, areas = [], sarreqs = [] } = {}) {
  const R = reports.filter(r => live(r) && r.status !== 'false' && r.status !== 'duplicate');
  const homes = { affected: 0, minor: 0, major: 0, destroyed: 0 };
  for (const r of R) if (r.damage && homes[r.damage] != null) homes[r.damage] += Math.max(1, n0(r.structures) || 1);
  const pa = { total: 0, by: {} };
  for (const s of pwsites.filter(live)) { pa.total += n0(s.estimate); pa.by[s.cat] = (pa.by[s.cat] || 0) + n0(s.estimate); }
  const B = biz.filter(live);
  return {
    injured: R.reduce((t, r) => t + n0(r.injured), 0),
    fatalities: R.reduce((t, r) => t + n0(r.fatalities), 0),
    trapped: R.reduce((t, r) => t + n0(r.trapped), 0),
    rescues: sarreqs.filter(live).length,
    homes, homesTotal: Object.values(homes).reduce((a, b) => a + b, 0),
    pa,
    bizDamaged: B.filter(b => ['minor', 'major', 'destroyed'].includes(b.damage)).length,
    bizClosed: B.filter(b => b.status === 'closed').length,
    roadsClosed: closures.filter(c => live(c) && c.status === 'closed').length,
    customersOut: outage?.out || 0,
    evacuations: areas.filter(a => live(a) && a.status === 'ordered' && a.action === 'evacuate').map(a => a.name),
  };
}
const N = (x) => Number(Math.round(x || 0)).toLocaleString('en-US');
export function dsoText(f, { incident, county = '', decls = [], now = Date.now() } = {}) {
  const L = [];
  L.push(`Disaster Summary Outline worksheet${county ? `, ${county}` : ''}${incident ? `: ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}. Prepared ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Confirm each figure, then enter it in TDEM's DSO.`);
  if (incident?.startedAt) L.push(`Incident began: ${new Date(incident.startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}${incident.type ? ` (${incident.type})` : ''}.`);
  const ld = decls.filter(d => DECL_KINDS[d.kind]?.local && live(d));
  L.push(`Local disaster declaration: ${ld.length ? ld.map(d => `${DECL_KINDS[d.kind].label.toLowerCase()} signed ${d.signedAt ? new Date(d.signedAt).toLocaleDateString('en-US') : 'date not entered'}${declActive(d, now) ? ', in effect' : ', not in effect'}`).join('; ') : 'none'}.`);
  L.push(`People: ${N(f.fatalities)} fatalities, ${N(f.injured)} injured, ${N(f.trapped)} reported trapped, ${N(f.rescues)} rescue requests.`);
  L.push(`Homes: ${N(f.homes.destroyed)} destroyed, ${N(f.homes.major)} major, ${N(f.homes.minor)} minor, ${N(f.homes.affected)} affected (${N(f.homesTotal)} total, from field reports).`);
  L.push(`Businesses: ${N(f.bizDamaged)} damaged, ${N(f.bizClosed)} closed.`);
  L.push(`Public infrastructure: estimated $${N(f.pa.total)}${Object.keys(f.pa.by).length ? ` (${Object.entries(f.pa.by).sort().map(([k, v]) => `Category ${k} $${N(v)}`).join(', ')})` : ''}.`);
  L.push(`Roads closed: ${N(f.roadsClosed)}. Customers without power: ${N(f.customersOut)}.`);
  if (f.evacuations.length) L.push(`Evacuations ordered: ${f.evacuations.join(', ')}.`);
  return L.join('\n');
}

// ── compiled situation report ──────────────────────────────────────────
/** Fields of the Operational Period shared with the Incident Log's plan and the ICS forms that read them. */
export const SIT_FIELDS = [
  { k: 'location', l: 'Area or location', forms: 'ICS 209 block 25' }, { k: 'size', l: 'Area involved', forms: 'ICS 209 block 7' },
  { k: 'evacuated', l: 'Evacuated', n: true, forms: 'ICS 209 block 31' }, { k: 'sheltered', l: 'In temporary shelters', n: true, forms: 'ICS 209 block 31' },
  { k: 'sip', l: 'Sheltering in place', n: true, forms: 'ICS 209 block 31' }, { k: 'missing', l: 'Missing', n: true, forms: 'ICS 209 block 31' },
  { k: 'threatened', l: 'Structures threatened (72 hours)', n: true, forms: 'ICS 209 block 30' },
  { k: 'lifeSafety', l: 'Life, safety and health remarks', long: true, forms: 'ICS 209 block 33' },
  { k: 'weather', l: 'Weather', long: true, forms: 'ICS 202 and 209 block 35' }, { k: 'projected', l: 'Expected next Operational Period', long: true, forms: 'ICS 209 block 36' },
];
/** Numbers the status boards suggest for the situation fields: people in shelters from the Shelters board. */
export function boardSuggests(boards = [], rows = []) {
  const sh = boards.filter(b => live(b) && (b.tplSrc === 'board:shelters' || (b.cols || []).some(c => c.k === 'occ')));
  if (!sh.length) return {};
  const ids = new Set(sh.map(b => b.id)), R = rows.filter(r => live(r) && ids.has(r.boardId));
  return { sheltered: { v: R.reduce((t, r) => t + (+r.cells?.occ || 0), 0), from: sh.map(b => b.name).join(', ') } };
}
/** The latest status report from each ESF in a window: { esf: logEntry }. */
export function esfReports(log = [], { from = 0, to = Infinity } = {}) {
  const out = {};
  for (const x of log.filter(x => live(x) && x.kind === 'report' && x.esf && !x.struck)) {
    const t = Date.parse(x.at); if (t < from || t >= to) continue;
    if (!out[x.esf] || x.at > out[x.esf].at) out[x.esf] = x;
  }
  return out;
}
export const SR_STATUS = {
  draft: { label: 'Draft', color: '#a3b1c2' },
  approved: { label: 'Approved', color: '#4cc9f0' },
  issued: { label: 'Issued', color: '#2ee6a6' },
};
const dt = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/**
 * The situation report in plain words. `esfs` is [{ n, name }] in order;
 * ESFs with no report this period are listed as not reported.
 */
export function sitrepText({ incident, period = null, n = null, eoc = '', summary = '', decls = [], sig = [], lifelines = {}, reports = {}, esfs = [], requests = null, now = Date.now() }) {
  const L = [];
  L.push(`SITUATION REPORT${n ? ` #${n}` : ''}${incident ? `: ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}`);
  if (period) L.push(`Operational Period ${period.n}: ${dt(period.start)} to ${dt(period.end)}`);
  L.push(`Prepared ${dt(now)}${eoc ? `. EOC: ${eoc}` : ''}.`);
  const act = decls.filter(d => declActive(d, now));
  L.push(`Declarations: ${act.length ? act.map(d => `${DECL_KINDS[d.kind].label}${d.number ? ` ${d.number}` : ''}${DECL_KINDS[d.kind].local && declEnds(d) ? ` (through ${dt(declEnds(d))})` : ''}`).join('; ') : 'none in effect'}.`);
  if (summary.trim()) { L.push(''); L.push('SITUATION'); L.push(summary.trim()); }
  const P = period || {}, ppl = [['evacuated', 'evacuated'], ['sheltered', 'in temporary shelters'], ['sip', 'sheltering in place'], ['missing', 'missing'], ['threatened', 'structures threatened (72 hours)']].filter(([k]) => P[k] !== '' && P[k] != null).map(([k, l]) => `${Number(P[k]).toLocaleString('en-US')} ${l}`);
  if (P.location || P.size) L.push(`${P.location ? `Area: ${P.location}` : ''}${P.location && P.size ? '. ' : ''}${P.size ? `Size: ${P.size}` : ''}.`);
  if (ppl.length) L.push(`People: ${ppl.join(', ')}.`);
  if (P.lifeSafety) L.push(`Life safety: ${P.lifeSafety}`);
  if (P.weather) { L.push(''); L.push('WEATHER'); L.push(P.weather); }
  if (P.projected) { L.push(''); L.push('OUTLOOK FOR THE NEXT OPERATIONAL PERIOD'); L.push(P.projected); }
  L.push(''); L.push('COMMUNITY LIFELINES');
  for (const [k, Ld] of Object.entries(LIFELINES)) { const r = lifelines[k]; L.push(`${Ld.label}: ${(LL_STATUS[r?.status] || LL_STATUS.unknown).label}${r?.note ? `. ${r.note}` : ''}`); }
  L.push(''); L.push('SIGNIFICANT EVENTS');
  if (sig.length) for (const s of sig) L.push(`${dt(s.at)}: ${s.text}`); else L.push('None approved this period.');
  if (requests) { L.push(''); L.push('RESOURCE REQUESTS'); L.push(`${requests.open} open${requests.urgent ? ` (${requests.urgent} urgent)` : ''}; ${requests.star} with the state as STARs${requests.starOpen ? `, ${requests.starOpen} still open` : ''}.`); }
  L.push(''); L.push('EMERGENCY SUPPORT FUNCTIONS');
  for (const e of esfs) { const r = reports[e.n]; L.push(''); L.push(`ESF ${e.n} ${e.name}${r ? ` (${r.from || 'unknown'}, ${dt(r.at)})` : ''}`); L.push(r ? r.text.replace(/^[^\n]*\(ESF \d+\)[^\n]*\n/, '').trim() || r.text : 'No report this period.'); }
  return L.join('\n');
}
