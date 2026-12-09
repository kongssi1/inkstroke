import * as THREE from 'three';
import { JOINTS, POSES, MOVES, FPS, baseOf, STYLES } from './moves.js';
import { Trail } from './fx.js';
import { wallClamp, wallSlide } from './arena.js';
import MOCAP from './mocap.json';

// Motion-captured clips (baked from Mixamo by tools/bake.mjs) drive the visible body of some moves.
// They are only drawn: reach, timing and hits still come from the move's keys and frame data.
const MC = {}; for (const id in MOCAP.moves) MC[id] = MOCAP.clips[MOCAP.moves[id]];
const MC_LOOP = {}; for (const id in MOCAP.loops) MC_LOOP[id] = MOCAP.clips[MOCAP.loops[id]];
const MC_REACT = {}; for (const id in MOCAP.reacts) MC_REACT[id] = MOCAP.clips[MOCAP.reacts[id]];
// entrances and victories (style_intro, style_win): played once, then held on the last frame
const MC_POSE = {}; for (const id in MOCAP.poses || {}) MC_POSE[id] = MOCAP.clips[MOCAP.poses[id]];
// frames of the knockdown and get-up clips (30 fps): the fall starts, the body is down, it lies still;
// the get-up rises between `from` and `to`, spread over the end of the down time and the get-up state
const FPS_MC = 30;
const MC_RECOVER = 1.4; // the fastest an attack's follow-through plays (times its captured speed)
// Flurries: a clip that strikes again after its impact frame (tools/bake.mjs HITS) is a move of as many
// hits. The first lands on the move's own active frames and the others follow at the clip's pace (sped up
// FLURRY times); the move is that much longer. Start-up is unchanged, and the last hit keeps the move's
// frame data, so on block or hit it is exactly as plus or minus as authored, counted from the new end.
// Only the last hit launches, knocks down or bounds; the earlier ones hold the defender in stun until it.
const FLURRY = 1.5;
const NEUTRAL = { knockdown: false, lift: 0, chLift: 0, bound: false, splat: false, launch: null, plusHit: false, mixup: false, onHit: 1, onCH: 1, onBlock: -2, armor: 0, jf: false, isSuper: false };
for (const id in MC) {
  const c = MC[id], m = MOVES[id];
  if (!c.hits || !m || m.isSuper || m.flurry || !m.active) continue;
  const off = c.hits.map((f) => Math.round(((f - c.imp) / FPS_MC / FLURRY) * FPS)); // frames after the first hit
  const E = off[off.length - 1], a0 = m.active[0], n = off.length + 1;
  const gaps = off.map((o, k) => o - (k ? off[k - 1] : 0));
  const share = 0.6 / (n - 1);
  const flurryM = gaps.map((g, k) => ({ ...m, ...NEUTRAL, dmg: Math.max(2, Math.round(m.dmg * share)), push: 0.3, bstunF: g + 8, hstunF: g + 10, chstunF: g + 10, flurryFirst: k === 0 }));
  flurryM.push({ ...m, dmg: Math.max(3, Math.round(m.dmg * 0.5)), startF: m.startF + E, flurryLast: true });
  m.flurry = off.map((o) => [a0 + o / FPS, a0 + (o + 2) / FPS]); // the later hits' windows, in move time
  m.flurryE = E / FPS; m.flurryM = flurryM;
  m.total += E / FPS; if (m.totalF) m.totalF += E; if (m.hitTotal) m.hitTotal += E / FPS;
}
const DOWN = { fall: 33, lie: 69, hold: 75, rise: 0.45 };
const GETUP = { from: 9, to: 54, time: 0.75 };
const BLOCK_HIT = { from: 46, to: 62 };
const MC_GROUPS = [['pelvis', null], ['torso', 'pelvis'], ['neck', 'torso', 'head'],
  ['L1.thigh', 'pelvis'], ['L1.shin', 'L1.thigh'], ['L1.foot', 'L1.shin'], ['L2.thigh', 'pelvis'], ['L2.shin', 'L2.thigh'], ['L2.foot', 'L2.shin'],
  ['A1.up', 'torso'], ['A1.fore', 'A1.up'], ['A1.hand', 'A1.fore'], ['A2.up', 'torso'], ['A2.fore', 'A2.up'], ['A2.hand', 'A2.fore']];
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qT = new THREE.Quaternion(), qR = new THREE.Quaternion();
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const KICK_Y = { high: 1.42, mid: 1.0, smid: 0.9, low: 0.22 }; // toe height at impact, in rig units
const PUNCH_Y = { high: 1.5, mid: 1.15, smid: 1.0, low: 0.4 }; // fist height at impact

const DEG = Math.PI / 180;
const GRAV = -22;
const JUG_G = -14;      // floatier gravity while juggled, so follow-ups have time
// tailspin (뺑글이): a sideways swipe on a floating body sends it up spinning, falling slowly, barely
// carried; once per combo, and it does not use up the bound
const SPIN_T = 1.3, SPIN_G = 0.2, SPIN_VY = 2.2, SPIN_CARRY = 0.3, SPIN_RATE = 1260;
const JUGGLE_MAX = 8;
const PUNISH_GAP = 0.82; // a blocked unsafe move ends this close (see blockPull)   // air hits before the body simply drops
export const ARENA_R = 8.5;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------- ink-toon materials
let GRAD = null;
function gradient() {
  if (GRAD) return GRAD;
  // three flat tones, like layered ink wash
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  GRAD = new THREE.DataTexture(data, 3, 1);
  GRAD.minFilter = GRAD.magFilter = THREE.NearestFilter;
  GRAD.needsUpdate = true;
  return GRAD;
}
// Back-face shell pushed out along the normals: a brush outline that keeps its width on screen.
function outlineMaterial(color, thick) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, thick: { value: thick } },
    vertexShader: `uniform float thick;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        mv.xyz += n * thick * (1.0 + 0.04 * -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 color; void main() { gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.BackSide,
  });
}

const GEO = {};
const capsule = (r, len) => (GEO[`c${r}_${len}`] ||= new THREE.CapsuleGeometry(r, len, 5, 12));
const sphere = (r) => (GEO[`s${r}`] ||= new THREE.SphereGeometry(r, 18, 12));

// Cloth ribbon (headband tails), simulated with verlet in the rig's own 2D space.
class Ribbon {
  constructor(parent, color, n, seg, width) {
    this.n = n; this.seg = seg; this.width = width;
    this.p = []; for (let i = 0; i < n; i++) this.p.push({ x: 0, y: 0, ox: 0, oy: 0 });
    this.pos = new Float32Array(n * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.position.z = -0.05;
    parent.add(this.mesh);
    this.t = Math.random() * 10;
    this.placed = false;
  }
  update(dt, ax, ay, vFwd) {
    this.t += dt;
    const p = this.p;
    if (!this.placed) { for (let i = 0; i < this.n; i++) { p[i].x = p[i].ox = ax - i * this.seg; p[i].y = p[i].oy = ay; } this.placed = true; }
    p[0].x = p[0].ox = ax; p[0].y = p[0].oy = ay;
    const dt2 = dt * dt;
    for (let i = 1; i < this.n; i++) {
      const q = p[i];
      const vx = (q.x - q.ox) * 0.95, vy = (q.y - q.oy) * 0.95;
      q.ox = q.x; q.oy = q.y;
      const wind = -2.2 - vFwd * 1.5 + Math.sin(this.t * 3.1 + i * 0.7) * 1.6 - 1.2;
      q.x += vx + wind * dt2 * 10; q.y += vy + (-5 + Math.sin(this.t * 2.3 + i) * 1.2) * dt2 * 10;
    }
    for (let it = 0; it < 3; it++) for (let i = 1; i < this.n; i++) {
      const a = p[i - 1], b = p[i];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-5, k = (d - this.seg) / d;
      b.x -= dx * k; b.y -= dy * k;
    }
    for (let i = 0; i < this.n; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(this.n - 1, i + 1)];
      let nx = -(b.y - a.y), ny = b.x - a.x; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      const w = this.width * (1 - (i / this.n) * 0.75) * 0.5;
      this.pos.set([p[i].x + nx * w, p[i].y + ny * w, 0, p[i].x - nx * w, p[i].y - ny * w, 0], i * 6);
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

const GROUND = ['ankle1', 'toe1', 'heel1', 'ankle2', 'toe2', 'heel2', 'knee1', 'knee2', 'pelvis', 'neck'];
export const HURT = [
  ['head', 'head', 0.17], ['pelvis', 'neck', 0.18],
  ['hip1', 'knee1', 0.11], ['knee1', 'ankle1', 0.1], ['hip2', 'knee2', 0.11], ['knee2', 'ankle2', 0.1],
  ['sh1', 'el1', 0.07], ['sh2', 'el2', 0.07],
];

// limb segments that leave a brush streak while striking
// which limb roots a strike swings: [upper arm / thigh group, which side]
const STRIKER = { hand: ['A1', 'up'], hand2: ['A2', 'up'], palm: ['A2', 'up'], foot1: ['L1', 'thigh'], foot2: ['L2', 'thigh'] };
const CONVERGE = { A1: -13, A2: 13, L1: -5, L2: 5 }; // degrees a striking limb angles in toward the centre
const TRAIL = { hand: ['el1', 'hand'], hand2: ['el2', 'hand2'], palm: ['el2', 'hand2'], foot1: ['knee1', 'toe1'], foot2: ['knee2', 'toe2'] };
const F = 1 / FPS;
const BTN_WAIT = 0;    // a press comes out on the frame it is made (see LENIENCY for two-button moves)
const LENIENCY = 4;   // frames after a move starts in which a second button still turns it into a two-button move
export const MAX_HP = 150;  // health at the start of a round
export const RAGE_HP = 37;   // rage: below this much health (a quarter), once a round
export const RAGE_MUL = 1.1; // damage dealt while in rage
const TECH_WIN = 0.2;        // a button pressed this long before landing breaks the fall
const ROLL_T = 0.4;          // a tech roll or a roll on the floor
const WAKE_AT = 0.2;         // lying down this long before the wake-up options open
// Dashes (Tekken 7): tap forward twice to dash in, back twice to backdash out. Both can be
// cancelled into an attack after a few frames; a backdash can be cancelled into a crouch (and from
// there into another backdash), which is how a backdash chain covers ground quickly.
const DASH_WIN = 0.22;        // the two taps must fall within this time
const STANCE_MAX = 1.6, STANCE_ACT = 6 * F; // a stance lasts this long; its moves come out after this
const DASH_T = 16 * F, DASH_V = 9;     // forward dash: ~1 m
const BDASH_T = 20 * F, BDASH_V = 8;   // backdash: ~1.1 m
const DASH_ATK = 6 * F;       // attacks come out of a dash from this frame
const BDASH_ATK = 10 * F;     // ...and out of a backdash from this one
const BDASH_CROUCH = 8 * F;   // a backdash can be crouch-cancelled from this frame
// Wall splat, after Tekken: a body knocked into a screen hard enough is slammed flat against it at
// whatever height it hit, held there for an instant, then slides down the paper into a slump. Hits
// while it slides prop it back up a little (a wall combo), until a knockdown, a launcher or the
// fourth hit crumples it off the screen. Lows never splat; neither does a body that already did
// in this combo.
const SPLAT_SPEED = 1.6;       // speed into the screen that splats a falling or juggled body
const SPLAT_SPEED_STAND = 2.6; // ...and a standing one reeling from a hit
const WALL_STICK = 0.14;       // pressed flat against the paper before it starts to slide
const WALL_SINK_T = 0.75;      // from the slam to slumped on the floor, with no further hits
const WALL_G = -7;             // the slide: gravity against the paper's friction...
const WALL_SLIDE_V = 2.2;      // ...and the speed it never slides faster than
const WALL_PROP = 0.4;         // a hit on the wall takes back this much of the slump
export const SIDEWALK_V = 2.4; // sidewalk speed (a sidestep peaks at 4.8)
export const WALL_HITS = 4;   // hits on the wall before it gives way (a knockdown ends it sooner)
export const SPLAT_RANGE = 1.8; // a wall-splat move (splat) hitting a body this close to a screen splats it
const BUFFER_F = 8;    // presses this many frames before recovery or stun ends come out on the first free frame
export const BREAK_F = 26; // frames to break a throw

export class Fighter {
  constructor(scene, opts) {
    this.scene = scene;
    this.moveId = 0;
    this.ink = 0;
    this.t = 0;
    this.trail = new Trail(scene);
    this.setChar(opts);
    this.L = {}; for (const k in this.mk) this.L[k] = { x: 0, y: 0 };
    this.V = { a: new THREE.Vector3(), b: new THREE.Vector3() };
    this.fwd = { x: 1, z: 0 };
    this.facingSign = 1;
    this.cam = { rx: 1, rz: 0, nx: 0, nz: 1 };
    this.reset(opts.x, opts.z || 0);
  }

  // A character is a look plus a fighting style; switching rebuilds the figure in place.
  setChar(c) {
    if (this.r) { this.scene.remove(this.r.root); this.r.root.traverse((o) => o.geometry?.dispose?.()); }
    this.look = c.look; this.size = c.size || 1; this.name = c.name; this.char = c;
    this.style = STYLES[c.style];
    this.build();
    this.ribbon = new Ribbon(this.r.root, this.look.ribbon, this.look.ribbonN || 8, 0.09, 0.06);
    this.L = {}; for (const k in this.mk) this.L[k] = { x: 0, y: 0 };
    this.ang = { ...this.style.stance }; this.vel = {}; for (const j of JOINTS) this.vel[j] = 0;
  }

  build() {
    const L = this.look;
    const grad = gradient();
    this.mats = [];
    const toon = (color) => { const m = new THREE.MeshToonMaterial({ color, gradientMap: grad }); this.mats.push(m); return m; };
    const M = { top: toon(L.top), pants: toon(L.pants), skin: toon(L.skin), belt: toon(L.belt), hair: toon(L.hair ?? L.line), hat: toon(L.hatColor ?? 0xb9a57c) };
    const line = outlineMaterial(L.line, 0.011);
    const g = () => new THREE.Group();
    // a solid part plus its ink outline
    const part = (parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rz = 0) => {
      const m = new THREE.Mesh(geo, mat), o = new THREE.Mesh(geo, line);
      for (const k of [m, o]) { k.position.set(x, y, z); k.scale.set(sx, sy, sz); k.rotation.z = rz; parent.add(k); }
      return m;
    };
    const root = g(), pelvis = g(); root.add(pelvis);
    pelvis.rotation.order = 'YZX';
    // hips and sash
    part(pelvis, capsule(0.13, 0.12), M.pants, 0, -0.02, 0, 1, 1, 1);
    pelvis.children.slice(-2).forEach((k) => { k.rotation.x = Math.PI / 2; });
    part(pelvis, new THREE.CylinderGeometry(0.165, 0.165, 0.07, 18), M.belt, 0, 0.08, 0, 1, 1, 1.15);
    const leg = (z) => {
      const thigh = g(); thigh.position.set(0, 0, z); pelvis.add(thigh);
      part(thigh, capsule(0.095, 0.3), M.pants, 0, -0.24);
      const shin = g(); shin.position.y = -0.48; thigh.add(shin);
      part(shin, capsule(0.08, 0.3), L.shorts ? M.skin : M.pants, 0, -0.2); // shorts: bare shins
      const foot = g(); foot.position.y = -0.46; shin.add(foot);
      part(foot, capsule(0.045, 0.13), M.skin, 0.05, -0.02, 0, 1, 1, 1.15, Math.PI / 2);
      return { thigh, shin, foot };
    };
    const L1 = leg(-0.12), L2 = leg(0.12); // lead (left) and rear (right)
    const torso = g(); pelvis.add(torso);
    torso.rotation.order = 'YZX';
    part(torso, capsule(0.13, 0.14), M.top, 0, 0.2, 0, 1, 1, 1.15);
    part(torso, sphere(0.17), M.top, 0.01, 0.44, 0, 0.95, 1.05, 1.32);
    const neck = g(); neck.position.y = 0.6; torso.add(neck);
    part(neck, new THREE.CylinderGeometry(0.05, 0.055, 0.14, 10), M.skin, 0, 0.03);
    const head = g(); head.position.y = 0.1; neck.add(head);
    part(head, sphere(0.115), M.skin, 0.02, 0.1, 0, 1, 1.08, 0.95);
    if (L.hat) {
      part(head, new THREE.ConeGeometry(0.36, 0.17, 26), M.hat, 0.02, 0.24);
      part(head, new THREE.CylinderGeometry(0.12, 0.12, 0.03, 16), M.belt, 0.02, 0.15); // headband
    }
    if (L.spiky) { // short spiky hair swept back, and a cloth headband
      part(head, sphere(0.119), M.hair, -0.01, 0.125, 0, 1, 0.9, 1);
      const spikes = [[0, 0.24, 0, -0.5], [-0.07, 0.22, 0.06, -1.0], [-0.07, 0.22, -0.06, -1.0], [-0.11, 0.17, 0, -1.6], [0.04, 0.22, 0.07, -0.3], [0.04, 0.22, -0.07, -0.3], [-0.1, 0.2, 0.09, -1.3], [-0.1, 0.2, -0.09, -1.3]];
      for (const [x, y, z, r] of spikes) {
        const sp = part(head, new THREE.ConeGeometry(0.045, 0.15, 5), M.hair, x, y, z);
        for (const k of head.children.slice(-2)) { k.rotation.z = r; k.rotation.x = z * 4; }
        void sp;
      }
      part(head, new THREE.CylinderGeometry(0.108, 0.112, 0.032, 16), toon(L.band ?? L.belt), 0.012, 0.168);
    }
    if (L.crop) { // close-cropped hair and a mongkol: a stiff corded ring round the head, its tail behind
      part(head, sphere(0.118), M.hair, -0.006, 0.122, 0, 1, 0.86, 1);
      const ring = toon(L.band ?? L.belt);
      part(head, new THREE.TorusGeometry(0.112, 0.016, 8, 24), ring, 0.012, 0.16, 0, 1, 1, 1);
      head.children.slice(-2).forEach((k) => { k.rotation.x = Math.PI / 2; });
      part(head, new THREE.CylinderGeometry(0.012, 0.008, 0.16, 6), ring, -0.15, 0.12, 0, 1, 1, 1, -0.5);
    }
    if (L.topknot) {
      part(head, sphere(0.118), M.hair, -0.005, 0.13, 0, 1, 0.95, 1);
      part(head, sphere(0.05), M.hair, -0.04, 0.26);
    }
    const arm = (z) => {
      const up = g(); up.position.set(0, 0.55, z); torso.add(up);
      part(up, capsule(0.062, 0.2), M.top, 0, -0.14);
      const fore = g(); fore.position.y = -0.3; up.add(fore);
      part(fore, capsule(0.052, 0.17), M.skin, 0, -0.12);
      const hand = g(); hand.position.y = -0.27; fore.add(hand);
      part(hand, sphere(0.066), L.wraps ? toon(L.wraps) : M.skin, 0, -0.03, 0, 1, 1.05, 0.9); // hand wraps
      return { up, fore, hand };
    };
    const A1 = arm(-0.21), A2 = arm(0.21);
    this.r = { root, pelvis, torso, neck, head, L1, L2, A1, A2 };
    this.scene.add(root);
    const MK = (obj, x, y) => ({ obj, v: new THREE.Vector3(x, y, 0) });
    this.mk = {
      pelvis: MK(pelvis, 0, 0), neck: MK(neck, 0, 0), head: MK(head, 0.02, 0.1),
      sh1: MK(A1.up, 0, 0), el1: MK(A1.fore, 0, 0), hand: MK(A1.hand, 0, -0.04),
      sh2: MK(A2.up, 0, 0), el2: MK(A2.fore, 0, 0), hand2: MK(A2.hand, 0, -0.04),
      hip1: MK(L1.thigh, 0, 0), knee1: MK(L1.shin, 0, 0), ankle1: MK(L1.foot, 0, 0), toe1: MK(L1.foot, 0.17, -0.04), heel1: MK(L1.foot, -0.07, -0.05),
      hip2: MK(L2.thigh, 0, 0), knee2: MK(L2.shin, 0, 0), ankle2: MK(L2.foot, 0, 0), toe2: MK(L2.foot, 0.17, -0.04), heel2: MK(L2.foot, -0.07, -0.05),
    };
    this.tmp = new THREE.Vector3();
  }

  reset(x, z) {
    Object.assign(this, {
      x, z, y: 0, vx: 0, vz: 0, vy: 0, grounded: true, hp: MAX_HP,
      state: 'idle', stateT: 0, move: null, moveT: 0, hitDone: false, moveLanded: false,
      crouching: false, recoilT: 0, stunT: 0, comboStep: 0, flashT: 0, walkDir: 1, lunging: false,
      pend: [], pendT: 0, chainBuf: [], hist: [], superBuf: 0, stepDir: 0, landLag: 0.07, spawnDone: false,
      wantSpawn: false, thrown: false, downHeld: 0, wsUntil: 0, crouchT: 0, grabT: 0, grabBy: null, grabKey: null, breakPressed: false,
      juggleHits: 0, bounded: false, spun: false, spinT: 0, spinA: 0, spinStart: false, boundPending: false, comboHits: 0, comboDmg: 0, route: null,
      rage: false, rageUsed: false, rageStart: false, rageArt: false,
      techAt: -9, techDir: 1, noTech: false, groundHit: false, techStart: false,
      splatDone: false, wallHits: 0, wallSink: 0, wallStickT: 0, wallStart: null, wallHitT: 9, wallN: null, slumped: false, lastLow: false, forceSplat: false, dfAt: -9,
    });
    this.ang = { ...this.style.stance }; this.vel = {}; for (const j of JOINTS) this.vel[j] = 0;
    this.moveId++;
    this.ribbon.placed = false;
    this.trail.s.length = 0;
  }

  // ---------------------------------------------------------------- queries
  setState(s) { if (this.state !== s) { this.state = s; this.stateT = 0; } }
  invuln() { return this.state === 'fall' || this.state === 'down' || this.state === 'getup' || this.state === 'ko' || this.state === 'techroll'; }
  // power crush: taking highs and mids without stopping
  armored() {
    const m = this.move;
    if (this.state !== 'attack') return false;
    if (m.isSuper && this.rageArt) return this.moveT <= m.active[1]; // a rage art takes highs and mids through its start-up
    return !!m.armor && this.moveT >= m.armorT && this.moveT <= m.active[1];
  }
  // ink art: a full gauge, or once a round while in rage (a rage art)
  canSuper() { return this.ink >= 100 || (this.rage && !this.rageUsed); }
  // which great art 3+4 throws now: the rage art while it is there (once a round), else the ink art
  superName() { return this.rage && !this.rageUsed ? this.style.rage : this.style.super; }
  // pay for it (name: the art about to be thrown) and return its name
  spendSuper(name = this.superName()) {
    if (name === this.style.rage) { this.rageUsed = true; this.rage = false; this.rageArt = true; }
    else { this.ink = 0; this.rageArt = false; }
    return name;
  }
  strikeInvuln() { return this.state === 'attack' && this.move.invuln && this.moveT < this.move.invuln; }
  // highs whiff over a crouch only once it has been held for 4 frames
  lowProfile() { return this.crouching && this.grounded && this.crouchT >= 4 * F - 1e-6; }
  canAct() { return ['idle', 'walk', 'crouch', 'block', 'land'].includes(this.state); }
  // 'low' when guarding low (crouching), 'highmid' when guarding standing, else null
  guard() {
    if (this.state === 'crouch') return 'low';
    if (this.state === 'block' || this.state === 'blockstun') return this.crouching ? 'low' : 'highmid';
    return null;
  }
  isActive() {
    const m = this.move;
    if (this.state !== 'attack' || !m.active) return false;
    const k = this.hitK || 0;
    if (k === 0) return !this.hitDone && this.moveT >= m.active[0] && this.moveT <= m.active[1];
    // a flurry's later hits follow only one that connected
    const w = m.flurry?.[k - 1];
    return !!w && this.moveLanded && this.moveT >= w[0] && this.moveT <= w[1];
  }
  // a flurry hit has landed: on to the next (skipping any whose time a late first hit has already passed)
  flurryNext() {
    const fl = this.move?.flurry; this.hitK = (this.hitK || 0) + 1;
    if (!fl) return;
    while (this.hitK < fl.length && fl[this.hitK - 1][1] < this.moveT + 0.5 / FPS) this.hitK++;
  }
  passing() { return this.invuln() || (this.state === 'attack' && this.move.pass && this.moveT < this.move.active[1] + 0.05); }
  side() { return { x: -this.fwd.z, z: this.fwd.x }; }
  // logical world position of a rig marker
  worldPt(name) {
    const l = this.L[name];
    return { x: this.x + this.fwd.x * l.x, z: this.z + this.fwd.z * l.x, y: this.y + l.y };
  }
  // position on screen plane of a rig-local point (for effects)
  visual(lx, ly) {
    return new THREE.Vector3(this.x + this.fwd.x * lx, this.y + ly, this.z + this.fwd.z * lx);
  }

  faceToward(opp, rate = Infinity, dt = 0) {
    const dx = opp.x - this.x, dz = opp.z - this.z, L = Math.hypot(dx, dz);
    if (L < 1e-4) return;
    const tx = dx / L, tz = dz / L;
    if (rate === Infinity) { this.fwd.x = tx; this.fwd.z = tz; return; }
    const cur = Math.atan2(this.fwd.z, this.fwd.x), tgt = Math.atan2(tz, tx);
    let d = tgt - cur; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    const a = cur + Math.max(-rate * dt, Math.min(rate * dt, d));
    this.fwd.x = Math.cos(a); this.fwd.z = Math.sin(a);
  }

  // ---------------------------------------------------------------- input helpers
  dirs(inp) {
    const f = this.facingSign > 0 ? inp.right : inp.left, b = this.facingSign > 0 ? inp.left : inp.right;
    return { f, b, d: inp.down, u: inp.up };
  }
  digit(inp) {
    const { f, b, d, u } = this.dirs(inp);
    return 5 + (f ? 1 : b ? -1 : 0) + (u ? 3 : d ? -3 : 0);
  }
  // →N↓↘ (Tekken's f,n,d,df): forward, back to neutral, down, down-forward, each straight after the
  // other, ending on the ↘ reached at `at` (default: the latest one). Nothing else may come between:
  // walking forward and crouching, or rolling →↘↓↘, is not it.
  fnddf(win = 0.32) {
    const H = this.hist;
    for (let j = H.length - 1; j >= 3 && this.t - H[j].t <= win + 1e-6; j--) {
      if (H[j].d !== 3) continue;
      return H[j - 1].d === 2 && H[j - 2].d === 5 && H[j - 3].d === 6 && this.t - H[j - 3].t <= win + 0.12;
    }
    return false;
  }
  // ordered subsequence of directions within a time window
  motion(seq, win) {
    if (seq.length === 3 && seq[0] === 6 && seq[1] === 2 && seq[2] === 3) return this.fnddf(win);
    let i = seq.length - 1;
    for (let j = this.hist.length - 1; j >= 0 && i >= 0; j--) {
      const h = this.hist[j];
      if (this.t - h.t > win) break;
      if (h.d === seq[i]) i--;
    }
    return i < 0;
  }
  // Decide the move for a set of buttons, given the stick and recent motions.
  decide(btns, inp) {
    const key = [...btns].sort().join('+');
    const cur = this.digit(inp);
    const { f, b, d } = this.dirs(inp);
    const S = this.style, NORMALS = S.normals;
    if (key === '3+4' && f && NORMALS['f+3+4'] && this.state !== 'stance') return NORMALS['f+3+4'];
    if ((key === '3+4' || key === '1+2+3+4') && this.canSuper()) return this.superName();
    // out of a dash, a sidestep / sidewalk or the stance, its own moves come first
    const ctx = { dash: 'dash', step: 'ss', stance: 'st' }[this.state];
    if (ctx && NORMALS[`${ctx}+${key}`]) return NORMALS[`${ctx}+${key}`];
    for (const sp of S.specials) if (btns.has(sp.btn) && cur === sp.cur && sp.seqs.some(([q, w]) => this.motion(q, w))) return this.justFrame(sp.move, this.pendAt);
    // 8-way direction in Tekken notation. Down-forward (df) gives standing moves; only straight
    // down (d) and down-back (db) give crouching ones. 'ws' = while rising out of a crouch.
    const dir = d ? (f ? 'df' : b ? 'db' : 'd') : inp.up && f ? 'uf' : this.t < this.wsUntil ? 'ws' : f ? 'f' : b ? 'b' : '';
    const look = (k) => {
      if (dir && NORMALS[`${dir}+${k}`]) return NORMALS[`${dir}+${k}`];
      if (dir === 'db' && NORMALS[`d+${k}`]) return NORMALS[`d+${k}`];
      return NORMALS[k];
    };
    const exact = look(key);
    if (exact) return exact;
    // fall back to the highest-priority single button
    for (const k of ['2', '1', '4', '3']) if (btns.has(k)) return look(k);
    return null;
  }

  // Just frame: the thunder uppercut's button pressed on the very frame ↘ is reached (or the next one)
  // becomes the just-frame version
  justFrame(name, at) {
    const S = this.style;
    if (!S.jf || name !== S.mv('crane') || at == null) return name;
    const d = at - this.dfAt;
    return d > -0.5 * F && d < 1.5 * F ? S.jf : name;
  }

  // The frame a move starts on is its frame 1 (Tekken counting): an i10 move hits on the 10th frame
  // including the one it was entered on, so a move at -10 is punished by i10 exactly.
  startMove(name, chained = false) {
    if (MOVES[name]?.stance) { this.enterStance(); return; }
    // a string's next hit entered well after it could have been: a delayed hit (no longer a sure
    // combo, but it counter-hits a button pressed in the gap)
    this.delayed = chained && this.move && this.move.chainAt < 9 && this.moveT > this.move.chainAt + 5 * F;
    this.move = MOVES[name]; this.moveName = name; this.moveT = F;
    this.startKeys = null;
    this.hitDone = false; this.hitK = 0; this.flurryCH = false; this.blockPull = false; this.recoilT = 0; this.wantStance = false; this.moveLanded = false; this.moveHit = false; this.moveId++; this.spawnDone = false;
    this.comboStep = chained ? this.comboStep + 1 : 0;
    if (!chained) this.chainBuf.length = 0; // the presses that started this move are used up
    this.crouching = !!this.move.crouch;
    if (!this.move.isSuper) this.rageArt = false;
    this.state = 'attack'; this.stateT = 0;
    if (this.grounded) { this.vx = 0; this.vz = 0; }
  }

  // ---------------------------------------------------------------- update
  update(dt, inp, opp) {
    this.t += dt; this.stateT += dt; this.opp = opp;
    this.recoilT = this.state === 'attack' ? Math.max(0, (this.recoilT || 0) - dt) : 0;
    this.flashT = Math.max(0, this.flashT - dt);
    this.bounceT = Math.max(0, (this.bounceT || 0) - dt);
    this.superBuf = inp.special ? 0.15 : Math.max(0, this.superBuf - dt);
    this.lunging = false;
    if (!this.rage && !this.rageUsed && this.hp > 0 && this.hp <= RAGE_HP) { this.rage = true; this.rageStart = true; }

    // direction history for command motions
    const d = this.digit(inp);
    if (!this.hist.length || this.hist[this.hist.length - 1].d !== d) { this.hist.push({ d, t: this.t }); if (d === 3) this.dfAt = this.t; }
    while (this.hist.length > 24) this.hist.shift();

    // collect button presses (simultaneous presses within two frames count as one input)
    for (let i = 0; i < 4; i++) if (inp.b[i]) { if (!this.pend.length) { this.pendT = 0; this.pendAt = this.t; this.pendInp = { left: inp.left, right: inp.right, up: inp.up, down: inp.down }; } this.pend.push(String(i + 1)); this.chainBuf.push({ k: String(i + 1), t: 0.3, at: this.t, down: inp.down, fwd: this.dirs(inp).f }); }
    if (this.pend.length) this.pendT += dt;
    // input leniency: a second button within LENIENCY frames of the first turns the move just started
    // into the two-button move (1 then 2 = 1+2), without having held every single press back a frame
    if (this.state === 'attack' && this.startKeys && this.moveT <= LENIENCY * F + 1e-6 && inp.b.some(Boolean)) {
      const keys = new Set(this.startKeys); inp.b.forEach((p, i) => { if (p) keys.add(String(i + 1)); });
      const combo = [...keys].sort().join('+');
      const name = keys.size > this.startKeys.size && this.decide(keys, this.startInp);
      // only a real two-button command (a throw, 1+2, ink art...), not just the other button
      const real = MOVES[name]?.isSuper || Object.keys(this.style.normals).some((k) => k === combo || k.endsWith('+' + combo));
      if (name && real && name !== this.moveName) {
        this.pend.length = 0; this.chainBuf.length = 0;
        if (MOVES[name].isSuper) this.spendSuper(name);
        this.startMove(name); this.startKeys = keys;
      }
    }
    for (const c of this.chainBuf) c.t -= dt;
    this.chainBuf = this.chainBuf.filter((c) => c.t > 0);

    // rising out of a crouch held for a moment opens a short window for while-rising moves
    if (inp.down) this.downHeld += dt;
    else { if (this.downHeld >= 10 * F) this.wsUntil = this.t + 12 * F; this.downHeld = 0; }
    this.crouchT = this.crouching ? this.crouchT + dt : 0;

    const s = this.state;
    if (s === 'attack') this.updateMove(dt, inp, opp);
    else if (s === 'step') this.updateStep(dt, inp, opp);
    else if (s === 'stance') this.updateStance(dt, inp, opp);
    else if (s === 'dash' || s === 'backdash') this.updateDash(dt, inp, opp);
    else if (this.canAct()) this.neutral(dt, inp, opp);
    else if (s === 'hitstun' || s === 'blockstun' || s === 'parried') {
      if (s === 'blockstun') this.crouching = inp.down; // switch guard height during block stun
      // holding down at the end of a hit's stun: it comes out already crouched (a high in a mix-up can be ducked)
      else if (s === 'hitstun' && this.grounded && this.stateT >= this.stunT - 4 * F) this.crouching = inp.down;
      this.pend.length = 0;
      if (this.stateT >= this.stunT) { this.setState(this.crouching ? 'crouch' : 'idle'); this.rebuffer(); }
    } else if (s === 'grabbed') {
      // break by pressing the button that matches the throwing hand (both buttons also work)
      for (let i = 0; i < 4; i++) if (inp.b[i] && (String(i + 1) === this.grabKey || (i < 2 && inp.b[0] && inp.b[1]))) this.breakPressed = true;
      if (inp.breakThrow) this.breakPressed = true;
      this.pend.length = 0;
    } else if (s === 'parry') {
      if (this.stateT >= 0.4) this.setState('idle');
      this.pend.length = 0;
    } else if (s === 'wallsplat') {
      this.pend.length = 0; this.wallHitT += dt;
      this.updateWall(dt);
    } else if (s === 'down') {
      // on the floor: stay down, spring up into a kick (3 or 4), or roll aside (a sidestep key)
      if (this.stateT > WAKE_AT && this.hp > 0) {
        const wake = this.style.mv('wakeup');
        if (inp.b[2] || inp.b[3] || inp.cmd === wake) { this.pend.length = 0; this.startMove(wake); return; }
        if (inp.ssIn || inp.ssOut) { this.startRoll(inp.ssIn ? -1 : 1); return; }
      }
      this.pend.length = 0;
      if (this.stateT > 0.75) this.setState('getup');
    } else if (s === 'techroll') {
      this.updateRoll();
      this.pend.length = 0;
    } else if (s === 'getup') {
      if (this.stateT > 0.45) { this.crouching = false; this.setState('idle'); }
    } else {
      // falling: a button pressed just before the floor breaks the fall (sidestep keys pick the side)
      if ((s === 'fall' || s === 'juggle') && inp.b.some(Boolean)) { this.techAt = this.t; this.techDir = inp.up ? -1 : 1; }
      this.pend.length = 0;
    }

    // physics
    if (this.grounded && this.y !== 0 && !(this.state === 'attack' && this.move?.hop)) this.y = 0;
    if (!this.grounded) {
      if (this.state === 'wallsplat') this.vy = this.wallStickT > 0 ? 0 : Math.max(-WALL_SLIDE_V, this.vy + WALL_G * dt);
      else this.vy += (this.state === 'juggle' ? JUG_G * (this.spinT > 0 ? SPIN_G : 1) : GRAV) * dt;
      if (this.spinT > 0) { this.spinT -= dt; this.spinA += SPIN_RATE * Math.max(0.25, this.spinT / SPIN_T) * dt; }
      this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; this.grounded = true; this.onLand(); }
    } else if (!this.lunging && this.state !== 'walk' && this.state !== 'step' && this.state !== 'block' && this.state !== 'techroll' && this.state !== 'dash' && this.state !== 'backdash' && !this.forceSplat) {
      const k = Math.exp(-12 * dt); this.vx *= k; this.vz *= k;
    }
    if (this.grounded && ['walk', 'step', 'dash', 'backdash', 'techroll'].includes(this.state)) wallSlide(this);
    this.x += this.vx * dt; this.z += this.vz * dt;
    const r = Math.hypot(this.x, this.z);
    if (r > ARENA_R) { this.x *= ARENA_R / r; this.z *= ARENA_R / r; }
    const wall = wallClamp(this);
    if (this.canAct()) { this.splatDone = false; this.forceSplat = false; } // once per combo
    if (this.forceSplat && this.state !== 'hitstun' && this.state !== 'juggle') this.forceSplat = false;
    if (wall && !this.splatDone && !this.lastLow && this.hp > 0 && this.y < 1.8 && (
      (this.forceSplat && wall.into > 0.2)
      || ((this.state === 'fall' || this.state === 'juggle') && wall.into > SPLAT_SPEED)
      || (this.state === 'hitstun' && wall.into > SPLAT_SPEED_STAND))) this.wallSplat(wall);
  }

  onLand() {
    if (this.state === 'juggle') {
      // a bound slams the body into the floor and it bounces once more into the air
      if (this.boundPending) { this.boundPending = false; this.grounded = false; this.vy = 5.4; this.wantBounce = true; this.bounceT = 0.25; this.vel.torso -= 900; this.vel.rot -= 700; return; }
      return this.floored();
    }
    if (this.state === 'fall') return this.floored();
    if (this.state === 'attack' && this.move.air) {
      this.landLag = (this.moveLanded && this.move.landLagHit) || this.move.landLag || 0.1;
      this.move = null; this.vx = 0; this.vz = 0; this.state = 'land'; this.stateT = 0;
    }
  }

  // landing on the floor from a fall: a tech roll if the button came in time, else lying down
  floored() {
    this.slumped = false; this.vx *= 0.3; this.vz *= 0.3; this.groundHit = false; this.bounded = false; this.freeBound = false; this.spun = false; this.spinT = 0; this.spinA = 0; // landed: the next time in the air can bound again
    if (this.hp > 0 && !this.noTech && this.t - this.techAt < TECH_WIN) { this.techStart = true; this.startRoll(this.techDir); return; }
    this.setState(this.hp <= 0 ? 'ko' : 'down');
  }
  // roll sideways (dir -1 = into the screen, +1 = toward the camera), back on the feet at the end
  startRoll(dir) {
    this.state = 'techroll'; this.stateT = 0; this.rollDir = dir; this.crouching = false; this.route = null;
  }
  updateRoll() {
    let sx = -this.fwd.z, sz = this.fwd.x;
    if (sx * this.cam.nx + sz * this.cam.nz < 0) { sx = -sx; sz = -sz; }
    const v = 3.6 * Math.sin(Math.PI * Math.min(1, this.stateT / ROLL_T)) * this.rollDir;
    this.vx = sx * v; this.vz = sz * v;
    if (this.stateT >= ROLL_T) { this.vx = 0; this.vz = 0; this.setState('idle'); }
  }
  // Slammed flat against a screen, back to it and facing the one who put it there, at the height it
  // hit (a juggled body sticks up high and slides down; a standing one buckles where it stands).
  wallSplat(wall) {
    this.move = null; this.route = null; this.crouching = false; this.slumped = false;
    this.state = 'wallsplat'; this.stateT = 0;
    this.grounded = this.y <= 0.01; this.vy = 0;
    this.wallN = { nx: wall.nx, nz: wall.nz }; this.wallSide = wall.side;
    this.vx = wall.nx * 0.5; this.vz = wall.nz * 0.5; // kept pressed into the paper
    this.splatDone = true; this.wallHits = 0; this.wallSink = 0; this.wallStickT = WALL_STICK; this.wallHitT = 0;
    if (this.opp) this.faceToward(this.opp); else { this.fwd.x = -wall.nx; this.fwd.z = -wall.nz; }
    this.vel.torso += 900; this.vel.neck -= 900; this.vel.s1 -= 600; this.vel.s2 -= 600;
    this.wallStart = wall; // for the effects (main.js)
  }
  // the screen behind gave way: the body goes through it, floating up and out, open to one more combo
  wallBreak() {
    const n = this.wallN; this.move = null; this.route = null; this.slumped = false; this.wallStart = null;
    this.state = 'juggle'; this.stateT = 0; this.grounded = false; this.y = Math.max(this.y, 0.35);
    this.juggleHits = 0; this.noTech = true; this.spinT = 0; this.spinA = 0;
    this.vy = 4.6; this.vx = n.nx * 2.2; this.vz = n.nz * 2.2;
    this.vel.rot -= 800; this.vel.torso -= 600; this.vel.neck += 500;
  }
  updateWall(dt) {
    const n = this.wallN; this.vx = n.nx * 0.5; this.vz = n.nz * 0.5;
    if (this.wallStickT > 0) { this.wallStickT -= dt; return; }
    if (!this.grounded && this.y <= 0.01) { this.y = 0; this.grounded = true; }
    this.wallSink = Math.min(1, this.wallSink + dt / WALL_SINK_T);
    // slumped all the way down: sits against the screen, then topples over (no tech: the attacker has the oki)
    if (this.wallSink >= 1 && this.grounded) {
      this.state = 'down'; this.stateT = 0; this.slumped = true; this.noTech = true; this.groundHit = false;
      this.vx = -n.nx * 0.3; this.vz = -n.nz * 0.3; this.route = null;
    }
  }
  // hit by a wall-splat move near a screen: driven back into it, and splatted however softly it lands
  splatDrive(dir) {
    this.forceSplat = true; this.vx = dir.x * 6; this.vz = dir.z * 6;
  }
  // a hit on the wall: the body jolts, is propped back up a little and pinned again for an instant,
  // until a knockdown, a launcher or too many hits crumple it off the screen
  wallHurt(dir, m, weight) {
    this.wallHits++; this.wallHitT = 0;
    this.vel.torso += 600 * (0.7 + weight * 0.4); this.vel.neck -= 700; this.vel.tw += 300 * (m.from || 0);
    if (m.bound) {
      // a bound on the screen peels the body off it and slams it into the floor; it bounces up off the wall
      // (a splat happens once per combo, so this always bounds, even after a bound in the air)
      const n = this.wallN; this.route = null; this.slumped = false;
      this.state = 'juggle'; this.stateT = 0; this.grounded = false; this.y = Math.max(this.y, 0.35);
      this.juggleHits = 0; this.noTech = false; this.bounded = true; this.boundPending = true; this.freeBound = true;
      this.vy = -11; this.vx = -n.nx * 0.8; this.vz = -n.nz * 0.8; this.vel.rot += 600; return;
    }
    if (m.knockdown || m.lift || this.wallHits >= WALL_HITS) {
      // crumples: knocked a little off the paper and down to the floor
      const n = this.wallN; this.knock({ x: -n.nx, z: -n.nz }, { push: 3.5 }, 'finish');
      this.vy = m.lift ? 3.4 : 1.6; this.vx = -n.nx * 1.1; this.vz = -n.nz * 1.1; return;
    }
    this.wallSink = Math.max(0, this.wallSink - WALL_PROP);
    this.wallStickT = WALL_STICK * 0.6;
    if (!this.grounded) this.vy = 0;
    else if (this.wallSink < 0.15 && weight >= 1) { this.grounded = false; this.y = 0.02; } // a heavy blow lifts it back up the paper a touch
  }
  // a low strike on a body lying on the floor: it stays down a little longer (once per knockdown)
  groundHurt(dir, weight = 1) {
    this.groundHit = true; this.flash(0.1, 0x6a1a12);
    this.stateT = Math.min(this.stateT, 0.25);
    this.vx = dir.x * 1.2; this.vz = dir.z * 1.2;
    this.vel.torso += 500 * weight; this.vel.neck -= 600 * weight; this.vel.k1 -= 500; this.vel.k2 -= 400;
    if (this.hp <= 0) this.setState('ko');
  }

  neutral(dt, inp, opp) {
    if (!opp.passing()) this.faceToward(opp);
    const { f, b } = this.dirs(inp);
    if (this.state === 'land' && this.stateT < this.landLag) { this.pend.length = 0; return; }
    if (this.superBuf > 0 && this.canSuper()) { this.superBuf = 0; this.startMove(this.spendSuper()); return; }
    if (inp.cmd) { // CPU shortcut for command moves
      if (MOVES[inp.cmd]?.isSuper) { if (!this.canSuper()) return; this.startMove(this.spendSuper()); return; } // the CPU asks for 'an art'
      if (MOVES[inp.cmd]) { this.startMove(inp.cmd); return; }
    }
    if (this.pend.length && (this.pendT >= BTN_WAIT || this.pend.length >= 2)) {
      const btns = new Set(this.pend); this.pend.length = 0;
      const dirInp = this.pendInp || inp;
      const name = this.decide(btns, dirInp);
      if (MOVES[name]?.isSuper) this.spendSuper(name);
      if (name) { this.startMove(name); this.startKeys = btns; this.startInp = dirInp; return; }
    }
    if (this.pend.length) return; // waiting a frame for a possible second button
    // crouch dash (→↓↘ with no button): the moment ↘ is reached
    if (this.style.cdash && this.hist.length && this.hist[this.hist.length - 1].d === 3 && this.hist[this.hist.length - 1].t === this.t && this.fnddf(0.3)) {
      this.startMove(this.style.cdash); return;
    }
    if (inp.ssIn || inp.ssOut) { this.startStep(inp.ssIn ? -1 : 1); return; }
    if (!inp.down && this.tapped(6)) { this.startDash(1); return; }
    if (!inp.down && this.tapped(4)) { this.startDash(-1); return; }
    const sp = this.side();
    if (inp.down) {
      this.crouching = true; this.vx = 0; this.vz = 0;
      this.setState(b ? 'block' : 'crouch'); return;
    }
    this.crouching = false;
    if (b) {
      this.vx = -this.fwd.x * 1.3; this.vz = -this.fwd.z * 1.3; this.setState('block'); return;
    }
    if (f) { this.vx = this.fwd.x * 2.3; this.vz = this.fwd.z * 2.3; this.walkDir = 1; this.setState('walk'); }
    else { this.vx = 0; this.vz = 0; this.setState('idle'); }
    void sp;
  }

  // keep presses from the last moment so a move can be buffered during recovery
  rebuffer() {
    this.pend = this.chainBuf.filter((c) => c.t > 0.3 - BUFFER_F * F).map((c) => c.k);
    this.pendT = BTN_WAIT; this.chainBuf.length = 0; this.pendInp = null;
  }

  // a direction tapped twice: it was just pressed again, after a neutral moment, within DASH_WIN
  tapped(dg) {
    const h = this.hist, n = h.length;
    return n >= 3 && h[n - 1].d === dg && h[n - 1].t === this.t && h[n - 2].d === 5 && h[n - 3].d === dg && this.t - h[n - 3].t < DASH_WIN;
  }
  startDash(dir) {
    this.state = dir > 0 ? 'dash' : 'backdash'; this.stateT = 0; this.crouching = false;
    this.vel.torso += dir > 0 ? 500 : -400;
  }
  updateDash(dt, inp, opp) {
    if (!opp.passing()) this.faceToward(opp);
    const back = this.state === 'backdash', T = back ? BDASH_T : DASH_T;
    const u = Math.min(1, this.stateT / T), v = (back ? -BDASH_V : DASH_V) * Math.pow(1 - u, 1.5);
    this.vx = this.fwd.x * v; this.vz = this.fwd.z * v;
    // attacks out of the dash
    if (this.stateT > (back ? BDASH_ATK : DASH_ATK) - 1e-6) {
      if (inp.cmd && MOVES[inp.cmd] && !MOVES[inp.cmd].isSuper) { this.startMove(inp.cmd); return; }
      if (this.pend.length && (this.pendT >= BTN_WAIT || this.pend.length >= 2)) {
        const btns = new Set(this.pend); this.pend.length = 0;
        const name = this.decide(btns, this.pendInp || inp);
        if (name && !MOVES[name].isSuper) { this.startMove(name); return; }
      }
    }
    // a backdash cancelled into a crouch: it stops at once, and can backdash again from there
    if (back && inp.down && this.stateT > BDASH_CROUCH - 1e-6) { this.vx *= 0.3; this.vz *= 0.3; this.crouching = true; this.setState('crouch'); return; }
    if (this.stateT >= T) { this.vx = 0; this.vz = 0; this.setState('idle'); }
  }
  // Tekken crush properties: frames of a move in which highs (hcrush) or lows (lcrush) pass over it
  moveFrame() { return this.state === 'attack' ? Math.round(this.moveT / F) : -1; }
  highCrush() { const c = this.state === 'attack' && this.move.hcrush, f = this.moveFrame(); return !!c && f >= c[0] && f <= c[1]; }
  lowCrush() { const c = this.state === 'attack' && this.move.lcrush, f = this.moveFrame(); return !!c && f >= c[0] && f <= c[1]; }

  // The stance: it cannot guard, and a blow that lands there is a counter hit. Back leaves it to guard,
  // down to crouch; forward shuffles in. Its own moves (ST+button) come out after a few frames.
  // quick: entered off a hit with a stance move, the next stance move comes out at once (the mix-up)
  enterStance(quick = false) {
    this.stanceN = (this.stanceN || 0) + 1; this.stanceQuick = quick;
    this.move = null; this.state = 'stance'; this.stateT = 0; this.crouching = false; this.vx = 0; this.vz = 0;
  }
  updateStance(dt, inp, opp) {
    this.faceToward(opp);
    const { f, b } = this.dirs(inp);
    if (b) { this.setState('block'); return; }
    if (inp.down) { this.crouching = true; this.setState('crouch'); return; }
    if (this.stateT > STANCE_MAX) { this.setState('idle'); return; }
    const v = f ? 1.2 : 0; this.vx = this.fwd.x * v; this.vz = this.fwd.z * v;
    const act = this.stanceQuick ? 0 : STANCE_ACT;
    if (this.stateT >= act && inp.cmd && MOVES[inp.cmd] && !MOVES[inp.cmd].isSuper && !MOVES[inp.cmd].stance) { this.pend.length = 0; this.startMove(inp.cmd); return; } // CPU
    if (this.stateT >= act && this.pend.length && (this.pendT >= BTN_WAIT || this.pend.length >= 2)) {
      const btns = new Set(this.pend); this.pend.length = 0;
      const name = this.decide(btns, this.pendInp || inp);
      if (name && !MOVES[name]?.isSuper && !MOVES[name]?.stance) { this.startMove(name); return; }
    }
  }

  // sidestep: dir -1 = into the screen, +1 = toward the camera
  startStep(dir) {
    this.stepDir = dir; this.state = 'step'; this.stateT = 0; this.crouching = false; this.sidewalk = false;
  }
  updateStep(dt, inp, opp) {
    this.faceToward(opp);
    // ↗ + a button at the very start of a step into the screen: it was an up-forward move (the cut kick)
    if (this.stepDir < 0 && this.stateT < 6 * F && this.pend.length && this.dirs(inp).f && inp.up) {
      const btns = new Set(this.pend), name = this.decide(btns, inp);
      if (name && MOVES[name]?.hop) { this.pend.length = 0; this.vx = 0; this.vz = 0; this.startMove(name); return; }
    }
    const T = 20 * F; // 20-frame sidestep, cancellable into an attack from frame 8
    // lateral direction: perpendicular to the fight axis, toward/away from the camera
    let sx = -this.fwd.z, sz = this.fwd.x;
    if (sx * this.cam.nx + sz * this.cam.nz < 0) { sx = -sx; sz = -sz; }
    // sidewalk: the step's direction held past the step keeps circling round the opponent at a steady
    // pace, until it is let go (or back / forward is held). Attacks come out of it at once; it can be thrown.
    const held = this.stepDir < 0 ? inp.up : inp.down;
    if (this.sidewalk) {
      const { f, b } = this.dirs(inp);
      if (!held || f || b) { this.sidewalk = false; this.vx = 0; this.vz = 0; this.setState('idle'); return; }
    } else if (this.stateT > T * 0.5 && held) this.sidewalk = true;
    const v = (this.sidewalk ? SIDEWALK_V : 4.8 * Math.sin(Math.PI * Math.min(1, this.stateT / T))) * this.stepDir;
    this.vx = sx * v; this.vz = sz * v;
    // a sidestep can be cancelled into an attack after a moment
    if (this.stateT > 8 * F - 1e-6 && inp.cmd && MOVES[inp.cmd] && !MOVES[inp.cmd].isSuper) { this.startMove(inp.cmd); return; }
    if (this.stateT > 8 * F - 1e-6 && this.pend.length && (this.pendT >= BTN_WAIT || this.pend.length >= 2)) {
      const btns = new Set(this.pend); this.pend.length = 0;
      const name = this.decide(btns, this.pendInp || inp);
      if (name && !MOVES[name].isSuper) { this.startMove(name); return; }
    }
    if (this.stateT >= T && !this.sidewalk) { this.vx = 0; this.vz = 0; this.setState('idle'); }
  }

  updateMove(dt, inp, opp) {
    const m = this.move;
    this.moveT += dt;
    // a jumping move (the cut kick): the feet leave the floor over its hop frames
    if (m.hop && this.grounded) { const fr = this.moveT / F, [a, b, h] = m.hop; this.y = fr > a && fr < b ? h * Math.sin(Math.PI * (fr - a) / (b - a)) : 0; }
    // Tracking (Tekken-style): every move turns to follow the opponent early in its start-up.
    // A linear move stops following TRACK_STOP frames before it becomes active, so a sidestep
    // started inside that window makes it whiff; a homing move keeps following until it is over.
    // An arc keeps following a target that moves toward the side its limb swings in from.
    if (m.active && !opp.passing()) {
      const sd = this.side(), lat = (opp.x - this.x) * sd.x + (opp.z - this.z) * sd.z;
      const until = m.arc === 'homing' || (m.arc === 'arc' && lat * m.from > 0) ? m.active[1] : m.trackEnd;
      if (this.moveT < until) this.faceToward(opp, m.arc === 'line' ? 10 : 14, dt);
    }
    if (m.lunge) for (const [t, v0, d] of m.lunge) if (this.moveT >= t && this.moveT < t + d) {
      // a long rush (stopAt) pulls up in front of the opponent instead of running through it
      const gap = m.stopAt ? Math.hypot(opp.x - this.x, opp.z - this.z) - m.stopAt : Infinity, v = Math.max(0, Math.min(v0, gap / dt));
      this.vx = v * this.fwd.x; this.vz = v * this.fwd.z; this.lunging = true;
    }
    // forward held at any point after the blow (3~→): the move ends in the stance
    if (m.toStance === 'f' && m.active && this.moveT > m.active[0] && this.dirs(inp).f) this.wantStance = true;
    // blocked while unsafe: the follow-through carries the body into the guard over its recovery,
    // ending within a punisher's reach (Tekken's recoveries are built the same way)
    if (this.blockPull && this.grounded && m.active && this.moveT > m.active[1]) {
      const dx = opp.x - this.x, dz = opp.z - this.z, d = Math.hypot(dx, dz), over = d - PUNISH_GAP;
      if (over > 0 && d > 1e-4) {
        const left = Math.max(3 * F, (m.total - this.moveT) * 0.7), k = Math.min(over, (over / left) * dt);
        this.x += (dx / d) * k; this.z += (dz / d) * k;
      }
    }
    if (m.launch && this.grounded && this.moveT >= m.launch[0] && this.moveT < m.launch[0] + 0.05) {
      this.grounded = false; this.vy = m.launch[2]; this.vx = this.fwd.x * m.launch[1]; this.vz = this.fwd.z * m.launch[1];
    }
    // chains and special cancels
    // the wave dash: →N↓↘ again while crouch dashing starts the next crouch dash, again and again
    const H = this.hist, last = H[H.length - 1];
    if (this.style.cdash && this.moveName === this.style.cdash && this.moveT > 5 * F && last && last.d === 3 && last.t === this.t && !this.chainBuf.length && this.fnddf(0.3)) {
      this.startMove(this.style.cdash); return;
    }
    if (this.moveT >= m.chainAt && this.comboStep < 3 && inp.cmd) {
      const chainTo = m.chain && Object.values(m.chain).find((n) => n === inp.cmd || baseOf(n) === inp.cmd);
      const cancelOk = this.moveLanded && !m.air && this.style.specialSet.has(inp.cmd);
      if (chainTo || cancelOk) { this.startMove(chainTo || inp.cmd, true); return; }
    }
    if (this.moveT >= m.chainAt && this.comboStep < 3) {
      const keys = new Set(this.chainBuf.map((c) => c.k));
      if (keys.size) {
        let next = null;
        if (this.moveLanded && !m.air) {
          const cmd = this.decide(keys, inp);
          if (this.style.specialSet.has(cmd)) next = cmd;
        }
        let used = null;
        const fwd = this.dirs(inp).f;
        // oldest press first; the direction held with the press picks the branch (or the one held now)
        if (!next && m.chain) for (const c of this.chainBuf) {
          const k = c.k, n0 = ((c.down || inp.down) && m.chain[`d+${k}`]) || ((c.fwd || fwd) && m.chain[`f+${k}`]) || m.chain[k];
          const n = n0 && this.justFrame(n0, c.at);
          if (n) { next = n; used = k; break; }
        }
        if (next) {
          // keep any newer press of another button: it may already be the next hit of the string
          this.chainBuf = used ? this.chainBuf.filter((c) => c.k !== used) : [];
          this.pend.length = 0; this.startMove(next, true); return;
        }
      }
    }
    if (this.moveT >= (this.moveHit && m.hitTotal ? m.hitTotal : m.total)) {
      if (m.air && !this.grounded) return; // stay in the move until landing
      this.move = null;
      this.rebuffer();
      // into the stance: always (toStance true), or when forward is held at the end (toStance 'f')
      const hitIn = m.toStance === 'hit' && this.moveHit && opp.state !== 'juggle';
      if ((m.toStance === true || hitIn || (m.toStance === 'f' && (this.wantStance || this.dirs(inp).f) && opp.state !== 'juggle')) && !inp.down && !this.dirs(inp).b) { this.enterStance(!!m.mixup && this.moveHit && opp.state === 'hitstun'); return; }
      this.crouching = inp.down;
      this.setState(inp.down ? 'crouch' : 'idle');
    }
  }

  // ---------------------------------------------------------------- combat reactions
  // ctl (from the combo routes): { blow } off-route hit, { finish } route ender, { pop, carry } route step
  // stunF: hitstun in frames from the attacker's frame data; stagger: a counter-hit stagger
  // part: where the blow landed (high = head, mid = body, low = legs); weight 0..2 = how hard it was
  hurt(dir, m, ctl = null, stunF = 12, stagger = false, part = 'mid', weight = 1) {
    this.move = null; this.flash(0.06 + weight * 0.03, 0x6a1a12);
    this.hitPart = part; this.lastLow = m.height === 'low';
    if (this.hp <= 0) return this.knock(dir, m, ctl?.finish ? 'finish' : null);
    if (this.state === 'wallsplat') return this.wallHurt(dir, m, weight);
    if (ctl?.finish) return this.knock(dir, { push: 5.5 }, 'finish');
    if (this.state === 'juggle' || !this.grounded || m.lift) return this.juggle(dir, m, ctl);
    if (m.knockdown && !stagger) return this.knock(dir, m);
    this.state = 'hitstun'; this.stateT = 0; this.stunT = (stunF - 0.5) * F; this.staggered = stagger;
    this.vx = dir.x * m.push; this.vz = dir.z * m.push;
    // the body recoils from the spot that was struck, harder for heavier blows
    const k = 0.7 + weight * 0.45;
    // A blow from the attacker's right lands on our left: the left side is driven back
    // (positive twist turns the rear side forward). Circular blows twist hard, straight ones a little.
    const tsd = (m.from || 0) * (m.arc === 'arc' ? 1 : m.arc === 'homing' ? 0.8 : 0.3);
    this.vel.tw += 900 * k * tsd; this.vel.ct += 700 * k * tsd;
    if (part === 'high') { this.vel.neck -= 1400 * k; this.vel.torso += 700 * k; this.vel.ct += 500 * k; }
    else if (part === 'low') { this.vel.k1 -= 900 * k; this.vel.k2 -= 700 * k; this.vel.torso += 200 * k; }
    else { this.vel.torso -= 900 * k; this.vel.neck += 500 * k; this.vel.s1 -= 400 * k; this.vel.s2 -= 400 * k; }
  }
  flash(t, color) { this.flashT = t; this.flashColor = color; }
  // Launched or hit in the air: the body floats and can be hit again until it lands.
  juggle(dir, m, ctl = null) {
    const launch = this.state !== 'juggle', air = !this.grounded;
    // a bound move slams any body that is off the floor, in a route or not (once until it is relaunched from the floor)
    const bound = m.bound && air && !this.bounded;
    // tailspin: a swipe across a body already floating, off a route's own steps
    const spin = !!m.tailspin && this.state === 'juggle' && !bound && !this.spun && !ctl?.route && !ctl?.finish;
    this.state = 'juggle'; this.stateT = 0; this.grounded = false; this.crouching = false;
    if (launch) {
      this.juggleHits = 0; this.boundPending = false; this.noTech = false;
      if (!air) { this.bounded = false; this.freeBound = false; this.spun = false; this.relifts = 0; }
      this.spinT = 0; this.spinA = 0;
    } else {
      this.juggleHits++;
      if (this.juggleHits >= JUGGLE_MAX && !bound) return this.knock(dir, m);
    }
    // freeBound: bounded off a route, so the next hit finishes the combo (main.js routeHit)
    if (bound) { this.bounded = true; this.boundPending = true; this.freeBound = !ctl || !!ctl.bound; this.vy = -11; this.vel.rot += 600; }
    else if (spin) { this.spun = true; this.spinT = SPIN_T; this.spinStart = true; this.vy = Math.min(SPIN_VY, Math.sqrt(2 * -JUG_G * SPIN_G * Math.max(0.1, 1.0 - this.y))); this.vel.rot += 500; }
    else if (launch) this.vy = m.lift || 4.5;
    // the just-frame thunder in the air lifts the body back up to a height (twice a combo)
    else if (m.relift && (this.relifts || 0) < 2) { this.relifts = (this.relifts || 0) + 1; this.vy = Math.sqrt(2 * -JUG_G * Math.max(0.15, m.relift - this.y)); }
    // a route step names the height the body should float up to, so early or late hits feel the same
    else if (ctl?.apex) this.vy = Math.sqrt(2 * -JUG_G * Math.max(0.12, ctl.apex - this.y));
    else this.vy = (m.pop ?? (m.knockdown ? 3.5 : 2.9)) * Math.pow(0.9, this.juggleHits);
    // every air hit carries the body further than the last, so a long combo drifts out of reach on its
    // own (no break): off a route the drift grows fast, a route's own steps (tuned to connect) a little
    const n = launch ? 0 : this.juggleHits, onRoute = !!ctl?.route;
    const carry = spin ? SPIN_CARRY : m.relift && !launch && this.relifts && this.vy > 0 && !bound ? 0.3 : (ctl?.carry ?? m.carry ?? 0.7) * (1 + (onRoute ? 0.06 : 0.32) * n);
    this.vx = dir.x * carry; this.vz = dir.z * carry;
    this.vel.rot += 250; this.vel.torso += 400; this.vel.neck -= 400;
  }
  // kind: 'finish' = a route's ender
  knock(dir, m, kind = null) {
    this.move = null; if (this.flashT <= 0) this.flash(0.14, 0x7a1810);
    const air = this.state === 'juggle' || !this.grounded;
    this.state = 'fall'; this.stateT = 0; this.grounded = false; this.crouching = false;
    this.route = null;
    this.noTech = kind === 'finish'; // a finished route leaves them on the floor
    const p = m ? Math.max(3.5, m.push) : 4;
    this.vy = kind === 'finish' ? 6 : air ? 2.5 : 5.5;
    this.vx = dir.x * p; this.vz = dir.z * p;
    this.vel.rot += 300; this.vel.torso += 400; this.vel.neck -= 600;
  }
  blockHit(dir, m, stunF) {
    this.move = null;
    this.state = 'blockstun'; this.stateT = 0; this.stunT = (stunF - 0.5) * F;
    this.vx = dir.x * m.push * 0.8; this.vz = dir.z * m.push * 0.8;
    // the guard is knocked back: arms jolt and the body rocks, harder for heavier blows
    const k = 0.6 + Math.min(2, m.dmg / 7);
    this.vel.s1 -= 500 * k; this.vel.s2 -= 400 * k; this.vel.torso += 300 * k; this.vel.e1 += 300 * k;
    // the guard on the struck side takes the blow
    const tsd = (m.from || 0) * (m.arc === 'line' ? 0.3 : 1);
    this.vel.tw += 500 * k * tsd; if (tsd < 0) this.vel.s2 -= 300 * k; else if (tsd > 0) this.vel.s1 -= 300 * k;
    this.flash(0.08, 0x3c4a58);
  }

  // ---------------------------------------------------------------- animation
  targetPose() {
    const s = this.state, t = this.t, S = this.style, N = S.stance;
    const rest = this.crouching ? S.crouch : N;
    switch (s) {
      case 'idle': return [{ ...N, ...S.idle(t) }, 300];
      case 'walk': return [{ ...N, ...S.walk(t) }, 600];
      case 'dash': return [{ ...N, ...S.walk(t * 2), torso: (N.torso || 0) + 10 }, 700];
      case 'backdash': return [{ ...N, ...S.walk(-t * 2), torso: (N.torso || 0) - 6 }, 700];
      case 'stance': if (S.chamber) { const b = Math.sin(t * 6); return [{ ...S.chamber, py: 0.02 * b, k2: S.chamber.k2 - 4 * b }, 700]; }
        return [{ ...N, torso: (N.torso || 0) - 10, neck: (N.neck || 0) + 6, h1: (N.h1 || 0) + 14, k1: (N.k1 || 0) - 22, h2: (N.h2 || 0) - 6, k2: (N.k2 || 0) - 18 }, 600];
      case 'step': return [{ ...POSES.step, s1: N.s1, e1: N.e1, s2: N.s2, e2: N.e2, tw: N.tw }, 900];
      case 'crouch': return [S.crouch, 700];
      case 'block': case 'blockstun': {
        if (this.crouching) return [S.crouchBlock, 1600];
        const ph = t * 8, sn = Math.sin(ph);
        return [{ ...S.block, h1: S.block.h1 + 6 * sn, h2: S.block.h2 - 6 * sn }, 1600];
      }
      case 'parry': return [POSES.parry, 2000];
      case 'land': return [POSES.land, 900];
      case 'hitstun': {
        if (this.staggered) return [POSES.stagger, 450];
        if (this.crouching) return [POSES.crouchHit, 450];
        return [this.hitPart === 'high' ? POSES.hitHigh : this.hitPart === 'low' ? POSES.hitLow : POSES.hitMid, 450];
      }
      case 'grabbed': return [POSES.grabbed, 900];
      case 'wallsplat': return [POSES.wallsplat, 900];
      case 'throwing': return [this.move.keys[1][1], 1400];
      case 'parried': return [POSES.parried, 900];
      case 'fall': case 'juggle': return this.bounceT > 0 ? [POSES.lying, 1400] : [POSES.fall, 260];
      case 'down': case 'ko': return [POSES.lying, 260];
      case 'getup': case 'techroll': return [POSES.getup, 300];
      case 'win': case 'intro': return [POSES.win, 200];
      case 'attack': {
        let key = this.move.keys[0];
        for (const k of this.move.keys) if (this.moveT >= k[0]) key = k;
        return [key[1] || rest, key[2]];
      }
    }
    return [N, 300];
  }

  animate(dt) {
    const [pose, k] = this.targetPose();
    const c = 2 * Math.sqrt(k) * 0.72, sub = 4, h = dt / sub;
    const a = this.ang, v = this.vel;
    // a spin winds tw a full turn; once the move is over take the short way back to the guard
    if (this.state !== 'attack') { while (a.tw - pose.tw > 180) a.tw -= 360; while (a.tw - pose.tw < -180) a.tw += 360; }
    for (let i = 0; i < sub; i++) for (const j of JOINTS) {
      v[j] += (k * (pose[j] - a[j]) - c * v[j]) * h;
      a[j] += v[j] * h;
    }
    const R = this.r;
    if (this.mcDirty) { this.mcDirty = false; for (const [n] of MC_GROUPS) this.grp(n).rotation.set(0, 0, 0); }
    R.pelvis.position.x = a.px;
    R.pelvis.rotation.z = a.rot * DEG;
    R.torso.rotation.z = a.torso * DEG;
    R.neck.rotation.z = a.neck * DEG;
    R.A1.up.rotation.z = a.s1 * DEG; R.A1.fore.rotation.z = a.e1 * DEG; R.A1.hand.rotation.z = a.w1 * DEG;
    R.A2.up.rotation.z = a.s2 * DEG; R.A2.fore.rotation.z = a.e2 * DEG;
    R.L1.thigh.rotation.z = a.h1 * DEG; R.L1.shin.rotation.z = a.k1 * DEG; R.L1.foot.rotation.z = -(a.rot + a.h1 + a.k1) * DEG;
    R.L2.thigh.rotation.z = a.h2 * DEG; R.L2.shin.rotation.z = a.k2 * DEG; R.L2.foot.rotation.z = -(a.rot + a.h2 + a.k2) * DEG;

    // pass 1: measure the rig untwisted, in its own side plane (facing +x, feet on y = 0).
    // The hit logic uses these numbers, so twisting the body never changes reach.
    const root = R.root;
    R.pelvis.rotation.y = 0; R.torso.rotation.y = 0;
    for (const k of ['A1', 'A2']) R[k].up.rotation.y = 0;
    for (const k of ['L1', 'L2']) R[k].thigh.rotation.y = 0;
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(this.size);
    R.pelvis.position.y = 0;
    root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const n of GROUND) minY = Math.min(minY, this.measure(n).y);
    minY = Math.min(minY, this.measure('head').y - 0.13 * this.size);
    R.pelvis.position.y = -minY / this.size + 0.03 + a.py;
    root.updateMatrixWorld(true);
    for (const n in this.mk) { const p = this.measure(n); this.L[n].x = p.x; this.L[n].y = p.y; }

    // pass 2: the real 3D figure, turned to face the opponent, with the body twist added
    this.facingSign = this.fwd.x * this.cam.rx + this.fwd.z * this.cam.rz >= 0 ? 1 : -1;
    R.pelvis.rotation.y = a.tw * DEG;
    const twn = ((((a.tw + 180) % 360) + 360) % 360) - 180; // a spin's +360 counts as the same facing
    R.torso.rotation.y = a.ct * DEG - twn * DEG * 0.35; // the chest turns back toward the opponent a little
    // The twist turns the whole body, and with it the plane the limbs swing in. The hit logic
    // measures the untwisted rig, where every strike goes straight at the opponent, so the striking
    // limb is turned back onto the line of attack as it extends. Blending it in over a few frames
    // is what draws the arc: a roundhouse rises out to the side, then whips in onto the target.
    const sk = this.state === 'attack' && this.move && STRIKER[this.move.hitbox];
    const m0 = this.move, on = sk && this.moveT >= m0.active[0] - 7 / 60 && this.moveT <= m0.active[1] + 10 / 60;
    const yawOf = { L1: twn, L2: twn, A1: twn * 0.65 + a.ct, A2: twn * 0.65 + a.ct }; // accumulated yaw at each limb root
    this.aimW ||= { A1: 0, A2: 0, L1: 0, L2: 0 };
    for (const k in this.aimW) {
      const tgt = on && sk[0] === k ? 1 : 0;
      this.aimW[k] += (tgt - this.aimW[k]) * Math.min(1, dt * (tgt ? 22 : 10));
      // and angled in toward the centre line, since the shoulder or hip sits off to one side
      R[k][k[0] === 'A' ? 'up' : 'thigh'].rotation.y = (-yawOf[k] + CONVERGE[k]) * DEG * this.aimW[k];
    }
    this.applyMocap(dt);
    root.position.set(this.x, this.y, this.z);
    root.rotation.set(0, Math.atan2(-this.fwd.z, this.fwd.x) + (this.state === 'juggle' ? this.spinA * DEG : 0), 0);
    root.updateMatrixWorld(true);

    const flash = this.flashT > 0 ? this.flashColor ?? 0x777066
      : this.armored() ? (this.rageArt ? 0x7a0c06 : 0x5c4a12) // armored: a dull gold sheen (a rage art: red)
      : this.rage ? (Math.sin(this.t * 7) > 0 ? 0x4a0c08 : 0x2a0604) : 0; // rage: a slow red pulse
    if (flash !== this.flashing) { this.flashing = flash; for (const m of this.mats) m.emissive.setHex(flash); }

    // the ribbon hangs from the head as it is drawn (after the captured motion has moved it): from
    // the top knot of the hair, or the back of the headband. It is a flat strip, kept in the plane
    // through the middle of the head so that the head never hides where it is tied on.
    const vF = this.vx * this.fwd.x + this.vz * this.fwd.z;
    const knot = (this.knotV ||= new THREE.Vector3()).set(...(this.look.topknot ? [-0.04, 0.26, 0] : [0.02, 0.15, 0]));
    root.worldToLocal(this.r.head.localToWorld(knot));
    if (!this.look.topknot) knot.x -= 0.11; // the headband's edge, behind the head
    const mid = (this.midV ||= new THREE.Vector3()).set(0.02, 0.1, 0);
    root.worldToLocal(this.r.head.localToWorld(mid));
    this.ribbon.mesh.position.z = mid.z;
    this.ribbon.update(dt, knot.x, knot.y, vF);

    // a brush streak behind the striking limb
    const m = this.move;
    const seg = m && TRAIL[m.hitbox];
    // (a rising blow draws its stroke all the way up out of the crouch)
    if (this.state === 'attack' && seg && this.moveT >= (m.rise ? 0.03 : m.active[0] - 0.05) && this.moveT <= m.active[1] + 0.04) {
      this.V.a.copy(this.mk[seg[0]].v).applyMatrix4(this.mk[seg[0]].obj.matrixWorld);
      this.V.b.copy(this.mk[seg[1]].v).applyMatrix4(this.mk[seg[1]].obj.matrixWorld);
      if (m.rise) this.trail.tint(m.jf ? [0.16, 0.24, 1.0] : [0.05, 0.04, 0.06], 0.32); else this.trail.tint(m.height === 'low' ? [0.22, 0.29, 0.35] : m.knockdown || m.lift || m.bound ? [0.45, 0.08, 0.06] : [0.06, 0.05, 0.05],
        m.startF >= 18 || m.knockdown || m.lift || m.bound ? 0.26 : 0.16);
      this.trail.push(this.V.a, this.V.b);
    }
    this.trail.update(dt);
  }

  grp(n) { const i = n.indexOf('.'); return i < 0 ? this.r[n] : this.r[n.slice(0, i)][n.slice(i + 1)]; }

  // Blend the visible body toward a motion-capture clip: the move's own clip while attacking (its
  // timeline stretched so the impact frame lands on the first active frame), or the style's looping
  // stance clip while standing, walking forward, guarding or crouching. Switching clips cross-fades
  // from the last pose.
  applyMocap(dt) {
    // (a throw holds its clip on the grab frame while the victim can still break it)
    // (a crouch dash has no clip of its own: it is the crouch, thrown forward; see duckPose)
    const atk = (this.state === 'attack' || this.state === 'throwing') && (MC[this.moveName] || (this.move?.duck && MC_LOOP.crouch));
    const st = this.state, guard = st === 'block' || st === 'blockstun';
    const loop = !atk && ((st === 'idle' || st === 'walk') ? MC_LOOP[this.style.id + '_' + st]
      : st === 'stance' ? (this.style.chamber ? null : MC_LOOP[this.style.id + '_stance'] || null)
      : st === 'dash' || st === 'backdash' ? MC_LOOP[this.style.id + '_walk']
      : st === 'crouch' || (guard && this.crouching) ? null : st === 'block' ? MC_LOOP.block : null);
    const clip0 = this.mcClip, u0 = this.mcU;
    if (atk) {
      this.mcClip = atk; this.mcMove = this.move; this.mcU = this.move.duck ? 0 : this.mcTime(atk, this.move, this.moveT);
      // blocked hard: the follow-through is stuck, crawling on at a third of its speed
      if (this.recoilT > 0) { this.recoilU ??= this.mcU; this.mcU = this.recoilU + (this.mcU - this.recoilU) * 0.35; }
    }
    else if (loop) {
      if (this.mcClip !== loop) this.mcLoopT = 0;
      this.mcClip = loop; this.mcMove = null;
      this.mcLoopT = (this.mcLoopT || 0) + dt * ({ walk: 1.25, dash: 2.4, backdash: -2 }[this.state] ?? 1);
      const nL = loop.frames.length - 1;
      this.mcU = (((this.mcLoopT * loop.fps) % nL) + nL) % nL;
    }
    const re = !atk && !loop && this.reactClip(dt);
    if (re) {
      this.mcClip = re[0]; this.mcMove = null; this.mcU = re[1];
    }
    // a second clip blended over the first (the slump down a screen)
    // a rising blow (the thunder uppercut) starts from the crouch and comes up out of it
    const rw = atk && this.move.rise && !MC[this.moveName] && MC_LOOP.crouch ? this.riseW() : 0; // (a clip with its own dip needs none)
    // an attack's recovery comes back to the guard: the idle loop's first frame, blended in
    const idleL = atk && st === 'attack' && !this.move.duck && MC_LOOP[this.style.id + '_idle'];
    const ew = idleL && rw <= 0.001 ? this.recoverW() : 0;
    const bl = rw > 0.001 ? { clip: MC_LOOP.crouch, u: 0, w: rw } : ew > 0.001 ? { clip: idleL, u: 0, w: ew } : re && re[2] && re[2].w > 0.001 ? re[2] : null, fb = bl && bl.clip.frames[Math.min(bl.clip.frames.length - 1, Math.max(0, bl.u | 0))];
    const live = atk || loop || (re && re[0]);
    // same clip, but a jump in it (hit again, a blocked hit and back to the guard): fade over it
    if (live && live === clip0 && this.mcW > 0.05) {
      const du = Math.abs(this.mcU - u0);
      if (du > 2.5 && !(live.loop && du > live.frames.length - 5)) this.mcFade = 1;
    }
    if (live && live !== this.mcLast) { if (this.mcLast && this.mcW > 0.05) this.mcFade = 1; this.mcLast = live; }
    const ending = atk && !idleL && this.moveT > this.move.total - 5 / FPS; // (one blending into the guard needs no fade)
    const tgt = live && !ending ? 1 : 0;
    this.mcW = (this.mcW || 0) + (tgt - (this.mcW || 0)) * Math.min(1, dt * (tgt ? 30 : 12));
    if (!live) this.mcLast = null;
    if (!this.mcClip || this.mcW < 0.01) { this.mcW = 0; this.mcFade = 0; return; }
    const c = this.mcClip, fr = c.frames, n1 = fr.length - 1, u = Math.max(0, Math.min(this.mcU, n1));
    const i0 = Math.floor(u), i1 = c.loop ? (i0 + 1) % n1 : Math.min(n1, i0 + 1), k = u - i0;
    // The captured kicks are mostly head kicks: swing the kicking leg about its hip so the foot
    // lands at the height the move hits (high / mid / low), most strongly at the impact frame.
    const mv = this.mcMove;
    const leg = mv && { foot1: 'L1', foot2: 'L2', hand: 'A1', hand2: 'A2', palm: 'A2' }[mv.hitbox], kk = c.kick;
    let pitch = 0;
    if (leg && kk && !kk.up) { // (an uppercut rises on its own path and is left as captured)
      const want = mv.aimY ?? (kk.arm ? PUNCH_Y : KICK_Y)[mv.height] ?? 1.0; // aimY: a strike aimed down (a bound)
      const d = Math.atan2(want - kk.hy, kk.hd) - Math.atan2(kk.ty - kk.hy, kk.hd);
      const s = u < c.imp ? (u - c.start) / Math.max(1, c.imp - c.start) : 1 - (u - c.imp) / Math.max(1, c.end - c.imp);
      const e = Math.max(0, Math.min(1, s));
      pitch = Math.max(-0.9, Math.min(0.9, d)) * e * e * (3 - 2 * e) * (1 - ew);
    }
    qR.setFromAxisAngle(Z_AXIS, pitch);
    const fade = this.mcFade || 0, prev = (this.mcPrev ||= {});
    const W = {}; // blended orientation of each group in the fighter's root space
    for (const [n, parent, src] of MC_GROUPS) {
      const g = this.grp(n), key = (src || n).replace('.', '');
      const a = fr[i0][key], b = fr[i1][key];
      qA.set(a[0], a[1], a[2], a[3]); qB.set(b[0], b[1], b[2], b[3]); qA.slerp(qB, k);
      if (fb) { const q = fb[key]; qB.set(q[0], q[1], q[2], q[3]); qA.slerp(qB, bl.w); }
      if (pitch && n.startsWith(leg)) qA.premultiply(qR);
      if (parent) qT.copy(W[parent]).invert().multiply(qA); else qT.copy(qA); // the clip pose, local to the parent
      g.quaternion.slerp(qT, this.mcW);
      if (fade > 0 && prev[n]) g.quaternion.slerp(prev[n], fade);
      (prev[n] ||= new THREE.Quaternion()).copy(g.quaternion);
      W[n] = parent ? W[parent].clone().multiply(g.quaternion) : g.quaternion.clone();
    }
    if (this.r.head) this.r.head.quaternion.identity();
    let y = fr[i0].y + (fr[i1].y - fr[i0].y) * k;
    if (fb) y += (fb.y - y) * bl.w;
    y = this.r.pelvis.position.y + (y - this.r.pelvis.position.y) * this.mcW;
    if (fade > 0 && this.mcPrevY !== undefined) y += (this.mcPrevY - y) * fade;
    this.r.pelvis.position.y = this.mcPrevY = y;
    // an attack blends in from the last pose in about two frames, so the strike shows at once
    this.mcFade = Math.max(0, fade - dt * (atk ? 30 : 10));
    this.mcDirty = true;
    if (atk && this.recoilT > 0) this.recoilPose();
    if (atk && this.move.duck) this.duckPose();
  }

  // the crouch dash (the wave dash): low at once, leaning into it, eyes up at the opponent; it
  // straightens a little only in its last frames, where the next one (or a blow) takes over
  duckPose() {
    const m = this.move, T = m.total, t = this.moveT;
    const p = Math.min(1, t / 0.05) * (1 - Math.max(0, Math.min(1, (t - (T - 0.08)) / 0.08)));
    const w = p * this.mcW, rot = (n, ang) => { qR.setFromAxisAngle(Z_AXIS, ang); this.grp(n).quaternion.premultiply(qR); };
    rot('torso', -0.42 * w); rot('neck', 0.38 * w); rot('A1.up', 0.2 * w); rot('A2.up', 0.2 * w);
  }
  // how much of the crouch is still in a rising blow: all of it at the start, none by the impact
  riseW() {
    const m = this.move, imp = m.active[0], u = Math.max(0, Math.min(1, this.moveT / imp));
    return m.rise * (1 - u * u);
  }

  // A big blow blocked: the striking limb bounces off the guard, the body flinches back and shrinks,
  // knees giving, shoulders up, head ducked, trembling, for the rest of its recovery: it looks
  // stuck and open, which it is (it is -10 or worse).
  recoil(onBlock) {
    const left = this.move ? this.move.total - this.moveT : 0;
    if (left <= 0) return;
    this.recoilT = left; this.recoilAll = left; this.recoilAmp = Math.min(1, 0.55 + (-onBlock - 10) * 0.06); this.recoilU = undefined;
    this.vel.torso += 900 * this.recoilAmp; this.vel.neck += 700; this.vel.s1 -= 500; this.vel.s2 -= 500;
  }
  recoilPose() {
    const e = Math.min(1, (this.recoilAll - this.recoilT) / 0.06), out = Math.min(1, this.recoilT / 0.1);
    const w = this.recoilAmp * e * out * this.mcW, sh = Math.sin(this.t * 70) * 0.025 * w;
    const rot = (n, ang) => { qR.setFromAxisAngle(Z_AXIS, ang); this.grp(n).quaternion.premultiply(qR); };
    rot('torso', (0.28 + sh) * w); rot('neck', -0.35 * w); // leaning back, chin tucked
    rot('A1.up', -0.4 * w); rot('A2.up', -0.4 * w);         // arms pulled back in
    this.r.pelvis.position.y -= 0.07 * w;                    // the knees give
  }

  // Which captured reaction to show, and where in it: [clip, frame]. Hits are squeezed into the
  // stun; a knockdown plays the fall while airborne, lies still, and starts the get-up in the last
  // part of the time on the floor so that it has room to breathe.
  reactClip(dt) {
    const s = this.state, R = MC_REACT;
    if (s === 'win' || s === 'intro') {
      const c = MC_POSE[this.style.id + '_' + s];
      if (c) return [c, Math.min(c.frames.length - 1, this.stateT * FPS_MC)];
    }
    const airborne = s === 'fall' || s === 'juggle';
    this.mcFallT = airborne ? (this.mcFallT || 0) + dt : 0;
    // a blocked hit on the standing guard: the clip's own flinch (its hands close in and the hips dip)
    if (s === 'blockstun' && !this.crouching) return [MC_LOOP.block, BLOCK_HIT.from + Math.min(1, this.stateT / Math.max(0.15, this.stunT)) * (BLOCK_HIT.to - BLOCK_HIT.from)];
    if (s === 'hitstun') {
      const c = this.staggered ? R.stagger : this.crouching ? R.crouchHit : this.hitPart === 'high' ? R.hitHigh : R.hitMid, n = c.frames.length - 1;
      return [c, Math.min(n, (this.stateT / Math.max(0.2, this.stunT)) * n * 0.9)];
    }
    if (airborne) return [R.down, Math.min(DOWN.lie, DOWN.fall + this.mcFallT * FPS_MC * 2)];
    if (s === 'down' && this.slumped && this.stateT < DOWN.rise + 0.2) return [R.wallSit, Math.min(R.wallSit.frames.length - 1, this.stateT * FPS_MC)];
    if (s === 'ko' || (s === 'down' && this.stateT < DOWN.rise)) return [R.down, DOWN.hold];
    if (s === 'down') return [R.getup, GETUP.from + ((this.stateT - DOWN.rise) / GETUP.time) * (GETUP.to - GETUP.from)];
    // on the wall: the head-snap reaction, held flung back, jolting again on each hit
    // on the wall: flung back flat (the head-snap reaction, jolting again on each hit), melting into the
    // slump against the screen as it slides; the higher it still is, the straighter the legs
    if (s === 'wallsplat') {
      const w = Math.min(this.wallSink, 1 - Math.min(1, this.y / 1.1));
      return [R.hitHigh, Math.min(9, 4 + this.wallHitT * FPS_MC), { clip: R.wallSit, u: 0, w: w * w * (3 - 2 * w) }];
    }
    if (s === 'techroll') return [R.getup, GETUP.from + Math.min(1, this.stateT / ROLL_T) * (GETUP.to - GETUP.from)];
    if (s === 'getup') return [R.getup, Math.min(GETUP.to, GETUP.from + ((0.75 - DOWN.rise + this.stateT) / GETUP.time) * (GETUP.to - GETUP.from))];
    return null;
  }

  mcTime(c, m, t) {
    const tA = m.active[0] + 0.5 / FPS; // the first active frame
    if (t <= tA) return c.start + (t / tA) * (c.imp - c.start);
    // a flurry: the clip's strikes play on the hits' frames, then the recovery after the last
    const fl = m.flurry && c.hits, E = fl ? m.flurryE : 0, imp = fl ? c.hits[c.hits.length - 1] : c.imp;
    if (fl && t <= tA + E) return c.imp + ((t - tA) / E) * (imp - c.imp);
    t -= E;
    // The recovery is shorter than the captured follow-through: squeezing all of it in played it at
    // two to six times its speed. It plays at most MC_RECOVER times as fast, as far as it gets, and
    // the guard is blended in over it (see recoverW).
    const rec = Math.max(1e-3, m.total - E - tA), span = c.end - imp;
    const part = Math.min(1, (MC_RECOVER * rec * (c.fps || 30)) / Math.max(1e-3, span));
    return imp + Math.min(1, (t - tA) / rec) * span * part;
  }
  // how far an attack's recovery has blended into the guard it comes back to (0 .. 1), over the
  // second half of the recovery, so the pose arrives where the idle loop starts
  recoverW() {
    const m = this.move, tA = m.flurry ? m.flurry[m.flurry.length - 1][1] : m.active[1], T = m.total, b = tA + 0.4 * (T - tA);
    const e = Math.max(0, Math.min(1, (this.moveT - b) / Math.max(1e-3, T - b)));
    return e * e * (3 - 2 * e);
  }

  measure(n) {
    const mk = this.mk[n];
    return this.tmp.copy(mk.v).applyMatrix4(mk.obj.matrixWorld);
  }
}
