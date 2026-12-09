// Dev-only: bakes Mixamo FBX clips (tools/mixamo/*.fbx, "Without Skin") into src/mocap.json.
//   node tools/bake.mjs
// For every frame it stores the orientation of each of the fighter's body groups in the fighter's
// own space (facing +x, up +y, right +z), worked out from the mocap joint positions, plus the hip
// height. Horizontal root motion is dropped (the game moves the fighter itself). Each clip is
// mirrored if needed so that it kicks with the move's limb, and turned so that the kicking foot
// points straight ahead (+x) at the moment of impact.
import fs from 'fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MOVES } from '../src/moves.js';

// move id -> clip file (several moves may share one clip)
const CLIPS = {
  tk_kick: 'tk_kick', tk_double: 'tk_round', tk_round: 'tk_round', tk_hook: 'tk_hook', tk_midkick: 'tk_hook',
  tk_moonkick: 'tk_moonkick', tk_upper: 'tk_moonkick', tk_sidekick: 'tk_sidekick',
  tk_sweep: 'tk_sweep', tk_dfupper: 'tk_dfupper', tk_palms: 'tk_palms',
  wc_kick: 'wc_kick', wc_sidekick: 'tk_sidekick',
  // hands. Mixamo has boxing strikes only, so the straight punches (and Wing Chun's chain punches
  // and palm thrusts) use the jab and the cross, the lead elbow the elbow strike, the rising palms
  // the uppercut. Crouching, rising and special hand moves keep their own animation.
  wc_jab: 'p_jab', wc_chain3: 'p_jab', wc_midjab: 'p_jab', tk_jab: 'p_jab', tk_midjab: 'p_jab',
  wc_chain2: 'p_cross', wc_chain4: 'p_cross', wc_cross: 'p_cross', wc_straight: 'p_cross', wc_heavy: 'p_cross',
  tk_cross: 'p_cross', tk_onetwo: 'p_cross', tk_straight: 'p_cross',
  wc_hook: 'p_elbow', wc_upper: 'p_upper', wc_dfupper: 'p_upper',
  // crouching moves: Mixamo has no unarmed ones, so they are put together (see `crouched`) from the
  // crouch clip and a standing strike: the punches' upper body, the low kick's kicking leg
  wc_cjab: 'p_jab', tk_cjab: 'p_jab', wc_cpunch: 'p_cross', tk_cpunch: 'p_cross',
  wc_lowkick: 'c_lowkick', tk_lowkick: 'c_lowkick', wc_scoop: 'c_lowkick', tk_scoop: 'c_lowkick',
  wc_sweep: 'tk_sweep',
  // string enders: the one-two's second fist, the heel kick's side stamp and low shin stamps
  wc_onetwo: 'p_cross', wc_k3mid: 'tk_sidekick', wc_k3low: 'c_lowkick', tk_k3low: 'c_lowkick',
  wc_mj2: 'p_cross', wc_st1: 'p_elbow', wc_r41: 'p_cross', wc_ws2: 'p_cross',
  tk_mj2: 'p_cross', tk_r44: 'tk_kick', tk_r4low: 'c_lowkick', tk_sk4: 'tk_round', tk_k333: 'tk_kick',
  // the cut kick: a front kick swung up while hopping
  wc_cutkick: 'tk_dfupper', tk_cutkick: 'tk_dfupper',
  // power crushes: the cross (Wing Chun's double palm) and the side kick (Taekwondo's push kick)
  wc_crush: 'p_cross', tk_crush: 'tk_sidekick',
  // round-two string enders
  wc_cr2: 'p_cross', wc_ax2: 'p_upper', wc_sk2: 'p_cross', tk_st4: 'tk_hook', tk_bk3: 'c_lowkick', tk_lh4: 'tk_round', tk_stc3: 'c_lowkick', wc_stc3: 'c_lowkick', kr_stc3: 'kr_lowk',
  // Karate (Issen): its own clips for the punches, the hooks, the uppercuts and the low and high kicks
  kr_jab: 'kr_combo', kr_jab2: 'kr_combo', kr_midjab: 'kr_combo', kr_cjab: 'kr_combo', kr_wskick: 'p_jab',
  kr_cross: 'kr_cross', kr_onetwo: 'kr_cross', kr_k112: 'kr_hookbody', kr_straight: 'kr_cross', kr_heavy: 'kr_cross',
  kr_mj2: 'kr_cross', kr_cpunch: 'kr_cross', kr_cd1: 'kr_hookbody', kr_palms: 'p_cross',
  kr_hook: 'kr_hookhead', kr_upper: 'kr_rupper', kr_dfupper: 'kr_upper', kr_crane: 'kr_riseupper', kr_jf: 'kr_riseupper', kr_ws2: 'k_elbowupper',
  kr_kick: 'k_thrustkick', kr_k34: 'kr_highkick', kr_round: 'k_roundhouse', kr_r44: 'kr_highkick', kr_mj4: 'k_thrustkick', kr_sk4: 'kr_sidehk',
  kr_sidekick: 'k_sidekick', kr_midkick: 'kr_queshada', kr_moonkick: 'tk_moonkick', kr_whirl: 'tk_palms', kr_whirl3: 'kr_martelo3',
  kr_lowkick: 'kr_lowk', kr_k3low: 'kr_lowk', kr_r4low: 'kr_lowk', kr_scoop: 'c_lowkick',
  kr_sweep: 'tk_sweep', kr_whirl2: 'kr_sweepb', kr_slide: 'kr_hellsweep', kr_cutkick: 'tk_dfupper', kr_crush: 'k_sidekick',
  // Muay Thai (Raksa): its own clips only (mt_*), none shared with the other styles
  mt_jab: 'mt_jab', mt_onetwo: 'mt_onetwo', mt_cross: 'mt_cross', mt_straight: 'mt_cross', mt_hook: 'mt_hook',
  mt_upper: 'mt_upper', mt_dfupper: 'mt_upper', mt_rising: 'mt_upper', mt_wskick: 'mt_lupper', mt_heavy: 'mt_bhook',
  mt_axe: 'mt_elbow', mt_palms: 'mt_velbow', mt_midjab: 'mt_bodyjab', mt_mj2: 'mt_bodyhook',
  mt_cjab: 'mt_bodyjab', mt_cpunch: 'mt_bodyhook',
  mt_kick: 'mt_round', mt_round: 'mt_midkick', mt_k34: 'mt_midkick', mt_teep: 'mt_teep', mt_throwL: 'mt_throwr', mt_throwR: 'mt_throwr', mt_moonkick: 'mt_spinback',
  mt_sidekick: 'mt_knee2', mt_crush: 'mt_knee2', mt_midkick: 'mt_knee', mt_cutkick: 'mt_flyknee', mt_leap: 'mt_flyknee',
  // ↙3 low poke: each style's own kick, aimed at the shin
  wc_lowpoke: 'kr_sweepb', tk_lowpoke: 'kr_sweepf', kr_lowpoke: 'kr_sweepf', mt_lowpoke: 'mt_sweep',
  // dash, sidewalk and stance moves: one clip each, named after the move (tools/mixamo/<id>.fbx)
  ...Object.fromEntries(['wc', 'tk', 'kr', 'mt'].flatMap((st) => ['dash2', 'dash4', 'ss1', 'ss4', 'stc1', 'stc2', 'stc4'].map((r) => [`${st}_${r}`, `${st}_${r.replace('stc', 'st')}`]))),
  // rage arts: each its own leap (Raksa's from his own clips)
  wc_rage: 'wc_dash2', tk_rage: 'tk_super', kr_rage: 'x_flyside', mt_rage: 'mt_flyknee',
  // moves that used to be keyframes only, now captured: hammer fists (a stepping elbow), the double
  // palm, the turning stamp, the knee, the rising strikes, the slides, the rushes and the leaps
  wc_axe: 'k_elbowstep', kr_axe: 'k_elbowstep', wc_palms: 'wc_ss1', wc_round: 'wc_ss4', wc_midkick: 'x_kneelead',
  wc_moonkick: 'tk_moonkick', wc_wskick: 'p_upper', wc_rising: 'p_upper', wc_crane: 'wc_dash4',
  wc_leap: 'x_rush', wc_super: 'x_rush', wc_slide: 'x_slide', tk_slide: 'x_slide',
  tk_heavy: 'kr_st1', tk_rising: 'tk_dfupper', tk_wskick: 'k_thrustkick',
  tk_crane: 'tk_dash4', tk_leap: 'x_flyside', tk_super: 'tk_ss1',
  kr_rising: 'tk_dfupper', kr_leap: 'tk_dash4', kr_super: 'tk_palms', kr_st4: 'k_roundhouse',
  mt_dash2: 'mt_flyknee', mt_dash4: 'mt_flyknee', mt_stc4: 'mt_bsweep', mt_stc3: 'mt_sweep',
  // lows were head and body kicks swung down to the shin about the hip: now real low kicks and sweeps
  wc_stc4: 'c_lowkick', tk_stc4: 'tk_sweep', kr_stc4: 'kr_sweepb',
  mt_lowkick: 'mt_sweep', mt_scoop: 'mt_sweep', mt_sweep: 'mt_bsweep', mt_slide: 'mt_bsweep', mt_super: 'mt_super',
};
// Wing Chun holds its lead hand far out in front (man sau), lower and further out than a boxer's
// guard, so the boxing jab would first pull that fist in and up. Its lead-hand punches instead swing
// the lead arm straight from the guard (the stance clip's first frame) to the clip's impact pose.
const FROM_GUARD = { wc_jab: 'idle_wc', wc_chain3: 'idle_wc', wc_midjab: 'idle_wc' };
function fromGuard(clip, guard) {
  const q = (a) => new THREE.Quaternion(...a), g = guard.frames[0], hit = clip.frames[clip.imp];
  const frames = clip.frames.map((f, i) => {
    if (i < clip.start || i > clip.imp) return f;
    const t = (i - clip.start) / Math.max(1, clip.imp - clip.start), e = t * t * (3 - 2 * t);
    const o = { ...f };
    for (const k of ['A1up', 'A1fore', 'A1hand']) o[k] = q(g[k]).slerp(q(hit[k]), e).toArray().map(r3);
    return o;
  });
  return { ...clip, frames };
}
// what a crouching move takes from its strike clip; the rest comes from the crouch
const CROUCHED = { kr_combo: 'upper', kr_cross: 'upper', p_jab: 'upper', p_cross: 'upper', c_lowkick: 'leg', mt_bodyjab: 'upper', mt_bodyhook: 'upper' };
// the striking point of each clip, and how its impact frame is found: farthest out, or highest
const TIP = { kr_riseupper: 'Hand', x_kneelead: 'Leg', kr_thunder: 'Hand', kr_cross: 'Hand', kr_combo: 'Hand', kr_hookhead: 'Hand', kr_hookbody: 'Hand', kr_upper: 'Hand', kr_rupper: 'Hand', wc_dash2: 'Hand', wc_dash4: 'Hand', wc_ss1: 'Hand', wc_st1: 'Hand', wc_st2: 'Hand', kr_dash2: 'Hand', kr_ss1: 'ForeArm', kr_st1: 'Hand', kr_st2: 'Hand',
  kr_dash4: 'Leg', mt_dash2: 'Hand', mt_dash4: 'Leg', mt_ss1: 'ForeArm', mt_st1: 'ForeArm', mt_st2: 'ForeArm', p_elbow: 'ForeArm', p_jab: 'Hand', p_cross: 'Hand', p_upper: 'Hand', k_elbowupper: 'Hand', k_bodyhook: 'Hand', k_elbowstep: 'ForeArm',
  mt_jab: 'Hand', mt_onetwo: 'Hand', mt_cross: 'Hand', mt_hook: 'Hand', mt_upper: 'Hand', mt_lupper: 'Hand', mt_bhook: 'Hand',
  mt_bodyjab: 'Hand', mt_bodyhook: 'Hand', mt_throwr: 'Hand', mt_throwl: 'Hand', mt_elbow: 'ForeArm', mt_velbow: 'ForeArm', mt_knee: 'Leg', mt_knee2: 'Leg', mt_flyknee: 'Leg', mt_super: 'Leg' };
// turned by the chest (or, for a body laid out flat in the air, the hips) at the impact
const FACE = { x_flyside: 'chest', x_slide: 'hips', kr_thunder: 'chest', kr_hellsweep: 'hips', kr_rupper: 'chest', tk_leap: 'chest', tk_super: 'hips', mt_flyknee: 'chest', kr_sweepf: 'hips', mt_st2: 'chest', mt_velbow: 'chest' };
const KICKER = { x_slide: 'Right', x_kneelead: 'Left', kr_thunder: 'Right' };
// clips that start from their own wind-up (the thunder uppercut's dip into the crouch): START is kept
const KEEP_START = new Set(['kr_thunder', 'kr_riseupper', 'wc_ss1', 'x_rush', 'mt_st2']);
const MODE = { kr_riseupper: 'up', kr_thunder: 'up', kr_upper: 'up', kr_rupper: 'up', p_upper: 'up', k_elbowupper: 'up', mt_upper: 'up', mt_lupper: 'up' };
const FPS = 30;
// impact frames picked by hand where the automatic pick (toe farthest out) is wrong
const IMPACT = { wc_ss1: 42, x_rush: 11, mt_st2: 70, kr_riseupper: 15, x_kneelead: 26, x_slide: 18, kr_thunder: 36, kr_hellsweep: 36, tk_super: 56, tk_palms: 37, mt_flyknee: 27, mt_super: 48, mt_velbow: 39, mt_bsweep: 31, mt_sweep: 27, mt_knee: 23, mt_knee2: 23, mt_upper: 22, mt_lupper: 23, mt_bodyhook: 26, mt_elbow: 23, mt_teep: 42, mt_throwr: 21, mt_throwl: 20, mt_wake: 15 };
const START = { wc_ss1: 36, x_rush: 5, mt_st2: 64, kr_riseupper: 4, x_kneelead: 14, x_slide: 2, kr_thunder: 24, kr_hellsweep: 24, tk_super: 46, tk_palms: 24, p_jab: 8, p_cross: 24, mt_flyknee: 12, mt_super: 24, mt_velbow: 12, mt_bsweep: 12, mt_sweep: 9, mt_upper: 10, mt_lupper: 12, mt_bodyhook: 15, mt_elbow: 13, mt_teep: 27, mt_throwr: 12, mt_throwl: 9, mt_wake: 6 }; // skip a long run-up
// the last frame kept, where a clip goes on into more than the move (a combination's later hits)
const END = { x_kneelead: 50, kr_thunder: 62, kr_hellsweep: 60, tk_intro: 120, mt_intro: 120, tk_win: 130, kr_combo: 29, wc_st1: 16, wc_st2: 45, wc_ss1: 65, kr_dash4: 75, mt_st2: 120, mt_flyknee: 46, mt_super: 58, mt_velbow: 62, mt_throwr: 108, mt_throwl: 165 };
// flurries: the clip strikes again after its impact frame; each of these frames is a hit of its own
// (the move's first hit is the impact frame, the last is the move's own finishing blow)
const HITS = { wc_ss1: [53, 61], x_rush: [19, 28, 37], mt_st2: [76, 90] };
// clips whose hip height is held at the start's: the game does the jumping itself (hop, air moves)
const FLAT = { mt_flyknee: 1, mt_teep: 1 };
const DEBUG = process.argv[2]; // node tools/bake.mjs tk_leap  -> prints the kicking toe per frame
const OUR_LEG = 0.48 + 0.46; // thigh + shin of the fighter rig
const r3 = (v) => Math.round(v * 1000) / 1000;

const V = () => new THREE.Vector3();
function basis(fwd, up) { // quaternion of a frame whose x = fwd, y = up (orthogonalised), z = x × y
  const x = fwd.clone().normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
  const z = V().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
// a limb segment hanging along -y at rest, swung to point along `dir`, twisted so its x follows `fwd`
const limb = (dir, fwd) => basis(fwd.clone().addScaledVector(dir.clone().normalize(), -fwd.dot(dir.clone().normalize())), dir.clone().negate());
const segFwd = (dir, fwd, alt) => { // a forward hint that is not parallel to the segment
  const d = dir.clone().normalize();
  return Math.abs(d.dot(fwd)) < 0.95 ? fwd : alt;
};

// looping clips for the guard: idle and walking forward, per style
const LOOPS = { wc_stance: 'wc_stance', tk_stance: 'tk_stance', kr_stance: 'kr_stance', mt_stance: 'mt_stance', wc_idle: 'idle_wc', tk_idle: 'idle_tk', kr_idle: 'idle_kr', mt_idle: 'mt_idle', mt_walk: 'mt_walk', wc_walk: 'walk_fwd', tk_walk: 'walk_fwd', kr_walk: 'walk_fwd', block: 'g_block', crouch: 'g_crouch' };
// the crouch clip squats leaning over with its arms out wide: give it the standing guard's upper
// body, so that crouching is also a guard
const GRAFT = { g_crouch: 'g_block' };

// reactions, shared by both styles. Each is turned so the body faces +x (the attacker) on the frame
// given: the first frame for hits and the knockdown, the last (standing) frame for the get-up.
// 'stance': turned like the stance clips (lead foot left, rear-to-lead foot line ahead) on its first
// frame, so that it starts where the crouch leaves off
const REACTS = { crouchHit: ['g_crouchhit', 'stance'], hitHigh: ['r_hithigh', 'first'], hitMid: ['r_hitmid', 'first'], stagger: ['r_stagger', 'first'], down: ['r_down', 'first'], getup: ['r_getup', 'last'], wallSit: ['r_wallsit', 'first'] };

function bakeClip(file, side, crouch, goalF = 0.35) {
  const loop = side === 'loop';
  const react = side === 'first' || side === 'last' ? side : null;
  const buf = fs.readFileSync(`tools/mixamo/${file}.fbx`);
  const g = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const clip = g.animations[0];
  const bone = {}; g.traverse((o) => { if (o.name.startsWith('mixamorig')) bone[o.name.slice(9)] = o; });
  const mixer = new THREE.AnimationMixer(g); mixer.clipAction(clip).play();
  const N = Math.max(2, Math.round(clip.duration * FPS));
  // sample joint positions, mapped into fighter space: x = mixamo z (forward), y = up, z = -mixamo x
  const J = ['Hips', 'Spine', 'Spine2', 'Neck', 'Head', 'HeadTop_End', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftHandMiddle1', 'RightArm', 'RightForeArm', 'RightHand', 'RightHandMiddle1',
    'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'LeftToe_End', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase', 'RightToe_End'];
  const frames = [];
  for (let i = 0; i < N; i++) {
    mixer.setTime(Math.min(clip.duration, i / FPS)); g.updateMatrixWorld(true);
    const p = {};
    for (const j of J) { const w = bone[j].getWorldPosition(V()); p[j] = new THREE.Vector3(w.z, w.y, -w.x); }
    frames.push(p);
  }
  if (END[file] !== undefined) frames.length = Math.min(frames.length, END[file] + 1);
  if (loop) return bakeFrames(file, frames, { loop: true });
  if (side === 'stance') return { ...bakeFrames(file, frames, { loop: true, ref: [frames[0]] }), loop: false };
  if (react) {
    const p = frames[react === 'first' ? 0 : frames.length - 1];
    const f = V().crossVectors(V().subVectors(p.Spine, p.Hips), V().subVectors(p.RightUpLeg, p.LeftUpLeg));
    return bakeFrames(file, frames, { yaw: Math.atan2(f.z, f.x) });
  }
  // which limb strikes: the one that travels farthest from where it started
  const arm = side !== 'foot1' && side !== 'foot2';
  const end = arm ? 'Hand' : 'Foot', tipJ = TIP[file] || 'Toe_End', rootJ = arm ? 'Arm' : 'UpLeg';
  const travel = (s) => Math.max(...frames.map((p) => p[s + end].distanceTo(frames[0][s + end]) - (arm ? 0 : 0)));
  // (KICKER: the striking side, where the other limb travels more on the way, as in a feint)
  const kicker = KICKER[file] || (travel('Left') > travel('Right') ? 'Left' : 'Right');
  const want = side === 'foot1' || side === 'hand' ? 'Left' : 'Right'; // limb 1 is the left (lead) side
  const mirror = kicker !== want;
  if (mirror) for (const p of frames) {
    for (const k in p) p[k].z = -p[k].z;
    for (const k of Object.keys(p)) if (k.startsWith('Left')) { const r = 'Right' + k.slice(4), t = p[k]; p[k] = p[r]; p[r] = t; }
  }
  // impact: the kicking toe farthest from the hips, horizontally (low kicks) or overall
  const hz = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  let imp = 0, best = -1;
  frames.forEach((p, i) => {
    const t = p[want + tipJ];
    const d = MODE[file] === 'up' ? t.y : hz(t, p.Hips) + 0.25 * Math.max(0, t.y - p.Hips.y);
    if (d > best) { best = d; imp = i; }
  });
  if (IMPACT[file] !== undefined) imp = IMPACT[file];
  if (DEBUG === file) frames.forEach((p, i) => console.log(i, 'toe y', (p[want + tipJ].y - p.Hips.y).toFixed(0), 'out', hz(p[want + tipJ], p.Hips).toFixed(0), 'hips y', p.Hips.y.toFixed(0)));
  // the motion starts when the kicking foot first leaves its place
  let start = 0;
  const sc = OUR_LEG / (frames[0].LeftUpLeg.distanceTo(frames[0].LeftLeg) + frames[0].LeftLeg.distanceTo(frames[0].LeftFoot));
  for (let i = 0; i < imp; i++) if (frames[i][want + end].distanceTo(frames[0][want + end]) * sc > 0.03) { start = Math.max(0, i - 2); break; }
  if (START[file] !== undefined) start = START[file];
  // A boxing strike starts from a boxing guard, with the fists by the face; our guards hold the
  // lead hand out in front. Starting there would draw the fist back before it goes out, which reads
  // as a move that has not come out yet. So the clip starts where the fist is already a third of the
  // way out from its furthest-in point: from the first frame it only travels toward the target.
  if (arm && !KEEP_START.has(file)) {
    const reach = (i) => { const t = frames[i][want + tipJ]; return MODE[file] === 'up' ? t.y : hz(t, frames[i].Hips); };
    let mn = Infinity, at = start;
    for (let i = start; i < imp; i++) if (reach(i) < mn) { mn = reach(i); at = i; }
    const goal = mn + goalF * (reach(imp) - mn);
    for (let i = at; i < imp; i++) if (reach(i) >= goal) { start = Math.max(start, i - 1); break; }
  }
  // turn the clip so the kick lands straight ahead, and drop horizontal root motion
  const tp = frames[imp][want + tipJ], hp = frames[imp].Hips;
  // A rising strike (the uppercut) ends with the fist nearly straight above the head, so where it
  // sits off the hips says little about where it was aimed: use the way the fist travelled from its
  // start to the impact instead.
  const t0 = frames[start][want + tipJ];
  // Some clips throw the blow with the body turned far off the line it travels (a rising fist that
  // comes up past the face, a leaping spin kick): those are turned so the chest faces the opponent
  // at the impact instead, or the fighter looks away from the one it is hitting.
  const chest = (p) => FACE[file] === 'hips' ? V().crossVectors(V().subVectors(p.Spine, p.Hips), V().subVectors(p.RightUpLeg, p.LeftUpLeg)) : V().crossVectors(V().subVectors(p.Spine2, p.Hips), V().subVectors(p.RightArm, p.LeftArm));
  const cf = file in FACE && chest(frames[imp]);
  const yaw = cf ? Math.atan2(cf.z, cf.x)
    : MODE[file] === 'up' ? Math.atan2(tp.z - t0.z, tp.x - t0.x)
    : Math.atan2(tp.z - hp.z, tp.x - hp.x); // rotating by +yaw about y brings it onto +x
  return faceFoe(bakeFrames(file, frames, { yaw, imp, start, want, rootJ, tipJ, arm, mirror, kicker, crouch, sc }));
}

function bakeFrames(file, frames, o) {
  const sc = OUR_LEG / (frames[0].LeftUpLeg.distanceTo(frames[0].LeftLeg) + frames[0].LeftLeg.distanceTo(frames[0].LeftFoot));
  let { yaw, imp = -1, start = 0, want, rootJ, tipJ, arm, mirror = false, kicker = '', crouch } = o;
  if (o.loop) {
    // a guard: the lead foot is the left one (mirror an orthodox-or-not stance to match), and the
    // line from the rear foot to the lead foot, averaged over the loop, points straight ahead
    const ahead = (p) => { const r = V().subVectors(p.RightUpLeg, p.LeftUpLeg), u = V().subVectors(p.Spine, p.Hips); return V().crossVectors(u, r); };
    const ref = o.ref || frames;
    const lead = ref.reduce((a, p) => a + V().subVectors(p.LeftFoot, p.RightFoot).dot(ahead(p)), 0);
    mirror = lead < 0;
    if (mirror) for (const p of frames) {
      for (const k in p) p[k].z = -p[k].z;
      for (const k of Object.keys(p)) if (k.startsWith('Left')) { const r = 'Right' + k.slice(4), t = p[k]; p[k] = p[r]; p[r] = t; }
    }
    let ax = 0, az = 0;
    for (const p of ref) { ax += p.LeftFoot.x - p.RightFoot.x; az += p.LeftFoot.z - p.RightFoot.z; }
    yaw = Math.atan2(az, ax);
  }
  const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const out = [];
  let kick = null;
  for (const [fi, p] of frames.entries()) {
    const h0 = p.Hips.clone();
    for (const k in p) p[k].sub(h0).applyQuaternion(rot);
    const right = V().subVectors(p.RightUpLeg, p.LeftUpLeg), up = V().subVectors(p.Spine, p.Hips);
    const pf = V().crossVectors(up, right); // pelvis forward
    const cr = V().subVectors(p.RightArm, p.LeftArm), cu = V().subVectors(p.Neck, p.Spine2);
    const cf = V().crossVectors(cu, cr); // chest forward
    const q = {
      pelvis: basis(pf, up), torso: basis(cf, cu),
      head: basis(cf, V().subVectors(p.HeadTop_End, p.Head)),
    };
    for (const [s, L, A] of [['Left', 'L1', 'A1'], ['Right', 'L2', 'A2']]) {
      const th = V().subVectors(p[s + 'Leg'], p[s + 'UpLeg']), sh = V().subVectors(p[s + 'Foot'], p[s + 'Leg']);
      const ft = V().subVectors(p[s + 'Toe_End'], p[s + 'Foot']);
      // the knee bends backward: the shin's own forward is the thigh direction's side of it
      q[L + 'thigh'] = limb(th, segFwd(th, pf, up));
      q[L + 'shin'] = limb(sh, segFwd(sh, pf, up));
      q[L + 'foot'] = basis(ft, sh.clone().negate());
      const ua = V().subVectors(p[s + 'ForeArm'], p[s + 'Arm']), fa = V().subVectors(p[s + 'Hand'], p[s + 'ForeArm']);
      const hd = V().subVectors(p[s + 'HandMiddle1'], p[s + 'Hand']);
      q[A + 'up'] = limb(ua, segFwd(ua, cf, cu)); q[A + 'fore'] = limb(fa, segFwd(fa, cf, cu)); q[A + 'hand'] = limb(hd, segFwd(hd, cf, cu));
    }
    // the rig's thighs hang from the pelvis origin, so the pelvis sits at the mocap hip-joint height
    const f = { y: r3((h0.y + (p.LeftUpLeg.y + p.RightUpLeg.y) / 2) * sc) };
    if (fi === imp) { // where the kick lands, measured from its own hip: lets the game re-aim it up or down
      const hip = p[want + rootJ], tip = p[want + tipJ];
      kick = { arm, up: MODE[file] === 'up', hy: r3((h0.y + hip.y) * sc), ty: r3((h0.y + tip.y) * sc), hd: r3(Math.hypot(tip.x - hip.x, tip.z - hip.z) * sc) };
    }
    for (const k in q) f[k] = [q[k].x, q[k].y, q[k].z, q[k].w].map(r3);
    out.push(f);
  }
  if (FLAT[file]) for (const f of out) f.y = Math.min(f.y, out[0].y);
  // hip height above the ground: the mocap floor is y = 0
  return { fps: FPS, start, imp, end: frames.length - 1, mirror, kicker, crouch: !!crouch, kick, loop: !!o.loop, frames: out };
}

// Keep a strike facing the opponent (+x). Spinning clips (spin kicks, 360 sweeps, the spinning
// backfist) turn the back to the target on the way, and some end turned away: that reads as the
// fighter looking somewhere else. Each frame turns the whole body about the vertical: whole turns are
// taken out (the body turns the short way into the impact and back out of it), and the chest never
// points more than FACE_LIMIT away from the opponent (IMPACT_LIMIT at the impact frame).
const FACE_LIMIT = (85 * Math.PI) / 180, IMPACT_LIMIT = (88 * Math.PI) / 180; // the impact may turn a little more (side kicks are side-on)
function faceFoe(clip) {
  const F = clip.frames, n = F.length;
  if (n < 2) return clip;
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  const yawOf = (f) => { const v = X.clone().applyQuaternion(new THREE.Quaternion(...f.torso)); return Math.atan2(v.z, v.x); };
  const u = []; // the chest's yaw, unwrapped so a spin keeps counting past ±180°
  F.forEach((f, i) => { let a = yawOf(f); if (i) { while (a - u[i - 1] > Math.PI) a -= 2 * Math.PI; while (a - u[i - 1] < -Math.PI) a += 2 * Math.PI; } u.push(a); });
  const imp = Math.min(n - 1, Math.max(0, clip.imp));
  const turns = (a, b) => Math.round((u[b] - u[a]) / (2 * Math.PI));
  const prog = (i, a, b) => { const S = u[b] - u[a]; return Math.abs(S) < 1e-6 ? 0 : Math.min(1, Math.max(0, (u[i] - u[a]) / S)); };
  const n1 = turns(0, imp), n2 = turns(imp, n - 1);
  const k = Math.round(u[imp] / (2 * Math.PI)); // the impact's yaw, brought to (-180°, 180°]
  let worst = 0;
  const frames = F.map((f, i) => {
    const c = i <= imp ? 2 * Math.PI * n1 * (1 - prog(i, 0, imp)) : -2 * Math.PI * n2 * prog(i, imp, n - 1);
    const d = u[i] + c - 2 * Math.PI * k;
    const L = i === imp ? IMPACT_LIMIT : FACE_LIMIT, want = Math.max(-L, Math.min(L, d));
    const corr = want - u[i]; // change of the measured yaw; a rotation by +t about y changes it by -t
    worst = Math.max(worst, Math.abs(d));
    if (Math.abs(((corr % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < 1e-4) return f;
    const R = new THREE.Quaternion().setFromAxisAngle(Y, -corr), o = { ...f };
    for (const key in f) if (key !== 'y') o[key] = R.clone().multiply(new THREE.Quaternion(...f[key])).toArray().map(r3);
    return o;
  });
  return { ...clip, frames, turned: Math.round((worst * 180) / Math.PI) };
}

function graft(to, from) { // the upper body (chest, head, arms) of `from` on the legs of `to`
  to.frames.forEach((f, i) => {
    const g = from.frames[i % (from.frames.length - 1)];
    for (const k of ['torso', 'head', 'A1up', 'A1fore', 'A1hand', 'A2up', 'A2fore', 'A2hand']) f[k] = g[k];
  });
}

// a strike done from the crouch: the crouch's pelvis and hip height under the strike clip's upper
// body ('upper'), or the crouch with the strike clip's kicking leg put in ('leg'). Where it lands is
// lowered with the hips, so the game still re-aims it to the move's height.
// the rising uppercut (초풍): the uppercut's own upper body, its pelvis and legs coming up out of the
// crouch between the start and the impact, so the fist travels up in front of the body from low
const RISEN = new Set(['kr_riseupper']);
function risen(clip, base) {
  const b = base.frames[0], s = clip.start, imp = clip.imp, Q = (a) => new THREE.Quaternion(...a);
  const low = ['pelvis', 'L1thigh', 'L1shin', 'L1foot', 'L2thigh', 'L2shin', 'L2foot'];
  const frames = clip.frames.map((f, i) => {
    let w = i <= s ? 0 : i >= imp ? 1 : (i - s) / (imp - s);
    w = w * w * (3 - 2 * w);
    if (w >= 1) return f;
    const o = { ...f, y: r3(b.y + (f.y - b.y) * w) };
    for (const k of low) o[k] = Q(b[k]).slerp(Q(f[k]), w).toArray().map(r3);
    o.torso = Q(b.torso).slerp(Q(f.torso), 0.4 + 0.6 * w).toArray().map(r3);
    return o;
  });
  return { ...clip, frames };
}

function crouched(clip, mode, hitbox, base) {
  const keep = mode === 'upper' ? ['torso', 'head', 'A1up', 'A1fore', 'A1hand', 'A2up', 'A2fore', 'A2hand']
    : hitbox === 'foot1' ? ['L1thigh', 'L1shin', 'L1foot'] : ['L2thigh', 'L2shin', 'L2foot'];
  const B = base.frames, n = B.length - 1;
  const frames = clip.frames.map((f, i) => { const o = { ...B[i % n] }; for (const k of keep) o[k] = f[k]; return o; });
  const kick = clip.kick && { ...clip.kick };
  if (kick) { const dy = clip.frames[clip.imp].y - B[clip.imp % n].y; kick.hy = r3(kick.hy - dy); kick.ty = r3(kick.ty - dy); }
  return { ...clip, crouch: true, kick, frames };
}

const result = {}, cache = {};
const loops = {};
// clips still to be downloaded are skipped: their moves keep their keyframe animation
const have = (file) => fs.existsSync(`tools/mixamo/${file}.fbx`);
for (const [id, file] of Object.entries(LOOPS)) {
  if (!have(file)) { console.log(id.padEnd(12), file.padEnd(12), 'MISSING (skipped)'); continue; }
  const key = file + '|loop';
  cache[key] ||= bakeClip(file, 'loop');
  loops[id] = key;
  if (GRAFT[file]) graft(cache[key], cache[GRAFT[file] + '|loop'] ||= bakeClip(GRAFT[file], 'loop'));
  console.log(id.padEnd(12), file.padEnd(12), 'loop', cache[key].mirror ? 'mirrored' : '', 'frames', cache[key].frames.length);
}
for (const [id, file] of Object.entries(CLIPS)) {
  if (!have(file)) { console.log(id.padEnd(12), file.padEnd(12), 'MISSING (skipped)'); continue; }
  const m = MOVES[id];
  const cr = m.crouch && CROUCHED[file];
  const fg = FROM_GUARD[id];
  const key = file + '|' + m.hitbox + (cr ? '|crouch' : '') + (fg ? '|' + fg : '');
  if (RISEN.has(file)) cache[key] ||= risen(bakeClip(file, m.hitbox), cache['g_crouch|loop']);
  cache[key] ||= cr ? crouched(bakeClip(file, m.hitbox), cr, m.hitbox, cache['g_crouch|loop'])
    : fg ? fromGuard(bakeClip(file, m.hitbox, m.crouch), cache[fg + '|loop']) : bakeClip(file, m.hitbox, m.crouch);
  result[id] = key;
  const c = cache[key];
  if (HITS[file]) c.hits = HITS[file];
  console.log(id.padEnd(12), file.padEnd(12), m.hitbox, 'kicker', c.kicker, c.mirror ? 'mirrored' : '', 'start', c.start, 'impact', c.imp, 'end', c.end);
}
// entrances and victories, one pair per style (Raksa's are his own, as all his clips)
const POSES = { wc_intro: 'wc_intro', wc_win: 'wc_win', tk_intro: 'tk_intro', tk_win: 'tk_win', kr_intro: 'kr_intro', kr_win: 'kr_win', mt_intro: 'mt_intro', mt_win: 'mt_win' };
const poses = {};
for (const [id, file] of Object.entries(POSES)) {
  if (!have(file)) { console.log(id.padEnd(12), file.padEnd(12), 'MISSING (skipped)'); continue; }
  const key = file + '|pose';
  cache[key] ||= bakeClip(file, 'first');
  poses[id] = key;
  console.log(id.padEnd(12), file.padEnd(12), 'pose frames', cache[key].frames.length);
}
const reacts = {};
for (const [id, [file, ref]] of Object.entries(REACTS)) {
  const key = file + '|react';
  cache[key] ||= bakeClip(file, ref);
  reacts[id] = key;
  console.log(id.padEnd(12), file.padEnd(12), 'react frames', cache[key].frames.length);
}
// The wake-up kick: Mixamo has none from lying on the back, so it is the get-up clip (from lying
// on the back to a crouch) running into the front kick, with a few frames blended across the seam.
function sequence(parts, blend = 4) {
  const out = [];
  for (const [clip, from, to] of parts) {
    const fr = clip.frames.slice(from, to + 1);
    if (out.length) {
      const a = out[out.length - 1], b = fr[0];
      for (let k = 1; k <= blend; k++) {
        const t = k / (blend + 1), f = { y: r3(a.y + (b.y - a.y) * t) };
        for (const key in b) if (key !== 'y') f[key] = new THREE.Quaternion(...a[key]).slerp(new THREE.Quaternion(...b[key]), t).toArray().map(r3);
        out.push(f);
      }
    }
    out.push(...fr);
  }
  return out;
}
{
  const up = cache['r_getup|react'], kick = cache['tk_kick|foot1'];
  const UP = [16, 36], K0 = 16;
  const frames = sequence([[up, UP[0], UP[1]], [kick, K0, kick.end]]);
  const imp = (UP[1] - UP[0] + 1) + 4 + (kick.imp - K0);
  cache['wakeup|foot1'] = { ...kick, start: 0, imp, end: frames.length - 1, frames };
  result.wc_wakeup = result.tk_wakeup = result.kr_wakeup = 'wakeup|foot1';
  console.log('wakeup       r_getup+tk_kick frames', frames.length, 'impact', imp);
}
// Muay Thai (Raksa): the wake-up kick is its own kick from the floor (sitting up, the lead foot
// thrust out) running into the get-up; the clinch trip keeps the grab and the leg-hook throw and
// drops the long turn in between
{
  const wk = bakeClip('mt_wake', 'foot1'), up = cache['r_getup|react'];
  const frames = sequence([[wk, wk.start, 21], [up, 16, 36]]);
  cache['mt_wakeup|foot1'] = { ...wk, start: 0, imp: wk.imp - wk.start, end: frames.length - 1, frames };
  result.mt_wakeup = 'mt_wakeup|foot1';
  const tl = bakeClip('mt_throwl', 'throw');
  const tf = sequence([[tl, tl.start, 30], [tl, 112, tl.end]]);
  cache['mt_throwl|throw'] = { ...tl, start: 0, imp: tl.imp - tl.start, end: tf.length - 1, frames: tf };
  result.mt_throwL = 'mt_throwl|throw';
  console.log('mt_wakeup    mt_wake+r_getup impact', wk.imp, '| mt_throwL trimmed frames', tf.length, 'grab', tl.imp - tl.start);
}
// clips are stored once and referenced by the moves that use them
const clips = {}; for (const k in cache) clips[k] = cache[k];
fs.writeFileSync('src/mocap.json', JSON.stringify({ moves: result, loops, reacts, poses, clips }));
console.log('wrote src/mocap.json', (fs.statSync('src/mocap.json').size / 1024).toFixed(0), 'KB');
