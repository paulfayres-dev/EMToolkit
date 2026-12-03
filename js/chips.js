// A field that holds several names as chips. Enter, comma, semicolon or Tab
// adds what was typed; Backspace on an empty field removes the last chip.
const escT = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Split a stored "A; B, C" string into names. */
export const splitNames = (s) => String(s || '').split(/[;\n]|,(?![^()]*\))/).map(x => x.trim()).filter(Boolean);

/**
 * host: an empty element. opts: { values, list (datalist id), placeholder, id, label }.
 * Returns { values(), set(arr), focus() }. values() includes text still being typed.
 */
export function chipInput(host, { values = [], list = '', placeholder = '', id = '', label = '' } = {}) {
  let vals = [...values];
  host.classList.add('chipin');
  host.innerHTML = `<input type="text" autocomplete="off"${id ? ` id="${id}"` : ''}${list ? ` list="${list}"` : ''}${label ? ` aria-label="${escT(label)}"` : ''}>`;
  const inp = host.querySelector('input');
  const draw = () => {
    host.querySelectorAll('.chip').forEach(c => c.remove());
    inp.before(...vals.map((v, i) => { const s = document.createElement('span'); s.className = 'chip'; s.innerHTML = `${escT(v)}<button type="button" data-i="${i}" aria-label="Remove ${escT(v)}">✕</button>`; return s; }));
    inp.placeholder = vals.length ? 'Add another' : placeholder;
  };
  const add = (t) => {
    for (const n of splitNames(t)) if (!vals.some(v => v.toLowerCase() === n.toLowerCase())) vals.push(n);
    inp.value = ''; draw();
  };
  inp.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ',' || e.key === ';' || (e.key === 'Tab' && inp.value.trim())) && inp.value.trim()) { e.preventDefault(); e.stopPropagation(); add(inp.value); }
    else if (e.key === 'Backspace' && !inp.value && vals.length) { vals.pop(); draw(); }
  });
  // Picking from the datalist fires input with the full option text.
  inp.addEventListener('input', (e) => { if (e.inputType === 'insertReplacementText' || e.inputType == null) { if (inp.value.trim() && list && [...(document.getElementById(list)?.options || [])].some(o => o.value === inp.value)) add(inp.value); } });
  inp.addEventListener('blur', () => { if (inp.value.trim()) add(inp.value); });
  host.addEventListener('click', (e) => {
    const b = e.target.closest('.chip button');
    if (b) { vals.splice(+b.dataset.i, 1); draw(); inp.focus(); return; }
    if (e.target === host) inp.focus();
  });
  draw();
  return { values: () => [...vals, ...splitNames(inp.value)], set: (a) => { vals = [...a]; draw(); }, focus: () => inp.focus(), input: inp };
}
