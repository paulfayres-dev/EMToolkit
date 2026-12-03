// Phone numbers: pick the country code, type digits only. Saved in
// international (E.164) form, e.g. +19725550100; shown formatted, e.g.
// +1 (972) 555-0100. Short service codes (911, 311, 211) are kept as typed.

// [code, label, national digits (null when it varies), drop a leading 0?]
export const COUNTRIES = [
  ['+1', 'US / Canada', 10, false], ['+52', 'Mexico', 10, false], ['+44', 'United Kingdom', 10, true], ['+353', 'Ireland', 9, true],
  ['+49', 'Germany', null, true], ['+33', 'France', 9, true], ['+34', 'Spain', 9, false], ['+39', 'Italy', null, false], ['+31', 'Netherlands', 9, true],
  ['+61', 'Australia', 9, true], ['+64', 'New Zealand', null, true], ['+91', 'India', 10, true], ['+63', 'Philippines', 10, true], ['+81', 'Japan', 10, true],
  ['+82', 'South Korea', null, true], ['+86', 'China', 11, true], ['+84', 'Vietnam', 9, true], ['+55', 'Brazil', 11, true], ['+57', 'Colombia', 10, false],
  ['+502', 'Guatemala', 8, false], ['+503', 'El Salvador', 8, false], ['+504', 'Honduras', 8, false], ['+234', 'Nigeria', 10, true], ['+27', 'South Africa', 9, true],
  ['+972', 'Israel', 9, true], ['+971', 'United Arab Emirates', 9, true], ['+966', 'Saudi Arabia', 9, true], ['+92', 'Pakistan', 10, true],
];
const BY_CODE = new Map(COUNTRIES.map(c => [c[0], c]));
const digits = (s) => String(s || '').replace(/\D/g, '');
const isShort = (d) => /^([2-9]11|112|999)$/.test(d);

/** Split a stored number into country code and national digits. Old free-text numbers are read as US. */
export function parsePhone(v) {
  const s = String(v || '').trim();
  if (!s) return { cc: '+1', nat: '' };
  if (!s.startsWith('+')) { let d = digits(s); if (d.length === 11 && d[0] === '1') d = d.slice(1); return { cc: '+1', nat: d }; }
  const d = digits(s);
  for (const n of [3, 2, 1]) { const cc = `+${d.slice(0, n)}`; if (BY_CODE.has(cc)) return { cc, nat: d.slice(n) }; }
  return { cc: `+${d.slice(0, 1)}`, nat: d.slice(1) };
}
/** Clean what was typed for a country: digits only, no trunk 0, no repeated country code. */
export function cleanNational(cc, typed) {
  let d = digits(typed);
  const [, , len, trunk] = BY_CODE.get(cc) || [];
  const ccd = cc.slice(1);
  if (len && d.length === len + ccd.length && d.startsWith(ccd)) d = d.slice(ccd.length);
  if (trunk && d.length > 1 && d[0] === '0') d = d.slice(1);
  return d;
}
export function toE164(cc, nat) { const d = digits(nat); return !d ? '' : isShort(d) ? d : `${cc}${d}`; }

function group(cc, d) {
  if (cc === '+1') return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d;
  if (cc === '+44') return d.length === 10 ? (d[0] === '2' ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : `${d.slice(0, 4)} ${d.slice(4)}`) : d;
  if (cc === '+52') return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : d;
  const parts = []; let r = d;
  while (r.length > 4) { parts.push(r.slice(0, 3)); r = r.slice(3); }
  return [...parts, r].filter(Boolean).join(' ');
}
/** Formatted for people: +1 (972) 555-0100. With national: true, US numbers drop the +1 (for public messages). */
export function fmtPhone(v, { national = false } = {}) {
  if (!v) return '';
  const raw = String(v).trim();
  if (!raw.startsWith('+') && isShort(digits(raw))) return digits(raw);
  if (!raw.startsWith('+') && digits(raw).length < 10) return raw;
  const { cc, nat } = parsePhone(raw);
  const g = group(cc, nat);
  return national && cc === '+1' ? g : `${cc} ${g}`;
}
/** A problem with the number as typed, or '' when it looks right. */
export function phoneProblem(cc, nat) {
  const d = digits(nat); if (!d || isShort(d)) return '';
  const [, label, len] = BY_CODE.get(cc) || [];
  if (len && d.length !== len) return `${label} numbers have ${len} digits after ${cc} (${d.length} typed)`;
  if (!len && (d.length < 6 || d.length > 13)) return 'That does not look like a full number';
  return '';
}

/** HTML for a phone field. Read it back with readPhone(id). */
export function phoneInput(id, value = '', { placeholder } = {}) {
  const { cc, nat } = parsePhone(value);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const len = BY_CODE.get(cc)?.[2];
  return `<span class="phin"><select class="phcc" aria-label="Country code" title="Country code">${COUNTRIES.map(([c, l]) => `<option value="${c}"${c === cc ? ' selected' : ''}>${c} ${l}</option>`).join('')}</select><input id="${id}" class="phnum" type="tel" inputmode="numeric" autocomplete="tel-national" value="${esc(nat ? group(cc, nat) : '')}" placeholder="${esc(placeholder || (len ? `${len} digits, numbers only` : 'Numbers only'))}"></span>`;
}
export function readPhone(id, root = document) {
  const i = typeof id === 'string' ? root.querySelector(`#${id}`) : id; if (!i) return '';
  const cc = i.closest('.phin')?.querySelector('.phcc')?.value || '+1';
  return toE164(cc, cleanNational(cc, i.value));
}

// One set of listeners for every phone field on the page.
let wired = false;
export function wirePhones() {
  if (wired || typeof document === 'undefined') return; wired = true;
  const check = (i) => { const cc = i.closest('.phin').querySelector('.phcc').value; const p = phoneProblem(cc, cleanNational(cc, i.value)); i.classList.toggle('bad', !!p); i.title = p; };
  document.addEventListener('input', (e) => {
    const i = e.target; if (!i.classList?.contains('phnum')) return;
    if (i.value.trim().startsWith('+')) { const { cc, nat } = parsePhone(i.value); const sel = i.closest('.phin').querySelector('.phcc'); if (BY_CODE.has(cc)) { sel.value = cc; i.value = nat; } }
    const d = digits(i.value); if (i.value !== d) i.value = d;
    check(i);
  }, true);
  document.addEventListener('focusin', (e) => { const i = e.target; if (i.classList?.contains('phnum')) i.value = digits(i.value); });
  document.addEventListener('focusout', (e) => {
    const i = e.target; if (!i.classList?.contains('phnum')) return;
    const cc = i.closest('.phin').querySelector('.phcc').value, d = cleanNational(cc, i.value);
    i.value = d ? (isShort(d) ? d : group(cc, d)) : ''; check(i);
  });
  document.addEventListener('change', (e) => {
    if (!e.target.classList?.contains('phcc')) return;
    const i = e.target.closest('.phin').querySelector('.phnum');
    const len = BY_CODE.get(e.target.value)?.[2];
    i.placeholder = len ? `${len} digits, numbers only` : 'Numbers only';
    const d = cleanNational(e.target.value, i.value); i.value = d && document.activeElement !== i ? group(e.target.value, d) : d; check(i);
    i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
wirePhones();
