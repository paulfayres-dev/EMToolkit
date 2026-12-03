// The optional typing check on the check-in form: pick a checklist, enter
// what the unit has, tick what it carries, and see whether it meets the type.
import { esc } from './store.js';
import { allLists, suggest, listById, evaluate, bestFit, FIELDS, READINESS, RESULT, SOURCES, VERIFY_NOTE } from './typing.js';

/** A fresh state from a saved roster record's typing (or nothing). */
export const typingState = (t = null, personnel = '') => ({
  listId: t?.listId || '', values: { personnel, ...(t?.values || {}) }, checks: { ...(t?.checks || {}) }, note: t?.note || '', ready: !!t?.ready || Object.keys(t?.checks || {}).some(k => READINESS.some(r => r.id === k)),
});

function options(kind, sel) {
  const sug = suggest(kind), all = allLists(), top = sug.slice(0, 3).filter(l => kind.trim());
  const by = (src) => all.filter(l => l.src === src);
  const opt = (l) => `<option value="${l.id}"${l.id === sel ? ' selected' : ''}>${esc(l.label)}</option>`;
  return `<option value="">No typing check</option>${top.length ? `<optgroup label="Suggested for “${esc(kind)}”">${top.map(opt).join('')}</optgroup>` : ''}
    ${Object.keys(SOURCES).map(s => by(s).length ? `<optgroup label="${esc(SOURCES[s].label)}">${by(s).map(opt).join('')}</optgroup>` : '').join('')}`;
}
const tri = (id, v, text) => `<div class="tyi"><span class="tri" role="group" aria-label="${esc(text)}"><button type="button" data-ti="${esc(id)}" data-v="1" class="${v === true ? 'on yes' : ''}" aria-pressed="${v === true}" title="Has it">✓</button><button type="button" data-ti="${esc(id)}" data-v="0" class="${v === false ? 'on no' : ''}" aria-pressed="${v === false}" title="Missing">✗</button></span><span>${esc(text)}</span></div>`;

/** The result line for the current answers. */
export function verdict(st) {
  const l = listById(st.listId); if (!l) return { result: null };
  const ev = evaluate(l, st, st.ready ? READINESS : []);
  const fit = ev.result === 'below' ? bestFit(l, st.values) : null;
  return { ...ev, list: l, fit: fit && fit.id !== l.id ? fit : null };
}
export function verdictHTML(st) {
  const v = verdict(st); if (!v.result) return '';
  const R = RESULT[v.result];
  return `<div class="tyv ${R.cls}"><b>${R.icon} ${v.result === 'meets' ? `Meets ${esc(v.list.label)}` : v.result === 'below' ? `Below ${esc(v.list.label)}` : `${v.open.length} item${v.open.length === 1 ? '' : 's'} not checked yet`}</b>
    ${v.short.length ? `<div>Short: ${v.short.map(esc).join('; ')}.</div>` : ''}
    ${v.fit ? `<div>The numbers meet <b>${esc(v.fit.label)}</b>. You can check it in as that type.</div>` : ''}
    ${v.result === 'incomplete' && v.open.length <= 4 ? `<div class="muted">Not checked: ${v.open.map(esc).join('; ')}.</div>` : ''}</div>`;
}
/** Form body for the typing check. kind: the unit's kind/type text, for suggestions. */
export function typingHTML(st, kind = '') {
  const l = listById(st.listId);
  const nums = l ? [...new Set(l.items.filter(i => i.kind === 'num').map(i => i.field))] : [];
  return `<label>Check against<select id="ty_list">${options(kind, st.listId)}</select></label>
    ${l ? `<p class="hint">${esc(SOURCES[l.src]?.long || '')}</p>
      ${nums.length ? `<div class="tynums">${nums.map(f => { const it = l.items.find(i => i.field === f); return `<label>${esc(FIELDS[f]?.label || f)}${FIELDS[f]?.unit ? ` (${FIELDS[f].unit})` : ''}<input type="number" min="0" inputmode="numeric" data-tn="${f}" value="${esc(st.values[f] ?? '')}" placeholder="min ${it.min.toLocaleString('en-US')}"></label>`; }).join('')}</div>` : ''}
      <div class="tylist">${l.items.filter(i => i.kind === 'chk').map(i => tri(i.id, st.checks[i.id], i.text)).join('')}</div>
      <label class="chk"><input type="checkbox" id="ty_ready"${st.ready ? ' checked' : ''}> Also check deployment readiness (crew manifest, PPE, radios, vehicle, self-sufficiency)</label>
      ${st.ready ? `<div class="tylist">${READINESS.map(i => tri(i.id, st.checks[i.id], i.text)).join('')}</div>` : ''}
      <div id="ty_v">${verdictHTML(st)}</div>
      <label>Note<input id="ty_note" value="${esc(st.note)}" placeholder="What is short, and who accepted it (e.g. accepted as Type 4 by Ops)"></label>
      <p class="hint">${esc(VERIFY_NOTE)}</p>` : '<p class="hint">Optional. Pick a checklist to confirm the unit meets the type it was ordered as.</p>'}`;
}
/**
 * Wire the typing form inside `root`. rerender() redraws the whole form when
 * the list or readiness toggle changes; small edits update the verdict only.
 */
export function bindTyping(root, st, rerender) {
  root.addEventListener('change', (e) => {
    if (e.target.id === 'ty_list') { st.listId = e.target.value; rerender(); }
    else if (e.target.id === 'ty_ready') { st.ready = e.target.checked; rerender(); }
  });
  root.addEventListener('input', (e) => {
    const f = e.target.dataset?.tn;
    if (f) { st.values[f] = e.target.value === '' ? '' : +e.target.value; const v = root.querySelector('#ty_v'); if (v) v.innerHTML = verdictHTML(st); }
    if (e.target.id === 'ty_note') st.note = e.target.value;
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ti]'); if (!b) return;
    const id = b.dataset.ti, v = b.dataset.v === '1';
    st.checks[id] = st.checks[id] === v ? undefined : v;
    b.parentElement.querySelectorAll('button').forEach(x => { const on = st.checks[id] === (x.dataset.v === '1'); x.classList.toggle('on', on); x.classList.toggle('yes', on && x.dataset.v === '1'); x.classList.toggle('no', on && x.dataset.v === '0'); x.setAttribute('aria-pressed', on); });
    const vv = root.querySelector('#ty_v'); if (vv) vv.innerHTML = verdictHTML(st);
  });
}
/** What to store on the roster record. */
export function typingRecord(st, by) {
  const v = verdict(st); if (!v.result) return null;
  const checks = Object.fromEntries(Object.entries(st.checks).filter(([, x]) => x === true || x === false));
  return { listId: st.listId, src: v.list.src, listLabel: v.list.label, values: st.values, checks, ready: st.ready, note: st.note.trim(), result: v.result, short: v.short, bestFit: v.fit?.label || '', by: by || '', at: new Date().toISOString() };
}
