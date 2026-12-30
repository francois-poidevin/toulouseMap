// Procedural low/high polygon models, all drawn with InstancedMesh. Local axes: +x forward, +y up, base at y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../proj.js';

const col = new THREE.Color();
export function paint(g, hex) {
  g = g.index ? g.toNonIndexed() : g; col.set(hex);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
export const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex);
const cyl = (r0, r1, h, seg, x, y, z, hex) => paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), hex);
const wheel = (r, x, z, seg) => paint(new THREE.CylinderGeometry(r, r, .28, seg).rotateX(Math.PI / 2).translate(x, r, z), '#16171a');
const merge = parts => mergeGeometries(parts);

// tree of crown radius 1; hi: trunk + clustered displaced blobs, lo: one octahedron
export function tree(hi) {
  if (!hi) return paint(new THREE.OctahedronGeometry(1, 0).scale(1, 1.15, 1).translate(0, 1.7, 0), '#ffffff');
  const rnd = mulberry32(5), parts = [cyl(.16, .1, 1.4, 6, 0, 0, 0, '#6b4a32')];
  for (const [x, y, z, r] of [[0, 1.8, 0, .85], [.45, 1.5, .2, .55], [-.4, 1.55, -.3, .6], [.1, 2.35, -.15, .55], [-.25, 1.95, .45, .5]]) {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, seen = new Map();
    for (let i = 0; i < p.count; i++) { const k = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3); let f = seen.get(k); if (!f) seen.set(k, f = .82 + rnd() * .36); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
    g.computeVertexNormals(); parts.push(paint(g.translate(x, y, z), '#ffffff'));
  }
  return merge(parts);
}

// vehicles: body parts are white (tinted per instance); glass/wheels keep their own colour
export const VEH = { car: [4.3, 1.8], van: [5.2, 2], bus: [11, 2.5], truck: [8, 2.5] };
export function vehicle(type, hi) {
  const [L, W] = VEH[type];
  if (!hi) return merge([box(L, type === 'car' ? 1 : 2.4, W, 0, .3, 0, '#ffffff')]);
  const p = [];
  for (const x of [-L * .32, L * .32]) for (const z of [-W / 2, W / 2]) p.push(wheel(type === 'car' ? .34 : .48, x, z, 10));
  if (type === 'car') p.push(box(L, .6, W, 0, .35, 0, '#ffffff'), box(2.3, .5, W * .9, -.25, .95, 0, '#26364c'), box(1.6, .08, W * .86, -.3, 1.45, 0, '#ffffff'));
  else if (type === 'van') p.push(box(L, .9, W, 0, .4, 0, '#ffffff'), box(L * .8, 1, W * .96, -.4, 1.3, 0, '#ffffff'), box(.1, .7, W * .9, L * .31, 1.4, 0, '#26364c'));
  else if (type === 'bus') p.push(box(L, 1, W, 0, .45, 0, '#ffffff'), box(L - .3, 1, W * .98, 0, 1.45, 0, '#26364c'), box(L, .5, W, 0, 2.45, 0, '#ffffff'));
  else p.push(box(5.2, 2.9, W, -1.2, .6, 0, '#d8d8d4'), box(2.2, 1.9, W * .95, 2.7, .5, 0, '#ffffff'), box(.1, .8, W * .85, 3.8, 1.4, 0, '#26364c'));
  return merge(p);
}
// head / tail lamps, emissive (drawn with an unlit HDR material)
export function lamps(type, front) {
  const [L, W] = VEH[type], x = front ? L / 2 + .03 : -L / 2 - .03;
  return mergeGeometries([-1, 1].map(s => new THREE.BoxGeometry(.08, .18, .4).translate(x, .75, s * W * .32)));
}
const railSize = type => [{ loco: 17, coach: 18, tgvhead: 18, tgv: 18, wagon: 14, flat: 14, metro: 13 }[type], type === 'metro' ? 2.3 : 2.9];
// lit window panes on both sides, over the dark window band (passenger cars only; locomotives and freight: null)
export function trainWindows(type) {
  if (!['coach', 'tgv', 'metro'].includes(type)) return null;
  const [L, W] = railSize(type), p = [];
  for (let x = -L / 2 + 1.5; x <= L / 2 - 1.5; x += 1.4) for (const s of [-1, 1]) p.push(new THREE.BoxGeometry(.95, .6, .04).translate(x, 2.55, s * (W / 2 + .05)));
  return mergeGeometries(p);
}
export function trainLamps(type) { // the two headlights of a leading unit
  const [L, W] = railSize(type);
  return mergeGeometries([-1, 1].map(s => new THREE.BoxGeometry(.1, .35, .45).translate(L / 2 + .05, 1.4, s * W * .27)));
}
export function railUnit(type, hi) {
  const [L, W] = railSize(type);
  if (!hi) return box(L, type === 'flat' ? 1.5 : 3, W, 0, .8, 0, '#ffffff');
  const p = [box(3, .7, W * .8, -L * .33, .2, 0, '#222428'), box(3, .7, W * .8, L * .33, .2, 0, '#222428')];
  if (type === 'flat') p.push(box(L, .3, W, 0, .9, 0, '#44464b'), box(L - 1.2, 2.5, W * .96, 0, 1.2, 0, '#ffffff'));
  else if (type === 'tgvhead') p.push(box(L - 3.6, 3.2, W, -1.8, .8, 0, '#ffffff'), box(3.6, 1.9, W * .84, L / 2 - 1.8, .8, 0, '#ffffff'), box(2.4, .5, W * .7, L / 2 - 2.4, 2.7, 0, '#26364c'));
  else {
    p.push(box(L, 2.9, W, 0, .8, 0, '#ffffff'), box(L - 1, .3, W * .7, 0, 3.7, 0, '#777b80'));
    if (type !== 'wagon') p.push(box(L - 1.6, .9, W + .06, 0, 2.1, 0, '#26364c'));
    else for (let x = -L / 2 + 1; x < L / 2; x += 1.5) p.push(box(.15, 2.8, W + .08, x, .85, 0, '#c8c8c8'));
  }
  return merge(p);
}
export function plane() {
  const p = [paint(new THREE.CapsuleGeometry(2, 32, 4, 12).rotateZ(Math.PI / 2).translate(0, 3, 0), '#eceeef'),
    box(5, .4, 36, 0, 2.2, 0, '#c4c8cc'), box(3, .25, 13, -16, 3.2, 0, '#c4c8cc'), box(4, 7, .3, -16.5, 4, 0, '#2f5c8a')];
  for (const z of [-7, 7]) p.push(paint(new THREE.CylinderGeometry(1.1, 1.1, 3.5, 10).rotateZ(Math.PI / 2).translate(1, 1.3, z), '#8a8f94'));
  return merge(p);
}
export const bird = () => merge([box(.5, .15, .2, 0, 0, 0, '#c8ccd4'), box(.25, .05, 1.3, 0, .1, 0, '#e0e4ea')]);
export const lampPost = () => merge([cyl(.09, .07, 5, 6, 0, 0, 0, '#2e3238'), box(.7, .1, .1, .3, 5, 0, '#2e3238')]);
export const lampHead = () => new THREE.SphereGeometry(.34, 8, 6).translate(.65, 4.92, 0);
export const signalPole = () => merge([cyl(.09, .09, 2.8, 6, 0, 0, 0, '#2e3238'), box(.45, 1.1, .45, 0, 2.8, 0, '#16171a')]);
export const chimney = () => merge([box(.7, 1.4, .5, 0, 0, 0, '#b06a50'), box(.85, .15, .65, 0, 1.4, 0, '#6b4636'), cyl(.12, .1, .35, 6, 0, 1.55, 0, '#c4553a')]);
export const roofUnit = () => merge([box(2, .9, 1.4, 0, 0, 0, '#b9bec4'), cyl(.45, .45, .2, 10, -.3, .9, 0, '#55595f'), box(.4, .5, .4, 1.4, 0, .2, '#8d9096')]);

// city layers (roadworks, bike stations, collection trucks), same shapes as the 2D sprites
export const CITY = {
  earth: () => merge([cyl(1.8, .25, 1.4, 9, 0, 0, 0, '#7a5a3c'), cyl(1.1, .15, .9, 7, .9, 0, .5, '#8a6744'), cyl(.7, .1, .55, 6, -1.1, 0, -.6, '#77553a')]),
  cone: () => merge([box(.7, .08, .7, 0, 0, 0, '#2d2f33'), cyl(.26, .06, .66, 10, 0, .08, 0, '#f0661e'), cyl(.19, .15, .12, 10, 0, .34, 0, '#f4f4f0')]),
  barrier: () => merge([-.9, .9].map(x => box(.12, .9, .3, x, 0, 0, '#8d9096')).concat([0, 1, 2, 3, 4, 5, 6, 7].map(k => box(.54, .2, .1, -.8 + (k % 4) * .53, k < 4 ? .35 : .6, 0, (k + (k / 4 | 0)) % 2 ? '#f4f4f0' : '#d8352a')))),
  sign: () => merge([box(.1, 1.9, .1, 0, 0, 0, '#8d9096'), box(.08, 1, .95, 0, 1.1, 0, '#d8352a'), box(.1, .6, .55, 0, 1.3, 0, '#f4f4f0'), box(.12, .3, .12, 0, 1.45, 0, '#2d2f33')]),
  excavator: () => merge([box(4.6, .8, 2.8, 0, 0, 0, '#2d2f33'), box(2.6, 1.9, 2.4, -.5, .8, 0, '#f2c418'), box(1.3, .9, 1.5, .5, 1.7, .5, '#34455c'), box(3.4, .6, .5, 2.6, 2.1, 0, '#f2c418'), box(2.2, .6, .45, 4.7, 1.2, 0, '#f2c418'), box(.8, .9, 1.1, 5.8, .3, 0, '#44464b')]),
  worker: () => merge([box(.3, .8, .4, 0, 0, 0, '#2f3b52'), box(.34, .65, .5, 0, .8, 0, '#f0661e'), box(.26, .25, .26, 0, 1.45, 0, '#d9a77c'), box(.3, .16, .3, 0, 1.7, 0, '#f2c418')]),
  bikerack: () => merge([box(3.2, .12, 1.6, 0, 0, 0, '#9a9ea6'), ...[0, 1, 2, 3, 4, 5].flatMap(k => [box(.08, .9, .08, -1.3 + k * .52, .12, -.45, '#2e8b8b'), box(.08, .9, .08, -1.3 + k * .52, .12, .45, '#2e8b8b'), box(.08, .1, .98, -1.3 + k * .52, .94, 0, '#2e8b8b')]), box(.3, 1.7, .5, 1.7, 0, 0, '#e8e8e8')]),
  trashtruck: () => merge([box(2.4, 1.85, 2.5, 3.2, .55, 0, '#f1f1ee'), box(.9, .7, 2.3, 4, 1.4, 0, '#34455c'), box(6.2, 2.45, 2.5, -.9, .55, 0, '#2f7d4a'), box(.9, 2.65, 2.4, -3.7, .55, 0, '#3a3d44'), box(6.2, .2, 2.56, -.9, 2, 0, '#f0661e'), box(.5, .25, .4, 1.7, 3, 0, '#f2a31c'), ...[3.2, -2.2, -.4].flatMap(x => [wheel(.48, x, -1.15, 10), wheel(.48, x, 1.15, 10)])]),
};

// soft volumetric light cone: additive, faded at silhouette edges and along its length. Apex at origin, opening towards -y.
export function coneMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: strength }, night: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vN, vV; varying float vT;
      void main(){ vec4 p = vec4(position,1.); vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * p; vN = normalize(normalMatrix * n); vV = -mv.xyz; vT = uv.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float strength, night; varying vec3 vN, vV; varying float vT;
      void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.); gl_FragColor = vec4(color, f * vT * vT * strength * night); }`,
  });
}
export const lampCone = () => new THREE.ConeGeometry(2.6, 5, 16, 1, true).translate(.65, 2.4, 0);
const beams = (x, y, z, r, len) => mergeGeometries([-z, z].map(s => new THREE.ConeGeometry(r, len, 12, 1, true).translate(0, -len / 2, 0).rotateZ(Math.PI / 2 - .05).translate(x, y, s))); // one cone per headlight, apex on the lamp
export const beamCone = type => beams(VEH[type][0] / 2 + .05, .75, VEH[type][1] * .32, 1.2, 11);
export const trainBeam = type => beams(railSize(type)[0] / 2 + .1, 1.4, railSize(type)[1] * .27, 2, 24);

// camera-facing noise clouds (instance matrix: position + uniform scale; aPuff: shape seed, density)
export function smokeGeometry(cap) {
  const g = new THREE.PlaneGeometry(2.6, 2.6);
  g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage)); return g;
}
export const smokeMaterial = () => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(0xd8d4cc) }, time: { value: 0 } },
  transparent: true, depthWrite: false,
  vertexShader: `attribute vec2 aPuff; varying vec2 vUv, vP;
    void main(){ vUv = uv; vP = aPuff; vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.,0.,0.,1.);
      mv.xy += position.xy * length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 color; uniform float time; varying vec2 vUv, vP;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + 1.), f.x), f.y); }
    void main(){ vec2 p = vUv * 3. + vP.x * 37. + vec2(0., -time * .25);
      float f = n(p) * .6 + n(p * 2.3) * .28 + n(p * 5.1) * .12, d = length(vUv - .5) * 2.;
      float a = smoothstep(0., .4, 1. - d - (1. - f) * .6) * vP.y * .7;
      gl_FragColor = vec4(color * (.75 + f * .3 + vUv.y * .15), a); }`,
});
