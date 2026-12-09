// Training mode: a configurable dummy, a live frame-advantage readout and the move list.
import { MOVES, STYLES, NOTATION, PUNISHERS } from './moves.js';
import { blankInput } from './ai.js';

const LEVEL = { high: 'high', mid: 'mid', smid: 's.mid', low: 'low', throw: 'throw' };
const fmt = (v) => (typeof v === 'number' ? (v > 0 ? `+${v}` : `${v}`) : v === 'down' ? 'KND' : v === 'launch' ? 'Launch' : v === 'stagger' ? 'Stagger' : '—');
const ALL = Object.values(STYLES).flatMap((s) => s.movelist);
// the path a strike takes, from the attacker's side: L/R = the hand or foot it is thrown with
export const pathOf = (m) => (m.height === 'throw' || !m.limb ? '' : m.arc === 'homing' ? 'homing' : m.arc === 'arc' ? `${m.from < 0 ? 'L' : 'R'} arc` : `${m.limb < 0 ? 'L' : 'R'} line`);
const entry = (name) => ALL.find((e) => e[2] === name);

export const DUMMY_MODES = ['STAND', 'GUARD', 'GUARD + PUNISH', 'ATTACK', 'CPU'];
// what the ATTACK dummy throws out, so counter hits and blocks can be practised
const ATTACKS = ['jab', 'cross', 'midjab', 'dfupper', 'kick', 'lowkick', 'sweep', 'round', 'straight'];

// The standard punish for a blocked move, from the shared punish table (a role name).
export function punishFor(onBlock, crouching) {
  const adv = -onBlock;
  let best = null; // the strongest punisher fast enough (both styles keep the same start-ups)
  for (const r of PUNISHERS[crouching ? 'crouch' : 'stand']) if (MOVES[STYLES.wc.mv(r)].startF <= adv) best = r;
  return best;
}
// what the defender (in its own style) punishes with
function punishText(onBlock, low, style) {
  const r = punishFor(onBlock, low);
  if (!r) return '';
  const p = style.mv(r), e = entry(p) || [r, r];
  return `punishable: ${e[0]} ${e[1]} (i${MOVES[p].startF})`;
}

export class Training {
  constructor() {
    this.mode = 1;
    this.panel = document.getElementById('train');
    this.list = document.getElementById('movelist');
    this.watch = null; this.pending = null;
    this.buildList();
  }
  // the player's style decides the move list; the dummy's style what it attacks and punishes with
  setStyle(mine, dummy) { const same = this.style === mine; this.style = mine; this.dummy = dummy; this.buildList(); if (!same || !this.trials) this.buildTrials(); }

  // Combo trials: the style's own routes, one after another, against a standing dummy. A trial is
  // cleared when its route is finished; the route system itself tracks how far along it is.
  buildTrials() {
    const S = this.style || STYLES.wc;
    // only routes that launch on a normal hit (counter-hit launchers need a dummy that attacks)
    this.trials = S.combos.filter((r) => MOVES[r.steps[0].move].lift).sort((a, b) => a.steps.length - b.steps.length).slice(0, 6);
    this.ti = 0; this.tdone = 0; this.cleared = new Set(); this.flashT = 0;
  }
  get trial() { return this.trials?.[this.ti]; }
  // from the hit code: how the route on the dummy stands after this hit
  trialHit(def, ctl) {
    if (!this.trialsOn || !this.trial) return null;
    const R = def.route, t = this.trial;
    // finished on this route (its last step, or ink art from its third hit on)
    if (ctl?.finish && ctl.finish !== true && R?.cands.includes(t)) {
      this.tdone = t.steps.length; this.cleared.add(this.ti); this.renderTrial(); return 'clear';
    }
    this.tdone = R && R.cands.includes(t) ? R.idx : 0;
    this.renderTrial();
    return null;
  }
  // the dummy got free: the attempt is over (unless it was cleared)
  trialReset() { if (this.tdone && this.tdone < (this.trial?.steps.length ?? 0)) { this.tdone = 0; this.renderTrial(); } }
  nextTrial(d = 1) {
    if (!this.trials?.length) return;
    this.ti = (this.ti + d + this.trials.length) % this.trials.length; this.tdone = 0; this.renderTrial();
  }
  renderTrial() {
    const el = document.getElementById('trial');
    if (!el) return;
    this.panel.classList.toggle('trials', !!this.trialsOn);
    el.classList.toggle('hidden', !this.trialsOn);
    const t = this.trial;
    if (!this.trialsOn || !t) return;
    const S = this.style, ws = S.movelist.find((e) => e[2] === S.mv('rising'))?.[0];
    const key = (id, i) => (NOTATION[id] || id) + (i === 0 && id === S.mv('dfupper') && ws ? ` / ${ws}` : '');
    const name = (id) => (entry(MOVES[id].name)?.[1] || MOVES[id].name).split(' · ')[0];
    const steps = t.steps.map((s, i) => `<li class="${i < this.tdone ? 'done' : i === this.tdone ? 'next' : ''}"><b class="key">${key(s.move, i)}</b> ${name(s.move)}</li>`).join('');
    const ok = this.cleared.has(this.ti);
    el.innerHTML = `<div class="th">TRIAL ${this.ti + 1} / ${this.trials.length}${ok ? ' <span class="ok">✓</span>' : ''}</div>
      <div class="tn">${t.name}</div><ol>${steps}</ol>
      <small>${this.tdone >= t.steps.length ? 'CLEAR · Enter next trial' : '[ ] previous / next · R reset'}</small>`;
  }
  cycle() { this.mode = (this.mode + 1) % DUMMY_MODES.length; this.render(); }
  show(v, trials = false) {
    this.panel.classList.toggle('hidden', !v); if (!v) this.list.classList.add('hidden'); if (v) this.render();
    this.trialsOn = v && trials; if (this.trialsOn) this.mode = 0; // trials: the dummy just stands
    this.renderTrial();
  }
  toggleList() { this.list.classList.toggle('hidden'); }

  // the dummy's input
  input(dt, me, foe, cpu) {
    const name = DUMMY_MODES[this.mode];
    if (name === 'CPU') return cpu.think(dt, me, foe);
    const inp = blankInput();
    if (name === 'STAND') return inp;
    if (name === 'ATTACK') {
      const fwd = me.facingSign > 0 ? 'right' : 'left';
      const d = Math.hypot(foe.x - me.x, foe.z - me.z);
      this.atkT = (this.atkT ?? 0) - dt;
      if (me.canAct() && d > 1.3) inp[fwd] = true;
      else if (me.canAct() && this.atkT <= 0) { inp.cmd = me.style.mv(ATTACKS[(Math.random() * ATTACKS.length) | 0]); this.atkT = 0.7 + Math.random() * 0.6; }
      return inp;
    }
    const back = me.facingSign > 0 ? 'left' : 'right';
    inp[back] = true;
    if (foe.state === 'attack' && foe.move.height === 'low') inp.down = true;
    if (me.state === 'blockstun' && foe.state === 'attack' && foe.moveId !== this.punFor) {
      this.punFor = foe.moveId;
      const r = name === 'GUARD + PUNISH' ? punishFor(foe.move.onBlock ?? 0, me.crouching) : null;
      this.punish = r && me.style.mv(r);
    }
    if (me.state === 'blockstun' && me.crouching) inp.down = true;
    if (this.punish && me.canAct()) { inp.cmd = this.punish; this.punish = null; inp[back] = false; inp.down = false; }
    return inp;
  }

  // called when a strike connects (hit, block or throw); measures who recovers first
  connect(att, def, m, kind) {
    this.watch = { att, def, m, kind, n: 0, A: null, D: null, id: att.moveId };
    // hits on a floating body are part of a combo: no advantage to measure
    if (kind !== 'block' && def.state === 'juggle') { this.watch.kind = m.lift ? 'launch' : m.bound ? 'bound' : 'air'; this.watch.adv = null; }
    this.render();
  }
  // a move that ended without connecting
  whiff(att, m) { this.watch = { att, m, kind: 'whiff' }; this.render(); }

  step(p1) {
    const w = this.watch;
    if (w && w.kind !== 'whiff' && w.adv === undefined) {
      w.n++;
      if (w.A === null && w.att.canAct()) w.A = w.n;
      if (w.D === null && w.def.canAct()) w.D = w.n;
      const def = w.def.state;
      if (w.A !== null && w.D !== null) { w.adv = w.D - w.A; this.render(); }
      else if (w.A !== null && ['juggle', 'fall', 'down', 'getup'].includes(def)) { w.adv = def === 'juggle' ? 'launch' : 'down'; this.render(); }
      else if (w.n > 240) w.adv = null;
    }
    // a move of the player's that ended without touching anything is shown as a whiff
    if (p1.state === 'attack' || p1.state === 'throwing') {
      if (this.curId !== p1.moveId) { this.curId = p1.moveId; this.curM = p1.move; }
      this.curLanded = p1.moveLanded;
    } else if (this.curId != null) {
      if (!this.curLanded && this.curM?.active) this.whiff(p1, this.curM);
      this.curId = null;
    }
  }

  render() {
    const w = this.watch;
    let html = `<div class="mode">DUMMY <b>${DUMMY_MODES[this.mode]}</b> <small>G change · R reset · Tab moves</small></div>`;
    if (w) {
      const m = w.m, e = entry(m.name) || ['', m.name];
      const who = w.att && w.att.isP1 ? '' : '<small>(dummy)</small> ';
      html += `<div class="mv">${who}<b class="key">${e[0]}</b> ${e[1]}</div>`;
      html += `<div class="fd">i${m.startF ?? '?'} · active ${m.activeF ?? '?'} · total ${m.totalF ?? '?'}f · ${LEVEL[m.height] || ''} · ${pathOf(m)}</div>`;
      if (m.height === 'throw') html += `<div class="fd">break with <b>${m.breakKey}</b> within 20 frames</div>`;
      else if (m.onBlock !== undefined) html += `<div class="fd">block <b>${fmt(m.onBlock)}</b> · hit <b>${fmt(m.onHit)}</b> · CH <b>${fmt(m.onCH)}</b></div>`;
      if (w.kind === 'whiff') html += `<div class="res">WHIFF</div>`;
      else {
        const label = { block: 'BLOCKED', hit: 'HIT', ch: 'COUNTER HIT', throw: 'THROW', launch: 'LAUNCH', bound: 'BOUND', air: 'AIR HIT' }[w.kind];
        const a = w.adv === undefined ? '…' : w.adv === null ? '' : fmt(w.adv);
        const cls = typeof w.adv === 'number' ? (w.adv > 0 ? 'plus' : w.adv < 0 ? 'minus' : '') : '';
        html += `<div class="res">${label} <b class="${cls}">${a}</b></div>`;
        if (w.kind === 'block' && typeof w.adv === 'number') html += `<div class="pun">${punishText(w.adv, m.height === 'low', w.def.style) || (w.adv >= 0 ? 'your turn' : 'safe')}</div>`;
      }
    }
    this.panel.innerHTML = html;
  }

  buildList() {
    const S = this.style || STYLES.wc;
    const rows = S.movelist.map(([inp, name, id]) => {
      const m = MOVES[id];
      return `<tr><td><b>${inp}</b></td><td>${name}</td><td>${LEVEL[m.height] || ''}</td><td>${pathOf(m)}</td><td>${m.startF ? `i${m.startF}` : ''}</td><td>${m.height === 'throw' ? '—' : fmt(m.onBlock)}</td><td>${fmt(m.onHit)}</td></tr>`;
    }).join('');
    const key = (name) => NOTATION[name] || name;
    const ws = S.movelist.find((e) => e[2] === S.mv('rising'))[0];
    const combos = S.combos.map((r) => {
      const [first, ...rest] = r.steps;
      const dmg = (MOVES[first.move].dmg || 0) + rest.reduce((a, st) => a + (st.dmg || 0), 0);
      const launch = key(first.move) + (first.move === S.mv('dfupper') ? ` / ${ws}` : '');
      return `<tr><td>${r.name}</td><td><b>${launch}</b></td><td>${rest.map((st) => `<b>${key(st.move)}</b>`).join(' ')}</td><td>${dmg}</td></tr>`;
    }).join('');
    const N = (r) => NOTATION[S.mv(r)];
    this.list.innerHTML = `<h2>${S.name.toUpperCase()} <span class="hz">${S.hanja}</span> · COMBOS <small>Tab to close</small></h2><table><tr><th>route</th><th>launch</th><th>then</th><th>dmg</th></tr>${combos}</table>
      <p>After a launch every air hit carries the body a little further; a route's steps are tuned to keep up, other hits push it away fast (and lose the route). <b>${N('axe')}</b> bounds any floating body off the floor, in a route or not, or one splatted on a screen. With a full gauge, any route can end in ink art from its third hit.</p>
      <h2 style="margin-top:22px">MOVE LIST</h2><table><tr><th>input</th><th>move</th><th>level</th><th>path</th><th>start</th><th>block</th><th>hit</th></tr>${rows}</table>
      <p>Path: <b>line</b> = straight down the centre: step either way, early. <b>R arc</b> = swings in from the attacker's right (your left):
      a step to your left walks into it, step to your right. <b>L arc</b> the other way round. <b>homing</b> cannot be sidestepped.</p>
      <p>Advantage = frames you recover before the opponent. A move blocked at −N is punished by any move of i<i>N</i> or faster:
      <b>−10</b> 1 (i10) · <b>−12</b> ${N('straight')} (i12) · <b>−14</b> 3 (i14) · <b>−15</b> launch with ${N('dfupper')} (i15).
      After a blocked low: <b>−10</b> ↓1 · <b>−11</b> ws (i11) · <b>−15</b> ${ws} (i15). −9 or better is safe.</p>`;
  }
}
