import fs from 'fs';
const { MOVES } = await import('../src/moves.js');
const mc = JSON.parse(fs.readFileSync('src/mocap.json', 'utf8'));
const C = mc.clips || mc, map = mc.moves || mc.map || {};
const KICK_Y = { high: 1.42, mid: 1.0, smid: 0.9, low: 0.22 }, PUNCH_Y = { high: 1.5, mid: 1.15, smid: 1.0, low: 0.4 };
const rows = [];
for (const [id, key] of Object.entries(map)) {
  const m = MOVES[id], c = C[key]; if (!m || !c || !c.frames || c.loop) continue;
  const f = c.frames[c.imp] || {}, k = c.kick;
  let d = 0; if (k && !k.up) { const want = m.aimY ?? (k.arm ? PUNCH_Y : KICK_Y)[m.height] ?? 1; d = Math.atan2(want - k.hy, k.hd) - Math.atan2(k.ty - k.hy, k.hd); }
  rows.push([id, key.split('|')[0], m.height, m.crouch ? 'CR' : '', 'hipY', f.y?.toFixed(2), 'toeY', k?.ty?.toFixed(2), 'pitch', Math.round(d * 57.3)]);
}
rows.sort((a, b) => Math.abs(b[9]) - Math.abs(a[9]));
for (const r of rows) console.log(r.join(' '));
