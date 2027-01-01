// The toolkit header shared by every page: brand (home), a module switcher,
// and the profile menu. Each page keeps its own tools in the same bar.
import * as store from './store.js';
import { esc } from './store.js';
import { currentUser, setCurrentUser, unreadCount, directory } from './messaging.js';
import { unreadTaskNotes } from './tasks.js';
import { ACT_MODES } from './icsforms.js';
import './dtpick.js';
import { createEditor } from './richtext.js';
import { chipInput, splitNames } from './chips.js';
import { zoneAbbr, utcOffset, zoneNote, zone } from './when.js';
import { localInput } from './when.js';
import { LEVELS, current as eocNow, exerciseStatus, levelShort, levelText } from './eocstatus.js';
import { active as activeOf, summary as actSummary } from './activation.js';
import { menuGroups, searchItems } from './nav.js';
import { startGate, accountInfo, onChange as onAccountChange } from './authgate.js';
import * as R from './rolelib.js';
import * as C from './cloud.js';
import * as TU from './toolsui.js';

export const APP_NAME = 'EM Toolkit';
export const MODULES = [
  { id: 'home', label: 'Office', href: './', icon: '⌂' },
  { id: 'tools', label: 'Tools index', href: 'tools.html', icon: '☰' },
  { id: 'incident', label: 'Incident', href: 'incident.html', icon: '🧭', incident: true },
  { id: 'sa', label: 'Situational Awareness', href: 'sa.html', icon: '◎' },
  { id: 'hazards', label: 'Hazard Awareness', href: 'hazards.html', icon: '⚠' },
  { id: 'ops', label: 'Incident Log', href: 'ops.html', icon: '🗂', incident: true },
  { id: 'field', label: 'Field Reports', href: 'field.html', icon: '📻', incident: true },
  { id: 'planning', label: 'Planning P', href: 'planning.html', icon: '🅿', incident: true },
  { id: 'sitrep', label: 'Situation Report', href: 'sitrep.html', icon: '📋', incident: true },
  { id: 'declarations', label: 'Declarations', href: 'declarations.html', icon: '📜' },
  { id: 'briefings', label: 'Briefings', href: 'briefings.html', icon: '✉' },
  { id: 'account', label: 'Your account', href: 'account.html', icon: '👤' },
  { id: 'admin', label: 'Developer console', href: 'admin.html', icon: '🛠' },
  { id: 'boards', label: 'Plays & Boards', href: 'boards.html', icon: '▦', incident: true },
  { id: 'control', label: 'Control Room', href: 'control.html', icon: '🖥' },
  { id: 'policy', label: 'Policy Room', href: 'policy.html', icon: '📺', incident: true },
  { id: 'evac', label: 'Evacuation & Shelter', href: 'evacuation.html', icon: '🚗', incident: true },
  { id: 'roads', label: 'Road Closures', href: 'roads.html', icon: '🚧', incident: true },
  { id: 'transport', label: 'Transportation', href: 'transport.html', icon: '🚌', incident: true },
  { id: 'publicworks', label: 'Public Works', href: 'publicworks.html', icon: '🏗', incident: true },
  { id: 'fire', label: 'Firefighting', href: 'firefighting.html', icon: '🚒', incident: true },
  { id: 'health', label: 'Public Health & Medical', href: 'health.html', icon: '⚕️', incident: true },
  { id: 'sar', label: 'Search & Rescue', href: 'sar.html', icon: '🆘', incident: true },
  { id: 'hazmat', label: 'Oil & Hazmat', href: 'hazmat.html', icon: '☣', incident: true },
  { id: 'ag', label: 'Agriculture & Animals', href: 'ag.html', icon: '🌾', incident: true },
  { id: 'energy', label: 'Energy', href: 'energy.html', icon: '⚡', incident: true },
  { id: 'safety', label: 'Public Safety', href: 'safety.html', icon: '🛡', incident: true },
  { id: 'business', label: 'Business & Infrastructure', href: 'business.html', icon: '🏪', incident: true },
  { id: 'jic', label: 'Joint Information Center', href: 'jic.html', icon: '📣', incident: true },
  { id: 'affairs', label: 'External Affairs', href: 'affairs.html', icon: '📢', incident: true },
  { id: 'comms', label: 'Communications', href: 'comms.html', icon: '📡', incident: true },
  { id: 'staging', label: 'Staging', href: 'staging.html', icon: '🅢', incident: true },
  { id: 'resources', label: 'Resource Requests', href: 'resources.html', icon: '📦', incident: true },
  { id: 'inventory', label: 'Resource Inventory', href: 'inventory.html', icon: '🚛' },
  { id: 'readiness', label: 'Readiness & Callouts', href: 'readiness.html', icon: '🧑‍🚒' },
  { id: 'equipment', label: 'Equipment & Supplies', href: 'equipment.html', icon: '🧰' },
  { id: 'costs', label: 'Costs & Grants', href: 'costs.html', icon: '💲', incident: true },
  { id: 'daily', label: 'Daily Operations', href: 'daily.html', icon: '☀' },
  { id: 'aar', label: 'After-Action & Improvement', href: 'aar.html', icon: '📝' },
  { id: 'plans', label: 'Plans & Reviews', href: 'plans.html', icon: '📚' },
  { id: 'risk', label: 'Risk Management', href: 'risk.html', icon: '📊' },
  { id: 'volunteers', label: 'Volunteers & CERT', href: 'volunteers.html', icon: '🙋' },
  { id: 'partner', label: 'Partner View', href: 'partner.html', icon: '🔗' },
  { id: 'facilities', label: 'Facilities', href: 'facilities.html', icon: '🏥' },
  { id: 'structures', label: 'Structure Inventory', href: 'structures.html', icon: '🏘' },
  { id: 'intake', label: 'Public Damage Reports', href: 'intake.html', icon: '📨' },
  { id: 'agencies', label: 'Agencies & Sharing', href: 'agencies.html', icon: '🤝' },
  { id: 'plume', label: 'Hazmat Plume', href: 'plume.html', icon: '☁' },
  { id: 'wildfire', label: 'Wildland Fire', href: 'wildfire.html', icon: '🔥' },
  { id: 'wfready', label: 'Wildland Readiness', href: 'wfready.html', icon: '🔥' },
  { id: 'tasks', label: 'Tasks', href: 'tasks.html', icon: '☑' },
  { id: 'messages', label: 'Messages', href: 'messages.html', icon: '✉' },
  { id: 'activity', label: 'My Activity', href: 'activity.html', icon: '✎' },
];

const LOGO = `<img src="${new URL('../icons/icon-64.png', import.meta.url).href}" class="shlogo" alt="">`;

export function profile() { return { name: '', title: '', agency: '', callSign: '', phone: '', email: '', ...(store.settings().profile || {}) }; }
const initials = (n) => (n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

/** The incident the header works with: ?incident= on this page, else the last one picked, if it is open. */
export function currentIncident() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('incident') : null;
  for (const id of [q, store.settings().lastIncident]) {
    const inc = id ? store.get('incidents', id) : null;
    if (inc && inc.status !== 'closed') return inc;
  }
  return null;
}

/** The tool menu: a search box, then groups for where you are (Office, the incident, and what is active for it). */
function menuHTML(module) {
  const inc = currentIncident();
  const groups = menuGroups({ incident: inc, activations: inc ? activeOf(inc.id) : [], modules: MODULES });
  const item = (it) => `<a role="menuitem" href="${esc(it.href)}" class="${it.id === module ? 'on' : ''}"><span>${it.icon}</span>${esc(it.label)}</a>`;
  return `<div class="shsearch"><input type="search" placeholder="Find a page (press /)" aria-label="Find a page" autocomplete="off"></div>
    <div class="shres hidden" role="group" aria-label="Matches"></div>
    <div class="shgroups">${groups.map(g => g.collapsed
    ? `<details class="shall"><summary class="shgrp">${esc(g.label)}</summary>${g.items.map(item).join('')}</details>`
    : `<div class="shgrp${g.ex ? ' ex' : ''}">${g.ex ? '<b class="shex">EX</b> ' : ''}${esc(g.label)}</div>${g.items.map(item).join('')}`).join('')}</div>`;
}
function bindMenu(menu, module) {
  const groups = () => { const inc = currentIncident(); return menuGroups({ incident: inc, activations: inc ? activeOf(inc.id) : [], modules: MODULES }); };
  menu.addEventListener('input', (e) => {
    if (!e.target.matches('.shsearch input')) return;
    const q = e.target.value, res = menu.querySelector('.shres'), hits = searchItems(groups(), q);
    menu.querySelector('.shgroups').classList.toggle('hidden', !!q.trim());
    res.classList.toggle('hidden', !q.trim());
    res.innerHTML = hits.length ? hits.map(it => `<a role="menuitem" href="${esc(it.href)}" class="${it.id === module ? 'on' : ''}"><span>${it.icon}</span>${esc(it.label)}</a>`).join('') : '<p class="shnone">No page matches.</p>';
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.shsearch input')) {
      const first = menu.querySelector('.shres a');
      if (first) { e.preventDefault(); location.href = first.getAttribute('href'); }
    }
  });
}

/**
 * Put the toolkit brand, module switcher and profile menu into the page header.
 * `header` is the page's header element; the element matching `brandSel` is replaced.
 */
// ── map legends on phones ──
// Like the phone map apps: the map stays clear and the key opens on request.
// On a narrow screen each map legend folds behind a small Legend button;
// on a wider screen the button is hidden and the legend shows as before.
const LEG_SEL = '.evlegend, .wflegend, .hud.legend';
function foldLegends(root = document) {
  for (const lg of root.querySelectorAll(LEG_SEL)) {
    if (lg.nextElementSibling?.classList.contains('mlegbtn')) continue;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'mlegbtn'; b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<span aria-hidden="true">\u24D8</span> Legend';
    b.addEventListener('click', (e) => { e.stopPropagation(); const on = lg.classList.toggle('mlegopen'); b.setAttribute('aria-expanded', String(on)); b.innerHTML = on ? '<span aria-hidden="true">\u2715</span> Close' : '<span aria-hidden="true">\u24D8</span> Legend'; });
    lg.addEventListener('click', () => { if (lg.classList.contains('mlegopen') && matchMedia('(max-width: 700px)').matches) b.click(); });
    lg.after(b);
  }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const go = () => { foldLegends(); new MutationObserver(() => foldLegends()).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
}

export function mountShell({ module, header = document.querySelector('header'), brandSel = '.brand', after, requireLogin = false, allowUnlinked = false } = {}) {
  // The sign-in gate goes first, so a page that needs sign-in stays hidden until it passes (js/authgate.js).
  startGate({ force: requireLogin, allowUnlinked });
  if (!header) return;
  document.body.classList.add('shelled');
  const cur = MODULES.find(m => m.id === module) || ({ settings: { label: 'Settings', icon: '⚙' }, reunify: { label: 'Family Reunification', icon: '🤝' }, jobaid: { label: 'ESF Job Aids', icon: '📘' }, admin: { label: 'Developer console', icon: '🛠' }, account: { label: 'Your account', icon: '👤' } })[module] || null;
  const brand = document.createElement('div');
  brand.className = 'shbrandwrap';
  brand.innerHTML = `<a class="shbrand" href="./" title="${APP_NAME} home">${LOGO}<span class="shname">${APP_NAME}</span></a>
    <div class="shmod">
      <button class="shmodbtn" aria-haspopup="true" aria-expanded="false" title="Switch tool (press /)"><span class="shsep">/</span><span class="shmi">${cur?.icon || ''}</span><span class="shml">${cur?.label || ''}</span><span class="shcar">▾</span></button>
      <div class="shmenu shnav hidden" role="menu"></div>
    </div>`;
  const old = header.querySelector(brandSel);
  if (old) old.replaceWith(brand); else header.prepend(brand);
  // The tool menu lives on the page body, fixed under its button: the header can scroll
  // sideways on phones, and a menu inside it would be clipped.
  const navMenu = brand.querySelector('.shnav'), navBtn = brand.querySelector('.shmodbtn');
  document.body.append(navMenu);
  bindMenu(navMenu, module);

  const tools = document.createElement('div');
  tools.className = 'shtools';
  tools.innerHTML = `<a class="sheoc" href="sa.html"></a><a class="shinc hidden" href="incident.html"></a><span class="shtz" title="">${zoneAbbr()}</span>
    <div class="shactg" role="group" aria-label="Activity">
      <a class="shbtn shactlog${module === 'activity' ? ' on' : ''}" href="activity.html" title="Your Activity Log: calls, emails, meetings and posts for any dates, with your ICS 214"><span class="shi" aria-hidden="true">📋</span><span class="shl">Activity Log</span></a>
      <button class="shbtn shlog" title="Quick add: log a call, email, meeting or anything you did. Works any time, with or without an incident."><span class="shi" aria-hidden="true">＋</span><span class="shl">Quick Add</span></button>
    </div>
    <a class="shbtn shtask${module === 'tasks' ? ' on' : ''}" href="tasks.html" title="Tasks"><span class="shi" aria-hidden="true">☑</span><span class="shl">Tasks</span><b class="shbadge hidden"></b></a>
    <a class="shbtn shmsg${module === 'messages' ? ' on' : ''}" href="messages.html" title="Messages"><span class="shi" aria-hidden="true">✉</span><span class="shl">Messages</span><b class="shbadge hidden"></b></a>`;
  // Each page's own tools (incident picker, map style, drawers) sit in a bar under the header,
  // so the header keeps only the toolkit: brand, switcher, Activity Log, Quick Add, Messages, profile.
  const pageTools = header.classList.contains('topbar') ? [...header.querySelectorAll(':scope > .incbar, :scope > .top-actions')] : [];
  if (pageTools.length) {
    const sub = document.createElement('div');
    sub.className = 'subbar'; sub.setAttribute('role', 'toolbar'); sub.setAttribute('aria-label', 'Page tools');
    pageTools.forEach(el => sub.append(el));
    header.after(sub);
    document.body.classList.add('subbarred');
  }
  const av = document.createElement('div');
  av.className = 'shav';
  av.innerHTML = '<button class="shavbtn" aria-haspopup="true" aria-expanded="false" title="Account and settings"></button>';
  (after ? header.querySelector(after) : null)?.after(av) ?? header.append(av);
  // Like the tool menu, the account menu lives on the page body: on phones the header
  // scrolls sideways and clips anything inside it, so a menu there would never show.
  const avBtn = av.querySelector('.shavbtn'), avMenu = document.createElement('div');
  avMenu.className = 'shmenu shavm hidden'; avMenu.setAttribute('role', 'menu'); avMenu.setAttribute('aria-label', 'Account');
  document.body.append(avMenu);
  av.before(tools);
  const badge = () => {
    const put = (sel, n, word) => { const a = tools.querySelector(sel), b = a.querySelector('.shbadge'); b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); a.title = n ? `${word}: ${n} unread` : word; };
    put('.shmsg', unreadCount(), 'Messages'); put('.shtask', unreadTaskNotes(), 'Tasks');
  };
  const tz = tools.querySelector('.shtz'), tzTick = () => { tz.textContent = zoneAbbr(); tz.title = `${zoneNote()} Zone: ${zone()}.`; tz.setAttribute('aria-label', `Times in ${zoneAbbr()}, ${utcOffset()}`); };
  tzTick(); setInterval(tzTick, 60000);
  // EOC status for everyone, on every page. Set on the Situational Awareness page by the EOC Director.
  const chip = tools.querySelector('.sheoc'), eocTick = () => {
    const st = eocNow(), ex = exerciseStatus(), L = LEVELS[st.level];
    // The real status always leads; an exercise in play shows beside it, never in its place.
    chip.style.setProperty('--c', L.color); chip.classList.toggle('ex', !!ex);
    chip.innerHTML = `<i></i><span class="t">EOC: ${levelShort(st.level)}</span>${ex ? `<span class="x" style="--xc:${LEVELS[ex.level].color}">EX ${LEVELS[ex.level].roman}</span>` : ''}`;
    chip.title = `EOC status: ${levelText(st.level)}${st.at ? ` (set ${new Date(st.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}${st.by ? ` by ${st.by}` : ''})` : ''}${ex ? `. Exercise: ${LEVELS[ex.level].label}` : ''}. Open situational awareness.`;
  };
  eocTick(); store.on('eocstatus', eocTick);
  // The current incident, with what is active for it: "Flood · EOC II · JIC".
  const incChip = tools.querySelector('.shinc'), incTick = () => {
    const inc = currentIncident();
    incChip.classList.toggle('hidden', !inc || module === 'incident');
    if (!inc) return;
    const sum = actSummary(inc.id);
    incChip.href = `incident.html?incident=${encodeURIComponent(inc.id)}`;
    incChip.classList.toggle('ex', !!inc.exercise);
    incChip.innerHTML = `${inc.exercise ? '<b class="shex">EX</b>' : ''}<span class="n">${esc(inc.name || 'Incident')}</span>${sum ? `<span class="s">${esc(sum)}</span>` : ''}`;
    incChip.title = `${inc.exercise ? 'Exercise incident: ' : 'Incident: '}${inc.name}${sum ? `. Active: ${sum}` : '. Nothing activated'}. Open the Incident page.`;
  };
  incTick(); store.on('activations', incTick); store.on('incidents', incTick); store.on('settings', incTick);
  window.addEventListener('storage', (e) => { if (e.key?.startsWith('emt:eocstatus')) eocTick(); });
  const avPaint = () => renderAvatar(avBtn, avMenu);
  avPaint(); badge();
  onAccountChange(avPaint);
  store.on('settings', () => { avPaint(); badge(); });
  store.on('messages', badge); store.on('roster', badge); store.on('tasknotes', badge); store.on('org', badge);
  window.addEventListener('storage', (e) => { if (e.key === 'emt:settings' || e.key === 'emt:homeRole') { avPaint(); badge(); } });
  avMenu.addEventListener('change', (e) => {
    if (e.target.id !== 'shViewAs') return;
    const A = accountInfo(), v = e.target.value;
    C.setViewAs(v === 'developer' || !A.agency ? null : { role: v, agency_id: A.agency.id, agency_name: A.agency.name, kind: A.agency.kind || '' });
    location.reload();
  });
  tools.querySelector('.shlog').addEventListener('click', () => openActivity({ module }));

  const closeAll = () => {
    navMenu.classList.add('hidden'); navBtn.setAttribute('aria-expanded', 'false');
    avMenu.classList.add('hidden'); avBtn.setAttribute('aria-expanded', 'false');
  };
  header.addEventListener('click', (e) => {
    const b = e.target.closest('.shmodbtn, .shavbtn');
    if (!b) return;
    const m = b === navBtn ? navMenu : avMenu, open = m.classList.contains('hidden');
    closeAll();
    if (open) openMenu(m, b);
  });
  const openMenu = (m, b) => {
    if (m === navMenu) {
      m.innerHTML = menuHTML(module);
      const r = b.getBoundingClientRect(), w = Math.min(320, innerWidth - 16);
      m.style.top = `${Math.max(8, r.bottom + 6)}px`; m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`; m.style.width = `${w}px`;
      m.style.maxHeight = `${innerHeight - Math.max(8, r.bottom + 6) - 10}px`;
    }
    if (m === avMenu) {
      // Under the avatar, right edges lined up, never past either side of the screen.
      const r = b.getBoundingClientRect(), w = Math.min(300, innerWidth - 16), top = Math.max(8, r.bottom + 6);
      m.style.top = `${top}px`; m.style.width = `${w}px`; m.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
      m.style.maxHeight = `${innerHeight - top - 10}px`;
    }
    m.classList.remove('hidden'); b.setAttribute('aria-expanded', 'true');
    if (m === navMenu) setTimeout(() => m.querySelector('.shsearch input')?.focus(), 0);
  };
  // "/" opens the tool menu with the search box ready, unless you are typing in a field.
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, typing = t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
    if (typing || !navMenu) return;
    e.preventDefault(); closeAll(); openMenu(navMenu, navBtn);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.shmod, .shav, .shnav, .shavm')) closeAll(); });
  window.addEventListener('resize', () => { if (!avMenu.classList.contains('hidden')) closeAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  // The new-warning alarm on every page; Hazard Awareness and Situational Awareness run their own.
  if (!['hazards', 'sa'].includes(module)) import('./alertwatch.js').then(m => m.watchEverywhere()).catch(() => { /* the alarm is extra: never break the page */ });
}

const ICON = {
  eye: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.1 1.5 12c1.2 2.9 5 7 10.5 7s9.3-4.1 10.5-7C21.3 9.1 17.5 5 12 5zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-2.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" fill="currentColor"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="8" cy="15" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2" stroke="currentColor" stroke-width="2"/></svg>',
  org: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  tool: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M14 6a4 4 0 0 0 5 5l-9 9-3-3 9-9a4 4 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  out: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};
const PERSON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="currentColor"/></svg>';

/** The avatar and its account menu, laid out like the Ayres Education Solutions account menu. */
function renderAvatar(btn, menu) {
  const p = profile(), A = accountInfo(), signed = A.mode === 'in';
  const name = (signed && A.name) || p.name || '', ini = initials(name);
  btn.innerHTML = ini ? `<span>${esc(ini)}</span>` : PERSON_SVG;
  btn.setAttribute('aria-label', name ? `Account menu, ${name}` : 'Account menu');
  const sub = signed ? A.email : (p.title || '');
  const agLine = !signed ? (A.mode === 'local' ? 'Local mode: nothing goes to the server' : 'Not signed in. Your profile is on this device only.')
    : !A.reached ? 'Could not reach the server to check your agency'
    : A.developer ? `${A.agency ? `${A.agency.name} · ` : ''}Developer` : A.agency ? `${A.agency.name} · ${A.agency.roleLabel}` : 'Not linked to an agency yet';
  const item = (href, icon, label) => `<a role="menuitem" href="${href}">${icon}<span>${esc(label)}</span></a>`;
  menu.innerHTML = `
    <div class="shavhd"><span class="shavbig" aria-hidden="true">${ini ? esc(ini) : PERSON_SVG}</span>
      <div class="shavid"><b>${esc(name || 'No name yet')}</b>${sub ? `<span>${esc(sub)}</span>` : ''}<span class="shavag">${esc(agLine)}</span></div></div>
    ${signed && A.developer ? `<div class="shavsec"><label class="shavlab" for="shViewAs">${ICON.eye}Viewing As</label>
      <select id="shViewAs">${R.VIEW_AS.map(v => `<option value="${v.k}"${v.k === (A.viewAs?.role || 'developer') ? ' selected' : ''}${v.k !== 'developer' && !A.agency ? ' disabled' : ''}>${esc(v.label)}</option>`).join('')}</select>
      <span class="shavhint">${A.agency ? `Shows the screens as that account would see them in ${esc(A.agency.name)}. The server still gives you developer access.` : 'Join an agency to preview it as an Agency Admin or Agency User.'}</span></div>` : ''}
    ${signed && A.agencies.length > 1 ? `<div class="shavsec"><label class="shavlab" for="shAgency">${ICON.org}Working For</label>
      <select id="shAgency" data-emt-acct="agency">${A.agencies.map(g => `<option value="${esc(g.id)}"${g.id === A.agency?.id ? ' selected' : ''}>${esc(g.name)} (${esc(g.roleLabel)})</option>`).join('')}</select></div>` : ''}
    ${signed && A.developer ? `<div class="shavsec shavdev"><span class="shacct-dev">Developer${A.developerReady ? ' · MFA verified' : ' · verify MFA for developer access'}</span>
      ${A.viewAs ? `<span class="shacct-va">Previewing ${esc(A.viewAs.roleLabel)} in ${esc(A.viewAs.agency)}</span><button class="small" data-emt-acct="stopva">Stop Preview</button>` : ''}</div>` : ''}
    <div class="shavitems">
      ${item('settings.html#profile', ICON.user, 'My Profile')}
      ${item('settings.html', ICON.gear, 'Settings')}
      ${signed ? item('account.html', ICON.key, 'Your Account') : ''}
      ${item('agencies.html', ICON.org, 'Agencies and Sharing')}
      ${signed && A.developer ? item('admin.html', ICON.tool, 'Developer Console') : ''}
    </div>
    <div class="shavfoot">${signed ? `<button class="shavout" data-emt-acct="signout">${ICON.out}<span>Sign Out</span></button>`
      : A.mode === 'out' ? `<button class="shavout" data-emt-acct="signin">${ICON.key}<span>Sign In</span></button>` : ''}</div>`;
}

// ── Log activity: one button in the header, any page, any phase ────────────
const pad2 = (n) => String(n).padStart(2, '0');
let actState = {};

function pageIncident(module) {
  const q = new URLSearchParams(location.search).get('incident');
  const id = q || (['ops', 'field'].includes(module) ? store.settings().lastIncident : null);
  const inc = id ? store.get('incidents', id) : null;
  return inc && inc.status !== 'closed' ? inc.id : '';
}

/** Open the activity form. `edit` is a log entry id to change. */
export function openActivity({ module, edit, incidentId } = {}) {
  let m = document.getElementById('shAct');
  if (!m) {
    m = document.createElement('div');
    m.id = 'shAct'; m.className = 'modal shactm hidden'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'shActT');
    document.body.append(m);
    m.addEventListener('click', (e) => {
      if (e.target === m || e.target.id === 'sa_cancel') closeActivity();
      const mb = e.target.closest('[data-mode]');
      if (mb) { actState.mode = mb.dataset.mode; m.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b === mb)); }
      if (e.target.id === 'sa_save') saveActivity();
    });
    m.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.target.closest('.dtp-pop')) closeActivity();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveActivity();
    });
  }
  const x = edit ? store.get('log', edit) : null;
  actState = { edit: x?.id || null, mode: x?.mode || 'note', module };
  const incs = store.list('incidents', i => i.status !== 'closed' || i.id === x?.incidentId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cur = x ? (x.incidentId || '') : (incidentId ?? pageIncident(module));
  const who = x ? x.from : currentUser();
  const dir = directory();
  m.innerHTML = `<div class="modal-card">
    <h3 id="shActT">${x ? 'Edit activity' : 'Log an activity'}</h3>
    <p class="muted shacth">Calls, emails, meetings, site visits: anything you did. It goes on your ICS 214 activity log${cur ? ' for the incident' : ''}, and on the incident log when one is chosen.</p>
    <div class="shmodes">${Object.entries(ACT_MODES).map(([k, v]) => `<button type="button" data-mode="${k}" class="${k === actState.mode ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="shfld"><span class="shlab" id="sa_textL">What happened</span><div id="sa_textH"></div></div>
    <div class="row two"><div class="shfld"><span class="shlab">With <small>people or organizations, as many as you like</small></span><div id="sa_withH"></div></div>
      <label>When<input id="sa_at" type="datetime-local" step="60" value="${localInput(x ? Date.parse(x.at) : Date.now())}"></label></div>
    <datalist id="saDir">${dir.names.map(n => `<option>${esc(n)}</option>`).join('')}</datalist>
    <div class="row two"><label>For<select id="sa_inc"><option value="">Day-to-day (no incident)</option>${incs.map(i => `<option value="${i.id}"${i.id === cur ? ' selected' : ''}>${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}</option>`).join('')}</select></label>
      <label>You are<input id="sa_me" value="${esc(who)}" list="saDir" placeholder="Your name"></label></div>
    <label class="chk"><input type="checkbox" id="sa_key"${x?.key ? ' checked' : ''}> ★ Key event (shows on the incident briefing and status summary)</label>
    <div class="row btns"><button class="primary" id="sa_save">${x ? 'Save' : 'Log it'}</button><button id="sa_cancel">Cancel</button></div>
  </div>`;
  actState.ed = createEditor(m.querySelector('#sa_textH'), { html: x?.html, text: x?.text || '', id: 'sa_text', label: 'What happened', minRows: 4,
    placeholder: 'e.g. Called TxDOT about the FM 148 closure; crew on site by 1500.' });
  actState.with = chipInput(m.querySelector('#sa_withH'), { values: x?.withList || splitNames(x?.with), list: 'saDir', id: 'sa_with', label: 'With', placeholder: 'Name, then Enter (optional)' });
  m.classList.remove('hidden');
  setTimeout(() => (who ? actState.ed : { focus: () => m.querySelector('#sa_me').focus() }).focus(), 30);
}
function closeActivity() { document.getElementById('shAct')?.classList.add('hidden'); }
function saveActivity() {
  const m = document.getElementById('shAct'), g = (s) => m.querySelector(s).value.trim();
  const text = actState.ed.text(), html = actState.ed.html(), who = g('#sa_me'), withList = actState.with.values();
  if (!who) { m.querySelector('#sa_me').focus(); shToast('Say who you are, so it goes on your activity log.', true); return; }
  if (!text) { actState.ed.focus(); shToast('Say what happened.', true); return; }
  if (who !== currentUser()) setCurrentUser(who);
  const incidentId = g('#sa_inc') || null, inc = incidentId ? store.get('incidents', incidentId) : null;
  const pos = incidentId ? (store.list('roster', r => r.incidentId === incidentId && r.kind !== 'resource' && r.name?.trim().toLowerCase() === who.toLowerCase() && !r.checkOut)[0]?.position || '') : (profile().name.trim().toLowerCase() === who.toLowerCase() ? profile().title : '');
  const rec = { kind: 'activity', mode: actState.mode, text, html: /<(b|i|u|ul|ol|a)\b/.test(html) ? html : '', with: withList.join('; '), withList, at: new Date(Date.parse(g('#sa_at')) || Date.now()).toISOString(),
    incidentId, exercise: !!inc?.exercise, key: m.querySelector('#sa_key').checked };
  if (actState.edit) store.put('log', { id: actState.edit, ...rec, editedAt: new Date().toISOString() });
  else store.put('log', { ...rec, from: who, fromPosition: pos });
  closeActivity();
  shToast(`${actState.edit ? 'Updated' : 'Logged'}${inc ? ` on ${esc(inc.name)}` : ' as day-to-day'}. <a href="activity.html">My activity</a>`);
}
function shToast(msg, err) {
  let t = document.getElementById('shToast');
  if (!t) { t = document.createElement('div'); t.id = 'shToast'; t.className = 'toast shtoast hidden'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden');
  clearTimeout(shToast.h); shToast.h = setTimeout(() => t.classList.add('hidden'), 4500);
}
