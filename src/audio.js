// Procedural sound effects with WebAudio (no asset files).
export class Sfx {
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    this.ctx = new C();
    const comp = this.ctx.createDynamicsCompressor();
    this.master = this.ctx.createGain(); this.master.gain.value = localStorage.getItem('ink-mute') === '1' ? 0 : 0.55;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.nb = buf;
  }
  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.55; }
  noise(dur, type, f0, f1, gain, q = 1, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.nb;
    const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(g).connect(this.dest || this.master);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }
  tone(type, f0, f1, dur, gain, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.dest || this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  swoosh(p = 1) { this.noise(0.2 + 0.08 * p, 'bandpass', 500 * p, 3000 * p, 0.32, 1.2); }
  // w: 0 light, 1 medium, 2 heavy (true = heavy, for older calls)
  hit(w) {
    if (w === true) w = 2; else if (!w) w = 0;
    this.tone('sine', 150 + w * 10, 40, 0.18 + w * 0.09, 0.55 + w * 0.25);
    this.noise(0.07 + w * 0.02, 'highpass', 2800 - w * 400, 900, 0.35 + w * 0.08);
    this.noise(0.14 + w * 0.1, 'lowpass', 1300, 140, 0.45 + w * 0.15);
    if (w >= 2) { this.tone('sine', 72, 32, 0.5, 0.9); this.noise(0.35, 'lowpass', 600, 60, 0.6); } // body-deep thud
  }
  // a dry wooden clack, clearly not a hit
  block(w = 0) {
    this.noise(0.05, 'bandpass', 1900, 1200, 0.7, 4);
    this.tone('triangle', 640, 520, 0.09, 0.35);
    this.tone('square', 1250, 1150, 0.04, 0.08);
    if (w >= 2) this.tone('sine', 110, 60, 0.18, 0.4);
  }
  clash() {
    for (const f of [1400, 2100, 2950, 3700]) this.tone('triangle', f, f * 0.98, 0.6, 0.12);
    this.noise(0.12, 'highpass', 5000, 2000, 0.5);
  }
  parry() {
    this.tone('sine', 2400, 2380, 1.0, 0.22);
    this.tone('sine', 3620, 3600, 0.8, 0.12);
    this.tone('triangle', 1210, 1200, 0.6, 0.12);
    this.noise(0.45, 'bandpass', 5000, 400, 0.3, 2);
  }
  drum() { this.tone('sine', 95, 45, 0.6, 1); this.noise(0.1, 'lowpass', 500, 100, 0.7); }
  gong() { for (const f of [68, 102, 137, 205, 290]) this.tone('sine', f, f * 0.99, 3.2, 0.2); this.noise(0.6, 'lowpass', 900, 100, 0.3); }
  // ---- the victory: its own drums and music. Everything of it goes through one bus, so that it can
  // be cut off at once (the next match, the title).
  taiko(delay = 0, big = 1) { this.tone('sine', 120 * (big > 1 ? 0.8 : 1), 42, 0.8 * big, 1.1, delay); this.noise(0.12, 'lowpass', 700, 120, 0.8 * big, 1, delay); }
  shime(delay = 0) { this.tone('triangle', 420, 260, 0.09, 0.35, delay); this.noise(0.05, 'bandpass', 2500, 1800, 0.35, 2, delay); }
  shimmer(delay = 0) { this.noise(2.2, 'highpass', 6000, 9000, 0.22, 0.7, delay); this.noise(1.4, 'bandpass', 3200, 5000, 0.15, 1.5, delay); }
  rise(dur = 0.6, delay = 0) { this.noise(dur, 'bandpass', 300, 5000, 0.35, 2, delay); }
  // a plucked string (koto), and a breathy flute
  pluck(f, delay = 0, g = 0.22) { this.tone('triangle', f, f * 0.997, 1.6, g, delay); this.tone('sine', f * 2, f * 2, 0.5, g * 0.35, delay); this.noise(0.03, 'bandpass', f * 4, f * 3, g * 0.6, 4, delay); }
  flute(f, dur, delay = 0, g = 0.12) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), gn = c.createGain();
    o.type = 'sine'; o.frequency.value = f; lfo.frequency.value = 5.2; lg.gain.value = f * 0.012; lfo.connect(lg).connect(o.frequency);
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(g, t + 0.12); gn.gain.setValueAtTime(g, t + dur * 0.7); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(this.dest || this.master); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    this.noise(dur, 'bandpass', f * 2, f * 2, g * 0.25, 6, delay);
  }
  bus() {
    if (!this.ctx) return null;
    if (!this.vbus) { this.vbus = this.ctx.createGain(); this.vbus.connect(this.master); }
    return this.vbus;
  }
  // the victory theme, over the film (T seconds): drums rolling up, a koto line in the minor
  // pentatonic over the taiko, the flute on top, and at the end (fin) the great hit and a long drone.
  // then loop() keeps a quiet koto going under the result screen until stopVictory()
  victoryTheme(T, fin) {
    this.init(); if (!this.ctx) return;
    this.stopVictory(); const b = this.bus(); b.gain.cancelScheduledValues(this.ctx.currentTime); b.gain.setValueAtTime(0.9, this.ctx.currentTime);
    this.dest = b;
    const D = 146.8, sc = [1, 1.189, 1.335, 1.498, 1.782, 2, 2.378, 2.67, 2.997, 3.564]; // D minor pentatonic
    const n = (i) => D * sc[i];
    const beat = 0.42;
    for (let i = 0; i < 8; i++) this.shime(i * 0.07 * (1 - i / 12)); // the roll in
    for (let k = 0; k * beat < fin - 0.2; k++) { // the taiko under it all, a heavier stroke on each bar
      const t = 0.6 + k * beat; if (t > fin - 0.15) break;
      if (k % 4 === 0) this.taiko(t, 1.2); else if (k % 4 === 2) this.taiko(t, 0.8); else this.shime(t);
      if (k % 8 === 7) this.shime(t + beat / 2);
    }
    const line = [4, 5, 7, 5, 4, 3, 2, 3, 4, 7, 8, 7, 9, 8, 7, 5]; // the koto
    line.forEach((i, k) => { const t = 0.6 + k * beat; if (t < fin - 0.3) this.pluck(n(i), t, 0.2); });
    const fl = [[7, 1.6], [8, 0.8], [9, 2.4], [8, 0.8], [7, 1.6]]; // the flute
    let ft = 0.6 + beat * 4; for (const [i, d] of fl) { if (ft + d > fin) break; this.flute(n(i) * 2, d * beat * 2.4, ft, 0.1); ft += d * beat * 2.4; }
    this.rise(0.8, fin - 0.8);
    // the end of the film: the great hit, the gong, a shimmer, and a drone that holds
    this.taiko(fin, 2); this.taiko(fin + 0.12, 1.4);
    for (const f of [68, 102, 137, 205, 290]) this.tone('sine', f, f * 0.99, 4.5, 0.22, fin);
    this.shimmer(fin);
    [0, 2, 4, 5].forEach((i, k) => this.pluck(n(i) * 2, fin + 0.08 + k * 0.06, 0.18));
    this.tone('sine', D / 2, D / 2, T - fin + 4, 0.12, fin); this.tone('sine', D * 0.75, D * 0.75, T - fin + 4, 0.06, fin);
    this.dest = null;
    clearTimeout(this.vLoopT); this.vLoopT = setTimeout(() => this.loop(), (fin + 3.5) * 1000);
  }
  loop() {
    if (!this.ctx || !this.vbus) return;
    this.dest = this.vbus;
    const D = 146.8, sc = [1, 1.189, 1.335, 1.498, 1.782, 2, 2.378];
    [0, 2, 4, 5, 4, 2, 3, 1].forEach((i, k) => this.pluck(D * sc[i], k * 0.6, 0.1));
    this.taiko(0, 0.5); this.taiko(2.4, 0.4);
    this.tone('sine', D / 2, D / 2, 5, 0.06);
    this.dest = null;
    this.vLoopT = setTimeout(() => this.loop(), 4800);
  }
  stopVictory() {
    clearTimeout(this.vLoopT);
    if (!this.vbus) return;
    const t = this.ctx.currentTime; this.vbus.gain.cancelScheduledValues(t); this.vbus.gain.setValueAtTime(this.vbus.gain.value, t); this.vbus.gain.linearRampToValueAtTime(0, t + 0.4);
    this.vbus = null; // (a fresh bus next time: the old one's scheduled notes fade out with it)
  }
  special() { this.noise(0.5, 'bandpass', 200, 4000, 0.4, 3); this.tone('sawtooth', 60, 220, 0.5, 0.15); }
}

// Background music: one looping track per stage (public/music, from Pixabay; see CREDITS.txt).
// Tracks cross-fade; the duel's tension speeds the music up a touch; a knockout drags it down
// like a tape slowing; the pause menu muffles it.
const BASE_VOL = 0.42;
// where each victory track starts (seconds): straight into its strongest part
export const WIN_HIT = 141.22; // victory.mp3: the closing hit of its climax (found by onset), laid under VICTORY
const WIN_AT = {};
export class Music {
  constructor() {
    this.tracks = {}; this.cur = null; this.want = null;
    this.tense = 0; this.koT = 0; this.duck = 1; this.muted = localStorage.getItem('ink-mute') === '1';
    // browsers refuse to play sound before the player touches the page: start on the first touch
    const kick = () => { if (this.cur?.paused && !this.muted) this.cur.play().catch(() => {}); };
    addEventListener('keydown', kick); addEventListener('pointerdown', kick);
  }
  el(name) {
    if (!this.tracks[name]) {
      const a = new Audio(`${import.meta.env.BASE_URL}music/${name}.mp3`);
      a.loop = true; a.preload = 'auto'; a.volume = 0; a.v = 0;
      this.tracks[name] = a;
    }
    return this.tracks[name];
  }
  // now: cut straight in (the victory) rather than fading up
  // at: where in the track to start (the victory: timed so its climax ends on the name)
  play(name, now = false, at = null) {
    if (this.want === name && at == null) return;
    this.want = name;
    const a = this.el(name);
    if (this.cur !== a || at != null) { a.currentTime = Math.max(0, at ?? WIN_AT[name] ?? 0); this.cur = a; }
    if (now) { this.koT = 0; this.tense = 0; for (const t of Object.values(this.tracks)) if (t !== a) { t.v = 0; t.volume = 0; t.pause(); } a.v = BASE_VOL; a.playbackRate = 1; }
    if (!this.muted) a.play().catch(() => {});
  }
  setTension(v) { this.tense = v; }
  // keep the playing track on time: a cut hides the jump (the victory film's slow-motion drifts it)
  sync(name, t) { const a = this.tracks[name]; if (a && a === this.cur && Math.abs(a.currentTime - t) > 0.06) a.currentTime = Math.max(0, t); }
  stop() { this.want = null; this.cur = null; } // (all tracks fade out)
  ko() { this.koT = 1.6; }
  setDuck(v) { this.duck = v; }
  toggleMute() {
    this.muted = !this.muted; localStorage.setItem('ink-mute', this.muted ? '1' : '0');
    if (this.muted) for (const a of Object.values(this.tracks)) a.pause();
    else this.cur?.play().catch(() => {});
    return this.muted;
  }
  update(dt) {
    if (this.koT > 0) this.koT -= dt;
    for (const a of Object.values(this.tracks)) {
      const target = a === this.cur && !this.muted ? BASE_VOL * this.duck * (0.85 + 0.15 * this.tense) * (this.koT > 0 ? 0.6 : 1) : 0;
      a.v += (target - a.v) * Math.min(1, dt * (target > a.v ? 1.5 : 2.5)); // in slowly, out a bit faster
      a.volume = Math.max(0, Math.min(1, a.v));
      if (a !== this.cur && a.v < 0.005 && !a.paused) a.pause();
      if (a === this.cur) {
        // a knockout: the music drags down like a slowing tape, then comes back up
        const rate = this.want === 'victory' ? 1 : this.koT > 0.9 ? 0.55 : this.koT > 0 ? 0.55 + 0.45 * (1 - this.koT / 0.9) : 1 + 0.06 * this.tense;
        a.preservesPitch = this.koT <= 0;
        a.playbackRate += (rate - a.playbackRate) * Math.min(1, dt * (this.koT > 0.9 ? 6 : 2));
      }
    }
  }
}
