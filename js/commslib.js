// Communications (ESF 2): the rules behind the page, kept free of the DOM so
// they can be tested. Systems and their status, the PACE plan for each link
// the EOC must keep open, radios and phones handed out, and the status text.

export const KINDS = {
  radio: { label: 'Public safety radio', icon: '📻', hint: 'County or city trunked / P25 system, fire and police dispatch channels' },
  state: { label: 'State or regional radio', icon: '🗼', hint: 'Regional P25 system, state interoperability channels, DPS' },
  e911: { label: '911 / PSAP', icon: '🚨', hint: 'Call taking, ALI/ANI, CAD, text to 911, reroute to the backup PSAP' },
  landline: { label: 'Landline phones', icon: '📞', hint: 'EOC and government phone lines, PBX, VoIP' },
  cell: { label: 'Cellular', icon: '📱', hint: 'One row per carrier, and per area if service differs' },
  internet: { label: 'Internet and data', icon: '🌐', hint: 'EOC internet, county network, broadband in the community' },
  alert: { label: 'Public alerting', icon: '📢', hint: 'IPAWS (WEA, EAS), outdoor sirens, mass notification, NOAA Weather Radio' },
  amateur: { label: 'Amateur radio', icon: '🎙️', hint: 'ARES / RACES nets, Winlink' },
  power: { label: 'Power to sites', icon: '🔌', hint: 'Commercial power and generators at the EOC, 911 center, towers and radio sites' },
  satellite: { label: 'Satellite', icon: '🛰️', hint: 'Satellite phones, satellite internet terminals' },
  other: { label: 'Other', icon: '•', hint: '' },
};
export const STATUS = {
  up: { label: 'Up', color: '#2ee6a6' },
  degraded: { label: 'Degraded', color: '#ffd166' },
  down: { label: 'Down', color: '#ff3b5c' },
  unknown: { label: 'Not checked', color: '#6b7a8c' },
};
/** The systems most EOCs check first. Status starts as not checked. */
export const STARTER = [
  { kind: 'radio', name: 'County radio system' },
  { kind: 'state', name: 'State and regional interoperability' },
  { kind: 'e911', name: '911 call taking (PSAP)' },
  { kind: 'landline', name: 'EOC phones' },
  { kind: 'internet', name: 'EOC internet and network' },
  { kind: 'cell', name: 'Cellular', provider: 'AT&T' },
  { kind: 'cell', name: 'Cellular', provider: 'Verizon' },
  { kind: 'cell', name: 'Cellular', provider: 'T-Mobile' },
  { kind: 'alert', name: 'IPAWS (WEA and EAS)' },
  { kind: 'alert', name: 'Outdoor warning sirens' },
  { kind: 'amateur', name: 'Amateur radio (ARES / RACES)' },
  { kind: 'satellite', name: 'Satellite phones' },
  { kind: 'power', name: 'Power at radio sites and the EOC', provider: 'Oncor', link: 'https://stormcenter.oncor.com/' },
];
/** The links the EOC must keep open, each with a Primary, Alternate, Contingency and Emergency way. */
export const LINKS = [
  { k: 'field', t: 'EOC and the field (incident command, units)', eg: ['County radio, EOC talkgroup', 'VTAC11 / regional interop', 'Cell phone', 'Runner'] },
  { k: 'shelter', t: 'EOC and shelters', eg: ['Cell phone', 'Shelter radio', 'ARES operator at the shelter', 'Runner'] },
  { k: 'hospital', t: 'EOC and hospitals', eg: ['Hospital radio / EMResource', 'Landline', 'ARES operator at the hospital', 'Satellite phone'] },
  { k: 'state', t: 'EOC and the DDC / State Operations Center', eg: ['Landline and WebEOC', 'Cell phone', 'Satellite phone', 'Amateur HF / Winlink'] },
  { k: 'public', t: 'EOC and the public', eg: ['WEA and EAS (IPAWS)', 'Mass notification and social media', 'Sirens and local media', 'Door to door with loudspeakers'] },
];
export const PACE = [['p', 'Primary'], ['a', 'Alternate'], ['c', 'Contingency'], ['e', 'Emergency']];
export const GEAR_KINDS = ['Portable radio', 'Mobile radio', 'Satellite phone', 'Cell phone', 'Hotspot', 'Radio cache', 'Batteries or charger', 'Other'];

export const STALE_MIN = 60;
const lc = (s) => String(s || '').trim().toLowerCase();
export const sysName = (s) => s ? `${s.name || KINDS[s.kind]?.label || 'System'}${s.provider ? ` (${s.provider})` : ''}${s.area ? `, ${s.area}` : ''}` : '';
/** Minutes since the system was last checked, or Infinity if never. */
export const ageMin = (s, now = Date.now()) => s?.checkedAt ? (now - Date.parse(s.checkedAt)) / 60000 : Infinity;
export const isStale = (s, now = Date.now()) => s.status === 'unknown' || ageMin(s, now) > STALE_MIN;

/** Counts for the tally. */
export function tally(systems, gear = [], now = Date.now()) {
  const live = systems.filter(s => !s.deletedAt && !s.retired);
  const c = { up: 0, degraded: 0, down: 0, unknown: 0 };
  for (const s of live) c[s.status in c ? s.status : 'unknown']++;
  return { ...c, total: live.length, stale: live.filter(s => s.status !== 'unknown' && ageMin(s, now) > STALE_MIN).length, gearOut: gear.filter(g => !g.deletedAt && !g.returnedAt).length };
}

/** Which systems a PACE entry depends on, from the words in it. Returns the ones that are down or degraded. */
export function paceTrouble(text, systems) {
  const t = lc(text); if (!t) return [];
  const live = systems.filter(s => !s.deletedAt && !s.retired);
  const KW = { cell: 'cell', satellite: 'satellite', internet: 'internet', landline: 'landline', e911: '911', amateur: 'ares' };
  const hit = (w) => w && w.length > 2 && t.includes(w);
  // A provider, or a name no other system shares, picks out one system. A shared
  // name or the kind word ("cell") counts only when no system of that kind is named.
  const shared = (s) => live.some(o => o !== s && lc(o.name) === lc(s.name));
  const named = new Set(live.filter(s => hit(lc(s.provider)) || (!shared(s) && hit(lc(s.name)))));
  const kinds = new Set([...named].map(s => s.kind));
  const generic = (s) => !kinds.has(s.kind) && (hit(lc(s.name)) || hit(KW[s.kind]));
  return live.filter(s => (s.status === 'down' || s.status === 'degraded') && (named.has(s) || generic(s)));
}
/** For one link: the first of P, A, C, E whose systems are not down, and what is wrong above it. */
export function paceNow(row, systems) {
  const out = { use: null, skipped: [] };
  for (const [k, label] of PACE) {
    const v = row?.[k]; if (!v) continue;
    const bad = paceTrouble(v, systems);
    if (bad.some(s => s.status === 'down')) { out.skipped.push({ k, label, text: v, bad }); continue; }
    out.use = { k, label, text: v, degraded: bad }; break;
  }
  return out;
}

const hm = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
/** Plain-words communications status for the EOC briefing. */
export function statusText({ incident, systems, pace = [], gear = [], now = Date.now() }) {
  const live = systems.filter(s => !s.deletedAt && !s.retired);
  const by = (st) => live.filter(s => s.status === st);
  const line = (s) => `- ${sysName(s)}: ${STATUS[s.status].label.toLowerCase()}${s.status !== 'up' && s.status !== 'unknown' && s.since ? ` since ${hm(s.since)}` : ''}${s.note ? `. ${s.note}` : ''}${s.ticket ? `. Ticket ${s.ticket}` : ''}${s.etr ? `. Restoration expected ${hm(s.etr)}` : s.status === 'down' ? '. No restoration time yet' : ''}.`;
  const L = [`COMMUNICATIONS STATUS (ESF 2)${incident?.name ? `: ${incident.name}` : ''}`, `As of ${hm(new Date(now).toISOString())}`, ''];
  if (!live.length) L.push('No systems are being tracked yet.');
  const down = by('down'), deg = by('degraded'), up = by('up'), unk = by('unknown');
  if (down.length) L.push('DOWN', ...down.map(line), '');
  if (deg.length) L.push('DEGRADED', ...deg.map(line), '');
  if (up.length) L.push(`WORKING: ${up.map(sysName).join('; ')}.`, '');
  if (unk.length) L.push(`NOT YET CHECKED: ${unk.map(sysName).join('; ')}.`, '');
  const stale = up.concat(deg, down).filter(s => ageMin(s, now) > STALE_MIN);
  if (stale.length) L.push(`Not checked in the last hour: ${stale.map(sysName).join('; ')}.`, '');
  const shifted = LINKS.map(l => ({ l, row: pace.find(r => r.link === l.k) })).filter(x => x.row).map(x => ({ ...x, now: paceNow(x.row, live) })).filter(x => x.now.skipped.length);
  if (shifted.length) {
    L.push('USE INSTEAD');
    for (const x of shifted) L.push(`- ${x.l.t}: ${x.now.use ? `use ${x.now.use.label.toLowerCase()}, ${x.now.use.text}` : 'every planned way is down; find another'} (${x.now.skipped.map(s => `${s.label.toLowerCase()} ${s.text} is down`).join('; ')}).`);
    L.push('');
  }
  const out = gear.filter(g => !g.deletedAt && !g.returnedAt);
  if (out.length) L.push(`Equipment out: ${out.length} item${out.length === 1 ? '' : 's'} (${[...new Set(out.map(g => g.kind))].join(', ')}).`);
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
