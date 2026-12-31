// The tools list as the home's All tools panel and the Tools index page
// (tools.html) both draw it: title, one short line, the area, and a pin
// toggle. Pins are saved in localStorage 'emt:pins' as one list of tool ids
// for this device (not per role). Until someone pins or unpins, the home
// shows the chosen role's default pins; the first toggle saves that list
// with the change.
import { esc } from './store.js';
import { TOOLS, AREAS, search, az, byArea, areaLabel, isPlanned } from './toolindex.js';
import { ROLE_KEY, PINS_KEY, pinsFor, togglePin, roleOf } from './homelib.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
export const role = () => roleOf(read(ROLE_KEY));
export const setRole = (r) => write(ROLE_KEY, roleOf(r));
export function pins() { let s = null; try { s = JSON.parse(read(PINS_KEY) || 'null'); } catch { s = null; } return pinsFor(s, role()); }
export function toggle(id) { const p = togglePin(pins(), id); write(PINS_KEY, JSON.stringify(p)); return p; }

const PIN_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 3h6l-1 6 4 3v2h-5v7l-1 1-1-1v-7H6v-2l4-3z" fill="currentColor"/></svg>';
/** One tool row: a link (or a greyed planned row) and its pin toggle. */
export function rowHTML(t, pinned, { showArea = false } = {}) {
  const planned = isPlanned(t);
  const body = `<span class="ti" aria-hidden="true">${t.icon}</span><span class="tt"><b>${esc(t.title)}</b><small>${esc(t.short)}${showArea ? ` <i>· ${esc(areaLabel(t.area))}</i>` : ''}</small></span>${planned ? '<span class="tplan">Planned</span>' : ''}`;
  const main = planned ? `<span class="tmain off" aria-disabled="true">${body}</span>` : `<a class="tmain" href="${esc(t.href)}">${body}</a>`;
  return `<li class="trow${planned ? ' planned' : ''}" data-tool="${esc(t.id)}">${main}<button type="button" class="tpin${pinned ? ' on' : ''}" data-pin="${esc(t.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${esc(t.title)}" title="${pinned ? 'Unpin from' : 'Pin to'} Your tools on the home page">${PIN_SVG}</button></li>`;
}
/** The whole list for a query, by area or A to Z. Returns { html, count }. */
export function listHTML(q = '', mode = 'area') {
  const hits = search(q), p = new Set(pins());
  if (!hits.length) return { count: 0, html: `<div class="tnone"><b>No tool matches "${esc(q.trim())}".</b><span>Try a shorter word or a plain one, for example burn ban, shelter or check in.</span></div>` };
  if (mode === 'az') return { count: hits.length, html: `<ul class="tlist">${az(hits).map(t => rowHTML(t, p.has(t.id), { showArea: true })).join('')}</ul>` };
  return { count: hits.length, html: byArea(hits).map(a => `<section class="tarea"><h3>${esc(a.label)}</h3><ul class="tlist">${a.tools.map(t => rowHTML(t, p.has(t.id))).join('')}</ul></section>`).join('') };
}
export { TOOLS, AREAS };
