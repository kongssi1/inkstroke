// Online duels: two browsers joined peer to peer (WebRTC). PeerJS's public broker only introduces
// them (a 4-letter room code is the host's peer id); after that every message goes directly between
// the two players.
//
// The duel runs in lockstep: each side sends its input for frame f + DELAY and steps frame f only
// once both inputs for f are in, so both simulations take exactly the same inputs on the same frames.
import Peer from 'peerjs';

const PREFIX = 'inkstroke-duel-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const DELAY = 4; // input delay in frames (~67 ms): hides a typical ping

const MAX_AHEAD = 600; // frames of their input we will hold before we have used them
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// the messages a peer may send, and the exact shape of each
function valid(d, chars) {
  if (!d || typeof d !== 'object' || Array.isArray(d) || typeof d.t !== 'string') return false;
  const M = 1e7, F = 1e9;
  switch (d.t) {
    case 'ping': case 'pong': return num(d.at);
    case 'i': return int(d.m, 0, M) && int(d.f, -16, F) && Array.isArray(d.k) && d.k.length >= 1 && d.k.length <= 8 && d.k.every((k) => int(k, 0, 2047));
    case 'h': return int(d.m, 0, M) && int(d.f, 0, F) && num(d.h);
    case 'pick': return int(d.c, 0, chars - 1);
    case 'go': return int(d.p1, 0, chars - 1) && int(d.p2, 0, chars - 1) && int(d.m, 0, M);
    case 'again': return true;
    default: return false;
  }
}

export class Net {
  constructor() {
    this.peer = null; this.conn = null; this.host = false; this.on = {};
    this.match = 0; this.remote = new Map(); this.ping = 0; this.chars = 4; // (main sets the roster size)
  }
  emit(ev, ...a) { this.on[ev]?.(...a); }
  // host a room: calls back with its code, then 'open' once the guest has joined
  hostRoom() {
    this.close(); this.host = true;
    const code = Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');
    this.peer = new Peer(PREFIX + code);
    this.peer.on('open', () => this.emit('code', code));
    this.peer.on('connection', (c) => { if (this.conn) { c.close(); return; } this.bind(c); });
    this.peer.on('error', (e) => { if (e.type === 'unavailable-id') this.hostRoom(); else this.emit('error', e.type || String(e)); });
  }
  joinRoom(code) {
    this.close(); this.host = false;
    this.peer = new Peer();
    this.peer.on('open', () => this.bind(this.peer.connect(PREFIX + code.toUpperCase(), { reliable: true })));
    this.peer.on('error', (e) => this.emit('error', e.type === 'peer-unavailable' ? 'no room with that code' : e.type || String(e)));
  }
  bind(c) {
    this.conn = c;
    c.on('open', () => { this.emit('open'); this.pingT = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 1000); });
    c.on('data', (d) => this.recv(d));
    c.on('close', () => this.emit('close'));
    c.on('error', () => this.emit('close'));
  }
  send(o) { if (this.conn?.open) this.conn.send(o); }
  // everything from the other side is checked before it is used: a tampered client can send
  // anything, so a message that is not exactly the shape we send is dropped
  recv(d) {
    if (!valid(d, this.chars)) return;
    if (d.t === 'ping') return this.send({ t: 'pong', at: d.at });
    if (d.t === 'pong') { this.ping = Math.round(performance.now() - d.at); return; }
    if (d.t === 'i') {
      if (d.m !== this.match || this.remote.size > MAX_AHEAD) return; // (flooding far-off frames is ignored)
      for (let k = 0; k < d.k.length; k++) this.remote.set(d.f + k, d.k[k]);
      return;
    }
    this.emit(d.t, d);
  }
  // a new duel: frame 0 again; the first DELAY frames carry no input
  startMatch(match) {
    this.match = match; this.remote.clear(); this.sent = [];
    for (let f = 0; f < DELAY; f++) this.remote.set(f, 0);
  }
  // send our input for frame f (with the last few again, in case one is late: they are tiny)
  sendInput(f, k) {
    this.sent.push(k); if (this.sent.length > 6) this.sent.shift();
    this.send({ t: 'i', m: this.match, f: f - this.sent.length + 1, k: this.sent });
  }
  close() {
    clearInterval(this.pingT);
    try { this.conn?.close(); } catch { /* already gone */ }
    try { this.peer?.destroy(); } catch { /* already gone */ }
    this.conn = null; this.peer = null;
  }
  get open() { return !!this.conn?.open; }
}
