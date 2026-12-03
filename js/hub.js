// Toolkit home: modules by emergency-management phase, incidents, device data.
import * as store from './store.js';
import { esc } from './store.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const WFMS_URL = 'https://anchorpoint-fire.vercel.app';

const PHASES = {
  prevent: 'Stop an incident from happening: hazard identification and fire-danger awareness.',
  protect: 'Reduce harm to people and critical sites before something happens.',
  prepare: 'Plan, train and stage: know your facilities, shelters and likely scenarios before the call comes.',
  respond: 'During an incident: model the hazard, log what the field is reporting, protect the public and warn them.',
  recover: 'After the event: document damage and support the declaration and recovery.',
};

// href null = planned, not built yet. ext = separate app.
const MODULES = [
  { id: 'plume', icon: '☁', title: 'Hazmat plume', href: 'plume.html', phases: ['respond', 'prepare', 'protect'],
    text: 'Toxic, fire and explosion threat zones for chemical releases with live weather, terrain and buildings. ERG lookup, AEGL/ERPG levels and indoor exposure.' },
  { id: 'field', icon: '📻', title: 'Field reports', href: 'field.html', phases: ['respond', 'recover'],
    text: 'Log 911 calls, responder and amateur radio traffic and spotter reports. See damage areas, estimated tornado tracks and open needs on a map.' },
  { id: 'ops', icon: '🗂', title: 'Incident log & ICS forms', href: 'ops.html', phases: ['respond', 'recover', 'prepare'],
    text: 'Post updates, decisions, messages and radio traffic; check people in. ICS 201, 202, 203, 205, 205A, 206, 208, 209, 211, 213, 214 and 309 build themselves from the log, ready to print for any operational period.' },
  { id: 'warn', icon: '📢', title: 'Public warning', href: 'plume.html?open=warning', phases: ['respond'],
    text: 'Draft WEA, EAS, social and Spanish messages that follow warning research, with a CAP 1.2 file for IPAWS. Runs from a hazmat model for now.', note: 'In Hazmat plume' },
  { id: 'evac', icon: '🛣', title: 'Evacuation routes', href: 'plume.html', phases: ['respond', 'prepare'],
    text: 'Routes out of the threat zones on real roads, an area evacuation plan with exits and traffic-control points, and shelter capacity.', note: 'In Hazmat plume results' },
  { id: 'fac', icon: '🏫', title: 'Critical facilities & shelters', href: 'plume.html?open=facilities', phases: ['prepare', 'protect', 'respond'],
    text: 'Schools, hospitals, nursing homes, utilities, shelters with capacity, and STEER registrants. Import a spreadsheet or pull from OpenStreetMap. Shown on Field reports too.' },
  { id: 'wfms', icon: '🔥', title: 'Wildland fire (WFMS)', href: WFMS_URL, ext: true, phases: ['prevent', 'protect', 'prepare', 'respond', 'recover'],
    text: 'Fire weather and danger, assets, response tools and disaster declaration support. Separate app for now; its data stays in that app until accounts arrive.' },
  { id: 'scen', icon: '🎯', title: 'Exercise scenarios', href: 'plume.html', phases: ['prepare'],
    text: 'Build and save hazmat scenarios for tabletop and functional exercises. Mark Field-report incidents as exercises so training data is never mistaken for real.', note: 'Scenarios in Hazmat plume' },
  { id: 'pda', icon: '🏚', title: 'Damage assessment', href: 'field.html', phases: ['recover'],
    text: 'Log structures by FEMA damage level (affected, minor, major, destroyed) from damage-assessment teams in Field reports; totals roll up for the situation summary.', note: 'In Field reports' },
  { id: 'res', icon: '🚒', title: 'Resource tracking', href: null, phases: ['respond'], text: 'Units and teams assigned to open needs, with check-in and status.' },
  { id: 'shelterops', icon: '🏠', title: 'Shelter operations', href: null, phases: ['respond', 'recover'], text: 'Live shelter population, capacity, pets and access-and-functional-needs counts.' },
  { id: 'hira', icon: '📋', title: 'Hazard analysis (HIRA)', href: null, phases: ['prevent', 'protect', 'prepare'], text: 'Hazard and risk assessment worksheet feeding exercise scenarios.' },
];

function setPhase(p) {
  $$('[data-phase]').forEach(b => { const on = b.dataset.phase === p; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#phaseTitle').textContent = p[0].toUpperCase() + p.slice(1);
  $('#phaseHint').textContent = PHASES[p];
  const ms = MODULES.filter(m => m.phases.includes(p)).sort((a, b) => (!a.href) - (!b.href));
  $('#cards').innerHTML = ms.map(m => {
    const inner = `<div class="mi">${m.icon}</div><h3>${m.title}</h3><p>${m.text}</p>
      <div class="mfoot">${m.ext ? '<span class="tag ext">Separate app</span>' : ''}${m.note ? `<span class="tag">${m.note}</span>` : ''}${!m.href ? '<span class="tag plan">Planned</span>' : `<span class="go">Open ${m.ext ? '↗' : '→'}</span>`}</div>`;
    return m.href ? `<a class="mcard" href="${m.href}"${m.ext ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>` : `<div class="mcard planned" aria-disabled="true">${inner}</div>`;
  }).join('');
  try { sessionStorage.setItem('emt:phase', p); } catch { /* storage unavailable */ }
}

function renderIncidents() {
  const inc = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
  const reps = store.list('reports');
  if (!inc.length) { $('#incList').innerHTML = '<p class="muted">No incidents yet. Start one to log field reports.</p>'; return; }
  $('#incList').innerHTML = inc.slice(0, 8).map(i => {
    const rs = reps.filter(r => r.incidentId === i.id);
    const needs = rs.filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate').length;
    const last = rs.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '');
    return `<a class="inc ${i.status === 'closed' ? 'closed' : ''}" href="ops.html?incident=${encodeURIComponent(i.id)}">
      <div class="in">${i.exercise ? '<span class="ex">EX</span>' : ''}${esc(i.name)}</div>
      <div class="im">${esc(i.type || '')} · ${rs.length} report${rs.length === 1 ? '' : 's'}${needs ? ` · <span class="needs">${needs} need a response</span>` : ''}${i.status === 'closed' ? ' · closed' : ''}${last ? ` · updated ${new Date(last).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</div></a>`;
  }).join('') + (inc.length > 8 ? `<p class="hint">${inc.length - 8} more in Field reports.</p>` : '');
}

function renderStorage() {
  $('#storeNote').textContent = store.STORAGE_NOTE;
  const kb = store.usage() / 1024;
  const inc = store.list('incidents').length, rep = store.list('reports').length;
  let fac = 0; try { fac = JSON.parse(localStorage.getItem('plumescope:facilities') || '[]').length; } catch { /* ignore */ }
  $('#usage').textContent = `${inc} incident${inc === 1 ? '' : 's'} · ${rep} report${rep === 1 ? '' : 's'} · ${fac} facilit${fac === 1 ? 'y' : 'ies'} · ${kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`} of about 5 MB`;
}

function toast(msg, err) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4500);
}

$$('[data-phase]').forEach(b => b.addEventListener('click', () => setPhase(b.dataset.phase)));
$('#btnBackup').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(store.backup())], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `em-toolkit-backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});
$('#restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const c = store.restore(JSON.parse(await f.text()));
    const parts = Object.entries(c).map(([k, v]) => `${v} ${k}`);
    toast(`Backup merged: ${parts.join(', ') || 'nothing newer than what is here'}.`);
  } catch (err) { toast(esc(err.message), true); }
  e.target.value = '';
  renderIncidents(); renderStorage();
});
store.on('incidents', () => { renderIncidents(); renderStorage(); });
store.on('reports', () => { renderIncidents(); renderStorage(); });

let start = 'respond';
try { start = sessionStorage.getItem('emt:phase') || 'respond'; } catch { /* storage unavailable */ }
setPhase(PHASES[start] ? start : 'respond');
renderIncidents();
renderStorage();
