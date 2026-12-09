import * as THREE from 'three';
import { Fighter, BREAK_F, RAGE_MUL, RAGE_HP, SPLAT_RANGE, MAX_HP } from './fighter.js';
import { COMBOS, NOTATION, baseOf, STYLES } from './moves.js';
import { CPU, blankInput } from './ai.js';
import { Input, packInput, unpackInput, EDGE_MASK } from './input.js';
import { Net, DELAY } from './net.js';
import { FX, Ground } from './fx.js';
import { buildBackground, paperOverlay, STAGES } from './background.js';
import { Sfx, Music } from './audio.js';
import { Hud } from './hud.js';
import { Training } from './training.js';
import { Settings } from './settings.js';
import { Cine } from './cine.js';
import { Walls, wallDist } from './arena.js';
import { VictoryStage } from './victory.js';
import { InkPost } from './post.js';

const PAPER = 0xeee4cd;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(PAPER);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(PAPER, 22, 95);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
const post = new InkPost(renderer); // the ink-painting pass (V toggles it)

paperOverlay();
const backdrop = buildBackground(scene);
const ground = new Ground(scene, 11, renderer);
const walls = new Walls(scene);
const fx = new FX(scene, ground, camera);
const sfx = new Sfx();
const music = new Music();
const hud = new Hud();
const input = new Input(canvas);

// light for the toon shading: a soft fill plus one key light from above
const hemi = new THREE.HemisphereLight(0xfff6e6, 0xb8ab92, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfffaf0, 2.2);
sun.position.set(3, 8, 5);
scene.add(sun);

// the stage: the opponent's home ground (sky, light, the far hills, the screens, the floor, the air)
function setStage(i) {
  const S = STAGES[i % STAGES.length];
  game.stage = i % STAGES.length;
  renderer.setClearColor(S.sky); scene.fog.color.setHex(S.sky);
  hemi.color.setHex(S.hemi[0]); hemi.groundColor.setHex(S.hemi[1]); hemi.intensity = S.hemi[2];
  sun.color.setHex(S.key[0]); sun.intensity = S.key[1];
  backdrop.set(S); walls.setTheme(S); ground.setTint(S.floor);
}

// the two characters: a look plus a fighting style
export const CHARS = [
  {
    id: 'wanderer', name: 'WANDERER', glyph: '墨', style: 'wc', art: 'WING CHUN · 詠春',
    intro: 'The road is long. Let us keep this short.', win: 'Ink dries. So do bruises.',
    look: { top: 0xe9e1cf, pants: 0x2b2927, skin: 0xd9c4a0, belt: 0xb3261e, line: 0x141211, hat: true, hatColor: 0xb8a37a, ribbon: 0xb3261e, ribbonN: 9 },
  },
  {
    id: 'pamuk', name: 'PAMUK', glyph: '破', style: 'tk', size: 1.05, art: 'TAEKWONDO · 跆拳',
    intro: 'Guard your head. It will not help.', win: 'My feet were faster than your eyes.',
    look: { top: 0x4a4540, pants: 0x1d1c1b, skin: 0xcbb28c, belt: 0xe6dcc6, hair: 0x161413, line: 0x0e0d0c, topknot: true, ribbon: 0x161413, ribbonN: 11 },
  },
  {
    // bare-chested karateka: the top is skin, so the torso and arms read as a bare upper body
    id: 'issen', name: 'ISSEN', glyph: '閃', style: 'kr', size: 1.04, art: 'KARATE · 空手',
    intro: 'One flash. That is all I need.', win: 'One flash, one ending.',
    look: { top: 0xc9ab86, pants: 0x24252e, skin: 0xc9ab86, belt: 0x121110, band: 0xb3261e, hair: 0x121110, line: 0x0d0c0b, spiky: true, ribbon: 0xb3261e, ribbonN: 10 },
  },
  {
    // nak muay: bare chest, shorts, hand wraps and the mongkol
    id: 'raksa', name: 'RAKSA', glyph: '膝', style: 'mt', size: 1.03, art: 'MUAY THAI · 泰拳',
    intro: 'First I pay my respects. Then I break you.', win: 'The ring remembers every knee.',
    look: { top: 0xb8915f, pants: 0x9a2a1f, skin: 0xb8915f, belt: 0xe8dfc8, band: 0xe8dfc8, hair: 0x14110f, line: 0x0d0b0a, crop: true, shorts: true, wraps: 0xece4d2, ribbon: 0x9a2a1f, ribbonN: 9 },
  },
];
const p1 = new Fighter(scene, { ...CHARS[0], x: -1.5 });
const p2 = new Fighter(scene, { ...CHARS[1], x: 1.5 });
const fighters = [p1, p2];
p1.isP1 = true;
const training = new Training();
p2.fwd = { x: -1, z: 0 };
let cpu = new CPU(1);

const game = {
  phase: 'title', mode: 'versus', phaseT: 0, round: 1, wins: [0, 0], timer: 60,
  hitstop: 0, floorStress: 0, drop: null, dropY: 0, timeScale: 1, slowT: 0, slowTo: 1, shake: 0, paused: false, said: false,
};
window.__game = { game, p1, p2, fighters };

// ---------------------------------------------------------------- camera
const cam = { nx: 0, nz: 1, dist: 7, mx: 0, mz: 0, zoom: 0, fb: null };
function resize() {
  renderer.setSize(innerWidth, innerHeight); post.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function updateCamera(dt, snap = false) {
  if (game.phase !== 'title' && camera.fov !== 30) { camera.fov = 30; camera.updateProjectionMatrix(); }
  const dx = p2.x - p1.x, dz = p2.z - p1.z, sep = Math.hypot(dx, dz);
  if (sep > 0.05) {
    let nx = -dz / sep, nz = dx / sep;
    if (nx * cam.nx + nz * cam.nz < 0) { nx = -nx; nz = -nz; }
    const k = snap ? 1 : Math.min(1, dt * 3.5);
    cam.nx += (nx - cam.nx) * k; cam.nz += (nz - cam.nz) * k;
    const L = Math.hypot(cam.nx, cam.nz) || 1; cam.nx /= L; cam.nz /= L;
  }
  // a knockout: the camera closes in on the one falling
  const focus = game.phase === 'ko' && game.phaseT < 1.9 ? game.koBody : game.phase === 'intro' ? game.introFocus : null;
  const ko = focus ? 1 : 0;
  if (focus) cam.fb = focus;
  cam.zoom = snap ? ko : cam.zoom + (ko - cam.zoom) * Math.min(1, dt * (ko ? 5 : 2));
  const fb = cam.fb || p1, zf = cam.zoom * (game.phase === 'intro' ? 0.95 : 0.55); // the opening centres the one stepping up
  const mx = (p1.x + p2.x) / 2 * (1 - zf) + fb.x * zf, mz = (p1.z + p2.z) / 2 * (1 - zf) + fb.z * zf;
  const k = snap ? 1 : Math.min(1, dt * 6);
  cam.mx += (mx - cam.mx) * k; cam.mz += (mz - cam.mz) * k;
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const want = Math.max((sep / 2 + 1.4) / Math.tan(hfov / 2), 2.0 / Math.tan(vfov / 2), 6) * (1 - 0.38 * cam.zoom);
  cam.dist += (want - cam.dist) * (snap ? 1 : Math.min(1, dt * 3));
  const sx = (Math.random() - 0.5) * game.shake, sy = (Math.random() - 0.5) * game.shake;
  const dy = game.dropY; // falling through a broken floor: the view goes down with the fighters
  camera.position.set(cam.mx + cam.nx * cam.dist + sx, 1.75 + sy + dy, cam.mz + cam.nz * cam.dist);
  camera.lookAt(cam.mx, 1.05 + (game.phase === 'ko' ? -0.25 : 0.12) * cam.zoom + dy, cam.mz);
  backdrop.position.y = dy; backdrop.tick(dt);
  walls.update(dt, cam);
  cine.apply(camera, cam);
  const c = { rx: cam.nz, rz: -cam.nx, nx: cam.nx, nz: cam.nz };
  p1.cam = c; p2.cam = c;
}

function toScreen(v) {
  const p = v.clone().project(camera);
  return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight];
}

// ---------------------------------------------------------------- match flow
function startMatch(mode = game.mode) {
  game.mode = mode;
  training.setStyle(p1.style, p2.style);
  training.show(mode === 'training', game.trials);
  game.wins = [0, 0]; game.round = 1; hud.unstamp(); hud.card(-1);
  if (game.stage !== stageOf) setStage(stageOf);
  ground.setLevel(1); ground.clear(); walls.clear(1);
  game.floorStress = 0; game.drop = null; game.dropY = 0;
  p1.ink = 0; p2.ink = 0;
  cpu = new CPU(game.mode === 'arcade' ? arcade.level() : 1);
  music.play(STAGES[game.stage].id); music.setTension(0);
  hud.show(true);
  startRound();
}
function startRound() {
  walls.clear(); // the screens are put back up between rounds (the floor below stays below)
  game.drop = null; game.dropY = 0; ground.mesh.position.y = 0; walls.group.position.y = 0;
  p1.reset(-1.5, 0); p2.reset(1.5, 0);
  p1.fwd = { x: 1, z: 0 }; p2.fwd = { x: -1, z: 0 };
  cam.nx = 0; cam.nz = 1;
  updateCamera(0, true);
  game.timer = 60; game.phase = 'intro'; game.phaseT = 0; game.said = false;
  game.timeScale = 1; game.slowT = 0; game.slowTo = 1; game.hitstop = 0;
  game.introFocus = null; game.intro = 0; cine.reset();
  if (game.mode === 'training') { game.phase = 'fight'; if (training.trialsOn) { training.tdone = 0; training.renderTrial(); } hud.say(game.trials ? 'TRIALS' : 'TRAINING', game.trials ? '試練' : '練習', 1); return; }
  // the first round opens with each fighter stepping up: a close look, their name and a word
  if (game.round === 1 && !window.__game.noIntro) { game.intro = INTRO_T * 2; p1.setState('intro'); p2.setState('intro'); return; }
  roundCall();
}
const INTRO_T = 2.1; // seconds each fighter has in the opening
function roundCall() {
  const hanja = ['一', '二', '三', '四', '五'][game.round - 1] || '';
  hud.say(`ROUND ${game.round}`, game.round === 1 ? `第${hanja}合 · ${STAGES[game.stage].name}` : `第${hanja}合`, 1.3);
  sfx.drum();
}
function endRound(winner, reason) {
  game.phase = 'ko'; game.phaseT = 0;
  game.winner = winner;
  game.koBody = null;
  if (reason === 'ko') {
    music.ko(); slow(0.25, 1.2); hud.say('一閃', 'ISSEN', 2, true); sfx.gong(); hud.flash(0.7);
    // the fallen one: the floor drinks a great splash of ink under them, and ink is thrown over the screen
    const L = fighters[1 - winner], W = fighters[winner], dir = dirFrom(W, L);
    game.koBody = L;
    ground.splash(L.x + dir.x * 0.4, L.z + dir.z * 0.4, dir.x, dir.z, game.wins[winner] >= 1 ? 3.6 : 2.6);
    fx.ink(L.visual(0, 1.1), dir, 40, 9, 0.055);
    const at = toScreen(L.visual(0, 1.2)), [ax] = toScreen(W.visual(0, 1.2));
    hud.inkScreen(at, at[0] >= ax ? 1 : -1, game.wins[winner] >= 1 ? 1.2 : 0.9);
  }
  else if (reason === 'time') { hud.say('TIME', '時', 1.8); sfx.drum(); }
  else hud.say('DRAW', '', 1.8);
}
function slow(to, dur) { game.slowTo = to; game.slowT = dur; }
// the cinema of the ink art and the rage art
const stage = new VictoryStage(scene);
stage.show = ((show) => (W, L) => show.call(stage, W, L, { renderer, scene, hemi, sun, hide: [backdrop, walls.group, ground.mesh] }))(stage.show);
const cine = new Cine({ game, slow, hud, fx, sfx, post, ground, toScreen, stage, music });

function phaseUpdate(dt) {
  game.phaseT += dt;
  if (game.phase === 'intro' && game.intro > 0) {
    // the opening: player 1's turn, then player 2's, then the round is called
    const half = game.phaseT < INTRO_T ? 0 : 1, f = fighters[half];
    if (game.introFocus !== f) { game.introFocus = f; f.setState('intro'); f.stateT = 0; hud.card(half, f.char, 'intro'); sfx.drum(); }
    if (game.phaseT > game.intro) { game.intro = 0; game.phaseT = 0; game.introFocus = null; hud.card(-1); for (const g of fighters) g.setState('idle'); roundCall(); }
    return;
  }
  if (game.phase === 'intro') {
    if (game.phaseT > 1.4 && !game.said) { game.said = true; hud.say('DUEL', '決', 0.7, true); sfx.drum(); }
    if (game.phaseT > 1.7) { game.phase = 'fight'; game.phaseT = 0; }
  } else if (game.phase === 'fight') {
    if (game.mode === 'training') return; // no clock, no knockouts
    game.timer -= dt;
    // the music presses on: the deciding round, or someone close to falling
    music.setTension(game.wins[0] + game.wins[1] >= 2 || Math.min(p1.hp, p2.hp) < MAX_HP * 0.3 || game.timer < 10 ? 1 : 0);
    const d1 = p1.hp <= 0, d2 = p2.hp <= 0;
    if (d1 || d2) endRound(d1 && d2 ? -1 : d1 ? 1 : 0, d1 && d2 ? 'draw' : 'ko');
    else if (game.timer <= 0) endRound(p1.hp === p2.hp ? -1 : p1.hp > p2.hp ? 0 : 1, 'time');
  } else if (game.phase === 'ko') {
    if (game.phaseT > 2.4) {
      if (game.winner >= 0) game.wins[game.winner]++;
      game.phase = 'roundEnd'; game.phaseT = 0;
    }
  } else if (game.phase === 'roundEnd') {
    if (game.phaseT > 1.8) {
      if (game.wins[0] >= 2 || game.wins[1] >= 2) {
        // the match is won: the winner's victory film, then the seal
        game.phase = 'matchEnd'; game.phaseT = 0; game.shown = false;
        const wi = game.wins[0] >= 2 ? 0 : 1, W = fighters[wi];
        W.move = null; W.vx = W.vz = 0; W.state = 'win'; W.stateT = 0;
        music.setTension(0); hud.say('', '', 0.01);
        cine.victory(W, fighters[1 - wi]);
      } else { game.round++; startRound(); }
    }
  } else if (game.phase === 'matchEnd') {
    if (!game.shown && cine.victoryDone) showResult();
    // online: the rematch is asked for on its own a little after the seal (Esc leaves instead)
    if (game.mode === 'online' && game.shown && result.sel === 0 && game.phaseT > game.shownAt + 2.2) askRematch();
  }
}
// the result screen after the victory film (or at once, when the film is skipped): a choice of what next
const result = { items: [], sel: 0 };
function resultView(note = '') {
  const p1won = game.wins[0] >= 2, w = p1won ? 0 : 1, me = game.mode === 'online' ? (net.host ? 0 : 1) : 0;
  const won = w === me, cs = fighters.map((f, i) => ({ ...(f.char || {}), name: hud.who?.[i]?.name || f.char?.name, glyph: hud.who?.[i]?.glyph || f.char?.glyph }));
  hud.result({
    label: game.mode === 'local' ? 'VERSUS 2P' : game.mode === 'online' ? 'ONLINE' : game.mode === 'arcade' ? 'ARCADE' : 'PLAYER 1',
    verdict: game.mode === 'local' ? `PLAYER ${w + 1} WINS` : won ? 'VICTORY' : 'DEFEAT',
    win: w, chars: cs, wins: game.wins, quote: fighters[w].char?.win || '', items: result.items, sel: result.sel, note,
  });
}
function showResult() {
  game.shown = true; game.shownAt = game.phaseT;
  sfx.gong(); game.shake = 0.15; hud.victory(null); hud.say('', '', 0.01);
  const p1won = game.wins[0] >= 2;
  result.items = game.mode === 'online' ? ['REMATCH', 'LEAVE']
    : game.mode === 'arcade' ? [p1won ? 'CONTINUE' : 'RETRY', 'TITLE']
    : ['REMATCH', 'CHARACTER SELECT', 'TITLE'];
  result.sel = 0;
  resultView(game.mode === 'online' ? 'the rematch starts in a moment' : '');
}
function resultPick() {
  const it = result.items[result.sel];
  sfx.init();
  if (it === 'REMATCH') { if (game.mode === 'online') askRematch(); else startMatch(); }
  else if (it === 'CONTINUE') arcade.after();
  else if (it === 'RETRY') { arcade.state = 'retry'; arcade.after(); }
  else if (it === 'CHARACTER SELECT') { const m = game.mode; hud.show(false); cine.reset(); toSelect(m === 'versus' || m === 'local' ? m : 'versus'); }
  else toTitle(); // TITLE, LEAVE
}
function resultKey(code) {
  const U = ['KeyW', 'ArrowUp'].includes(code), D = ['KeyS', 'ArrowDown'].includes(code);
  if (U || D) { result.sel = (result.sel + (U ? result.items.length - 1 : 1)) % result.items.length; resultView(online.again[0] ? 'waiting for your opponent…' : game.mode === 'online' ? 'the rematch starts in a moment' : ''); sfx.drum?.(); }
  else if (['Enter', 'NumpadEnter', 'Space', 'KeyU', 'Numpad7'].includes(code)) resultPick();
  else if (code === 'Escape' || code === 'Backspace') toTitle();
}
function askRematch() {
  if (online.again[0]) return;
  online.again[0] = true; net.send({ t: 'again' }); resultView('waiting for your opponent…'); tryAgain();
}

// ---------------------------------------------------------------- combat
// a world point in the attacker's frame: x = ahead, lat = to the side, y = height
function inFrame(att, w) {
  const dx = w.x - att.x, dz = w.z - att.z;
  return { x: dx * att.fwd.x + dz * att.fwd.z, lat: -dx * att.fwd.z + dz * att.fwd.x, y: w.y };
}
// Striking limb: root -> joint -> tip markers, and its thickness.
const LIMB = {
  hand: ['sh1', 'el1', 'hand', 0.08], hand2: ['sh2', 'el2', 'hand2', 0.08], palm: ['sh2', 'el2', 'hand2', 0.12],
  foot1: ['hip1', 'knee1', 'toe1', 0.1], foot2: ['hip2', 'knee2', 'toe2', 0.1],
};
const BODY_R = 0.26;                  // a standing body's radius on the floor
const BODY_PTS = ['head', 'neck', 'pelvis', 'knee1', 'knee2', 'ankle1', 'ankle2', 'sh1', 'sh2'];
const LEG_PTS = ['knee1', 'knee2', 'ankle1', 'ankle2', 'toe1', 'toe2']; // what a low has to touch
// Lateral reach of an attack, measured from the line it is thrown along (attacker's frame,
// + = the attacker's right):
//   line   (jabs, straights, front / side / axe kicks): narrow on both sides
//   arc    (hooks, roundhouses, sweeping kicks): wide on the side the limb swings in from, narrow
//          on the other: stepping toward the incoming limb walks into it, stepping away escapes
//   homing (spin hook kick, sweeps...): wide on both sides; a sidestep never escapes it
const WIDTH = { line: 0.4, arcNear: 0.85, arcFar: 0.32, homing: 0.95 };
// the furthest off the line (on this side: sign of lat) that move m still reaches
export function widthFor(m, lat) {
  if (m.arc === 'homing') return WIDTH.homing;
  if (m.arc === 'arc') return lat * m.from >= 0 ? WIDTH.arcNear : WIDTH.arcFar;
  return WIDTH.line;
}

// Tekken-style hit check. On the ground a strike is a range and a width, not a shape:
//   range: the furthest point the limb reaches forward (in the attacker's own frame) against the
//          front of the defender's body, so a strike that reaches through still hits and point-blank
//          strikes never pass by;
//   width: how far off the attack's line the defender may stand (sidesteps beat linear moves);
//   level: high / mid / low decide the vertical part (crouching under highs, guarding lows).
// Only a floating body is also checked for height, against the limb's vertical span.
// Returns a function that applies the hit (or null). Both fighters are checked before either hit
// is applied, so simultaneous hits trade.
// a body lying on the floor can be hit once by a low (a ground hit), and by nothing else
const groundable = (m, def) => def.state === 'down' && def.grounded && !def.groundHit && def.stateT > 0.08 && def.hp > 0 && m.height === 'low' && m.hitbox !== 'throw';
// a bound move also catches a body knocked off its feet while it is still in the air (once until relaunched)
const airBound = (m, def) => m.bound && def.state === 'fall' && !def.grounded && !def.bounded && def.hp > 0 && def.y > 0.25;
// damage dealt: more in rage; a rage art hits harder than the gauge's ink art, and harder still the
// closer to defeat it is thrown from (up to half again, at the last sliver of health)
const rageMul = (att, m) => (att.rage ? RAGE_MUL : 1) * (m.isSuper && att.rageArt ? 1.25 * (1 + 0.5 * Math.max(0, 1 - att.hp / RAGE_HP)) : 1);

function findHit(att, def) {
  if (!att.isActive()) return null;
  // a flurry: each of its hits is a move of its own (see fighter.js FLURRY)
  const k = att.hitK || 0, m = att.move.flurryM ? att.move.flurryM[k] : att.move;
  if (def.invuln() && !groundable(m, def) && !airBound(m, def)) return null;
  const c = inFrame(att, { x: def.x, z: def.z, y: 0 });
  if (m.hitbox === 'throw') {
    if (c.x < 1.2 && c.x > 0 && Math.abs(c.lat) < 0.55 && def.grounded && def.y < 0.2 && !def.crouching && ((def.state === 'step' && def.sidewalk) || !['attack', 'hitstun', 'blockstun', 'parried', 'step', 'grabbed', 'throwing', 'wallsplat'].includes(def.state))) return () => grab(att, def); // a sidewalk can be thrown
    return null;
  }
  if (def.strikeInvuln()) return null;
  if (c.x < -0.2) return null; // behind the attacker
  if (Math.abs(c.lat) > widthFor(m, c.lat)) return null; // stepped off the attack's line
  if (m.height === 'high' && (def.lowProfile() || def.highCrush())) return null; // ducked under
  if (m.height === 'low' && (def.y > 0.3 || def.lowCrush())) return null; // jumped over
  // a flurry's later hits land while the first holds the defender, near enough, in hit or block stun
  // (the measuring rig is already pulling back by then: the drawn body is the one still striking)
  if (k > 0) {
    if (!['hitstun', 'blockstun'].includes(def.state) || !def.grounded || c.x - BODY_R > (m.reach || 1.2) + 0.5) return null;
    const pt = def.visual(0, def.crouching ? 0.75 : 1.2);
    return () => { resolve(att, def, m, pt, m.height === 'high' ? 'high' : 'mid'); att.flurryNext(); };
  }
  // the limb: how far forward it reaches and the heights it spans
  const [r0, r1, r2, rad] = LIMB[m.hitbox];
  let tipX = -Infinity, tipY = 0, yLo = Infinity, yHi = -Infinity;
  for (const n of [r0, r1, r2]) {
    const l = att.L[n];
    if (l.x > tipX) { tipX = l.x; tipY = att.y + l.y; }
    yLo = Math.min(yLo, att.y + l.y); yHi = Math.max(yHi, att.y + l.y);
  }
  // the defender's body: its front along the attack, and its height span (from the rig, so a
  // body leaning in or tumbling in the air is where it looks)
  let front = c.x - BODY_R, bLo = Infinity, bHi = -Infinity;
  for (const n of BODY_PTS) {
    const w = inFrame(att, def.worldPt(n));
    front = Math.min(front, w.x - 0.12);
    bLo = Math.min(bLo, w.y); bHi = Math.max(bHi, w.y);
  }
  const airborne = !def.grounded || def.state === 'juggle';
  // A floating body is easier to hit, and much easier with the route's correct next step:
  // the route decides the combo, not millimetres of hitbox.
  const R = def.state === 'juggle' && def.route;
  const onRoute = R && (R.cands.some((r) => r.steps[R.idx]?.move === baseOf(att.moveName)) || (m.isSuper && R.idx >= 2));
  const air = onRoute ? 0.4 : airborne ? 0.1 : 0;
  if (tipX + rad + air < front) return null; // out of range
  // A low on a standing body must also touch it as drawn: the captured leg can fall short of the
  // keyframe leg that measures reach, and a sweep that lands a hand's width from the shins reads as
  // damage from nowhere. The drawn foot has to reach the front of the drawn legs.
  if (m.height === 'low' && !airborne && def.state !== 'down') {
    const t = inFrame(att, att.measure(r2)).x;
    let legs = Infinity;
    for (const n of LEG_PTS) legs = Math.min(legs, inFrame(att, def.measure(n)).x);
    if (t + rad < legs) return null;
  }
  if (airborne && (yHi + rad + air < bLo - 0.12 || yLo - rad - air > bHi + 0.12)) return null; // over or under it
  // where it lands: at the front of the body, at the limb's height (kept on the body)
  const y = Math.max(bLo, Math.min(bHi, tipY));
  const hx = Math.max(front + 0.12, Math.min(c.x, tipX));
  // the blow lands on the side of the body it comes from
  const sd = att.side(), lat = c.lat + m.from * (m.arc === 'line' ? 0.06 : 0.16);
  const pt = new THREE.Vector3(att.x + att.fwd.x * hx + sd.x * lat, y, att.z + att.fwd.z * hx + sd.z * lat);
  const h = (y - def.y) / def.size;
  // highs snap the head back and lows buckle the legs; mids react where they land
  const part = m.height === 'high' ? 'high' : m.height === 'low' ? 'low' : h > 1.4 ? 'high' : h < 0.62 ? 'low' : 'mid';
  return () => { resolve(att, def, m, pt, part); if (att.move?.flurry) att.flurryNext(); };
}

// ---------------------------------------------------------------- combo routes
// Decide how a hit on a juggled body behaves. Only the next step of a route keeps it floating;
// anything else knocks it far away. Returns the control passed to Fighter.hurt.
function routeHit(att, def, m) {
  const mv = baseOf(att.moveName);
  if (def.state !== 'juggle') {
    if (m.lift && def.grounded) {
      const cands = COMBOS.filter((r) => r.steps[0].move === mv);
      def.route = cands.length ? { cands, idx: 1 } : null;
    } else def.route = null;
    return null;
  }
  const R = def.route;
  if (R && m.isSuper && R.idx >= 2) return { finish: R.cands[0], dmg: m.dmg };
  const next = R ? R.cands.filter((r) => r.steps[R.idx]?.move === mv) : [];
  // a bound off the route still bounds (once); the route waits for its next step
  if (!next.length && m.bound && !def.bounded) return { bound: true };
  // after a bound off the route (in the air, falling or on a screen) any next hit ends it as a finisher
  if (!next.length && def.freeBound) { def.freeBound = false; def.route = null; return { finish: true }; }
  // off the route: the route is lost, but the hit juggles like any other (it carries them further each hit)
  if (!next.length) { def.route = null; return { off: true }; }
  const step = next[0].steps[R.idx];
  R.cands = next; R.idx++;
  if (step.finish) return { finish: next[0], dmg: step.dmg };
  return { apex: step.apex, carry: step.carry, dmg: step.dmg, route: true };
}
// "next: 1 Ink Rain · 3 Brush Tip" for the floating body's open routes
// a trial's route finished: the seal, a gong and a cheer of ink
function trialClear() {
  sfx.gong(); hud.flash(0.3);
  const [sx, sy] = toScreen(p2.visual(0, 1.6));
  hud.pop('TRIAL CLEAR', sx, sy - 60);
  hud.say('', training.cleared.size === training.trials.length ? 'ALL TRIALS CLEARED · 皆伝' : 'CLEAR · Enter: next trial', 2.2);
}

function routeHint(def) {
  const R = def.route;
  if (!R || def.state !== 'juggle') return '';
  return R.cands.map((r) => `<b>${NOTATION[r.steps[R.idx].move]}</b> ${r.name}`).join(' · ');
}

function dirFrom(att, def) {
  const dx = def.x - att.x, dz = def.z - att.z, L = Math.hypot(dx, dz) || 1;
  return { x: dx / L, z: dz / L };
}

// A throw holds the victim for BREAK_F frames. Pressing the matching button (1 for a left-hand
// throw, 2 for a right-hand one) breaks it from the front; from the side or back it cannot be broken.
function grab(att, def) {
  const dir = dirFrom(att, def);
  att.hitDone = true; att.moveLanded = true;
  att.state = 'throwing'; att.stateT = 0; att.vx = att.vz = 0;
  def.move = null; def.state = 'grabbed'; def.stateT = 0; def.vx = def.vz = 0; def.crouching = false;
  def.grabBy = att; def.grabKey = att.move.breakKey; def.breakPressed = false;
  def.grabFront = -(def.fwd.x * dir.x + def.fwd.z * dir.z) > 0.5;
  sfx.block();
  const [sx, sy] = toScreen(def.visual(0, 1.1)); hud.pop(def.grabFront ? 'GRAB' : 'BACK GRAB', sx, sy - 40);
  // the hand that holds is the one to break with: it flashes and its button is painted beside it
  if (def.grabFront) {
    const key = def.grabKey === '2' ? '2' : '1', w = att.worldPt(key === '2' ? 'hand2' : 'hand');
    const hp = new THREE.Vector3(w.x, w.y, w.z);
    fx.glint(hp, 0.7); fx.ink(hp, dirFrom(att, def), 10, 2.5, 0.03);
    const [hx, hy] = toScreen(hp); hud.pop(key, hx, hy - 30, 'breakkey');
  }
}
// What a move shows while it starts, so it can be read (and looks the part):
// - slow or heavy moves (i18+, launchers, knockdowns, bounds) bloom ink at the striking limb;
//   a slow low blooms slate-blue near the floor, a mid or high one red
// - homing moves draw a circle on the floor; a power crush flares red when its armour comes on
// - the stance swirls ink at the feet; a delayed string hit is tagged
const CUE_LIMB = { hand: 'hand', hand2: 'hand2', palm: 'hand2', foot1: 'toe1', foot2: 'toe2' };
function moveCues(f) {
  if (f.state === 'stance' && f.cueFor !== 'stance' + f.stanceN) {
    f.cueFor = 'stance' + f.stanceN;
    { const [tx, ty] = toScreen(f.visual(0, 1.9)); hud.pop('STANCE', tx, ty - 20, 'guard'); }
    fx.dust(f.x, f.z, 0.4, false);
  }
  if (f.state !== 'attack' || !f.move) return;
  const m = f.move, fr = Math.round(f.moveT * 60), key = f.moveId;
  if (f.cueFor === key) return;
  if (fr < 3) return;
  f.cueFor = key;
  if (f.delayed) {
    f.delayed = false;
    const [sx, sy] = toScreen(f.visual(0.3, 1.5)); hud.pop('DELAY', sx, sy - 20, 'guard');
  }
  const heavy = m.startF >= 18 || m.knockdown || m.lift || m.bound || m.chLift;
  const limb = CUE_LIMB[m.hitbox];
  // a launcher, knockdown or bound kicks up dust as the body winds up (no circles: the motion tells it)
  if (heavy && limb && m.startF >= 14) fx.dust(f.x - f.fwd.x * 0.1, f.z - f.fwd.z * 0.1, 0.35, false);
  if (m.armor) fx.glint(f.visual(0, 1.2), 1.1); // power crush: a glint as its armor comes on
}

function updateGrabs() {
  for (const def of fighters) {
    if (def.state !== 'grabbed') continue;
    const att = def.grabBy;
    if (def.breakPressed && def.grabFront && def.stateT <= BREAK_F / 60 + 1e-6) {
      // broken: both are pushed apart, back to neutral
      const dir = dirFrom(att, def);
      att.move = null; att.state = 'blockstun'; att.stateT = 0; att.stunT = 8 / 60;
      def.state = 'blockstun'; def.stateT = 0; def.stunT = 8 / 60;
      att.vx = -dir.x * 3; att.vz = -dir.z * 3; def.vx = dir.x * 3; def.vz = dir.z * 3;
      const pt = def.visual(0.3, 1.2);
      fx.guard(pt, dir, 1); sfx.parry(); game.hitstop = 0.06;
      const [sx, sy] = toScreen(pt); hud.pop('BREAK', sx, sy - 40);
    } else if (def.stateT >= BREAK_F / 60 - 1e-6) throwHit(att, def);
  }
}

function throwHit(att, def) {
  const m = att.move, dir = dirFrom(att, def);
  if (game.mode === 'training') training.connect(att, def, m, 'throw');
  att.state = 'attack';
  def.hp = Math.max(0, def.hp - m.dmg * rageMul(att, m));
  let out = dir;
  if (m.swap) {
    // the 2+4 throw swings them round and throws them out behind: the two change places, so a
    // fighter with its back to a screen puts the opponent against it instead (벽돌리기)
    const ax = att.x, az = att.z;
    att.x = ax + dir.x * 0.45; att.z = az + dir.z * 0.45;
    def.x = ax - dir.x * 0.4; def.z = az - dir.z * 0.4;
    out = { x: -dir.x, z: -dir.z }; att.fwd = { x: out.x, z: out.z }; def.fwd = { x: dir.x, z: dir.z };
  }
  def.knock(out, m);
  def.noTech = true; // a throw cannot be teched
  const pt = def.visual(0, 1.1);
  fx.ink(pt, out, 20, 5, 0.04); fx.hit(pt, out, 2); fx.dust(def.x, def.z, 0.8);
  ground.splash(def.x + out.x * 0.4, def.z + out.z * 0.4, out.x, out.z, 1.3);
  sfx.hit(true); game.hitstop = 0.1; game.shake = 0.2;
  const [sx, sy] = toScreen(pt); hud.pop(m.swap ? 'SIDE SWITCH' : 'THROW', sx, sy - 40);
}

const HIT_RED = 0xb3261e, INK = 0x151312, PAPER_W = 0xfdf9ef, SLATE = 0x3c4a58;
// how hard a blow is: 0 light (jabs), 1 medium, 2 heavy (power moves, knockdowns, launchers)
const weightOf = (dmg, m) => (dmg >= 10 || m.knockdown || m.lift || m.bound ? 2 : dmg >= 6 ? 1 : 0);

function resolve(att, def, m, pt, part = 'mid') {
  att.hitDone = true;
  const dir = dirFrom(att, def);
  const [sx, sy] = toScreen(pt);

  // ground hit: a low on a body lying on the floor
  if (def.state === 'down') {
    const dmg = m.dmg * 0.6 * rageMul(att, m);
    def.hp = Math.max(0, def.hp - dmg);
    att.moveLanded = true; att.moveHit = true; att.ink = Math.min(100, att.ink + dmg * 0.7);
    def.groundHurt(dir, 1);
    if (game.mode === 'training') training.connect(att, def, m, 'hit');
    fx.ink(pt, dir, 18, 4.5, 0.04); fx.hit(pt, dir, 1); fx.dust(def.x, def.z, 0.5, false);
    ground.splat(def.x, def.z, dir.x, dir.z, 1.4);
    sfx.hit(1); game.hitstop = 0.09; game.shake = 0.14;
    hud.hpHit(def === p1 ? 0 : 1, 1); hud.pop('GROUND HIT', sx, sy - 40);
    return;
  }

  // power crush: the armored move takes highs and mids as damage and carries on
  if (def.armored() && m.height !== 'low' && !m.isSuper && def.hp - m.dmg * rageMul(att, m) * 0.8 > 0) {
    const dmg = m.dmg * rageMul(att, m) * 0.8;
    def.hp -= dmg;
    att.moveLanded = true;
    att.ink = Math.min(100, att.ink + dmg * 0.4); def.ink = Math.min(100, def.ink + dmg * 0.3);
    def.vel.torso += 350; def.vel.neck -= 300; def.flash(0.05, 0x8a6a1a);
    fx.guard(pt, dir, 2); fx.glint(def.visual(0, 1.2), 1.0);
    sfx.block(2); hud.hpHit(def === p1 ? 0 : 1, 1);
    const [cx, cy] = toScreen(def.visual(0, 1.5)); hud.pop('POWER CRUSH', cx, cy - 40);
    game.hitstop = 0.08; game.shake = 0.1;
    return;
  }

  // guard: standing guard stops highs and mids, crouching guard stops lows
  const g = def.guard();
  const facing = -(def.fwd.x * dir.x + def.fwd.z * dir.z) > 0.3;
  const blocked = g && facing && (g === 'highmid' ? m.height !== 'low' : m.height === 'low' || m.height === 'smid');
  if (blocked) {
    def.hp = Math.max(0, def.hp - m.dmg * (m.chip || 0.06));
    // an unsafe move (-10 or worse) stays exactly that unsafe even when it lands late in its active
    // frames at the tip of its reach, and follows through into the guard, so a punisher always reaches
    const unsafe = (m.isSuper || typeof m.onBlock === 'number' && m.onBlock <= -10) && m.bstunF != null;
    const late = unsafe ? Math.max(0, Math.round(att.moveT * 60 - m.startF)) : 0;
    def.blockHit(dir, m, (m.bstunF ?? 12) - late);
    att.blockPull = unsafe;
    // a big blow blocked: the attacker is seen to be stuck (it flinches, shrinks and trembles) and the
    // ink says by how much: the defender's turn
    if (unsafe) {
      att.recoil(m.onBlock ?? -20);
      const [ax, ay] = toScreen(att.visual(0, 1.5));
      hud.pop(m.isSuper ? 'GUARDED' : `${m.onBlock}`.replace('-', '−'), ax, ay - 30, 'minus');
      if (m.isSuper) cine.cut();
    }
    if (game.mode === 'training') training.connect(att, def, m, 'block');
    att.moveLanded = true;
    def.ink = Math.min(100, def.ink + 5); att.ink = Math.min(100, att.ink + 2);
    // guard: a pale flash and sparks thrown back at the attacker, slate ring, wooden clack
    const w = weightOf(m.dmg, m), back = { x: -dir.x, z: -dir.z };
    fx.guard(pt, dir, w);
    fx.spark(pt, back, [3, 5, 8][w], [3, 4, 5.5][w], 0.025);
    sfx.block(w);
    hud.pop('GUARD', sx, sy - 34, 'guard');
    if (m.jf) hud.pop('INK LIGHTNING', sx, sy - 80);
    att.vx -= dir.x * 0.6; att.vz -= dir.z * 0.6;
    game.hitstop = [0.05, 0.065, 0.09][w]; game.shake = [0.03, 0.05, 0.1][w];
    if (def.hp <= 0) def.knock(dir, m);
    return;
  }

  // combo: count hits since the defender was last free; each hit in a combo is worth a little less
  const inCombo = def.state === 'hitstun' || def.state === 'juggle' || def.state === 'wallsplat';
  if (!inCombo) { def.comboHits = 0; def.comboDmg = 0; }
  // counter hit: caught during the start-up or recovery of a move
  // (a flurry's last hit is a counter hit when its first was)
  const counter = (m.flurryLast && att.flurryCH) || (!inCombo && (def.state === 'attack' || def.state === 'land' || def.state === 'stance'));
  if (m.flurryFirst) att.flurryCH = counter;
  // some moves only launch on a counter hit
  if (counter && m.chLift) m = { ...m, lift: m.chLift, knockdown: false };
  // a move that only knocks down on a counter hit (Tekken's CH knockdowns)
  else if (counter && m.onCH === 'down' && !m.knockdown) m = { ...m, knockdown: true };
  const ctl = routeHit(att, def, m);
  if (training.trialsOn && att === p1 && training.trialHit(def, ctl) === 'clear') trialClear();
  const scale = Math.max(0.3, Math.pow(0.88, def.comboHits));
  const dmg = (ctl?.dmg ?? m.dmg * (counter ? m.chMul ?? 1.2 : 1) * scale) * rageMul(att, m);
  def.comboHits++; def.comboDmg += Math.min(dmg, def.hp);
  def.hp = Math.max(0, def.hp - dmg);
  att.moveLanded = true; att.moveHit = true;
  att.ink = Math.min(100, att.ink + dmg * 0.7);
  def.ink = Math.min(100, def.ink + dmg * 0.45);
  // a plus-on-hit blow (+8 or more) leaves the body staggering on its feet: the attacker's turn
  const plusHit = !counter && !inCombo && typeof m.onHit === 'number' && (m.plusHit || m.mixup) && m.onHit >= 5;
  const stagger = (counter && m.onCH === 'stagger') || plusHit;
  let w = weightOf(dmg, m);
  if (counter || ctl?.finish || def.hp <= 0) w = 2;
  const breakSide = def.state === 'wallsplat' && w === 2 && walls.weak(def.wallSide) ? def.wallSide : null;
  def.hurt(dir, m, ctl, (counter ? m.chstunF : m.hstunF) ?? m.hstunF ?? 12, stagger, part, w);
  if (breakSide !== null) { walls.shatter(breakSide, def.x, def.z, def.y + 1); wallBroken(def); }
  // a wall-splat move with a screen just behind: it is driven into it and splats
  if (m.splat && !def.splatDone && (def.state === 'hitstun' || def.state === 'juggle') && wallDist(def.x, def.z) < SPLAT_RANGE) def.splatDrive(dir);
  if (game.mode === 'training') training.connect(att, def, m, counter ? 'ch' : 'hit');
  // hit: ink bursts from the struck spot; heavier blows splash more, freeze longer, shake harder
  fx.ink(pt, dir, [10, 20, 40][w], [4, 5.5, 8][w], [0.03, 0.04, 0.058][w]);
  fx.hit(pt, dir, w, counter || ctl?.finish || def.hp <= 0);
  if (w === 2) hud.flash(0.16);
  if (w === 2) ground.splash(def.x + dir.x * 0.5, def.z + dir.z * 0.5, dir.x, dir.z, counter || ctl?.finish ? 1.6 : 1.15);
  else ground.splat(def.x + dir.x * 0.3, def.z + dir.z * 0.3, dir.x, dir.z, [1.1, 1.6][w]);
  sfx.hit(w);
  game.hitstop = [0.06, 0.09, 0.15][w] + (counter ? 0.03 : 0);
  game.shake = [0.05, 0.11, 0.26][w];
  hud.hpHit(def === p1 ? 0 : 1, w);
  if (counter) { hud.callout(att === p1 ? 0 : 1, stagger ? 'STAGGER' : 'COUNTER HIT'); fx.ink(pt, dir, 24, 6, 0.05); }
  else if (plusHit && def.state === 'hitstun') hud.pop(`+${m.onHit}`, sx, sy - 40, 'plus');
  if (m.jf) { hud.pop('INK LIGHTNING', sx, sy - 100); fx.burst(pt, dir, 0.9); fx.bolt(pt.x, pt.z, 0, pt.y + 1.4, 0x2a3cff, 0.34, 0.1, true); fx.spark(pt, dir, 18, 4, 0.06); }
  else if (m.rise) fx.bolt(pt.x, pt.z, 0, pt.y + 1.0, 0x0c0a0a, 0.24, 0.07);
  if (m.lift && def.state === 'juggle' && def.juggleHits === 0) hud.pop('LAUNCH', sx, sy - 70);
  if (def.spinStart) { def.spinStart = false; hud.pop('TAILSPIN', sx, sy - 70); fx.burst(pt, dir, 0.7); fx.ink(pt, dir, 18, 5, 0.04); }
  const side = def === p2 ? 0 : 1;
  if (ctl?.finish) {
    att.ink = Math.min(100, att.ink + 20);
    game.hitstop = 0.14; game.shake = 0.2;
  }
  if (def.comboHits >= 2 || def.route) hud.combo(side, def.comboHits, def.comboDmg, ctl?.finish ? '' : routeHint(def));
  if (m.isSuper) cine.connect(att, def); // the great art landed: roll the film
}

function separate() {
  if (p1.passing() || p2.passing()) return;
  if (p1.state === 'grabbed' || p2.state === 'grabbed') return; // a throw places both bodies itself
  // bodies never pass into each other: shoulders and a leaning torso reach past the feet, so the
  // floor gap is wider than two body radii. A tumbling body is long and flat: further still.
  const air = p1.state === 'juggle' || p2.state === 'juggle';
  const dx = p2.x - p1.x, dz = p2.z - p1.z, d = Math.hypot(dx, dz), min = air ? 0.85 : (p1.isActive() || p2.isActive()) ? 0.62 : 0.72; // a strike landing may close in a touch
  if (d < min && Math.abs(p1.y - p2.y) < 1.4) {
    const ux = d > 1e-4 ? dx / d : p1.fwd.x, uz = d > 1e-4 ? dz / d : p1.fwd.z, push = (min - d) / 2;
    p1.x -= ux * push; p1.z -= uz * push; p2.x += ux * push; p2.z += uz * push;
  }
}

// ---------------------------------------------------------------- the stage breaking
// a screen broken through: the body flies out through the hole, floating, open to more hits
function wallBroken(f) {
  f.wallBreak();
  const at = f.visual(0, 1.1), n = f.wallN;
  fx.ink(at, { x: n.nx, z: n.nz }, 40, 7, 0.05); fx.burst(at, { x: n.nx, z: n.nz }, 1.4);
  sfx.hit(2); sfx.drum(); game.shake = 0.45; game.hitstop = 0.16; hud.flash(0.3); slow(0.5, 0.35);
  const [wx, wy] = toScreen(f.visual(0, 1.8)); hud.pop('WALL BREAK', wx, wy - 40);
}
// the floor gives way under a bound: it shatters, both fall to the floor below, the bound carries on there
const DROP = 3.4;
function floorBreak(f) {
  game.drop = { vy: 0, x: f.x, z: f.z };
  for (let i = 0; i < 120; i++) { // slabs of the old floor, falling away beneath them
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 4.5;
    walls.debris.add(f.x + Math.cos(a) * r, -0.02, f.z + Math.sin(a) * r, Math.cos(a) * 1.2, 0.5 + Math.random() * 2, Math.sin(a) * 1.2,
      0.5 + Math.random() * 0.6, i % 5 === 0 ? 0x1a1816 : 0xddd0b4, null);
  }
  fx.dust(f.x, f.z, 2.5); fx.burst(new THREE.Vector3(f.x, 0.4, f.z), f.fwd, 1.5);
  sfx.drum(); sfx.hit(2); game.shake = 0.6; hud.flash(0.5);
  // the floor below is already there, waiting: the ground and the screens drop to it
  ground.setLevel(2); ground.mesh.position.y = -DROP; walls.clear(2); walls.group.position.y = -DROP;
  const [bx, by] = toScreen(new THREE.Vector3(f.x, 1.4, f.z)); hud.pop('FLOOR BREAK', bx, by - 70);
}
function dropUpdate(dt) {
  const d = game.drop;
  d.vy -= 20 * dt; game.dropY = Math.max(-DROP, game.dropY + d.vy * dt);
  for (const f of fighters) f.r.root.position.y = f.y + game.dropY;
  walls.debris.update(dt); fx.update(dt);
  if (game.dropY > -DROP) return;
  // landed on the floor below: everything moves back up together, so nothing seems to jump
  game.drop = null; game.dropY = 0; ground.mesh.position.y = 0; walls.group.position.y = 0; walls.debris.clear();
  for (const f of fighters) { f.r.root.position.y = f.y; ground.splat(f.x, f.z, f.fwd.x, f.fwd.z, 1.6); fx.dust(f.x, f.z, 1.2); }
  sfx.drum(); game.shake = 0.4; game.hitstop = 0.1;
}

// ---------------------------------------------------------------- main loop
const STEP = 1 / 60;
// the whole duel runs a little slower than real time (frame data keeps its proportions);
// the dev tests set window.__game.speed = 1 to count frames exactly
const GAME_SPEED = 0.85;
let acc = 0, last = performance.now();

// ext: both players' inputs, given from outside (two players, or online); then step() answers
// whether it took them (false: a frozen frame, hit stop or a fall, that does not read input)
const TRAIN_KEYS = ['KeyR', 'KeyG']; // training's reset and dummy keys: not limbs there
function step(ext = null) {
  cine.tick(STEP);
  if (game.slowT > 0) { game.slowT -= STEP; if (game.slowT <= 0) game.slowTo = 1; }
  game.timeScale += (game.slowTo - game.timeScale) * 0.25;
  game.shake *= Math.exp(-10 * STEP);
  if (game.drop) { dropUpdate(STEP); updateCamera(STEP); return false; }
  if (game.hitstop > 0) { game.hitstop -= STEP; walls.debris.update(STEP); updateCamera(STEP); return false; }
  const dt = STEP * game.timeScale * (window.__game.speed ?? GAME_SPEED);
  const live = game.phase === 'fight';
  // the round is won: for a while the winner is free to move (a step, a stance, a last flourish)
  const free = (i) => live || ((game.phase === 'ko' || game.phase === 'roundEnd') && game.winner === i && fighters[i].hp > 0);
  const pin = ext ? (free(0) ? ext.p1 : blankInput()) : window.__game.p1inp ? (input.consume(), window.__game.p1inp())
    : free(0) ? input.read('any', game.mode === 'training' ? TRAIN_KEYS : null) : (input.consume(), blankInput());
  const cin = ext ? (free(1) ? ext.p2 : blankInput()) : window.__game.p2inp ? window.__game.p2inp()
    : !live || window.__game.cpuOff ? blankInput()
    : game.mode === 'training' ? training.input(dt, p2, p1, cpu)
    : cpu.think(dt, p2, p1);
  if (!live) { pin.special = false; cin.special = false; } // (no ink art over a fallen body)
  p1.update(dt, pin, p2);
  p2.update(dt, cin, p1);
  separate();
  p1.animate(dt); p2.animate(dt);
  if (live || game.phase === 'ko') {
    const h1 = findHit(p1, p2), h2 = findHit(p2, p1);
    if (h1) h1();
    if (h2) h2();
  }
  updateGrabs();
  for (const f of fighters) moveCues(f);
  if (game.mode === 'training' && live) {
    training.step(p1);
    p1.ink = 100;
    for (const f of fighters) {
      if (f.hp < 1) f.hp = 1;
      if (f.hp < MAX_HP && f.canAct() && f.stateT > 0.5) f.hp = MAX_HP; // refill once a combo is over
    }
  }
  for (const f of fighters) {
    if (f.wantBounce) {
      f.wantBounce = false;
      // the body is slammed flat into the paper: a big splash and two shock rings
      const at = new THREE.Vector3(f.x, 0.12, f.z);
      ground.splash(f.x, f.z, f.fwd.x, f.fwd.z, 1.8);
      ground.splat(f.x, f.z, -f.fwd.x, -f.fwd.z, 2);
      fx.dust(f.x, f.z, 1.6); fx.hit(at, f.fwd, 2, true);
      for (const s of [1, -1]) fx.ink(at, { x: f.fwd.x * s, z: f.fwd.z * s }, 18, 6, 0.045);
      sfx.hit(true); sfx.drum(); game.shake = 0.32; game.hitstop = 0.08; hud.flash(0.25);
      const [bx, by] = toScreen(new THREE.Vector3(f.x, 1, f.z)); hud.pop('BOUND', bx, by - 40);
      // every bound cracks the floor; the third one (in the middle of the ground) breaks it
      if (ground.level === 1 && wallDist(f.x, f.z) > 0.8) {
        game.floorStress++; ground.crack(f.x, f.z, game.floorStress);
        if (game.floorStress >= 3) floorBreak(f);
      }
    }
    if (f.state === 'attack' && f.move.isSuper && f.cineId !== f.moveId) {
      if (f.cineId !== f.moveId) { f.cineId = f.moveId; cine.start(f, f.rageArt ? 'rage' : 'ink'); }
    }
    if (f.rageStart) { // rage: low on health, the ink turns red
      f.rageStart = false;
      const at = f.visual(0, 1.1), [rx, ry] = toScreen(f.visual(0, 1.8));
      fx.burst(at, f.fwd, 1.2);
      fx.ink(at, { x: f.fwd.x, z: f.fwd.z }, 14, 3, 0.04); fx.ink(at, { x: -f.fwd.x, z: -f.fwd.z }, 14, 3, 0.04);
      sfx.drum(); hud.pop('RAGE', rx, ry - 40);
    }
    if (f.rage && Math.random() < 0.12) fx.spark(f.visual((Math.random() - 0.5) * 0.4, 0.4 + Math.random() * 1.2), { x: 0, z: 0 }, 1, 0.6, 0.03);
    if (f.wallStart) { // slammed into a screen: ink thrown on the paper, the screen shudders
      const W = f.wallStart; f.wallStart = null;
      // the second slam into the same screen goes straight through it
      if (walls.crack(W.side, f.x, f.z, Math.min(2.0, f.y + 1.25))) { wallBroken(f); continue; }
      const at = new THREE.Vector3(f.x + W.nx * 0.25, f.y + 1.2, f.z + W.nz * 0.25);
      walls.splat(W.side, f.x, f.z, Math.min(2.0, f.y + 1.25), 1 + Math.min(0.6, W.into * 0.08));
      fx.ink(at, { x: W.nx, z: W.nz }, 24, 5, 0.045); fx.hit(at, { x: W.nx, z: W.nz }, 2, true);
      sfx.hit(2); sfx.drum(); game.shake = 0.3; game.hitstop = 0.1; hud.flash(0.18);
      const [wx, wy] = toScreen(f.visual(0, 1.8)); hud.pop('WALL SPLAT', wx, wy - 40);
    }
    if (f.techStart) { // breaking the fall
      f.techStart = false;
      fx.dust(f.x, f.z, 0.6, false); sfx.block(0);
      const [tx, ty] = toScreen(f.visual(0, 1.0)); hud.pop('TECH', tx, ty - 40, 'guard');
    }
    const a = f.move?.active?.[0];
    if (f.state === 'attack' && a !== undefined && f.moveT >= a - 0.02 && !f.swooshed) {
      f.swooshed = true; sfx.swoosh(f.move.hitbox?.startsWith('foot') ? 0.9 : 0.6);
      if (f.move.rise) { // the thunder uppercut: a bolt runs up from the floor along the rising fist
        const h = f.worldPt('hand2'), jf = f.move.jf, top = Math.max(1.7, h.y + 0.5);
        fx.bolt(h.x, h.z, 0, top, jf ? 0x2a3cff : 0x0c0a0a, jf ? 0.3 : 0.22, jf ? 0.08 : 0.06, jf);
        if (jf) fx.bolt(h.x, h.z, 0, top * 0.85, 0x6a7dff, 0.22, 0.04);
        fx.dust(f.x, f.z, jf ? 0.6 : 0.4, false);
        fx.spark({ x: h.x, y: h.y, z: h.z }, f.fwd, jf ? 14 : 6, 3, 0.05);
      }
    }
    if (f.state !== 'attack' || f.moveT < 0.01) f.swooshed = false;
  }
  fx.update(dt); walls.debris.update(dt);
  phaseUpdate(dt);
  updateCamera(STEP);
  return true;
}

// Two players at one machine: each reads its own keys (and gamepad). A press that lands on a
// frozen frame waits (latched) for the next frame that reads input, as it would for one player.
const latch = [0, 0];
function stepWith(a, b) {
  const A = a | latch[0], B = b | latch[1];
  const used = step({ p1: unpackInput(A), p2: unpackInput(B) });
  latch[0] = used ? 0 : A & EDGE_MASK; latch[1] = used ? 0 : B & EDGE_MASK;
}
function localStep() { stepWith(packInput(input.read('p1')), packInput(input.read('p2'))); }

// ---------------------------------------------------------------- online (lockstep)
const net = new Net(); net.chars = CHARS.length;
const lock = { f: 0, sched: 0, mine: new Map(), hash: new Map(), theirs: new Map(), checked: 0, stall: 0, warned: false };
// the same start on both machines: every bit of state the duel reads begins from zero
function freshState() {
  for (const f of fighters) {
    Object.assign(f, { t: 0, moveId: 0, stanceN: 0, mcClip: null, mcMove: null, mcU: 0, mcW: 0, mcFade: 0, mcLoopT: 0, mcLast: null, mcDirty: false,
      mcPrevY: undefined, mcFallT: 0, bounceT: 0, staggered: false, stanceQuick: false, wantStance: false, blockPull: null, sidewalk: false });
  }
  Object.assign(game, { timeScale: 1, slowTo: 1, slowT: 0, hitstop: 0, shake: 0 });
  latch[0] = latch[1] = 0; acc = 0;
}
function onlineStart(d) {
  net.startMatch(d.m);
  lock.f = 0; lock.sched = DELAY - 1; lock.mine.clear(); lock.hash.clear(); lock.theirs.clear(); lock.checked = 0; lock.warned = false;
  for (let f = 0; f < DELAY; f++) lock.mine.set(f, 0);
  online.again = [false, false];
  hideMenus(); setChars(d.p1, d.p2); pick = net.host ? d.p1 : d.p2;
  freshState();
  sfx.drum(); hud.say('', '', 0.01);
  startMatch('online');
  freshState();
}
function onlineFrames(real) {
  acc = Math.min(acc + real, STEP * 8);
  while (acc >= STEP) {
    // our input for a few frames ahead (the delay that hides the trip to the other side)
    while (lock.sched < lock.f + DELAY) { lock.sched++; const k = packInput(input.read('any')); lock.mine.set(lock.sched, k); net.sendInput(lock.sched, k); }
    if (!net.remote.has(lock.f)) { lock.stall++; break; } // theirs has not arrived: wait for it
    const mine = lock.mine.get(lock.f), theirs = net.remote.get(lock.f);
    if (net.host) stepWith(mine, theirs); else stepWith(theirs, mine);
    lock.mine.delete(lock.f); net.remote.delete(lock.f);
    lock.f++; acc -= STEP;
    // now and then both sides compare a fingerprint of the duel, to notice if they drift apart
    if (lock.f % 60 === 0) {
      const h = Math.round(p1.x * 1e4 + p2.x * 3e4 + p1.z * 5e4 + p2.z * 7e4 + p1.hp * 11 + p2.hp * 13);
      lock.hash.set(lock.f, h); net.send({ t: 'h', f: lock.f, h, m: net.match }); checkHash(lock.f);
    }
  }
  document.getElementById('netinfo').textContent = `ONLINE · ping ${net.ping} ms${lock.warned ? ' · OUT OF SYNC' : ''}`;
}

function frame(now) {
  const real = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; // rAF's time can be a hair behind performance.now()
  if (game.mode === 'online' && !menu()) onlineFrames(real);
  else if (!game.paused && !menu()) {
    acc += real;
    while (acc >= STEP) { if (game.mode === 'local') localStep(); else step(); acc -= STEP; }
  } else if (menu()) {
    // the menus show the two fighters idling in their own stances
    for (const f of fighters) { f.t += real; f.stateT += real; f.animate(real); }
    fx.update(real);
  }
  if (game.paused || menu()) updateCamera(real);
  if (menu()) menuFrame(real);
  else if (game.phase === 'matchEnd' && game.shown) for (const e of input.menuEdges()) resultKey({ up: 'ArrowUp', down: 'ArrowDown', ok: 'Enter', back: 'Escape' }[e] || '');
  music.update(real);
  stage.update(real);
  ground.update();
  hud.update(real, fighters, game.timer, game.wins);
  if (game.mode === 'training') hud.timer.textContent = '∞';
  post.render(scene, camera, real);
  requestAnimationFrame(frame);
}
// A hidden tab gets no animation frames. Online that would freeze the other player too (lockstep),
// so while frames stop coming a timer keeps the duel going, unseen.
let bgLast = 0;
setInterval(() => {
  const now = performance.now();
  if (game.mode !== 'online' || menu() || now - last < 120) { bgLast = now; return; }
  const real = Math.min(0.1, (now - bgLast) / 1000); bgLast = now;
  onlineFrames(real);
}, 16);

// ---------------------------------------------------------------- menus
const title = document.getElementById('title');
const selectEl = document.getElementById('select');
const pauseEl = document.getElementById('pause');
const onlineEl = document.getElementById('online');
const MENUS = ['title', 'select', 'online', 'scroll', 'settings'];
const menu = () => MENUS.includes(game.phase);
const scrollEl = document.getElementById('scroll');
const hideMenus = () => { for (const el of [title, selectEl, onlineEl, scrollEl]) el.classList.add('hidden'); settings.close(); };
const settings = new Settings({ post, music, sfx, back: () => toTitle() });
// the player picks a character; the CPU (or the training dummy) takes the other one
let pick = 0;
// the CPU's character: the next one along (Wanderer and Pamuk face each other, Issen faces Wanderer)
const foeOf = (i) => (i === 0 ? 1 : 0);
let stageOf = 0; // the opponent's home stage
function setChars(i, j = foeOf(i)) {
  pick = i; stageOf = j;
  p1.setChar(CHARS[i]); p2.setChar(CHARS[j]);
  p1.reset(-1.5, 0); p2.reset(1.5, 0); p1.fwd = { x: 1, z: 0 }; p2.fwd = { x: -1, z: 0 };
  hud.names(CHARS[i], CHARS[j]);
  showPicks();
}

// ---- the title: the duel idles behind it, the camera slowly circles, the stages take turns
const items = [...title.querySelectorAll('.menu li')];
let sel = 0, orbit = 0, stageT = 0;
const MODE_LABEL = { arcade: 'ARCADE', versus: 'VERSUS CPU', local: 'VERSUS 2P', online: 'ONLINE', training: 'TRAINING' };
function markTitle() { items.forEach((li, k) => li.classList.toggle('on', k === sel)); }
markTitle();
function menuFrame(real) {
  if (game.phase === 'title') {
    orbit += real * 0.18;
    // a slow sway from the side, inside the screens (5.4): the fighters sit right of the menu
    if (camera.fov !== 52) { camera.fov = 52; camera.updateProjectionMatrix(); } // wide: the screens are close
    const a = Math.sin(orbit) * 0.32, mx = (p1.x + p2.x) / 2, mz = (p1.z + p2.z) / 2, R = 5.0;
    camera.position.set(mx + Math.sin(a) * R, 1.45, mz + Math.cos(a) * R);
    const off = camera.aspect > 1.5 ? 1.7 : 0.5; // on a narrow window the menu and the fighters overlap anyway
    camera.lookAt(mx - Math.cos(a) * off, 1.05, mz + Math.sin(a) * off);
    stageT += real;
    if (stageT > 9) { stageT = 0; setStage((game.stage ?? 0) + 1); }
  }
  for (const e of input.menuEdges()) menuKey({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Enter', back: 'Escape' }[e], true);
}
function act(what) {
  sfx.init();
  if (what === 'arcade') toSelect('arcade');
  else if (what === 'cpu') toSelect('versus');
  else if (what === 'local') toSelect('local');
  else if (what === 'training') { game.trials = false; toSelect('training'); }
  else if (what === 'trials') { game.trials = true; toSelect('training'); }
  else if (what === 'settings') { hideMenus(); settings.open(); game.phase = 'settings'; }
  else if (what === 'online') { hideMenus(); onlineEl.classList.remove('hidden'); game.phase = 'online'; netStatus(''); }
}
items.forEach((li, k) => {
  li.addEventListener('mouseenter', () => { sel = k; markTitle(); });
  li.addEventListener('click', () => { sel = k; markTitle(); act(li.dataset.act); });
});

// ---- choosing fighters. Versus 2P: player 1 chooses, then player 2. Online: each side its own.
const picking = { who: 1, p1: 0, p2: 1 };
const cards = [...selectEl.querySelectorAll('.card')];
cards.forEach((c) => c.insertAdjacentHTML('beforeend', '<div class="tag p1">P1</div><div class="tag p2">P2</div>'));
function showPicks() {
  const two = game.mode === 'local';
  cards.forEach((c, k) => {
    c.classList.toggle('on', two ? k === picking.p1 : k === pick);
    c.classList.toggle('on2', two && picking.who === 2 && k === picking.p2);
  });
}
function selectLabel() {
  const m = selectEl.querySelector('.mode'), h = selectEl.querySelector('h2');
  m.textContent = game.mode === 'training' && game.trials ? 'COMBO TRIALS' : MODE_LABEL[game.mode] || 'VERSUS';
  h.textContent = game.mode === 'local' ? `PLAYER ${picking.who} · CHOOSE YOUR FIGHTER`
    : game.mode === 'online' ? (online.picked ? 'WAITING FOR YOUR OPPONENT…' : 'CHOOSE YOUR FIGHTER') : 'CHOOSE YOUR FIGHTER';
}
function toSelect(mode = 'versus') {
  sfx.init();
  game.mode = mode; game.phase = 'select';
  hideMenus(); selectEl.classList.remove('hidden');
  picking.who = 1; online.picked = false;
  if (mode === 'local') { picking.p1 = pick; picking.p2 = foeOf(pick); setChars(picking.p1, picking.p2); } else setChars(pick);
  selectLabel(); showPicks();
}
function selMove(d) {
  if (game.mode === 'online' && online.picked) return;
  const n = CHARS.length;
  if (game.mode === 'local') {
    if (picking.who === 1) picking.p1 = (picking.p1 + d + n) % n; else picking.p2 = (picking.p2 + d + n) % n;
    setChars(picking.p1, picking.p2);
  } else setChars((pick + d + n) % n);
  showPicks();
}
function selOk(k = null) {
  if (k !== null) { if (game.mode === 'local') { if (picking.who === 1) picking.p1 = k; else picking.p2 = k; setChars(picking.p1, picking.p2); } else setChars(k); }
  if (game.mode === 'local' && picking.who === 1) { picking.who = 2; sfx.block(0); selectLabel(); showPicks(); return; }
  if (game.mode === 'online') { if (!online.picked) { online.picked = true; net.send({ t: 'pick', c: pick }); online.mine = pick; selectLabel(); tryGo(); } return; }
  begin();
}
function begin() {
  if (game.phase !== 'select') return;
  hideMenus();
  sfx.drum();
  if (game.mode === 'arcade') { arcade.start(pick); return; }
  startMatch(game.mode);
}
function toTitle() {
  setPause(false);
  if (game.mode === 'online') net.close();
  game.phase = 'title'; game.mode = 'versus';
  hud.show(false); training.show(false); hud.say('', '', 0.01); hud.unstamp(); hud.card(-1); cine.reset();
  document.getElementById('netinfo').textContent = '';
  if (p2.name === 'SHADOW') setChars(pick); // the arcade's Shadow goes back into the ink
  p1.reset(-1.5, 0); p2.reset(1.5, 0); p1.fwd = { x: 1, z: 0 }; p2.fwd = { x: -1, z: 0 };
  hideMenus(); title.classList.remove('hidden'); markTitle();
  music.play('title'); music.setTension(0);
}
cards.forEach((c, k) => c.addEventListener('click', () => selOk(k)));

// ---- arcade: the other three in turn, then the Shadow (your own art, in ink), with a scroll between
const STORY = {
  wanderer: {
    pro: 'A wandering painter of Wing Chun, Wanderer goes from village to village with a brush and an empty scroll. Each duel is one stroke. When the scroll is full, the painting will show who the painter really is.',
    end: 'The scroll was full. Its last stroke was neither the Shadow\'s nor Wanderer\'s own: it was the stillness between them. Wanderer left the scroll at the temple gate and walked on with an empty one.',
  },
  pamuk: {
    pro: 'Pamuk left the dojang to prove that a foot can outrun any fist. Four doors stand on the road east. Behind the last, they say, waits the only fighter faster than Pamuk.',
    end: 'The Shadow kicked exactly as fast. For the first time Pamuk won on patience, not speed. The dojang got its student back: slower, and far more dangerous.',
  },
  issen: {
    pro: 'Issen trained one strike for ten years. Now it must be tested against every art on the road, and last against the one who taught it doubt.',
    end: 'One flash ended it. Issen bowed to the empty floor where the Shadow had stood and, for the first time in ten years, began to train a second strike.',
  },
  raksa: {
    pro: 'Raksa fights for the camp that took in an orphan and taught knees and elbows instead of begging. Four purses, four duels. The last name on the list is not a name at all: only Raksa\'s own face.',
    end: 'The purses went home and the camp\'s roof was mended before the rains. Raksa kept one thing from the road: a hand wrap stained with ink that never washes out.',
  },
};
// the Shadow: the same body and art, painted in ink with a red line
function shadowOf(c) {
  const L = { ...c.look, top: 0x2a2624, pants: 0x121110, skin: 0x3b3633, belt: 0xb3261e, line: 0x000000, hair: 0x0a0908, hatColor: 0x1f1c1a, band: 0xb3261e, ribbon: 0xb3261e, wraps: 0x2a2624 };
  return { ...c, id: c.id, name: 'SHADOW', glyph: '影', art: `${c.art} · 影`, look: L,
    intro: 'I am every stroke you ever hesitated on.', win: 'The ink takes you back.' };
}
const arcade = {
  me: 0, order: [], idx: 0, state: '',
  level() { return [0, 1, 1, 2][this.idx] ?? 1; },
  start(me) {
    this.me = me; this.idx = 0;
    this.order = [1, 2, 3].map((k) => (me + k) % CHARS.length).concat(['shadow']);
    this.show('pro');
  },
  // the scroll: 'pro' (the road ahead), 'duel' (the next opponent), 'end' (the ending)
  show(kind) {
    this.state = kind;
    const c = CHARS[this.me], foe = this.foe(), inner = scrollEl.querySelector('.inner');
    if (kind === 'pro') inner.innerHTML = `<div class="step">ARCADE</div><i>${c.glyph}</i><h2>${c.name}<small>${c.art}</small></h2><p>${STORY[c.id].pro}</p><div class="go">ENTER</div>`;
    else if (kind === 'duel') {
      const st = STAGES[this.stageFor()];
      inner.innerHTML = `<div class="step">DUEL ${this.idx + 1} / ${this.order.length}${this.idx === this.order.length - 1 ? ' · FINAL' : ''}</div><i>${foe.glyph}</i><h2>${foe.name}<small>${foe.art} · ${st.name}</small></h2><q>“${foe.intro}”</q><div class="go">ENTER: FIGHT</div>`;
    } else {
      inner.innerHTML = `<div class="step">THE END</div><i>${c.glyph}</i><h2>${c.name}</h2><p>${STORY[c.id].end}</p>
        <div class="credits">INKSTROKE · OpenGame Jam #1<br>music from Pixabay: geoffharvey, kaazoom, MeditativeTiger, PoorArtistt, Tuneful_Tones<br>motion capture: Mixamo</div><div class="go">ENTER</div>`;
      music.play('ending'); music.setTension(0);
    }
    hideMenus(); hud.show(false); hud.unstamp(); hud.card(-1); hud.say('', '', 0.01); cine.reset();
    game.phase = 'scroll'; game.mode = 'arcade';
    scrollEl.classList.remove('hidden', 'open'); void scrollEl.offsetWidth; scrollEl.classList.add('open');
    sfx.drum();
  },
  foe() { const o = this.order[this.idx]; return o === 'shadow' ? shadowOf(CHARS[this.me]) : CHARS[o]; },
  stageFor() { const o = this.order[this.idx]; return o === 'shadow' ? 1 : o; },
  next() {
    if (this.state === 'pro') return this.show('duel');
    if (this.state === 'end') return toTitle();
    this.fight();
  },
  fight() {
    hideMenus();
    const o = this.order[this.idx];
    if (o === 'shadow') { setChars(this.me, this.me); p2.setChar(this.foe()); hud.names(CHARS[this.me], { name: 'SHADOW', glyph: '影' }); }
    else setChars(this.me, o);
    stageOf = this.stageFor();
    game.mode = 'arcade';
    startMatch('arcade');
  },
  // after a duel: on to the next, the ending, or another try
  after() {
    if (this.state === 'retry') { this.state = 'duel'; hud.say('', '', 0.01); startMatch('arcade'); return; }
    if (game.wins[0] >= 2) {
      this.idx++;
      this.show(this.idx >= this.order.length ? 'end' : 'duel');
    } else { this.state = 'retry'; hud.unstamp(); hud.card(-1); hud.say('CONTINUE?', 'Enter: fight again · Esc: give up', 999); }
  },
};

// ---- online: host a room or join one, choose, duel, rematch
const online = { picked: false, mine: 0, theirs: null, again: [false, false] };
function netStatus(html) { onlineEl.querySelector('.status').innerHTML = html; }
net.on.code = (code) => netStatus(`Room code<span class="code">${code}</span>waiting for your opponent…`);
net.on.error = (e) => netStatus(`Could not connect: ${e}`);
net.on.open = () => {
  online.theirs = null; online.picked = false;
  game.mode = 'online'; toSelect('online');
};
net.on.close = () => {
  if (game.mode !== 'online') return;
  hud.say('DISCONNECTED', 'your opponent left', 2.5);
  setTimeout(() => { if (game.mode === 'online') toTitle(); }, 2600);
};
net.on.pick = (d) => { online.theirs = d.c; tryGo(); };
// the host starts the duel once both have chosen: player 1 is the host
function tryGo() {
  if (!net.host || !online.picked || online.theirs === null) return;
  const d = { t: 'go', p1: online.mine, p2: online.theirs, m: net.match + 1 };
  net.send(d); onlineStart(d);
}
net.on.go = (d) => onlineStart(d);
net.on.again = () => { online.again[1] = true; tryAgain(); };
function tryAgain() {
  if (!net.host || !online.again[0] || !online.again[1]) return;
  const d = { t: 'go', p1: online.mine, p2: online.theirs, m: net.match + 1 };
  net.send(d); onlineStart(d);
}
net.on.h = (d) => { if (d.m === net.match) { lock.theirs.set(d.f, d.h); checkHash(d.f); } };
// both fingerprints of a frame in: they must agree
function checkHash(f) {
  const a = lock.hash.get(f), b = lock.theirs.get(f);
  if (a === undefined || b === undefined) return;
  if (a !== b && !lock.warned) { lock.warned = true; console.warn('online duel out of step at frame', f); }
  lock.checked = f; lock.hash.delete(f); lock.theirs.delete(f);
}
onlineEl.querySelector('[data-net=host]').addEventListener('click', () => { netStatus('Opening a room…'); net.hostRoom(); });
const codeIn = document.getElementById('roomcode');
const join = () => { const c = codeIn.value.trim().toUpperCase(); if (c.length === 4) { netStatus(`Joining ${c}…`); net.joinRoom(c); } };
onlineEl.querySelector('[data-net=join]').addEventListener('click', join);
codeIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Enter' || e.code === 'NumpadEnter') join(); if (e.code === 'Escape') codeIn.blur(); });

// ---- keys
function menuKey(code, pad = false) {
  const L = ['KeyA', 'ArrowLeft'].includes(code), R = ['KeyD', 'ArrowRight'].includes(code);
  const U = ['KeyW', 'ArrowUp'].includes(code), D = ['KeyS', 'ArrowDown'].includes(code);
  const OK = ['Enter', 'NumpadEnter', 'KeyU', 'Numpad7', 'KeyR'].includes(code) || (code === 'Space' && !pad);
  const BACK = code === 'Escape' || code === 'Backspace';
  if (game.phase === 'title') {
    if (U || D) { sel = (sel + (U ? items.length - 1 : 1)) % items.length; markTitle(); }
    else if (OK) act(items[sel].dataset.act);
    else if (code === 'KeyT') act('training');
    return true;
  }
  if (game.phase === 'settings') { if (!(pad && settings.wait)) settings.key(code); return true; }
  if (game.phase === 'online') { if (BACK) toTitle(); return true; }
  if (game.phase === 'scroll') { if (OK) arcade.next(); else if (BACK) toTitle(); return true; }
  if (game.phase === 'select') {
    if (L || R) selMove(L ? -1 : 1);
    else if (OK) selOk();
    else if (BACK) {
      if (game.mode === 'local' && picking.who === 2) { picking.who = 1; selectLabel(); showPicks(); }
      else toTitle();
    }
    return true;
  }
  return false;
}
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (game.phase === 'settings') { if (e.code === 'Tab' || e.code === 'Space') e.preventDefault(); menuKey(e.code); return; } // a key being bound is taken as it is
  if (e.code === 'KeyV' && document.activeElement?.tagName !== 'INPUT') { const v = post.toggle(); hud.say(v ? 'INK ON' : 'INK OFF', 'V', 0.8); return; }
  if (e.code === 'KeyM' && document.activeElement?.tagName !== 'INPUT') { const m = music.toggleMute(); sfx.setMuted(m); hud.say(m ? 'SOUND OFF' : 'SOUND ON', 'M', 0.8); return; }
  if (menu()) { menuKey(e.code); return; }
  // the opening can be skipped (not online: both sides must keep the same time)
  if (game.phase === 'intro' && game.intro > 0 && game.mode !== 'online' && ['Enter', 'NumpadEnter', 'Space', 'KeyU', 'KeyR', 'Numpad7'].includes(e.code)) { game.phaseT = game.intro + 1; return; }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (game.phase === 'matchEnd' && !game.shown) { sfx.init(); showResult(); return; } // the film is skipped
  }
  if (game.phase === 'matchEnd' && game.shown) { resultKey(e.code); return; }
  if (e.code === 'Escape') {
    if (game.mode === 'online') { if (game.phase === 'matchEnd') toTitle(); }
    else if (game.phase !== 'matchEnd') setPause(!game.paused);
    else toTitle();
  }
  if (e.code === 'KeyQ' && game.paused) toTitle();
  if (game.mode === 'training' && game.phase === 'fight' && !game.paused) {
    if (e.code === 'KeyG') training.cycle();
    if (e.code === 'KeyR') startRound();
    if (training.trialsOn && (e.code === 'BracketLeft' || e.code === 'BracketRight')) { training.nextTrial(e.code === 'BracketLeft' ? -1 : 1); startRound(); }
    if (training.trialsOn && (e.code === 'Enter' || e.code === 'NumpadEnter') && training.tdone >= (training.trial?.steps.length ?? 99)) { training.nextTrial(1); startRound(); }
    if (e.code === 'Tab') { e.preventDefault(); training.toggleList(); }
  }
});
function setPause(v) { music.setDuck(v ? 0.35 : 1); game.paused = v; pauseEl.classList.toggle('hidden', !v); document.body.classList.toggle('paused', v); input.consume(); }
document.addEventListener('visibilitychange', () => { if (document.hidden && !menu() && game.phase !== 'matchEnd' && game.mode !== 'online') setPause(true); });

updateCamera(0, true);
music.play('title');
requestAnimationFrame(frame);

// debug hooks for automated testing
Object.assign(window.__game, {
  step, input, training, cpu: () => cpu, camera, cine: () => cine, startMatch, setChars, setStage, CHARS, walls, ground, net, onlineStart, lock, music,
  render: () => { ground.update(); post.render(scene, camera); }, post,
});
