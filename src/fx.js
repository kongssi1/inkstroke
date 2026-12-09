import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Closest distance between 2D segments p1-q1 and p2-q2 (uses .x/.y).
export function segSeg(p1, q1, p2, q2) {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d2x = q2.x - p2.x, d2y = q2.y - p2.y;
  const rx = p1.x - p2.x, ry = p1.y - p2.y;
  const a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y, f = d2x * rx + d2y * ry;
  let s, t;
  if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
  else if (a <= 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1x * d2x + d1y * d2y, den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const x1 = p1.x + d1x * s, y1 = p1.y + d1y * s, x2 = p2.x + d2x * t, y2 = p2.y + d2y * t;
  return { d: Math.hypot(x1 - x2, y1 - y2), x: (x1 + x2) / 2, y: (y1 + y2) / 2, s };
}

// A sumi-e splash painted onto a 2D canvas: a wash that bled into the paper, a heavy blob with a
// ragged edge, tapered spikes flung along the blow (dx, dy) each ending in a drop, and a spray of
// droplets that shrink with distance. R is the blob's radius in canvas pixels.
export function inkSplash(ctx, cx, cy, R, dx = 0, dy = 0, alpha = 0.9, rgb = '18,16,15') {
  const L = Math.hypot(dx, dy); if (L > 1e-6) { dx /= L; dy /= L; } else { const a = Math.random() * 6.283; dx = Math.cos(a); dy = Math.sin(a); }
  const base = Math.atan2(dy, dx), rnd = Math.random;
  const blob = (x, y, r, a, stretch = 1.25, n = 30) => {
    const ph = [rnd() * 6.3, rnd() * 6.3, rnd() * 6.3];
    const pt = (i) => {
      const t = (i / n) * Math.PI * 2;
      const k = 1 + 0.16 * Math.sin(3 * t + ph[0]) + 0.1 * Math.sin(5 * t + ph[1]) + 0.07 * Math.sin(9 * t + ph[2]) + (rnd() - 0.5) * 0.08;
      const lx = Math.cos(t) * r * k * stretch, ly = Math.sin(t) * r * k;
      return [x + lx * Math.cos(base) - ly * Math.sin(base), y + lx * Math.sin(base) + ly * Math.cos(base)];
    };
    ctx.fillStyle = `rgba(${rgb},${a})`; ctx.beginPath();
    let prev = pt(0); ctx.moveTo((prev[0] + pt(1)[0]) / 2, (prev[1] + pt(1)[1]) / 2);
    for (let i = 1; i <= n; i++) { const c = pt(i), nx = pt(i + 1); ctx.quadraticCurveTo(c[0], c[1], (c[0] + nx[0]) / 2, (c[1] + nx[1]) / 2); }
    ctx.closePath(); ctx.fill();
  };
  ctx.save();
  blob(cx + dx * R * 0.3, cy + dy * R * 0.3, R * 1.9, alpha * 0.14, 1.4); // the wash bled out into the paper
  blob(cx + dx * R * 0.15, cy + dy * R * 0.15, R * 1.3, alpha * 0.22, 1.3);
  blob(cx, cy, R, alpha);
  // spikes: mostly thrown along the blow, a few back
  const ns = 7 + (rnd() * 6 | 0);
  for (let i = 0; i < ns; i++) {
    const back = i < 2, a = base + (back ? Math.PI : 0) + (rnd() - 0.5) * (back ? 1.6 : 1.3);
    const len = R * (back ? 0.9 + rnd() : 1.4 + rnd() * 2.2), w = R * (0.16 + rnd() * 0.22), ca = Math.cos(a), sa = Math.sin(a);
    const x0 = cx + ca * R * 0.6, y0 = cy + sa * R * 0.6, x1 = cx + ca * (R * 0.6 + len), y1 = cy + sa * (R * 0.6 + len);
    ctx.fillStyle = `rgba(${rgb},${alpha * (0.85 + rnd() * 0.15)})`;
    ctx.beginPath(); ctx.moveTo(x0 - sa * w, y0 + ca * w);
    ctx.quadraticCurveTo((x0 + x1) / 2 - sa * w * 0.3, (y0 + y1) / 2 + ca * w * 0.3, x1, y1);
    ctx.quadraticCurveTo((x0 + x1) / 2 + sa * w * 0.3, (y0 + y1) / 2 - ca * w * 0.3, x0 + sa * w, y0 - ca * w);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x1 + ca * w * 0.6, y1 + sa * w * 0.6, w * (0.5 + rnd() * 0.5), 0, 7); ctx.fill();
  }
  // droplets: a spray along the blow, smaller the further they flew
  const nd = 26 + (rnd() * 26 | 0);
  for (let i = 0; i < nd; i++) {
    const a = base + (rnd() - 0.5) * (rnd() < 0.8 ? 1.4 : 5), d = R * (1.1 + rnd() ** 1.6 * 4.2);
    const r = Math.max(1, R * 0.14 * (1.4 - d / (R * 5.5)) * (0.4 + rnd()));
    ctx.fillStyle = `rgba(${rgb},${alpha * (0.6 + rnd() * 0.4)})`;
    ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.3, r, a, 0, 7); ctx.fill();
  }
  ctx.restore();
}

// Ink sprayed rather than splashed: a soft mist, dense at its heart and thinning out, thousands of
// fine specks thrown along (dx, dy), a few heavier drops, and (on a wall or the screen) runs of ink
// that drip down from the wettest part. R: the mist's radius in canvas pixels.
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * Math.random()); };
export function inkSpray(ctx, cx, cy, R, dx = 0, dy = 0, alpha = 0.9, rgb = '18,16,15', drips = true) {
  const L = Math.hypot(dx, dy); if (L > 1e-6) { dx /= L; dy /= L; } else { const a = Math.random() * 6.283; dx = Math.cos(a); dy = Math.sin(a); }
  const base = Math.atan2(dy, dx), rnd = Math.random;
  ctx.save();
  // the mist: an elongated soft cloud, a second smaller one where the can was closest
  for (const [k, a, off] of [[1.25, 0.55, 0.35], [0.7, 0.8, 0.1]]) {
    ctx.save(); ctx.translate(cx + dx * R * off, cy + dy * R * off); ctx.rotate(base); ctx.scale(1.55, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * k);
    g.addColorStop(0, `rgba(${rgb},${alpha * a})`); g.addColorStop(0.45, `rgba(${rgb},${alpha * a * 0.6})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * k, 0, 7); ctx.fill(); ctx.restore();
  }
  // the specks: spread round the heart, carried further along the spray
  const n = Math.min(2600, Math.round(R * R * 0.2 + 120));
  for (let i = 0; i < n; i++) {
    const along = gauss() * R * 0.75 + R * 0.5 * Math.abs(gauss()), across = gauss() * R * 0.62;
    const x = cx + dx * along - dy * across, y = cy + dy * along + dx * across, d = Math.hypot(along, across) / R;
    const r = Math.max(0.5, (1.9 - d * 0.6) * (0.3 + rnd() * rnd() * 1.6) * Math.max(1, R / 90));
    ctx.fillStyle = `rgba(${rgb},${alpha * Math.max(0.15, 1 - d * 0.35) * (0.5 + rnd() * 0.5)})`;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // a few heavier drops flung out past the mist
  for (let i = 0; i < 10 + rnd() * 12; i++) {
    const a = base + gauss() * 0.5, d = R * (1.3 + rnd() * 1.6), r = Math.max(1, R * (0.02 + rnd() * 0.04));
    ctx.fillStyle = `rgba(${rgb},${alpha * (0.7 + rnd() * 0.3)})`;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, 7); ctx.fill();
  }
  // runs: the ink gathers and drips straight down
  if (drips) for (let i = 0; i < 3 + rnd() * 5; i++) {
    const x = cx + dx * R * 0.3 + gauss() * R * 0.55, y = cy + dy * R * 0.3 + gauss() * R * 0.3, len = R * (0.4 + rnd() * rnd() * 2.4), w = Math.max(1.2, R * (0.025 + rnd() * 0.035));
    ctx.fillStyle = `rgba(${rgb},${alpha * 0.85})`;
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * 0.5, y + len * 0.6, x - w * 0.35, y + len);
    ctx.lineTo(x + w * 0.35, y + len); ctx.quadraticCurveTo(x + w * 0.5, y + len * 0.6, x + w, y); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y + len, w * 0.9, 0, 7); ctx.fill();
  }
  ctx.restore();
}

// Brush-stroke trail following a blade (base -> tip) in 3D, drawn as a fading strip.
export class Trail {
  constructor(scene, life = 0.16) {
    this.max = 28; this.life = life; this.s = []; this.rgb = [0.06, 0.05, 0.05];
    const n = this.max;
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }
  // colour of the stroke (lows slate, heavy blows red-black) and how long it lingers
  tint(rgb, life) { this.rgb = rgb; this.life = life; }
  push(b, t) {
    const prev = this.s[0];
    const cur = { b: b.clone(), d: t.clone().sub(b), age: 0 };
    if (prev) {
      const steps = Math.min(5, Math.ceil(prev.d.angleTo(cur.d) / 0.22));
      for (let i = 1; i < steps; i++) {
        const k = i / steps;
        const len = prev.d.length() * (1 - k) + cur.d.length() * k;
        const d = prev.d.clone().normalize().lerp(cur.d.clone().normalize(), k).normalize().multiplyScalar(len);
        this.s.unshift({ b: prev.b.clone().lerp(cur.b, k), d, age: prev.age * (1 - k) });
      }
    }
    this.s.unshift(cur);
    if (this.s.length > this.max) this.s.length = this.max;
  }
  update(dt) {
    for (const s of this.s) s.age += dt;
    while (this.s.length && this.s[this.s.length - 1].age > this.life) this.s.pop();
    const n = this.s.length;
    if (n < 2) { this.geo.setDrawRange(0, 0); return; }
    for (let i = 0; i < n; i++) {
      const s = this.s[i];
      this.pos.set([s.b.x + s.d.x * 0.35, s.b.y + s.d.y * 0.35, s.b.z + s.d.z * 0.35, s.b.x + s.d.x, s.b.y + s.d.y, s.b.z + s.d.z], i * 6);
      const fade = Math.max(0, 1 - s.age / this.life) * (1 - i / n);
      const [r, g, b] = this.rgb; this.col.set([r, g, b, fade * 0.08, r, g, b, fade * 0.85], i * 8);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }
}

// The arena floor: a paper disc that collects ink as the fight goes on.
export class Ground {
  constructor(scene, radius = 11, renderer = null) {
    this.R = radius; this.S = 1024; this.k = this.S / 2048; this.lastUp = 0;
    this.renderer = renderer; this.full = true; this.box = null; this.pos = new THREE.Vector2();
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = this.S;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }); // CPU-backed: cheap getImageData
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = this.S;
    this.level = 1;
    this.paintBase();
    this.clear();
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.tex.flipY = false; // canvas row r = texture row r, so a sub-rectangle can be copied in place
    const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 96), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = -1;
    scene.add(m); this.mesh = m;
    this.ppu = this.S / (radius * 2);
    this.dirty = true;
  }
  cx(x) { return (x + this.R) * this.ppu; }
  cy(z) { return (this.R - z) * this.ppu; } // flipY is off: canvas row 0 is v = 0, which is world z = +R
  touch(x0, y0, x1, y1) {
    const b = this.box;
    if (!b) this.box = [x0, y0, x1, y1];
    else { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); }
    this.dirty = true;
  }
  paintBase() {
    const c = this.base.getContext('2d'), S = 2048, h = S / 2, low = this.level > 1;
    c.clearRect(0, 0, S, S);
    c.save(); c.scale(this.k, this.k); // painted at 2048 units, stored at the real size
    let seed = low ? 17 : 5; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    if (low) { g.addColorStop(0, 'rgba(214,202,176,1)'); g.addColorStop(0.75, 'rgba(204,190,162,1)'); g.addColorStop(1, 'rgba(204,190,162,0)'); }
    else { const [R, G, B] = this.tint || [232, 222, 198]; g.addColorStop(0, `rgba(${R},${G},${B},1)`); g.addColorStop(0.75, `rgba(${R - 7},${G - 8},${B - 10},1)`); g.addColorStop(1, `rgba(${R - 7},${G - 8},${B - 10},0)`); }
    c.fillStyle = g; c.fillRect(0, 0, S, S);
    if (low) { // the floor below: old flagstones in a wash, their joints in dry ink
      c.strokeStyle = 'rgba(40,34,28,0.22)'; c.lineWidth = 5;
      for (let y = 0; y < S; y += 150) for (let x = (y / 150) % 2 ? 0 : -110; x < S; x += 220) { c.strokeRect(x + r() * 6, y + r() * 6, 215 + r() * 8, 146 + r() * 6); }
    }
    // dry brush rings: the painted edge of the duelling ground
    for (let i = 0; i < 260; i++) {
      const rad = h * (0.78 + r() * 0.1), a0 = r() * Math.PI * 2, len = 0.2 + r() * 0.8;
      c.strokeStyle = `rgba(25,22,20,${0.05 + r() * 0.2})`; c.lineWidth = 2 + r() * 10;
      c.beginPath(); c.arc(h, h, rad, a0, a0 + len); c.stroke();
    }
    // faint wash strokes across the floor
    for (let i = 0; i < 90; i++) {
      const x = r() * S, y = r() * S, l = 80 + r() * 380, a = (r() - 0.5) * 0.4;
      c.strokeStyle = `rgba(60,52,45,${0.03 + r() * 0.05})`; c.lineWidth = 4 + r() * 18;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    c.restore();
  }
  // the floor below, once the first one gave way (level 2), or the first floor again (level 1)
  // the stage's floor tint (r, g, b)
  setTint(rgb) { this.tint = rgb; this.paintBase(); this.clear(); }
  setLevel(level) { if (level === this.level) return; this.level = level; this.paintBase(); this.clear(); }
  // the floor cracks under a slam: ink fissures out from the spot, longer as it weakens
  crack(x, z, n) {
    const c = this.ctx, X = this.cx(x), Y = this.cy(z);
    c.save(); c.strokeStyle = 'rgba(16,14,12,0.8)'; c.lineCap = 'round';
    for (let k = 0; k < 5 + n * 3; k++) {
      let px = X, py = Y, a = Math.random() * Math.PI * 2;
      c.lineWidth = (1.5 + Math.random() * 2.5) * this.k * 2; c.beginPath(); c.moveTo(px, py);
      for (let j = 0; j < 3 + n * 2; j++) { a += (Math.random() - 0.5) * 0.8; px += Math.cos(a) * (6 + Math.random() * 10) * n; py += Math.sin(a) * (6 + Math.random() * 10) * n; c.lineTo(px, py); }
      c.stroke();
    }
    c.restore();
    this.full = true; this.dirty = true; // rare: a whole upload
  }
  clear() { this.ctx.clearRect(0, 0, this.S, this.S); this.ctx.drawImage(this.base, 0, 0); this.dirty = true; this.full = true; this.box = null; }
  blot(x, z, r, a) {
    const c = this.ctx;
    c.fillStyle = `rgba(18,16,15,${a})`;
    c.beginPath();
    const n = 14, R = r * this.ppu, X = this.cx(x), Y = this.cy(z);
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2, rr = R * (0.8 + Math.random() * 0.35);
      const px = X + Math.cos(t) * rr, py = Y + Math.sin(t) * rr;
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath(); c.fill();
    this.touch(X - R * 1.2, Y - R * 1.2, X + R * 1.2, Y + R * 1.2);
  }
  // a splash on the floor below an impact, thrown in direction (dx, dz)
  splat(x, z, dx, dz, power = 1) {
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    for (let i = 0; i < 3; i++) this.blot(x + dx * 0.4 + (Math.random() - 0.5) * 0.4, z + dz * 0.4 + (Math.random() - 0.5) * 0.4, 0.2 * power, 0.05);
    const n = Math.round(8 + 10 * power);
    for (let i = 0; i < n; i++) {
      const d = 0.2 + Math.random() ** 1.5 * 1.4 * power, sp = (Math.random() - 0.5) * 1.1;
      const ex = dx * Math.cos(sp) - dz * Math.sin(sp), ez = dx * Math.sin(sp) + dz * Math.cos(sp);
      this.blot(x + ex * d, z + ez * d, 0.015 + Math.random() * 0.045, 0.45 + Math.random() * 0.45);
    }
    const c = this.ctx;
    c.save(); c.strokeStyle = 'rgba(18,16,15,0.6)'; c.lineCap = 'round';
    for (let i = 0; i < 3 * power; i++) {
      const sp = (Math.random() - 0.5) * 0.6, d = 0.4 + Math.random() * 0.8 * power;
      const ex = dx * Math.cos(sp) - dz * Math.sin(sp), ez = dx * Math.sin(sp) + dz * Math.cos(sp);
      c.lineWidth = (1 + Math.random() * 3) * this.k * 1.5;
      const ax = this.cx(x + ex * 0.3), ay = this.cy(z + ez * 0.3), bx = this.cx(x + ex * d), by = this.cy(z + ez * d);
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      this.touch(Math.min(ax, bx) - 4, Math.min(ay, by) - 4, Math.max(ax, bx) + 4, Math.max(ay, by) + 4);
    }
    c.restore();
  }
  drop(x, z, s) { this.blot(x, z, s * 0.9, 0.6); }
  // a big sumi-e splash on the floor (power 1: a heavy blow, 2+: a knockout)
  splash(x, z, dx, dz, power = 1) {
    const R = 0.22 * power * this.ppu, X = this.cx(x), Y = this.cy(z);
    inkSpray(this.ctx, X + dx * R * 1.2, Y - dz * R * 1.2, R * 1.6, dx, -dz, 0.55, '18,16,15', false); // a mist thrown on past it
    inkSplash(this.ctx, X, Y, R, dx, -dz, 0.92);
    this.touch(X - R * 6, Y - R * 6, X + R * 6, Y + R * 6);
  }
  // Send the changes to the GPU. A full upload of the canvas is slow, so after the first one
  // only the rectangle painted since the last upload is copied.
  update() {
    if (!this.dirty) return;
    const now = performance.now();
    if (now - this.lastUp < 50) return;
    this.lastUp = now; this.dirty = false;
    if (this.full || !this.renderer || !this.box) { this.tex.needsUpdate = true; this.full = false; this.box = null; return; }
    const S = this.S, b = this.box; this.box = null;
    const x0 = Math.max(0, Math.floor(b[0])), y0 = Math.max(0, Math.floor(b[1]));
    const x1 = Math.min(S, Math.ceil(b[2])), y1 = Math.min(S, Math.ceil(b[3]));
    if (x1 <= x0 || y1 <= y0) return;
    const img = this.ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
    const src = new THREE.DataTexture(img.data, img.width, img.height);
    this.pos.set(x0, y0);
    this.renderer.copyTextureToTexture(src, this.tex, null, this.pos);
  }
}


// ---------------------------------------------------------------- impact sprites
// Fighting-game impacts in ink: a hit is a spiky starburst (dark brush spikes, a red heart, a hot
// white core) with speed streaks thrown along the blow; a guard is a fan of slate shards with a pale
// flash; dust puffs off the floor. Drawn once to canvases, shown as sprites.
function spriteTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function starPath(ctx, cx, cy, n, rIn, rOut, r, jag = 0.5) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 + (r() - 0.5) * 0.12;
    const rr = i % 2 ? rIn * (0.7 + r() * 0.5) : rOut * (1 - jag + r() * jag);
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}
function srng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const TEX = {};
function textures() {
  if (TEX.star) return TEX;
  const S = 256, h = S / 2;
  TEX.star = [0, 1, 2].map((v) => spriteTex(S, (ctx) => {
    const r = srng(11 + v * 7);
    ctx.fillStyle = 'rgba(18,16,15,0.95)'; starPath(ctx, h, h, 11, h * 0.2, h * 0.98, r, 0.65); ctx.fill();
    ctx.fillStyle = '#b3261e'; starPath(ctx, h, h, 9, h * 0.14, h * 0.62, r, 0.5); ctx.fill();
    const g = ctx.createRadialGradient(h, h, 0, h, h, h * 0.3);
    g.addColorStop(0, 'rgba(255,252,240,1)'); g.addColorStop(0.6, 'rgba(255,240,200,0.9)'); g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; starPath(ctx, h, h, 7, h * 0.12, h * 0.34, r, 0.3); ctx.fill();
  }));
  TEX.light = [0, 1].map((v) => spriteTex(S, (ctx) => { // a light hit: a small sharp ink star
    const r = srng(41 + v * 5);
    ctx.fillStyle = 'rgba(18,16,15,0.95)'; starPath(ctx, h, h, 8, h * 0.16, h * 0.95, r, 0.55); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,236,1)'; starPath(ctx, h, h, 6, h * 0.08, h * 0.3, r, 0.3); ctx.fill();
  }));
  TEX.guard = spriteTex(S, (ctx) => { // a fan of shards around a pale flash
    const r = srng(5);
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.36 + (r() - 0.5) * 0.15, L = h * (0.6 + r() * 0.38), wd = 0.09 + r() * 0.05;
      ctx.fillStyle = i % 2 ? '#3c4a58' : '#1d242c';
      ctx.beginPath(); ctx.moveTo(h + Math.cos(a - wd) * h * 0.22, h + Math.sin(a - wd) * h * 0.22);
      ctx.lineTo(h + Math.cos(a) * L, h + Math.sin(a) * L); ctx.lineTo(h + Math.cos(a + wd) * h * 0.22, h + Math.sin(a + wd) * h * 0.22); ctx.fill();
    }
    const g = ctx.createRadialGradient(h, h, 0, h, h, h * 0.42);
    g.addColorStop(0, 'rgba(255,255,250,1)'); g.addColorStop(0.5, 'rgba(225,235,245,0.85)'); g.addColorStop(1, 'rgba(200,215,230,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  });
  TEX.streak = spriteTex(S, (ctx) => { // a tapered brush streak, pointing along +x
    ctx.fillStyle = 'rgba(18,16,15,0.95)';
    ctx.beginPath(); ctx.moveTo(4, h); ctx.quadraticCurveTo(S * 0.6, h - 9, S - 2, h); ctx.quadraticCurveTo(S * 0.6, h + 9, 4, h); ctx.fill();
  });
  TEX.spray = [0, 1, 2].map((v) => spriteTex(S, (ctx) => { // a spray along +x: ink, with red through it
    inkSpray(ctx, h * 0.8, h, h * 0.42, 1, 0, 0.95, '18,16,15', false);
    if (v) inkSpray(ctx, h * 0.95, h + (v - 1.5) * 18, h * 0.26, 1, (v - 1.5) * 0.4, 0.9, '179,38,30', false);
  }));
  TEX.dust = spriteTex(128, (ctx) => {
    const r = srng(3);
    for (let i = 0; i < 9; i++) {
      const x = 64 + (r() - 0.5) * 50, y = 64 + (r() - 0.5) * 40, rad = 18 + r() * 22;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(150,135,110,0.45)'); g.addColorStop(1, 'rgba(150,135,110,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    }
  });
  TEX.glint = spriteTex(128, (ctx) => { // a four-point glint
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 20);
    g.addColorStop(0, 'rgba(255,255,250,1)'); g.addColorStop(1, 'rgba(255,240,220,0)');
    ctx.fillStyle = '#b3261e';
    for (const [a, L] of [[0, 62], [Math.PI / 2, 62], [Math.PI / 4, 30], [-Math.PI / 4, 30]]) {
      ctx.save(); ctx.translate(64, 64); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(0, -5); ctx.lineTo(L, 0); ctx.lineTo(0, 5); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  });
  TEX.crack = spriteTex(S, (ctx) => { // seen from above: shock lines bursting out over the floor
    const r = srng(9); ctx.strokeStyle = 'rgba(18,16,15,0.9)'; ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (r() - 0.5) * 0.3, a0 = h * (0.15 + r() * 0.2), a1 = h * (0.55 + r() * 0.43);
      ctx.lineWidth = 3 + r() * 6; ctx.beginPath(); ctx.moveTo(h + Math.cos(a) * a0, h + Math.sin(a) * a0); ctx.lineTo(h + Math.cos(a) * a1, h + Math.sin(a) * a1); ctx.stroke();
    }
  });
  return TEX;
}

// Ink droplets (instanced billboards) and impact sprites.
export class FX {
  constructor(scene, ground, camera) {
    this.scene = scene; this.ground = ground; this.camera = camera;
    this.N = 600;
    this.im = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), new THREE.MeshBasicMaterial({ color: 0x121010 }), this.N);
    this.im.frustumCulled = false;
    this.im.count = 0;
    scene.add(this.im);
    this.p = [];
    this.rings = [];
    this.dummy = new THREE.Object3D();
    // pale sparks thrown off a guard: drawn over the bodies so a block always reads
    this.sm = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), new THREE.MeshBasicMaterial({ color: 0xfdf9ef, depthTest: false, transparent: true }), 200);
    this.sm.frustumCulled = false; this.sm.count = 0; this.sm.renderOrder = 7;
    scene.add(this.sm);
    this.sp = [];
    this.sprites = [];
    this.bolts = [];
    this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3();
  }
  // one sprite that pops in, grows a little and fades; vel moves it, rot spins it, ang aims a streak
  sprite(tex, pos, size, life, o = {}) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, rotation: o.ang ?? Math.random() * Math.PI * 2 });
    const sp = new THREE.Sprite(mat); sp.position.copy(pos); sp.renderOrder = o.order ?? 8;
    sp.center.set(o.cx ?? 0.5, 0.5);
    this.scene.add(sp);
    this.sprites.push({ sp, t: 0, life, size, sx: o.sx ?? 1, sy: o.sy ?? 1, grow: o.grow ?? 0.35, pop: o.pop ?? 0.04, vel: o.vel, flat: null });
  }
  // the screen-space angle of a world direction at a point (for streaks along a blow)
  screenAngle(pos, dir) {
    this.v.copy(pos).project(this.camera); this.v2.set(pos.x + dir.x, pos.y + (dir.y || 0), pos.z + dir.z).project(this.camera);
    return Math.atan2((this.v2.y - this.v.y), (this.v2.x - this.v.x) * this.camera.aspect);
  }
  // a hit: w 0 light, 1 medium, 2 heavy; red marks a counter hit or a big blow
  hit(pos, dir, w = 1, big = false) {
    const T = textures(), size = [0.6, 0.85, 1.2][w] * (big ? 1.25 : 1);
    this.sprite(w === 0 && !big ? T.light[Math.random() * 2 | 0] : T.star[Math.random() * 3 | 0], pos, size, [0.12, 0.16, 0.22][w]);
    if (big) this.sprite(T.glint, pos, size * 1.6, 0.2, { grow: 0.6, ang: Math.random() * 0.4 });
    const ang = this.screenAngle(pos, dir), n = [3, 5, 8][w] + (big ? 3 : 0);
    // ink sprayed out along the blow (red through it for the heavy and the counter hits)
    if (w > 0 || big) this.sprite(T.spray[w === 2 || big ? 1 + (Math.random() * 2 | 0) : 0], pos, size * (1.5 + w * 0.3), 0.3 + w * 0.08, { ang, cx: 0.3, grow: 0.45, pop: 0.03, order: 7 });
    for (let i = 0; i < n; i++) {
      const a = ang + (Math.random() - 0.5) * 1.1, sp = 3 + Math.random() * 4;
      const sv = (Math.random() - 0.5) * 1.1, cx = Math.cos(sv), sn = Math.sin(sv);
      this.sprite(T.streak, pos, 0.5 + Math.random() * 0.5 * (w + 1), 0.1 + Math.random() * 0.08,
        { ang: a, sx: 1, cx: 0, grow: 0.2, pop: 0.02, vel: { x: (dir.x * cx - dir.z * sn) * sp, y: (Math.random() - 0.3) * 2, z: (dir.x * sn + dir.z * cx) * sp } });
    }
  }
  // a guard: a fan of slate shards facing the attacker and a pale flash, splinters thrown back
  guard(pos, dir, w = 1) {
    const T = textures(), size = [0.7, 0.9, 1.25][w];
    const back = { x: -dir.x, z: -dir.z }, ang = this.screenAngle(pos, back);
    this.sprite(T.guard, pos, size, [0.12, 0.15, 0.2][w], { ang: ang - Math.PI / 2, grow: 0.25 });
    for (let i = 0; i < 3 + w * 2; i++) this.sprite(T.streak, pos, 0.3 + Math.random() * 0.3, 0.1, { ang: ang + (Math.random() - 0.5) * 1.6, cx: 0, grow: 0.3, pop: 0.02 });
  }
  // a power moment (parry, wall break, rage...): a big burst with a glint and many streaks
  burst(pos, dir, size = 1) {
    const T = textures();
    this.sprite(T.star[Math.random() * 3 | 0], pos, 1.1 * size, 0.28, { grow: 0.5 });
    this.sprite(T.glint, pos, 1.8 * size, 0.24, { grow: 0.7, ang: 0 });
    for (let i = 0; i < 3; i++) this.sprite(T.spray[1 + (i % 2)], pos, 1.8 * size, 0.4, { ang: this.screenAngle(pos, dir) + (i - 1) * 2.1, cx: 0.25, grow: 0.5, order: 7 });
    for (let i = 0; i < 12; i++) this.sprite(T.streak, pos, 0.6 + Math.random() * 0.8 * size, 0.14 + Math.random() * 0.1, { ang: Math.random() * Math.PI * 2, cx: 0, grow: 0.4, pop: 0.02 });
  }
  // a short glint on a limb or body: armor coming on, a heavy move charging
  glint(pos, size = 0.5) { this.sprite(textures().glint, pos, size, 0.2, { ang: Math.random() * 0.5, grow: 0.5, pop: 0.06 }); }
  // dust kicked off the floor, plus shock lines over it for a hard landing (power 0..1+)
  dust(x, z, power = 1, cracks = true) {
    const T = textures();
    for (let i = 0; i < 4 + power * 4; i++) {
      const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 1.6 * power;
      this.sprite(T.dust, new THREE.Vector3(x + Math.cos(a) * 0.2, 0.15 + Math.random() * 0.2, z + Math.sin(a) * 0.2), 0.6 + Math.random() * 0.6 * power, 0.45 + Math.random() * 0.3,
        { order: 5, grow: 1.2, pop: 0.05, vel: { x: Math.cos(a) * v, y: 0.4 + Math.random() * 0.6, z: Math.sin(a) * v } });
    }
    if (!cracks) return;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: T.crack, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 6; m.position.set(x, 0.03, z); m.renderOrder = 2;
    this.scene.add(m);
    this.sprites.push({ sp: m, t: 0, life: 0.3, size: 1.6 * power, sx: 1, sy: 1, grow: 0.4, pop: 0.03, flat: true });
  }
  spark(pos, dir, count, speed, size) {
    for (let i = 0; i < count && this.sp.length < 200; i++) {
      const a = (Math.random() - 0.5) * 2.6, v = speed * (0.4 + Math.random());
      const cx = Math.cos(a), sx = Math.sin(a);
      const dx = dir.x * cx - dir.z * sx, dz = dir.x * sx + dir.z * cx;
      this.sp.push({ x: pos.x, y: pos.y, z: pos.z, vx: dx * v, vy: (Math.random() - 0.3) * v, vz: dz * v, s: size * (0.5 + Math.random() * 0.7), life: 0.16 + Math.random() * 0.14 });
    }
  }
  ink(pos, dir, count, speed, size) {
    for (let i = 0; i < count && this.p.length < this.N; i++) {
      const a = (Math.random() - 0.5) * 1.4, v = speed * (0.25 + Math.random());
      const cx = Math.cos(a), sx = Math.sin(a);
      const dx = dir.x * cx - dir.z * sx, dz = dir.x * sx + dir.z * cx;
      this.p.push({ x: pos.x, y: pos.y, z: pos.z, vx: dx * v, vy: (Math.random() * 0.8 + 0.2) * v * 0.6 + 1.2, vz: dz * v, s: size * 1.45 * (0.35 + Math.random() * 0.9), life: 0.6 + Math.random() * 0.6 });
    }
  }
  // a bolt of lightning running up from the floor to (x, y1, z): a jagged ribbon facing the camera that
  // flickers and fades, with a branch or two. color: ink black (the thunder) or the electric blue (the
  // just frame)
  bolt(x, z, y0, y1, color = 0x101018, life = 0.22, width = 0.07, glow = false) {
    const cam = this.camera, right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const make = (px, py, pz, h, w, n, lean) => {
      const pts = []; let off = 0;
      for (let i = 0; i <= n; i++) {
        const k = i / n; off = i === 0 || i === n ? off * 0.5 : off * 0.4 + (Math.random() - 0.5) * 0.28;
        pts.push([px + right.x * (off + lean * k), py + h * k, pz + right.z * (off + lean * k), w * (1 - 0.6 * k)]);
      }
      const pos = new Float32Array(pts.length * 6), idx = [];
      pts.forEach(([a, b, c, ww], i) => { pos.set([a - right.x * ww, b, c - right.z * ww, a + right.x * ww, b, c + right.z * ww], i * 6); if (i) { const q = (i - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 9; m.frustumCulled = false; this.scene.add(m);
      this.bolts.push({ m, t: 0, life });
      return pts;
    };
    const pts = make(x, y0, z, y1 - y0, width, 9, 0);
    for (let b = 0; b < 2; b++) { const p = pts[3 + (Math.random() * 4 | 0)]; make(p[0], p[1], p[2], 0.25 + Math.random() * 0.3, width * 0.5, 4, (Math.random() - 0.5) * 0.6); }
    if (glow) { // a pale core inside the electric bolt
      const core = make(x, y0, z, y1 - y0, width * 0.35, 9, 0); void core;
      this.bolts[this.bolts.length - 1].m.material.color.set(0xf4f8ff);
    }
  }
  // flat: lies on the floor as a shock wave instead of facing the camera
  ring(pos, color, maxR, dur, width = 0.12, flat = false) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthTest: false });
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 64), mat);
    m.position.copy(pos);
    if (flat) m.rotation.x = -Math.PI / 2; else m.quaternion.copy(this.camera.quaternion);
    m.renderOrder = 6;
    this.scene.add(m);
    this.rings.push({ m, t: 0, dur, maxR });
  }
  update(dt) {
    for (let i = this.bolts.length - 1; i >= 0; i--) { // lightning: flickers, then fades
      const b = this.bolts[i]; b.t += dt; const k = b.t / b.life;
      b.m.material.opacity = k > 1 ? 0 : (1 - k) * (k < 0.5 && Math.random() < 0.3 ? 0.35 : 1);
      if (k >= 1) { this.scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); this.bolts.splice(i, 1); }
    }
    const d = this.dummy;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i];
      p.vy -= 16 * dt; const k = Math.exp(-1.5 * dt); p.vx *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt;
      if (p.y < 0.01 && p.vy < 0) { this.ground.drop(p.x, p.z, p.s); p.life = 0; }
      if (p.life <= 0) { this.p[i] = this.p[this.p.length - 1]; this.p.pop(); }
    }
    let m = 0;
    for (let i = this.sp.length - 1; i >= 0; i--) {
      const p = this.sp[i];
      p.vy -= 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt;
      if (p.life <= 0) { this.sp[i] = this.sp[this.sp.length - 1]; this.sp.pop(); continue; }
      const sc = p.s * Math.min(1, p.life * 6);
      d.position.set(p.x, p.y, p.z); d.quaternion.copy(this.camera.quaternion); d.scale.set(sc, sc, 1); d.updateMatrix();
      this.sm.setMatrixAt(m++, d.matrix);
    }
    this.sm.count = m; this.sm.instanceMatrix.needsUpdate = true;
    let n = 0;
    for (const p of this.p) {
      const sc = p.s * Math.min(1, p.life * 3);
      d.position.set(p.x, p.y, p.z);
      d.quaternion.copy(this.camera.quaternion);
      d.scale.set(sc, sc, 1);
      d.updateMatrix();
      this.im.setMatrixAt(n++, d.matrix);
    }
    this.im.count = n;
    this.im.instanceMatrix.needsUpdate = true;
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const o = this.sprites[i]; o.t += dt * (this.spriteRate ?? 1); // (flashes run at their own pace in a slow-motion film)
      const k = o.t / o.life, sc = o.size * (o.t < o.pop ? 0.5 + 0.5 * (o.t / o.pop) : 1 + o.grow * (k - o.pop / o.life));
      o.sp.scale.set(sc * o.sx, sc * o.sy, 1);
      if (o.vel) { o.sp.position.x += o.vel.x * dt; o.sp.position.y += o.vel.y * dt; o.sp.position.z += o.vel.z * dt; }
      o.sp.material.opacity = k < 0.5 ? 1 : Math.max(0, 1 - (k - 0.5) * 2);
      if (k >= 1) { this.scene.remove(o.sp); if (o.flat) o.sp.geometry.dispose(); o.sp.material.dispose(); this.sprites.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = r.t / r.dur, e = 1 - (1 - k) ** 3;
      r.m.scale.setScalar(0.05 + e * r.maxR);
      r.m.quaternion.copy(this.camera.quaternion);
      r.m.material.opacity = Math.max(0, 1 - k);
      if (k >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
  }
}
