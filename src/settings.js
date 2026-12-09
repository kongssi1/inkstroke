// The settings screen: key bindings for the three key profiles (one player alone, and the two
// players sharing a keyboard), plus the ink painting and the sound.
import { ACTIONS, keysFor, bindKey, resetKeys, keyName } from './input.js';

const TABS = [['solo', '1 PLAYER'], ['p1', '2P · PLAYER 1'], ['p2', '2P · PLAYER 2']];
const LABEL = {
  left: 'Move left', right: 'Move right', up: 'Up · sidestep in', down: 'Down · crouch / sidestep out',
  b0: '1 · left hand', b1: '2 · right hand', b2: '3 · left foot', b3: '4 · right foot', special: 'Ink art',
};
// keys the game keeps for itself (menus, pause, sound, ink painting)
const RESERVED = ['Escape', 'Tab', 'KeyM', 'KeyV', 'Enter', 'Backspace', 'MetaLeft', 'MetaRight', 'ContextMenu'];

export class Settings {
  // opts: { post, music, sfx, back() }
  constructor(opts) {
    this.o = opts; this.el = document.getElementById('settings');
    this.tab = 0; this.row = 0; this.wait = false; this.msg = '';
    this.el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]'), r = e.target.closest('[data-row]');
      if (t) { this.tab = +t.dataset.tab; this.render(); }
      else if (r) { this.row = +r.dataset.row; this.ok(); }
    });
    this.el.addEventListener('mousemove', (e) => {
      const r = e.target.closest('[data-row]');
      if (r && !this.wait && +r.dataset.row !== this.row) { this.row = +r.dataset.row; this.render(); }
    });
  }
  get rows() { return [...ACTIONS, 'ink', 'sound', 'reset', 'back']; }
  open() { this.wait = false; this.msg = ''; this.row = 0; this.el.classList.remove('hidden'); this.render(); }
  close() { this.wait = false; this.el.classList.add('hidden'); }
  // a key while the screen is up; true if it was taken
  key(code) {
    if (this.wait) {
      if (code === 'Escape') { this.wait = false; this.msg = ''; }
      else if (RESERVED.includes(code) || code.startsWith('F')) this.msg = `${keyName(code)} is kept by the game · pick another`;
      else { bindKey(TABS[this.tab][0], this.rows[this.row], code); this.wait = false; this.msg = ''; this.o.sfx.block(0); }
      this.render(); return true;
    }
    const n = this.rows.length;
    if (code === 'ArrowUp' || code === 'KeyW') this.row = (this.row + n - 1) % n;
    else if (code === 'ArrowDown' || code === 'KeyS') this.row = (this.row + 1) % n;
    else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowRight' || code === 'KeyD') {
      const d = code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1, r = this.rows[this.row];
      if (r === 'ink' || r === 'sound') this.ok();
      else this.tab = (this.tab + TABS.length + d) % TABS.length;
    } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') this.ok();
    else if (code === 'Escape' || code === 'Backspace') this.o.back();
    else return false;
    this.render(); return true;
  }
  ok() {
    const r = this.rows[this.row];
    if (ACTIONS.includes(r)) { this.wait = true; this.msg = ''; }
    else if (r === 'ink') this.o.post.toggle();
    else if (r === 'sound') { const m = this.o.music.toggleMute(); this.o.sfx.setMuted(m); }
    else if (r === 'reset') { resetKeys(); this.msg = 'keys back to the defaults'; }
    else if (r === 'back') { this.o.back(); return; }
    this.render();
  }
  render() {
    const prof = TABS[this.tab][0];
    const tabs = TABS.map(([, n], i) => `<span data-tab="${i}" class="${i === this.tab ? 'on' : ''}">${n}</span>`).join('');
    const rows = this.rows.map((r, i) => {
      const on = i === this.row ? ' on' : '';
      if (ACTIONS.includes(r)) {
        const keys = this.wait && on ? '<b class="wait">press a key…</b>' : keysFor(prof, r).map((c) => `<b>${keyName(c)}</b>`).join(' ') || '<b class="none">—</b>';
        return `<li data-row="${i}" class="${on}"><span>${LABEL[r]}</span><span class="k">${keys}</span></li>`;
      }
      const val = r === 'ink' ? (this.o.post.on ? 'ON' : 'OFF') : r === 'sound' ? (this.o.music.muted ? 'OFF' : 'ON') : '';
      const name = { ink: 'Ink painting', sound: 'Sound', reset: 'Reset keys to default', back: 'Back' }[r];
      return `<li data-row="${i}" class="${on} opt${r === 'ink' ? ' gap' : ''}"><span>${name}</span><span class="k">${val ? `<i>◂</i> ${val} <i>▸</i>` : ''}</span></li>`;
    }).join('');
    const hint = this.wait ? 'press the new key · Esc cancel' : '↑↓ choose · ←→ player · Enter change · Esc back';
    this.el.innerHTML = `<h2>SETTINGS <span class="hz">設定</span></h2><div class="tabs">${tabs}</div><ul>${rows}</ul>
      <p class="msg">${this.msg || '&nbsp;'}</p><p class="hint">${hint} · gamepads: X Y A B, RB ink art</p>`;
  }
}
