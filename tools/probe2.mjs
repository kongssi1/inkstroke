import fs from 'fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
const buf = fs.readFileSync(process.argv[2]);
const g = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const c = g.animations[0]; const m = new THREE.AnimationMixer(g); m.clipAction(c).play();
const b = {}; g.traverse((o) => { b[o.name] = o; });
const N = Math.round(c.duration * 30), out = [];
for (let i = 0; i <= N; i += 3) { m.setTime(i / 30); g.updateMatrixWorld(true); const h = b.mixamorigHips.getWorldPosition(new THREE.Vector3()), hd = b.mixamorigHead.getWorldPosition(new THREE.Vector3());
  out.push(`${i}:hips ${h.y.toFixed(0)} head ${hd.y.toFixed(0)} dz ${h.z.toFixed(0)}`); }
console.log(process.argv[2].split('/').pop(), N, '\n' + out.join(' | '));
