// Toulouse 3D: full 3D (three.js) view of the same OSM chunk data as the 2D map.
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CH } from '../chunks.js';
import { Traffic } from '../traffic.js';
import { Rails, schedConsist } from '../rail.js';
import { Metro } from '../metro.js';
import { Planes } from '../planes.js';
import { city, sched, fly, initUI, drawOverlay } from './ui.js';
import { smoke } from '../city.js';
import { MAT, DOTS, LAMPS, drawLampMap, buildChunk, disposeChunk } from './world.js';
import { waterNormals } from './textures.js';
import * as M from './models.js';
import { createSky } from '../weather.js';

const $ = id => document.getElementById(id), DATA = 'data/';
const json = async u => { const r = await fetch(DATA + u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };

const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const weather = createSky(renderer.domElement);
function cameraRays() { // same ray set-up as the 2D map, from the perspective camera: world (x, y up, -north) -> (east, north, up)
  const dir = (u, v) => { const r = new THREE.Vector3(u * 2 - 1, v * 2 - 1, .5).unproject(camera).sub(camera.position); return [r.x, -r.z, r.y]; };
  const D = dir(0, 0), sub = a => a.map((x, i) => x - D[i]), p = camera.position;
  return { O: [p.x, -p.z, p.y], Ou: [0, 0, 0], Ov: [0, 0, 0], D, Du: sub(dir(1, 0)), Dv: sub(dir(0, 1)) };
}
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfc8d8, 2000, 12000);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 2, 40000);
const controls = new MapControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.42; controls.minDistance = 25; controls.maxDistance = 14000; controls.zoomToCursor = true;

// ---------------------------------------------------------------- sky, sun, environment, post
const sun = new THREE.DirectionalLight(0xffffff, 3), hemi = new THREE.HemisphereLight(0xbfd4ff, 0x8a7a60, 1);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .6;
scene.add(sun, sun.target, hemi);
const sky = new Sky(); sky.scale.setScalar(30000); scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = new Sky(); envSky.scale.setScalar(1000); envScene.add(envSky);
const sunDir = new THREE.Vector3();

const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
// volumetric sun shafts: radial blur of the bright sky / lights towards the sun
const rays = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, sun: { value: new THREE.Vector2() }, amount: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 sun; uniform float amount; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; if (amount <= 0.) { gl_FragColor = vec4(c, 1.); return; }
      vec2 d = (sun - vUv) / 48.; vec2 p = vUv; vec3 acc = vec3(0.); float w = 1.;
      for (int i = 0; i < 48; i++) { p += d; vec3 s = texture2D(tDiffuse, p).rgb; acc += min(max(s - 2.5, 0.), vec3(1.5)) * w; w *= .96; }
      gl_FragColor = vec4(c + acc * amount / 24., 1.); }`,
});
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .6, .45, 1.4);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, lift: { value: new THREE.Vector3() }, gain: { value: new THREE.Vector3(1, 1, 1) }, sat: { value: 1.1 }, contrast: { value: 1.06 } },
  vertexShader: rays.material.vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 lift, gain; uniform float sat, contrast; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; c = c * gain + lift * (1. - c);
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, sat); c = (c - .5) * contrast + .5;
      vec2 q = vUv - .5; c *= 1. - .35 * dot(q, q) * 1.6; gl_FragColor = vec4(c, 1.); }`,
});
composer.addPass(rays); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(grade);
composer.setSize(innerWidth, innerHeight); // the custom target starts at 1x1

let night = 0, exposure = 1;
function setTime(h) {
  const elev = Math.sin((h - 6) / 14.5 * Math.PI) * 62; // sunrise ~6:00, sunset ~20:30
  const az = THREE.MathUtils.degToRad(90 + (h - 6) / 14.5 * 180);
  const el = THREE.MathUtils.degToRad(elev);
  sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  night = THREE.MathUtils.clamp((12 - elev) / 16, 0, 1);
  const golden = THREE.MathUtils.clamp(1 - Math.abs(elev - 6) / 18, 0, 1);
  for (const s of [sky, envSky]) { const u = s.material.uniforms; u.sunPosition.value.copy(sunDir); u.rayleigh.value = 1 + golden * 2; u.mieCoefficient.value = .002; u.mieDirectionalG.value = .82; }
  const moon = elev < -2; // at night the key light is the moon
  if (moon) sunDir.set(-.4, .75, .5).normalize();
  sun.color.set(moon ? 0x8fa8e0 : 0xfff2e0).lerp(new THREE.Color(0xff9a50), moon ? 0 : golden * .8);
  sun.intensity = moon ? .5 : 3 * THREE.MathUtils.clamp(elev / 12 + .25, .1, 1);
  hemi.intensity = THREE.MathUtils.lerp(.45, .4, night) + golden * .5; hemi.color.set(0xbfd4ff).lerp(new THREE.Color(0x3a4a80), night);
  scene.fog.color.set(0xbcc8da).lerp(new THREE.Color(0xa88478), golden * .7).lerp(new THREE.Color(0x141a30), night);
  sky.visible = elev > -6; scene.background = sky.visible ? null : new THREE.Color(0x0b1020);
  scene.environment?.dispose(); scene.environment = pmrem.fromScene(envScene).texture; scene.environmentIntensity = THREE.MathUtils.lerp(.15, .08, night);
  for (const m of [MAT.brick, MAT.stucco]) m.emissiveIntensity = night * 1.8;
  MAT.glass.emissiveIntensity = night * .7;
  LAMPS.color.value.set(0xffb060).multiplyScalar(night * 1.2); // lamp light on the ground, times its texture colour
  MAT.cone.uniforms.night.value = beamMat.uniforms.night.value = night;
  MAT.lamp.color.set(0xffc070).multiplyScalar(.25 + night * 5);
  winMat.color.set(0xffd9a0).multiplyScalar(night * 2);
  headMat.color.set(0xfff2d0).multiplyScalar(.6 + night * 5); tailMat.color.set(0xff2a18).multiplyScalar(.5 + night * 3);
  DOTS.lamp.color.set(0xff9a40).multiplyScalar(night * 1.8); DOTS.win.color.set(0xffd090).multiplyScalar(night * .9);
  DOTS.head.color.set(0xfff2d0).multiplyScalar(night * 3); DOTS.tail.color.set(0xff2a18).multiplyScalar(night * 3);
  for (const m of Object.values(DOTS)) m.visible = night > .2;
  exposure = THREE.MathUtils.lerp(.55, 1, night);
  bloom.strength = .25 + night * .55;
  grade.uniforms.lift.value.set(.0, .008, .03).multiplyScalar(night + golden * .5);
  grade.uniforms.gain.value.set(1 + golden * .06, 1, 1 - golden * .05 + night * .05);
  $('clock').textContent = `${String(h | 0).padStart(2, '0')}:${String((h % 1) * 60 | 0).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- planar reflection (one mirror for all water, only when close enough)
const ripple = waterNormals();
const reflector = new Reflector(new THREE.BufferGeometry(), {
  textureWidth: innerWidth / 2, textureHeight: innerHeight / 2, clipBias: .003,
  shader: {
    name: 'water',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, normals: { value: null }, time: { value: 0 } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position, 1.); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D tDiffuse, normals; uniform float time; uniform vec3 color; varying vec4 vUv; varying vec3 vW;
      void main(){ vec3 n = texture2D(normals, vW.xz / 37. + time * .013).xyz + texture2D(normals, vW.xz / 17. - time * .021).xyz - 1.;
        vec3 v = normalize(cameraPosition - vW); float f = .12 + .88 * pow(1. - max(v.y, 0.), 4.);
        vec4 uv = vUv; uv.xy += n.xy * uv.w * .03; vec3 r = texture2DProj(tDiffuse, uv).rgb;
        gl_FragColor = vec4(mix(color, r, clamp(f + .2, 0., 1.)), 1.); }`,
  },
});
reflector.material.uniforms.normals.value = ripple;
reflector.material.polygonOffset = true; reflector.material.polygonOffsetFactor = -3; reflector.material.polygonOffsetUnits = -12;
reflector.visible = false; reflector.frustumCulled = false;
scene.add(reflector);
let waterDirty = true, lampsDirty = true; const lampsAt = new THREE.Vector2(1e9, 1e9);
function refreshWater() { // merge the water of the nearby chunks into the mirror geometry (mirror plane = its local XY)
  waterDirty = false;
  const pos = [];
  for (const [, c] of chunks) for (const m of c.group?.children || []) if (m.userData.water) {
    const near = Math.hypot(c.x - controls.target.x, c.z - controls.target.z) < 2500;
    if (near) { const p = m.geometry.attributes.position.array; for (let i = 0; i < p.length; i += 3) pos.push(p[i], -p[i + 2], 0); }
    m.userData.mirrored = near;
  }
  reflector.geometry.dispose();
  reflector.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  reflector.userData.empty = !pos.length;
}
reflector.rotation.x = -Math.PI / 2; reflector.position.y = .125;

// ---------------------------------------------------------------- moving things (same simulations as the 2D map)
const traffic = new Traffic(), planes = new Planes(); let rails = null, metro = null, farRail = null;
const winMat = new THREE.MeshBasicMaterial(), headMat = new THREE.MeshBasicMaterial(), tailMat = new THREE.MeshBasicMaterial(), beamMat = M.coneMaterial(0xfff0d0, .12);
const hdr = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
const signalMat = { g: hdr(0x30ff60, 4), y: hdr(0xffb020, 4), r: hdr(0xff2010, 4) }, strobeMat = hdr(0xffffff, 8);
const pools = new Map(), dummy = new THREE.Object3D(), tint = new THREE.Color();
function pool(key, make, mat, cap, shadow = true) {
  let m = pools.get(key);
  if (!m) { m = new THREE.InstancedMesh(make(), mat, cap); m.frustumCulled = false; m.castShadow = shadow; m.count = 0; m.setColorAt(0, tint.set('#ffffff')); scene.add(m); pools.set(key, m); }
  return m;
}
function put(m, x, y, z, ry, c, rz = 0, k = 1) {
  if (m.count >= m.instanceMatrix.count) return;
  dummy.position.set(x, y, z); dummy.rotation.set(0, ry, rz, 'YZX'); dummy.scale.setScalar(k); dummy.updateMatrix();
  m.setMatrixAt(m.count, dummy.matrix); if (c) m.setColorAt(m.count, tint.set(c)); m.count++;
}
function along(e, s) { // edge height (bridges, ramps) at distance s
  if (!e.z) return 0;
  let i = 1; while (i < e.cum.length - 1 && e.cum[i] < s) i++;
  return e.z[i - 1] + (e.z[i] - e.z[i - 1]) * Math.max(0, Math.min(1, (s - e.cum[i - 1]) / ((e.cum[i] - e.cum[i - 1]) || 1)));
}
const flocks = Array.from({ length: 6 }, (_, i) => ({ e: 0, n: 0, r: 20 + i * 7, p: i }));
const carDots = ['head', 'tail'].map(k => { // one dot per car end, rewritten each frame
  const p = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(450 * 3), 3).setUsage(THREE.DynamicDrawUsage)), DOTS[k]);
  p.frustumCulled = false; scene.add(p); return p;
});
function moving(dt, t, dist) {
  for (const m of pools.values()) m.count = 0;
  const tx = controls.target.x, tn = -controls.target.z, span = Math.min(2200, 350 + dist);
  const inView = (e, n, m = 1) => Math.hypot(e - tx, n - tn) < span * (typeof m === 'number' ? m : 1);
  const hi = dist < 600 ? 1 : 0;
  { // cars keep driving at every zoom (their lights stay visible); meshes only up close
    const loaded = new Set();
    for (const [k, c] of chunks) if (c.group && Math.hypot(c.x - tx, c.z + tn) < span) loaded.add(k);
    traffic.update(dt, loaded, inView, Math.min(450, span * .4 | 0));
    let n2 = 0;
    for (const car of traffic.cars) {
      const [e, n, hd] = traffic.pos(car.e, car.s), off = (car.e.two ? 1.8 : 0) + car.lane, x = e + Math.sin(hd) * off, z = -(n - Math.cos(hd) * off), y = (car.e.br ? .6 : .15) + along(car.e, car.s);
      if (n2 < 450) { const fx = Math.cos(hd) * 2.2, fz = -Math.sin(hd) * 2.2; carDots[0].geometry.attributes.position.setXYZ(n2, x + fx, y + .75, z + fz); carDots[1].geometry.attributes.position.setXYZ(n2, x - fx, y + .75, z - fz); n2++; }
      if (dist >= 2600) continue;
      put(pool(car.type + hi, () => M.vehicle(car.type, hi), MAT.metal, 500), x, y, z, hd, car.color);
      put(pool('head' + car.type, () => M.lamps(car.type, true), headMat, 500, false), x, y, z, hd);
      put(pool('tail' + car.type, () => M.lamps(car.type, false), tailMat, 500, false), x, y, z, hd);
      if (hi && night > .2) put(pool('beam' + car.type, () => M.beamCone(car.type), beamMat, 500, false), x, y, z, hd);
    }
    for (const p of carDots) { p.geometry.setDrawRange(0, n2); p.geometry.attributes.position.needsUpdate = true; }
    if (dist < 2600) for (const nd of traffic.signals) if (inView(nd.e, nd.n)) for (const [e] of nd.sig) {
      const p = e.p, k = p.length, dx = p[k - 2] - p[k - 4], dy = p[k - 1] - p[k - 3], l = Math.hypot(dx, dy) || 1;
      const x = p[k - 2] + dy / l * 5 - dx / l * 3, z = -(p[k - 1] - dx / l * 5 - dy / l * 3), st = traffic.light(nd, e);
      const h = e.z ? e.z[e.z.length - 1] : 0;
      put(pool('pole', M.signalPole, MAT.metal, 600), x, h, z, 0);
      put(pool('lamp' + st, () => new THREE.SphereGeometry(.19, 8, 6), signalMat[st], 600, false), x, h + { r: 3.65, y: 3.35, g: 3.05 }[st], z + .24, 0);
    }
  }
  const unit = (type, color, e, y, n, hd, lead) => {
    const m = pool('rail' + type + hi, () => M.railUnit(type, hi), MAT.metal, 200); m.receiveShadow = true; // trains and metro darken in building shadows
    put(m, e, y, -n, hd, color || '#c9ccd0');
    if (night > .2 && ['coach', 'tgv', 'metro'].includes(type)) put(pool('win' + type, () => M.trainWindows(type), winMat, 200, false), e, y, -n, hd);
    if (!lead) return;
    put(pool('thead' + type, () => M.trainLamps(type), headMat, 50, false), e, y, -n, hd);
    if (night > .2) put(pool('tbeam' + type, () => M.trainBeam(type), beamMat, 50, false), e, y, -n, hd);
  };
  moveCity(dt, t, dist, span, inView, hi);
  if (rails && dist < 5000) {
    const trains = sched(); rails.blockers = trains.map(x => rails.schedPos(x));
    for (const x of trains) { // timetable trains, centred on their route distance
      const tr = { route: x.route.pts, cum: x.route.cum, len: x.route.len }, cons = schedConsist(x.ty), total = cons.reduce((a, [ty]) => a + rails.L(ty) + .4, 0); let off = 0;
      for (const [i, [type, color, rev]] of cons.entries()) { const L = rails.L(type), c = x.s + total / 2 - off - L / 2; off += L + .4; if (c < 0 || c > tr.len) continue; const [e, n, hd] = rails.at(tr, c); if (inView(e, n, 2)) unit(type, color, e, rails.height(e, n), n, rev ? hd + Math.PI : hd, i === 0); }
    }
    rails.update(dt, inView, span);
    for (const tr of rails.trains) { let s = tr.s; for (const [i, [type, color, rev]] of tr.cons.entries()) { const L = rails.L(type), m = s - L / 2; if (m > 0 && m < tr.len) { const [e, n, hd] = rails.at(tr, m); unit(type, color, e, rails.height(e, n), n, rev ? hd + Math.PI : hd, i === 0); } s -= L + .4; } }
  }
  if (metro && dist < 5000) {
    metro.update(dt, inView);
    for (const c of metro.chains) if (c.train) for (let j = 0; j < 2; j++) {
      const s = c.train.s - j * 13.5 - 6.75; if (s < 0 || s > c.len) continue;
      const [e, n, hd, z] = metro.at(c, s); unit('metro', c.line === 'A' ? '#e0605a' : '#f0c050', e, z * 8, n, hd, j === 0);
    }
  }
  planes.update(dt, (e, n) => Math.hypot(e - tx, n - tn) < 5000, 6000);
  for (const p of planes.planes) {
    const e = p.ln.o[0] + p.ln.u[0] * p.s, n = p.ln.o[1] + p.ln.u[1] * p.s, hd = Math.atan2(p.ln.u[1], p.ln.u[0]);
    put(pool('plane', M.plane, MAT.metal, 8), e, p.alt, -n, hd, '#ffffff', p.alt > 2 ? (p.arrival ? -.05 : .1) : 0);
    if ((t % 1.2) < .12) put(pool('strobe', () => new THREE.SphereGeometry(.8, 6, 4), strobeMat, 8, false), e, p.alt + 11, -n, 0);
  }
  if (dist < 900) for (const f of flocks) {
    if (Math.hypot(f.e - tx, f.n - tn) > span) { f.e = tx + (Math.random() - .5) * span; f.n = tn + (Math.random() - .5) * span; }
    for (let i = 0; i < 9; i++) { const a = t * (.35 + f.p * .02) + i * .25 + f.p, r = f.r + (i % 3) * 3; put(pool('bird', M.bird, MAT.plain, 60, false), f.e + Math.cos(a) * r, 40 + f.p * 4 + Math.sin(t * 3 + i), -(f.n + Math.sin(a) * r), a + Math.PI / 2, null, Math.sin(t * 9 + i) * .2); }
  }
  for (const m of pools.values()) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
}

// roadworks, VeloToulouse racks, collection trucks: same data and simulation as the 2D map (../city.js)
const rackMat = MAT.metal;
const smokeMat = M.smokeMaterial(), SMOKE_CAP = 4000;
function moveCity(dt, t, dist, span, inView, hi) {
  city.update(dt, inView);
  smokeMat.uniforms.time.value = t; smokeMat.uniforms.color.value.set(0xd8d4cc).multiplyScalar(1 - night * .93);
  if (dist > 2600) return;
  const add = (type, e, n, ry, y = 0) => put(pool('city' + type, M.CITY[type], rackMat, type === 'cone' ? 2000 : 600), e, y, -n, ry);
  const ang = h => h / 32 * Math.PI * 2;
  for (const w of city.works) {
    if (!inView(w.cx, w.cy, 1.2)) continue;
    for (const i of w.items) { add(i.type, i.e, i.n, ang(i.h)); if (i.type === 'sign' && ((t * 1.6 + i.lamp * 5) % 1) < .5) put(pool('blink', () => new THREE.SphereGeometry(.18, 8, 6), signalMat.y, 300, false), i.e, 2.3, -i.n, 0); }
    for (const a of w.actors) { const exc = a.type === 'excavator'; add(a.type, a.e, a.n, exc ? Math.PI * 2 * (.25 + .35 * Math.sin(t * .5 + a.ph)) : t * .8 + a.ph * 3, exc ? 0 : Math.abs(Math.sin(t * 3 + a.ph)) * .12); }
    for (const [e, n, z, r, a, v] of smoke(w, t)) {
      const m = pool('smoke', () => M.smokeGeometry(SMOKE_CAP), smokeMat, SMOKE_CAP, false), attr = m.geometry.attributes.aPuff;
      if (m.count < SMOKE_CAP) { attr.setXY(m.count, v, a); attr.needsUpdate = true; put(m, e, z, -n, 0, null, 0, r); }
    }
  }
  for (const k of city.trucks) add('trashtruck', k.e, k.n, city.segAt(k, k.s)[2], .15);
  for (const s of city.stations.values()) if (inView(s.e, s.n, 1.2)) add('bikerack', s.e, s.n, ang(s.h));
}

// ---------------------------------------------------------------- streaming + level of detail
const chunks = new Map(); let manifest, loading = 0;
function stream(dist) {
  const R = THREE.MathUtils.clamp(dist * 3, 1500, 7500), tx = controls.target.x, tz = controls.target.z, todo = [];
  for (const [k, c] of chunks) {
    const dh = Math.hypot(c.x - tx, c.z - tz), d3 = camera.position.distanceTo(tint3.set(c.x, 0, c.z));
    if (dh > R + CH) { if (c.group) { disposeChunk(c.group); c.group = null; waterDirty = lampsDirty = true; } continue; }
    if (dh > R) continue;
    const cur = c.group?.userData.lod, h = f => cur === undefined ? f : f * 1.12; // hysteresis
    const lod = d3 < (cur === 2 ? h(800) : 800) ? 2 : d3 < (cur >= 1 ? h(2300) : 2300) ? 1 : 0;
    if (cur !== lod) todo.push([d3, k, c, lod]);
  }
  todo.sort((a, b) => a[0] - b[0]);
  const t0 = performance.now(); let pending = todo.length;
  for (const [, k, c, lod] of todo) {
    if (!c.data) { if (!c.req && loading < 8) { loading++; c.req = json(`c/${k}.json`).then(d => { c.data = d; traffic.addChunk(c); city.addRoads(d.r); }).catch(e => { console.error(e); c.req = null; }).finally(() => loading--); } continue; }
    if (performance.now() - t0 > 14) continue;
    const old = c.group; c.group = buildChunk(c, lod); scene.add(c.group); c.group.updateMatrixWorld(true); if (old) disposeChunk(old); waterDirty = lampsDirty = true; pending--;
  }
  return pending;
}
const tint3 = new THREE.Vector3();

// ---------------------------------------------------------------- camera state in the URL: #east,north,distance[,azimuth,polar] (degrees)
let lastHash = '';
function readHash() {
  if (location.hash === lastHash) return false;
  const [e = 0, n = 0, d = 600, az = -15, pol = 55] = location.hash.slice(1).split(',').map(v => v === '' || isNaN(+v) ? undefined : +v);
  controls.target.set(e, 0, -n);
  camera.position.setFromSphericalCoords(d, THREE.MathUtils.degToRad(pol), THREE.MathUtils.degToRad(az)).add(controls.target);
  controls.update(); return true;
}
function writeHash() {
  const s = camera.position.clone().sub(controls.target), sp = new THREE.Spherical().setFromVector3(s);
  lastHash = '#' + [controls.target.x, -controls.target.z, sp.radius, THREE.MathUtils.radToDeg(sp.theta), THREE.MathUtils.radToDeg(sp.phi)].map(Math.round).join(',');
  history.replaceState(null, '', lastHash);
}

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

async function start() {
  manifest = await json('manifest.json');
  for (const k of manifest.chunks) { const [cx, cy] = k.split('_').map(Number); chunks.set(k, { key: k, cx, cy, x: (cx + .5) * CH, z: -(cy + .5) * CH, data: null, group: null, req: null }); }
  json('rail.json').then(d => {
    rails = new Rails(d);
    const v = []; for (const p of d.ways) for (let i = 0; i + 3 < p.length; i += 2) v.push(p[i], .8, -p[i + 1], p[i + 2], .8, -p[i + 3]);
    farRail = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)), new THREE.LineBasicMaterial({ color: 0x2e2826 }));
    scene.add(farRail);
  }).catch(console.error);
  json('metro.json').then(d => metro = new Metro(d)).catch(console.error);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8f907a, roughness: 1 }));
  ground.position.y = -1.5; scene.add(ground);
  initUI(manifest, camera, controls, renderer.domElement);
  $('time').oninput = e => setTime(+e.target.value);
  const q = +new URLSearchParams(location.search).get('t'); if (q) $('time').value = q;
  setTime(+$('time').value);
  if (!readHash()) { location.hash = '#0,0,600'; readHash(); }
  addEventListener('hashchange', readHash);

  const clock = new THREE.Timer(); let t = 0, ui = 0, frames = 0;
  renderer.info.autoReset = false;
  renderer.setAnimationLoop(now => {
    clock.update(now); const dt = Math.min(clock.getDelta(), .05); t += dt;
    fly(dt);
    controls.update();
    const dist = camera.position.distanceTo(controls.target);
    camera.near = Math.max(1, dist / 120); camera.updateProjectionMatrix();
    scene.fog.near = dist * 2 + 900; scene.fog.far = dist * 4 + 9000;
    const pending = stream(dist);
    for (const m of Object.values(DOTS)) m.opacity = THREE.MathUtils.clamp(2500 / dist, .25, 1); // dots crowd together far away: dim them so streets stay readable
    if (farRail) farRail.visible = dist > 900; // 1 px at any zoom, also where chunks are far or unloaded; near, the chunk ribbons take over
    const { x, z } = controls.target; // lamp light map: redrawn when chunks change or the view moves away
    if ((lampsDirty && (!pending || frames % 15 === 0)) || Math.hypot(x - lampsAt.x, z - lampsAt.y) > 200) { lampsDirty = false; lampsAt.set(x, z); drawLampMap([...chunks.values()].map(c => c.group).filter(Boolean), x, z); }
    // shadows follow the view
    const half = THREE.MathUtils.clamp(dist * .9, 120, 1400), sc = sun.shadow.camera;
    sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.near = 100; sc.far = 5000; sc.updateProjectionMatrix();
    sun.target.position.copy(controls.target); sun.position.copy(controls.target).addScaledVector(sunDir, 2500);
    sky.position.copy(camera.position);
    moving(dt, t, dist);
    if (waterDirty && (frames % 15 === 0)) refreshWater();
    reflector.visible = dist < 2200 && !reflector.userData.empty;
    for (const [, c] of chunks) for (const m of c.group?.children || []) if (m.userData.water) m.visible = !(reflector.visible && m.userData.mirrored);
    const u = reflector.material.uniforms; u.time.value = t; u.color.value.set(0x2f5560).multiplyScalar(1 - night * .8);
    ripple.offset.set(t * .01, t * .006);
    // sun position on screen for the light shafts
    tint3.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
    rays.uniforms.sun.value.set(tint3.x * .5 + .5, tint3.y * .5 + .5);
    const facing = camera.getWorldDirection(new THREE.Vector3()).dot(sunDir);
    rays.uniforms.amount.value = sky.visible ? THREE.MathUtils.clamp(facing * 2, 0, 1) * .12 : 0;
    renderer.toneMappingExposure = exposure * (1 - (1 - night) * .4 * THREE.MathUtils.clamp(facing * 1.5, 0, 1)); // eye adaptation when facing the sun
    renderer.info.reset();
    composer.render();
    drawOverlay(camera, dist, rails);
    weather(t, cameraRays(), THREE.MathUtils.clamp((dist - 1500) / 2500, 0, 1), night);
    frames++; ui += dt;
    if (ui > .5) { ui = 0; writeHash();
      $('status').textContent = `${Math.round(dist)} m · voitures ${traffic.cars.length} · ${(renderer.info.render.triangles / 1e6).toFixed(1)}M triangles${pending ? ' · chargement…' : ''}`;
      document.body.dataset.ready = pending ? '' : '1';
    }
  });
}
start().catch(e => { console.error(e); $('status').textContent = 'Échec : ' + e.message; });
