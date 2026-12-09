import { MAX_HP } from './fighter.js';
import { inkSplash, inkSpray } from './fx.js';
const $ = (s, r = document) => r.querySelector(s);

export class Hud {
  constructor() {
    this.root = $('#hud');
    this.sides = ['.left', '.right'].map((c) => {
      const el = $(`#hud ${c}`);
      return { hp: $('.hp', el), fill: $('.hp .fill', el), lag: $('.hp .lag', el), ink: $('.inkbar .fill', el), inkbar: $('.inkbar', el), pips: [...el.querySelectorAll('.pips i')], lagV: 1 };
    });
    this.timer = $('#timer');
    this.banner = $('#banner'); this.big = $('.big', this.banner); this.small = $('.small', this.banner);
    this.pops = $('#pops'); this.flashEl = $('#flash');
    this.bannerT = 0; this.flashV = 0;
    this.combos = [0, 1].map((i) => { const d = document.createElement('div'); d.className = `combo ${i ? 'right' : 'left'}`; document.body.appendChild(d); return { el: d, t: 0 }; });
  }
  show(v) { this.root.classList.toggle('hidden', !v); }
  // the two fighters' names and glyphs (the seal by each health bar)
  names(a, b) {
    [a, b].forEach((c, i) => {
      const el = this.root.querySelector(i ? '.right' : '.left');
      el.querySelector('.name').textContent = c.name; el.querySelector('.portrait i').textContent = c.glyph;
    });
    this.who = [a, b];
  }
  // a call-out on the attacker's side, under its health bar (counter hit, punish, ...)
  callout(side, text) {
    const d = document.createElement('div');
    d.className = `callout ${side ? 'right' : 'left'}`; d.innerHTML = `<b>${text}</b>`;
    document.body.appendChild(d); setTimeout(() => d.remove(), 1300);
  }
  update(dt, fighters, timer, wins) {
    fighters.forEach((f, i) => {
      const s = this.sides[i], v = Math.max(0, f.hp) / MAX_HP;
      s.fill.style.transform = `scaleX(${v})`;
      s.lagV = s.lagV > v ? Math.max(v, s.lagV - dt * 0.6) : v;
      s.lag.style.transform = `scaleX(${s.lagV})`;
      s.ink.style.transform = `scaleX(${Math.min(1, f.ink / 100)})`;
      s.inkbar.classList.toggle('full', f.canSuper());
      s.hp.classList.toggle('rage', !!f.rage); // rage: the bar burns red
      s.pips.forEach((p, k) => p.classList.toggle('on', wins[i] > k));
    });
    this.timer.textContent = Math.ceil(Math.max(0, timer));
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner.classList.remove('show'); }
    for (const c of this.combos) if (c.t > 0) { c.t -= dt; if (c.t <= 0) c.el.classList.remove('show'); }
    if (this.flashV > 0) { this.flashV = Math.max(0, this.flashV - dt * 4); this.flashEl.style.opacity = this.flashV; }
  }
  say(big, small = '', dur = 1.2, red = false) {
    this.big.textContent = big; this.small.textContent = small;
    this.banner.classList.remove('show'); void this.banner.offsetWidth;
    this.banner.classList.add('show'); this.banner.classList.toggle('red', red);
    this.bannerT = dur;
  }
  pop(text, x, y, cls = '') {
    const d = document.createElement('div');
    d.className = `pop ${cls}`; d.textContent = text;
    d.style.left = `${x}px`; d.style.top = `${y}px`;
    this.pops.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }
  // combo counter on the attacker's side: hits and total damage
  // hint: what keeps the combo going (or the finished route's name)
  combo(side, hits, dmg, hint = '') {
    const c = this.combos[side];
    c.el.innerHTML = `<b>${hits}</b> ${hits === 1 ? 'hit' : 'hits'}<small>${Math.round(dmg)} damage</small>${hint ? `<em>${hint}</em>` : ''}`;
    c.el.classList.remove('show'); void c.el.offsetWidth; c.el.classList.add('show');
    c.t = 1.4;
  }
  // the health bar jolts when hit, more for heavier blows
  hpHit(side, w) {
    const el = this.sides[side].hp;
    el.classList.remove('jolt0', 'jolt1', 'jolt2'); void el.offsetWidth; el.classList.add(`jolt${w}`);
  }
  flash(v = 0.6) { this.flashV = v; this.flashEl.style.opacity = v; }
  // The great arts' cinema (cine.js): letterbox bars, the cut-in that names the art as it is unleashed,
  // a brush stroke (ink) or red cracks (rage) over the screen, and the art's name brushed across when
  // it lands. o: { phase: 'start' | 'hit' | 'name', kind: 'ink' | 'rage', side, glyph, name, who } or null.
  cine(o) {
    let el = this.cineEl;
    if (!el) {
      el = this.cineEl = document.createElement('div'); el.id = 'cine';
      el.innerHTML = `<div class="bar t"></div><div class="bar b"></div><canvas class="paint"></canvas>
        <div class="cutin"><div class="band"><span class="g"></span><div class="tx"><small></small><b></b><em></em></div></div></div>
        <div class="artname"><span class="g"></span><b></b></div>`;
      document.body.appendChild(el);
    }
    const B = document.body;
    if (!o) { B.classList.remove('cine', 'cine-hit', 'cine-ink', 'cine-rage'); el.className = ''; return; }
    B.classList.add('cine'); B.classList.toggle('cine-ink', o.kind === 'ink'); B.classList.toggle('cine-rage', o.kind === 'rage');
    const replay = (c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };
    if (o.phase === 'start') {
      B.classList.remove('cine-hit');
      el.querySelector('.cutin .g').textContent = o.glyph;
      el.querySelector('.cutin small').textContent = o.who || '';
      el.querySelector('.cutin b').textContent = o.kind === 'rage' ? 'RAGE ART' : 'INK ART';
      el.querySelector('.cutin em').textContent = o.name;
      el.classList.toggle('right', o.side === 1);
      el.classList.remove('named');
      this.cinePaint(o.kind, o.side);
      replay('cutting');
    } else if (o.phase === 'hit') {
      B.classList.add('cine-hit'); el.classList.remove('cutting');
    } else if (o.phase === 'name') {
      el.querySelector('.artname .g').textContent = o.glyph;
      el.querySelector('.artname b').textContent = o.name;
      replay('named');
    }
  }
  // ink: splashes flung in from the corners and edges; rage: red cracks from the centre
  cinePaint(kind, side) {
    const c = this.cineEl.querySelector('.paint'), W = c.width = innerWidth, H = c.height = innerHeight, x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    if (kind === 'ink') {
      // ink flung in from the edges and corners, never across the middle
      const S = Math.min(W, H);
      for (let i = 0; i < 7; i++) {
        const corner = i < 4, px = corner ? (i % 2 ? W : 0) : W * (0.2 + Math.random() * 0.6), py = corner ? (i < 2 ? 0 : H) : (Math.random() < 0.5 ? 0 : H);
        if (corner) inkSpray(x, px, py, S * 0.22, W / 2 - px, H / 2 - py, 0.75); // a sprayed mist behind it, running down
        inkSplash(x, px, py, S * (corner ? 0.1 + Math.random() * 0.05 : 0.05 + Math.random() * 0.04), W / 2 - px, H / 2 - py, 0.9);
      }
    } else {
      x.strokeStyle = 'rgba(200,20,12,0.85)'; x.lineCap = 'round';
      for (let k = 0; k < 18; k++) {
        let a = (k / 18) * Math.PI * 2 + Math.random() * 0.3, px = W / 2, py = H / 2, r = 0;
        x.lineWidth = 1.5 + Math.random() * 3; x.beginPath(); x.moveTo(px, py);
        while (r < Math.max(W, H) * 0.75) { r += 20 + Math.random() * 50; a += (Math.random() - 0.5) * 0.5; x.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); }
        x.stroke();
      }
    }
  }
  // ink thrown over the whole screen (a knockout): a splash beside the body and more at the edges
  // (no strokes across the screen); they soak in and fade. at: the struck point on screen (px), dir: the blow's screen direction
  inkScreen(at = null, dir = 1, big = 1) {
    let c = this.inkC;
    if (!c) { c = this.inkC = document.createElement('canvas'); c.id = 'inkover'; document.body.appendChild(c); }
    const W = c.width = innerWidth, H = c.height = innerHeight, ctx = c.getContext('2d'), S = Math.min(W, H);
    // splashes: one where the blow landed, more flung to the edges
    if (at) { // beside the body, not over it: a sprayed mist that runs, a splash in it
      inkSpray(ctx, at[0] + dir * S * 0.2, at[1], S * 0.09 * big, dir, -0.2, 0.6);
      inkSplash(ctx, at[0] + dir * S * 0.12, at[1], S * 0.05 * big, dir, -0.2, 0.85);
    }
    for (let i = 0; i < Math.round(1 + big * 2); i++) {
      const edge = Math.random() < 0.5, x = edge ? (Math.random() < 0.5 ? 0 : W) : Math.random() * W, yy = edge ? Math.random() * H : (Math.random() < 0.5 ? 0 : H);
      inkSpray(ctx, x, yy, S * (0.1 + Math.random() * 0.06) * big, W / 2 - x, H / 2 - yy, 0.65);
      inkSplash(ctx, x, yy, S * (0.05 + Math.random() * 0.05) * big, W / 2 - x, H / 2 - yy, 0.9);
    }
    c.classList.remove('fade'); void c.offsetWidth; c.classList.add('fade');
  }
  // a red seal stamped onto the screen: 勝 or 敗 (or any glyph), with a line under it
  stamp(glyph, line = '', red = true) {
    let d = this.stampEl;
    if (!d) { d = this.stampEl = document.createElement('div'); d.id = 'stamp'; d.innerHTML = '<div class="seal"><b></b></div><p></p>'; document.body.appendChild(d); }
    d.querySelector('b').textContent = glyph; d.querySelector('p').textContent = line;
    d.classList.toggle('dark', !red);
    d.classList.remove('show'); void d.offsetWidth; d.classList.add('show');
    document.body.classList.add('stamped');
  }
  // a fighter's card in the lower third, on their side: side -1 hides it.
  // kind 'intro': glyph, name, art and their opening word; 'win': their parting word
  card(side, c = null, kind = 'intro') {
    let d = this.cardEl;
    if (!d) { d = this.cardEl = document.createElement('div'); d.id = 'card'; document.body.appendChild(d); }
    if (side < 0 || !c) { d.classList.remove('show'); return; }
    d.className = `side${side} ${kind}`;
    d.innerHTML = kind === 'intro'
      ? `<i>${c.glyph}</i><div><b>${c.name}</b><small>${c.art || ''}</small><q>${c.intro || ''}</q></div>`
      : `<div><b>${c.name}</b><q>${c.win || ''}</q></div>`;
    void d.offsetWidth; d.classList.add('show');
  }
  // the victory film's title: the winner's glyph and name brushed across the screen (null: gone)
  victory(c) {
    let d = this.vicEl;
    if (!d) { d = this.vicEl = document.createElement('div'); d.id = 'victory'; document.body.appendChild(d); }
    if (!c) { d.classList.remove('show'); return; }
    d.innerHTML = `<i>${c.glyph || ''}</i><div class="words"><b>${c.name}</b><b class="w">WINS</b></div>`;
    d.classList.remove('show'); void d.offsetWidth; d.classList.add('show');
  }
  // the screen floods with ink from its middle, holds, and clears (the victory stage is set under it)
  bloom() {
    let c = this.bloomEl;
    if (!c) { c = this.bloomEl = document.createElement('canvas'); c.id = 'bloom'; document.body.appendChild(c); }
    const W = c.width = innerWidth, H = c.height = innerHeight, ctx = c.getContext('2d'), S = Math.max(W, H);
    ctx.fillStyle = '#151312'; ctx.beginPath(); ctx.arc(W / 2, H / 2, S * 0.45, 0, 7); ctx.fill();
    for (let i = 0; i < 6; i++) { const a = Math.random() * 6.283; inkSplash(ctx, W / 2 + Math.cos(a) * S * 0.3, H / 2 + Math.sin(a) * S * 0.3, S * 0.16, Math.cos(a), Math.sin(a), 1, '21,19,18'); }
    c.classList.remove('go'); void c.offsetWidth; c.classList.add('go');
  }
  // The result, after the victory film: the heading, the choices on the left, the score in a bar along
  // the bottom with the winner's parting word under it, and ink thrown over the right of the screen.
  // o: { label, verdict, win (0 / 1), chars [a, b], wins [w0, w1], quote, items, sel, note } or null.
  result(o) {
    let d = this.resEl;
    if (!d) { d = this.resEl = document.createElement('div'); d.id = 'result'; document.body.appendChild(d); }
    if (!o) { d.classList.remove('show'); d.innerHTML = ''; return; }
    if (!d.classList.contains('show')) {
      const [a, b] = o.chars, w = o.win, tag = (i) => (o.wins[i] > o.wins[1 - i] ? 'WON' : 'LOST');
      d.innerHTML = `<canvas class="splash"></canvas><div class="big">${o.chars[w].glyph}</div>
        <div class="head"><b>RESULT</b><span>結果</span></div>
        <div class="panel"><small>${o.label}</small><em class="verdict">${o.verdict}</em><ul></ul><p class="note"></p></div>
        <div class="score"><div class="pl l ${w === 0 ? 'won' : ''}"><i>${a.glyph}</i><b>${a.name}</b></div>
          <div class="mid"><span class="t ${w === 0 ? 'won' : ''}">${tag(0)}</span><span class="n">${o.wins[0]} <i>–</i> ${o.wins[1]}</span><span class="t ${w === 1 ? 'won' : ''}">${tag(1)}</span></div>
          <div class="pl r ${w === 1 ? 'won' : ''}"><b>${b.name}</b><i>${b.glyph}</i></div></div>
        <q class="quote">${o.quote || ''}</q>`;
      // ink flung over the right of the screen, the winner's seal red and black
      const c = d.querySelector('.splash'), W = c.width = innerWidth, H = c.height = innerHeight, ctx = c.getContext('2d'), S = Math.min(W, H);
      // the spray stays at the far edge, black with one red mist through it, so it frames the winner rather than covering them
      const side = w === 0 ? 1 : -1, x0 = side > 0 ? W * 0.97 : W * 0.03;
      for (let k = 0; k < 3; k++) inkSpray(ctx, x0, H * (0.2 + k * 0.3), S * (0.14 + Math.random() * 0.05), -side * 0.25, k % 2 ? 1 : -1, // sprayed along the edge
        k === 1 ? 0.45 : 0.6, k === 1 ? '179,38,30' : '21,19,18');
      for (let k = 0; k < 2; k++) inkSplash(ctx, x0 - side * S * 0.05, H * (0.3 + k * 0.4), S * (0.04 + Math.random() * 0.03), -side, Math.random() - 0.5, 0.85, '21,19,18');
      void d.offsetWidth; d.classList.add('show');
    }
    d.querySelector('ul').innerHTML = o.items.map((t, k) => `<li class="${k === o.sel ? 'on' : ''}">${t}</li>`).join('');
    d.querySelector('.note').textContent = o.note || '';
  }
  unstamp() { this.stampEl?.classList.remove('show'); document.body.classList.remove('stamped'); }
}
