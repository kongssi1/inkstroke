// The victory stage: when a match is won the duel's ground is swapped out for a set of its own, a
// void of ink with a red sun low behind the winner, a great brush circle (ensō) turning round it, a
// pale moon on the far side for the shots from behind, a disc of paper floor stained with ink, and
// sparks of ink and red rising through the air. The loser is not on it. show() builds the set round
// the winner standing at the centre; hide() gives the duel its ground back.
import * as THREE from 'three';
import { inkSplash, inkSpray } from './fx.js';

const INK = 0x151312, SEAL = 0xb3261e, PAPER = 0xeee4cd;
function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.canvas = c; return t;
}
// the brush circle: one stroke, thick where the brush came down, dry and broken where it lifted
function enso(ctx, S) {
  const c = S / 2, R = S * 0.38;
  ctx.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const k = i / 520, a = -1.9 + k * 5.6, w = S * (0.07 * Math.sin(Math.PI * Math.min(1, k * 1.15)) + 0.012);
    const dry = k > 0.75 ? (k - 0.75) * 4 : 0;
    for (let b = 0; b < 14; b++) {
      if (Math.random() < dry * 0.75) continue; // the bristles run out of ink
      const off = (b / 13 - 0.5) * w, r = R + off + Math.sin(a * 3) * S * 0.006;
      ctx.fillStyle = `rgba(238,228,205,${0.5 + Math.random() * 0.4})`;
      ctx.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r, S * 0.006, S * 0.006);
    }
  }
}
function glow(color, S = 256) {
  return tex(S, S, (ctx) => {
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, color.replace('A', '0.75')); g.addColorStop(0.35, color.replace('A', '0.25')); g.addColorStop(1, color.replace('A', '0'));
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  });
}

export class VictoryStage {
  constructor(scene) {
    this.scene = scene; this.on = false; this.t = 0; this.flare = 0;
    const g = this.group = new THREE.Group(); g.visible = false; scene.add(g);
    const add = (m, order) => { m.renderOrder = order; g.add(m); return m; };
    const flat = (map, extra = {}) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, ...extra });
    // the void: ink, a dark red warmth low on the side of the sun
    const sky = tex(1024, 512, (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#0b0a0a'); gr.addColorStop(0.5, '#1d1715'); gr.addColorStop(0.62, '#3a1a14'); gr.addColorStop(1, '#0d0b0b');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 26; i++) inkSpray(ctx, Math.random() * w, h * (0.35 + Math.random() * 0.4), 30 + Math.random() * 60, Math.random() - 0.5, 1, 0.35, '6,5,5', false);
    });
    add(new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), flat(sky, { side: THREE.BackSide, transparent: false })), -10);
    // the far hills, in silhouette against the warmth
    const hills = tex(2048, 256, (ctx, w, h) => {
      ctx.fillStyle = '#070606'; ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * (0.55 - 0.3 * Math.abs(Math.sin(x * 0.004) * Math.sin(x * 0.0113 + 1)) - Math.random() * 0.02));
      ctx.lineTo(w, h); ctx.fill();
    });
    const hm = add(new THREE.Mesh(new THREE.CylinderGeometry(55, 55, 14, 96, 1, true), flat(hills, { side: THREE.BackSide })), -8); hm.position.y = 3;
    // the red sun behind the winner and its glow; the glyph of the winner brushed over it
    this.sunGlow = add(new THREE.Mesh(new THREE.PlaneGeometry(48, 48), flat(glow('rgba(214,52,30,A)'), { blending: THREE.AdditiveBlending })), -9);
    this.sunGlow.position.set(0, 5.5, -45);
    this.sun = add(new THREE.Mesh(new THREE.CircleGeometry(9, 96), new THREE.MeshBasicMaterial({ color: SEAL, fog: false })), -8);
    this.sun.position.set(0, 5.5, -44);
    this.glyphTex = tex(512, 512, () => {});
    this.glyph = add(new THREE.Mesh(new THREE.PlaneGeometry(14, 14), flat(this.glyphTex)), -7); this.glyph.position.set(0, 5.5, -43);
    this.enso = add(new THREE.Mesh(new THREE.PlaneGeometry(30, 30), flat(tex(1024, 1024, enso))), -6); this.enso.position.set(0, 5.5, -38);
    // the pale moon on the far side
    const moon = add(new THREE.Mesh(new THREE.CircleGeometry(5, 64), new THREE.MeshBasicMaterial({ color: PAPER, fog: false, transparent: true, opacity: 0.85 })), -8);
    moon.position.set(-8, 9, 44); moon.lookAt(0, 2, 0);
    const mg = add(new THREE.Mesh(new THREE.PlaneGeometry(26, 26), flat(glow('rgba(238,228,205,A)'), { blending: THREE.AdditiveBlending })), -9);
    mg.position.set(-8, 9, 45); mg.lookAt(0, 2, 0);
    // the floor: a disc of paper, ink round its edge; stains are painted onto it on the beats
    this.floorTex = tex(1024, 1024, () => {}); this.paintFloor();
    const fl = add(new THREE.Mesh(new THREE.CircleGeometry(16, 96), new THREE.MeshLambertMaterial({ map: this.floorTex, fog: false })), 1);
    fl.rotation.x = -Math.PI / 2;
    // the light of the set: a red rim from the sun, a pale key from the front
    const rim = new THREE.DirectionalLight(0xff6a40, 1.6); rim.position.set(0, 4, -10); g.add(rim);
    const key = new THREE.DirectionalLight(0xfff1dc, 1.2); key.position.set(3, 5, 8); g.add(key);
    // sparks: ink and red, rising and swaying
    const N = 360, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), c = new THREE.Color();
    this.sp = Array.from({ length: N }, (_, i) => {
      c.setHex(i % 3 === 0 ? SEAL : i % 3 === 1 ? 0xffb070 : 0x2a2523); col.set([c.r, c.g, c.b], i * 3);
      return this.spark({});
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.pts = add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.07, map: glow('rgba(255,255,255,A)', 64), alphaTest: 0.02, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false })), 6);
    this.pts.frustumCulled = false;
  }
  spark(p, burst = 0) {
    const a = Math.random() * 6.283, r = burst ? 0.3 + Math.random() * 1.2 : 1 + Math.random() * 9;
    return Object.assign(p, { x: Math.cos(a) * r, y: burst ? 0.4 + Math.random() * 1.4 : Math.random() * 7, z: Math.sin(a) * r,
      vx: burst ? Math.cos(a) * (2 + Math.random() * 5) : 0, vy: burst ? 1 + Math.random() * 4 : 0.3 + Math.random() * 0.6, vz: burst ? Math.sin(a) * (2 + Math.random() * 5) : 0, ph: Math.random() * 6 });
  }
  paintFloor() {
    const ctx = this.floorTex.canvas.getContext('2d'), S = 1024;
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.08, S / 2, S / 2, S / 2);
    g.addColorStop(0, '#efe5cf'); g.addColorStop(0.3, '#d9ccb0'); g.addColorStop(0.55, '#463d36'); g.addColorStop(0.8, '#141110'); g.addColorStop(1, '#0b0a0a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 9; i++) { const a = Math.random() * 6.283, r = S * (0.25 + Math.random() * 0.1); inkSpray(ctx, S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, S * 0.08, Math.cos(a), Math.sin(a), 0.6, '18,16,15', false); }
    this.floorTex.needsUpdate = true;
  }
  // a stain on the floor round the winner, thrown out from the centre
  stain(red = false, big = 1) {
    const ctx = this.floorTex.canvas.getContext('2d'), S = 1024, a = Math.random() * 6.283, r = S * (0.08 + Math.random() * 0.08);
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    inkSpray(ctx, x, y, S * 0.06 * big, Math.cos(a), Math.sin(a), 0.7, red ? '179,38,30' : '18,16,15', false);
    inkSplash(ctx, x, y, S * 0.025 * big, Math.cos(a), Math.sin(a), 0.9, red ? '179,38,30' : '18,16,15');
    this.floorTex.needsUpdate = true;
  }
  burst(n = 120) { for (let i = 0; i < n; i++) this.spark(this.sp[(Math.random() * this.sp.length) | 0], 1); this.flare = 1; }

  // ctx: { renderer, scene, hide: [objects], hemi, sun }
  show(W, L, ctx) {
    if (this.on) return;
    this.on = true; this.t = 0; this.ctx = ctx;
    this.saved = { clear: ctx.renderer.getClearColor(new THREE.Color()).getHex(), fog: [ctx.scene.fog.color.getHex(), ctx.scene.fog.near, ctx.scene.fog.far],
      hemi: [ctx.hemi.color.getHex(), ctx.hemi.groundColor.getHex(), ctx.hemi.intensity], sun: [ctx.sun.color.getHex(), ctx.sun.intensity], vis: ctx.hide.map((o) => o.visible) };
    for (const o of ctx.hide) o.visible = false;
    ctx.renderer.setClearColor(INK); ctx.scene.fog.color.setHex(INK); ctx.scene.fog.near = 40; ctx.scene.fog.far = 140;
    ctx.hemi.color.setHex(0xffe8d0); ctx.hemi.groundColor.setHex(0x3a2420); ctx.hemi.intensity = 1.2; ctx.sun.color.setHex(0xfff0e0); ctx.sun.intensity = 1.6;
    // the winner at the centre facing the front; the loser off the set, out of sight, in front (so the winner keeps facing this way)
    // (the winner stands back from the middle of the ring so that its kata, travelling forward, stays far
    // from the hidden loser; the set is centred on the winner)
    W.x = 0; W.z = -3.2; W.y = 0; W.vx = W.vz = 0; W.fwd.x = 0; W.fwd.z = 1;
    L.x = 0; L.z = 4.6; L.y = 0; L.vx = L.vz = 0; this.L = L; if (L.r) L.r.root.visible = false;
    this.group.position.set(0, 0, W.z);
    // the winner's glyph over the sun
    const gc = this.glyphTex.canvas.getContext('2d'); gc.clearRect(0, 0, 512, 512);
    gc.fillStyle = 'rgba(16,13,12,0.9)'; gc.font = '900 380px "Noto Serif KR", "Batang", serif'; gc.textAlign = 'center'; gc.textBaseline = 'middle';
    gc.fillText(W.char?.glyph || '勝', 256, 270); this.glyphTex.needsUpdate = true;
    this.paintFloor();
    this.group.visible = true;
  }
  hide() {
    if (!this.on) return;
    this.on = false; this.group.visible = false;
    const { ctx, saved: s } = this;
    ctx.hide.forEach((o, i) => { o.visible = s.vis[i]; });
    ctx.renderer.setClearColor(s.clear); ctx.scene.fog.color.setHex(s.fog[0]); ctx.scene.fog.near = s.fog[1]; ctx.scene.fog.far = s.fog[2];
    ctx.hemi.color.setHex(s.hemi[0]); ctx.hemi.groundColor.setHex(s.hemi[1]); ctx.hemi.intensity = s.hemi[2]; ctx.sun.color.setHex(s.sun[0]); ctx.sun.intensity = s.sun[1];
    if (this.L?.r) this.L.r.root.visible = true;
  }
  update(dt) {
    if (!this.on) return;
    this.t += dt; this.flare = Math.max(0, this.flare - dt * 1.4);
    this.enso.rotation.z -= dt * (0.12 + this.flare * 1.5);
    const s = 1 + 0.03 * Math.sin(this.t * 1.7) + this.flare * 0.12;
    this.sun.scale.setScalar(s); this.sunGlow.scale.setScalar(s * (1 + this.flare * 0.4));
    const a = this.pts.geometry.attributes.position.array;
    this.sp.forEach((p, i) => {
      if (p.vx || p.vz) { const k = Math.exp(-2.2 * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k + 0.5 * (1 - k); if (Math.abs(p.vx) + Math.abs(p.vz) < 0.05) p.vx = p.vz = 0; }
      p.x += (p.vx + Math.sin(this.t * 0.8 + p.ph) * 0.25) * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y > 8) this.spark(p).y = 0;
      a.set([p.x, p.y, p.z], i * 3);
    });
    this.pts.geometry.attributes.position.needsUpdate = true;
  }
}
