// The home page and the tools index: roles and their start buttons, the
// hazard state (fresh, stale, missing), today's briefing line, recommended
// tasks (fire, red flag, incidents, role filter, done for today), pins, and
// the tool list search and A to Z order. All data is made up.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const H = await import('../js/homelib.js');
const T = await import('../js/toolindex.js');
const fs = await import('node:fs');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const root = new URL('../', import.meta.url);
const exists = (href) => fs.existsSync(new URL(href.split(/[?#]/)[0] || 'index.html', root));

// ── roles ───────────────────────────────────────────────────────────────
ok(H.ROLE_ORDER.length === 4 && H.DEFAULT_ROLE === 'em' && H.roleOf('nope') === 'em', 'four roles, emergency manager by default');
for (const k of H.ROLE_ORDER) {
  const r = H.ROLES[k];
  ok(r.start.length === 4 && r.start.every(s => s.newinc || exists(s.href)), `${r.label}: exactly 4 start buttons, every page exists`);
  ok(r.pins.length >= 6 && r.pins.length <= 8 && r.pins.every(id => T.tool(id)), `${r.label}: 6 to 8 default pins, all real tools`);
  ok(r.welcome.length === 3, `${r.label}: 3 welcome steps`);
}
ok(H.greeting(8) === 'Good morning' && H.greeting(13) === 'Good afternoon' && H.greeting(20) === 'Good evening', 'greeting by hour');

// ── hazards ─────────────────────────────────────────────────────────────
const NOW = Date.parse('2027-01-04T15:00:00Z');
ok(!H.hazardState(null, NOW).have && H.hazardState(null, NOW).stale, 'no saved hazards: not checked');
const hzOld = H.hazardState({ at: new Date(NOW - 4 * 3600000).toISOString(), items: [{ id: 'heat', label: 'Heat', level: 3, term: 'Heat Advisory' }] }, NOW);
ok(hzOld.have && hzOld.stale && hzOld.ageMin === 240, 'older than 3 hours: stale');
const hzLast = { at: new Date(NOW - 20 * 60000).toISOString(), area: 'Sample', items: [
  { id: 'fire', label: 'Fire weather', level: 4, term: 'Red Flag Warning', summary: 'Red Flag Warning until 8 PM' },
  { id: 'wind', label: 'Wind', level: 2, term: 'Wind Advisory', summary: '' },
  { id: 'flood', label: 'Flood', level: 0, term: 'None', summary: '' }] };
const hz = H.hazardState(hzLast, NOW);
ok(hz.have && !hz.stale && hz.up.length === 2 && hz.up[0].id === 'fire', 'fresh: items above normal, highest first');
ok(H.redFlag(hz, {}).on && !H.redFlag(hz, { wildland: { rfOverride: false } }).on, 'red flag from the saved item; a hand override wins');
ok(!H.redFlag(hzOld, {}).on, 'stale data never makes a red flag');

const today = '2027-01-04';
const fire = H.fireState({ settings: { wildland: { nfdrs: { i: 3, date: today } } }, today, hz });
ok(fire.set && fire.danger === 'Very High' && fire.redFlag && !!fire.category, 'fire danger and plan category from the Wildland Fire rules');
ok(!H.fireState({ settings: {}, today, hz: H.hazardState(null) }).set, 'no danger set today: not set');

// ── briefing line ───────────────────────────────────────────────────────
let h = H.headline({ hz, fire, incidents: [] });
ok(/^Red Flag Warning, Wind Advisory, Fire Danger Very High\.$/.test(h.text) && !h.needsCheck, 'headline from saved data');
h = H.headline({ hz: H.hazardState({ at: new Date(NOW).toISOString(), items: [] }, NOW), fire: { set: false }, incidents: [] });
ok(h.text === 'No hazards above normal in the next 24 hours.' && !h.needsCheck, 'checked and quiet: no hazards above normal');
h = H.headline({ hz: H.hazardState(null), fire: { set: false }, incidents: [] });
ok(h.text === 'Hazards not checked yet.' && h.needsCheck, 'nothing saved: says not checked, asks for an update');
h = H.headline({ hz: H.hazardState(null), fire: { set: false }, incidents: [{ id: 'a' }, { id: 'b', exercise: true }] });
ok(/1 incident open, 1 exercise incident open/.test(h.text), 'incidents counted, exercises apart');

// ── recommended tasks ───────────────────────────────────────────────────
const facts = (role, extra = {}) => ({ role, hz, fire, incidents: [], notIn: 2, banActive: false, ...extra });
let rec = H.recommend(facts('fm'));
ok(rec.some(t => t.k === 'wf-burnban' && /declarations\.html/.test(t.href)) && rec.some(t => t.k === 'wf-morning' && t.href === 'wfready.html'), 'red flag and high fire: burn ban and wildland morning for the fire marshal');
ok(rec.every(t => t.why && t.href), 'every task says why and links to a tool');
ok(rec.some(t => t.k === 'wf-checkins' && /2 departments not in yet/.test(t.why)), 'check-ins say how many are not in');
ok(!H.recommend(facts('fm', { banActive: true })).some(t => t.k === 'wf-burnban'), 'a ban in effect: no burn ban task');
ok(!H.recommend(facts('admin')).some(t => t.k === 'wf-burnban'), 'filtered by role');
ok(!H.recommend(facts('fm'), ['wf-burnban']).some(t => t.k === 'wf-burnban'), 'done today: hidden');
const quiet = H.recommend({ role: 'em', hz: H.hazardState(null), fire: { set: false }, incidents: [], notIn: null });
ok(quiet.length === 0, 'nothing saved: no hazard tasks');
rec = H.recommend(facts('em', { incidents: [{ id: 'i1', name: 'Grass fire', type: 'Wildland fire', parOverdue: 1, rrPending: 2, sitrepDue: { n: 1 } }] }));
ok(rec[0].incident && rec[0].k === 'inc-board:i1' && rec.some(t => t.k === 'inc-rr:i1') && rec.some(t => /Operational Period 1/.test(t.title)), 'open incident tasks come first');
const st = H.markDone(H.markDone(null, today, 'a'), today, 'b');
ok(H.doneToday(st, today).join() === 'a,b' && H.doneToday(st, '2027-01-05').length === 0, 'done is for today only');
ok(H.pinsFor(null, 'fm').length === H.ROLES.fm.pins.length && H.pinsFor(['x'], 'fm').join() === 'x', 'pins: role defaults until saved');
ok(H.togglePin(['a'], 'b').join() === 'a,b' && H.togglePin(['a', 'b'], 'a').join() === 'b', 'pin toggle');

// ── tools index ─────────────────────────────────────────────────────────
ok(T.AREAS.map(a => a.label).join('|') === 'Today|Incidents|Prepare|Resources|Public and partners|Admin', 'six areas');
ok(T.TOOLS.every(t => T.AREAS.some(a => a.k === t.area) && t.title && t.short), 'every tool has an area, title and short line');
ok(new Set(T.TOOLS.map(t => t.id)).size === T.TOOLS.length, 'tool ids are unique');
ok(T.TOOLS.filter(t => !T.isPlanned(t)).every(t => exists(t.href)), 'every live tool links to a page that exists');
ok(['eocview', 'incidents'].every(id => T.tool(id)?.area === 'incidents') && T.tool('eocview').href === './?view=eoc', 'Incidents area has the EOC view and the Incident Log');
ok(T.search('staging')[0]?.id === 'staging', 'search "staging" finds Staging first');
ok(T.search('burn').some(t => t.id === 'declarations'), 'search "burn" finds declarations (keywords)');
ok(T.search('zzzq').length === 0, 'no match: empty');
const az = T.az().map(t => t.title.toLowerCase());
ok(az.every((t, i) => i === 0 || az[i - 1].localeCompare(t) <= 0), 'A to Z order');

const src = ['js/homelib.js', 'js/toolindex.js', 'js/toolsui.js', 'js/hub.js', 'js/tools.js', 'index.html', 'tools.html', 'css/tools.css'].map(f => fs.readFileSync(new URL(f, root), 'utf8')).join('');
ok(!/\u2014/.test(src), 'no em dashes');

// fire danger is one more hazard, only at High or above
{
  const low = { set: true, danger: 'Moderate', dangerIdx: 1 }, high = { set: true, danger: 'High', dangerIdx: 2, category: 'Elevated Readiness' };
  ok(H.fireHazard(low, {}) === null && H.fireHazard({ set: false }, {}) === null, 'Low and Moderate are not listed as hazards');
  const f = H.fireHazard(high, { wildland: { nfdrs: { setBy: 'auto', lo: 1, i: 2 } } });
  ok(f && f.term === 'Moderate - High' && f.level === 2 && /Elevated Readiness/.test(f.summary), 'High lists, with the county range');
  const hz = { have: true, stale: false, up: [{ id: 'wind', label: 'Wind', level: 3, term: 'Wind Advisory' }] };
  const up = H.hazardsUp(hz, { set: true, danger: 'Extreme', dangerIdx: 4 }, {});
  ok(up.map(x => x.id).join() === 'firedanger,wind', 'folded in and sorted highest first');
  ok(H.hazardsUp({ have: false, stale: true, up: [] }, high, {}).length === 1, 'fire danger shows even before the hazard feeds answer');
  ok(!/Fire Danger/.test(H.headline({ hz, fire: low, incidents: [] }).text), 'headline leaves out Moderate fire danger');
}

// today and the next 72 hours are kept apart
{
  const at = '2027-01-01T15:00:00Z';
  const z = H.hazardState({ at, items: [{ id: 'severe', label: 'Severe thunderstorms', level: 0, term: '' }], ahead: [{ id: 'severe', label: 'Severe thunderstorms', level: 1, term: 'Day 3 Marginal Risk (1 of 5)' }] }, Date.parse(at) + 60000);
  ok(!z.up.length, 'a Day 3 risk is not listed as today');
  ok(z.later.length === 1 && /^Sunday: Marginal Risk/.test(z.later[0].term), 'it is listed under the next 72 hours by weekday: ' + z.later[0]?.term);
  ok(H.dayName('Day 2 Slight Risk (2 of 5)', at) === 'Tomorrow: Slight Risk (2 of 5)', 'Day 2 reads Tomorrow');
}

console.log(fail ? `\n${fail} FAILED` : '\nAll home tests passed');
process.exit(fail ? 1 : 0);
