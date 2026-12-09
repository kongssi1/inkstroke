import { WIN_HIT } from './audio.js';
// The cinema of the two great blows: the ink art (a full gauge) and the rage art (once a round, in
// rage). Built the way a 3D fighter stages its super moves:
//   1. activation: the world freezes for a breath, the camera rushes in on the one unleashing it, the
//      screen is letterboxed and a cut-in names the art (ink: black on paper; rage: red on black);
//   2. if it lands: a short film in slow motion: the impact in close-up, a low shot past the
//      attacker's shoulder as the blow drives through, then a wide sweep round the one sent flying,
//      with ink thrown at every beat and the art's name brushed across the screen;
//   3. blocked or whiffed: nothing more; the attacker is left stuck and open.
// Timing that the duel depends on (the freeze, the slow motion) is set in sim time from step(), so
// both sides of an online duel stay in step; everything here is otherwise only seen and heard.
import * as THREE from 'three';
import { MOVES } from './moves.js';

// each style's two arts: [glyph, name]
export const ARTS = {
  wc: { ink: ['百拳', 'HUNDRED FISTS'], rage: ['千筆', 'THOUSAND BRUSHSTROKES'] },
  tk: { ink: ['旋風', 'CYCLONE KICK'], rage: ['天墜', 'FALL OF HEAVEN'] },
  kr: { ink: ['嵐蹴', 'STORM KICK'], rage: ['一閃', 'THE LAST FLASH'] },
  mt: { ink: ['首相撲', 'CLINCH KNEES'], rage: ['鬼膝', 'DEMON KNEE'] },
};
const FREEZE = { ink: 0.5, rage: 0.72 }; // the activation freeze, seconds
const HIT_FREEZE = 0.32, SLOW = 0.18, SLOW_T = 1.45; // the landed blow: a freeze, then slow motion
const SHOTS_T = 1.75; // the landed blow's film
const OUT_T = 0.35;   // the camera's way back to the duel

// The match is won: the screen floods with ink and clears on the victory stage (victory.js), the
// winner alone on it. There it shows its art: a kata of its own signature blows, one after another,
// filmed close (the set is barely seen: the body fills the frame), then a held win pose. Each style
// is filmed its own way:
//   Wing Chun: down the centre line, tight on the fists, quick push-ins and a light hand-held sway;
//   Taekwondo: big sweeping orbits from the floor up, the camera rolling with the spinning kicks;
//   Karate: still, locked frames, then snap zooms on the moment of kime; no sway at all;
//   Muay Thai: low and heavy, a wide lens close in, a hard hand-held shake on every knee and elbow.
// A shot runs from one camera to another: [angle round the winner (degrees; 0 = straight in front,
// the sun behind it), distance, height, height looked at, field of view, roll (degrees)], eased over
// its seconds. kinds: 'face' frames the head, 'limb' follows the striking hand or foot, 'snap' lands
// at once and settles.
const BLOOM = 0.6, SWAP = 0.3; // the ink flood: the set is swapped while the screen is covered
// (long lenses from a few metres: the body fills the frame and the set behind it is a sliver)
const VICTORY = {
  wc: { sway: 0.012, kata: ['wc_jab', 'wc_chain2', 'wc_chain3', 'wc_chain4', 'wc_palms', 'wc_sidekick', 'wc_leap'], shots: [
    [0.72, [0, 9, 1.25, 1.2, 22, 0], [0, 5.1, 1.3, 1.25, 20, 0], 'snap'], // straight down the centre line
    [0.88, [80, 4.8, 1.35, 1.25, 22, -8], [35, 4.5, 1.35, 1.3, 20, 8], 'limb'], // a fast pass over the chain punches
    [0.72, [-80, 5.1, 0.5, 1.05, 26, 12], [-30, 4.8, 0.6, 1.1, 24, -4]], // low under the palms
    [0.64, [10, 2.4, 1.6, 1.55, 12, 0], [2, 2.2, 1.6, 1.55, 11, 0], 'face'],
    [1.04, [140, 5.1, 1.6, 1.15, 24, -10], [235, 5.1, 1.3, 1.15, 24, 10], 'limb'], // swung round the back
    [0.96, [60, 4.5, 0.3, 1.0, 28, 14], [18, 4.8, 0.45, 1.1, 26, 0]], // up from the floor
    [2.56, [25, 9.8, 1.2, 1.15, 22, 0], [12, 6.6, 1.2, 1.15, 22, 0], 'snap']] },
  tk: { sway: 0.006, kata: ['tk_kick', 'tk_double', 'tk_round', 'tk_moonkick', 'tk_k333', 'tk_cutkick', 'tk_axe'], shots: [
    [0.88, [-150, 5.1, 0.2, 1.0, 28, -16], [-40, 4.8, 0.3, 1.05, 28, 12], 'limb'], // a ground-level orbit under the kicks
    [0.96, [30, 4.8, 3.2, 1.0, 26, 0], [120, 4.8, 3.0, 1.0, 26, 18]], // from above, spinning with the turn
    [0.72, [70, 4.5, 0.4, 1.3, 24, 22], [40, 4.2, 0.5, 1.4, 24, -10], 'limb'], // up along the leg
    [0.8, [-30, 5.4, 1.0, 1.15, 24, -18], [-120, 5.4, 1.6, 1.15, 24, 18]],
    [0.64, [12, 2.4, 1.65, 1.6, 12, 0], [4, 2.2, 1.65, 1.6, 11, 0], 'face'],
    [1.04, [200, 5.4, 0.35, 1.2, 28, 14], [100, 5.1, 0.3, 1.25, 28, -14], 'limb'],
    [2.56, [50, 10.5, 3.4, 1.0, 22, 0], [22, 6.9, 1.4, 1.15, 22, 0], 'snap']] },
  kr: { sway: 0, kata: ['kr_jab', 'kr_k112', 'kr_whirl', 'kr_whirl3', 'kr_crane', 'kr_jf'], shots: [
    [0.8, [0, 5.4, 1.2, 1.15, 24, 0], [0, 5.4, 1.2, 1.15, 24, 0]], // still: a locked frame
    [0.48, [0, 9.8, 1.2, 1.2, 24, 0], [0, 4.5, 1.3, 1.3, 16, 0], 'snap'], // kime: a snap in
    [0.72, [90, 5.1, 1.0, 1.05, 24, 0], [90, 5.1, 1.0, 1.05, 24, 0]], // the side, locked
    [0.56, [90, 9, 1.0, 1.1, 26, 0], [60, 4.5, 1.0, 1.1, 18, 0], 'snap'],
    [0.64, [180, 5.4, 1.6, 1.2, 24, 0], [180, 5.4, 1.6, 1.2, 24, 0]], // behind, locked
    [0.48, [10, 2.4, 1.65, 1.6, 12, 0], [4, 2.2, 1.65, 1.6, 9, 0], 'face'], // the eyes
    [1.12, [-40, 4.8, 0.35, 1.2, 28, -8], [-30, 4.5, 0.35, 1.3, 28, -8], 'limb'],
    [2.4, [30, 11.2, 1.2, 1.15, 22, 0], [22, 6.6, 1.25, 1.2, 22, 0], 'snap']] },
  mt: { sway: 0.03, kata: ['mt_teep', 'mt_k34', 'mt_hook', 'mt_upper', 'mt_midkick', 'mt_round', 'mt_crush'], shots: [
    [0.96, [15, 5.1, 0.3, 1.25, 30, 6], [5, 4.2, 0.35, 1.3, 32, 0]], // low and wide, pushing in on the weight
    [0.8, [-100, 4.5, 1.2, 1.15, 26, -10], [-55, 4.2, 1.2, 1.15, 26, 4], 'limb'], // in close on the elbows
    [0.64, [10, 2.4, 1.5, 1.5, 12, 0], [0, 2.2, 1.5, 1.5, 11, 0], 'face'],
    [0.96, [60, 4.5, 0.25, 1.0, 30, 12], [100, 4.5, 0.25, 1.0, 30, 12], 'limb'], // the knees, from the floor
    [0.96, [170, 5.4, 1.4, 1.05, 24, -8], [210, 5.1, 1.2, 1.05, 24, 8]],
    [0.8, [-30, 4.8, 0.45, 1.25, 28, -14], [-10, 4.5, 0.4, 1.3, 30, 0]],
    [2.56, [-20, 9.8, 0.45, 1.4, 28, 0], [-10, 6.6, 0.45, 1.25, 28, 0], 'snap']] },
};
const V0 = (id) => VICTORY[id] || VICTORY.wc;
export const VICTORY_T = (id) => BLOOM + V0(id).shots.reduce((t, s) => t + s[0], 0);
const V = () => new THREE.Vector3();
const lerp = (a, b, t) => a + (b - a) * t;
const STEP_K = 1 / 60 / 0.35; // (the push-in on a blow dies away in a third of a second)
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export class Cine {
  // ctx: { game, slow, hud, fx, sfx, post, ground, toScreen }
  constructor(ctx) {
    this.c = ctx; this.on = null; this.t = 0; this.out = 0;
    this.pos = V(); this.look = V(); this.fov = 30; this.p0 = V(); this.l0 = V();
  }
  reset() { this.on = null; this.out = 0; this.c.hud.cine(null); this.c.post.cine(0, 0); document.body.classList.remove('victory'); this.c.hud.victory(null); this.c.hud.result(null); this.c.stage.hide(); this.c.sfx.stopVictory(); }
  get active() { return !!this.on; }

  // the match is won: the winner's film (see VICTORY)
  victory(f, foe) {
    const v = V0(f.style.id);
    this.on = { phase: 'win', f, foe, v, shots: v.shots, shot: -1, fw: { x: 0, z: 1 }, sd: { x: 1, z: 0 }, swapped: false, ki: 0, act: '', kick: 0 };
    this.t = 0; this.out = 0; this.lookInit = false;
    this.c.hud.cine(null); this.c.hud.bloom(); this.c.sfx.rise(0.5);
    this.c.music.play('victory', true, WIN_HIT - BLOOM - this.toPose(v.shots, 0)); // at once, its climax ending on the name
  }
  // film time from the start of shot k to the last cut, the pose and the name
  toPose(shots, k) { let t = 0; for (let i = k; i < shots.length - 1; i++) t += shots[i][0]; return t; }
  get victoryDone() { const o = this.on; return !!o && o.phase === 'win' && this.t >= BLOOM + o.shots.reduce((t, s) => t + s[0], 0); }
  // the striking limb: of the hands and feet, the one furthest out along the facing
  limb(f) {
    let best = null, bd = -Infinity;
    for (const n of ['hand', 'hand2', 'toe1', 'toe2']) { const p = f.measure(n), d = (p.x - f.x) * f.fwd.x + (p.z - f.z) * f.fwd.z + p.y * 0.15; if (d > bd) { bd = d; best = p.clone(); } }
    return best;
  }
  // a great blow begins (called from step on its first frame)
  start(f, kind) {
    const g = this.c.game, art = ARTS[f.style.id][kind];
    this.on = { phase: 'start', kind, f, foe: null, art, beat: 0 };
    this.t = 0;
    g.hitstop = Math.max(g.hitstop, FREEZE[kind]);
    const side = this.c.toScreen(f.visual(0, 1.2))[0] < innerWidth / 2 ? 0 : 1;
    this.c.hud.cine({ phase: 'start', kind, side, glyph: art[0], name: art[1], who: f.char?.name || f.name });
    const at = f.visual(0, 1.1);
    if (kind === 'rage') {
      this.c.sfx.gong(); this.c.sfx.drum(); this.c.hud.flash(0.55);
      this.c.fx.burst(at, f.fwd, 1.8);
      for (const s of [1, -1]) this.c.fx.ink(at, { x: f.fwd.z * s, z: -f.fwd.x * s }, 22, 5, 0.05);
      this.c.ground.splash(f.x, f.z, f.fwd.x, f.fwd.z, 1.4);
    } else {
      this.c.sfx.special(); this.c.sfx.drum(); this.c.hud.flash(0.35);
      this.c.fx.burst(at, f.fwd, 1.2);
      this.c.fx.ink(at, { x: -f.fwd.x, z: -f.fwd.z }, 26, 4, 0.04);
    }
    this.c.game.shake = Math.max(this.c.game.shake, kind === 'rage' ? 0.18 : 0.1);
  }
  // the blow landed clean: roll the film
  connect(att, def) {
    if (!this.on || this.on.f !== att) this.on = { kind: att.rageArt ? 'rage' : 'ink', f: att, art: ARTS[att.style.id][att.rageArt ? 'rage' : 'ink'] };
    Object.assign(this.on, { phase: 'hit', foe: def, beat: 0 });
    this.t = 0;
    const g = this.c.game;
    g.hitstop = Math.max(g.hitstop, HIT_FREEZE);
    this.c.slow(SLOW, SLOW_T);
    const side = this.c.toScreen(att.visual(0, 1.2))[0] < innerWidth / 2 ? 0 : 1;
    this.c.hud.cine({ phase: 'hit', kind: this.on.kind, side, glyph: this.on.art[0], name: this.on.art[1] });
  }
  // the blow was guarded or missed: the film is cut, the camera goes back
  cut() { if (this.on && this.on.phase === 'start') this.end(); }
  end() { this.on = null; this.out = OUT_T; this.c.hud.cine(null); }

  // sim time (STEP a tick, the freezes included)
  tick(dt) {
    if (this.out > 0) this.out = Math.max(0, this.out - dt);
    const o = this.on;
    this.c.fx.spriteRate = o && o.phase === 'hit' ? 4 : 1;
    if (!o) { this.c.post.cine(0, 0); return; }
    this.t += dt;
    if (o.phase === 'win') { this.winBeats(o); return; }
    const { fx, sfx, hud, ground } = this.c, f = o.f, d = o.foe;
    const mono = o.kind === 'ink' ? 1 : 0, red = o.kind === 'rage' ? 1 : 0;
    if (o.phase === 'start') {
      // the freeze: the colour drains (ink) or burns red (rage)
      const k = ease(this.t / 0.15);
      this.c.post.cine(mono * k * 0.85, red * k * 0.7);
      if (this.t > FREEZE[o.kind] + 0.65) this.end(); // it never landed (a whiff): back to the duel
      return;
    }
    // the film: three shots and their beats
    const k = ease(this.t / 0.08) * (1 - ease((this.t - SHOTS_T + 0.25) / 0.25));
    this.c.post.cine(mono * k, red * k * 0.85);
    const beats = [0, 0.36, 0.62, 0.98];
    while (o.beat < beats.length && this.t >= beats[o.beat]) {
      const b = o.beat++, at = d.visual(0, 1.1), dir = { x: d.x - f.x, z: d.z - f.z }, L = Math.hypot(dir.x, dir.z) || 1;
      dir.x /= L; dir.z /= L;
      if (b === 0) { // the impact
        fx.ink(at, dir, 40, 9, 0.045);
        sfx.hit(2); sfx.drum(); hud.flash(0.9); this.c.game.shake = 0.35;
      } else if (b < 3) { // the blow drives on through
        fx.ink(at, dir, 18, 6, 0.035); sfx.hit(1 + (b > 1)); this.c.game.shake = 0.18;
        ground.splat(d.x, d.z, dir.x, dir.z, 1.6);
        if (b === 1) hud.cine({ phase: 'name', kind: o.kind, glyph: o.art[0], name: o.art[1] });
      } else { // sent flying: the last great splash
        ground.splash(d.x, d.z, dir.x, dir.z, o.kind === 'rage' ? 3.2 : 2.6);
        const sp = this.c.toScreen(at); hud.inkScreen(sp, dir.x >= 0 ? 1 : -1, o.kind === 'rage' ? 0.7 : 0.55);
        sfx.gong(); hud.flash(0.5); this.c.game.shake = 0.25;
      }
    }
    if (this.t > SHOTS_T) this.end();
  }

  // the victory film's beats: the set swapped under the ink; then the kata, blow after blow, each
  // landing on the air with ink, sparks and a drum; on every cut ink on the floor; on the last cut
  // the win pose, the name, the great hit and the whole set flaring
  winBeats(o) {
    const { fx, sfx, hud, stage } = this.c, f = o.f;
    o.kick = Math.max(0, o.kick - STEP_K);
    if (!o.swapped && this.t >= SWAP) {
      o.swapped = true; stage.show(f, o.foe); document.body.classList.add('victory');
      f.state = 'idle'; f.stateT = 0; f.move = null;
    }
    if (this.t < BLOOM) return;
    let t = this.t - BLOOM, k = 0;
    while (k < o.shots.length - 1 && t >= o.shots[k][0]) t -= o.shots[k++][0];
    const last = k === o.shots.length - 1;
    // the kata: the next blow as soon as the last one is done (the last cut is the pose)
    if (!last) {
      while (o.ki < o.v.kata.length && !MOVES[o.v.kata[o.ki]]) o.ki++; // (a blow a style lacks is skipped)
      if (f.state !== 'attack' && o.ki < o.v.kata.length) {
        const name = o.v.kata[o.ki++];
        f.fwd.x = 0; f.fwd.z = 1; f.startMove(name);
      }
      const id = f.moveId + ':' + (f.hitK || 0);
      if (f.state === 'attack' && f.isActive() && o.act !== id) { // a blow lands on the air
        o.act = id; o.kick = 1;
        const at = this.limb(f), fin = o.ki >= o.v.kata.length;
        if (fin) fx.hit(at, f.fwd, 1, false); else fx.spark(at, f.fwd, 10, 4, 0.025);
        sfx.hit(fin ? 2 : 1); sfx.swoosh(1.2); stage.burst(fin ? 120 : 30); hud.flash(fin ? 0.3 : 0.1);
        this.c.game.shake = Math.max(this.c.game.shake, f.style.id === 'mt' ? 0.16 : 0.08);
        if (fin || f.style.id === 'kr') this.c.slow(0.3, fin ? 0.5 : 0.18); // the speed ramp on the blow that ends it (karate: on every kime)
      }
    }
    if (k === o.shot) return;
    o.shot = k;
    this.c.music.sync('victory', WIN_HIT - this.toPose(o.shots, k) + t); // (on the cut: back on time)
    if (!last) { sfx.taiko(0, 0.7); stage.stain(k % 3 === 2, 0.8); return; }
    f.move = null; f.state = 'win'; f.stateT = 0; f.fwd.x = 0; f.fwd.z = 1;
    hud.flash(0.6); this.c.game.shake = 0.18;
    sfx.taiko(0, 2); sfx.gong(); sfx.shimmer();
    stage.stain(true, 1.6); stage.stain(false, 1.3); stage.stain(false, 1); stage.burst(300);
    for (const s of [1, -1]) fx.ink(f.visual(0, 1.0), { x: s, z: -0.4 }, 18, 5, 0.035);
    hud.victory(f.char || { name: f.name, glyph: '' });
  }
  // the camera: after updateCamera has placed it for the duel, a cinematic shot takes over
  apply(camera, cam) {
    const o = this.on;
    if (!o && this.out <= 0) return;
    // the duel camera, as placed: where the shot blends from (on the way back)
    this.p0.copy(camera.position); camera.getWorldDirection(this.l0).multiplyScalar(4).add(camera.position);
    if (o) this.shot(o, cam);
    const w = o ? 1 : ease(this.out / OUT_T);
    const sh = this.c.game.shake;
    camera.position.lerpVectors(this.p0, this.pos, w);
    camera.position.x += (Math.random() - 0.5) * sh * 0.5 * w; camera.position.y += (Math.random() - 0.5) * sh * 0.5 * w;
    const look = V().lerpVectors(this.l0, this.look, w);
    camera.fov = lerp(30, this.fov, w); camera.updateProjectionMatrix();
    camera.lookAt(look);
    if (o && o.phase === 'win' && this.roll) camera.rotateZ(this.roll);
  }
  winShot(o) {
    let t = this.t - BLOOM, k = 0;
    while (k < o.shots.length - 1 && t >= o.shots[k][0]) t -= o.shots[k++][0];
    this.winAt(o, o.shots[k], t, o.shots[k][3]);
  }
  winAt(o, [T, a, b], t, kind) {
    const x = Math.min(1, t / T), u = kind === 'snap' ? 1 - Math.pow(1 - x, 4) : ease(x); // a snap zoom lands at once and settles
    const L = (i) => lerp(a[i] ?? 0, b[i] ?? 0, u), ang = (L(0) * Math.PI) / 180, R = L(1), f = o.f;
    const cx = Math.cos(ang), sn = Math.sin(ang), dx = o.fw.x * cx + o.sd.x * sn, dz = o.fw.z * cx + o.sd.z * sn;
    const pv = f.measure('pelvis').clone(); // (measure() hands back one shared vector)
    if (kind === 'face') {
      const h = f.measure('head');
      this.pos.set(h.x + dx * R, h.y + L(2) - L(3), h.z + dz * R); this.look.set(h.x, h.y - 0.1, h.z);
    } else if (kind === 'limb' && f.state === 'attack') { // the eye rides between the body and the striking limb
      const lm = this.limb(f), mx = (pv.x + lm.x) / 2, my = Math.max((pv.y + lm.y) / 2, pv.y + 0.2), mz = (pv.z + lm.z) / 2; // (not below the waist: the head stays in)
      this.look.lerp(V().set(mx, my, mz), this.lookInit ? 0.25 : 1); this.lookInit = true;
      this.pos.set(mx + dx * R, L(2) + f.y, mz + dz * R);
    } else {
      this.pos.set(pv.x + dx * R, L(2) + f.y, pv.z + dz * R); this.look.set(pv.x, L(3) + f.y, pv.z);
    }
    // never inside the body or in the way of the blow: kept clear of the hips, the head and the striking limb
    const clear = (p, r) => { const d = this.pos.distanceTo(p); if (d < r) { const k = V().subVectors(this.pos, p).normalize(); this.pos.addScaledVector(k, r - d); } };
    clear(pv, 0.95); clear(f.measure('head').clone(), kind === 'face' ? 0.7 : 0.8); if (f.state === 'attack') clear(this.limb(f), 0.9);
    // the style's hand-held sway, and a jolt and push-in on every blow
    const sw = o.v.sway * (1 + o.kick * 3), tt = this.t;
    this.pos.x += (Math.sin(tt * 7.3) + Math.sin(tt * 13.1) * 0.5) * sw; this.pos.y += Math.sin(tt * 9.7) * sw; this.pos.z += Math.cos(tt * 8.1) * sw;
    this.fov = L(4) * (1 - 0.12 * o.kick);
    this.roll = (L(5) * Math.PI) / 180 + Math.sin(tt * 5.1) * o.kick * 0.04;
  }
  shot(o, cam) {
    const f = o.f, t = this.t, fw = f.fwd;
    // the side that faces the duel camera, so the shots stay on the open side of the ring
    let sx = -fw.z, sz = fw.x; if (sx * cam.nx + sz * cam.nz < 0) { sx = -sx; sz = -sz; }
    const P = (b, fwd, side, y) => this.pos.set(b.x + fw.x * fwd + sx * side, y, b.z + fw.z * fwd + sz * side);
    const Lk = (b, y, fwd = 0) => this.look.set(b.x + fw.x * fwd, y, b.z + fw.z * fwd);
    if (o.phase === 'win') {
      if (!o.swapped) { this.pos.copy(this.p0); this.look.copy(this.l0); this.fov = 30; this.roll = 0; return; } // (the duel's camera, under the ink)
      if (this.t < BLOOM) { const sh = o.shots[0]; this.winAt(o, sh, 0, sh[3]); return; }
      return this.winShot(o);
    }
    if (o.phase === 'start') {
      const u = ease(t / FREEZE[o.kind]);
      if (o.kind === 'rage') { // from low in front, rushing in on the face
        P(f, lerp(1.3, 0.9, u), lerp(3.8, 2.6, u), lerp(0.55, 1.0, u)); Lk(f, lerp(1.25, 1.45, u), 0.1); this.fov = lerp(36, 28, u);
      } else { // from the side, circling round to the front
        P(f, lerp(-0.6, 0.7, u), lerp(4.0, 3.2, u), lerp(1.7, 1.4, u)); Lk(f, 1.3, 0.15); this.fov = lerp(34, 30, u);
      }
      return;
    }
    const d = o.foe, mid = { x: (f.x + d.x) / 2, z: (f.z + d.z) / 2 };
    if (t < 0.36) { // 1: the impact, close and from the side
      const u = t / 0.36;
      P(mid, 0, lerp(2.9, 2.5, u), 1.2); Lk(mid, 1.1); this.fov = lerp(32, 28, u);
    } else if (t < 0.98) { // 2: from low beyond the one struck, looking back up at the blow driving through
      const u = (t - 0.36) / 0.62;
      P(d, lerp(1.2, 1.6, u), lerp(1.9, 1.6, u), lerp(0.3, 0.45, u)); Lk(mid, lerp(1.0, 1.2, u)); this.fov = lerp(42, 36, u);
    } else { // 3: wide, sweeping round the one sent flying
      const u = ease((t - 0.98) / (SHOTS_T - 0.98)), a = lerp(-0.5, 0.7, u), R = lerp(4.6, 5.6, u);
      const ox = sx * Math.cos(a) + fw.x * Math.sin(a), oz = sz * Math.cos(a) + fw.z * Math.sin(a);
      this.pos.set(d.x + ox * R, lerp(1.6, 2.5, u), d.z + oz * R); this.look.set((d.x * 2 + f.x) / 3, 0.8 + d.y * 0.5, (d.z * 2 + f.z) / 3); this.fov = 34;
    }
  }
}
