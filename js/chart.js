// Minimal canvas time-series chart (log or linear y) for point-of-interest exposure.
export function drawSeries(canvas, series, { levels = [], unit = 'ppm', tMax } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 340, H = canvas.clientHeight || 170;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  const padL = 44, padR = 10, padT = 10, padB = 24;
  const all = series.flatMap(s => s.data.map(p => p.c)).filter(v => v > 0);
  const tm = tMax ?? Math.max(...series.flatMap(s => s.data.map(p => p.t)));
  let ymax = Math.max(...all, ...levels.map(l => l.value)) * 1.4;
  let ymin = Math.max(Math.min(...levels.map(l => l.value)) / 20, ymax / 1e5);
  if (!isFinite(ymax) || ymax <= 0) { ymax = 1; ymin = 0.001; }
  const ly = (v) => padT + (H - padT - padB) * (1 - (Math.log10(Math.max(v, ymin)) - Math.log10(ymin)) / (Math.log10(ymax) - Math.log10(ymin)));
  const lx = (t) => padL + (W - padL - padR) * t / tm;
  // grid
  g.strokeStyle = 'rgba(140,170,210,0.12)'; g.fillStyle = '#8b9bb0'; g.font = '10px JetBrains Mono, monospace'; g.lineWidth = 1;
  for (let e = Math.ceil(Math.log10(ymin)); e <= Math.floor(Math.log10(ymax)); e++) {
    const y = ly(10 ** e);
    g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    g.textAlign = 'right'; g.fillText(fmt(10 ** e), padL - 5, y + 3);
  }
  const tStep = tm > 2400 ? 600 : tm > 900 ? 300 : 60;
  g.textAlign = 'center';
  for (let t = 0; t <= tm + 1; t += tStep) { const x = lx(t); g.beginPath(); g.moveTo(x, padT); g.lineTo(x, H - padB); g.stroke(); g.fillText(`${Math.round(t / 60)}`, x, H - 8); }
  g.textAlign = 'left'; g.fillText('min', W - padR - 18, H - 8);
  // LOC lines
  for (const l of levels) {
    const y = ly(l.value);
    g.strokeStyle = l.color; g.setLineDash([4, 4]); g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
  }
  // series
  for (const s of series) {
    g.strokeStyle = s.color; g.lineWidth = 2; g.shadowColor = s.color; g.shadowBlur = 6;
    g.beginPath();
    s.data.forEach((p, i) => { const x = lx(p.t), y = ly(p.c); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke(); g.shadowBlur = 0;
    if (s.fill) {
      g.lineTo(lx(s.data[s.data.length - 1].t), H - padB); g.lineTo(lx(0), H - padB); g.closePath();
      const gr = g.createLinearGradient(0, padT, 0, H - padB); gr.addColorStop(0, s.color + '55'); gr.addColorStop(1, s.color + '00');
      g.fillStyle = gr; g.fill();
    }
  }
  g.fillStyle = '#8b9bb0'; g.textAlign = 'left'; g.fillText(unit, 4, padT + 8);
}
function fmt(v) { return v >= 1000 ? `${v / 1000}k` : v >= 1 ? `${v}` : v.toPrecision(1); }

/** Wind sparkline for hourly weather records with a cursor at index idx. */
export function drawWindSpark(canvas, recs, idx, speedUnit) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 360, H = canvas.clientHeight || 64;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  const max = Math.max(...recs.map(r => r.gust ?? r.u10), 1) * 1.15;
  const x = (i) => 6 + (W - 12) * i / (recs.length - 1), y = (v) => H - 14 - (H - 22) * v / max;
  g.fillStyle = 'rgba(76,201,240,0.08)'; g.beginPath(); g.moveTo(x(0), H - 14);
  recs.forEach((r, i) => g.lineTo(x(i), y(r.gust ?? r.u10))); g.lineTo(x(recs.length - 1), H - 14); g.fill();
  g.strokeStyle = '#4cc9f0'; g.lineWidth = 1.6; g.beginPath(); recs.forEach((r, i) => i ? g.lineTo(x(i), y(r.u10)) : g.moveTo(x(i), y(r.u10))); g.stroke();
  // direction ticks every 3 h
  g.strokeStyle = 'rgba(230,237,245,0.6)'; g.lineWidth = 1;
  recs.forEach((r, i) => {
    if (i % 3) return;
    const a = (r.dirFrom + 180) * Math.PI / 180, cx = x(i), cy = H - 6;
    g.beginPath(); g.moveTo(cx - 4 * Math.sin(a), cy + 4 * Math.cos(a)); g.lineTo(cx + 4 * Math.sin(a), cy - 4 * Math.cos(a)); g.stroke();
  });
  // cursor
  g.strokeStyle = '#ffd60a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x(idx), 4); g.lineTo(x(idx), H - 12); g.stroke();
  g.fillStyle = '#8b9bb0'; g.font = '9.5px JetBrains Mono, monospace';
  g.fillText(`${speedUnit(max / 1.15)} max`, 8, 11);
}
