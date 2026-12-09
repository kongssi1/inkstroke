// the most frame advantage anything gives (see normalize)
export const MAX_ADV = 9;
function squeeze(v) { return typeof v === 'number' && v > 4 ? Math.min(MAX_ADV, 4 + Math.round((v - 4) * 0.6)) : v; }
// Pose and move data. Angles in degrees, px/py in world units.
// The character faces +x. Limb swings happen in the side (x-y) plane, which is also what the hit
// logic measures. Conventions (raw z-rotation):
//   torso/neck: negative = lean forward
//   s (shoulder), h (hip): positive = swing forward; 0 = hanging down
//   e (elbow): positive = flex;  k (knee): negative = flex;  w (wrist): small fist tilt
// Twist (visual only, not used by the hit logic):
//   tw: whole body yaw. Negative turns the lead (left) side forward, positive the rear (right) side.
//       Spinning moves wind tw a full turn (+360); it is wrapped back once the move is over.
//   ct: chest yaw on top of tw, same sign.
// Limb 1 = lead side (left hand, left foot), limb 2 = rear side (right hand, right foot).

export const NEUTRAL = {
  px: 0, py: 0, rot: 0, torso: -6, neck: 4, tw: -22, ct: 0,
  s1: 50, e1: 105, w1: 0, s2: 30, e2: 125,
  h1: 24, k1: -20, h2: -22, k2: -12,
};
export const JOINTS = Object.keys(NEUTRAL);
export const P = (o) => ({ ...NEUTRAL, ...o });

const CROUCH = { h1: 74, k1: -102, h2: 24, k2: -100 }; // a fighter's crouch: half down, lead knee forward, rear knee bent under, heel up
const LUNGE = { h1: 58, k1: -55, h2: -42, k2: -2 };

// reactions, shared by every style
export const POSES = {
  step: P({ torso: -4, neck: 4, h1: 14, k1: -34, h2: -12, k2: -30 }),
  land: P({ torso: -18, neck: 12, h1: 50, k1: -70, h2: -5, k2: -60 }),
  parry: P({ torso: -4, neck: 4, tw: -40, s1: 120, e1: 60, s2: 60, e2: 110 }),
  hit: P({ torso: 24, neck: -16, tw: 10, ct: 20, s1: 20, e1: 50, s2: -15, e2: 45, h1: 18, k1: -18, h2: -28, k2: -16 }),
  hitHigh: P({ torso: 30, neck: -38, tw: 18, ct: 25, s1: 30, e1: 70, s2: -5, e2: 60, h1: 14, k1: -14, h2: -30, k2: -14 }),
  hitMid: P({ torso: -34, neck: 22, tw: 0, ct: 10, s1: 25, e1: 125, s2: 20, e2: 130, h1: 30, k1: -40, h2: -14, k2: -34 }),
  hitLow: P({ torso: 6, neck: 6, tw: 10, s1: 55, e1: 70, s2: 40, e2: 80, h1: 4, k1: -75, h2: -30, k2: -40 }),
  crouchHit: P({ ...CROUCH, torso: 12, neck: -12, s1: 20, e1: 60, s2: 10, e2: 60 }),
  parried: P({ torso: 26, neck: -18, tw: 20, s1: 150, e1: 20, s2: -30, e2: 20, h1: 14, k1: -10, h2: -32, k2: -22 }),
  fall: P({ rot: 65, torso: 10, neck: -20, tw: 0, s1: 150, e1: 20, s2: 130, e2: 20, h1: 45, k1: -50, h2: 20, k2: -30 }),
  lying: P({ rot: 92, torso: 6, neck: -8, tw: 0, s1: 165, e1: 8, s2: 150, e2: 10, h1: 12, k1: -22, h2: 28, k2: -40 }),
  getup: P({ ...CROUCH, torso: -30, neck: 20, s1: 20, e1: 40, s2: 30, e2: 60 }),
  stagger: P({ torso: 32, neck: -22, tw: 30, ct: 25, s1: 10, e1: 30, s2: -25, e2: 30, h1: 8, k1: -34, h2: -30, k2: -36 }),
  // pinned against a screen: thrown back flat, arms flung out against it
  wallsplat: P({ torso: 26, neck: -24, tw: 0, ct: 0, s1: -20, e1: 40, s2: -25, e2: 40, h1: 6, k1: -16, h2: -8, k2: -18 }),
  grabbed: P({ torso: 14, neck: -10, tw: 0, s1: 70, e1: 60, s2: 70, e2: 60, h1: 16, k1: -14, h2: -20, k2: -10 }),
  win: P({ torso: -2, neck: 8, tw: 0, s1: 25, e1: 120, s2: 25, e2: 120, h1: 6, k1: -4, h2: -6, k2: -4 }),
};

// ================================================================ frame data
// The game runs at 60 logic frames a second and every move is defined Tekken-style:
//   f: [startup, active, recovery, onBlock, onHit, onCH]
//   startup  = the first frame the attack can hit ("i10")
//   total    = startup + active - 1 + recovery
//   onBlock / onHit = frame advantage for the attacker, counted from the first active frame
//   onHit may be 'down' (knockdown) or 'launch' (starts a juggle)
//   onCH  = advantage on a counter hit (default onHit + 5)
// The defender's stun is derived from these numbers, so the advantage written here is the
// advantage you get in play. The animation keys below are authored on their own timeline
// (in seconds) and are stretched to fit the frame data by normalize() at the end of this file.
//
// Punishment (딜캐) follows one standard, the same for both styles. A move blocked at -N can be
// answered by any punisher of start-up N or faster, so the block frames below are the move's risk:
//   standing:  -10 .. -11  i10  jab (1, 1 / 1, 2)          -12 .. -13  i12  straight (f+2)
//              -14         i14  kick (3)                    -15 or worse i15 launcher (df+2 / df+4)
//   crouching (after a blocked low): -10 i10 crouch jab (d+1), -11 .. -14 i11 rising punch / kick
//              (ws1 / ws3), -15 or worse i15 rising launcher (ws2 / ws4)
//   -9 or better: safe (pokes, strings' first hits, tools that are meant to keep the turn)
// Both styles share the same frame standards (i10 jab, i15 launch punisher, the punish table), so
// every move has a role name (jab, dfupper, axe...) that the AI, the training dummy and the tests
// use; the style decides which input gives it and how it looks. Move ids are `${style}_${role}`.
//
// Other fields:
// keys: [time, pose, stiffness]; a null pose returns to the guard (or crouch for crouching moves).
// height: high (whiffs on crouchers) | mid | smid (special mid: blocked standing or crouching) | low
// track: turns toward the opponent during start-up and sweeps wide, so it catches sidesteps.
// lunge: [time, speed, duration];  launch: [time, forwardSpeed, upSpeed] (the attacker jumps)
// lead = frames before the first active frame at which the strike pose is reached (default 4).
// lift = launch speed for a standing opponent; hitRec = shorter recovery (frames) when it hits.
// bound = slams any airborne body (in a route or not, or one splatted on a screen) into the floor so it bounces up once more (once until it lands).
// hop = [fromF, toF, height]: the feet leave the floor over these frames (the cut kick's jump).
// splat = a wall-splat move: with a screen just behind the one it hits, it splats them for sure.
// armor = power crush: from this frame until the end of its active frames, highs and mids that hit
//         it are taken (as damage) without stopping the move; lows, throws and ink arts still win.
// base = the move this one counts as for combo routes (a string's 2 still counts as "2").
// chain: { button: next move } strings; chainF = first frame the next hit can be entered.
// hitbox: hand (left fist) | hand2 (right fist) | palm (right palm, wider) | foot1 | foot2 | throw

// ================================================================ 詠春 Wing Chun — the Wanderer
// Square centreline stance, knees in, lead hand forward (man sau) and rear hand at the chest (wu sau).
// Short, fast, straight hand strikes; chain punches; low stamping kicks. Kicks stay low and upright.
const WCN = {
  px: 0, py: 0, rot: 0, torso: -2, neck: 2, tw: -10, ct: 0,
  s1: 62, e1: 55, w1: 0, s2: 48, e2: 100,
  h1: 16, k1: -32, h2: -14, k2: -32,
};
const W = (o) => ({ ...WCN, ...o });
const WC_CROUCH = W({ ...CROUCH, torso: -6, neck: 6, tw: -4, s1: 66, e1: 50, s2: 50, e2: 98 });

const WING_CHUN = {
  // ---------------------------------------------------------------- 1: chain punches
  jab: { // 1: lead vertical fist down the centre, i10, +1. Keep pressing 1 for chain punches
    f: [10, 2, 17, +1, +8, +8],
    keys: [
      [0, W({ s1: 66, e1: 72, s2: 54, e2: 104 }), 1500],
      [0.06, W({ px: 0.1, torso: -6, tw: -12, s1: 90, e1: 0, s2: 56, e2: 102, h1: 24, k1: -36 }), 2400],
      [0.15, null, 480],
    ],
    active: [0.06, 0.12], total: 0.28, hitbox: 'hand', chain: { 1: 'chain2', 2: 'onetwo' }, chainF: 13,
    dmg: 4, push: 0.6, height: 'high', reach: 1.0, lunge: [[0.06, 2, 0.06]],
  },
  chain2: { // 1,1: rear fist rolls over the lead
    f: [10, 2, 19, -2, +7],
    keys: [
      [0, W({ s1: 58, e1: 96, s2: 70, e2: 70 }), 1600],
      [0.06, W({ px: 0.13, torso: -8, tw: -2, ct: 10, s1: 56, e1: 100, s2: 90, e2: 0, h1: 26, k1: -36 }), 2400],
      [0.15, null, 480],
    ],
    active: [0.06, 0.12], total: 0.3, hitbox: 'hand2', chain: { 1: 'chain3', 'f+1': 'axe' }, chainF: 13, base: 'jab',
    dmg: 4, push: 0.6, height: 'high', reach: 1.05, lunge: [[0.04, 2.4, 0.07]],
  },
  chain3: { // 1,1,1: lead again, still walking in
    f: [10, 2, 19, -3, +6],
    keys: [
      [0, W({ s1: 70, e1: 70, s2: 58, e2: 96 }), 1600],
      [0.06, W({ px: 0.16, torso: -8, tw: -14, s1: 90, e1: 0, s2: 56, e2: 100, h1: 28, k1: -38 }), 2400],
      [0.15, null, 480],
    ],
    active: [0.06, 0.12], total: 0.3, hitbox: 'hand', chain: { 1: 'chain4', 'f+1': 'axe' }, chainF: 13, base: 'jab',
    dmg: 4, push: 0.6, height: 'high', reach: 1.05, lunge: [[0.04, 2.4, 0.07]],
  },
  chain4: { // 1,1,1,1: the last punch drives through and knocks down
    f: [13, 3, 26, -12, 'down'],
    keys: [
      [0, W({ px: 0.05, torso: 2, s1: 56, e1: 100, s2: 50, e2: 110 }), 1300],
      [0.09, W({ px: 0.3, torso: -14, neck: 8, tw: 6, ct: 16, s1: 50, e1: 100, s2: 92, e2: 0, ...LUNGE }), 2400],
      [0.32, null, 300],
    ],
    active: [0.09, 0.17], total: 0.55, hitbox: 'hand2',
    dmg: 9, push: 2.6, height: 'mid', reach: 1.2, lunge: [[0.06, 4, 0.1]],
  },
  // ---------------------------------------------------------------- 2: rear hand, elbows
  cross: { // 2: rear vertical fist, i10
    f: [10, 2, 19, -1, +7],
    keys: [
      [0, W({ s1: 64, e1: 64, s2: 64, e2: 84 }), 1300],
      [0.09, W({ px: 0.14, torso: -8, tw: 2, ct: 12, s2: 91, e2: 0, s1: 60, e1: 76, h1: 30, k1: -36, h2: -24, k2: -14 }), 2100],
      [0.22, null, 420],
    ],
    active: [0.09, 0.16], total: 0.38, hitbox: 'hand2', chain: { 1: 'hook' }, chainF: 13,
    dmg: 5, push: 0.8, height: 'high', reach: 1.15, lunge: [[0.09, 2.2, 0.07]],
  },
  hook: { // 2,1: lead elbow swung across (pai jarn)
    f: [12, 3, 20, -8, +3],
    keys: [
      [0, W({ px: 0.06, torso: -4, tw: 22, ct: 16, s1: 46, e1: 128 }), 1300],
      [0.08, W({ px: 0.2, torso: -14, neck: 8, tw: -42, ct: -30, s1: 88, e1: 96, s2: 50, e2: 100, h1: 36, k1: -40, h2: -26, k2: -12 }), 2000],
      [0.24, null, 360],
    ],
    active: [0.08, 0.15], total: 0.4, hitbox: 'hand', chain: { 2: 'upper' }, chainF: 16,
    dmg: 6, push: 1.0, height: 'mid', reach: 1.0, lunge: [[0.08, 2.8, 0.08]],
  },
  upper: { // 2,1,2: rising palm under the chin, the string finisher
    f: [14, 3, 28, -14, 'down'],
    keys: [
      [0, W({ torso: -18, neck: 12, tw: -16, s2: 22, e2: 70, h1: 40, k1: -58, h2: -10, k2: -48 }), 1000],
      [0.13, W({ px: 0.35, torso: 2, neck: -4, tw: 10, ct: 22, s2: 120, e2: 40, s1: 54, e1: 84, h1: 32, k1: -22, h2: -28, k2: -6 }), 2000],
      [0.34, null, 300],
    ],
    active: [0.13, 0.22], total: 0.62, hitbox: 'palm',
    dmg: 13, push: 2.5, height: 'mid', reach: 1.2, lunge: [[0.08, 4, 0.12]],
  },
  straight: { // f+2: arrow punch: a sliding step (biu ma) behind a straight fist
    f: [12, 3, 18, -8, +5],
    keys: [
      [0, W({ px: -0.06, torso: 2, s2: 60, e2: 92, s1: 66, e1: 60, h1: 30, k1: -38 }), 1000],
      [0.15, W({ px: 0.45, torso: -10, neck: 6, tw: 0, ct: 10, s2: 86, e2: 0, s1: 72, e1: 60, ...LUNGE }), 2000],
      [0.36, null, 300],
    ],
    active: [0.15, 0.24], total: 0.56, hitbox: 'hand2',
    dmg: 11, push: 1.6, height: 'mid', reach: 1.6, lunge: [[0.15, 5, 0.09]],
  },
  heavy: { // b+2: jut sau: the lead hand jerks the guard down, the rear palm strikes. Plus on block
    f: [20, 3, 12, +4, +6, 'stagger'],
    keys: [
      [0, W({ px: -0.14, torso: 6, neck: -4, tw: -30, s1: 96, e1: 10, s2: 30, e2: 124 }), 1400],
      [0.12, W({ px: -0.1, torso: 4, tw: -34, s1: 30, e1: 20, s2: 24, e2: 128, h1: 22, k1: -30 }), 1600],
      [0.26, W({ px: 0.35, torso: -24, neck: 14, tw: 20, ct: 30, s2: 88, e2: 0, s1: 26, e1: 36, h1: 58, k1: -60, h2: -42, k2: 0 }), 2000],
      [0.48, null, 260],
    ],
    active: [0.26, 0.36], total: 0.8, hitbox: 'palm', staggerF: 18,
    dmg: 16, push: 1.4, height: 'mid', reach: 1.5, lunge: [[0.26, 3.2, 0.1]],
  },
  axe: { // f+1: hammer fist dropped from overhead. Bounds a floating body off the floor
    f: [16, 4, 21, -13, 'down'],
    keys: [
      [0, W({ torso: 10, neck: -6, tw: -24, s1: 178, e1: 20, s2: 50, e2: 100, h1: 20, k1: -30 }), 1200],
      [0.15, W({ px: 0.3, torso: -30, neck: 20, tw: -20, s1: 70, e1: 6, s2: 40, e2: 100, h1: 50, k1: -56, h2: -30, k2: -10 }), 2600],
      [0.34, null, 300],
    ],
    active: [0.15, 0.24], total: 0.58, hitbox: 'hand', bound: true, lead: 2, hitRec: 14,
    dmg: 14, push: 1.0, height: 'mid', reach: 1.1, lunge: [[0.06, 3, 0.12]],
  },
  midjab: { // df+1: the left upper (wang): a rising chain punch to the stomach, i13, +1. ↘1,2 strings on
    f: [13, 2, 13, +1, +7],
    keys: [
      [0, W({ s1: 58, e1: 80 }), 1400],
      [0.08, W({ px: 0.14, torso: -16, neck: 8, tw: -12, s1: 76, e1: 0, s2: 52, e2: 96, h1: 36, k1: -42, h2: -20, k2: -22 }), 2200],
      [0.18, null, 420],
    ],
    active: [0.08, 0.14], total: 0.36, hitbox: 'hand',
    dmg: 5, push: 0.9, height: 'mid', reach: 1.0, lunge: [[0.08, 2, 0.06]],
  },
  dfupper: { // df+2: tok jeung, an upward palm from the hip: the i15 launch punisher
    f: [15, 3, 26, -13, 'launch'],
    keys: [
      [0, W({ torso: -18, neck: 12, tw: -20, s2: 12, e2: 60, s1: 72, e1: 50, h1: 40, k1: -55, h2: -10, k2: -45 }), 1100],
      [0.14, W({ px: 0.35, torso: 2, neck: -4, tw: 12, ct: 24, s2: 120, e2: 40, s1: 50, e1: 84, h1: 32, k1: -22, h2: -28, k2: -6 }), 2000],
      [0.36, null, 280],
    ],
    active: [0.14, 0.23], total: 0.72, hitbox: 'palm', lift: 5.2, carry: 0.6, hitRec: 14, lead: 1,
    dmg: 12, push: 1.4, height: 'mid', reach: 1.2, lunge: [[0.08, 4, 0.12]],
  },
  palms: { // 1+2: double palm (seung jeung), tracks
    track: true,
    f: [16, 3, 20, -8, +5],
    keys: [
      [0, W({ torso: 8, neck: -4, tw: 0, s1: 34, e1: 116, s2: 30, e2: 120, h1: 22, k1: -34, h2: -18, k2: -30 }), 800],
      [0.18, W({ px: 0.24, torso: -12, neck: 6, tw: 0, s1: 82, e1: 0, s2: 92, e2: 0, h1: 42, k1: -40, h2: -32, k2: -6 }), 1900],
      [0.38, null, 300],
    ],
    active: [0.18, 0.28], total: 0.6, hitbox: 'palm',
    dmg: 9, push: 2.4, height: 'mid', reach: 1.3, lunge: [[0.18, 2.5, 0.08]],
  },
  // ---------------------------------------------------------------- 3 / 4: low, upright kicks
  kick: { // 3: front heel kick (jing geuk), the hands never leave the centre
    f: [14, 3, 15, -5, +4],
    keys: [
      [0, W({ torso: 2, h1: 100, k1: -118, h2: -12, k2: -24 }), 1000],
      [0.12, W({ px: 0.12, torso: 8, neck: -2, tw: -12, h1: 82, k1: -2, h2: -16, k2: -10 }), 1900],
      [0.28, null, 320],
    ],
    active: [0.12, 0.2], total: 0.46, hitbox: 'foot1', chain: { 'f+1': 'axe', 1: 'chain2', 4: 'k3mid', 'd+4': 'k3low' }, chainF: 17,
    dmg: 8, push: 1.2, height: 'mid', reach: 1.3,
  },
  sidekick: { // df+3: side stamp at the hip, body turned square
    f: [13, 3, 17, -6, +4],
    keys: [
      [0, W({ torso: 8, tw: -50, h1: 96, k1: -120, h2: -14, k2: -22 }), 1000],
      [0.13, W({ px: 0.12, torso: 22, neck: -8, tw: -70, s1: 70, e1: 50, h1: 84, k1: -2, h2: -18, k2: -8 }), 1900],
      [0.3, null, 320],
    ],
    active: [0.13, 0.21], total: 0.5, hitbox: 'foot1',
    dmg: 7, push: 2.0, height: 'mid', reach: 1.4, splat: true,
  },
  round: { // 4: turning stamp kick with the rear heel; knocks down on a counter hit
    f: [14, 3, 19, -9, +4, 'down'],
    keys: [
      [0, W({ torso: 10, tw: 40, h1: 14, k1: -30, h2: 104, k2: -122 }), 900],
      [0.15, W({ px: 0.1, torso: 26, neck: -10, tw: 34, ct: -20, s1: 70, e1: 50, s2: 50, e2: 100, h1: 6, k1: -16, h2: 88, k2: -4 }), 1900],
      [0.32, null, 300],
    ],
    active: [0.15, 0.24], total: 0.58, hitbox: 'foot2',
    dmg: 14, push: 2.4, height: 'mid', reach: 1.4, lunge: [[0.08, 2.5, 0.1]],
  },
  midkick: { // df+4: rising knee; launches on a counter hit
    chLift: 5.8,
    f: [16, 3, 19, -10, +3, 'launch'],
    keys: [
      [0, W({ torso: 4, tw: 10, h2: 30, k2: -110, s1: 72, e1: 60 }), 900],
      [0.15, W({ px: 0.2, torso: -4, neck: 4, tw: 24, ct: -10, s1: 96, e1: 70, s2: 90, e2: 80, h1: 8, k1: -20, h2: 108, k2: -128 }), 2000],
      [0.32, null, 300],
    ],
    active: [0.15, 0.23], total: 0.56, hitbox: 'foot2',
    dmg: 8, push: 1.6, height: 'mid', reach: 1.1, lunge: [[0.08, 2.6, 0.1]],
  },
  moonkick: { // b+4: a pivoting heel swung straight up; a mid-range launcher, steps in
    f: [18, 3, 24, -14, 'launch'],
    keys: [
      [0, W({ px: -0.08, torso: -12, neck: 10, tw: 20, s1: 66, e1: 56, h1: 40, k1: -50, h2: -45, k2: -30 }), 900],
      [0.14, W({ px: 0.12, torso: 20, neck: -12, tw: 30, ct: -10, s1: 70, e1: 50, s2: 48, e2: 100, h1: 10, k1: -22, h2: 148, k2: -4 }), 2000],
      [0.36, null, 300],
    ],
    active: [0.14, 0.22], total: 0.62, hitbox: 'foot2', lift: 5.4, carry: 0.5, hitRec: 13, lead: 3,
    dmg: 11, push: 1.4, height: 'mid', reach: 1.5, lunge: [[0.02, 3.4, 0.12]],
  },
  // ---------------------------------------------------------------- crouching: the deep horse stance
  cjab: { // d+1: punch from the horse stance, special mid, ducks highs
    crouch: true,
    f: [10, 2, 16, -5, +6],
    keys: [
      [0, W({ ...CROUCH, torso: -4, neck: 4, tw: -4, s1: 60, e1: 86, s2: 50, e2: 100 }), 1300],
      [0.07, W({ ...CROUCH, px: 0.16, torso: -10, neck: 6, tw: -16, s1: 74, e1: 0, s2: 52, e2: 98 }), 2200],
      [0.18, null, 420],
    ],
    active: [0.07, 0.13], total: 0.3, hitbox: 'hand',
    dmg: 4, push: 0.9, height: 'smid', reach: 0.95, lunge: [[0.05, 2, 0.06]],
  },
  cpunch: { // d+2: gaan da: the lead arm sweeps down while the rear palm hits the stomach
    crouch: true,
    f: [12, 2, 18, -6, +4],
    keys: [
      [0, W({ ...CROUCH, torso: -4, neck: 4, tw: -24, s1: 30, e1: 20, s2: 40, e2: 110 }), 1200],
      [0.09, W({ ...CROUCH, px: 0.15, torso: -14, neck: 8, tw: 14, ct: 24, s1: 14, e1: 10, s2: 72, e2: 0 }), 2000],
      [0.22, null, 400],
    ],
    active: [0.09, 0.15], total: 0.36, hitbox: 'palm',
    dmg: 5, push: 1.0, height: 'mid', reach: 1.0, lunge: [[0.06, 2, 0.06]],
  },
  lowkick: { // d+3: stamp onto the shin, -12 so a jab punishes it
    crouch: true,
    f: [12, 3, 21, -12, +1],
    keys: [
      [0, W({ ...CROUCH, torso: -2, neck: 4, h1: 110, k1: -130 }), 1000],
      [0.09, W({ ...CROUCH, torso: 0, neck: 6, tw: -30, h1: 52, k1: -6 }), 2000],
      [0.22, null, 350],
    ],
    active: [0.09, 0.16], total: 0.38, hitbox: 'foot1',
    dmg: 4, push: 0.9, height: 'low', reach: 1.25,
  },
  sweep: { // d+4: low reaping hook with the rear leg, very unsafe (-23)
    crouch: true, track: true,
    f: [20, 4, 32, -23, 'down'],
    keys: [
      [0, W({ ...CROUCH, torso: -10, neck: 8, tw: 30 }), 900],
      [0.15, W({ h1: 95, k1: -125, h2: 82, k2: -20, torso: -18, neck: 12, tw: 60, s1: 66, e1: 50, s2: 50, e2: 98 }), 1800],
      [0.34, null, 300],
    ],
    active: [0.15, 0.26], total: 0.66, hitbox: 'foot2',
    dmg: 12, push: 0.3, height: 'low', reach: 1.4, lunge: [[0.1, 2.5, 0.1]],
  },
  scoop: { // db+4: low leg reap that scoops the legs up; the risky low launcher
    crouch: true,
    f: [24, 4, 28, -26, 'launch'],
    keys: [
      [0, W({ ...CROUCH, torso: -20, neck: 14, tw: 30, s1: 50, e1: 70 }), 800],
      [0.16, W({ ...CROUCH, px: 0.1, torso: -10, neck: 8, tw: -20, h1: 78, k1: -4, h2: 40, k2: -130, s1: 100, e1: 40 }), 2000],
      [0.26, W({ ...CROUCH, px: 0.1, torso: 4, neck: 0, tw: -20, h1: 118, k1: -6, h2: 40, k2: -130, s1: 120, e1: 40 }), 1600],
      [0.44, null, 300],
    ],
    active: [0.16, 0.26], total: 0.7, hitbox: 'foot1', lift: 4.8, carry: 0.4, hitRec: 12, lead: 2,
    dmg: 10, push: 0.4, height: 'low', reach: 1.5, lunge: [[0.1, 3, 0.1]],
  },
  // ---------------------------------------------------------------- while rising
  wskick: { // ws+1: a short upward punch thrown while standing up, the fast low-block punisher
    f: [11, 3, 16, -6, +5],
    keys: [
      [0, W({ ...CROUCH, torso: -6, s1: 60, e1: 80 }), 1200],
      [0.1, W({ px: 0.16, torso: -14, neck: 8, tw: -16, s1: 64, e1: 42, h1: 36, k1: -46, h2: -20, k2: -30 }), 2600],
      [0.26, null, 320],
    ],
    active: [0.1, 0.18], total: 0.44, hitbox: 'hand', lead: 7,
    dmg: 7, push: 1.2, height: 'mid', reach: 1.1, lunge: [[0.03, 2.4, 0.08]],
  },
  rising: { // ws+2: the rising palm out of a crouch, the crouching launch punisher
    f: [15, 3, 26, -13, 'launch'],
    keys: [
      [0, W({ ...CROUCH, torso: -12, neck: 10, s2: 14, e2: 70 }), 1000],
      [0.12, W({ ...CROUCH, h1: 60, k1: -80, h2: 20, k2: -90, px: 0.25, torso: -4, ct: 26, s2: 118, e2: 42 }), 1900],
      [0.3, null, 320],
    ],
    active: [0.12, 0.2], total: 0.5, hitbox: 'palm', lift: 5.2, carry: 0.6, hitRec: 14, base: 'dfupper', lead: 1,
    dmg: 13, push: 1.4, height: 'mid', reach: 1.3, lunge: [[0.06, 5.5, 0.12]],
  },
  // ---------------------------------------------------------------- throws (1+3 / 2+4)
  throwL: { // lap sau: trap the arm and pull them past
    f: [12, 2, 30, 0, 'down'],
    keys: [
      [0, W({ px: 0.1, torso: -10, tw: 0, s1: 95, e1: 10, s2: 90, e2: 20 }), 1600],
      [0.14, W({ px: 0.25, torso: -22, neck: 10, tw: -30, s1: 40, e1: 60, s2: 80, e2: 10, ...LUNGE }), 1400],
      [0.3, null, 300],
    ],
    active: [0.05, 0.1], total: 0.55, hitbox: 'throw', breakKey: '1',
    dmg: 14, height: 'throw', reach: 1.1, push: 3.5,
  },
  // ---------------------------------------------------------------- command moves
  crane: { // soaring palm (no input of its own: →N↓↘ is Issen's alone): strike-invulnerable start-up, very punishable
    air: true, landLag: 0.35, invuln: 0.16,
    keys: [
      [0, W({ ...CROUCH, torso: -16, neck: 12, s2: 30, e2: 100, s1: 66, e1: 50 }), 1400],
      [0.05, W({ px: 0.25, torso: 4, neck: -8, tw: 30, ct: 30, s2: 140, e2: 30, s1: 60, e1: 60, h1: 75, k1: -95, h2: -5, k2: -25 }), 2200],
      [0.18, W({ px: 0.2, torso: 12, neck: -12, tw: 30, ct: 30, s2: 172, e2: 8, s1: 60, e1: 60, h1: 75, k1: -95, h2: -5, k2: -25 }), 1600],
    ],
    active: [0.05, 0.3], total: 0.9, hitbox: 'palm', launch: [0.05, 1.6, 5.2], lift: 6.8, carry: 0.6, landLagHit: 0.08,
    onHit: 'launch', bstunF: 12, dmg: 15, push: 2, height: 'mid', reach: 1.2,
  },
  leap: { // ↓↘→1: chain-punch rush: storms forward behind a flurry of fists
    f: [16, 12, 24, -14, 'down'],
    keys: [
      [0, W({ px: -0.05, torso: 2, s1: 60, e1: 90, s2: 56, e2: 100, h1: 28, k1: -40 }), 1400],
      [0.12, W({ px: 0.2, torso: -8, tw: -12, s1: 90, e1: 0, s2: 56, e2: 100, ...LUNGE }), 3000],
      [0.17, W({ px: 0.2, torso: -8, tw: 2, s1: 56, e1: 100, s2: 90, e2: 0, ...LUNGE }), 3000],
      [0.22, W({ px: 0.2, torso: -8, tw: -12, s1: 90, e1: 0, s2: 56, e2: 100, ...LUNGE }), 3000],
      [0.27, W({ px: 0.2, torso: -8, tw: 2, s1: 56, e1: 100, s2: 90, e2: 0, ...LUNGE }), 3000],
      [0.32, W({ px: 0.2, torso: -8, tw: -12, s1: 90, e1: 0, s2: 56, e2: 100, ...LUNGE }), 3000],
      [0.5, null, 320],
    ],
    active: [0.12, 0.34], total: 0.8, hitbox: 'hand', lunge: [[0.1, 4.2, 0.24]],
    dmg: 12, push: 2.4, height: 'mid', reach: 2.4,
  },
  slide: { // ↓↙←4: stamping slide along the floor
    f: [20, 12, 22, -16, 'down'], // a low knockdown: slow enough to see coming
    keys: [
      [0, W({ torso: -6, h1: 50, k1: -70, h2: -30, k2: -30 }), 900],
      [0.1, W({ torso: 24, neck: -8, tw: -30, s1: 80, e1: 50, s2: 60, e2: 100, h1: 70, k1: -4, h2: 35, k2: -140 }), 1500],
      [0.48, null, 350],
    ],
    active: [0.1, 0.38], total: 0.78, hitbox: 'foot1', lunge: [[0.1, 6, 0.28]],
    dmg: 10, push: 1.4, height: 'low', reach: 2.5,
  },
  crush: { // f+1+2: power crush: a rooted double palm that walks through highs and mids from frame 6
    f: [17, 3, 28, -14, 'down'], armor: 6,
    keys: [
      [0, W({ px: -0.08, torso: 4, neck: -2, tw: -4, s1: 70, e1: 96, s2: 64, e2: 104, h1: 26, k1: -48, h2: -18, k2: -46 }), 900],
      [0.2, W({ px: 0.42, torso: -16, neck: 8, tw: 2, ct: 4, s1: 94, e1: 0, s2: 92, e2: 0, ...LUNGE }), 2300],
      [0.46, null, 300],
    ],
    active: [0.2, 0.3], total: 0.82, hitbox: 'palm', parry: false,
    dmg: 16, push: 2.4, height: 'mid', reach: 1.6, lunge: [[0.17, 3.6, 0.12]],
  },
  wakeup: { // 3 or 4 while lying down: a heel kick thrown while springing up; no strikes until it is out
    f: [20, 3, 20, -14, +2], invuln: 0.16,
    keys: [
      [0, W({ ...CROUCH, torso: -24, neck: 14, s1: 40, e1: 60, s2: 30, e2: 80 }), 900],
      [0.16, W({ px: 0.08, torso: 6, neck: -2, h1: 92, k1: -4, h2: -16, k2: -6 }), 2000],
      [0.34, null, 320],
    ],
    active: [0.16, 0.24], total: 0.6, hitbox: 'foot1',
    dmg: 9, push: 1.6, height: 'mid', reach: 1.3,
  },
  super: { // full ink gauge: hundred fists: a dash that ends in both fists
    pass: true, parry: false, chip: 0.3, isSuper: true,
    keys: [
      [0, W({ ...CROUCH, torso: -14, neck: 10, s1: 66, e1: 50, s2: 50, e2: 98 }), 600],
      [0.2, W({ px: 0.2, torso: -12, tw: -12, s1: 90, e1: 0, s2: 56, e2: 100, ...LUNGE }), 2600],
      [0.24, W({ px: 0.2, torso: -12, tw: 2, s1: 56, e1: 100, s2: 90, e2: 0, ...LUNGE }), 2600],
      [0.28, W({ px: 0.3, torso: -20, neck: 10, tw: 0, s1: 90, e1: 0, s2: 92, e2: 0, ...LUNGE }), 2600],
      [0.62, null, 300],
    ],
    active: [0.28, 0.48], total: 1.0, hitbox: 'palm', track: true, lunge: [[0.28, 15, 0.17]],
    onHit: 'down', bstunF: 20, dmg: 22, push: 3, height: 'mid', reach: 4,
  },
};
WING_CHUN.throwR = { ...WING_CHUN.throwL, breakKey: '2', swap: true };

// ================================================================ 跆拳 Taekwondo — Pamuk
// Side-on, light bouncing stance with the hands low; long kicks, turning and spinning kicks.
const TKN = {
  px: 0, py: 0, rot: 0, torso: -4, neck: 4, tw: -50, ct: 6,
  s1: 44, e1: 116, w1: 0, s2: 26, e2: 128,
  h1: 22, k1: -16, h2: -26, k2: -10,
};
const K = (o) => ({ ...TKN, ...o });
const TK_CROUCH = K({ ...CROUCH, torso: -26, neck: 18, tw: -40, s1: 46, e1: 112, s2: 30, e2: 126 });
const TURN = 360; // a full spin: tw = stance + TURN faces the front again

const TAEKWONDO = {
  // ---------------------------------------------------------------- hands: quick and few
  jab: { // 1: flicked lead jab, i10, +1
    f: [10, 2, 17, +1, +8, +8],
    keys: [
      [0, K({ s1: 60, e1: 96 }), 1400],
      [0.06, K({ px: 0.1, torso: -10, neck: 8, tw: -60, ct: -6, s1: 92, e1: 0, h1: 30, k1: -24 }), 2200],
      [0.15, null, 450],
    ],
    active: [0.06, 0.12], total: 0.28, hitbox: 'hand', chain: { 2: 'onetwo' }, chainF: 13, string: 'jail',
    dmg: 4, push: 0.6, height: 'high', reach: 1.0, lunge: [[0.06, 2, 0.06]],
  },
  cross: { // 2: reverse punch (bandae jireugi), i10
    f: [10, 2, 19, -1, +7],
    keys: [
      [0, K({ tw: -50, ct: -6, s2: 40, e2: 112 }), 1200],
      [0.09, K({ px: 0.15, torso: -14, neck: 10, tw: 0, ct: 30, s2: 92, e2: 0, s1: 30, e1: 120, h1: 36, k1: -32, h2: -30, k2: -2 }), 2000],
      [0.22, null, 380],
    ],
    active: [0.09, 0.16], total: 0.38, hitbox: 'hand2', chain: { 4: 'hook' }, chainF: 13,
    dmg: 5, push: 0.8, height: 'high', reach: 1.15, lunge: [[0.09, 2.2, 0.07]],
  },
  hook: { // 2,4: the punch turns straight into a rear roundhouse to the ribs
    f: [12, 3, 20, -8, +3],
    keys: [
      [0, K({ px: 0.06, torso: 10, tw: 20, ct: 10, h2: 92, k2: -122 }), 1400],
      [0.08, K({ px: 0.14, torso: 28, neck: -12, tw: 70, ct: -24, s1: 40, e1: 110, s2: 10, e2: 70, h1: 6, k1: -10, h2: 100, k2: -10 }), 2000],
      [0.24, null, 360],
    ],
    active: [0.08, 0.15], total: 0.4, hitbox: 'foot2', chain: { 4: 'upper' }, chainF: 16,
    dmg: 6, push: 1.0, height: 'mid', reach: 1.25, lunge: [[0.08, 2.2, 0.08]],
  },
  upper: { // 2,4,4: the kicking leg lands and the body spins into a back kick
    f: [14, 3, 28, -14, 'down'],
    keys: [
      [0, K({ torso: 10, tw: 120, ct: 40, h1: 20, k1: -20, h2: -20, k2: -30 }), 2400],
      [0.04, K({ torso: 18, neck: -8, tw: 240, ct: 60, h2: 50, k2: -120 }), 2400],
      [0.09, K({ torso: 26, neck: -12, tw: 300, ct: 80, h2: 80, k2: -130 }), 2400],
      [0.13, K({ px: 0.2, torso: 32, neck: -16, tw: 300, ct: 80, s1: 40, e1: 90, s2: 30, e2: 90, h1: 8, k1: -14, h2: 94, k2: -2 }), 2200],
      [0.34, K({ tw: -50 + TURN }), 300],
    ],
    active: [0.13, 0.22], total: 0.62, hitbox: 'foot2',
    dmg: 13, push: 2.8, height: 'mid', reach: 1.3, lunge: [[0.08, 3.4, 0.12]],
  },
  straight: { // f+2: lunge punch (bandal jireugi) behind a long step
    f: [12, 3, 18, -8, +5],
    keys: [
      [0, K({ px: -0.1, tw: -50, s2: 22, e2: 120, h1: 30, k1: -30, h2: -25, k2: -10 }), 900],
      [0.15, K({ px: 0.42, torso: -20, neck: 12, tw: 10, ct: 30, s2: 84, e2: 0, s1: 30, e1: 120, ...LUNGE }), 2000],
      [0.36, null, 300],
    ],
    active: [0.15, 0.24], total: 0.56, hitbox: 'hand2',
    dmg: 11, push: 1.6, height: 'mid', reach: 1.6, lunge: [[0.15, 5, 0.09]],
  },
  heavy: { // b+2: whipping backfist: the shoulders coil away, the lead fist whips back across. Plus on block; a counter hit staggers
    f: [20, 3, 12, +4, +6, 'stagger'],
    keys: [
      [0, K({ px: -0.05, torso: 6, tw: 0, ct: 20, s1: 30, e1: 130 }), 1800],
      [0.1, K({ torso: 10, tw: 30, ct: 30, s1: 50, e1: 130, h1: 20, k1: -30 }), 1800],
      [0.19, K({ torso: 4, tw: 40, ct: 20, s1: 70, e1: 120, h1: 30, k1: -36 }), 2000],
      [0.26, K({ px: 0.32, torso: -12, neck: 6, tw: -60, ct: 10, s1: 94, e1: 6, s2: 30, e2: 120, h1: 44, k1: -44, h2: -34, k2: -4 }), 2200],
      [0.48, K({ tw: -50 }), 260],
    ],
    active: [0.26, 0.36], total: 0.8, hitbox: 'hand', staggerF: 18,
    dmg: 16, push: 1.4, height: 'mid', reach: 1.5, lunge: [[0.26, 3.2, 0.1]],
  },
  midjab: { // df+1: the left upper: a rising jab to the body, i13, +1. ↘1,2 strings on
    f: [13, 2, 13, +1, +7],
    keys: [
      [0, K({ s1: 60, e1: 96 }), 1400],
      [0.08, K({ px: 0.12, torso: -18, neck: 10, tw: -60, ct: -6, s1: 78, e1: 0, h1: 36, k1: -34, h2: -24, k2: -6 }), 2200],
      [0.18, null, 420],
    ],
    active: [0.08, 0.14], total: 0.36, hitbox: 'hand',
    dmg: 5, push: 0.9, height: 'mid', reach: 1.0, lunge: [[0.08, 2, 0.06]],
  },
  palms: { // 1+2: spin hook kick: a full turn and the heel whips across. Tracks
    track: true,
    f: [16, 3, 20, -8, +5],
    keys: [
      [0, K({ torso: 8, tw: 80, ct: 30, h2: -20, k2: -20 }), 2200],
      [0.07, K({ torso: 18, neck: -6, tw: 200, ct: 40, h2: 50, k2: -100 }), 2200],
      [0.13, K({ torso: 26, neck: -10, tw: 300, ct: 40, h2: 90, k2: -110 }), 2200],
      [0.18, K({ px: 0.14, torso: 30, neck: -14, tw: 300, ct: 40, s1: 50, e1: 100, s2: 20, e2: 80, h1: 6, k1: -10, h2: 112, k2: -26 }), 2000],
      [0.38, K({ tw: -50 + TURN }), 300],
    ],
    active: [0.18, 0.28], total: 0.6, hitbox: 'foot2',
    dmg: 9, push: 2.4, height: 'high', reach: 1.4, lunge: [[0.14, 2.5, 0.08]],
  },
  // ---------------------------------------------------------------- lead leg (3)
  kick: { // 3: lead roundhouse to the body (dollyeo chagi). 3,3 doubles it up; 3,→4 axe kick
    f: [14, 3, 15, -5, +4],
    keys: [
      [0, K({ torso: 10, tw: -75, h1: 98, k1: -124, h2: -14, k2: -6 }), 1000],
      [0.12, K({ px: 0.1, torso: 22, neck: -8, tw: -95, ct: 10, s1: 30, e1: 110, h1: 86, k1: -6, h2: -16, k2: -4 }), 1900],
      [0.28, null, 320],
    ],
    active: [0.12, 0.2], total: 0.46, hitbox: 'foot1', chain: { 3: 'double', 'f+4': 'axe', 'd+3': 'k3low' }, chainF: 17,
    dmg: 8, push: 1.2, height: 'mid', reach: 1.3,
  },
  double: { // 3,3: the same leg snaps again to the head without touching down
    f: [12, 3, 21, -11, 'down'],
    keys: [
      [0, K({ torso: 14, tw: -80, h1: 106, k1: -128, h2: -16, k2: -4 }), 1700],
      [0.1, K({ px: 0.14, torso: 30, neck: -14, tw: -100, ct: 12, s1: 30, e1: 110, h1: 116, k1: -8, h2: -18, k2: -2 }), 2100],
      [0.3, null, 300],
    ],
    active: [0.1, 0.18], total: 0.5, hitbox: 'foot1',
    dmg: 9, push: 2.2, height: 'high', reach: 1.35,
  },
  sidekick: { // f+3: skipping side kick (yeop chagi), long reach
    f: [15, 3, 18, -6, +5],
    keys: [
      [0, K({ torso: 10, tw: -85, h1: 98, k1: -126, h2: -18, k2: -10 }), 1100],
      [0.14, K({ px: 0.12, torso: 32, neck: -12, tw: -95, s1: 40, e1: 110, h1: 90, k1: -2, h2: -20, k2: -4 }), 2000],
      [0.32, null, 320],
    ],
    active: [0.14, 0.22], total: 0.52, hitbox: 'foot1',
    dmg: 8, push: 2.2, height: 'mid', reach: 1.6, lunge: [[0.02, 3.2, 0.12]], splat: true,
  },
  dfupper: { // df+4: rising front kick: the straight leg swings up under the chin; the i15 launch punisher
    f: [15, 3, 26, -13, 'launch'],
    keys: [
      [0, K({ torso: -12, neck: 8, tw: -40, h1: 6, k1: -10, h2: -10, k2: -40 }), 1100],
      [0.14, K({ px: 0.16, torso: 18, neck: -10, tw: -45, s1: 30, e1: 100, s2: 10, e2: 100, h1: 124, k1: -4, h2: -14, k2: -8 }), 2100],
      [0.36, null, 280],
    ],
    active: [0.14, 0.23], total: 0.72, hitbox: 'foot1', lift: 5.2, carry: 0.6, hitRec: 14, lead: 1,
    dmg: 12, push: 1.4, height: 'mid', reach: 1.2, lunge: [[0.08, 3.2, 0.12]],
  },
  // ---------------------------------------------------------------- rear leg (4)
  round: { // 4: rear roundhouse to the head, tracks; knocks down on a counter hit
    track: true,
    f: [14, 3, 19, -9, +4, 'down'],
    keys: [
      [0, K({ torso: 18, tw: 30, h1: 10, k1: -15, h2: 105, k2: -120 }), 800],
      [0.15, K({ torso: 32, neck: -14, tw: 75, ct: -25, s1: 60, e1: 110, s2: 10, e2: 60, h1: 5, k1: -8, h2: 122, k2: -12 }), 1800],
      [0.32, null, 300],
    ],
    active: [0.15, 0.24], total: 0.58, hitbox: 'foot2',
    dmg: 14, push: 2.4, height: 'high', reach: 1.4, lunge: [[0.08, 2.5, 0.1]],
  },
  axe: { // f+4: axe kick (naeryeo chagi): the heel is raised overhead and slammed down. Bounds
    f: [16, 4, 21, -13, 'down'],
    keys: [
      [0, K({ torso: 16, neck: -8, tw: -30, s1: 75, e1: 90, s2: 25, e2: 110, h1: 178, k1: -6, h2: -14, k2: -16 }), 1000],
      [0.15, K({ px: 0.18, torso: -30, neck: 20, tw: -30, s1: 30, e1: 80, s2: -10, e2: 80, h1: 52, k1: -4, h2: -30, k2: -18 }), 2600],
      [0.34, null, 300],
    ],
    active: [0.15, 0.24], total: 0.58, hitbox: 'foot1', bound: true, lead: 1, hitRec: 14,
    dmg: 14, push: 1.0, height: 'mid', reach: 1.3, lunge: [[0.06, 2.4, 0.12]],
  },
  moonkick: { // b+4: spinning back kick: turns the back and drives the heel up through them; launches
    f: [18, 3, 24, -14, 'launch'],
    keys: [
      [0, K({ px: -0.06, torso: 6, tw: 90, ct: 40, h1: 30, k1: -40, h2: -20, k2: -30 }), 2200],
      [0.05, K({ torso: 16, neck: -8, tw: 210, ct: 60, h2: 40, k2: -120 }), 2200],
      [0.1, K({ torso: 26, neck: -12, tw: 300, ct: 90, h2: 80, k2: -130 }), 2200],
      [0.14, K({ px: 0.12, torso: 34, neck: -18, tw: 300, ct: 90, s1: 30, e1: 90, s2: 20, e2: 80, h1: 10, k1: -20, h2: 140, k2: -4 }), 2200],
      [0.36, K({ tw: -50 + TURN }), 300],
    ],
    active: [0.14, 0.22], total: 0.62, hitbox: 'foot2', lift: 5.4, carry: 0.5, hitRec: 13, lead: 1,
    dmg: 11, push: 1.4, height: 'mid', reach: 1.5, lunge: [[0.02, 3.4, 0.12]],
  },
  midkick: { // df+3: rear roundhouse to the body, tracks; launches on a counter hit
    track: true, chLift: 5.8,
    f: [16, 3, 19, -10, +3, 'launch'],
    keys: [
      [0, K({ torso: 15, tw: 30, h1: 10, k1: -15, h2: 92, k2: -115 }), 850],
      [0.15, K({ torso: 25, neck: -10, tw: 70, ct: -20, s1: 60, e1: 110, s2: 20, e2: 80, h1: 5, k1: -8, h2: 92, k2: -10 }), 1800],
      [0.32, null, 300],
    ],
    active: [0.15, 0.23], total: 0.56, hitbox: 'foot2',
    dmg: 8, push: 1.6, height: 'mid', reach: 1.35, lunge: [[0.08, 2, 0.1]],
  },
  // ---------------------------------------------------------------- crouching: low and leaning
  cjab: { // d+1: crouching jab, special mid, ducks highs
    crouch: true,
    f: [10, 2, 16, -5, +6],
    keys: [
      [0, K({ ...CROUCH, torso: -18, neck: 14, tw: -40, s1: 50, e1: 110 }), 1200],
      [0.07, K({ ...CROUCH, px: 0.2, torso: -28, neck: 18, tw: -55, s1: 82, e1: 0 }), 2100],
      [0.18, null, 420],
    ],
    active: [0.07, 0.13], total: 0.3, hitbox: 'hand',
    dmg: 4, push: 0.9, height: 'smid', reach: 0.95, lunge: [[0.05, 2, 0.06]],
  },
  cpunch: { // d+2: a short rising uppercut from the crouch to the ribs
    crouch: true,
    f: [12, 2, 18, -6, +4],
    keys: [
      [0, K({ ...CROUCH, torso: -24, neck: 16, tw: -30, s2: 20, e2: 120 }), 1200],
      [0.09, K({ ...CROUCH, px: 0.15, torso: -18, neck: 12, tw: 10, ct: 30, s2: 92, e2: 50 }), 2000],
      [0.22, null, 400],
    ],
    active: [0.09, 0.15], total: 0.36, hitbox: 'hand2',
    dmg: 5, push: 1.0, height: 'mid', reach: 1.0, lunge: [[0.06, 2, 0.06]],
  },
  lowkick: { // d+3: low cutting kick to the shin, -12 so a jab punishes it
    crouch: true,
    f: [12, 3, 21, -12, +1],
    keys: [
      [0, K({ ...CROUCH, torso: -18, neck: 14, tw: -60 }), 1000],
      [0.09, K({ ...CROUCH, torso: -8, neck: 12, tw: -85, h1: 72, k1: -8 }), 1900],
      [0.22, null, 350],
    ],
    active: [0.09, 0.16], total: 0.38, hitbox: 'foot1',
    dmg: 4, push: 0.9, height: 'low', reach: 1.3,
  },
  sweep: { // d+4: spinning low sweep (dwi dollyeo), very unsafe (-23)
    crouch: true, track: true,
    f: [20, 4, 32, -23, 'down'],
    keys: [
      [0, K({ ...CROUCH, torso: -26, neck: 18, tw: 80 }), 2200],
      [0.05, K({ ...CROUCH, torso: -32, neck: 20, tw: 200, s1: 20, e1: 50 }), 2200],
      [0.1, K({ ...CROUCH, torso: -32, neck: 20, tw: 300, ct: 40, s1: 20, e1: 50 }), 2200],
      [0.15, K({ h1: 95, k1: -125, h2: 82, k2: -5, torso: -32, neck: 20, tw: 300, ct: 40, s1: 20, e1: 50, s2: 30, e2: 60 }), 1800],
      [0.34, K({ ...TK_CROUCH, tw: -40 + TURN }), 300],
    ],
    active: [0.15, 0.26], total: 0.66, hitbox: 'foot2',
    dmg: 12, push: 0.3, height: 'low', reach: 1.45, lunge: [[0.1, 2.5, 0.1]],
  },
  scoop: { // db+4: low hook kick that scoops the legs up; the risky low launcher
    crouch: true,
    f: [24, 4, 28, -26, 'launch'],
    keys: [
      [0, K({ ...CROUCH, torso: -28, neck: 20, tw: 30, s1: 30, e1: 80, s2: 20, e2: 90 }), 800],
      [0.16, K({ ...CROUCH, px: 0.1, torso: -14, neck: 10, tw: -20, h1: 78, k1: -4, h2: 40, k2: -130, s1: 120, e1: 40 }), 2000],
      [0.26, K({ ...CROUCH, px: 0.1, torso: 4, neck: 0, tw: -20, h1: 118, k1: -6, h2: 40, k2: -130, s1: 130, e1: 40 }), 1600],
      [0.44, null, 300],
    ],
    active: [0.16, 0.26], total: 0.7, hitbox: 'foot1', lift: 4.8, carry: 0.4, hitRec: 12, lead: 2,
    dmg: 10, push: 0.4, height: 'low', reach: 1.5, lunge: [[0.1, 3, 0.1]],
  },
  // ---------------------------------------------------------------- while rising
  wskick: { // ws+3: snap kick out of a crouch, the fast low-block punisher
    f: [11, 3, 16, -6, +5],
    keys: [
      [0, K({ ...CROUCH, torso: 4, tw: -60, h1: 100, k1: -110, h2: 20, k2: -90 }), 1100],
      [0.1, K({ px: 0.1, torso: 18, neck: -6, tw: -60, h1: 88, k1: -5, h2: -14, k2: -4 }), 1900],
      [0.26, null, 320],
    ],
    active: [0.1, 0.18], total: 0.44, hitbox: 'foot1',
    dmg: 7, push: 1.2, height: 'mid', reach: 1.3,
  },
  rising: { // ws+4: rising crescent: the leg sweeps up out of the crouch, the crouching launch punisher
    f: [15, 3, 26, -13, 'launch'],
    keys: [
      [0, K({ ...CROUCH, torso: -18, neck: 14, tw: -40 }), 1000],
      [0.12, K({ px: 0.16, torso: 16, neck: -10, tw: -45, s1: 30, e1: 100, h1: 124, k1: -4, h2: -14, k2: -20 }), 2000],
      [0.3, null, 320],
    ],
    active: [0.12, 0.2], total: 0.5, hitbox: 'foot1', lift: 5.2, carry: 0.6, hitRec: 14, base: 'dfupper', lead: 1,
    dmg: 13, push: 1.4, height: 'mid', reach: 1.3, lunge: [[0.06, 4.5, 0.12]],
  },
  // ---------------------------------------------------------------- throws (1+3 / 2+4)
  throwL: { // hip toss
    f: [12, 2, 30, 0, 'down'],
    keys: [
      [0, K({ px: 0.1, torso: -14, tw: 0, s1: 95, e1: 10, s2: 95, e2: 10 }), 1600],
      [0.14, K({ px: 0.25, torso: -25, neck: 10, tw: 40, s1: 70, e1: 30, s2: 70, e2: 30, ...LUNGE }), 1400],
      [0.3, null, 300],
    ],
    active: [0.05, 0.1], total: 0.55, hitbox: 'throw', breakKey: '1',
    dmg: 14, height: 'throw', reach: 1.1, push: 3.5,
  },
  // ---------------------------------------------------------------- command moves
  crane: { // rising scissor kick (no input of its own: →N↓↘ is Issen's alone): strike-invulnerable start-up, very punishable
    air: true, landLag: 0.35, invuln: 0.16,
    keys: [
      [0, K({ ...CROUCH, torso: -20, neck: 15 }), 1400],
      [0.05, K({ px: 0.15, torso: 20, neck: -10, tw: -30, s1: 70, e1: 100, s2: 50, e2: 100, h1: 40, k1: -110, h2: 120, k2: -40 }), 2200],
      [0.18, K({ px: 0.15, torso: 30, neck: -14, tw: -30, s1: 70, e1: 100, s2: 50, e2: 100, h1: 30, k1: -100, h2: 165, k2: -6 }), 1600],
    ],
    active: [0.05, 0.3], total: 0.9, hitbox: 'foot2', launch: [0.05, 1.6, 5.2], lift: 6.8, carry: 0.6, landLagHit: 0.08,
    onHit: 'launch', bstunF: 12, dmg: 15, push: 2, height: 'mid', reach: 1.2,
  },
  leap: { // ↓↘→4: jumping kick: springs up, the rear leg whips round to the head in the air, bounds
    air: true, landLag: 0.25,
    keys: [
      [0, K({ ...CROUCH, torso: -15, tw: -40 }), 1000],
      [0.1, K({ torso: 10, tw: 20, ct: 20, s1: 60, e1: 100, s2: 30, e2: 120, h1: 60, k1: -110, h2: 30, k2: -100 }), 1100],
      [0.3, K({ torso: 26, neck: -12, tw: -30, ct: 30, s1: 60, e1: 100, s2: 20, e2: 80, h1: 40, k1: -100, h2: 116, k2: -10 }), 2000],
    ],
    active: [0.3, 0.52], total: 0.95, hitbox: 'foot2', launch: [0.1, 3.8, 6.5], bound: true,
    onHit: 'down', bstunF: 14, dmg: 12, push: 2, height: 'mid', reach: 2.6,
  },
  slide: { // ↓↙←4: sliding low kick
    f: [20, 12, 22, -16, 'down'], // a low knockdown: slow enough to see coming
    keys: [
      [0, K({ torso: -10, h1: 50, k1: -70, h2: -30, k2: -30 }), 900],
      [0.1, K({ torso: 30, neck: -10, tw: -10, s1: 130, e1: 30, s2: 120, e2: 30, h1: 82, k1: -3, h2: 35, k2: -140 }), 1500],
      [0.48, null, 350],
    ],
    active: [0.1, 0.38], total: 0.78, hitbox: 'foot1', lunge: [[0.1, 6, 0.28]],
    dmg: 10, push: 1.4, height: 'low', reach: 2.5,
  },
  crush: { // f+1+2: power crush: a chambered push kick that walks through highs and mids from frame 6
    f: [18, 3, 26, -14, 'down'], armor: 6,
    keys: [
      [0, K({ torso: 12, tw: -80, s1: 50, e1: 120, s2: 34, e2: 126, h1: 104, k1: -130, h2: -16, k2: -14 }), 1000],
      [0.2, K({ px: 0.2, torso: 30, neck: -12, tw: -90, s1: 40, e1: 112, h1: 92, k1: -2, h2: -22, k2: -4 }), 2200],
      [0.44, null, 320],
    ],
    active: [0.2, 0.3], total: 0.8, hitbox: 'foot1', parry: false,
    dmg: 17, push: 2.8, height: 'mid', reach: 1.75, lunge: [[0.12, 3.4, 0.14]],
  },
  wakeup: { // 3 or 4 while lying down: a snap kick thrown while springing up; no strikes until it is out
    f: [20, 3, 20, -14, +2], invuln: 0.16,
    keys: [
      [0, K({ ...CROUCH, torso: -24, neck: 14, tw: -50, s1: 40, e1: 100, s2: 30, e2: 110 }), 900],
      [0.16, K({ px: 0.1, torso: 18, neck: -6, tw: -60, h1: 88, k1: -5, h2: -14, k2: -4 }), 2000],
      [0.34, null, 320],
    ],
    active: [0.16, 0.24], total: 0.6, hitbox: 'foot1',
    dmg: 9, push: 1.6, height: 'mid', reach: 1.3,
  },
  super: { // full ink gauge: ink cyclone: a dash that spins into a flying back kick
    pass: true, parry: false, chip: 0.3, isSuper: true,
    keys: [
      [0, K({ ...CROUCH, torso: -30, neck: 20, tw: -30 }), 600],
      [0.12, K({ torso: 10, tw: 20, ct: 30, h2: 40, k2: -120, ...LUNGE }), 2200],
      [0.22, K({ torso: 26, tw: 10, ct: 40, h1: 20, k1: -40, h2: 80, k2: -130 }), 2200],
      [0.28, K({ px: 0.2, torso: 34, neck: -16, tw: -20, ct: 40, s1: 40, e1: 90, s2: 30, e2: 90, h1: 20, k1: -40, h2: 96, k2: -2 }), 2400],
      [0.62, K({ tw: -50 }), 300],
    ],
    active: [0.28, 0.48], total: 1.0, hitbox: 'foot2', track: true, lunge: [[0.28, 15, 0.17]],
    onHit: 'down', bstunF: 20, dmg: 22, push: 3, height: 'mid', reach: 4,
  },
};
TAEKWONDO.onetwo = { // 1,2: the jab string's second hit. 1,2,4 carries on into the body kick
  ...TAEKWONDO.cross, f: [10, 2, 21, -3, +6], chain: { 4: 'hook', 'd+3': 'k3low' }, chainF: 15, base: 'cross', dmg: 5,
};
TAEKWONDO.throwR = { ...TAEKWONDO.throwL, breakKey: '2', swap: true };
// String enders (Tekken 7 mixups): after the same first hits, a mid or a low, so the guard has to
// read the last one. The low ender is unsafe (-13) but a natural continuation on a counter hit.
TAEKWONDO.k3low = { // 3,↓3 and 1,2,↓3: the kicking leg drops into a low cut to the shin
  ...TAEKWONDO.lowkick, f: [13, 3, 22, -13, +2], dmg: 6, reach: 1.35,
};
WING_CHUN.onetwo = { // 1,2: the second fist of the one-two; 1,2,1 carries on into the elbow
  ...WING_CHUN.cross, f: [10, 2, 21, -3, +6], chain: { 1: 'hook' }, chainF: 15, base: 'cross', dmg: 5,
};
WING_CHUN.k3mid = { // 3,4: the heel kick turns into a side stamp to the body (mid, safe)
  ...WING_CHUN.sidekick, f: [15, 3, 17, -9, +5], dmg: 9, splat: false,
};
WING_CHUN.k3low = { // 3,↓4: ...or drops into a stamp onto the shin (low, unsafe)
  ...WING_CHUN.lowkick, f: [13, 3, 22, -13, +2], dmg: 6, reach: 1.3,
};
// ---------------------------------------------------------------- Tekken 7 basics added on top
// Cut kick (↗4): the hopkick. A jumping front kick that launches, i15 / -13; the feet leave the floor
// early, so it passes over lows (low crush) and cannot be thrown in the air.
const NOCHAIN = { chain: undefined, chainF: undefined, base: undefined, string: undefined };
WING_CHUN.cutkick = {
  ...WING_CHUN.kick, ...NOCHAIN, f: [15, 3, 25, -13, 'launch'], lift: 5.4, carry: 0.5, hitRec: 14, lead: 3,
  hop: [3, 19, 0.45], dmg: 13, push: 1.4, height: 'mid', reach: 1.3,
};
TAEKWONDO.cutkick = {
  ...TAEKWONDO.dfupper, ...NOCHAIN, f: [15, 3, 25, -13, 'launch'], lift: 5.4, carry: 0.5, hitRec: 14, lead: 3,
  hop: [3, 19, 0.45], dmg: 13,
};
// More strings. Each ender's frame data follows the punish standard: high pokes -3..-5, mids around
// -9, knockdowns and lows -12..-14 (punished), so every string ends in a risk the guard can read.
WING_CHUN.mj2 = { // ↘1,2: left upper, then the rear fist (natural combo)
  ...WING_CHUN.cross, ...NOCHAIN, f: [10, 2, 21, -5, +5], dmg: 6,
};
WING_CHUN.st1 = { // →2,1: arrow punch, then the lead elbow across (mid)
  ...WING_CHUN.hook, ...NOCHAIN, f: [12, 2, 20, -9, +4], dmg: 7,
};
WING_CHUN.r41 = { // 4,1: the stamp lands and the chain punches start again (4,1,1,1)
  ...WING_CHUN.chain2, ...NOCHAIN, f: [10, 2, 19, -4, +5], dmg: 5, chain: { 1: 'chain3' }, chainF: 13,
};
WING_CHUN.ws2 = { // ws1,2: rising punch, then a vertical fist (high)
  ...WING_CHUN.cross, ...NOCHAIN, f: [10, 2, 20, -5, +6], dmg: 6,
};
TAEKWONDO.mj2 = { // ↘1,2: left upper, then the reverse punch (natural combo)
  ...TAEKWONDO.cross, ...NOCHAIN, f: [10, 2, 21, -5, +5], dmg: 6,
};
TAEKWONDO.r44 = { // 4,4: the head kick, then the lead leg to the body; knocks down
  ...TAEKWONDO.kick, ...NOCHAIN, f: [15, 3, 22, -12, 'down'], dmg: 11, push: 2.4, height: 'mid',
};
TAEKWONDO.r4low = { // 4,↓4: ...or a low cut to the shin instead
  ...TAEKWONDO.lowkick, ...NOCHAIN, f: [14, 3, 22, -14, +1], dmg: 7, reach: 1.35,
};
TAEKWONDO.sk4 = { // →3,4 / ↘3,4 / ws3,4: a kick, then the rear roundhouse to the head (high)
  ...TAEKWONDO.round, ...NOCHAIN, f: [14, 3, 19, -10, +4, 'down'], dmg: 10,
};
TAEKWONDO.k333 = { // 3,3,3: the third roundhouse drops to the body and knocks down
  ...TAEKWONDO.kick, ...NOCHAIN, f: [16, 3, 22, -13, 'down'], dmg: 12, push: 2.4, height: 'mid',
};
// the strings' first hits
const addChain = (m, chain, chainF) => { m.chain = { ...(m.chain || {}), ...chain }; if (chainF) m.chainF = chainF; };
addChain(WING_CHUN.chain2, { 2: 'onetwo' });        // 1,1,2(,1)
addChain(WING_CHUN.cross, { 2: 'chain3' });         // 2,2(,1): back into the chain punches
addChain(WING_CHUN.midjab, { 2: 'mj2' }, 16);       // ↘1,2
addChain(WING_CHUN.straight, { 1: 'st1' }, 15);     // →2,1
addChain(WING_CHUN.round, { 1: 'r41' }, 18);        // 4,1(,1,1)
addChain(WING_CHUN.cjab, { 2: 'cpunch' }, 13);      // ↓1,2
addChain(WING_CHUN.wskick, { 2: 'ws2' }, 14);       // ws1,2
addChain(TAEKWONDO.midjab, { 2: 'mj2' }, 16);       // ↘1,2
addChain(TAEKWONDO.round, { 4: 'r44', 'd+4': 'r4low' }, 18); // 4,4 / 4,↓4
addChain(TAEKWONDO.sidekick, { 4: 'sk4' }, 18);     // →3,4
addChain(TAEKWONDO.midkick, { 4: 'sk4' }, 19);      // ↘3,4
addChain(TAEKWONDO.wskick, { 4: 'sk4' }, 14);       // ws3,4
addChain(TAEKWONDO.double, { 3: 'k333' }, 15);      // 3,3,3
addChain(TAEKWONDO.cjab, { 2: 'cpunch' }, 13);      // ↓1,2
// more strings (round two)
WING_CHUN.cr2 = { // ↓2,1: the sweeping palm, then a vertical fist as it rises (high)
  ...WING_CHUN.cross, ...NOCHAIN, f: [11, 2, 20, -5, +5], dmg: 6,
};
WING_CHUN.ax2 = { // →1,2: the hammer fist, then a palm under the chin (mid, knocks down)
  ...WING_CHUN.upper, ...NOCHAIN, f: [14, 3, 22, -12, 'down'], dmg: 10, height: 'mid',
};
WING_CHUN.sk2 = { // ↘3,2: the side stamp, then the vertical fist following it in (high)
  ...WING_CHUN.cross, ...NOCHAIN, f: [12, 2, 20, -6, +5], dmg: 6,
};
addChain(WING_CHUN.cpunch, { 1: 'cr2' }, 14);       // ↓1,2,1 / ↓2,1
addChain(WING_CHUN.axe, { 2: 'ax2' }, 17);          // →1,2
addChain(WING_CHUN.sidekick, { 2: 'sk2' }, 17);     // ↘3,2
TAEKWONDO.st4 = { // →2,4: the lunge punch, then the rear roundhouse to the body (mid)
  ...TAEKWONDO.hook, ...NOCHAIN, f: [13, 3, 20, -9, +4], dmg: 8,
};
TAEKWONDO.bk3 = { // ←2,3: the backfist, then a lead roundhouse low to the thigh (low)
  ...TAEKWONDO.lowkick, ...NOCHAIN, f: [14, 3, 22, -13, +2], dmg: 7, reach: 1.35,
};
addChain(TAEKWONDO.straight, { 4: 'st4' }, 16);     // →2,4
addChain(TAEKWONDO.heavy, { 3: 'bk3' }, 18);        // ←2,3

// ================================================================ 空手 Karate — Issen
// An upright, side-on stance with the fists held high. A homage to the "electric" karate archetype
// of 3D fighters: the crouch dash (→N↓↘) that ducks highs, the i14 thunder uppercut (→N↓↘2) with a
// just-frame version (2 on the very frame ↘ is reached), the hell sweep (→N↓↘4), and long strings.
// Most of the body is borrowed from the other two styles' moves, with its own frame data.
const KRN = {
  px: 0, py: 0, rot: 0, torso: -3, neck: 3, tw: -34, ct: 4,
  s1: 58, e1: 108, w1: 0, s2: 36, e2: 124,
  h1: 18, k1: -20, h2: -20, k2: -12,
};
const R = (o) => ({ ...KRN, ...o });
const KR_CROUCH = R({ ...CROUCH, torso: -22, neck: 16, tw: -30, s1: 50, e1: 104, s2: 34, e2: 120 });
const KARATE = {};
for (const [k, m] of Object.entries(TAEKWONDO)) KARATE[k] = { ...m };
for (const k of ['double', 'k333', 'bk3']) delete KARATE[k];
Object.assign(KARATE, {
  // hands
  jab: { ...TAEKWONDO.jab, chain: { 1: 'jab2', 2: 'onetwo' }, chainF: 13 },
  jab2: { ...TAEKWONDO.jab, ...NOCHAIN, f: [10, 2, 17, +1, +8], chain: { 2: 'k112' }, chainF: 14, dmg: 5 }, // 1,1
  k112: { ...TAEKWONDO.cross, ...NOCHAIN, f: [13, 2, 21, -9, +4, 'down'], dmg: 9, height: 'mid' }, // 1,1,2: to the body
  onetwo: { ...TAEKWONDO.onetwo, chain: { 4: 'sk4', 'd+3': 'k3low' } },
  cross: { ...TAEKWONDO.cross, chain: { 1: 'hook' }, chainF: 13 },
  hook: { ...WING_CHUN.hook }, upper: { ...WING_CHUN.upper },
  heavy: { ...WING_CHUN.heavy },
  axe: { ...WING_CHUN.axe, ...NOCHAIN },
  midjab: { ...TAEKWONDO.midjab, chain: { 2: 'mj2', 4: 'mj4' }, chainF: 16 },
  mj4: { ...TAEKWONDO.kick, ...NOCHAIN, f: [15, 3, 21, -12, 'down'], dmg: 10, push: 2.4, height: 'mid' }, // ↘1,4
  dfupper: { ...WING_CHUN.dfupper },
  palms: { ...WING_CHUN.palms },
  // legs
  kick: { ...WING_CHUN.kick, ...NOCHAIN, chain: { 4: 'k34' }, chainF: 16 },
  k34: { ...TAEKWONDO.round, ...NOCHAIN, f: [14, 3, 20, -11, 'down'], dmg: 10 }, // 3,4
  whirl: { // →4: a spinning hook kick to the head; →4,4,4 goes high, low, high
    ...TAEKWONDO.palms, ...NOCHAIN, f: [16, 3, 22, -9, +3], dmg: 9, height: 'high', chain: { 4: 'whirl2' }, chainF: 18,
  },
  whirl2: { ...TAEKWONDO.sweep, ...NOCHAIN, f: [15, 3, 24, -15, +2], dmg: 7, chain: { 4: 'whirl3' }, chainF: 17 },
  whirl3: { ...TAEKWONDO.round, ...NOCHAIN, f: [15, 3, 22, -13, 'down'], dmg: 12 },
  wskick: { ...WING_CHUN.wskick, ...NOCHAIN, chain: { 2: 'ws2' }, chainF: 14 },
  ws2: { // ws1,2: the rising punch, then an uppercut that launches on hit
    ...WING_CHUN.dfupper, ...NOCHAIN, f: [12, 3, 24, -12, 'launch'], lift: 5.2, carry: 0.5, hitRec: 14, dmg: 10, lead: 2,
  },
  // the Mishima-style commands
  cdash: { // →N↓↘: crouch dash: a low dash forward under highs; 1, 2 or 4 out of it, or →N↓↘ again (the wave dash)
    duck: true, keys: [[0, R({ ...CROUCH, torso: -34, neck: 24, tw: -16, s1: 40, e1: 110, s2: 30, e2: 120 }), 1800], [0.3, null, 400]],
    active: [9, 9], total: 0.36, hitbox: 'none', crouch: true, lunge: [[0.02, 5.2, 0.22]],
    chain: { 1: 'cd1', 2: 'crane', 4: 'slide' }, chainF: 4, dmg: 0, height: 'mid', reach: 0,
  },
  cd1: { // crouch dash 1: a driving punch to the stomach; knocks down on a counter hit
    ...TAEKWONDO.cross, ...NOCHAIN, f: [14, 2, 20, -7, +5, 'down'], dmg: 11, height: 'mid', reach: 1.2,
  },
  // The thunder uppercut comes up out of a crouch (rise: how deep it starts), stepping in as it rises,
  // with a bolt of ink lightning running up from the floor along the fist (fx.bolt).
  crane: { // →N↓↘2: thunder uppercut: i14 high launcher, -10
    ...WING_CHUN.dfupper, ...NOCHAIN, f: [14, 3, 26, -10, 'launch'], dmg: 14, height: 'high', lead: 2,
    reach: 1.45, lunge: [[0.05, 4.6, 0.12]], lift: 5.6, rise: 0.9,
  },
  jf: { // →N↓↘2 with 2 on the very frame of ↘: the just-frame thunder. i11, +5 on block. In the air
    // it lifts the body again (twice a combo), so it can be thrown again and again in a juggle
    ...WING_CHUN.dfupper, ...NOCHAIN, f: [11, 3, 24, +5, 'launch'], dmg: 16, height: 'high', lead: 2, jf: true,
    reach: 1.5, lunge: [[0.04, 5, 0.12]], lift: 6.0, rise: 1, relift: 1.6,
  },
  slide: { // →N↓↘4: hell sweep: a low spinning reap, knocks down, -15
    ...TAEKWONDO.sweep, ...NOCHAIN, f: [16, 3, 27, -15, 'down'], dmg: 12,
    crouch: true, // thrown from down low, a hand on the floor, the leg reaping round along it
  },
});
KARATE.throwR = { ...KARATE.throwL, breakKey: '2', swap: true };

// ================================================================ 泰拳 Muay Thai — Raksa
// A square, upright stance, the rear hand high by the cheek. Boxing hands, the rear body kick, knees
// and elbows. Every move plays its own motion capture (tools/bake.mjs, the mt_* clips); the
// procedural keys below only set the limb, the timing and the reach.
const MTN = {
  px: 0, py: 0, rot: 0, torso: -2, neck: 2, tw: -24, ct: 2,
  s1: 62, e1: 112, w1: 0, s2: 44, e2: 128,
  h1: 16, k1: -18, h2: -16, k2: -12,
};
const MT = (o) => ({ ...MTN, ...o });
const MT_CROUCH = MT({ ...CROUCH, torso: -20, neck: 14, tw: -24, s1: 52, e1: 106, s2: 40, e2: 124 });
const MUAY_THAI = {};
for (const [k, m] of Object.entries(TAEKWONDO)) MUAY_THAI[k] = { ...m };
for (const k of ['double', 'k333', 'bk3', 'r44', 'r4low', 'sk4', 'st4', 'k3low', 'mj2', 'hook', 'upper']) delete MUAY_THAI[k];
Object.assign(MUAY_THAI, {
  // hands: a boxer's
  jab: { ...TAEKWONDO.jab, chain: { 2: 'onetwo' }, chainF: 13, string: undefined }, // 1
  onetwo: { ...TAEKWONDO.onetwo, chain: { 4: 'k34' }, chainF: 16 }, // 1,2(,4)
  cross: { ...WING_CHUN.cross, f: [10, 2, 19, -2, +6], chain: { 1: 'hook' }, chainF: 14, dmg: 6 }, // 2
  hook: { ...WING_CHUN.hook, ...NOCHAIN, f: [12, 3, 19, -6, +5], chain: { 2: 'upper' }, chainF: 16, dmg: 7, height: 'high' }, // 2,1: lead hook
  upper: { // 2,1,2: rear uppercut under the chin, knocks down
    ...WING_CHUN.dfupper, ...NOCHAIN, lift: undefined, carry: undefined, hitRec: undefined, hitbox: 'hand2',
    f: [14, 3, 24, -12, 'down'], dmg: 12, height: 'mid', lead: 2,
  },
  straight: { ...TAEKWONDO.straight, ...NOCHAIN, f: [13, 3, 18, -7, +5], dmg: 10 }, // →2: the cross behind a long step
  heavy: { // ←2: rear overhand hook; plus on block, a counter hit staggers
    ...WING_CHUN.hook, ...NOCHAIN, hitbox: 'hand2', f: [19, 3, 13, +3, +6, 'stagger'], staggerF: 18,
    dmg: 15, push: 1.4, height: 'high', reach: 1.3, lunge: [[0.04, 2.6, 0.08]],
  },
  axe: { // →1: jumping elbow: a hop, the elbow raised overhead and chopped down onto the head. Bounds a floating body
    ...WING_CHUN.axe, ...NOCHAIN, hitbox: 'hand', f: [16, 3, 21, -13, 'down'], hop: [3, 15, 0.3],
    dmg: 14, reach: 1.1, lunge: [[0.04, 3, 0.12]],
  },
  teep: { // →4: rear teep: the sole of the foot shoved into the stomach; pushes them away, wall splat
    ...TAEKWONDO.round, ...NOCHAIN, track: false, hitbox: 'foot2', f: [15, 3, 17, -6, +6], hop: [6, 14, 0.12],
    dmg: 10, push: 3.0, height: 'mid', reach: 1.55, lunge: [[0.04, 2.6, 0.12]], splat: true,
  },
  midjab: { ...TAEKWONDO.midjab, chain: { 2: 'mj2' }, chainF: 16 }, // ↘1
  mj2: { // ↘1,2: the jab to the body, then a rear hook to the liver (mid)
    ...WING_CHUN.cross, ...NOCHAIN, f: [12, 3, 20, -8, +4], dmg: 8, height: 'mid',
  },
  dfupper: { // ↘2: rear uppercut, i15 launcher
    ...WING_CHUN.dfupper, hitbox: 'hand2', f: [15, 3, 26, -13, 'launch'], dmg: 12,
  },
  palms: { // 1+2: punch, then the elbow driven straight through; tracks
    ...WING_CHUN.palms, hitbox: 'hand2', f: [17, 3, 20, -8, +5], dmg: 12, track: true,
  },
  // legs: the rear roundhouse is the main weapon
  kick: { // 3: lead roundhouse, stepping in
    ...TAEKWONDO.kick, ...NOCHAIN, f: [15, 3, 17, -6, +4], chain: { 4: 'k34' }, chainF: 17, dmg: 9, lunge: [[0.02, 2.4, 0.1]],
  },
  round: { // 4: rear roundhouse to the ribs, tracks; knocks down on a counter hit
    ...TAEKWONDO.midkick, ...NOCHAIN, chLift: undefined, f: [15, 3, 19, -9, +4, 'down'], dmg: 13, height: 'mid', reach: 1.4,
  },
  k34: { // 3,4 / 1,2,4: the rear roundhouse follows; knocks down
    ...TAEKWONDO.midkick, ...NOCHAIN, track: false, chLift: undefined, f: [15, 3, 22, -12, 'down'], dmg: 11, push: 2.4,
  },
  sidekick: { // →3: stepping knee to the body; splats on a wall
    ...WING_CHUN.midkick, ...NOCHAIN, chLift: undefined, hitbox: 'foot1', f: [16, 3, 18, -8, +5], dmg: 11, reach: 1.4,
    lunge: [[0.02, 5.0, 0.16]], splat: true,
  },
  midkick: { // ↘3: straight knee up the middle; launches on a counter hit
    ...WING_CHUN.midkick, f: [13, 3, 18, -8, +4, 'launch'], dmg: 10,
  },
  moonkick: { ...TAEKWONDO.moonkick, f: [18, 3, 24, -14, 'launch'], dmg: 12 }, // ←4: spinning back kick, launcher
  lowkick: { ...TAEKWONDO.lowkick, f: [12, 3, 21, -12, +1], dmg: 6 }, // ↓3: lead low kick to the thigh
  sweep: { ...TAEKWONDO.sweep, track: false, f: [22, 4, 26, -20, 'down'], dmg: 13 }, // ↓4: slow rear low kick that chops the legs out
  scoop: { ...TAEKWONDO.scoop }, // ↙4: low reap that lifts the legs
  wskick: { ...WING_CHUN.wskick, ...NOCHAIN }, // ws1: lead uppercut out of a crouch
  rising: { ...WING_CHUN.rising, hitbox: 'hand2', base: 'dfupper' }, // ws2: rear uppercut, launcher
  cutkick: { // ↗4: jumping knee: the hopkick of this style, launches; low crush
    ...WING_CHUN.midkick, ...NOCHAIN, chLift: undefined, f: [15, 3, 25, -13, 'launch'], lift: 5.4, carry: 0.5, hitRec: 14, lead: 3,
    hop: [3, 19, 0.45], dmg: 13, push: 1.4, height: 'mid', reach: 1.3,
  },
  crush: { // →1+2: power crush: a long rear knee that walks through highs and mids
    ...WING_CHUN.midkick, ...NOCHAIN, chLift: undefined, f: [18, 3, 26, -14, 'down'], armor: 6, parry: false,
    dmg: 17, push: 2.8, reach: 1.4, lunge: [[0.1, 3.2, 0.14]],
  },
  leap: { // ↓↘→3: flying knee: springs in, the knee leads into the chin; bounds
    ...TAEKWONDO.leap, hitbox: 'foot2',
  },
  slide: { // reaping sweep (no input of its own: →N↓↘ is Issen's alone): steps through and reaps the lead leg, knocks down, -15; without a command it is i20, like every low knockdown
    ...TAEKWONDO.sweep, ...NOCHAIN, track: false, f: [20, 3, 27, -15, 'down'], dmg: 12, reach: 1.5, lunge: [[0.04, 3.4, 0.12]],
  },
  super: { // full ink gauge: the clinch: three knees, then the uppercut
    ...TAEKWONDO.super, hitbox: 'foot2',
  },
});
delete MUAY_THAI.crane;
// strings borrowed with a base move may point at enders this style does not have: drop those
for (const m of Object.values(MUAY_THAI)) if (m.chain) {
  m.chain = Object.fromEntries(Object.entries(m.chain).filter(([, v]) => MUAY_THAI[v]));
  if (!Object.keys(m.chain).length) { m.chain = undefined; m.chainF = undefined; }
}
MUAY_THAI.throwL = { ...MUAY_THAI.throwL, f: [12, 2, 42, 0, 'down'] }; // long enough to show the trip / the slam
MUAY_THAI.throwR = { ...MUAY_THAI.throwL, breakKey: '2', swap: true };

// ---------------------------------------------------------------- punish standard
// Punishers by role, fastest first: what a blocked move at -N gives (see the table at the top).
export const PUNISHERS = {
  stand: ['jab', 'straight', 'kick', 'dfupper'],
  crouch: ['cjab', 'wskick', 'rising'],
};

// ---------------------------------------------------------------- frame normalisation
export const FPS = 60;
const sec = (frames) => frames / FPS;
export const TRACK_STOP = 8;
// Stretch a move's authored timeline to its frame data. The strike pose is reached a few frames
// before the first active frame (the spring needs that long to extend the limb), so the limb is
// out when the hitbox switches on.
function normalize(name, m) {
  m.name = name;
  if (m.f) {
    let [s, a, r, ob, oh, och] = m.f;
    const T = s + a - 1 + r;
    const A0 = m.active[0], A1 = m.active[1], oT = m.total;
    const lead = Math.min(m.lead ?? 4, s - 1); // arcs (uppercuts) need less lead or they finish early
    const n0 = sec(s - lead), nE = sec(s + a - 1), nT = sec(T);
    const map = (t) => {
      if (t <= A0) return A0 > 0 ? (t / A0) * n0 : 0;
      if (t <= A1) return n0 + ((t - A0) / (A1 - A0)) * (nE - n0);
      if (t <= oT) return nE + ((t - A1) / (oT - A1)) * (nT - nE);
      return nT + (t - oT);
    };
    m.keys = m.keys.map(([t, p, k]) => [map(t), p, k]);
    if (m.lunge) m.lunge = m.lunge.map(([t, v, d]) => { const t0 = map(t), t1 = map(t + d); return [t0, (v * d) / Math.max(1e-3, t1 - t0), t1 - t0]; });
    if (m.launch) m.launch = [map(m.launch[0]), m.launch[1], m.launch[2]];
    if (m.invuln) m.invuln = map(m.invuln);
    if (m.armor) m.armorT = sec(m.armor - 0.5);
    // half-frame margins keep the float timeline on whole frames
    m.active = [sec(s - 0.5), sec(s + a - 1 + 0.5)];
    m.total = sec(T - 0.5);
    if (m.hitRec) m.hitTotal = sec(s + a - 1 + m.hitRec - 0.5);
    // advantage is kept small: nothing is more than +9 (at +10 a jab would be guaranteed, and a jab
    // that is plus would loop forever), and the big pluses are squeezed toward it
    ob = Math.min(ob, MAX_ADV); oh = squeeze(oh);
    Object.assign(m, { startF: s, activeF: a, recF: r, totalF: T, onBlock: ob, onHit: oh });
    m.onCH = och !== undefined ? squeeze(och) : typeof oh === 'number' ? Math.min(MAX_ADV, oh + 3) : oh;
    // the defender's stun, in frames, so that it is free exactly onBlock / onHit frames after the attacker
    m.bstunF = ob + T - s;
    // (a move that recovers sooner on a hit, hitRec, is plus by onHit counted from that sooner end)
    const Th = m.hitRec ? s + a - 1 + m.hitRec : T;
    if (typeof oh === 'number') m.hstunF = oh + Th - s;
    if (typeof m.onCH === 'number') m.chstunF = m.onCH + Th - s;
    if (m.onCH === 'stagger') m.chstunF = m.staggerF + T - s;
  } else if (m.active) {
    // air and special moves keep their authored timing; the stun values are given directly
    m.startF = Math.round(m.active[0] * FPS); m.activeF = Math.round((m.active[1] - m.active[0]) * FPS);
    m.totalF = Math.round(m.total * FPS);
  }
  // linear moves stop turning toward the opponent this many frames before their first active frame
  m.trackEnd = sec(Math.max(0, m.startF - TRACK_STOP) - 0.5);
  if (m.chain) m.chainAt = sec((m.chainF ?? m.startF + m.activeF) - 0.5);
  else m.chainAt = 9;
  m.knockdown = m.onHit === 'down';
  if (m.onHit === 'launch' && !m.lift) m.lift = 5;
}

export const MOVES = {};
export const baseOf = (name) => MOVES[name]?.base || name;

// ================================================================ styles
// normals: input -> role. Keys use Tekken notation: f, b, d, df (down-forward), db (down-back),
// ws (while rising). db falls back to the d move when it has none of its own.
// specials: motion inputs (numpad digits relative to facing) -> role.
// combos: juggle routes. After a launcher, only the next step of a route keeps the body floating
// close by; any other hit sends it flying. apex = height the body floats up to, carry = drift,
// dmg = what that step deals inside the route (route damage is fixed, not scaled).
// A full gauge "ink art" can end any route from its third step on.
// (after Karate and Muay Thai have copied Taekwondo's moves: these stay Taekwondo's own)
// Low-high (로하이): a low cut kick, then the rear roundhouse straight to the head. Hits as a pair on
// a standing guard; a crouching guard that stopped the low is ducking under the high, and eats a
// launcher for it. ↓3,4 / 3,↓3,4 / 1,2,↓3,4
TAEKWONDO.lh4 = {
  ...TAEKWONDO.round, ...NOCHAIN, track: false, f: [13, 3, 20, -9, +3, 'down'], dmg: 10, height: 'high',
};
addChain(TAEKWONDO.lowkick, { 4: 'lh4' }, 15);      // ↓3,4
addChain(TAEKWONDO.k3low, { 4: 'lh4' }, 15);        // 3,↓3,4 / 1,2,↓3,4
// The chamber stance is Taekwondo's pressure: the lead kicks, the low cut and the 4,↓4 low all end
// with the knee raised when forward is held (4,↓4 always), so the next mixup starts from the stance
for (const r of ['kick', 'sidekick', 'lowkick', 'k3low']) TAEKWONDO[r].toStance = 'f';
TAEKWONDO.r4low.toStance = true;

const DEFS = {
  wc: {
    name: 'Wing Chun', hanja: '詠春', moves: WING_CHUN, stance: WCN, crouch: WC_CROUCH,
    // circular strikes (everything else not homing travels straight down the centre line)
    arcs: { hook: 1, round: 1, scoop: 1 },
    block: W({ torso: 0, neck: 4, tw: -6, s1: 84, e1: 80, s2: 70, e2: 118 }), // bong sau and tan sau
    crouchBlock: W({ ...CROUCH, torso: -8, neck: 8, s1: 74, e1: 70, s2: 60, e2: 110 }),
    idle: (t) => { const b = Math.sin(t * 1.8); return { s1: WCN.s1 + b * 1.5, k1: WCN.k1 - b * 2, k2: WCN.k2 - b * 2 }; },
    walk: (t) => { // small shuffling steps; the hands stay on the centreline
      const sn = Math.sin(t * 13), c = Math.cos(t * 13);
      return { torso: -3, h1: 20 + 7 * sn, k1: -34 - 10 * Math.max(0, c), h2: -12 - 7 * sn, k2: -30 - 12 * Math.max(0, -c) };
    },
    normals: {
      '1': 'jab', 'f+1': 'axe', 'df+1': 'midjab', 'd+1': 'cjab', 'ws+1': 'wskick',
      '2': 'cross', 'f+2': 'straight', 'b+2': 'heavy', 'df+2': 'dfupper', 'd+2': 'cpunch', 'ws+2': 'rising',
      '3': 'kick', 'df+3': 'sidekick', 'd+3': 'lowkick',
      '4': 'round', 'b+4': 'moonkick', 'df+4': 'midkick', 'd+4': 'sweep', 'db+4': 'scoop', 'uf+4': 'cutkick',
      '1+2': 'palms', 'f+1+2': 'crush', '1+3': 'throwL', '2+4': 'throwR',
    },
    specials: [
      { move: 'leap', btn: '1', cur: 6, seqs: [[[2, 3, 6], 0.4], [[2, 6], 0.25]] },
      { move: 'slide', btn: '4', cur: 4, seqs: [[[2, 1, 4], 0.4], [[2, 4], 0.25]] },
    ],
    combos: [
      { id: 'rain', name: 'Hundred Rain', steps: [ // chain punches held in the air
        { move: 'dfupper' },
        { move: 'jab', apex: 1.15, carry: 0.2, dmg: 4 },
        { move: 'jab', apex: 1.35, carry: 0.2, dmg: 4 },
        { move: 'jab', apex: 1.5, carry: 0.25, dmg: 4 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 8 },
      ] },
      { id: 'brush', name: 'Brush Tip', steps: [
        { move: 'dfupper' },
        { move: 'kick', apex: 1.2, carry: 0.2, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'palms', finish: true, dmg: 9 },
      ] },
      { id: 'torrent', name: 'Torrent', steps: [
        { move: 'dfupper' },
        { move: 'midjab', apex: 1.2, carry: 0.25, dmg: 4 },
        { move: 'cross', apex: 1.35, carry: 0.25, dmg: 5 },
        { move: 'hook', apex: 1.95, carry: 0.3, dmg: 5 },
        { move: 'axe', carry: 0.2, dmg: 7 },
        { move: 'round', finish: true, dmg: 9 },
      ] },
      { id: 'moon', name: 'Moonfall', steps: [
        { move: 'moonkick' },
        { move: 'midjab', apex: 1.25, carry: 0.25, dmg: 5 },
        { move: 'kick', apex: 1.6, carry: 0.2, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'heavy', finish: true, dmg: 10 },
      ] },
      { id: 'root', name: 'Uprooted', steps: [
        { move: 'scoop' },
        { move: 'cross', apex: 1.5, carry: 0.25, dmg: 7 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'midjab', apex: 1.5, carry: 0.25, dmg: 5 },
        { move: 'palms', finish: true, dmg: 10 },
      ] },
      { id: 'bloom', name: 'Counter Bloom', steps: [
        { move: 'midkick' },
        { move: 'jab', apex: 1.15, carry: 0.2, dmg: 5 },
        { move: 'jab', apex: 1.6, carry: 0.25, dmg: 5 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'round', finish: true, dmg: 9 },
      ] },
    ],
    notation: {
      jab: '1', cross: '2', kick: '3', round: '4', palms: '1+2', straight: '→2', heavy: '←2', midjab: '↘1', hook: '1', onetwo: '2', k3mid: '4', k3low: '↓4', mj2: '2', st1: '1', r41: '1', ws2: '2', cutkick: '↗4',
      dfupper: '↘2', axe: '→1', moonkick: '←4', scoop: '↙4', midkick: '↘4 (CH)', crush: '→1+2', super: 'ink art',
    },
    movelist: [
      ['1, 1, 1, 1', 'Chain punches', 'jab'], ['…1', 'Chain punch', 'chain2'], ['1, 1, 1, 1', 'Driving fist', 'chain4'],
      ['2', 'Vertical fist', 'cross'], ['2, 1', 'Lead elbow', 'hook'], ['2, 1, 2', 'Rising palm', 'upper'],
      ['1, 2', 'One-two', 'onetwo'], ['1, 2, 1', 'One-two, elbow', 'hook'], ['1, 1, 2', 'Chain punches, one-two', 'onetwo'],
      ['2, 2', 'Vertical fist into chain punches', 'chain3'], ['↘1, 2', 'Left upper, vertical fist', 'mj2'],
      ['→2, 1', 'Arrow punch, elbow', 'st1'], ['↓2, 1', 'Sweeping palm, vertical fist', 'cr2'], ['→1, 2', 'Hammer fist, rising palm · knocks down', 'ax2'], ['↘3, 2', 'Side stamp, vertical fist', 'sk2'], ['4, 1', 'Stamp, chain punch (4,1,1,1)', 'r41'],
      ['↓1, 2', 'Horse-stance punches', 'cpunch'], ['ws1, 2', 'Rising punch, vertical fist', 'ws2'],
      ['↗4', 'Cut kick · launcher', 'cutkick'],
      ['→1', 'Hammer fist · bounds in the air', 'axe'], ['→2', 'Arrow punch', 'straight'], ['←2', 'Jerking palm · CH stagger', 'heavy'],
      ['↘1', 'Left upper', 'midjab'], ['↘2', 'Upward palm · launcher', 'dfupper'], ['1+2', 'Double palm', 'palms'],
      ['3', 'Heel kick', 'kick'], ['4', 'Turning stamp · CH knockdown', 'round'], ['↘3', 'Side stamp · wall splat', 'sidekick'],
      ['3, 4', 'Heel kick, side stamp (mid)', 'k3mid'], ['3, ↓4', 'Heel kick, shin stamp (low)', 'k3low'],
      ['↘4', 'Knee · CH launcher', 'midkick'], ['←4', 'Lifting heel · CH launcher', 'moonkick'],
      ['↓1', 'Horse-stance punch', 'cjab'], ['↓2', 'Sweeping-arm palm', 'cpunch'], ['↓3', 'Shin stamp', 'lowkick'],
      ['↓4', 'Reaping hook', 'sweep'], ['↙4', 'Leg reap · low launcher', 'scoop'],
      ['ws1', 'Rising punch', 'wskick'], ['ws2', 'Rising palm · launcher', 'rising'],
      ['1+3', 'Arm trap (break 1)', 'throwL'], ['2+4', 'Arm trap (break 2)', 'throwR'],
      ['↓↘→1', 'Chain-punch rush', 'leap'], ['↓↙←4', 'Stamp slide', 'slide'],
      ['→1+2', 'Bridge palm · power crush', 'crush'], ['(down) 3/4', 'Wake-up heel kick', 'wakeup'],
      ['3+4', 'Ink art: hundred fists', 'super'],
    ],
  },
  tk: {
    name: 'Taekwondo', hanja: '跆拳', moves: TAEKWONDO, stance: TKN, crouch: TK_CROUCH,
    // the chamber stance: the lead knee pulled up to the chest, foot tucked, ready to snap out
    chamber: K({ torso: 8, neck: -2, tw: -25, ct: 0, s1: 62, e1: 118, s2: 40, e2: 130, h1: 108, k1: -130, h2: -10, k2: -8 }),
    // circular strikes; a value of -1 means the limb comes in from the side opposite its own
    // (the spinning backfist: the left fist whips round from the attacker's right)
    arcs: { hook: 1, kick: 1, double: 1, lowkick: 1, scoop: 1, rising: 1, leap: 1, heavy: -1 },
    block: K({ torso: -2, neck: 6, tw: -36, s1: 66, e1: 130, s2: 58, e2: 136 }),
    crouchBlock: K({ ...CROUCH, torso: -20, neck: 14, tw: -30, s1: 44, e1: 50, s2: 30, e2: 66 }),
    idle: (t) => { // bouncing on the balls of the feet
      const b = Math.abs(Math.sin(t * 5.2));
      return { py: 0.035 * b, k1: TKN.k1 - b * 8, k2: TKN.k2 - b * 8, torso: TKN.torso - b * 2, s1: TKN.s1 + b * 3 };
    },
    walk: (t) => { // skipping
      const sn = Math.sin(t * 10), b = Math.abs(Math.sin(t * 10));
      return { py: 0.05 * b, torso: -6, h1: 26 + 8 * sn, k1: -20 - 14 * b, h2: -22 - 8 * sn, k2: -12 - 14 * b };
    },
    normals: {
      '1': 'jab', 'df+1': 'midjab', 'd+1': 'cjab',
      '2': 'cross', 'f+2': 'straight', 'b+2': 'heavy', 'd+2': 'cpunch',
      '3': 'kick', 'f+3': 'sidekick', 'df+3': 'midkick', 'd+3': 'lowkick', 'ws+3': 'wskick',
      '4': 'round', 'f+4': 'axe', 'b+4': 'moonkick', 'df+4': 'dfupper', 'd+4': 'sweep', 'db+4': 'scoop', 'ws+4': 'rising', 'uf+4': 'cutkick',
      '1+2': 'palms', 'f+1+2': 'crush', '1+3': 'throwL', '2+4': 'throwR',
    },
    specials: [
      { move: 'leap', btn: '4', cur: 6, seqs: [[[2, 3, 6], 0.4], [[2, 6], 0.25]] },
      { move: 'slide', btn: '4', cur: 4, seqs: [[[2, 1, 4], 0.4], [[2, 4], 0.25]] },
    ],
    combos: [
      { id: 'rain', name: 'Skyward', steps: [
        { move: 'dfupper' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 8 },
      ] },
      { id: 'brush', name: 'Falling Heel', steps: [
        { move: 'dfupper' },
        { move: 'kick', apex: 1.2, carry: 0.2, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'palms', finish: true, dmg: 9 },
      ] },
      { id: 'torrent', name: 'Whirlwind', steps: [
        { move: 'dfupper' },
        { move: 'midjab', apex: 1.2, carry: 0.25, dmg: 4 },
        { move: 'cross', apex: 1.35, carry: 0.25, dmg: 5 },
        { move: 'hook', apex: 1.95, carry: 0.3, dmg: 5 },
        { move: 'axe', carry: 0.2, dmg: 7 },
        { move: 'round', finish: true, dmg: 9 },
      ] },
      { id: 'moon', name: 'Turning Moon', steps: [
        { move: 'moonkick' },
        { move: 'midjab', apex: 1.25, carry: 0.25, dmg: 5 },
        { move: 'kick', apex: 1.6, carry: 0.2, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'heavy', finish: true, dmg: 10 },
      ] },
      { id: 'root', name: 'Uprooted', steps: [
        { move: 'scoop' },
        { move: 'cross', apex: 1.5, carry: 0.25, dmg: 7 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'midjab', apex: 1.5, carry: 0.25, dmg: 5 },
        { move: 'palms', finish: true, dmg: 10 },
      ] },
      { id: 'bloom', name: 'Counter Bloom', steps: [
        { move: 'midkick' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'round', finish: true, dmg: 9 },
      ] },
    ],
    notation: {
      jab: '1', cross: '2', kick: '3', round: '4', palms: '1+2', straight: '→2', heavy: '←2', midjab: '↘1', hook: '4', k3low: '↓3', mj2: '2', r44: '4', r4low: '↓4', sk4: '4', k333: '3', cutkick: '↗4', lh4: '4',
      dfupper: '↘4', axe: '→4', moonkick: '←4', scoop: '↙4', midkick: '↘3 (CH)', crush: '→1+2', super: 'ink art',
    },
    movelist: [
      ['1', 'Jab', 'jab'], ['1, 2', 'One-two', 'onetwo'], ['2', 'Reverse punch', 'cross'],
      ['2, 4', 'Body roundhouse', 'hook'], ['2, 4, 4', 'Spinning back kick', 'upper'],
      ['→2', 'Lunge punch', 'straight'], ['←2', 'Whipping backfist · CH stagger', 'heavy'], ['↘1', 'Left upper', 'midjab'],
      ['1+2', 'Spin hook kick', 'palms'],
      ['3', 'Lead roundhouse', 'kick'], ['3, 3', 'Double roundhouse', 'double'], ['→3', 'Skipping side kick · wall splat', 'sidekick'],
      ['3, ↓3', 'Roundhouse, low cut (low)', 'k3low'], ['1, 2, ↓3', 'One-two, low cut (low)', 'k3low'],
      ['3, 3, 3', 'Triple roundhouse · knocks down', 'k333'], ['↘1, 2', 'Left upper, reverse punch', 'mj2'],
      ['4, 4', 'Head kick, body kick · knocks down', 'r44'], ['4, ↓4', 'Head kick, low cut (low) · into the stance', 'r4low'],
      ['↓3, 4', 'Low cut, head roundhouse (low-high) · knocks down', 'lh4'], ['3, ↓3, 4', 'Roundhouse, low cut, head kick (mid-low-high)', 'lh4'],
      ['1, 2, ↓3, 4', 'One-two, low cut, head kick (low-high)', 'lh4'],
      ['3 (hold →)', 'Lead roundhouse into the chamber stance', 'kick'], ['→3 (hold →)', 'Side kick into the chamber stance', 'sidekick'],
      ['↓3 (hold →)', 'Low cut into the chamber stance', 'lowkick'],
      ['→3, 4', 'Side kick, head roundhouse', 'sk4'], ['↘3, 4', 'Body kick, head roundhouse', 'sk4'],
      ['ws3, 4', 'Rising snap kick, head roundhouse', 'sk4'], ['→2, 4', 'Lunge punch, body roundhouse', 'st4'], ['←2, 3', 'Backfist, low roundhouse (low)', 'bk3'], ['↓1, 2', 'Crouch jab, uppercut', 'cpunch'],
      ['↗4', 'Cut kick · launcher', 'cutkick'],
      ['↘3', 'Body kick · CH launcher', 'midkick'],
      ['4', 'Head roundhouse · CH knockdown', 'round'], ['→4', 'Axe kick · bounds in the air', 'axe'],
      ['↘4', 'Rising front kick · launcher', 'dfupper'], ['←4', 'Spinning back kick · CH launcher', 'moonkick'],
      ['↓1', 'Crouch jab', 'cjab'], ['↓2', 'Crouch uppercut', 'cpunch'], ['↓3', 'Low cut kick', 'lowkick'],
      ['↓4', 'Spinning sweep', 'sweep'], ['↙4', 'Low hook · low launcher', 'scoop'],
      ['ws3', 'Rising snap kick', 'wskick'], ['ws4', 'Rising crescent · launcher', 'rising'],
      ['1+3', 'Hip toss (break 1)', 'throwL'], ['2+4', 'Hip toss (break 2)', 'throwR'],
      ['↓↘→4', 'Jumping kick', 'leap'], ['↓↙←4', 'Sliding kick', 'slide'],
      ['→1+2', 'Push kick · power crush', 'crush'], ['(down) 3/4', 'Wake-up snap kick', 'wakeup'],
      ['3+4', 'Ink art: cyclone kick', 'super'],
    ],
  },
  kr: {
    name: 'Karate', hanja: '空手', moves: KARATE, stance: KRN, crouch: KR_CROUCH,
    arcs: { hook: 1, lowkick: 1, scoop: 1, rising: 1, leap: 1, whirl2: 1, slide: 1, sweep: 1, heavy: 1 },
    block: R({ torso: -2, neck: 6, tw: -30, s1: 70, e1: 128, s2: 56, e2: 134 }),
    crouchBlock: R({ ...CROUCH, torso: -18, neck: 14, tw: -26, s1: 48, e1: 60, s2: 34, e2: 70 }),
    idle: (t) => { const b = Math.sin(t * 2.2); return { torso: KRN.torso - b * 1.5, s1: KRN.s1 + b * 2, k1: KRN.k1 - b * 3, k2: KRN.k2 - b * 3 }; },
    walk: (t) => { // a steady, heavy step
      const sn = Math.sin(t * 9), b = Math.abs(Math.sin(t * 9));
      return { torso: -4, h1: 22 + 8 * sn, k1: -22 - 12 * b, h2: -18 - 8 * sn, k2: -14 - 12 * b };
    },
    normals: {
      '1': 'jab', 'f+1': 'axe', 'df+1': 'midjab', 'd+1': 'cjab', 'ws+1': 'wskick',
      '2': 'cross', 'f+2': 'straight', 'b+2': 'heavy', 'df+2': 'dfupper', 'd+2': 'cpunch',
      '3': 'kick', 'f+3': 'sidekick', 'd+3': 'lowkick',
      '4': 'round', 'f+4': 'whirl', 'b+4': 'moonkick', 'df+4': 'midkick', 'd+4': 'sweep', 'db+4': 'scoop', 'ws+4': 'rising', 'uf+4': 'cutkick',
      '1+2': 'palms', 'f+1+2': 'crush', '1+3': 'throwL', '2+4': 'throwR',
    },
    specials: [
      { move: 'crane', btn: '2', cur: 3, seqs: [[[6, 2, 3], 0.4]] },
      { move: 'slide', btn: '4', cur: 3, seqs: [[[6, 2, 3], 0.4]] },
      { move: 'leap', btn: '4', cur: 6, seqs: [[[2, 3, 6], 0.4], [[2, 6], 0.25]] },
    ],
    // the crouch dash and the just-frame are read in the fighter (Fighter.crouchDash, Fighter.decide)
    cdash: true, jf: 'jf',
    combos: [
      { id: 'thunder', name: 'Thunderclap', steps: [
        { move: 'crane' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 9 },
      ] },
      { id: 'jf', name: 'Ink Lightning', steps: [
        { move: 'jf' },
        { move: 'midjab', apex: 1.2, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.35, carry: 0.25, dmg: 5 },
        { move: 'hook', apex: 1.95, carry: 0.3, dmg: 5 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'round', finish: true, dmg: 10 },
      ] },
      { id: 'rain', name: 'Storm Rain', steps: [
        { move: 'dfupper' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 8 },
      ] },
      { id: 'rise', name: 'Rising Storm', steps: [
        { move: 'ws2' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'palms', finish: true, dmg: 9 },
      ] },
      { id: 'moon', name: 'Thunder Moon', steps: [
        { move: 'moonkick' },
        { move: 'midjab', apex: 1.25, carry: 0.25, dmg: 5 },
        { move: 'kick', apex: 1.6, carry: 0.2, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'heavy', finish: true, dmg: 10 },
      ] },
      { id: 'root', name: 'Uprooted', steps: [
        { move: 'scoop' },
        { move: 'cross', apex: 1.5, carry: 0.25, dmg: 7 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'midjab', apex: 1.5, carry: 0.25, dmg: 5 },
        { move: 'palms', finish: true, dmg: 10 },
      ] },
      { id: 'bloom', name: 'Counter Bloom', steps: [
        { move: 'midkick' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'round', finish: true, dmg: 9 },
      ] },
    ],
    notation: {
      jab: '1', cross: '2', kick: '3', round: '4', palms: '1+2', straight: '→2', heavy: '←2', midjab: '↘1', hook: '1',
      dfupper: '↘2', axe: '→1', crane: '→N↓↘2', jf: '→N↓↘2 (JF)', moonkick: '←4', scoop: '↙4', midkick: '↘4 (CH)', crush: '→1+2', super: 'ink art',
      ws2: 'ws1,2', cutkick: '↗4',
    },
    movelist: [
      ['1, 1, 2', 'Jab, jab, body blow · CH knockdown', 'k112'], ['1, 2', 'One-two', 'onetwo'], ['1, 2, 4', 'One-two, head kick', 'sk4'],
      ['1, 2, ↓3', 'One-two, low cut (low)', 'k3low'], ['2, 1, 2', 'Reverse punch, elbow, rising palm', 'upper'],
      ['↘1, 2', 'Left upper, reverse punch', 'mj2'], ['↘1, 4', 'Left upper, body kick · knocks down', 'mj4'],
      ['3, 4', 'Front kick, head kick · knocks down', 'k34'], ['4, 4', 'Head kick, body kick · knocks down', 'r44'], ['4, ↓4', 'Head kick, low cut (low)', 'r4low'],
      ['→4, 4, 4', 'Whirlwind: high, low, high · knocks down', 'whirl3'], ['→2, 4', 'Lunge punch, body roundhouse', 'st4'], ['→3, 4', 'Side kick, head roundhouse', 'sk4'],
      ['ws1, 2', 'Rising punch, uppercut · launches on hit', 'ws2'], ['↓1, 2', 'Crouch jab, uppercut', 'cpunch'],
      ['→N↓↘', 'Crouch dash · again and again: wave dash', 'cdash'], ['→N↓↘2', 'Thunder uppercut · launcher', 'crane'], ['→N↓↘2 (just frame)', 'Ink lightning · +5, launcher', 'jf'],
      ['→N↓↘4', 'Hell sweep (low) · knocks down', 'slide'], ['→N↓↘1', 'Crouch dash, driving punch · CH knockdown', 'cd1'],
      ['↗4', 'Cut kick · launcher', 'cutkick'],
      ['→1', 'Hammer fist · bounds in the air', 'axe'], ['→2', 'Lunge punch', 'straight'], ['←2', 'Stone palm · CH stagger', 'heavy'],
      ['↘2', 'Uppercut · launcher', 'dfupper'], ['1+2', 'Double thrust', 'palms'], ['→3', 'Side kick · wall splat', 'sidekick'],
      ['↘4', 'Body kick · CH launcher', 'midkick'], ['←4', 'Spinning back kick · CH launcher', 'moonkick'],
      ['↓1', 'Crouch jab', 'cjab'], ['↓2', 'Crouch uppercut', 'cpunch'], ['↓3', 'Low cut kick', 'lowkick'],
      ['↓4', 'Spinning sweep', 'sweep'], ['↙4', 'Low hook · low launcher', 'scoop'],
      ['ws1', 'Rising punch', 'wskick'], ['ws4', 'Rising crescent · launcher', 'rising'],
      ['1+3', 'Hip toss (break 1)', 'throwL'], ['2+4', 'Hip toss (break 2)', 'throwR'], ['↓↘→4', 'Flying spin kick', 'leap'],
      ['→1+2', 'Push kick · power crush', 'crush'], ['(down) 3/4', 'Wake-up snap kick', 'wakeup'],
      ['3+4', 'Ink art: storm kick', 'super'],
    ],
  },
  mt: {
    name: 'Muay Thai', hanja: '泰拳', moves: MUAY_THAI, stance: MTN, crouch: MT_CROUCH,
    arcs: { hook: 1, heavy: 1, mj2: 1, kick: 1, lowkick: 1, sweep: 1, scoop: 1, slide: 1 },
    block: MT({ torso: 0, neck: 6, tw: -20, s1: 74, e1: 130, s2: 62, e2: 136 }), // the long guard
    crouchBlock: MT({ ...CROUCH, torso: -16, neck: 12, tw: -20, s1: 52, e1: 70, s2: 40, e2: 76 }),
    idle: (t) => { const b = Math.sin(t * 2.6); return { torso: MTN.torso - b * 1.2, s1: MTN.s1 + b * 2, k1: MTN.k1 - b * 4, k2: MTN.k2 - b * 4 }; },
    walk: (t) => { // a flat-footed march, the guard kept high
      const sn = Math.sin(t * 9), b = Math.abs(Math.sin(t * 9));
      return { torso: -2, h1: 20 + 8 * sn, k1: -20 - 12 * b, h2: -16 - 8 * sn, k2: -14 - 12 * b };
    },
    normals: {
      '1': 'jab', 'f+1': 'axe', 'df+1': 'midjab', 'd+1': 'cjab', 'ws+1': 'wskick',
      '2': 'cross', 'f+2': 'straight', 'b+2': 'heavy', 'df+2': 'dfupper', 'd+2': 'cpunch', 'ws+2': 'rising',
      '3': 'kick', 'f+3': 'sidekick', 'df+3': 'midkick', 'd+3': 'lowkick',
      '4': 'round', 'f+4': 'teep', 'b+4': 'moonkick', 'd+4': 'sweep', 'db+4': 'scoop', 'uf+4': 'cutkick',
      '1+2': 'palms', 'f+1+2': 'crush', '1+3': 'throwL', '2+4': 'throwR',
    },
    specials: [
      { move: 'leap', btn: '3', cur: 6, seqs: [[[2, 3, 6], 0.4], [[2, 6], 0.25]] },
    ],
    combos: [
      { id: 'rain', name: 'Eight Limbs', steps: [
        { move: 'dfupper' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 9 },
      ] },
      { id: 'knee', name: 'Knee Rain', steps: [
        { move: 'midkick' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'round', finish: true, dmg: 10 },
      ] },
      { id: 'hop', name: 'Flying Knee', steps: [
        { move: 'cutkick' },
        { move: 'jab', apex: 1.15, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'straight', finish: true, dmg: 9 },
      ] },
      { id: 'moon', name: 'Turning Elbow', steps: [
        { move: 'moonkick' },
        { move: 'midjab', apex: 1.25, carry: 0.25, dmg: 5 },
        { move: 'cross', apex: 1.8, carry: 0.3, dmg: 6 },
        { move: 'axe', carry: 0.2, dmg: 8 },
        { move: 'heavy', finish: true, dmg: 10 },
      ] },
      { id: 'root', name: 'Uprooted', steps: [
        { move: 'scoop' },
        { move: 'cross', apex: 1.5, carry: 0.25, dmg: 7 },
        { move: 'axe', carry: 0.2, dmg: 9 },
        { move: 'midjab', apex: 1.5, carry: 0.25, dmg: 5 },
        { move: 'palms', finish: true, dmg: 10 },
      ] },
    ],
    notation: {
      jab: '1', cross: '2', kick: '3', round: '4', palms: '1+2', straight: '→2', heavy: '←2', midjab: '↘1', hook: '1', upper: '2',
      onetwo: '2', k34: '4', mj2: '2', dfupper: '↘2', axe: '→1', teep: '→4', moonkick: '←4', scoop: '↙4', midkick: '↘3 (CH)', cutkick: '↗4',
      crush: '→1+2', super: 'ink art',
    },
    movelist: [
      ['1', 'Jab', 'jab'], ['1, 2', 'Jab, cross', 'onetwo'], ['1, 2, 4', 'Jab, cross, body kick · knocks down', 'k34'],
      ['2', 'Cross', 'cross'], ['2, 1', 'Cross, lead hook', 'hook'], ['2, 1, 2', 'Cross, hook, uppercut · knocks down', 'upper'],
      ['↘1', 'Body jab', 'midjab'], ['↘1, 2', 'Body jab, liver hook', 'mj2'],
      ['→1', 'Jumping elbow · bounds in the air', 'axe'], ['→4', 'Teep (push kick) · wall splat', 'teep'], ['→2', 'Stepping cross', 'straight'], ['←2', 'Overhand · CH stagger', 'heavy'],
      ['↘2', 'Uppercut · launcher', 'dfupper'], ['1+2', 'Punch, elbow', 'palms'],
      ['3', 'Lead roundhouse', 'kick'], ['3, 4', 'Lead roundhouse, body kick · knocks down', 'k34'],
      ['4', 'Body kick · CH knockdown', 'round'], ['→3', 'Stepping knee · wall splat', 'sidekick'],
      ['↘3', 'Straight knee · CH launcher', 'midkick'], ['←4', 'Spinning back kick · CH launcher', 'moonkick'], ['↗4', 'Jumping knee · launcher', 'cutkick'],
      ['↓1', 'Crouch jab', 'cjab'], ['↓2', 'Crouch body hook', 'cpunch'], ['↓3', 'Low kick', 'lowkick'],
      ['↓4', 'Rear low kick (low, slow) · knocks down', 'sweep'], ['↙4', 'Foot sweep · low launcher', 'scoop'],
      ['ws1', 'Rising uppercut', 'wskick'], ['ws2', 'Rising rear uppercut · launcher', 'rising'],
      ['1+3', 'Clinch trip (break 1)', 'throwL'], ['2+4', 'Clinch slam (break 2)', 'throwR'],
      ['↓↘→3', 'Flying knee', 'leap'],
      ['→1+2', 'Driving knee · power crush', 'crush'], ['(down) 3/4', 'Wake-up kick', 'wakeup'],
      ['3+4', 'Ink art: clinch knees', 'super'],
    ],
  },
};

// Build the shared tables: every move id is `${style}_${role}`.
export const STYLES = {};
export const COMBOS = [];
export const NOTATION = {};
// Crush properties (Tekken 7), in frames of the move: hcrush = highs pass over it (it is still low,
// rising out of a crouch), lcrush = lows pass under it (the feet leave the floor).
// Crouching moves need no entry: a held crouch already ducks highs.
const CRUSH = {
  wskick: { hcrush: [1, 6] }, rising: { hcrush: [1, 8] },
  cutkick: { lcrush: [5, 19] },
  cdash: { hcrush: [1, 22] },
};
const plusName = (n, plus) => !plus ? n : /knocks? down/.test(n) ? n.replace(/knocks? down/, `+${plus} on hit, CH knocks down`) : `${n} · +${plus} on hit, CH knocks down`;
const crushTag = (m) => (m.hcrush ? ' · high crush' : '') + (m.lcrush ? ' · low crush' : '') + (m.tailspin ? ' · tailspin on a floating body' : '');
// Balance pass, by role in every style.
// - Jab strings stay fast, but once blocked the defender gets the turn back (-4 .. -6), the third hit
//   is punishable by a jab, and the follow-ups no longer chase a backdash as far.
// - Long-reach pokes pay for their range: slower start-up and more block disadvantage, and a longer
//   whiff recovery (rec: extra recovery frames, the block advantage is kept as written).
const BAL = {
  jab: { hit: 5 }, jab2: { block: -3, hit: 5, lunge: 0.7 },
  chain2: { block: -4, lunge: 0.7 }, chain3: { block: -6, lunge: 0.7 }, onetwo: { block: -5, lunge: 0.7 },
  cross: { block: -2 }, hook: { block: -10 },
  straight: { block: -12, rec: 4, push: 1.0 }, // stays the i12 punisher, but punished in turn when blocked
  sidekick: { start: 16, block: -9, rec: 3 }, teep: { start: 16, block: -9, rec: 3 },
  heavy: { block: -1 },
  // Input tiers. One button: quick, safe, modest. The 4 kick drops to 10 damage, and outside Muay
  // Thai (whose 4 is the body kick) it goes to the head, so ducking it is an answer.
  round: { dmg: 10, highUnlessMt: true },
  // direction + button: situational. Counter-hit launchers are slower and punishable; the back-4
  // launcher only launches on a counter hit now (a plain hit knocks back).
  midkick: { start: 15, block: -11 },
  moonkick: { hit: 4, ch: 'launch', noHitRec: true, chLift: 6.6 },
  palms: { ch: 'stagger', staggerF: 16 },
};
function balance(mv, styleId) {
  const b = BAL[mv.role];
  if (!b || !mv.f) return;
  const f = [...mv.f];
  if (b.start) f[0] = Math.max(f[0], b.start);
  if (b.rec) f[2] += b.rec;
  if (b.block !== undefined) f[3] = Math.min(f[3], b.block);
  if (b.hit !== undefined) f[4] = b.hit;
  if (b.ch !== undefined) f[5] = b.ch;
  mv.f = f;
  if (b.ch === 'launch') mv.chLift = b.chLift || mv.chLift || mv.lift || 5.8;
  if (b.ch === 'launch') mv.lift = undefined;
  if (b.staggerF) mv.staggerF = b.staggerF;
  if (b.noHitRec) mv.hitRec = undefined; // a quicker recovery on hit was for the launch
  if (b.dmg) mv.dmg = b.dmg;
  if (b.highUnlessMt && styleId !== 'mt') mv.height = 'high';
  if (b.lunge && mv.lunge) mv.lunge = mv.lunge.map(([t, v, d]) => [t, v * b.lunge, d]);
  if (b.push) mv.push = b.push;
}
// Command moves (motion inputs) are the hardest to enter, so they pay the most: a quarter more
// damage, and they are safer when blocked (mids -10 at worst, lows -13).
function commandBonus(mv) {
  if (!mv.f) return;
  const f = [...mv.f];
  f[3] = Math.max(f[3], mv.height === 'low' ? -13 : -10);
  mv.f = f; mv.dmg = Math.round(mv.dmg * 1.25);
}
// Issen (karate) is high risk, high return: everything hits a fifth harder and a counter hit
// harder still, but the big blows (12+ damage, knockdowns, launchers) are 4 frames
// worse on block, down to -19: blocked, they get launched. Quick pokes, lows and the just-frame are spared.
const RISKY = { kr: { dmg: 1.2, ch: 1.4, block: -4, floor: -19, route: 1.15 } };
function riskReward(mv, styleId) {
  const R = RISKY[styleId];
  if (!R || !mv.f || !mv.dmg || mv.isSuper) return;
  const f = [...mv.f], big = mv.dmg >= 12 || f[4] === 'down' || f[4] === 'launch' || mv.lift || mv.chLift;
  mv.dmg = Math.round(mv.dmg * R.dmg); mv.chMul = R.ch;
  if (big && !mv.jf && mv.f[3] > R.floor) f[3] = Math.max(R.floor, Math.min(f[3], f[3] + R.block));
  mv.f = f;
}
// A string played to its end leaves you at a disadvantage: its last hit is -6 or worse on block.
const STRING_END = -6;
// ↙3 low poke, for every style: a quick low that only chips. No knockdown, a little plus on hit,
// -10 on block (only a crouch jab punishes it). It reuses the style's own kick, aimed at the shin.
// ↓4 sweep, for every style: a low that does not knock down (the hell sweep and the stance lows still
// do). Slow and punished on block (-15), slightly minus on hit, so it is a chip, not a win.
for (const d of Object.values(DEFS)) {
  const s = d.moves.sweep;
  if (!s) continue;
  s.f = [s.f[0], s.f[1], s.f[2], -15, -2];
  s.dmg = 10;
  const e = d.movelist.find((x) => x[2] === 'sweep');
  if (e) e[1] = e[1].replace(/ · knocks down/, '');
}
const POKE_FROM = { wc: 'kick', tk: 'sidekick', kr: 'kick', mt: 'teep' };
for (const [id, d] of Object.entries(DEFS)) {
  const pb = d.moves[POKE_FROM[id]];
  d.moves.lowpoke = {
    keys: pb.keys, active: pb.active, total: pb.total, hitbox: pb.hitbox, lead: pb.lead,
    f: [15, 2, 19, -10, +3, +6], dmg: 7, push: 0.8, height: 'low', reach: 1.45, track: false,
    lunge: [[pb.active[0] * 0.5, 1.6, 0.1]],
  };
  d.normals['db+3'] = 'lowpoke';
  d.notation.lowpoke = '↙3';
  const at = d.movelist.findIndex((e) => e[2] === 'lowkick');
  d.movelist.splice(at + 1, 0, ['↙3', 'Low poke (low) · no knockdown', 'lowpoke']);
}

// ================================================================ dash, sidewalk and stance moves
// The same frame data in every style; each style brings its own look and names.
//   dash+2 (during a forward dash): keeps the turn (+3 on block), but it is linear: a sidestep beats it.
//   dash+4: a lunging launcher, -16 on block (a gamble).
//   SS+1 (out of a sidestep or sidewalk): a homing mid; a counter hit staggers.
//   SS+4: a mid that knocks down and splats on a screen, -12.
//   →3+4: the stance. It cannot guard and a hit there is a counter hit; it ends after a moment, or at
//         once with back (to guard) or down (to crouch). dash+2 also flows into it.
//   ST+1: a quick high, +4 on block (duck it).  ST+2: a slow mid that bounds an airborne body and
//   launches on a counter hit, -14.  ST+4: a slow low that knocks down, -18.
const EXTRA = {
  dash2: { f: [14, 2, 18, +3, +7], dmg: 11, height: 'mid', reach: 1.25, push: 1.2, lunge: [[0.03, 4.2, 0.12]], toStance: true },
  dash4: { f: [18, 3, 26, -16, 'launch'], dmg: 13, height: 'mid', reach: 1.35, push: 1.4, lunge: [[0.03, 3.6, 0.14]] },
  ss1: { f: [13, 2, 19, -7, +4, 'stagger'], staggerF: 16, dmg: 9, height: 'mid', reach: 1.2, push: 1.0, track: true },
  ss4: { f: [16, 3, 24, -12, 'down'], dmg: 13, height: 'mid', reach: 1.45, push: 2.4, splat: true },
  stc1: { f: [12, 2, 15, +4, +8], dmg: 8, height: 'high', reach: 1.15, push: 0.8, lunge: [[0.02, 1.8, 0.06]] },
  stc2: { f: [18, 3, 26, -14, +5, 'launch'], chLift: 5.8, dmg: 14, height: 'mid', reach: 1.2, push: 1.4, bound: true, lunge: [[0.03, 2.4, 0.1]] },
  stc4: { f: [20, 3, 30, -18, 'down'], dmg: 13, height: 'low', reach: 1.45, push: 0.4, lunge: [[0.03, 2.2, 0.1]] },
};
// the move each new one borrows its keyframes and hitbox from, until it has a clip of its own
// (per style, so the striking limb matches the clip it gets: punch, palm, elbow, knee or kick)
const EXTRA_FROM = {
  wc: { dash2: 'straight', dash4: 'dfupper', ss1: 'palms', ss4: 'sidekick', stc1: 'jab', stc2: 'palms', stc4: 'lowpoke' },
  tk: { dash2: 'sidekick', dash4: 'kick', ss1: 'round', ss4: 'moonkick', stc1: 'kick', stc2: 'axe', stc4: 'lowpoke' },
  kr: { dash2: 'straight', dash4: 'midkick', ss1: 'hook', ss4: 'round', stc1: 'jab', stc2: 'axe', stc4: 'sweep' },
  mt: { dash2: 'straight', dash4: 'midkick', ss1: 'palms', ss4: 'kick', stc1: 'jab', stc2: 'axe', stc4: 'sweep' },
};
const EXTRA_INPUT = { dash2: ['dash+2', 'dash 2'], dash4: ['dash+4', 'dash 4'], ss1: ['ss+1', 'SS1'], ss4: ['ss+4', 'SS4'], stc1: ['st+1', 'ST1'], stc2: ['st+2', 'ST2'], stc4: ['st+4', 'ST4'] };
const EXTRA_NAMES = {
  wc: { stance: 'Bridge stance (橋手)', dash2: 'Arrow fist · +3, flows into the stance', dash4: 'Rushing rising palm · launcher', ss1: 'Slapping palm · homing, CH stagger', ss4: 'Side heel stamp · knocks down, wall splat',
    stc1: 'Thrusting fingers (high, +4)', stc2: 'Sinking double palm · bounds, CH launch', stc4: 'Low shin stamp (low) · knocks down' },
  tk: { stance: 'Chamber stance (knee raised)', dash2: 'Skip side kick · +3, flows into the stance', dash4: 'Jumping front kick · launcher', ss1: 'Crescent kick · homing, CH stagger', ss4: 'Spinning hook kick · knocks down, wall splat',
    stc1: 'Snap kick to the face (high, +4) · back to the stance', stc2: 'Chambered axe drop · bounds, CH launch', stc4: 'Chamber low kick (low) · knocks down' },
  kr: { stance: 'Back stance (kokutsu)', dash2: 'Gliding punch · +3, flows into the stance', dash4: 'Rising knee · launcher', ss1: 'Round elbow · homing, CH stagger', ss4: 'Hook kick · knocks down, wall splat',
    stc1: 'Back fist (high, +4)', stc2: 'Hammer fist drop · bounds, CH launch', stc4: 'Low reaping kick (low) · knocks down' },
  mt: { stance: 'Switch stance', dash2: 'Superman punch · +3, flows into the stance', dash4: 'Running knee · launcher', ss1: 'Spinning elbow · homing, CH stagger', ss4: 'Switch kick · knocks down, wall splat',
    stc1: 'Lead elbow (high, +4)', stc2: 'Spear elbow · bounds, CH launch', stc4: 'Low cutting kick (low) · knocks down' },
};
for (const [id, d] of Object.entries(DEFS)) {
  for (const [role, x] of Object.entries(EXTRA)) {
    const b = d.moves[EXTRA_FROM[id][role]];
    d.moves[role] = { keys: b.keys, active: b.active, total: b.total, hitbox: b.hitbox, lead: b.lead, ...x };
    d.normals[EXTRA_INPUT[role][0]] = role;
    d.notation[role] = EXTRA_INPUT[role][1];
  }
  // tailspin (뺑글이): the roundhouse and the sidestep swipe, sideways strikes, spin a floating body
  for (const r of ['round', 'ss1']) d.moves[r].tailspin = true;
  d.normals['f+3+4'] = 'stance';
  d.notation.stance = '→3+4';
  const N = EXTRA_NAMES[id];
  d.movelist.push(['→3+4', N.stance, 'stance'],
    ...Object.keys(EXTRA).map((role) => [EXTRA_INPUT[role][1], N[role], role]));
}
// Every stance: a high, a mid and a low out of it, plus the slow sweeping low.
//   ST1 high i12 (+4 on block)  ST2 mid i15 (-6)  ST3 low i14 (-8)  ST4 low i20, knocks down
// A hit with ST1, ST2 or ST3 puts the fighter straight back in the stance at +9 (+7 once squeezed), and from a stance
// entered on a hit the next move comes out at once: the next ST1/ST2/ST3 lands before anything the
// opponent presses (their i10 would arrive at 19 frames, the stance moves at 12 to 15), so they have to
// guard and guess, high, mid or low: the mix-up (이지). ST1 also returns to the stance on block; ST2 and
// ST3 only on a hit.
const STANCE_NAMES = {
  wc: ['Thrusting fingers (high, +4) · hit: mix-up', 'Sinking double palm (mid, -6) · bounds, CH launch · hit: mix-up', 'Bridge low stamp (low, -8) · hit: mix-up', 'Low shin stamp (low, i20) · knocks down'],
  tk: ['Snap kick to the face (high, +4) · hit: mix-up', 'Chambered axe drop (mid, -6) · bounds, CH launch · hit: mix-up', 'Chamber low flick (low, -8) · hit: mix-up', 'Chamber sweep kick (low, i20) · knocks down'],
  kr: ['Back fist (high, +4) · hit: mix-up', 'Hammer fist drop (mid, -6) · bounds, CH launch · hit: mix-up', 'Back-stance low kick (low, -8) · hit: mix-up', 'Low reaping kick (low, i20) · knocks down'],
  mt: ['Lead elbow (high, +4) · hit: mix-up', 'Spear elbow (mid, -6) · bounds, CH launch · hit: mix-up', 'Switch low kick (low, -8) · hit: mix-up', 'Low cutting kick (low, i20) · knocks down'],
};
for (const [id, d] of Object.entries(DEFS)) {
  const lk = d.moves.lowkick;
  Object.assign(d.moves.stc1, { f: [12, 2, 15, +4, +9], toStance: true, mixup: true });
  Object.assign(d.moves.stc2, { f: [15, 3, 20, -6, +9, 'launch'], toStance: 'hit', dmg: 11, mixup: true });
  d.moves.stc3 = { keys: lk.keys, active: lk.active, total: lk.total, hitbox: lk.hitbox, lead: lk.lead, f: [14, 2, 17, -8, +9], dmg: 7, height: 'low', reach: 1.3, push: 0.6, lunge: [[0.03, 1.8, 0.08]], toStance: 'hit', mixup: true };
  d.normals['st+3'] = 'stc3';
  d.notation.stc3 = 'ST3';
  const N = STANCE_NAMES[id];
  const name = (role, n) => { const e = d.movelist.find((x) => x[2] === role); if (e) e[1] = n; };
  name('stc1', N[0]); name('stc2', N[1]); name('stc4', N[3]);
  const at = d.movelist.findIndex((e) => e[2] === 'stc2');
  d.movelist.splice(at + 1, 0, ['ST3', N[2], 'stc3']);
}
// Plus on hit (이득): these used to knock down. A plain hit now leaves the opponent standing and
// staggering while the attacker recovers first by this many frames, so the next exchange is a guess:
// (all squeezed under MAX_ADV = 9, so no jab is ever guaranteed): a quick mid or a low is on the way, and the
// defender has to choose between guarding (high, or low), ducking, stepping aside or backing off.
// A counter hit still knocks down.
const PLUS_HIT = {
  wc: { chain4: 8, upper: 10, axe: 12, ax2: 8 },
  tk: { upper: 10, double: 8, axe: 12, r44: 9, k333: 8 },
  kr: { upper: 10, axe: 12, r44: 9, mj4: 8, k34: 9 },
  mt: { upper: 10, axe: 12, k34: 9 },
};
// Rage arts: each fighter's own, once a round in rage (see cine.js for their cinema). They start from
// the ink art's frame but move, reach and land differently:
//   Wanderer: 千筆 a long, low rush ending in both fists, carrying the body far across the floor
//   Pamuk:    天墜 a leaping spin kick that comes down on the head and slams the body into the floor
//   Issen:    一閃 a flying kick that crosses the ring in a blink and blasts the body high into the air
//   Raksa:    鬼膝 a flying knee from close, popping the body up where it stands (a short juggle)
const RAGE = {
  wc: { hitbox: 'hand2', active: [0.3, 0.46], total: 1.05, lunge: [[0.14, 17, 0.2]], reach: 4.6, stopAt: 0.75, dmg: 26, push: 5.5, track: true, height: 'mid' },
  tk: { hitbox: 'foot2', active: [0.4, 0.56], total: 1.15, lunge: [[0.16, 9, 0.26]], reach: 3.4, stopAt: 0.95, dmg: 28, push: 1.2, height: 'mid', track: true, aimY: 1.5 },
  kr: { hitbox: 'foot2', active: [0.22, 0.36], total: 0.95, lunge: [[0.08, 20, 0.15]], reach: 4.8, stopAt: 1.0, dmg: 25, onHit: 'launch', lift: 8.5, carry: 0.4, height: 'mid', track: true },
  mt: { hitbox: 'foot2', active: [0.24, 0.36], total: 0.9, lunge: [[0.1, 11, 0.16]], reach: 2.8, stopAt: 0.7, dmg: 30, onHit: 'launch', lift: 3.6, carry: 0.15, height: 'high', track: true },
};
const RAGE_NAME = { wc: 'thousand brushstrokes', tk: 'fall of heaven', kr: 'the last flash', mt: 'demon knee' };
for (const [id, d] of Object.entries(DEFS)) {
  d.moves.rage = { ...d.moves.super, ...RAGE[id], rageArt: true };
  d.notation.rage = 'rage art';
  const at = d.movelist.findIndex((e) => e[2] === 'super');
  d.movelist.splice(at + 1, 0, ['3+4 (in rage)', `Rage art: ${RAGE_NAME[id]} · armored`, 'rage']);
}

// the stance itself: not an attack, entering it is a state (fighter.enterStance)
const STANCE_MOVE = { stance: true, f: null, hitbox: 'none', height: 'mid', dmg: 0 };

for (const [id, d] of Object.entries(DEFS)) {
  const pre = (role) => `${id}_${role}`;
  MOVES[pre('stance')] = { ...STANCE_MOVE, name: pre('stance'), role: 'stance', style: id };
  // the last hits of strings: moves some chain leads to, with no chain of their own
  const enders = new Set();
  for (const m of Object.values(d.moves)) for (const v of Object.values(m.chain || {})) if (!d.moves[v]?.chain) enders.add(v);
  const commands = new Set(d.specials.map((s) => s.move));
  for (const [role, m] of Object.entries(d.moves)) {
    const mv = { ...m, role, style: id, ...CRUSH[role] };
    // Which side the blow comes from, in the attacker's own frame: -1 = its left, +1 = its right.
    // Limb 1 (left hand, left foot) is the lead side, limb 2 (right hand / palm, right foot) the rear.
    mv.limb = { hand: -1, foot1: -1, hand2: 1, palm: 1, foot2: 1 }[m.hitbox] ?? 0;
    mv.arc = m.track ? 'homing' : d.arcs[role] ? 'arc' : 'line';
    mv.from = mv.arc === 'arc' ? mv.limb * d.arcs[role] : mv.limb;
    if (mv.chain) mv.chain = Object.fromEntries(Object.entries(mv.chain).map(([k, v]) => [k, pre(v)]));
    if (mv.base) mv.base = pre(mv.base);
    balance(mv, id);
    const plus = PLUS_HIT[id][role];
    if (plus && mv.f) { mv.f = [mv.f[0], mv.f[1], mv.f[2], mv.f[3], plus, 'down']; mv.plusHit = true; }
    if (commands.has(role) && role !== 'super') commandBonus(mv);
    riskReward(mv, id);
    if (enders.has(role) && mv.f && mv.f[3] > STRING_END) mv.f = [mv.f[0], mv.f[1], mv.f[2], STRING_END, ...mv.f.slice(4)];
    normalize(pre(role), mv);
    MOVES[pre(role)] = mv;
  }
  const combos = d.combos.map((r) => ({ ...r, id: pre(r.id), style: id, steps: r.steps.map((s) => ({ ...s, move: pre(s.move), dmg: s.dmg && Math.round(s.dmg * (RISKY[id]?.route ?? 1)) })) }));
  COMBOS.push(...combos);
  for (const [role, n] of Object.entries(d.notation)) NOTATION[pre(role)] = n;
  STYLES[id] = {
    id, name: d.name, hanja: d.hanja, stance: d.stance, crouch: d.crouch, block: d.block, crouchBlock: d.crouchBlock,
    idle: d.idle, walk: d.walk, combos, chamber: d.chamber,
    cdash: d.cdash ? pre('cdash') : null, jf: d.jf ? pre(d.jf) : null,
    mv: pre, // role -> move id
    normals: Object.fromEntries(Object.entries(d.normals).map(([k, v]) => [k, pre(v)])),
    specials: d.specials.map((s) => ({ ...s, move: pre(s.move) })),
    specialSet: new Set(d.specials.map((s) => pre(s.move))),
    super: pre('super'), rage: pre('rage'),
    movelist: d.movelist.map(([inp, name, role]) => [inp, plusName(name, PLUS_HIT[id][role] && MOVES[pre(role)].onHit) + crushTag(MOVES[pre(role)] || {}), pre(role)]),
  };
}
