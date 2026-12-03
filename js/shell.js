// The toolkit header shared by every page: brand (home), a module switcher,
// and the profile menu. Each page keeps its own tools in the same bar.
import * as store from './store.js';
import { esc } from './store.js';

export const APP_NAME = 'EM Toolkit';
export const MODULES = [
  { id: 'home', label: 'Home', href: './', icon: '⌂' },
  { id: 'ops', label: 'Incident Log', href: 'ops.html', icon: '🗂', incident: true },
  { id: 'field', label: 'Field Reports', href: 'field.html', icon: '📻', incident: true },
  { id: 'plume', label: 'Hazmat Plume', href: 'plume.html', icon: '☁' },
  { id: 'wildland', label: 'Wildland Fire', href: 'wildland.html', icon: '🔥' },
];

const LOGO = `<svg viewBox="0 0 40 40" class="shlogo" aria-hidden="true"><rect x="3" y="3" width="34" height="34" rx="9" fill="#0d131c" stroke="#4cc9f0" stroke-width="2"/><path d="M11 27 L20 11 L29 27 Z" fill="none" stroke="#ff9f1c" stroke-width="3" stroke-linejoin="round"/><circle cx="20" cy="22" r="2" fill="#ff3b5c"/></svg>`;

export function profile() { return { name: '', title: '', agency: '', callSign: '', phone: '', email: '', ...(store.settings().profile || {}) }; }
const initials = (n) => (n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

function hrefFor(m) {
  if (!m.incident) return m.href;
  const id = store.settings().lastIncident;
  return id ? `${m.href}?incident=${encodeURIComponent(id)}` : m.href;
}

/**
 * Put the toolkit brand, module switcher and profile menu into the page header.
 * `header` is the page's header element; the element matching `brandSel` is replaced.
 */
export function mountShell({ module, header = document.querySelector('header'), brandSel = '.brand', after } = {}) {
  if (!header) return;
  document.body.classList.add('shelled');
  const cur = MODULES.find(m => m.id === module) || (module === 'settings' ? { label: 'Settings', icon: '⚙' } : null);
  const brand = document.createElement('div');
  brand.className = 'shbrandwrap';
  brand.innerHTML = `<a class="shbrand" href="./" title="${APP_NAME} home">${LOGO}<span class="shname">${APP_NAME}</span></a>
    ${module !== 'home' ? `<div class="shmod">
      <button class="shmodbtn" aria-haspopup="true" aria-expanded="false" title="Switch tool"><span class="shsep">/</span><span class="shmi">${cur?.icon || ''}</span><span class="shml">${cur?.label || ''}</span><span class="shcar">▾</span></button>
      <div class="shmenu hidden" role="menu">${MODULES.map(m => `<a role="menuitem" href="${hrefFor(m)}" class="${m.id === module ? 'on' : ''}"><span>${m.icon}</span>${m.label}</a>`).join('')}</div>
    </div>` : ''}`;
  const old = header.querySelector(brandSel);
  if (old) old.replaceWith(brand); else header.prepend(brand);

  const av = document.createElement('div');
  av.className = 'shav';
  av.innerHTML = `<button class="shavbtn" aria-haspopup="true" aria-expanded="false" title="Profile and settings"></button><div class="shmenu shright hidden" role="menu"></div>`;
  (after ? header.querySelector(after) : null)?.after(av) ?? header.append(av);
  renderAvatar(av);
  store.on('settings', () => renderAvatar(av));
  window.addEventListener('storage', (e) => { if (e.key === 'emt:settings') renderAvatar(av); });

  const closeAll = () => header.querySelectorAll('.shmenu').forEach(m => { m.classList.add('hidden'); m.previousElementSibling?.setAttribute('aria-expanded', 'false'); });
  header.addEventListener('click', (e) => {
    const b = e.target.closest('.shmodbtn, .shavbtn');
    if (!b) return;
    const m = b.nextElementSibling, open = m.classList.contains('hidden');
    closeAll();
    if (open) { m.classList.remove('hidden'); b.setAttribute('aria-expanded', 'true'); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.shmod, .shav')) closeAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
}

function renderAvatar(av) {
  const p = profile(), ini = initials(p.name);
  const btn = av.querySelector('.shavbtn');
  btn.innerHTML = ini ? `<span>${esc(ini)}</span>` : '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="currentColor"/></svg>';
  btn.setAttribute('aria-label', p.name ? `Profile: ${p.name}` : 'Profile and settings');
  av.querySelector('.shmenu').innerHTML = `
    <div class="shwho"><b>${esc(p.name || 'No profile yet')}</b><span>${esc([p.title, p.agency].filter(Boolean).join(' · ') || 'Add your name so logs and forms are credited to you')}</span><span class="shdev">No sign-in yet: profile is saved on this device</span></div>
    <div class="shgrp">You</div>
    <a role="menuitem" href="settings.html#profile">Profile</a>
    <a role="menuitem" href="settings.html#preferences">Preferences</a>
    <div class="shgrp">Agency</div>
    <a role="menuitem" href="settings.html#agency">Agency settings</a>
    <a role="menuitem" href="settings.html#data">Data and backup</a>
    <div class="shgrp">Administration</div>
    <a role="menuitem" href="settings.html#accounts">Accounts and sharing <span class="shsoon">planned</span></a>`;
}
