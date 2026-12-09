// Dev-only frame-data tests. Not part of the build: load in the dev server's console with
//   const T = await import('/tests/harness.js'); T.all()
// Move ids are `${style}_${role}` (wc_jab, tk_dfupper...). use(0): p1 Wing Chun vs p2 Taekwondo, use(1) the reverse.
import { MOVES as M, COMBOS, baseOf, PUNISHERS } from '/src/moves.js';

const G = window.__game;
export const use = (i) => G.setChars(i);
const canGo = (p) => p.canAct() || p.state === 'stance';
export const blank = () => ({ left: false, right: false, up: false, down: false, b: [false, false, false, false], ssIn: false, ssOut: false, special: false, cmd: null });

function setup(gap = 0.75) {
  G.speed = 1; const g = G.game; G.cpuOff = true; G.noIntro = true; g.paused = true; G.startMatch(); g.phase = 'fight';
  G.p1.reset(-0.5, 0); G.p2.reset(0.5, 0); G.p1.fwd = { x: 1, z: 0 }; G.p2.fwd = { x: -1, z: 0 };
  G.p1inp = () => blank(); G.p2inp = () => blank();
  for (let i = 0; i < 4; i++) G.step();
  G.p2.x = G.p1.x + gap;
}
function done() { G.p1inp = null; G.p2inp = null; G.speed = undefined; }

// measured advantage of p1's move against a guarding (or not) p2
export function adv(name, guard, gap = 0.75) {
  setup(gap);
  const low = M[name].height === 'low';
  G.p2inp = () => { const b = blank(); if (guard) { b.right = true; b.down = low; } return b; };
  G.p2.x = G.p1.x + gap;
  G.p1.startMove(name);
  const g = G.game; let n = 0, H = null, A = null, D = null, res = null;
  for (let k = 0; k < 400; k++) {
    const real = g.hitstop <= 0; G.step(); if (!real) continue; n++;
    if (H === null && ['blockstun', 'hitstun', 'juggle', 'fall'].includes(G.p2.state)) { H = n; res = G.p2.state; }
    if (H !== null) { if (A === null && canGo(G.p1)) A = n; if (D === null && G.p2.canAct()) D = n; }
    if (A !== null && (D !== null || res === 'fall' || res === 'juggle')) break;
  }
  done();
  return { res, adv: A !== null && D !== null ? D - A : null };
}

// p2 is launched in place, then p1's `move` meets it in the air: did it tailspin, and how long did it stay up
export function tailspin(move) {
  setup(0.9);
  G.p2.juggle({ x: 1, z: 0 }, { lift: 6 });
  for (let i = 0; i < 6; i++) G.step();
  G.p1.startMove(move);
  const g = G.game; let spun = false, hitT = null, t = 0, x0 = 0;
  for (let k = 0; k < 400; k++) {
    G.step(); if (g.hitstop > 0) continue; t += 1 / 60;
    if (hitT === null && G.p2.spinT > 0) { spun = true; hitT = t; x0 = G.p2.x; }
    if (G.p2.state !== 'juggle') break;
  }
  done();
  return { spun, air: hitT === null ? 0 : t - hitT, drift: hitT === null ? 0 : Math.abs(G.p2.x - x0) };
}

// p1 does `move`; p2 blocks it, then answers with `pun` on its first free frame (+delay)
export function punish(move, pun, delay = 0, gap = 0.75) {
  setup(gap);
  const low = M[move].height === 'low';
  let phase = 'block', free = 0;
  G.p1inp = () => { const b = blank(); if (canGo(G.p1)) b.left = true; return b; };
  G.p2inp = () => {
    const b = blank();
    if (phase === 'block') { b.right = true; b.down = low; if (G.p2.state === 'blockstun') phase = 'wait'; return b; }
    if (phase === 'wait') { b.down = low && M[pun].role !== 'rising' && M[pun].role !== 'wskick'; if (G.p2.canAct() && free++ >= delay) { b.cmd = pun; phase = 'done'; } }
    return b;
  };
  G.p1.startMove(move);
  let result = 'whiff';
  for (let k = 0; k < 300; k++) {
    G.step();
    if (phase === 'done' && G.p2.state === 'attack' && G.p2.moveName === pun) phase = 'going';
    if (phase === 'going') {
      if (['hitstun', 'juggle', 'fall'].includes(G.p1.state)) { result = 'PUNISHED'; break; }
      if (G.p1.state === 'blockstun') { result = 'blocked'; break; }
      if (G.p2.state !== 'attack') break;
    }
  }
  done();
  return result;
}

// p1 launches and follows a route, waiting `delay` frames before each step it has to start by hand
export function route(id, delay = 0, gap = null) {
  const R = COMBOS.find((r) => r.id === id);
  const first = R.steps[0].move;
  setup(gap ?? { moonkick: 1.15, scoop: 1.0 }[M[first].role] ?? 0.75);
  // a counter-hit launcher needs the opponent caught in the recovery of a move
  if (M[first].chLift) { G.p2.startMove(G.p2.style.mv('upper')); G.p2.moveT = 17 / 60; }
  let si = 1, wait = 0; const log = [];
  G.p1inp = () => {
    const b = blank(), p1 = G.p1, p2 = G.p2;
    if (si >= R.steps.length || p2.state !== 'juggle') return b;
    const want = R.steps[si].move;
    if (p1.state === 'attack' && p1.move.chain && Object.values(p1.move.chain).some((n) => baseOf(n) === want)) { b.cmd = want; return b; }
    if (p1.canAct()) { const d = Math.hypot(p2.x - p1.x, p2.z - p1.z); if (wait++ < delay) return b; if (d > 1.15 && M[want].role !== 'round') { b.right = true; return b; } b.cmd = want; }
    return b;
  };
  G.p1.startMove(R.steps[0].move);
  let last = 0;
  for (let k = 0; k < 600; k++) {
    G.step(); const p2 = G.p2;
    if (p2.comboHits !== last) { last = p2.comboHits; log.push(G.p1.moveName); }
    if (p2.route && p2.route.idx > si) { si = p2.route.idx; wait = 0; }
    if (['down', 'fall', 'ko'].includes(p2.state) && k > 30 && p2.grounded) break;
  }
  done();
  return { log: log.join(' > '), hits: G.p2.comboHits, full: G.p2.comboHits === R.steps.length, dmg: +G.p2.comboDmg.toFixed(1) };
}

export function all(only = null) {
  const out = [];
  let bad = 0;
  for (const i of only === null ? G.CHARS.map((_, k) => k) : [only]) {
  use(i);
  const A = G.p1.style, D = G.p2.style;
  out.push(`---- ${A.name} vs ${D.name}`);
  for (const name in M) {
    const m = M[name];
    if (m.style !== A.id || !m.f || m.hitbox === 'throw') continue;
    const b = adv(name, true), h = adv(name, false, ['straight', 'sidekick'].includes(m.role) ? 1.3 : 0.75);
    const okB = b.adv === m.onBlock, okH = typeof m.onHit !== 'number' || h.adv === m.onHit;
    if (!okB || !okH) bad++;
    out.push(`${okB && okH ? 'ok ' : 'BAD'} ${name.padEnd(9)} i${m.startF}  block ${m.onBlock} (got ${b.adv})  hit ${m.onHit} (got ${h.res === 'hitstun' ? h.adv : h.res})`);
  }
  // the punish standard: a move blocked at -N is punished by the strongest punisher of i<=N and
  // not by the next slower one; a move at -9 or better is not punished by a jab
  for (const name in M) {
    const m = M[name];
    if (m.style !== A.id || !m.f || m.hitbox === 'throw' || typeof m.onBlock !== 'number') continue;
    const list = PUNISHERS[m.height === 'low' ? 'crouch' : 'stand'].map((r) => D.mv(r));
    const adv = -m.onBlock;
    const ok = list.filter((p) => M[p].startF <= adv), slow = list.find((p) => M[p].startF > adv);
    const checks = [];
    if (ok.length) checks.push([ok[ok.length - 1], 'PUNISHED']);
    if (slow) checks.push([slow, 'blocked']);
    for (const [p, want] of checks) {
      // 'not punished' also passes when the blow pushed them out of the punisher's range
      const r = punish(name, p), good = r === want || (want === 'blocked' && r === 'whiff');
      if (!good) bad++;
      out.push(`${good ? 'ok ' : 'BAD'} ${name}(${m.onBlock}) blocked -> ${p}(i${M[p].startF}): ${r}`);
    }
  }
  for (const id of A.combos.map((r) => r.id)) for (const d of [0, 4, 8]) {
    const r = route(id, d); if (!r.full) bad++; out.push(`${r.full ? 'ok ' : 'BAD'} route ${id} +${d}f: ${r.log} (${r.dmg})`);
  }
  // every fighter has at least two of each kind of tool, and every string ends at a disadvantage
  {
    const mine = Object.values(M).filter((m) => m.style === A.id && m.f && m.hitbox !== 'throw');
    const keys = Object.keys(A.normals);
    const kinds = {
      launchers: mine.filter((m) => m.onHit === 'launch').length,
      'counter-hit tools': mine.filter((m) => typeof m.onHit === 'number' && typeof m.onCH !== 'number').length,
      bounds: mine.filter((m) => m.bound).length,
      'sidewalk moves': keys.filter((k) => k.startsWith('ss+')).length,
      'dash moves': keys.filter((k) => k.startsWith('dash+')).length,
      'stance moves': keys.filter((k) => k.startsWith('st+')).length,
      'tailspin moves': mine.filter((m) => m.tailspin).length,
      'risky (-14 or worse, 12+ dmg)': mine.filter((m) => m.onBlock <= -14 && m.dmg >= 12).length,
    };
    for (const [k, n] of Object.entries(kinds)) { const good = n >= 2; if (!good) bad++; out.push(`${good ? 'ok ' : 'BAD'} ${k}: ${n}`); }
    const enders = new Set();
    for (const m of mine) for (const v of Object.values(m.chain || {})) if (!M[v]?.chain) enders.add(v);
    for (const e of enders) { const m = M[e]; const good = !m.f || m.onBlock <= -6; if (!good) bad++; if (!good) out.push(`BAD string ender ${e} ${m.onBlock}`); }
  }
  // tailspin: each tailspin move, landing on a floating body, spins it and keeps it up a long time
  for (const name in M) if (M[name].style === A.id && M[name].tailspin) {
    const r = tailspin(name); const good = r.spun && r.air > 0.8; if (!good) bad++;
    out.push(`${good ? 'ok ' : 'BAD'} tailspin ${name}: spun ${r.spun} · airborne ${r.air.toFixed(2)}s after the hit · drift ${r.drift.toFixed(2)}`);
  }
  // a low that knocks down must be slow (i20+) or sit on the →↓↘ command, so it can be read
  for (const name in M) {
    const m = M[name];
    if (m.style !== A.id || m.height !== 'low' || (m.onHit !== 'down' && m.onCH !== 'down')) continue;
    const cmd = A.specials.some((s) => s.move === name && s.seqs.some(([q]) => q.join('') === '623'));
    const good = m.startF >= 20 || cmd; if (!good) bad++;
    out.push(`${good ? 'ok ' : 'BAD'} low knockdown ${name} i${m.startF}${cmd ? ' (→↓↘)' : ''}`);
  }
  }
  use(0);
  out.unshift(`${bad} failures`);
  return out.join('\n');
}

// p1 throws `move` at p2 (gap apart); p2 starts a sidestep `at` frames after the move starts
// (negative = before), toward the attacker's left (side -1) or right (side +1).
// Returns 'hit', 'block' or 'whiff'.
export function sidestep(move, at, side = 1, gap = 0.9) {
  setup(gap);
  // which sidestep button moves p2 to the attacker's `side`
  const p2 = G.p2, cam = p2.cam; let px = -p2.fwd.z, pz = p2.fwd.x;
  if (px * cam.nx + pz * cam.nz < 0) { px = -px; pz = -pz; }
  const sd = G.p1.side(), outSide = Math.sign(px * sd.x + pz * sd.z);
  const useOut = outSide === side;
  let f = 0, res = 'whiff';
  const startAt = Math.max(0, -at); // a negative `at` steps first and starts the move later
  G.p2inp = () => { const b = blank(); if (f === startAt + at) { if (useOut) b.ssOut = true; else b.ssIn = true; } return b; };
  for (let k = 0; k < 120; k++) {
    if (f === startAt) G.p1.startMove(move);
    G.step(); f++;
    if (['hitstun', 'juggle', 'fall'].includes(G.p2.state)) { res = 'hit'; break; }
    if (G.p2.state === 'blockstun') { res = 'block'; break; }
    if (f > startAt + 2 && G.p1.state !== 'attack') break;
  }
  done();
  return res;
}
// Sidestep windows of p1's moves, stepping to the attacker's left (L) and right (R).
// Columns: step starts at -10 .. +12 frames from the move's start; o = it whiffed.
export function stepTable(roles = ['jab', 'cross', 'kick', 'hook', 'straight', 'round', 'heavy', 'dfupper', 'moonkick', 'lowkick', 'scoop', 'midkick', 'palms']) {
  const S = G.p1.style, out = [];
  for (const r of roles) {
    const id = S.mv(r), m = M[id];
    const row = (side) => { const a = []; for (let at = -10; at <= 12; at += 2) a.push(sidestep(id, at, side) === 'whiff' ? 'o' : '.'); return a.join(''); };
    const path = m.arc === 'homing' ? 'homing' : m.arc === 'arc' ? `${m.from < 0 ? 'L' : 'R'} arc` : `${m.limb < 0 ? 'L' : 'R'} line`;
    out.push(`${id.padEnd(12)} i${String(m.startF).padEnd(3)} ${path.padEnd(7)} L:${row(-1)}  R:${row(1)}`);
  }
  return ["   step to the attacker's L / R at -10 .. +12 (o = whiffed)", ...out].join(String.fromCharCode(10));
}
