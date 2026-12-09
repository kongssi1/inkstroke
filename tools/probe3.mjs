// dev probe: hips/head/hands heights + feet per frame
import fs from 'fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
const buf = fs.readFileSync(process.argv[2]);
const g = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const c = g.animations[0]; const m = new THREE.AnimationMixer(g); m.clipAction(c).play();
const b = {}; g.traverse((o) => { b[o.name.replace('mixamorig','')] = o; });
const N = Math.round(c.duration * 30);
const P = (n) => b[n].getWorldPosition(new THREE.Vector3());
for (let i = 0; i <= N; i += 4) { m.setTime(Math.min(c.duration, i / 30)); g.updateMatrixWorld(true);
  const h = P('Hips'), hd = P('Head'), lh = P('LeftHand'), rh = P('RightHand'), lf = P('LeftFoot'), rf = P('RightFoot');
  console.log(i, 'hips', h.y.toFixed(0), 'head', hd.y.toFixed(0), 'Lhand', lh.y.toFixed(0), lh.z.toFixed(0), 'Rhand', rh.y.toFixed(0), rh.z.toFixed(0), 'Lfoot', lf.x.toFixed(0), lf.z.toFixed(0), 'Rfoot', rf.x.toFixed(0), rf.z.toFixed(0)); }
