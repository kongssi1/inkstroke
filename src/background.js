import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// The stages. Each one is the home ground of a fighter, so the opponent decides where the duel is
// fought: the sky and the far ridges, the light, the paintings on the screens, the floor's tint and
// what drifts through the air.
//   ridges: three rings of hills, far to near: [r, g, b] ink tone, alpha
//   orb: the sun or the moon (null: none), glow: a soft halo around it
//   motif: what is painted on the screens (see arena.js), fall: what drifts down
export const STAGES = [
  {
    id: 'dawn', name: 'BAMBOO DAWN', sky: 0xeee4cd,
    ridges: [[[150, 150, 154], 0.55], [[110, 110, 114], 0.7], [[60, 60, 64], 0.85]],
    orb: { color: 0xb8322a, r: 4.2, at: [-5, 7, -62], op: 0.85 }, glow: null,
    hemi: [0xfff6e6, 0xb8ab92, 1.6], key: [0xfffaf0, 2.2],
    motif: 'bamboo', paper: '#ece2cc', paper2: '#ddd0b2', frame: '#2a2018', floor: [232, 222, 198],
    fall: { kind: 'leaf', colors: [0x3a4a2c, 0x56663c], n: 30, speed: 0.5, size: 0.13 },
  },
  {
    id: 'night', name: 'PLUM NIGHT', sky: 0x343a4e,
    ridges: [[[60, 66, 86], 0.7], [[40, 44, 60], 0.8], [[20, 22, 32], 0.9]],
    orb: { color: 0xf3ecd6, r: 3.4, at: [9, 12, -60], op: 0.95 }, glow: 0xf3ecd6,
    hemi: [0xc6d0ea, 0x4c4a58, 1.25], key: [0xe2e8ff, 1.7],
    motif: 'plum', paper: '#cdc6b6', paper2: '#b8af9a', frame: '#16110e', floor: [176, 174, 170],
    fall: { kind: 'petal', colors: [0xe0566a, 0xf3c1c8, 0xfbe9ea], n: 110, speed: 0.45, size: 0.11 },
  },
  {
    id: 'autumn', name: 'MAPLE TEMPLE', sky: 0xedcfa0,
    ridges: [[[176, 120, 84], 0.5], [[140, 80, 50], 0.65], [[78, 44, 30], 0.85]],
    orb: { color: 0xd8572a, r: 6.2, at: [-14, 5, -60], op: 0.8 }, glow: 0xf0a060,
    hemi: [0xffe6c4, 0xb89470, 1.6], key: [0xffdcac, 2.3],
    motif: 'maple', paper: '#f1dfbf', paper2: '#e0c8a0', frame: '#3a2014', floor: [232, 210, 176],
    fall: { kind: 'leaf', colors: [0xc0392b, 0xd9762b, 0xa8341e, 0xe0a030], n: 100, speed: 0.6, size: 0.17 },
  },
  {
    id: 'rain', name: 'MONSOON DUSK', sky: 0xa9b3ab,
    ridges: [[[120, 134, 128], 0.6], [[84, 98, 92], 0.75], [[40, 50, 46], 0.9]],
    orb: { color: 0xe8e2c8, r: 5, at: [4, 9, -64], op: 0.3 }, glow: null,
    hemi: [0xdbe4dc, 0x84907f, 1.45], key: [0xeef4ee, 1.8],
    motif: 'lotus', paper: '#e2e3d4', paper2: '#cfd0be', frame: '#1c221e', floor: [204, 208, 196],
    fall: { kind: 'rain', n: 500, speed: 14 },
  },
];

// Paper grain as a CSS overlay (multiplied over the whole frame).
export function paperOverlay() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d'), r = rng(7);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { ctx.fillStyle = `rgba(110,90,60,${0.03 + r() * 0.06})`; ctx.fillRect(r() * 512, r() * 512, 1 + r() * 1.5, 1 + r() * 1.5); }
  ctx.lineWidth = 1;
  for (let i = 0; i < 350; i++) {
    ctx.strokeStyle = `rgba(130,110,80,${0.04 + r() * 0.06})`;
    const x = r() * 512, y = r() * 512, a = r() * Math.PI * 2, l = 6 + r() * 22;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  const el = document.getElementById('paper');
  el.style.backgroundImage = `url(${c.toDataURL()})`;
}

// A ring of ink-wash ridges, seamless around 360 degrees.
function ridge(seed, [R, G, B], alpha, peakiness, base) {
  return (ctx, w, h) => {
    const r = rng(seed);
    const waves = Array.from({ length: 6 }, (_, i) => ({ f: Math.round((1 + r() * 2) * (i + 1)), p: r() * 10, a: (1 / (i + 1)) * (0.5 + r()) }));
    const peaks = Array.from({ length: 6 }, () => ({ x: r(), w: 0.02 + r() * 0.04, a: r() * peakiness }));
    const Y = (x) => {
      let v = 0; for (const s of waves) v += Math.sin(x * s.f * Math.PI * 2 + s.p) * s.a;
      for (const p of peaks) { let dx = Math.abs(x - p.x); dx = Math.min(dx, 1 - dx); v += p.a * Math.exp(-((dx / p.w) ** 2)); }
      return h * (base - v * 0.12);
    };
    for (let pass = 0; pass < 3; pass++) {
      ctx.save();
      if ('filter' in ctx) ctx.filter = `blur(${[10, 3, 0.6][pass]}px)`;
      const g = ctx.createLinearGradient(0, h * 0.15, 0, h);
      const a = alpha * [0.35, 0.55, 0.6][pass];
      g.addColorStop(0, `rgba(${R},${G},${B},${a})`);
      g.addColorStop(0.5, `rgba(${R},${G},${B},${a * 0.35})`);
      g.addColorStop(1, `rgba(${R},${G},${B},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) ctx.lineTo(x, Y(x / w) + pass * 2);
      ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = `rgba(${Math.max(0, R - 20)},${Math.max(0, G - 20)},${Math.max(0, B - 16)},${alpha * 0.7})`;
    for (let k = 0; k < 3; k++) {
      ctx.lineWidth = 1 + r() * 2.5;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 6) { const y = Y(x / w) + (r() - 0.5) * 2 + k; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke();
    }
  };
}

// a soft round halo (the moon's light, the evening sun's haze)
function glowTex(color) {
  const c = new THREE.Color(color), rgb = `${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0}`;
  return canvasTex(256, 256, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, `rgba(${rgb},0.55)`); g.addColorStop(0.35, `rgba(${rgb},0.18)`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
  });
}

// Things drifting through the air over the duelling ground: leaves and petals tumble down and sway,
// rain falls in streaks. They live in a box around the arena and wrap round when they leave it.
class Drift {
  constructor(group, fall) {
    this.fall = fall; this.t = 0;
    const r = rng(11), B = 6, H = 5;
    this.B = B; this.H = H; // (a box around the ground)
    if (fall.kind === 'rain') {
      const n = fall.n, pos = new Float32Array(n * 6);
      this.p = Array.from({ length: n }, () => ({ x: (r() - 0.5) * 2 * B, y: r() * H, z: (r() - 0.5) * 2 * B, v: fall.speed * (0.8 + r() * 0.4) }));
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x4a5652, transparent: true, opacity: 0.35, depthWrite: false }));
    } else {
      const n = fall.n, geo = new THREE.PlaneGeometry(fall.size * 1.6, fall.size);
      this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }), n);
      const col = new THREE.Color();
      this.p = Array.from({ length: n }, (_, i) => {
        col.setHex(fall.colors[(r() * fall.colors.length) | 0]); this.mesh.setColorAt(i, col);
        return { x: (r() - 0.5) * 2 * B, y: r() * H, z: (r() - 0.5) * 2 * B, v: fall.speed * (0.6 + r() * 0.8), ph: r() * 10, sw: 0.4 + r() * 0.8, sp: 1 + r() * 3 };
      });
      this.dummy = new THREE.Object3D();
    }
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    group.add(this.mesh);
    this.update(0);
  }
  update(dt) {
    this.t += dt;
    const { B, H } = this, wrap = (v) => (v > B ? v - 2 * B : v < -B ? v + 2 * B : v);
    if (this.fall.kind === 'rain') {
      const a = this.mesh.geometry.attributes.position.array;
      this.p.forEach((q, i) => {
        q.y -= q.v * dt; q.x += 1.2 * dt; if (q.y < 0) { q.y += H; } q.x = wrap(q.x);
        a.set([q.x, q.y, q.z, q.x - 0.05, q.y + 0.45, q.z], i * 6);
      });
      this.mesh.geometry.attributes.position.needsUpdate = true;
      return;
    }
    const d = this.dummy, t = this.t;
    this.p.forEach((q, i) => {
      q.y -= q.v * dt; if (q.y < 0.02) q.y += H;
      q.x = wrap(q.x + (0.35 + Math.sin(t * 0.7 + q.ph) * q.sw) * dt);
      q.z = wrap(q.z + Math.cos(t * 0.9 + q.ph) * q.sw * 0.5 * dt);
      d.position.set(q.x, q.y, q.z);
      d.rotation.set(t * q.sp + q.ph, t * q.sp * 0.7, Math.sin(t * 2 + q.ph));
      d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// The backdrop: one group, so it can follow the camera down a floor. set(stage) repaints it.
export function buildBackground(scene0) {
  const group = new THREE.Group(); scene0.add(group);
  let parts = [], drift = null;
  const ring = (tex, radius, height, y) => {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.BackSide }),
    );
    m.position.y = y; m.renderOrder = -5;
    group.add(m); parts.push(m);
  };
  const disc = (geo, mat, at, order) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(...at); m.lookAt(0, 2, 0); m.renderOrder = order;
    group.add(m); parts.push(m);
  };
  group.set = (S) => {
    for (const m of parts) { group.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); }
    parts = []; drift?.dispose();
    const [far, mid, near] = S.ridges;
    if (S.glow) disc(new THREE.PlaneGeometry(S.orb.r * 7, S.orb.r * 7), new THREE.MeshBasicMaterial({ map: glowTex(S.glow), transparent: true, depthWrite: false }), S.orb.at.map((v, i) => v * (i === 1 ? 1 : 1.01)), -7);
    if (S.orb) disc(new THREE.CircleGeometry(S.orb.r, 64), new THREE.MeshBasicMaterial({ color: S.orb.color, transparent: true, opacity: S.orb.op, depthWrite: false }), S.orb.at, -6);
    ring(canvasTex(4096, 512, ridge(3, far[0], far[1], 1.2, 0.55)), 70, 34, 10);
    ring(canvasTex(4096, 512, ridge(5, mid[0], mid[1], 1.6, 0.6)), 48, 20, 5);
    ring(canvasTex(4096, 512, ridge(9, near[0], near[1], 0.8, 0.62)), 30, 10, 1.6);
    drift = S.fall ? new Drift(group, S.fall) : null;
  };
  group.tick = (dt) => drift?.update(dt);
  group.set(STAGES[0]);
  return group;
}
