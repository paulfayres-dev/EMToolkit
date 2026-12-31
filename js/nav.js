// The header's tool menu, grouped by where you are: the Office (day-to-day
// prevention, protection and preparedness work), the current incident and
// its ICS tools, then the EOC, Joint Information Center and MAC Group only
// while each is active for that incident, then every tool. Pure: the shell
// passes in the module list, the incident and its activations.

/** Office: the routine work, with or without an incident. */
export const OFFICE = ['home', 'tools', 'daily', 'plans', 'risk', 'hira', 'declarations', 'briefings', 'aar', 'readiness', 'equipment', 'inventory', 'volunteers', 'structures', 'agencies', 'partner', 'hazards', 'sa', 'plume', 'wildfire', 'wfready', 'wildland', 'tasks', 'messages', 'activity'];
/** Incident command (ICS) tools for the incident, the Incident page first. */
export const INCIDENT = ['incident', 'ops', 'field', 'planning', 'resources', 'staging', 'boards', 'evac', 'roads', 'costs', 'intake'];
/** EOC tools, with the ESF pages. `policy` (Policy Room) only when the Policy Group is convened. */
export const EOC = ['eocview', 'sitrep', 'declarations', 'boards', 'control', 'resources', 'staging', 'policy', 'comms', 'transport', 'publicworks', 'fire', 'health', 'sar', 'hazmat', 'ag', 'energy', 'safety', 'business'];
export const JIC = ['jic', 'briefings', 'affairs', 'intake'];
export const MAC = ['policy', 'declarations', 'partner', 'agencies', 'resources'];

/** Entries that are not modules of their own. */
export const EXTRA = [
  { id: 'eocview', label: 'EOC view by position', href: 'index.html?view=eoc', icon: '🏛', incident: true },
];

/** Link to a tool, carrying the incident when the tool takes one. */
export function linkOf(m, incident) {
  if (!m.incident || !incident) return m.href;
  const [p, h] = m.href.split('#'), sep = p.includes('?') ? '&' : '?';
  return `${p}${sep}incident=${encodeURIComponent(incident.id)}${h ? `#${h}` : ''}`;
}

/**
 * The menu's groups: [{ id, label, items: [{ id, label, icon, href }], collapsed, ex }].
 * `incident` is the current open incident or null; `activations` its active ones.
 */
export function menuGroups({ incident = null, activations = [], modules = [] } = {}) {
  const all = [...modules, ...EXTRA.filter(e => !modules.some(m => m.id === e.id))];
  const byId = new Map(all.map(m => [m.id, m]));
  const inc = incident && incident.status !== 'closed' ? incident : null;
  const on = (k) => activations.some(a => a.kind === k && !a.deactivatedAt && (!inc || a.incidentId === inc.id));
  const pick = (ids, skip = []) => ids.filter(id => byId.has(id) && !skip.includes(id)).map(id => { const m = byId.get(id); return { id, label: id === 'home' ? 'Office home' : m.label, icon: m.icon, href: linkOf(m, inc) }; });
  const out = [{ id: 'office', label: 'Office', items: pick(OFFICE) }];
  if (inc) {
    out.push({ id: 'incident', label: `Incident: ${inc.name || 'Untitled'}`, ex: !!inc.exercise, items: pick(INCIDENT) });
    if (on('eoc')) out.push({ id: 'eoc', label: 'EOC', items: pick(EOC, on('policy') ? [] : ['policy']) });
    else if (on('policy')) out.push({ id: 'policy', label: 'Policy Group', items: pick(['policy']) });
    if (on('jic')) out.push({ id: 'jic', label: 'Joint Information Center', items: pick(JIC) });
    if (on('mac')) out.push({ id: 'mac', label: 'MAC Group', items: pick(MAC) });
  }
  const rest = all.filter(m => m.id !== 'eocview' || inc).map(m => m.id);
  out.push({ id: 'all', label: 'All tools', collapsed: true, items: pick(rest) });
  return out;
}

/** Every item matching the search, each once, best first (label starts with the words, then contains them). */
export function searchItems(groups, query) {
  const qs = String(query || '').trim().toLowerCase();
  if (!qs) return [];
  const words = qs.split(/\s+/), seen = new Set(), hits = [];
  for (const g of groups) for (const it of g.items) {
    if (seen.has(it.id)) continue;
    const l = it.label.toLowerCase();
    if (!words.every(w => l.includes(w))) continue;
    seen.add(it.id);
    hits.push({ ...it, score: l.startsWith(qs) ? 0 : l.split(/[^a-z0-9]+/).some(w => w.startsWith(words[0])) ? 1 : 2 });
  }
  return hits.sort((a, b) => a.score - b.score);
}
