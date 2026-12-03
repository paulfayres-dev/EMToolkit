// Animated particle rendering of the release: particles are advected along the modelled
// centreline at the transport wind speed (time-compressed) with Gaussian lateral spread σy(s)
// and coloured by the local modelled concentration band.

function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

export class Particles {
  constructor(canvas, map) {
    this.cvs = canvas; this.map = map; this.g = canvas.getContext('2d');
    this.on = true; this.parts = []; this.result = null;
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    if ('ResizeObserver' in window) new ResizeObserver(this.resize).observe(canvas.parentElement);
    this.resize();
    this.loop = this.loop.bind(this);
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }
  resize() {
    const r = this.cvs.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    this.cvs.width = r.width * d; this.cvs.height = r.height * d; this.dpr = d;
  }
  set(result, frame, levels) {
    this.result = result && result.kind === 'plume' ? result : null;
    this.frame = frame;
    this.levels = [...(levels || [])].sort((a, b) => b.value - a.value);
    this.parts = [];
    this.simT = 0;
    if (!this.result) return;
    const pts = result.traj.pts;
    this.sEnd = pts[pts.length - 1].s;
    // time compression: traverse the plume in ≈ 14 s of screen time
    const u = result.profile.useDense ? result.profile.u10 : result.profile.uPlume;
    this.u = u;
    this.timeScale = (this.sEnd / u) / 14;
    this.n = Math.min(2600, 700 + Math.round(this.sEnd / 8));
    this.inst = result.src.instantaneous;
    if (this.inst) {
      for (let i = 0; i < this.n; i++) this.parts.push(this.spawn(true));
    }
  }
  spawn(inst) {
    return { s: inst ? Math.abs(gauss()) * 4 : Math.random() * 2, z: gauss(), dz: gauss() * 0.15, age: 0, jitter: 0.75 + Math.random() * 0.5, life: 0.75 + Math.random() * 0.5 };
  }
  colorFor(ppm) {
    for (const l of this.levels) if (ppm >= l.value) return l.color;
    return ppm >= this.levels[this.levels.length - 1].value / 10 ? '#7fb4ff' : null;
  }
  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cvs.width, this.cvs.height);
    if (!this.on || !this.result) return;
    const r = this.result;
    const pts = r.traj.pts, ds = r.traj.ds;
    const simDt = dt * this.timeScale;
    this.simT += simDt;
    const emitting = !this.inst && (this.simT < r.src.duration || r.src.duration >= 3000);
    if (emitting) {
      const rate = this.n / 14 * 1.0;
      let k = rate * dt; while (k > 0) { if (Math.random() < k) this.parts.push(this.spawn(false)); k -= 1; }
    }
    if (this.inst && this.parts.length === 0) { this.simT = 0; for (let i = 0; i < this.n; i++) this.parts.push(this.spawn(true)); }
    if (!this.inst && !emitting && this.parts.length === 0) this.simT = 0;
    g.globalCompositeOperation = 'lighter';
    const dpr = this.dpr;
    const alive = [];
    for (const p of this.parts) {
      p.s += this.u * simDt * p.jitter;
      p.z += p.dz * dt; p.dz += gauss() * dt * 0.6; p.dz *= 0.98;
      if (p.s > this.sEnd * p.life * 1.15) continue;
      alive.push(p);
      const k = Math.min(pts.length - 2, Math.floor(p.s / ds));
      const a = pts[k], b = pts[k + 1];
      const t = (p.s - a.s) / ds;
      const e0 = a.e + (b.e - a.e) * t, n0 = a.n + (b.n - a.n) * t;
      const dx = b.e - a.e, dy = b.n - a.n, L = Math.hypot(dx, dy) || 1;
      const at = r.profile.at(Math.max(p.s, 1));
      const off = p.z * at.sy;
      const e = e0 - dy / L * off, n = n0 + dx / L * off;
      const ppm = r.profile.toPpm(at.c) * Math.exp(-(p.z * p.z) / 2);
      const col = this.colorFor(ppm);
      if (!col) continue;
      const [lon, lat] = this.frame.toLngLat(e, n);
      const sp = this.map.project([lon, lat]);
      const fade = Math.min(1, p.s / 20) * Math.max(0, 1 - p.s / (this.sEnd * p.life * 1.15));
      g.globalAlpha = 0.55 * fade;
      g.fillStyle = col;
      g.beginPath();
      g.arc(sp.x * dpr, sp.y * dpr, 1.6 * dpr, 0, Math.PI * 2);
      g.fill();
    }
    this.parts = alive;
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
}
