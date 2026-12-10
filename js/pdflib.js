// A small PDF writer with no dependencies, for documents the toolkit prints:
// US Letter, 1 inch margins, the two base-14 Helvetica faces (nothing to
// embed), WinAnsi encoding so the section sign prints, word wrap from the
// published Helvetica widths, a header line and a diagonal watermark on every
// page, and "Page n of N" at the foot. Pure: it returns the file as a string
// of single-byte characters; pdfBytes() turns that into bytes to download.
//
// Written for the Declarations page after the one in the old Wildland Fire
// tool. Paragraphs are lists of runs: { t: text, b: bold }.

export const PAGE = { w: 612, h: 792, margin: 72 };

// Helvetica and Helvetica-Bold advance widths for ASCII 32 to 126 (1/1000 em).
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters outside ASCII that WinAnsi can print, and plain stand-ins for the rest.
const WIN = { '§': '\\247', '\u00a0': ' ', '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '-' };

/** Plain ASCII form of a string as it will print (used for widths). */
const printable = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, c => c === '§' ? '§' : (WIN[c] && !WIN[c].startsWith('\\') ? WIN[c] : '?'));
const charW = (ch, bold) => { const c = ch.charCodeAt(0); return c >= 32 && c <= 126 ? (bold ? HELB : HELV)[c - 32] : 556; };
/** Width in points of `s` at `size` in Helvetica (bold or not). */
export function textWidth(s, size, bold = false) { let w = 0; for (const ch of printable(s)) w += charW(ch, bold); return w * size / 1000; }
/** Escape text for a PDF string literal in WinAnsi. */
export const pdfEscape = (s) => printable(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/§/g, '\\247');

/** Wrap runs of { t, b } into lines of runs no wider than maxW points. */
export function wrap(runs, size, maxW) {
  const lines = []; let line = [], w = 0;
  for (const run of runs) {
    for (const word of String(run.t ?? '').split(/(\s+)/)) {
      if (!word) continue;
      if (/^\s+$/.test(word)) { if (line.length) { line.push({ t: ' ', b: run.b }); w += textWidth(' ', size, run.b); } continue; }
      const ww = textWidth(word, size, run.b);
      if (w + ww > maxW && line.length) {
        while (line.length && line[line.length - 1].t === ' ') line.pop();
        lines.push(line); line = []; w = 0;
      }
      line.push({ t: word, b: run.b }); w += ww;
    }
  }
  while (line.length && line[line.length - 1].t === ' ') line.pop();
  if (line.length) lines.push(line);
  return lines;
}

const rgb = (c = [0, 0, 0]) => c.map(x => (+x).toFixed(3)).join(' ');

/**
 * Build a PDF. `paras` is a list of { runs, align: 'left'|'center', size, gap }
 * (a { gap: n } entry is blank space). `headers` print at the top of every
 * page ({ text, color: [r,g,b] 0 to 1, size }); `watermark` ({ text, color,
 * size }) is drawn diagonally under the text on every page; `footer` adds
 * "Page n of N". Returns the file as a string of single-byte characters.
 */
export function buildPdf({ paras = [], title = '', size = 11, lead = 15.5, headers = [], watermark = null, footer = true } = {}) {
  const { w: PW, h: PH, margin: M } = PAGE, MAXW = PW - M * 2;
  const top = PH - M - (headers.length ? headers.length * 14 : 0);
  const pages = []; let ops = [], y = top;
  const newPage = () => { pages.push(ops); ops = []; y = top; };
  for (const p of paras) {
    if (p.gap) { y -= p.gap; continue; }
    const sz = p.size || size, ld = p.lead || (sz > size ? sz * 1.4 : lead);
    for (const line of wrap(p.runs || [], sz, MAXW)) {
      if (y < M + ld) newPage();
      let x = M;
      if (p.align === 'center') x = (PW - line.reduce((a, r) => a + textWidth(r.t, sz, r.b), 0)) / 2;
      for (const r of line) {
        ops.push(`BT /${r.b ? 'F2' : 'F1'} ${sz} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscape(r.t)}) Tj ET`);
        x += textWidth(r.t, sz, r.b);
      }
      y -= ld;
    }
    y -= p.after ?? 5;
  }
  if (ops.length || !pages.length) pages.push(ops);

  const N = pages.length;
  const chrome = (i) => {
    const out = [];
    if (watermark?.text) {
      const s = watermark.size || 72, tw = textWidth(watermark.text, s, true), a = Math.PI / 5;
      const cos = Math.cos(a).toFixed(5), sin = Math.sin(a).toFixed(5);
      const cx = PW / 2 - tw / 2 * Math.cos(a), cy = PH / 2 - tw / 2 * Math.sin(a);
      out.push(`q ${rgb(watermark.color || [0.93, 0.66, 0.62])} rg BT /F2 ${s} Tf ${cos} ${sin} -${sin} ${cos} ${cx.toFixed(2)} ${cy.toFixed(2)} Tm (${pdfEscape(watermark.text)}) Tj ET Q`);
    }
    headers.forEach((h, k) => {
      const s = h.size || 10, tw = textWidth(h.text, s, true);
      out.push(`q ${rgb(h.color || [0.75, 0.1, 0.1])} rg BT /F2 ${s} Tf 1 0 0 1 ${((PW - tw) / 2).toFixed(2)} ${(PH - M / 2 - k * 14).toFixed(2)} Tm (${pdfEscape(h.text)}) Tj ET Q`);
    });
    if (footer) { const t = `Page ${i + 1} of ${N}`, tw = textWidth(t, 9); out.push(`q 0.35 0.35 0.35 rg BT /F1 9 Tf 1 0 0 1 ${((PW - tw) / 2).toFixed(2)} ${(M / 2).toFixed(2)} Tm (${t}) Tj ET Q`); }
    return out;
  };

  // Objects: 1 regular font, 2 bold font, then a content and a page per page,
  // then the page tree, the document info and the catalog.
  const objs = [];
  const add = (o) => { objs.push(o); return objs.length; };
  const F1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const F2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesId = 2 + N * 2 + 1;
  const kids = pages.map((pageOps, i) => {
    const content = [...chrome(i), '0 g', ...pageOps].join('\n');
    const cid = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${F1} 0 R /F2 ${F2} 0 R >> >> /Contents ${cid} 0 R >>`);
  });
  const pagesObj = add(`<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${N} >>`);
  if (pagesObj !== pagesId) throw new Error('PDF object numbering');
  const info = add(`<< /Title (${pdfEscape(title)}) /Producer (EM Toolkit) >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** The PDF string as bytes, ready for a Blob. */
export function pdfBytes(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; }
