import { wallDist } from './arena.js';
import { SPLAT_RANGE } from './fighter.js';
import { MOVES, PUNISHERS } from './moves.js';
// the strongest punisher that is fast enough for a blocked move at -adv (the punish standard)
export function punisherFor(style, adv, crouching) {
  let best = null;
  for (const r of PUNISHERS[crouching ? 'crouch' : 'stand']) if (MOVES[style.mv(r)].startF <= adv) best = style.mv(r);
  return best;
}
export const blankInput = () => ({
  left: false, right: false, up: false, down: false,
  b: [false, false, false, false], ssIn: false, ssOut: false, special: false, cmd: null,
});

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => {
  let sum = 0; for (const [, w] of list) sum += w;
  let r = Math.random() * sum;
  for (const [v, w] of list) { if ((r -= w) <= 0) return v; }
  return list[0][0];
};

// react: seconds before acting on what it sees
// guard: chance to guard correctly against a seen attack; step: chance to sidestep a linear one instead
// parry: (no parries any more) folded into the chance to guard; aggr: how often it attacks; chain: chance to continue strings
// crush: chance to answer a high or mid with a power crush; tech: chance to break a fall
const LEVELS = [
  { react: 0.3, guard: 0.4, step: 0.1, parry: 0.04, aggr: 0.35, chain: 0.4, throwR: 0.2, track: 0.3, punish: 0.3, brk: 0.2, crush: 0.04, tech: 0.2 },
  { react: 0.22, guard: 0.55, step: 0.2, parry: 0.1, aggr: 0.5, chain: 0.6, throwR: 0.35, track: 0.55, punish: 0.6, brk: 0.35, crush: 0.08, tech: 0.45 },
  { react: 0.16, guard: 0.65, step: 0.3, parry: 0.18, aggr: 0.6, chain: 0.8, throwR: 0.5, track: 0.75, punish: 0.85, brk: 0.5, crush: 0.12, tech: 0.7 },
];

export class CPU {
  constructor(level = 1) {
    this.cfg = LEVELS[level];
    this.t = 0; this.seen = -1; this.def = null; this.defUntil = 0; this.respAt = 0;
    this.plan = 'wait'; this.planT = 0; this.chainedFor = -1;
  }

  // Pools below use role names (jab, dfupper...); mv() turns them into this fighter's own moves.
  think(dt, me, foe) {
    this.t += dt;
    const c = this.cfg, inp = blankInput();
    const mv = me.style.mv;
    const pickMv = (list) => mv(pick(list));
    const dx = foe.x - me.x, dz = foe.z - me.z, dist = Math.hypot(dx, dz);
    const fwdKey = me.facingSign > 0 ? 'right' : 'left', backKey = me.facingSign > 0 ? 'left' : 'right';
    // a queued double tap (dash / backdash): one direction press per frame, with a gap between
    if (this.taps?.length) {
      const k = this.taps.shift();
      if (k && me.canAct()) inp[k === 'f' ? fwdKey : backKey] = true;
      if (!me.canAct() && me.state !== 'dash' && me.state !== 'backdash') this.taps.length = 0;
      return inp;
    }

    // ---- held in a throw: guess the break
    if (me.state === 'grabbed') {
      if (this.grabFor !== me.grabBy.moveId) { this.grabFor = me.grabBy.moveId; this.brkAt = Math.random() < c.brk ? rand(0.12, 0.3) : 9; }
      if (me.stateT >= this.brkAt) { const right = Math.random() < 0.8 ? me.grabKey === '2' : me.grabKey !== '2'; inp.b[right ? 1 : 0] = true; this.brkAt = 9; }
      return inp;
    }
    // ---- breaking a fall: press a button just before the floor (once per fall)
    if (me.state === 'fall' || me.state === 'juggle') {
      if (!this.techTried && me.vy < 0 && me.y < 0.5) {
        this.techTried = true;
        if (Math.random() < c.tech) { inp.b[0] = true; inp.up = Math.random() < 0.5; }
      }
      return inp;
    }
    this.techTried = false;
    // ---- on the floor: stay down, spring up into a kick, or roll aside (decided once)
    if (me.state === 'down') {
      if (!this.wakeDone && me.stateT > 0.22) {
        this.wakeDone = true;
        const r = Math.random();
        if (r < 0.3 && dist < 1.8) inp.cmd = mv('wakeup');
        else if (r < 0.6) { if (Math.random() < 0.5) inp.ssIn = true; else inp.ssOut = true; }
      }
      return inp;
    }
    this.wakeDone = false;
    // ---- frame advantage: remember a blocked move that is punishable
    if (me.state === 'blockstun' && foe.state === 'attack' && foe.move.onBlock !== undefined && foe.moveId !== this.punFor) {
      this.punFor = foe.moveId;
      this.punish = foe.move.onBlock <= -10 && Math.random() < c.punish ? foe.move.onBlock : null;
    }

    // ---- notice threats
    if (foe.state === 'attack' && foe.moveId !== this.seen) {
      this.seen = foe.moveId;
      const m = foe.move;
      this.def = null;
      if (m.hitbox === 'throw') { /* throws cannot be guarded; they are broken once grabbed */ }
      else if (dist < (m.reach || 2) + 1.0) {
        const r = Math.random();
        if (m.height !== 'low' && !m.isSuper && r > 1 - c.crush) this.def = 'crush';
        else if (m.height === 'low' && m.startF >= 16 && r > 1 - c.crush * 2) this.def = 'hop'; // a slow low: jump it
        else if (m.startF >= 15 && dist > 1.0 && r < c.step * 0.5) this.def = 'backdash'; // back out of a slow one
        else if (!m.track && r < c.step) this.def = 'step';
        else if (r < c.step + c.guard + c.parry) this.def = m.height === 'low' ? 'guardLow' : m.height === 'high' && Math.random() < 0.35 ? 'duck' : 'guard';
        this.respAt = this.t + c.react * rand(0.7, 1.3);
        this.defMove = m;
      }
    }
    if (foe.state !== 'attack') this.def = null;

    // ---- in the stance: after a beat, a guess. A crouching guard gets the high or the mid; a
    // standing one gets a low. Taekwondo lives here: its quick moves bring it straight back
    if (me.state === 'stance') {
      if (this.stanceFor !== me.stanceN) { this.stanceFor = me.stanceN; this.stanceAt = me.stanceQuick ? 0 : rand(0.1, 0.35) * (me.style.id === 'tk' ? 0.7 : 1); } // off a hit: straight into the mix-up
      if (me.stateT >= this.stanceAt && dist < 1.8) {
        const tk = me.style.id === 'tk', low = foe.crouching || foe.state === 'crouch';
        inp.cmd = mv(pick(low ? [['stc1', 3], ['stc2', 2], ['stc3', 1]]
          : [['stc1', 2], ['stc2', 2], ['stc4', 2], ['stc3', tk ? 4 : 3]]));
        this.stanceAt = 9;
      } else if (dist >= 1.8) inp[fwdKey] = true;
      return inp;
    }
    // ---- inside our own attack: continue strings
    if (me.state === 'attack') {
      const m = me.move;
      // Taekwondo holds forward through a kick's recovery to land in the stance (decided per move)
      if (m.toStance === 'f' && me.style.id === 'tk') {
        if (this.holdFor !== me.moveId) { this.holdFor = me.moveId; this.holdF = Math.random() < 0.5 + c.aggr * 0.4; }
        if (this.holdF && me.moveT > m.total - 0.12) inp[fwdKey] = true;
      }
      if (m.chain && this.chainedFor !== me.moveId && me.moveT >= m.chainAt && me.comboStep < 3) {
        this.chainedFor = me.moveId;
        if (foe.state === 'juggle') { // in the air only the route's next hit keeps the combo
          const step = foe.route?.cands[0].steps[foe.route.idx];
          if (step && Object.values(m.chain).some((n) => n === step.move || MOVES[n].base === step.move) && Math.random() < 0.3 + c.chain * 0.6) inp.cmd = step.move;
        } else if (Math.random() < (me.moveLanded ? c.chain : c.chain * 0.4)) inp.cmd = Object.values(m.chain)[(Math.random() * Object.values(m.chain).length) | 0];
      }
      return inp;
    }
    // ---- staggered by a plus-on-hit blow: choose the answer once, hold it through the stun, play it
    // on the first free frame (guard, guard low, step aside, back off, or a jab: a guess either way)
    if (me.state === 'hitstun' && me.staggered) {
      if (!this.plusAns) this.plusAns = pick([['guard', 4 - c.aggr * 2], ['guardLow', 2], ['step', 1 + c.step * 3], ['backdash', 1 + c.step * 2], ['jab', 1 + c.aggr * 2]]);
      if (this.plusAns === 'guard' || this.plusAns === 'guardLow') { inp[backKey] = true; inp.down = this.plusAns === 'guardLow'; }
      return inp;
    }
    if (this.plusAns && me.canAct()) {
      const a = this.plusAns; this.plusAns = null;
      if (a === 'step') { if (Math.random() < 0.5) inp.ssIn = true; else inp.ssOut = true; return inp; }
      if (a === 'backdash') { this.taps = ['b', null, null, 'b']; return inp; }
      if (a === 'jab') { inp.cmd = mv('jab'); return inp; }
      this.holdGuard = { low: a === 'guardLow', t: rand(0.25, 0.5) };
    }
    if (this.holdGuard && me.canAct()) {
      this.holdGuard.t -= dt;
      if (this.holdGuard.t <= 0) this.holdGuard = null;
      else if (!this.def) { inp[backKey] = true; inp.down = this.holdGuard.low; return inp; }
    }
    if (!me.canAct() && me.state !== 'blockstun' && me.state !== 'step') return inp;
    // sidewalking: keep the step's direction held for a while
    if (me.state === 'step' && this.swT > 0) { this.swT -= dt; if (me.stepDir < 0) inp.up = true; else inp.down = true; }

    // ---- defend
    if (this.def && this.t >= this.respAt) {
      const m = this.defMove;
      switch (this.def) {
        case 'step':
          if (me.canAct()) {
            // Which way does ssOut (toward the camera) move us, seen from the attacker? (+ = its right)
            let px = -me.fwd.z, pz = me.fwd.x;
            if (px * me.cam.nx + pz * me.cam.nz < 0) { px = -px; pz = -pz; }
            const fs = foe.side(), outLat = Math.sign(px * fs.x + pz * fs.z) || 1;
            // against an arc, step away from the side the limb comes in from (stronger CPUs know it)
            let out = Math.random() < 0.5;
            if (m.arc === 'arc' && Math.random() < 0.4 + c.track * 0.6) out = outLat === -m.from;
            if (out) inp.ssOut = true; else inp.ssIn = true;
          }
          this.def = 'guard';
          return inp;
        case 'hop': // the cut kick jumps over the low and launches
          if (me.canAct()) inp.cmd = mv('cutkick');
          this.def = null;
          return inp;
        case 'backdash':
          if (me.canAct()) this.taps = ['b', null, null, 'b'];
          this.def = 'guard';
          return inp;
        case 'crush':
          if (me.canAct()) inp.cmd = mv('crush');
          this.def = null;
          return inp;
        case 'guard': inp[backKey] = true; return inp;
        case 'guardLow': inp[backKey] = true; inp.down = true; return inp;
        case 'duck': inp.down = true; return inp;
      }
    }
    if (!me.canAct()) { if (me.state === 'blockstun') inp[backKey] = true; return inp; }

    // ---- juggle: follow the open route (weaker levels sometimes slip and break it)
    if (foe.state === 'juggle') {
      const R = foe.route;
      // a juggle carried near a screen: finish it with the wall-splat kick for a wall combo
      if (!foe.splatDone && R && R.idx >= 2 && wallDist(foe.x, foe.z) < SPLAT_RANGE - 0.2 && dist < 1.5 && Math.random() < c.chain * 0.5) { inp.cmd = mv('sidekick'); return inp; }
      if (!R) { if (dist < 1.3 && foe.juggleHits === 0 && me.canAct() && Math.random() < 0.2 + c.punish * 0.5) inp.cmd = pickMv([['midjab', 1], ['kick', 1]]); return inp; }
      if (dist > 1.3) { inp[fwdKey] = true; return inp; }
      if (me.canSuper() && R.idx >= 2 && Math.random() < 0.3) { inp.cmd = me.style.super; return inp; }
      const step = R.cands[(Math.random() * R.cands.length) | 0].steps[R.idx];
      if (step && Math.random() < 0.25 + c.chain * 0.6) inp.cmd = step.move;
      else if (Math.random() < 0.15) inp.cmd = pickMv([['jab', 1], ['cross', 1]]); // a slip
      return inp;
    }
    // ---- wall combo: a body pinned to a screen takes a few quick blows, then a heavy ender
    if (foe.state === 'wallsplat') {
      if (dist > 1.15) { inp[fwdKey] = true; return inp; }
      if (Math.random() > 0.3 + c.chain * 0.6) return inp; // weaker CPUs hesitate and lose the window
      if (me.canSuper() && foe.wallHits >= 1 && Math.random() < 0.35) { inp.cmd = me.style.super; return inp; }
      inp.cmd = foe.wallHits >= 2 || foe.wallSink > 0.55
        ? pickMv([['heavy', 2], ['round', 2], ['dfupper', 1]])
        : pickMv([['jab', 2], ['cross', 3], ['kick', 2]]);
      return inp;
    }
    // ---- punish a blocked unsafe move on the first free frame (the punish table)
    if (this.punish != null && me.canAct()) {
      const adv = -this.punish; this.punish = null;
      const low = me.crouching;
      if (dist < 1.6 && punisherFor(me.style, adv, low)) {
        inp.cmd = punisherFor(me.style, adv, low);
        return inp;
      }
    }
    // ---- our plus-on-hit blow landed: the opponent is staggering, it is our turn. Mix it up: a jab
    // keeps the turn, a quick mid beats a duck, a low beats a standing guard, a throw beats any guard,
    // a launcher beats a jab, and sometimes nothing at all, to bait their button
    if (foe.state === 'hitstun' && foe.staggered && me.canAct()) {
      if (!this.mixDone) {
        this.mixDone = true;
        if (dist > 1.6) { inp[fwdKey] = true; this.mixDone = false; return inp; }
        const tk = me.style.id === 'tk';
        const r = pick([['jab', 3], ['midjab', 2], ['cross', 1], ['lowkick', 2], ['lowpoke', 1], ['dfupper', 1 + c.punish],
          ['throw', dist < 1.2 ? 2 : 0], ['stance', tk ? 3 : 1], ['wait', 1 + c.step * 2]].filter(([, w]) => w > 0));
        if (r === 'wait') { this.plan = 'guard'; this.planT = rand(0.2, 0.4); return inp; }
        inp.cmd = mv(r === 'throw' ? (Math.random() < 0.5 ? 'throwL' : 'throwR') : r);
        return inp;
      }
    } else if (foe.state !== 'hitstun') this.mixDone = false;
    // ---- punish openings
    const open = foe.state === 'parried' || (foe.state === 'land' && foe.stateT < 0.2)
      || (foe.state === 'attack' && foe.moveT > (foe.move.active?.[1] ?? 0) + 0.02 && foe.move.total - foe.moveT > 0.15);
    if (open && dist < 2.2 && Math.random() < 0.3 + c.aggr * 0.5) {
      inp.cmd = dist < 1.3 ? pickMv([['jab', 2], ['cross', 3], ['kick', 2]]) : pickMv([['straight', 3], ['heavy', 1]]);
      return inp;
    }
    // catch sidesteps with tracking moves
    if (foe.state === 'step' && dist < 2 && Math.random() < c.track * 0.25) { inp.cmd = pickMv([['palms', 3], ['midkick', 3], ['round', 1], ['sweep', 1]]); return inp; }

    if (me.canSuper() && dist < 3.4 && foe.canAct() && Math.random() < 0.02) { inp.cmd = me.style.super; return inp; }
    // a body lying close by: a low to hit it on the floor
    if (foe.state === 'down' && !foe.groundHit && foe.stateT > 0.1 && dist < 1.7 && Math.random() < 0.04 + c.punish * 0.06) { inp.cmd = mv(Math.random() < 0.6 ? 'lowkick' : 'sweep'); return inp; }

    // ---- decide what to do next
    this.planT -= dt;
    if (this.planT <= 0) {
      const r = Math.random();
      if (dist > 3.2) this.plan = r < 0.8 ? 'approach' : 'circle';
      else if (dist < 0.9) this.plan = r < 0.4 ? 'retreat' : 'attack';
      else this.plan = r < c.aggr ? 'attack' : r < c.aggr + 0.15 ? 'approach' : r < c.aggr + 0.25 ? 'circle' : r < c.aggr + 0.35 ? 'retreat' : 'guard';
      this.planT = rand(0.2, 0.55);
    }
    switch (this.plan) {
      case 'approach':
        if (dist > 2.4 && me.canAct() && Math.random() < 0.08 + c.aggr * 0.1) { this.taps = ['f', null, null, 'f']; this.plan = 'wait'; break; } // dash in
        inp[fwdKey] = true; break;
      case 'retreat':
        if (me.canAct() && Math.random() < 0.1 + c.step * 0.2) { this.taps = ['b', null, null, 'b']; this.plan = 'wait'; break; } // backdash out
        inp[backKey] = true; break;
      case 'guard': inp[backKey] = true; if (Math.random() < 0.02) this.plan = 'wait'; break;
      case 'circle': if (me.canAct() && me.stateT > 0.2) {
        if (Math.random() < 0.5) inp.ssIn = true; else inp.ssOut = true;
        this.swT = Math.random() < 0.45 ? rand(0.3, 0.9) : 0; // sometimes keep circling (sidewalk)
      } this.plan = 'wait'; break;
      case 'attack': {
        const blocking = foe.state === 'block' || foe.state === 'crouch';
        let cmd;
        if (dist < 1.15 && blocking && Math.random() < c.throwR) cmd = Math.random() < 0.5 ? 'throwL' : 'throwR';
        // Taekwondo's game: mostly the stance and its feeders, and the low-high strings
        else if (me.style.id === 'tk' && dist < 2.0 && Math.random() < 0.7) cmd = pick([['stance', 4], ['lowkick', 4], ['kick', 3], ['round', 2], ['sidekick', 1], ['onetwo', 0]].filter(([, w]) => w));
        else if (dist < 1.3) cmd = pick([['jab', 3], ['cross', 3], ['axe', 2], // the axe: +12 on hit, our turn after it
           ['midjab', 2], ['kick', 2], ['lowkick', 2], ['lowpoke', 2], ['cjab', 1], ['cpunch', 1], ['dfupper', 1], ['midkick', 1], ['round', 1], ['sweep', 1], ['throwL', 1], ...({ wc: [['jab', 3]], tk: [['kick', 3], ['round', 2], ['lowkick', 4], ['stance', 4], ['sidekick', 1]], kr: [['crane', 2], ['jf', 1], ['whirl', 1], ['kick', 1]], mt: [['round', 3], ['midkick', 2], ['palms', 1], ['teep', 1]] }[me.style.id] || [])]);
        else if (dist < 2.0) cmd = pick([['cross', 2], ['palms', 2], ['lowkick', 2], ['lowpoke', 3], ['straight', 3], ['sidekick', 2], ['midkick', 2], ['heavy', 1], ['axe', 2], ['moonkick', 1], ['cutkick', 1], ['scoop', 1], ['sweep', 1], ['leap', 1], ...(me.style.id === 'kr' ? [['crane', 2], ['slide', 2], ['whirl', 1]] : [])]);
        else if (dist < 2.8) cmd = pick([['straight', 3], ['leap', 2], ...(me.style.id !== 'mt' ? [['slide', 2]] : [])]); // (Raksa's sweep has no input: →N↓↘ is Issen's alone)
        else { inp[fwdKey] = true; break; }
        inp.cmd = mv(cmd);
        this.plan = 'wait';
        break;
      }
    }
    return inp;
  }
}
