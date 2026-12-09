const BLOCK_DEFAULT = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];

// Key profiles. Four limbs, laid out like the numpad: 7 8 / 4 5.
//   solo: one player at the keyboard (WASD or the arrows, U I / J K or the numpad)
//   p1 / p2: two players sharing one keyboard
export const PROFILES = {
  solo: {
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
    b: [['Numpad7', 'KeyU'], ['Numpad8', 'KeyI'], ['Numpad4', 'KeyJ'], ['Numpad5', 'KeyK']], special: ['Space'], pad: 0,
  },
  p1: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    b: [['KeyR'], ['KeyT'], ['KeyF'], ['KeyG']], special: ['Space'], pad: 0,
  },
  p2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    b: [['Numpad7', 'KeyU'], ['Numpad8', 'KeyI'], ['Numpad4', 'KeyJ'], ['Numpad5', 'KeyK']], special: ['Numpad0', 'NumpadEnter', 'KeyO'], pad: 1,
  },
};
const keysOf = (P) => [...P.left, ...P.right, ...P.up, ...P.down, ...P.b.flat(), ...P.special];

// ---- key rebinding (the settings screen). An action is 'left' / 'right' / 'up' / 'down' / 'b0'..'b3' /
// 'special'; its keys are a list (the first is the one shown). Changes live in localStorage.
const DEFAULTS = JSON.parse(JSON.stringify(PROFILES));
export const ACTIONS = ['left', 'right', 'up', 'down', 'b0', 'b1', 'b2', 'b3', 'special'];
const slot = (P, a) => (a[0] === 'b' && a.length === 2 ? P.b[+a[1]] : P[a]);
const setSlot = (P, a, v) => { if (a[0] === 'b' && a.length === 2) P.b[+a[1]] = v; else P[a] = v; };
export const keysFor = (profile, a) => slot(PROFILES[profile], a);
function saveKeys() {
  const o = {};
  for (const k in PROFILES) { o[k] = {}; for (const a of ACTIONS) o[k][a] = slot(PROFILES[k], a); }
  localStorage.setItem('ink-keys', JSON.stringify(o));
}
// bind one key to an action: it becomes the action's only key, and leaves any other action of this
// profile that had it (two actions on one key would fight)
export function bindKey(profile, a, code) {
  const P = PROFILES[profile];
  for (const o of ACTIONS) setSlot(P, o, slot(P, o).filter((c) => c !== code));
  setSlot(P, a, [code]);
  saveKeys();
}
export function resetKeys() {
  for (const k in DEFAULTS) for (const a of ACTIONS) setSlot(PROFILES[k], a, [...slot(DEFAULTS[k], a)]);
  localStorage.removeItem('ink-keys');
}
try {
  const o = JSON.parse(localStorage.getItem('ink-keys') || 'null');
  if (o) for (const k in o) if (PROFILES[k]) for (const a of ACTIONS) if (Array.isArray(o[k][a])) setSlot(PROFILES[k], a, o[k][a]);
} catch { /* a broken save: the defaults stand */ }
// a key's name as printed on the keycap
export function keyName(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6).replace('Enter', '↵').replace('Add', '+').replace('Subtract', '−');
  return { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift',
    ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt', Semicolon: ';', Quote: "'", Comma: ',',
    Period: '.', Slash: '/', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Enter: 'Enter' }[code] || code;
}

// Gamepad (standard mapping): d-pad or left stick to move; X / Y / A / B = 1 / 2 / 3 / 4
// (Square / Triangle / Cross / Circle), RB = ink art.
const PAD_B = [2, 3, 0, 1], PAD_SPECIAL = 5;
function padState(i) {
  const g = navigator.getGamepads?.()[i];
  if (!g) return null;
  const btn = (k) => !!g.buttons[k]?.pressed;
  const ax = g.axes[0] || 0, ay = g.axes[1] || 0;
  return {
    left: btn(14) || ax < -0.5, right: btn(15) || ax > 0.5, up: btn(12) || ay < -0.5, down: btn(13) || ay > 0.5,
    b: PAD_B.map(btn), special: btn(PAD_SPECIAL), start: btn(9), back: btn(8),
  };
}

export class Input {
  constructor(target) {
    this.down = new Set(); this.pressed = new Set();
    // per profile: when its down key went down, and whether another of its keys was pressed since
    this.tap = {}; for (const k in PROFILES) this.tap[k] = { t: 0, dirty: false, out: false };
    this.pad = [null, null]; // last gamepad states (for edges)
    this.padTap = [{ t: 0, dirty: false }, { t: 0, dirty: false }];
    addEventListener('keydown', (e) => {
      const typing = document.activeElement?.tagName === 'INPUT';
      if (!typing && (BLOCK_DEFAULT.includes(e.code) || e.code.startsWith('Numpad') || Object.values(PROFILES).some((P) => keysOf(P).includes(e.code)))) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code); this.pressed.add(e.code);
      for (const [k, P] of Object.entries(PROFILES)) {
        const s = this.tap[k];
        if (P.down.includes(e.code)) { s.t = performance.now(); s.dirty = false; } else if (keysOf(P).includes(e.code)) s.dirty = true;
      }
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      // a quick tap of down (with nothing else pressed meanwhile) is a sidestep toward the camera
      for (const [k, P] of Object.entries(PROFILES)) {
        const s = this.tap[k];
        if (P.down.includes(e.code) && !s.dirty && performance.now() - s.t < 170) s.out = true;
      }
    });
    addEventListener('blur', () => { this.down.clear(); });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  has(codes) { return codes.some((c) => this.down.has(c)); }
  hit(codes) { return codes.some((c) => this.pressed.has(c)); }
  // Read one player's fighting input (a key profile plus a gamepad) and consume its one-shot presses.
  // 'any': one player alone (every mode but 2P): the solo keys, both 2P key sets and both gamepads all
  // drive the one fighter. `skip`: keys the mode keeps for itself (training's R and G).
  read(profile = 'solo', skip = null) {
    const names = profile === 'any' ? ['solo', 'p1', 'p2'] : [profile];
    const pads = profile === 'any' ? [0, 1] : [PROFILES[profile].pad];
    const ok = (codes) => (skip ? codes.filter((c) => !skip.includes(c)) : codes);
    const r = { left: false, right: false, up: false, down: false, b: [false, false, false, false], ssIn: false, ssOut: false, special: false };
    for (const n of names) {
      const P = PROFILES[n];
      r.left ||= this.has(ok(P.left)); r.right ||= this.has(ok(P.right)); r.up ||= this.has(ok(P.up)); r.down ||= this.has(ok(P.down));
      P.b.forEach((k, i) => { r.b[i] ||= this.hit(ok(k)); });
      r.ssIn ||= this.hit(ok(P.up)); r.ssOut ||= this.tap[n].out; r.special ||= this.hit(ok(P.special));
    }
    // the gamepads: held directions, and buttons on the frame they go down
    for (const i of pads) {
      const g = padState(i), o = this.pad[i], pt = this.padTap[i];
      if (!g) continue;
      const edge = (now, was) => now && !was;
      r.left ||= g.left; r.right ||= g.right; r.up ||= g.up; r.down ||= g.down;
      g.b.forEach((v, k) => { if (edge(v, o?.b[k])) r.b[k] = true; });
      if (edge(g.special, o?.special)) r.special = true;
      if (edge(g.up, o?.up)) r.ssIn = true;
      if (edge(g.down, o?.down)) { pt.t = performance.now(); pt.dirty = false; }
      if (g.b.some((v, k) => edge(v, o?.b[k])) || g.left || g.right) pt.dirty = true;
      if (!g.down && o?.down && !pt.dirty && performance.now() - pt.t < 170) r.ssOut = true;
      this.pad[i] = g;
    }
    for (const n of names) { for (const c of keysOf(PROFILES[n])) this.pressed.delete(c); this.tap[n].out = false; }
    return r;
  }
  consume() { this.pressed.clear(); for (const k in this.tap) this.tap[k].out = false; }
  // menu navigation from the gamepads: the buttons that went down since the last call
  menuEdges() {
    const out = [];
    for (let i = 0; i < 2; i++) {
      const g = padState(i), o = this.pad[i];
      if (!g) continue;
      const e = (k) => g[k] && !o?.[k];
      if (e('left')) out.push('left'); if (e('right')) out.push('right'); if (e('up')) out.push('up'); if (e('down')) out.push('down');
      if ((g.b[2] && !o?.b[2]) || e('start')) out.push('ok');
      if ((g.b[3] && !o?.b[3]) || e('back')) out.push('back');
      this.pad[i] = g;
    }
    return out;
  }
}

// Inputs travel over the network packed into one number.
const BITS = ['left', 'right', 'up', 'down', 'ssIn', 'ssOut', 'special'];
export function packInput(r) {
  let k = 0;
  BITS.forEach((n, i) => { if (r[n]) k |= 1 << i; });
  r.b.forEach((v, i) => { if (v) k |= 1 << (7 + i); });
  return k;
}
export function unpackInput(k) {
  const r = { b: [0, 1, 2, 3].map((i) => !!(k & (1 << (7 + i)))), cmd: null };
  BITS.forEach((n, i) => { r[n] = !!(k & (1 << i)); });
  return r;
}
// the one-shot parts of an input (presses), as bits: they wait while the game cannot take them
export const EDGE_MASK = (1 << 4) | (1 << 5) | (1 << 6) | (0xf << 7);
