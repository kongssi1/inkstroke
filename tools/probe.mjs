import fs from 'fs';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
const buf = fs.readFileSync(process.argv[2]);
const g = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const names = []; g.traverse((o) => names.push(o.name));
console.log(names.join(' '));
const c = g.animations[0]; console.log(c.name, c.duration, c.tracks.length, c.tracks.slice(0, 4).map((t) => t.name + ':' + t.times.length));
