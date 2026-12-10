// Settings: your profile and preferences (this person), agency settings
// (shared by the whole agency once accounts exist), data and backup.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, profile } from './shell.js';
import { agency, saveAgency } from './agency.js';
import { ALL_POSITIONS } from './icsforms.js';
import { phoneInput, readPhone } from './phone.js';
import { BUILT_IN, SOURCES, VERIFY_NOTE, listToText, textToItems } from './typing.js';
import { mountAreaPicker } from './areapick.js';
import { specLabel, myChoice, setMyChoice, agencyArea } from './watcharea.js';
import { saSettings, LEVELS, LEVEL_ORDER, levelText } from './eocstatus.js';
import { TX_COUNTIES, US_STATES, NWS_OFFICES, datalist, knownAgencies } from './lists.js';

mountShell({ module: 'settings' });
const $ = (s) => document.querySelector(s);
const body = $('#stBody');
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4000); }
function flash() { const s = $('.saved'); if (!s) return; s.classList.add('on'); clearTimeout(flash.h); flash.h = setTimeout(() => s.classList.remove('on'), 1200); }
const field = (id, label, v, extra = '') => `<label>${label}<input id="${id}" value="${esc(v ?? '')}" ${extra}></label>`;

const SECTIONS = {
  profile() {
    const p = profile();
    return `<h1>Profile <span class="scope">You</span><span class="saved">Saved</span></h1>
    <p class="lead">Who you are on incidents. Your name goes on the logs you write and on the "Prepared by" line of the ICS forms. There is no sign-in yet, so this profile lives on this device only.</p>
    <div class="stcard">
      <div class="row two">${field('pf_name', 'Name', p.name, 'placeholder="First Last" autocomplete="name"')}${field('pf_title', 'Usual ICS position or title', p.title, 'list="posList" placeholder="e.g. Emergency Management Coordinator"')}</div>
      <datalist id="posList">${ALL_POSITIONS.map(x => `<option>${x}</option>`).join('')}</datalist>
      <div class="row two">${field('pf_agency', 'Agency', p.agency, 'list="agList"')}${datalist('agList', knownAgencies())}${field('pf_callSign', 'Radio call sign', p.callSign, 'placeholder="KD5ABC"')}</div>
      <div class="row two"><label>Phone${phoneInput('pf_phone', p.phone)}</label>${field('pf_email', 'Email', p.email, 'type="email" autocomplete="email"')}</div>
    </div>`;
  },
  preferences() {
    let u = 'imperial'; try { u = localStorage.getItem('plumescope:units') || 'imperial'; } catch { /* ignore */ }
    const s = store.settings();
    return `<h1>Preferences <span class="scope">You</span><span class="saved">Saved</span></h1>
    <p class="lead">How the toolkit looks and behaves for you.</p>
    <div class="stcard"><h2>Units</h2>
      <div class="row two"><label>Distances, speeds and temperatures<select id="pr_units"><option value="imperial"${u === 'imperial' ? ' selected' : ''}>US (miles, feet, mph, °F)</option><option value="metric"${u === 'metric' ? ' selected' : ''}>Metric (km, m, m/s, °C)</option></select></label></div></div>
    <div class="stcard"><h2>My map area</h2>
      <p class="hint">The area Hazard Awareness and Situational Awareness watch on this device: the agency default, this device's location, or a city, county or state of your own.</p>
      <p>Now: <b id="myAreaNow">${esc(myChoice() === 'agency' ? `Agency default (${specLabel(agencyArea())})` : myChoice() === 'device' ? `My location (${+s.myRadius || 10} mi)` : specLabel(myChoice()))}</b></p><div id="myArea"></div></div>
    <div class="stcard"><h2>Incident Log</h2>
      <label class="chk" style="margin-top:6px"><input type="checkbox" id="pr_meFromProfile"${s.meFromProfile !== false ? ' checked' : ''}> Start the log as me (my profile name in "You are"). Turn off on a shared EOC computer so each person picks their name.</label></div>`;
  },
  agency() {
    const a = agency();
    return `<h1>Agency settings <span class="scope agency">Agency-wide</span><span class="saved">Saved</span></h1>
    <p class="lead">Settings for the whole agency: who issues public warnings, the home jurisdiction new incidents start with, and the Operational Period rhythm. Once accounts exist these are shared by everyone in your agency and changed by an administrator. For now they are saved on this device.</p>
    <div class="stcard"><h2>Agency</h2>
      <div class="row two">${field('ag_name', 'Agency name', a.name, 'placeholder="Kaufman County Office of Emergency Management"')}${field('ag_short', 'Short name', a.short, 'placeholder="Kaufman County OEM"')}</div>
      <div class="row two">${field('ag_url', 'Public website', a.url, 'placeholder="https://..."')}<label>Public information phone${phoneInput('ag_phone', a.phone)}</label></div>
      <div class="row two">${field('ag_sender', 'CAP / IPAWS sender ID', a.sender, 'placeholder="from your IPAWS COG"')}</div>
      <p class="hint">Used on public warning messages and CAP alerts.</p></div>
    <div class="stcard"><h2>Home jurisdiction</h2>
      <div class="row three">${field('ag_city', 'City', a.city)}${field('ag_county', 'County', a.county, 'list="txCounties"')}${field('ag_state', 'State', a.state, 'maxlength="2" list="usStates"')}</div>
      <div class="row three">${field('ag_nwsOffice', 'NWS office', a.nwsOffice, 'maxlength="4" placeholder="FWD" list="nwsList"')}</div>
      ${datalist('txCounties', TX_COUNTIES)}${datalist('usStates', US_STATES)}${datalist('nwsList', NWS_OFFICES)}
      <p class="hint">New incidents start with these filled in. The NWS office goes on storm-report exports.</p></div>
    <div class="stcard"><h2>Operational Periods</h2>
      <div class="row three"><label>Length (hours)<input id="ag_opHours" type="number" min="1" max="72" value="${esc(a.opHours)}"></label>${field('ag_opShift', 'Shift change (optional)', a.opShift, 'placeholder="07:00"')}</div>
      <p class="hint">With a shift change of 07:00 and 12-hour periods, the first period of a new incident runs to the next 07:00 or 19:00, then 12 hours at a time.</p>
      <div class="row three"><label>Steady-state period (hours)<input id="ag_saHours" type="number" min="1" max="72" value="${esc(saSettings(a).normalHours)}"></label>${field('ag_saStart', 'Daily start time', saSettings(a).start, 'placeholder="07:00"')}</div>
      <p class="hint">Situational awareness looks across one Operational Period. At Level IV Normal Conditions that is this length (24 hours unless changed) from the daily start time. At Level III Increased Readiness it follows the active incident's Operational Period if there is one, else this length. At Levels II and I it follows the active incident's Operational Period, or the length above.</p></div>
    <div class="stcard"><h2>EOC readiness levels</h2>
      <p class="hint">The EOC status uses the Texas State Operations Center levels, IV (normal) to I (highest), so the county and the state speak the same words. Write what each level means in your emergency management plan: who reports, hours, and what changes. It shows beside each level when the EOC Director sets the status. Leave a box empty to use the starting wording shown.</p>
      ${LEVEL_ORDER.map(k => `<label>${esc(levelText(k))}<textarea id="sm_${k}" rows="2" placeholder="${esc(LEVELS[k].means)}">${esc(a.socMeans?.[k] || '')}</textarea></label>`).join('')}
      <p class="hint">The starting wording for Levels IV to II follows older Texas SOC briefing material; TDEM's current plan has no public definitions. Level I has none to quote. Confirm all four against your plan.</p></div>
    <div class="stcard"><h2>Watch area</h2>
      <p class="hint">The jurisdiction that Hazard Awareness and Situational Awareness watch for everyone, unless a person picks their own (Preferences). Anything touching any part of it is flagged: warnings that touch the city limits or county, and county-wide alerts for the counties it sits in.</p>
      <p>Now: <b id="agAreaNow">${esc(specLabel(agencyArea()))}</b></p><div id="agArea"></div></div>`;
  },
  typing() {
    const t = agency().typing || {}, hidden = new Set(t.hidden || []), custom = t.custom || [];
    return `<h1>Typing checklists <span class="scope agency">Agency-wide</span><span class="saved">Saved</span></h1>
    <p class="lead">Lists offered at check-in to confirm a unit meets the type it was ordered as. The check is optional. Turn off lists you never use, and add your own for anything else (ambulances, crews, equipment).</p>
    <div class="stcard"><h2>Built-in lists</h2><p class="hint">${esc(VERIFY_NOTE)}</p>
      ${Object.keys(SOURCES).filter(k => k !== 'agency').map(src => `<h3 class="tyh">${esc(SOURCES[src].label)}</h3><p class="hint">${esc(SOURCES[src].long)}</p>
        <div class="tyall">${BUILT_IN.filter(l => l.src === src).map(l => `<label class="chk"><input type="checkbox" data-tyshow="${l.id}"${hidden.has(l.id) ? '' : ' checked'}> ${esc(l.label)} <span class="muted">(${l.items.length} items)</span></label>`).join('')}</div>`).join('')}</div>
    <div class="stcard"><h2>Your agency's lists</h2>
      <p class="hint">One item per line. A line like <code>Tank >= 500</code> or <code>Personnel at least 4</code> asks for a number (tank, pump, 2½" hose, 1½" hose, 1" hose, personnel, hand tools); any other line is a yes or no item. "Fits" lists words in the unit's kind that suggest this list, e.g. <code>ambulance|medic</code>.</p>
      <div id="tyCustom">${custom.map((l, i) => tyRow(l, i)).join('') || '<p class="muted">None yet.</p>'}</div>
      <div class="row two"><label>Start from<select id="tyFrom"><option value="">A blank list</option>${BUILT_IN.map(l => `<option value="${l.id}">${esc(l.label)} (${esc(SOURCES[l.src].label)})</option>`).join('')}</select></label><div class="row btns" style="align-self:end"><button id="tyAdd">+ Add a list</button></div></div>
    </div>`;
  },
  data() {
    const n = (c) => store.list(c).length;
    let fac = 0; try { fac = JSON.parse(localStorage.getItem('plumescope:facilities') || '[]').length; } catch { /* ignore */ }
    let wf = 0; for (let i = 0; i < localStorage.length; i++) if (/^(wfms|anchorpoint)\./.test(localStorage.key(i))) wf++;
    const kb = store.usage() / 1024;
    return `<h1>Data and backup <span class="scope agency">Agency-wide</span></h1>
    <p class="lead">${esc(store.STORAGE_NOTE)}</p>
    <div class="stcard"><h2>On this device</h2>
      <dl class="kv"><dt>Incidents</dt><dd>${n('incidents')} (${store.list('incidents', i => i.exercise).length} exercises)</dd><dt>Field reports</dt><dd>${n('reports')}</dd><dt>Log entries</dt><dd>${n('log')}</dd>
      <dt>Messages</dt><dd>${n('messages')}</dd><dt>Day-to-day activity</dt><dd>${store.list('log', x => !x.incidentId).length}</dd><dt>Check-ins</dt><dd>${n('roster')}</dd><dt>Assignments</dt><dd>${n('assignments')}</dd><dt>Activations</dt><dd>${n('activations')} (EOC, Policy Group, JIC, MAC)</dd><dt>Facilities</dt><dd>${fac}</dd><dt>Wildland Fire items</dt><dd>${wf} saved groups</dd>
      <dt>Space used</dt><dd>${kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`} of about 5 MB</dd></dl></div>
    <div class="stcard"><h2>Backup</h2>
      <p class="hint" style="margin-top:0">One file with every incident, report, log entry, check-in, assignment, facility, scenario and Wildland Fire record. Restoring merges: for each record the most recently edited copy is kept.</p>
      <div class="row btns" style="justify-content:flex-start"><button id="dl" style="flex:none">Download backup</button><label class="filebtn">Restore backup<input type="file" id="rs" accept=".json"></label></div></div>
    <div class="stcard"><h2>Wildland Fire data from the old address</h2>
      <p class="hint" style="margin-top:0">Wildland Fire now runs inside the toolkit. Anything saved at anchorpoint-fire.vercel.app stays there: open it there, use its "Export a backup file", then import that file inside Wildland Fire here.</p></div>
    <div class="stcard"><h2>Erase</h2>
      <p class="hint" style="margin-top:0">Removes all toolkit data from this browser. Download a backup first.</p>
      <button class="danger" id="erase">Erase everything on this device…</button></div>`;
  },
  accounts() {
    return `<h1>Accounts and sharing <span class="scope">Planned</span></h1>
    <p class="lead">Not built yet. Nothing here signs you in or controls access, and nothing leaves this browser.</p>
    <div class="stcard"><ul class="roadmap">
      <li><b>Agency accounts and sign-in.</b> Each agency's data kept separate in a hosted database (Supabase).</li>
      <li><b>Users and roles.</b> Agency administrators add people and set what they can change; agency settings move here.</li>
      <li><b>Sharing between agencies.</b> An agency chooses which incidents, reports and facilities other agencies can see.</li>
      <li><b>Messages between computers.</b> Today a message reaches people using the same browser; with accounts it reaches them wherever they sign in.</li><li><b>Live updates.</b> Entries made at the EOC appear on every connected screen.</li></ul>
      <p class="hint">Records already carry the fields this needs (agency, sharing, timestamps, exercise flag, soft deletes), so nothing entered now will need re-entering.</p></div>`;
  },
};

function tyRow(l, i) {
  return `<div class="tyrow" data-ty="${i}"><div class="row two"><label>Name<input class="ty_label" value="${esc(l.label || '')}" placeholder="Ambulance, ALS (county standard)"></label><label>Fits<input class="ty_match" value="${esc(l.match || '')}" placeholder="ambulance|medic"></label></div>
    <label>Items<textarea class="ty_items" rows="5">${esc(listToText(l))}</textarea></label><div class="row btns"><button class="small" data-tydel="${i}">Remove this list</button></div></div>`;
}
function saveTyping(patch) { const t = agency().typing || {}; saveAgency({ typing: { hidden: t.hidden || [], custom: t.custom || [], ...patch } }); flash(); }
function readCustom() {
  return [...document.querySelectorAll('.tyrow')].map((r, i) => ({ id: (agency().typing?.custom || [])[i]?.id || `agency-${Date.now().toString(36)}-${i}`, label: r.querySelector('.ty_label').value.trim() || 'Untitled list',
    match: r.querySelector('.ty_match').value.trim(), items: textToItems(r.querySelector('.ty_items').value) }));
}
function show(sec) {
  if (!SECTIONS[sec]) sec = 'profile';
  document.querySelectorAll('.stnav a').forEach(a => a.classList.toggle('on', a.dataset.sec === sec));
  body.innerHTML = SECTIONS[sec]();
  body.dataset.sec = sec;
  if (sec === 'agency') mountAreaPicker($('#agArea'), { mode: 'agency', value: agencyArea(), onPick: (spec) => { saveAgency({ watchArea: spec }); flash(); toast(`Watch area: ${esc(specLabel(spec))}.`); show('agency'); } });
  if (sec === 'preferences') mountAreaPicker($('#myArea'), { value: myChoice(), onPick: (c) => { setMyChoice(c); flash(); show('preferences'); } });
}
body.addEventListener('input', (e) => {
  if (e.target.classList.contains('phcc')) return;
  const id = e.target.id, v = e.target.type === 'checkbox' ? e.target.checked : e.target.classList.contains('phnum') ? readPhone(e.target) : e.target.value;
  if (id.startsWith('pf_')) {
    const p = { ...profile(), [id.slice(3)]: id === 'pf_callSign' ? v.toUpperCase() : v };
    store.saveSettings({ profile: p }); flash();
  } else if (id.startsWith('ag_')) {
    const k = id.slice(3);
    saveAgency({ [k]: k === 'state' || k === 'nwsOffice' ? v.toUpperCase() : k === 'opHours' ? Math.max(1, +v || 12) : k === 'saHours' ? Math.max(1, +v || 24) : v }); flash();
  } else if (id.startsWith('sm_')) {
    saveAgency({ socMeans: { ...(agency().socMeans || {}), [id.slice(3)]: v } }); flash();
  } else if (id === 'pr_units') { try { localStorage.setItem('plumescope:units', v); } catch { /* ignore */ } flash(); }
  else if (e.target.closest('.tyrow')) saveTyping({ custom: readCustom() });
  else if (id === 'pr_meFromProfile') { store.saveSettings({ meFromProfile: v }); flash(); }
});
body.addEventListener('click', (e) => {
  if (e.target.id === 'tyAdd') {
    const from = BUILT_IN.find(l => l.id === $('#tyFrom').value);
    saveTyping({ custom: [...readCustom(), { id: `agency-${Date.now().toString(36)}`, label: from ? `${from.label} (our standard)` : 'New list', match: from?.family === 'engine' ? 'engine|brush|pumper' : from?.family === 'tender' ? 'tender|tanker' : '', items: from ? from.items : [] }] });
    show('typing'); document.querySelector('.tyrow:last-of-type .ty_label')?.focus(); return;
  }
  if (e.target.dataset.tydel != null) { if (!confirm('Remove this list?')) return; const c = readCustom(); c.splice(+e.target.dataset.tydel, 1); saveTyping({ custom: c }); show('typing'); return; }
  if (e.target.id === 'dl') {
    const blob = new Blob([JSON.stringify(store.backup())], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `em-toolkit-backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } else if (e.target.id === 'erase') {
    const typed = prompt('This erases every incident, report, log, facility and Wildland Fire record in this browser. Type ERASE to confirm.');
    if (typed !== 'ERASE') return;
    const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^(emt:|plumescope:|wfms\.|anchorpoint\.)/.test(k)) keys.push(k); }
    keys.forEach(k => localStorage.removeItem(k));
    toast(`Erased ${keys.length} saved groups.`); show('data');
  }
});
body.addEventListener('change', async (e) => {
  if (e.target.dataset.tyshow) { const h = new Set(agency().typing?.hidden || []); e.target.checked ? h.delete(e.target.dataset.tyshow) : h.add(e.target.dataset.tyshow); saveTyping({ hidden: [...h] }); return; }
  if (e.target.id !== 'rs' || !e.target.files[0]) return;
  try { const c = store.restore(JSON.parse(await e.target.files[0].text())); toast(`Backup merged: ${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing newer than what is here'}.`); }
  catch (err) { toast(esc(err.message), true); }
  show('data');
});
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
show(location.hash.slice(1));
