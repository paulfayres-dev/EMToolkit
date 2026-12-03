// A small rich text editor (bold, italic, underline, lists, links) and the
// sanitizer every rich field goes through. Records keep `text` (plain, for
// forms, search and CSV) beside `html` (sanitized), so nothing that reads
// `text` breaks and nothing unsafe is ever stored or shown.

const ALLOWED = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', UL: 'ul', OL: 'ol', LI: 'li', BR: 'br', P: 'p', DIV: 'p', A: 'a' };
const SAFE_URL = /^(https?:|mailto:|tel:)/i;
const escT = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Keep only simple formatting. Works on a string of HTML; returns HTML. */
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = (node) => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += escT(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const inner = walk(n), tag = ALLOWED[n.tagName];
      if (n.tagName === 'SPAN' || n.tagName === 'FONT') {
        // execCommand sometimes leaves styled spans; keep their meaning.
        const st = n.getAttribute('style') || '';
        let s = inner;
        if (/font-weight:\s*(bold|[6-9]00)/i.test(st)) s = `<b>${s}</b>`;
        if (/font-style:\s*italic/i.test(st)) s = `<i>${s}</i>`;
        if (/text-decoration[^;]*underline/i.test(st)) s = `<u>${s}</u>`;
        out += s; continue;
      }
      if (!tag) { out += inner; continue; }
      if (tag === 'br') { out += '<br>'; continue; }
      if (tag === 'a') {
        const href = (n.getAttribute('href') || '').trim();
        out += SAFE_URL.test(href) ? `<a href="${escT(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
        continue;
      }
      out += `<${tag}>${inner}</${tag}>`;
    }
    return out;
  };
  return walk(doc.body).replace(/<p><\/p>/g, '').replace(/(<br>)+$/, '').trim();
}
/** Plain text from HTML: lists become lines with bullets or numbers. */
export function toText(html) {
  const doc = new DOMParser().parseFromString(`<body>${sanitize(html)}</body>`, 'text/html');
  const lines = [];
  let line = '';
  const flush = () => { lines.push(line); line = ''; };
  const walk = (node, list) => {
    let k = 0;
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { line += n.nodeValue; continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (t === 'BR') { flush(); continue; }
      if (t === 'LI') { if (line.trim()) flush(); k++; line += list === 'OL' ? `${k}. ` : '• '; walk(n, null); flush(); continue; }
      if (t === 'UL' || t === 'OL') { if (line.trim()) flush(); walk(n, t); continue; }
      if (t === 'P') { if (line.trim()) flush(); walk(n, null); flush(); continue; }
      walk(n, list);
      if (t === 'A') { const h = n.getAttribute('href'); if (h && h !== n.textContent && !/^mailto:|^tel:/.test(h)) line += ` (${h})`; }
    }
  };
  walk(doc.body, null); if (line) flush();
  return lines.map(l => l.replace(/ /g, ' ').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Show a record's body: its sanitized HTML if it has one, else its text. */
export function richHTML(x) {
  if (x?.html) return sanitize(x.html);
  return escT(x?.text || '').replace(/\n/g, '<br>');
}
const fromText = (t) => escT(t || '').replace(/\n/g, '<br>');

let cssDone = false;
function css() {
  if (cssDone || document.getElementById('rte-css')) return;
  cssDone = true;
  const l = document.createElement('link'); l.id = 'rte-css'; l.rel = 'stylesheet';
  l.href = new URL('../css/richtext.css', import.meta.url).href;
  document.head.append(l);
}
const BTNS = [
  ['bold', '<b>B</b>', 'Bold (Ctrl+B)'], ['italic', '<i>I</i>', 'Italic (Ctrl+I)'], ['underline', '<u>U</u>', 'Underline (Ctrl+U)'],
  ['|'], ['insertUnorderedList', '•&thinsp;≡', 'Bulleted list'], ['insertOrderedList', '1.&thinsp;≡', 'Numbered list'],
  ['|'], ['link', '🔗', 'Link (Ctrl+K)'], ['removeFormat', '⌫<small>A</small>', 'Clear formatting'],
];

/**
 * Turn a container into an editor. Returns { el, html(), text(), set(html|text), focus() }.
 * opts: { html, text, placeholder, label, minRows }
 */
export function createEditor(host, { html = '', text = '', placeholder = '', label = 'Text', minRows = 4, id } = {}) {
  css();
  host.classList.add('rte');
  host.innerHTML = `<div class="rte-bar" role="toolbar" aria-label="Formatting">${BTNS.map(b => b[0] === '|' ? '<span class="rte-sep"></span>'
    : `<button type="button" data-cmd="${b[0]}" title="${b[2]}" aria-label="${b[2].replace(/ \(.*\)$/, '')}" tabindex="-1">${b[1]}</button>`).join('')}</div>
    <div class="rte-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${escT(label)}"${id ? ` id="${id}"` : ''} data-ph="${escT(placeholder)}" style="min-height:${minRows * 1.5}em"></div>`;
  const ed = host.querySelector('.rte-ed'), bar = host.querySelector('.rte-bar');
  try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch {}
  const set = (h, isText) => { ed.innerHTML = isText ? fromText(h) : sanitize(h); empty(); };
  const empty = () => ed.classList.toggle('empty', !ed.textContent.trim() && !ed.querySelector('li'));
  const state = () => bar.querySelectorAll('[data-cmd]').forEach(b => { const c = b.dataset.cmd; if (['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].includes(c)) { let on = false; try { on = document.queryCommandState(c); } catch {} b.classList.toggle('on', on && host.contains(document.activeElement)); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } });
  const caretChars = () => {
    const sel = getSelection(); if (!sel.rangeCount || !sel.isCollapsed || !ed.contains(sel.anchorNode)) return null;
    const r = document.createRange(); r.selectNodeContents(ed); r.setEnd(sel.anchorNode, sel.anchorOffset); return r.toString().length;
  };
  const setCaretChars = (n) => {
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) { if (n <= t.length) { const r = document.createRange(); r.setStart(t, n); r.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); return; } n -= t.length; }
  };
  let saved = null;
  document.addEventListener('selectionchange', () => { const sel = getSelection(); if (sel.rangeCount && ed.contains(sel.anchorNode)) saved = sel.getRangeAt(0).cloneRange(); });
  const run = (cmd) => {
    if (document.activeElement !== ed) ed.focus();
    if (saved) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved); }
    if (cmd === 'link') {
      const sel = window.getSelection(), had = sel && !sel.isCollapsed;
      let url = prompt('Link to (web address, email or phone):', 'https://');
      if (!url || url === 'https://') return;
      url = url.trim();
      if (/^[^@\s]+@[^@\s]+$/.test(url)) url = `mailto:${url}`;
      else if (/^\+?[\d\s().-]{7,}$/.test(url)) url = `tel:${url.replace(/[^\d+]/g, '')}`;
      else if (!SAFE_URL.test(url)) url = `https://${url}`;
      if (had) document.execCommand('createLink', false, url);
      else document.execCommand('insertHTML', false, `<a href="${escT(url)}">${escT(url.replace(/^(mailto:|tel:)/, ''))}</a>&nbsp;`);
    } else if (/List$/.test(cmd)) {
      // Chrome puts the caret at the start of the new list item; keep it where it was.
      const at = caretChars();
      document.execCommand(cmd, false, null);
      if (at != null) setCaretChars(at);
    } else document.execCommand(cmd, false, null);
    if (cmd === 'removeFormat') document.execCommand('unlink', false, null);
    empty(); state();
  };
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  bar.addEventListener('click', (e) => { const b = e.target.closest('[data-cmd]'); if (b) run(b.dataset.cmd); });
  ed.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); run('link'); }
  });
  ed.addEventListener('paste', (e) => {
    const d = e.clipboardData; if (!d) return;
    e.preventDefault();
    const h = d.getData('text/html');
    document.execCommand('insertHTML', false, h ? sanitize(h) : fromText(d.getData('text/plain')));
  });
  ed.addEventListener('input', empty);
  ['keyup', 'mouseup', 'focus', 'blur'].forEach(ev => ed.addEventListener(ev, state));
  document.addEventListener('selectionchange', () => { if (document.activeElement === ed) state(); });
  if (html) set(html); else set(text, true);
  return {
    el: ed,
    html: () => { const h = sanitize(ed.innerHTML); return toText(h) ? h : ''; },
    text: () => toText(ed.innerHTML),
    set: (v, isText) => set(v, isText),
    focus: () => { ed.focus(); const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); },
  };
}
if (typeof document !== 'undefined') css();
