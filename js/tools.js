// Tools index: every tool in the toolkit, by area or A to Z, with search over
// the title, the short line, plain-language keywords and the long text, and
// a pin that writes the same 'emt:pins' list the home page reads.
// ?q= fills the search (the home's search box opens this page or its panel).
import { mountShell } from './shell.js';
import * as TU from './toolsui.js';

mountShell({ module: 'tools' });
const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
let mode = qs.get('order') === 'az' ? 'az' : 'area';

function render() {
  const q = $('#q').value, r = TU.listHTML(q, mode);
  $('#list').innerHTML = r.html;
  $('#count').textContent = q.trim() ? `${r.count} tool${r.count === 1 ? '' : 's'} match` : `${r.count} tools in six areas`;
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
}
function sync() {
  const u = new URL(location.href), q = $('#q').value.trim();
  if (q) u.searchParams.set('q', q); else u.searchParams.delete('q');
  if (mode === 'az') u.searchParams.set('order', 'az'); else u.searchParams.delete('order');
  history.replaceState(null, '', u);
}
$('#q').value = qs.get('q') || '';
$('#q').addEventListener('input', () => { render(); sync(); });
document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; render(); sync(); return; }
  const p = e.target.closest('[data-pin]');
  if (p) {
    const id = p.dataset.pin, on = TU.toggle(id).includes(id);
    render(); document.querySelector(`#list [data-pin="${CSS.escape(id)}"]`)?.focus();
    const t = $('#toast'); t.textContent = on ? 'Pinned to Your tools on the home page.' : 'Unpinned.'; t.classList.remove('hidden'); clearTimeout(render.h); render.h = setTimeout(() => t.classList.add('hidden'), 2200);
  }
});
render();
if (!$('#q').value) $('#q').focus({ preventScroll: true });
