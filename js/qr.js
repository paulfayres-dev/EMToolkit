// A small QR code encoder (byte mode, UTF-8), written for EM Toolkit.
//
// The error correction block table, alignment pattern positions and the mask
// penalty rule follow qrcode-generator by Kazuhiko Arase, so this encoder makes
// the same symbol as vendor/qrcode.js for the same text (the tests check that).
//
// Portions: QR Code Generator for JavaScript
// Copyright (c) 2009 Kazuhiko Arase
// URL: http://www.d-project.com/
// Licensed under the MIT license:
//   http://www.opensource.org/licenses/mit-license.php
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions: The above copyright
// notice and this permission notice shall be included in all copies or
// substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
// WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
//
// The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

// [count, total, data] groups per version (1 to 40) and level (L, M, Q, H).
const RS = '1,26,19;1,26,16;1,26,13;1,26,9;1,44,34;1,44,28;1,44,22;1,44,16;1,70,55;1,70,44;2,35,17;2,35,13;1,100,80;2,50,32;2,50,24;4,25,9;1,134,108;2,67,43;2,33,15,2,34,16;2,33,11,2,34,12;2,86,68;4,43,27;4,43,19;4,43,15;2,98,78;4,49,31;2,32,14,4,33,15;4,39,13,1,40,14;2,121,97;2,60,38,2,61,39;4,40,18,2,41,19;4,40,14,2,41,15;2,146,116;3,58,36,2,59,37;4,36,16,4,37,17;4,36,12,4,37,13;2,86,68,2,87,69;4,69,43,1,70,44;6,43,19,2,44,20;6,43,15,2,44,16;4,101,81;1,80,50,4,81,51;4,50,22,4,51,23;3,36,12,8,37,13;2,116,92,2,117,93;6,58,36,2,59,37;4,46,20,6,47,21;7,42,14,4,43,15;4,133,107;8,59,37,1,60,38;8,44,20,4,45,21;12,33,11,4,34,12;3,145,115,1,146,116;4,64,40,5,65,41;11,36,16,5,37,17;11,36,12,5,37,13;5,109,87,1,110,88;5,65,41,5,66,42;5,54,24,7,55,25;11,36,12,7,37,13;5,122,98,1,123,99;7,73,45,3,74,46;15,43,19,2,44,20;3,45,15,13,46,16;1,135,107,5,136,108;10,74,46,1,75,47;1,50,22,15,51,23;2,42,14,17,43,15;5,150,120,1,151,121;9,69,43,4,70,44;17,50,22,1,51,23;2,42,14,19,43,15;3,141,113,4,142,114;3,70,44,11,71,45;17,47,21,4,48,22;9,39,13,16,40,14;3,135,107,5,136,108;3,67,41,13,68,42;15,54,24,5,55,25;15,43,15,10,44,16;4,144,116,4,145,117;17,68,42;17,50,22,6,51,23;19,46,16,6,47,17;2,139,111,7,140,112;17,74,46;7,54,24,16,55,25;34,37,13;4,151,121,5,152,122;4,75,47,14,76,48;11,54,24,14,55,25;16,45,15,14,46,16;6,147,117,4,148,118;6,73,45,14,74,46;11,54,24,16,55,25;30,46,16,2,47,17;8,132,106,4,133,107;8,75,47,13,76,48;7,54,24,22,55,25;22,45,15,13,46,16;10,142,114,2,143,115;19,74,46,4,75,47;28,50,22,6,51,23;33,46,16,4,47,17;8,152,122,4,153,123;22,73,45,3,74,46;8,53,23,26,54,24;12,45,15,28,46,16;3,147,117,10,148,118;3,73,45,23,74,46;4,54,24,31,55,25;11,45,15,31,46,16;7,146,116,7,147,117;21,73,45,7,74,46;1,53,23,37,54,24;19,45,15,26,46,16;5,145,115,10,146,116;19,75,47,10,76,48;15,54,24,25,55,25;23,45,15,25,46,16;13,145,115,3,146,116;2,74,46,29,75,47;42,54,24,1,55,25;23,45,15,28,46,16;17,145,115;10,74,46,23,75,47;10,54,24,35,55,25;19,45,15,35,46,16;17,145,115,1,146,116;14,74,46,21,75,47;29,54,24,19,55,25;11,45,15,46,46,16;13,145,115,6,146,116;14,74,46,23,75,47;44,54,24,7,55,25;59,46,16,1,47,17;12,151,121,7,152,122;12,75,47,26,76,48;39,54,24,14,55,25;22,45,15,41,46,16;6,151,121,14,152,122;6,75,47,34,76,48;46,54,24,10,55,25;2,45,15,64,46,16;17,152,122,4,153,123;29,74,46,14,75,47;49,54,24,10,55,25;24,45,15,46,46,16;4,152,122,18,153,123;13,74,46,32,75,47;48,54,24,14,55,25;42,45,15,32,46,16;20,147,117,4,148,118;40,75,47,7,76,48;43,54,24,22,55,25;10,45,15,67,46,16;19,148,118,6,149,119;18,75,47,31,76,48;34,54,24,34,55,25;20,45,15,61,46,16'.split(';').map(r => r.split(',').map(Number));
const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const LEVEL_ROW = { L: 0, M: 1, Q: 2, H: 3 };

function blocks(ver, ecl) {
  const r = RS[(ver - 1) * 4 + LEVEL_ROW[ecl]], out = [];
  for (let i = 0; i < r.length; i += 3) for (let k = 0; k < r[i]; k++) out.push({ total: r[i + 1], data: r[i + 2] });
  return out;
}
const dataCapacity = (ver, ecl) => blocks(ver, ecl).reduce((n, b) => n + b.data, 0);

// ── Galois field GF(256) with the QR polynomial 0x11d ──────────────────
const EXP = new Array(256), LOG = new Array(256);
for (let i = 0, x = 1; i < 256; i++) { EXP[i] = x; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 0; i < 255; i++) LOG[EXP[i]] = i;
const gmul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function generator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= gmul(g[j], EXP[i]); }
    g = next;
  }
  return g;
}
function ecBytes(data, n) {
  const g = generator(n), res = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ res[0];
    res.shift(); res.push(0);
    for (let j = 0; j < n; j++) res[j] ^= gmul(g[j + 1], f);
  }
  return res;
}

const utf8 = (s) => [...new TextEncoder().encode(String(s ?? ''))];
const lenBits = (ver) => (ver < 10 ? 8 : 16);

/** The data and error correction codewords, interleaved, for a version and level. */
export function codewords(bytes, ver, ecl) {
  const bs = blocks(ver, ecl), cap = dataCapacity(ver, ecl) * 8, bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, lenBits(ver));
  for (const b of bytes) put(b, 8);
  if (bits.length > cap) throw new Error('Too much text for a QR code.');
  if (bits.length + 4 <= cap) put(0, 4);
  while (bits.length % 8) bits.push(0);
  for (let p = 0; bits.length < cap; p ^= 1) put(p ? 0x11 : 0xec, 8);
  const all = [];
  for (let i = 0; i < bits.length; i += 8) all.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  let off = 0; const dc = [], ec = [];
  for (const b of bs) { const d = all.slice(off, off + b.data); off += b.data; dc.push(d); ec.push(ecBytes(d, b.total - b.data)); }
  const out = [], md = Math.max(...dc.map(d => d.length)), me = Math.max(...ec.map(e => e.length));
  for (let i = 0; i < md; i++) for (const d of dc) if (i < d.length) out.push(d[i]);
  for (let i = 0; i < me; i++) for (const e of ec) if (i < e.length) out.push(e[i]);
  return out;
}

/** Smallest version (1 to 40) that holds this many bytes at this level. */
export function pickVersion(nBytes, ecl = 'M') {
  for (let v = 1; v <= 40; v++) if (4 + lenBits(v) + nBytes * 8 <= dataCapacity(v, ecl) * 8) return v;
  throw new Error('Too much text for a QR code.');
}

const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118], [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134], [6, 34, 60, 86, 112, 138], [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146], [6, 30, 54, 78, 102, 126, 150], [6, 24, 50, 76, 102, 128, 154], [6, 28, 54, 80, 106, 132, 158], [6, 32, 58, 84, 110, 136, 162], [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170]];
const digits = (x) => { let n = 0; while (x) { n++; x >>>= 1; } return n; };
/** The 15 format bits for a level and mask (BCH code, masked with 101010000010010). */
export function formatBits(ecl, mask) {
  const data = (LEVEL_BITS[ecl] << 3) | mask, G = 0x537;
  let d = data << 10;
  while (digits(d) - digits(G) >= 0) d ^= G << (digits(d) - digits(G));
  return ((data << 10) | d) ^ 0x5412;
}
/** The 18 version bits (versions 7 and up). */
export function versionBits(ver) {
  const G = 0x1f25; let d = ver << 12;
  while (digits(d) - digits(G) >= 0) d ^= G << (digits(d) - digits(G));
  return (ver << 12) | d;
}
const MASKS = [
  (i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => (i * j) % 2 + (i * j) % 3 === 0,
  (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0, (i, j) => ((i * j) % 3 + (i + j) % 2) % 2 === 0,
];

function build(ver, ecl, data, mask, test) {
  const n = ver * 4 + 17, m = Array.from({ length: n }, () => new Array(n).fill(null));
  const finder = (row, col) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      if (row + r < 0 || row + r >= n || col + c < 0 || col + c >= n) continue;
      m[row + r][col + c] = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
    }
  };
  finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
  const pos = ALIGN[ver - 1];
  for (const row of pos) for (const col of pos) {
    if (m[row][col] != null) continue;
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) m[row + r][col + c] = r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
  }
  for (let i = 8; i < n - 8; i++) { if (m[i][6] == null) m[i][6] = i % 2 === 0; if (m[6][i] == null) m[6][i] = i % 2 === 0; }
  const fb = formatBits(ecl, mask);
  for (let i = 0; i < 15; i++) {
    const on = !test && ((fb >> i) & 1) === 1;
    if (i < 6) m[i][8] = on; else if (i < 8) m[i + 1][8] = on; else m[n - 15 + i][8] = on;
    if (i < 8) m[8][n - i - 1] = on; else if (i < 9) m[8][15 - i] = on; else m[8][14 - i] = on;
  }
  m[n - 8][8] = !test;
  if (ver >= 7) {
    const vb = versionBits(ver);
    for (let i = 0; i < 18; i++) { const on = !test && ((vb >> i) & 1) === 1; m[Math.floor(i / 3)][(i % 3) + n - 11] = on; m[(i % 3) + n - 11][Math.floor(i / 3)] = on; }
  }
  const mf = MASKS[mask];
  let inc = -1, row = n - 1, bit = 7, byte = 0;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        if (m[row][col - c] == null) {
          let dark = byte < data.length && ((data[byte] >>> bit) & 1) === 1;
          if (mf(row, col - c)) dark = !dark;
          m[row][col - c] = dark;
          if (--bit === -1) { byte++; bit = 7; }
        }
      }
      row += inc;
      if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
    }
  }
  return m;
}

/** Penalty score for a finished symbol (the rule qrcode-generator uses to pick a mask). */
export function penalty(m) {
  const n = m.length; let p = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let same = 0; const d = m[r][c];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if ((!dr && !dc) || r + dr < 0 || r + dr >= n || c + dc < 0 || c + dc >= n) continue;
      if (m[r + dr][c + dc] === d) same++;
    }
    if (same > 5) p += 3 + same - 5;
  }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const k = m[r][c] + m[r + 1][c] + m[r][c + 1] + m[r + 1][c + 1];
    if (k === 0 || k === 4) p += 3;
  }
  const pat = (g) => g(0) && !g(1) && g(2) && g(3) && g(4) && !g(5) && g(6);
  for (let r = 0; r < n; r++) for (let c = 0; c < n - 6; c++) if (pat(k => m[r][c + k])) p += 40;
  for (let c = 0; c < n; c++) for (let r = 0; r < n - 6; r++) if (pat(k => m[r + k][c])) p += 40;
  let dark = 0; for (const row of m) for (const x of row) if (x) dark++;
  return p + (Math.abs((100 * dark) / n / n - 50) / 5) * 10;
}

/**
 * Encode text as a QR code. Returns { size, version, ecl, mask, modules } where
 * modules[row][col] is true for a dark module. Options: ecl ('L','M','Q','H'),
 * version (1 to 40, default the smallest that fits), mask (0 to 7, default best).
 */
export function encode(text, { ecl = 'M', version = 0, mask = null } = {}) {
  if (!LEVEL_BITS.hasOwnProperty(ecl)) throw new Error('Unknown error correction level.');
  const bytes = utf8(text), ver = version || pickVersion(bytes.length, ecl);
  const data = codewords(bytes, ver, ecl);
  let best = mask;
  if (best == null) {
    let low = Infinity;
    for (let k = 0; k < 8; k++) { const s = penalty(build(ver, ecl, data, k, true)); if (s < low) { low = s; best = k; } }
  }
  const modules = build(ver, ecl, data, best, false);
  return { size: modules.length, version: ver, ecl, mask: best, modules };
}

/** An SVG drawing of the code, black on white with a quiet zone of `margin` modules. */
export function toSvg(qr, { cell = 4, margin = 4, title = '' } = {}) {
  const n = qr.size + margin * 2, px = n * cell; let d = '';
  qr.modules.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + margin} ${r + margin}h1v1h-1z`; }));
  const t = String(title).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img"${t ? ` aria-label="${t}"` : ''}>${t ? `<title>${t}</title>` : ''}<rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
