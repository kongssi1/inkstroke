import * as THREE from 'three';

// The ink-painting pass: the scene is drawn into a texture, then painted onto the screen as if by
// brush. Edges found in the depth become dry ink lines that wobble a little (and "boil" a few times
// a second, like hand-drawn frames); colours bleed softly into each other like wash on wet paper;
// the corners darken with an uneven ink vignette.
const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
#include <packing>
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform float cameraNear; uniform float cameraFar; uniform vec2 res; uniform float boil; uniform float amount; uniform float mono; uniform float rage;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return -perspectiveDepthToViewZ(d, cameraNear, cameraFar);
}
void main() {
  vec2 px = 1.0 / res;
  // the brush wobbles: the line is looked for a pixel or two off where it really is
  vec2 wob = (vec2(noise(vUv * 90.0 + boil * 7.3), noise(vUv * 90.0 - boil * 5.1)) - 0.5) * px * 3.0;
  vec2 uv = vUv + wob;
  float z = viewZ(uv);
  vec2 o = px * 1.6; // a brush, not a pen: lines a few pixels wide
  float zl = viewZ(uv - vec2(o.x, 0.0)), zr = viewZ(uv + vec2(o.x, 0.0));
  float zd = viewZ(uv - vec2(0.0, o.y)), zu = viewZ(uv + vec2(0.0, o.y));
  // a jump in depth relative to the distance (so far things get lines as thin as near ones)
  float e = (abs(zl - zr) + abs(zu - zd)) / max(z, 0.5);
  float line = smoothstep(0.025, 0.08, e);
  // dry brush: the line breaks up here and there
  line *= 0.55 + 0.45 * noise(vUv * vec2(260.0, 40.0) + boil);
  line *= step(z, cameraFar * 0.6); // the sky gets none
  // wash: the colour bleeds a little into its neighbours
  vec3 c = texture2D(tColor, vUv).rgb;
  vec3 b = (texture2D(tColor, vUv + vec2(2.0, 1.0) * px).rgb + texture2D(tColor, vUv - vec2(2.0, 1.0) * px).rgb
          + texture2D(tColor, vUv + vec2(-1.0, 2.0) * px).rgb + texture2D(tColor, vUv - vec2(-1.0, 2.0) * px).rgb) * 0.25;
  vec3 col = mix(c, b, 0.45 * amount);
  // ink wash comes in a few tones: the shading is stepped a little
  float lum = dot(col, vec3(0.299, 0.587, 0.114)), st = floor(lum * 6.0 + 0.5) / 6.0;
  col *= mix(1.0, st / max(lum, 0.02), 0.22 * amount);
  // pigment pools at the edges of each wash: a slight darkening where the colour changes
  col *= 1.0 - 0.12 * amount * smoothstep(0.02, 0.12, length(c - b));
  col = mix(col, vec3(0.07, 0.06, 0.055), line * 0.9 * amount);
  // paper: fine fibres and soft blotches where the wash soaked in unevenly
  col *= mix(1.0, (0.94 + 0.06 * noise(vUv * res * 0.4)) * (0.95 + 0.05 * noise(vUv * 7.0 + 3.0)), amount);
  // the great arts: the world drains to ink on paper (ink art), or burns red and black (rage art)
  float L = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 inkw = mix(vec3(0.05, 0.045, 0.04), vec3(0.97, 0.94, 0.86), smoothstep(0.18, 0.62, L));
  col = mix(col, inkw, mono);
  vec3 burn = mix(vec3(0.06, 0.0, 0.0), vec3(0.92, 0.2, 0.12), smoothstep(0.12, 0.8, L));
  col = mix(col, burn, rage);
  // the ink vignette: ragged, darker in the corners
  vec2 q = vUv - 0.5; float v = dot(q, q) * 2.0 + (noise(vUv * 6.0) - 0.5) * 0.18;
  col = mix(col, mix(vec3(0.16, 0.13, 0.11), vec3(0.12, 0.0, 0.0), rage), smoothstep(0.42 - 0.2 * (mono + rage), 0.95, v) * (0.55 * amount + 0.35 * (mono + rage)));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class InkPost {
  constructor(renderer) {
    this.renderer = renderer;
    this.on = localStorage.getItem('ink-post') !== '0';
    this.rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
    this.rt.depthTexture = new THREE.DepthTexture(1, 1);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, cameraNear: { value: 0.1 }, cameraFar: { value: 200 },
        res: { value: new THREE.Vector2(1, 1) }, boil: { value: 0 }, amount: { value: 1 }, mono: { value: 0 }, rage: { value: 0 } },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.t = 0;
  }
  setSize(w, h) {
    const pr = this.renderer.getPixelRatio();
    this.rt.setSize(Math.floor(w * pr), Math.floor(h * pr));
    this.mat.uniforms.res.value.set(w * pr, h * pr);
  }
  // the cinema of the great arts (see cine.js): drawn through the pass even when it is switched off
  cine(mono, rage) { this.mat.uniforms.mono.value = mono; this.mat.uniforms.rage.value = rage; }
  toggle() { this.on = !this.on; localStorage.setItem('ink-post', this.on ? '1' : '0'); return this.on; }
  render(scene, camera, dt = 1 / 60) {
    const u0 = this.mat.uniforms, cine = u0.mono.value + u0.rage.value > 0.001;
    if (!this.on && !cine) { this.renderer.render(scene, camera); return; }
    u0.amount.value = this.on ? 1 : 0;
    this.t += dt;
    const u = this.mat.uniforms;
    u.boil.value = Math.floor(this.t * 8) % 3; // three drawings, swapped eight times a second
    u.cameraNear.value = camera.near; u.cameraFar.value = camera.far;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quad, this.cam);
  }
}
