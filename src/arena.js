// The arena: an octagon of painted folding screens (병풍). Fighters are kept inside it, and a body
// knocked into a screen is splatted against it (see Fighter.wallSplat).
import * as THREE from 'three';
import { inkSplash } from './fx.js';

export const WALL_N = 8;        // sides
export const WALL_A = 5.4;      // distance from the centre to each screen
export const WALL_H = 2.3;      // screen height
export const BODY_GAP = 0.3;    // how close a body's centre gets to a screen
const W = 2 * WALL_A * Math.tan(Math.PI / WALL_N); // width of one side
const DEPTH = 2.7;              // an alcove behind a breakable screen
export const BREAKABLE = [0, 4]; // the screens to the right (+x) and left (-x) of the fighters' start

// outward normal of each side: side 0 faces +x, side 4 faces -x
export const SIDES = Array.from({ length: WALL_N }, (_, i) => {
  const a = (i / WALL_N) * Math.PI * 2;
  return { nx: Math.cos(a), nz: Math.sin(a) };
});

// Every wall is a plane: n·p <= a holds a body in (n points out). Ids 0..7 are the octagon's screens;
// behind each breakable screen sits an alcove of three more (its far wall and two side walls), so
// when the screen is broken through there is still a wall at the edge of the ground.
function plane(nx, nz, a, ct, w, of = -1) { return { nx, nz, a, tx: -nz, tz: nx, ct, w, of }; }
export const WALLS = SIDES.map((s) => plane(s.nx, s.nz, WALL_A, 0, W));
const ALCOVE = {};
for (const b of BREAKABLE) {
  const s = SIDES[b], tx = -s.nz, tz = s.nx, mid = WALL_A + DEPTH / 2;
  ALCOVE[b] = [WALLS.length, WALLS.length + 1, WALLS.length + 2];
  WALLS.push(plane(s.nx, s.nz, WALL_A + DEPTH, 0, W, b));
  WALLS.push(plane(tx, tz, W / 2, -mid, DEPTH, b));   // its tangent is -n: the centre sits at -mid along it
  WALLS.push(plane(-tx, -tz, W / 2, mid, DEPTH, b));
}
// screens broken through this round
export const BROKEN = Array(WALL_N).fill(false);

const dot = (w, x, z) => x * w.nx + z * w.nz;
// the places a body may stand: the octagon, and each opened alcove (which reaches a little into
// the octagon, so the two join)
function regions() {
  const out = [{ walls: [0, 1, 2, 3, 4, 5, 6, 7], solid: (i) => !BROKEN[i], inner: null }];
  for (const b of BREAKABLE) if (BROKEN[b]) out.push({ walls: ALCOVE[b], solid: () => true, inner: b });
  return out;
}
function inside(r, x, z, gap) {
  if (r.inner !== null && dot(SIDES[r.inner], x, z) < WALL_A - 1) return false;
  return r.walls.every((i) => dot(WALLS[i], x, z) <= WALLS[i].a - gap + 1e-6);
}
// push a point into a region; returns the point and the solid walls it rests against
function clampInto(r, x, z, gap) {
  for (let k = 0; k < 3; k++) {
    for (const i of r.walls) { const w = WALLS[i], d = dot(w, x, z) - (w.a - gap); if (d > 0) { x -= d * w.nx; z -= d * w.nz; } }
    if (r.inner !== null) { const s = SIDES[r.inner], d = WALL_A - 1 - dot(s, x, z); if (d > 0) { x += d * s.nx; z += d * s.nz; } }
  }
  return { x, z };
}
function touching(r, x, z, gap) { return r.walls.filter((i) => r.solid(i) && dot(WALLS[i], x, z) >= WALLS[i].a - gap - 0.01); }

// Keep a body inside the walls. Returns the wall it was pushed back from (and how fast it was moving
// into it), or null.
export function wallClamp(f) {
  const R = regions();
  let home = R.find((r) => inside(r, f.x, f.z, BODY_GAP));
  if (!home) {
    let best = null;
    for (const r of R) {
      const c = clampInto(r, f.x, f.z, BODY_GAP), d = Math.hypot(c.x - f.x, c.z - f.z);
      if (!best || d < best.d) best = { d, c, r };
    }
    f.x = best.c.x; f.z = best.c.z; home = best.r;
  }
  let hit = null;
  for (const i of touching(home, f.x, f.z, BODY_GAP)) {
    const w = WALLS[i], into = f.vx * w.nx + f.vz * w.nz;
    if (into > 0) { f.vx -= into * w.nx; f.vz -= into * w.nz; }
    if (!hit || into > hit.into) hit = { side: i, into: Math.max(0, into), nx: w.nx, nz: w.nz };
  }
  return hit;
}
// A body walking or stepping into a wall slides along it at full speed instead of grinding to a
// halt, so a sidestep or a sidewalk along a screen gets out of a corner.
export function wallSlide(f) {
  const v = Math.hypot(f.vx, f.vz); if (v < 0.05) return;
  const home = regions().find((r) => inside(r, f.x, f.z, BODY_GAP - 0.05));
  if (!home) return;
  for (const i of touching(home, f.x, f.z, BODY_GAP + 0.03)) {
    const w = WALLS[i], into = f.vx * w.nx + f.vz * w.nz;
    if (into <= 0) continue;
    f.vx -= into * w.nx; f.vz -= into * w.nz;
    const t = Math.hypot(f.vx, f.vz);
    if (t > 0.05) { f.vx *= v / t; f.vz *= v / t; }
  }
}
// distance from a point to the nearest wall
export function wallDist(x, z) {
  const R = regions(), r = R.find((q) => q.inner !== null && inside(q, x, z, 0) && dot(SIDES[q.inner], x, z) > WALL_A) || R[0];
  let m = Infinity;
  for (const i of r.walls) if (r.solid(i)) m = Math.min(m, WALLS[i].a - dot(WALLS[i], x, z));
  if (r === R[0]) for (const b of BREAKABLE) if (BROKEN[b]) m = Math.min(m, WALLS[ALCOVE[b][0]].a - dot(WALLS[ALCOVE[b][0]], x, z));
  return m;
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// the stage's screens: paper tone, frame wood and what is painted on them (set by Walls.setTheme)
let THEME = { motif: 'bamboo', paper: '#ece2cc', paper2: '#ddd0b2', frame: '#2a2018' };

// a crooked branch in dry ink from (x, y), growing up and sideways; calls bud(x, y) along it
function branch(ctx, r, x, y, len, ang, width, bud, depth = 0) {
  ctx.strokeStyle = `rgba(22,18,16,${0.7 + r() * 0.25})`; ctx.lineCap = 'round';
  let px = x, py = y;
  const n = 5 + (r() * 3 | 0);
  for (let i = 0; i < n; i++) {
    ang += (r() - 0.5) * 0.7;
    const nx = px + Math.cos(ang) * len / n, ny = py + Math.sin(ang) * len / n;
    ctx.lineWidth = Math.max(1.5, width * (1 - i / n));
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
    if (i > 1 && r() < 0.6) bud(nx + (r() - 0.5) * 10, ny + (r() - 0.5) * 10);
    if (depth < 2 && i > 1 && r() < 0.3) branch(ctx, r, nx, ny, len * 0.5, ang + (r() < 0.5 ? -0.8 : 0.8), width * 0.5, bud, depth + 1);
    px = nx; py = ny;
  }
  bud(px, py);
}
const MOTIFS = {
  bamboo(ctx, r, x0, pw, h) { // stalks with nodes, a few tapered leaves
    for (let b = 0; b < 2 + (r() * 2 | 0); b++) {
      const x = x0 + pw * (0.2 + r() * 0.6), lw = 5 + r() * 6;
      ctx.strokeStyle = `rgba(25,23,22,${0.55 + r() * 0.3})`; ctx.lineWidth = lw; ctx.lineCap = 'butt';
      for (let y = h; y > h * (0.1 + r() * 0.2); y -= 40 + r() * 30) {
        ctx.beginPath(); ctx.moveTo(x + (r() - 0.5) * 2, y); ctx.lineTo(x + (r() - 0.5) * 2, y - 34); ctx.stroke();
      }
      for (let l = 0; l < 5; l++) {
        const ly = h * (0.15 + r() * 0.5), dir = r() < 0.5 ? -1 : 1, len = 30 + r() * 40;
        ctx.fillStyle = `rgba(25,23,22,${0.5 + r() * 0.35})`;
        ctx.beginPath(); ctx.moveTo(x, ly);
        ctx.quadraticCurveTo(x + dir * len * 0.5, ly - 10, x + dir * len, ly + 6 + r() * 10);
        ctx.quadraticCurveTo(x + dir * len * 0.5, ly + 2, x, ly); ctx.fill();
      }
    }
  },
  plum(ctx, r, x0, pw, h) { // an old plum branch in blossom: five red dots round a pale heart
    const bud = (x, y) => {
      const s = 9 + r() * 8;
      ctx.fillStyle = `rgba(${190 + r() * 40 | 0},${40 + r() * 30 | 0},${50 + r() * 30 | 0},0.85)`;
      for (let k = 0; k < 5; k++) { const a = k * 1.2566 + r() * 0.3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * s * 0.7, y + Math.sin(a) * s * 0.7, s * 0.55, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(250,236,200,0.9)'; ctx.beginPath(); ctx.arc(x, y, s * 0.3, 0, 7); ctx.fill();
    };
    branch(ctx, r, x0 + pw * (0.1 + r() * 0.3), h * (0.85 + r() * 0.1), h * 0.95, -1.0 - r() * 0.5, 22, bud);
    if (r() < 0.6) branch(ctx, r, x0 + pw * (0.6 + r() * 0.3), h, h * 0.6, -1.9 - r() * 0.4, 14, bud);
  },
  maple(ctx, r, x0, pw, h) { // a maple bough from the top of the panel, its leaves in red and ochre
    const bud = (x, y) => {
      const s = 16 + r() * 14, a0 = r() * 6;
      ctx.fillStyle = [`rgba(178,46,32,0.85)`, `rgba(206,104,40,0.85)`, `rgba(214,150,48,0.8)`][(r() * 3) | 0];
      ctx.beginPath();
      for (let k = 0; k < 10; k++) { const a = a0 + k * 0.6283, rr = k % 2 ? s * 0.42 : s; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
    };
    for (let k = 0; k < 2; k++) branch(ctx, r, x0 + pw * (k ? 0.95 : 0.05), h * (0.03 + r() * 0.2), h * 0.8, k ? 2.4 + r() * 0.4 : 0.35 + r() * 0.4, 18, (x, y) => { bud(x, y); if (r() < 0.7) bud(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40); });
  },
  lotus(ctx, r, x0, pw, h) { // reeds and lotus: tall stems, broad wash leaves, one pink bloom
    for (let k = 0; k < 4; k++) {
      const x = x0 + pw * (0.15 + r() * 0.7), top = h * (0.3 + r() * 0.4);
      ctx.strokeStyle = 'rgba(30,36,32,0.7)'; ctx.lineWidth = 2 + r() * 2;
      ctx.beginPath(); ctx.moveTo(x, h); ctx.quadraticCurveTo(x + (r() - 0.5) * 30, (h + top) / 2, x + (r() - 0.5) * 20, top); ctx.stroke();
      ctx.fillStyle = `rgba(48,62,54,${0.35 + r() * 0.3})`;
      ctx.beginPath(); ctx.ellipse(x, top, 30 + r() * 26, 10 + r() * 8, (r() - 0.5) * 0.5, 0, 7); ctx.fill();
    }
    const x = x0 + pw * (0.3 + r() * 0.4), y = h * (0.35 + r() * 0.2);
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = `rgba(222,${120 + r() * 40 | 0},${140 + r() * 30 | 0},0.8)`;
      const a = -Math.PI / 2 + (k - 2) * 0.45;
      ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 8, 20, a + Math.PI / 2, 0, 7); ctx.fill();
    }
  },
};

// one side: four paper panels in a dark wooden frame, painted with the stage's motif or a far mountain
function paint(ctx, w, h, seed, level = 1) {
  const r = rng(seed + level * 101);
  ctx.fillStyle = level > 1 ? THEME.paper2 : THEME.paper; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++) { ctx.fillStyle = `rgba(120,95,60,${0.02 + r() * 0.05})`; ctx.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
  const pw = w / 4;
  for (let p = 0; p < 4; p++) {
    const x0 = p * pw;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, pw, h); ctx.clip();
    if ((seed + p + level) % 3 === 0) { // a far mountain in wash
      ctx.save();
      if ('filter' in ctx) ctx.filter = 'blur(3px)';
      ctx.fillStyle = `rgba(40,38,36,${0.18 + r() * 0.12})`;
      ctx.beginPath(); ctx.moveTo(x0, h * 0.8);
      for (let k = 0; k <= 10; k++) ctx.lineTo(x0 + (k / 10) * pw, h * (0.45 + 0.25 * Math.abs(Math.sin(k * 0.9 + seed)) + r() * 0.05));
      ctx.lineTo(x0 + pw, h * 0.8); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else MOTIFS[THEME.motif](ctx, r, x0, pw, h);
    ctx.restore();
    // the panel's frame
    ctx.strokeStyle = THEME.frame; ctx.lineWidth = level > 1 ? 14 : 10; ctx.strokeRect(x0 + 5, 5, pw - 10, h - 10);
  }
}

export class Walls {
  constructor(scene) {
    this.level = 1;
    this.group = new THREE.Group(); scene.add(this.group); // moved as one when the floor gives way
    this.debris = new Debris(scene);
    this.sides = WALLS.map((s, i) => {
      const c = document.createElement('canvas'); c.width = s.w > 3 ? 1024 : 640; c.height = 512;
      const ctx = c.getContext('2d'); paint(ctx, c.width, c.height, i * 7 + 3);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: true });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, WALL_H), mat);
      const px = s.nx * s.a + s.tx * s.ct, pz = s.nz * s.a + s.tz * s.ct;
      m.position.set(px, WALL_H / 2, pz);
      m.lookAt(px - s.nx, WALL_H / 2, pz - s.nz); // the painted face looks inward
      this.group.add(m);
      return { m, mat, ctx, tex, c, op: 1, cracks: 0 };
    });
  }
  // a new stage: its screens painted afresh
  setTheme(S) { THEME = { motif: S.motif, paper: S.paper, paper2: S.paper2, frame: S.frame }; this.clear(); }
  shown(i) { const o = WALLS[i].of; return i < WALL_N ? !BROKEN[i] : BROKEN[o]; }
  // walls between the camera and the fight are faded out so they never hide the fighters
  update(dt, cam) {
    for (let i = 0; i < WALLS.length; i++) {
      const s = WALLS[i], w = this.sides[i];
      if (!this.shown(i)) { w.m.visible = false; continue; }
      // facing the camera, or the camera has gone round behind it (a close-up near a corner)
      const px = cam.mx + cam.nx * cam.dist, pz = cam.mz + cam.nz * cam.dist;
      const want = s.nx * cam.nx + s.nz * cam.nz > 0.25 || s.nx * px + s.nz * pz > s.a - 0.3 ? 0.03 : 1;
      w.op += (want - w.op) * Math.min(1, dt * 8);
      w.mat.opacity = w.op; w.mat.depthWrite = w.op > 0.9;
      w.m.visible = w.op > 0.02;
    }
  }
  // ink thrown onto a screen where a body hit it
  splat(side, x, z, y, power = 1) {
    const s = WALLS[side], w = this.sides[side];
    const u = 0.5 + (x * s.tx + z * s.tz - s.ct) / s.w, v = 1 - y / WALL_H; // tangent = the mesh's local +x
    const ctx = w.ctx, cx = u * w.c.width, cy = v * w.c.height;
    inkSplash(ctx, cx, cy, 34 * power, (Math.random() - 0.5) * 2, -0.4 + Math.random() * 1.2, 0.9);
    // and it runs down the paper
    for (let i = 0; i < 3 + power * 3; i++) {
      const x = cx + (Math.random() - 0.5) * 60 * power, len = 30 + Math.random() * 120 * power, wd = 2 + Math.random() * 5;
      ctx.fillStyle = 'rgba(20,18,17,0.75)'; ctx.fillRect(x - wd / 2, cy, wd, len);
      ctx.beginPath(); ctx.arc(x, cy + len, wd * 0.9, 0, 7); ctx.fill();
    }
    w.tex.needsUpdate = true;
  }
  // every screen whole and freshly painted again (a new round, or a new floor)
  clear(level = this.level) {
    this.level = level; BROKEN.fill(false); this.debris.clear();
    this.sides.forEach((w, i) => { paint(w.ctx, w.c.width, w.c.height, i * 7 + 3, level); w.tex.needsUpdate = true; w.cracks = 0; w.m.visible = true; });
  }
  // a body slammed into a screen cracks its paper; the second slam into the same screen breaks it.
  // Returns true when this slam broke it.
  crack(side, x, z, y) {
    const s = WALLS[side], w = this.sides[side];
    if (!BREAKABLE.includes(side) || BROKEN[side]) return false; // only the left and right screens give way
    w.cracks++;
    if (w.cracks >= 2) { this.shatter(side, x, z, y); return true; }
    // torn paper: ragged dark lines running out from the slam
    const u = 0.5 + (x * s.tx + z * s.tz) / W, v = 1 - y / WALL_H;
    const ctx = w.ctx, cx = u * w.c.width, cy = v * w.c.height;
    ctx.save(); ctx.strokeStyle = 'rgba(18,14,12,0.85)'; ctx.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      let px = cx, py = cy, a = Math.random() * Math.PI * 2;
      ctx.lineWidth = 2 + Math.random() * 3; ctx.beginPath(); ctx.moveTo(px, py);
      for (let j = 0; j < 5; j++) { a += (Math.random() - 0.5) * 0.9; px += Math.cos(a) * (20 + Math.random() * 30); py += Math.sin(a) * (14 + Math.random() * 22); ctx.lineTo(px, py); }
      ctx.stroke();
    }
    ctx.restore(); w.tex.needsUpdate = true;
    return false;
  }
  // a cracked screen gives way under one more heavy blow
  weak(side) { return BREAKABLE.includes(side) && !BROKEN[side] && this.sides[side].cracks >= 1; }
  // broken through: the screen is gone and its paper and frame fly out the way the body went
  shatter(side, x, z, y) {
    const s = SIDES[side], w = this.sides[side];
    BROKEN[side] = true; w.m.visible = false;
    const cx = s.nx * WALL_A, cz = s.nz * WALL_A, tx = -s.nz, tz = s.nx;
    for (let i = 0; i < 46; i++) {
      const along = (Math.random() - 0.5) * W, up = Math.random() * WALL_H;
      const near = Math.exp(-(((x * tx + z * tz) - along) ** 2) / 2);
      const sp = 1.5 + Math.random() * 4 * (0.4 + near);
      this.debris.add(cx + tx * along, up, cz + tz * along,
        s.nx * sp + (Math.random() - 0.5) * 1.5, 1 + Math.random() * 3, s.nz * sp + (Math.random() - 0.5) * 1.5,
        0.12 + Math.random() * 0.3, i % 6 === 0 ? 0x2a2018 : i % 3 === 0 ? 0x1a1816 : 0xece2cc, 0);
    }
  }
}

// Torn paper, splinters and floor slabs: flat bits that tumble, settle on the floor (or keep falling
// through a broken one) and fade.
export class Debris {
  constructor(scene) { this.scene = scene; this.list = []; this.geo = new THREE.BufferGeometry(); this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.55, -0.3, 0, -0.05, 0.6, 0], 3)); }
  // floor: the height it settles at (null: falls forever)
  add(x, y, z, vx, vy, vz, size, color, floor = 0) {
    const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true }));
    m.position.set(x, y, z); m.scale.set(size * (0.6 + Math.random() * 0.8), size, 1);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    this.scene.add(m);
    this.list.push({ m, vx, vy, vz, rx: (Math.random() - 0.5) * 14, ry: (Math.random() - 0.5) * 14, floor, life: 3 + Math.random() });
  }
  update(dt) {
    for (const d of this.list) {
      const m = d.m; d.life -= dt;
      if (d.floor === null || m.position.y > d.floor + 0.01) {
        d.vy -= 16 * dt; m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
        m.rotation.x += d.rx * dt; m.rotation.y += d.ry * dt;
        if (d.floor !== null && m.position.y <= d.floor) { m.position.y = d.floor + 0.01; m.rotation.set(-Math.PI / 2, 0, Math.random() * 6); d.vx = d.vz = 0; }
      }
      if (d.life < 1) m.material.opacity = Math.max(0, d.life);
    }
    this.list = this.list.filter((d) => { if (d.life > 0) return true; this.scene.remove(d.m); d.m.material.dispose(); return false; });
  }
  clear() { for (const d of this.list) { this.scene.remove(d.m); d.m.material.dispose(); } this.list.length = 0; }
}
