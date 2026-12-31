// Builds the 3D meshes of one data chunk at a level of detail: 0 far (instanced blocks), 1 mid (extrusions), 2 near (PBR + instanced details).
// World axes: x = east, y = up, z = -north.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CH, GM, GROUND, WALLS, TILE, FLAT, prepChunk } from '../chunks.js';
import { mulberry32, pip } from '../proj.js';
import * as M from './models.js';
import { makeTextures } from './textures.js';

const ROADW = [14, 12, 11, 9, 8, 6.5, 5, 3.6, 3];
const color = new THREE.Color(), dummy = new THREE.Object3D();
const T = makeTextures();
const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
const lit = (t) => std({ ...t, emissive: 0xffffff, emissiveIntensity: 0 });
export const MAT = {
  brick: lit(T.brick), stucco: lit(T.stucco), glass: std({ ...T.glass, metalness: .6, emissive: 0xffffff, emissiveIntensity: 0 }), blank: std(T.blank),
  tile: std({ ...T.tile, side: THREE.DoubleSide }), gravel: std(T.gravel),
  plain: std({ roughness: .9 }), metal: std({ roughness: .45, metalness: .35 }), leaf: std({ roughness: .95, flatShading: true }),
  water: new THREE.MeshStandardMaterial({ color: 0x3d6472, roughness: .15, metalness: .6 }),
  lamp: new THREE.MeshBasicMaterial({ color: 0xffc070 }),
  cone: M.coneMaterial(0xffb868, .16),
};
// street-lamp light on the ground: a top-down map around the view where overlapping lamps keep the brightest value (no stacking),
// read once by the ground materials and multiplied by their own texture
const LAMP_M = 2048; // map side in metres = pixels
const lampCanvas = document.createElement('canvas'); lampCanvas.width = lampCanvas.height = LAMP_M;
const lampTex = new THREE.CanvasTexture(lampCanvas); lampTex.flipY = false;
export const LAMPS = { map: { value: lampTex }, origin: { value: new THREE.Vector2() }, color: { value: new THREE.Color(0) } };
let lampImg = null;
export function drawLampMap(groups, x, z) {
  const c = lampCanvas.getContext('2d'), o = LAMPS.origin.value.set(Math.round(x) - LAMP_M / 2, Math.round(z) - LAMP_M / 2);
  if (!lampImg) { // one lamp: radius 10 m
    lampImg = document.createElement('canvas'); lampImg.width = lampImg.height = 20;
    const l = lampImg.getContext('2d'), g = l.createRadialGradient(10, 10, 0, 10, 10, 10);
    g.addColorStop(0, '#fff'); g.addColorStop(.35, '#777'); g.addColorStop(1, '#000'); l.fillStyle = g; l.fillRect(0, 0, 20, 20);
  }
  c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, LAMP_M, LAMP_M);
  c.globalCompositeOperation = 'lighten';
  for (const g of groups) for (const [e, , s, r] of g.userData.lamps) c.drawImage(lampImg, e + Math.cos(r) * .65 - o.x - 10, s - Math.sin(r) * .65 - o.y - 10); // the head sits on a .65 m arm
  lampTex.needsUpdate = true;
}
function lampLit(shader) {
  Object.assign(shader.uniforms, { lampMap: LAMPS.map, lampOrigin: LAMPS.origin, lampColor: LAMPS.color });
  shader.vertexShader = 'varying vec2 vLamp; uniform vec2 lampOrigin;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    vLamp = ((modelMatrix * vec4(transformed, 1.)).xz - lampOrigin) / ${LAMP_M}.;`);
  shader.fragmentShader = 'varying vec2 vLamp; uniform sampler2D lampMap; uniform vec3 lampColor;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    if (all(lessThan(abs(vLamp - .5), vec2(.5)))) totalEmissiveRadiance += diffuseColor.rgb * lampColor * texture2D(lampMap, vLamp).r;`);
}
// lights as fixed-size dots (pixels), so they never shrink to nothing when zoomed out; near, the real meshes cover them
const dot = size => new THREE.PointsMaterial({ size, sizeAttenuation: false, color: 0x000000, transparent: true, depthWrite: false });
export const DOTS = { lamp: dot(2), win: dot(1.5), head: dot(2), tail: dot(2) };
export function dots(list, mat) { // list: [x, y, z]
  if (!list.length) return null;
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap(p => p.slice(0, 3)), 3));
  return new THREE.Points(g, mat);
}
// ground layers: flat, separated by polygonOffset so they never z-fight at any distance
const layer = (t, k) => Object.assign(std({ ...t, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -4 * k }), { onBeforeCompile: lampLit });
const GMAT = { base: layer(T.paving, 0), land: layer(T.paving, 1), grass: layer(T.grass, 2), walk: layer(T.paving, 4), road: layer(T.asphalt, 5), mark: layer({ roughness: .7 }, 6) };

const GEO = { tree: [M.tree(false), M.tree(true)], lampPost: M.lampPost(), lampHead: M.lampHead(), lampCone: M.lampCone(), chimney: M.chimney(), roofUnit: M.roofUnit(),
  block: (() => { const g = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) color.set(n.getY(i) > .5 ? '#b4644c' : '#e2c3a8').toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; })() };
const shared = new Set(Object.values(GEO).flat());

class Buf { // triangle soup with per-vertex colour and uv
  p = []; u = []; c = [];
  v(x, y, z, u, v, col) { this.p.push(x, y, z); this.u.push(u, v); this.c.push(col.r, col.g, col.b); }
  tri(a, b, c, col) { this.v(...a, col); this.v(...b, col); this.v(...c, col); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}
// horizontal polygon(s) from even-odd rings, facing up
function flat(buf, rings, y, col, scale = 8) {
  const R = rings.filter(r => r.length >= 6).map(r => { const v = []; for (let i = 0; i < r.length; i += 2) v.push(new THREE.Vector2(r[i], r[i + 1])); if (v.length > 3 && v[0].equals(v[v.length - 1])) v.pop(); return { v, flat: r }; });
  const depthOf = R.map((a, i) => R.filter((b, j) => i !== j && pip([b.flat], a.flat[0], a.flat[1])));
  R.forEach((o, i) => {
    if (depthOf[i].length & 1) return;
    const holes = R.filter((h, j) => depthOf[j].length === depthOf[i].length + 1 && depthOf[j].includes(o)).map(h => h.v);
    const all = o.v.concat(...holes);
    for (const f of THREE.ShapeUtils.triangulateShape(o.v, holes)) {
      let [a, b, c] = f.map(k => all[k]);
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) [b, c] = [c, b];
      for (const q of [a, b, c]) buf.v(q.x, y, -q.y, q.x / scale, q.y / scale, col);
    }
  });
}
// polyline ribbon of width w
function ribbon(buf, p, w, y, col, caps = true, scale = 8, z = null) { // z: extra height per vertex (bridges, ramps)
  const h = w / 2;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const e1 = p[i], n1 = p[i + 1], e2 = p[i + 2], n2 = p[i + 3], l = Math.hypot(e2 - e1, n2 - n1); if (l < .05) continue;
    const nx = -(n2 - n1) / l * h, ny = (e2 - e1) / l * h;
    const y1 = y + (z ? z[i / 2] : 0), y2 = y + (z ? z[i / 2 + 1] : 0), q = (e, n, h) => [e, h, -n, e / scale, n / scale];
    buf.quad(q(e1 - nx, n1 - ny, y1), q(e2 - nx, n2 - ny, y2), q(e2 + nx, n2 + ny, y2), q(e1 + nx, n1 + ny, y1), col);
  }
  if (!caps) return;
  for (let i = 0; i < p.length; i += 2) for (let k = 0; k < 8; k++) { // round joins
    const a = k * Math.PI / 4, b = a + Math.PI / 4, yc = y + (z ? z[i / 2] : 0), q = (e, n) => [e, yc, -n, e / scale, n / scale];
    buf.tri(q(p[i], p[i + 1]), q(p[i] + Math.cos(a) * h, p[i + 1] + Math.sin(a) * h), q(p[i] + Math.cos(b) * h, p[i + 1] + Math.sin(b) * h), col);
  }
}
// sides of a raised road or track: solid embankment on low ramps, a 1.2 m deck edge (open underneath) higher up, plus a rim
function sides(buf, p, z, half, y, rim, col) {
  for (const s of [-1, 1]) for (let i = 0; i + 3 < p.length; i += 2) {
    const za = z[i / 2], zb = z[i / 2 + 1]; if (za < .2 && zb < .2) continue;
    const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1, nx = -(p[i + 3] - p[i + 1]) / l * s * half, ny = (p[i + 2] - p[i]) / l * s * half;
    const v = (k, h, u, t) => [p[k] + nx, h, -p[k + 1] - ny, u, t], lo = h => h < 3 ? 0 : h - 1.2;
    for (const [a, b, ha, hb] of [[i, i + 2, za, zb], [i + 2, i, zb, za]]) buf.quad(v(a, lo(ha), 0, 0), v(b, lo(hb), l / 8, 0), v(b, y + hb + rim, l / 8, .2), v(a, y + ha + rim, 0, .2), col);
  }
}
function footprint(p) {
  let a2 = 0, best = 0, bl = 0; const n = p.length / 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); a2 += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; if (l > bl) { bl = l; best = i; } }
  const j = (best + 1) % n, ang = Math.atan2(p[j * 2 + 1] - p[best * 2 + 1], p[j * 2] - p[best * 2]), ca = Math.cos(ang), sa = Math.sin(ang);
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < p.length; i += 2) { const u = p[i] * ca + p[i + 1] * sa, v = -p[i] * sa + p[i + 1] * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return { area: Math.abs(a2) / 2, ccw: a2 > 0, ang, ca, sa, u0, u1, v0, v1 };
}
function building(b, B, detail, rnd) {
  const [h, type, v, p] = b, n = p.length / 2, f = footprint(p), { ca, sa, u0, u1, v0, v1 } = f;
  const wantPitch = type === 1 || (type === 0 && f.area < 260) || (type === 2 && v % 2 === 0 && f.area < 700) || ((type === 6 || type === 7) && f.area < 300) || type === 5;
  const pitched = wantPitch && n >= 4 && n <= 12 && f.area / ((u1 - u0) * (v1 - v0)) > .78 && v1 - v0 < 30 && v1 - v0 > 2.5;
  const kind = type === 5 || type === 7 ? 'blank' : type === 3 || type === 4 || h > 30 ? 'glass' : v & 1 ? 'brick' : 'stucco';
  const wall = new THREE.Color(kind === 'glass' || kind === 'stucco' ? WALLS[type][v] : '#ffffff'); if (kind === 'blank' || kind === 'brick') wall.setHSL(.06, .2, .72 + (v - 3.5) * .05);
  const vOff = Math.floor(rnd() * 4) / 4, uOff = Math.floor(rnd() * 4) / 4, B_ = B[kind];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, k = f.ccw ? [i, j] : [j, i], e1 = p[k[0] * 2], n1 = p[k[0] * 2 + 1], e2 = p[k[1] * 2], n2 = p[k[1] * 2 + 1], len = Math.hypot(e2 - e1, n2 - n1);
    if (len < .3) continue;
    const bays = len > 2.4 ? Math.max(1, Math.round(len / 3)) / 4 : .05, floors = Math.max(1, Math.round(h / 3)) / 4;
    B_.quad([e1, 0, -n1, uOff, vOff], [e2, 0, -n2, uOff + bays, vOff], [e2, h, -n2, uOff + bays, vOff + floors], [e1, h, -n1, uOff, vOff + floors], wall);
  }
  if (pitched) {
    const rh = Math.min(5, (v1 - v0) * (type === 5 ? .55 : .32)), vm = (v0 + v1) / 2, col = new THREE.Color(type === 5 ? '#8a94a8' : '#ffffff').multiplyScalar(.85 + (v & 3) * .07);
    const W = (u, w, y, tu, tv) => [u * ca - w * sa, y, -(u * sa + w * ca), tu / 6, tv / 6], slope = Math.hypot(rh, (v1 - v0) / 2), o = .35;
    B.tile.quad(W(u0 - o, v0 - o, h, 0, 0), W(u1 + o, v0 - o, h, u1 - u0, 0), W(u1 + o, vm, h + rh, u1 - u0, slope), W(u0 - o, vm, h + rh, 0, slope), col);
    B.tile.quad(W(u1 + o, v1 + o, h, 0, 0), W(u0 - o, v1 + o, h, u1 - u0, 0), W(u0 - o, vm, h + rh, u1 - u0, slope), W(u1 + o, vm, h + rh, 0, slope), col);
    B.blank.tri(W(u0, v1, h, 0, 0), W(u0, v0, h, 1, 0), W(u0, vm, h + rh, .5, .5), wall);
    B.blank.tri(W(u1, v0, h, 0, 0), W(u1, v1, h, 1, 0), W(u1, vm, h + rh, .5, .5), wall);
    if (detail && type !== 5 && rnd() < .7) { const u = u0 + (u1 - u0) * (.2 + rnd() * .6); detail.chimney.push([u * ca - vm * sa, h + rh - .8, -(u * sa + vm * ca), f.ang]); }
  } else {
    const col = new THREE.Color(FLAT[(v + 3) & 7]);
    flat(B.gravel, [p], h, col, 6);
    if (detail) {
      if (h > 4) for (let i = 0; i < n; i++) { // parapet
        const j = (i + 1) % n, e1 = p[i * 2], n1 = p[i * 2 + 1], e2 = p[j * 2], n2 = p[j * 2 + 1], l = Math.hypot(e2 - e1, n2 - n1); if (l < .5) continue;
        for (const [a, c] of [[[e1, n1], [e2, n2]], [[e2, n2], [e1, n1]]]) B.gravel.quad([a[0], h, -a[1], 0, 0], [c[0], h, -c[1], l / 6, 0], [c[0], h + .5, -c[1], l / 6, .1], [a[0], h + .5, -a[1], 0, .1], col);
      }
      for (let k = Math.min(6, f.area / 130 | 0); k > 0; k--) { const u = u0 + rnd() * (u1 - u0), w = v0 + rnd() * (v1 - v0), e = u * ca - w * sa, nn = u * sa + w * ca; if (pip([p], e, nn)) detail.roofUnit.push([e, h, -nn, f.ang]); }
    }
  }
}
function instanced(geo, mat, list, shadow = true) { // list: [x, y, z, rotY, scale?, colour?]
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach(([x, y, z, r = 0, s = 1, c], i) => {
    dummy.position.set(x, y, z); dummy.rotation.set(0, r, 0); if (Array.isArray(s)) dummy.scale.set(...s); else dummy.scale.setScalar(s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
    if (c) m.setColorAt(i, color.set(c));
  });
  m.castShadow = m.receiveShadow = shadow; m.computeBoundingSphere();
  return m;
}
const LEAF = ['#4f8a45', '#5d9a4a', '#3f7a3f', '#6fa04a'];

export function buildChunk(ch, lod) {
  const d = ch.data, x0 = ch.cx * CH, y0 = ch.cy * CH, rnd = mulberry32((ch.cx * 9176) ^ (ch.cy * 31337) ^ 3);
  if (!ch.trees) prepChunk(ch);
  const group = new THREE.Group(), add = (...m) => { for (const x of m) if (x) group.add(x); };
  const G = { base: new Buf(), land: new Buf(), grass: new Buf(), walk: new Buf(), road: new Buf(), mark: new Buf() }, water = new Buf();
  const C = h => new THREE.Color(h);
  flat(G.base, [[x0, y0, x0 + CH, y0, x0 + CH, y0 + CH, x0, y0 + CH]], 0, C('#ffffff'));
  for (const [k, rings] of d.g) {
    if (k === 6) flat(water, rings, .12, C('#ffffff'));
    else if (k >= 3) flat(G.grass, rings, .03 + k * .004, C(GROUND[k]));
    else if (lod) flat(G.land, rings, .02 + k * .002, C(GROUND[k]));
  }
  for (const [k, w, p, z] of d.l) {
    if (k === 1) ribbon(water, p, w, .12, C('#ffffff'));
    else if (k === 0 && lod) {
      ribbon(G.walk, p, 3.4, .1, C('#8a7f70'), false, 8, z); if (z) sides(G.walk, p, z, 1.7, .1, .3, C('#9a9690'));
      if (lod > 1) for (const s of [-.72, .72]) { const q = []; for (let i = 0; i < p.length; i += 2) { const j = Math.min(i, p.length - 4), l = Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]) || 1; q.push(p[i] - (p[j + 3] - p[j + 1]) / l * s, p[i + 1] + (p[j + 2] - p[j]) / l * s); } ribbon(G.mark, q, .1, .22, C('#70747c'), false, 8, z); }
    }
  }
  const lampsAt = [];
  for (const [cls, ow, br, p, z] of d.r) {
    if (cls >= 2 && cls <= 7) { let next = 9, k = 0; // spacing carried across the polyline's short segments
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy); if (l < .01) continue;
        for (; next < l; next += 28, k++) {
          const side = k & 1 ? 1 : -1, off = (ROADW[cls] / 2 + 1) * side, e = p[i] + dx * next / l - dy / l * off, n = p[i + 1] + dy * next / l + dx / l * off;
          if (e >= x0 && e < x0 + CH && n >= y0 && n < y0 + CH) lampsAt.push([e, z ? z[i / 2] + (z[i / 2 + 1] - z[i / 2]) * next / l : 0, -n, Math.atan2(dy, dx) - side * Math.PI / 2]); // arm over the road
        }
        next -= l;
      }
    }
    if (lod === 0 && cls > 4) continue;
    const w = ROADW[cls], y = br ? .6 : .14 + (8 - cls) * .001;
    if (lod && cls < 7) ribbon(G.walk, p, w + 3, br ? .55 : .1, C(br ? '#9a9690' : '#d8d2c6'), !z, 8, z && z.map(v => Math.max(0, v - .25))); // no flat round joints on slopes, and lower, so it never pokes through the road
    if (z) sides(G.walk, p, z, w / 2 + 1.4, br ? .55 : .1, br ? 1 : .1, C('#b9b2a4'));
    ribbon(G.road, p, w, y, C(cls >= 7 ? '#c9bda8' : cls <= 2 ? '#c4c6d0' : '#e4e4e4'), lod > 0, 8, z);
    if (lod > 1 && cls <= 4 && !ow) for (let i = 0; i + 3 < p.length; i += 2) { // dashed centre line
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy);
      for (let t = 1; t + 3 < l; t += 8) ribbon(G.mark, [p[i] + dx * t / l, p[i + 1] + dy * t / l, p[i] + dx * (t + 3) / l, p[i + 1] + dy * (t + 3) / l], .18, y + .02, C('#d8d4c4'), false, 8, z && [t, t + 3].map(u => z[i / 2] + (z[i / 2 + 1] - z[i / 2]) * u / l));
    }
    if (lod > 1 && br && !z) for (const s of [-1, 1]) for (let i = 0; i + 3 < p.length; i += 2) { // bridge parapets
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1, nx = -(p[i + 3] - p[i + 1]) / l * s * (w / 2 + 1.4), ny = (p[i + 2] - p[i]) / l * s * (w / 2 + 1.4);
      for (const [a, b] of [[i, i + 2], [i + 2, i]]) G.walk.quad([p[a] + nx, 0, -p[a + 1] - ny, 0, 0], [p[b] + nx, 0, -p[b + 1] - ny, l / 8, 0], [p[b] + nx, 1.6, -p[b + 1] - ny, l / 8, .2], [p[a] + nx, 1.6, -p[a + 1] - ny, 0, .2], C('#b9b2a4'));
    }
  }
  for (const k in G) { const m = G[k].mesh(GMAT[k]); if (m) { m.receiveShadow = true; add(m); } }

  if (lod === 0) {
    const blocks = d.b.map(([h, , v, p]) => { const f = footprint(p), u = (f.u0 + f.u1) / 2, w = (f.v0 + f.v1) / 2, fill = Math.min(1, Math.sqrt(f.area / ((f.u1 - f.u0) * (f.v1 - f.v0) || 1)));
      return [u * f.ca - w * f.sa, 0, -(u * f.sa + w * f.ca), f.ang, [(f.u1 - f.u0) * fill, h, (f.v1 - f.v0) * fill], color.setHSL(0, 0, .82 + (v & 7) * .025).getHex()]; });
    add(instanced(GEO.block, MAT.plain, blocks, false));
    const lit = []; // blocks have no window texture: a few lit windows along the roof edges
    for (const [h, , , p] of d.b) if (rnd() < .5) { const i = (rnd() * p.length / 2 | 0) * 2; lit.push([p[i], h + .5, -p[i + 1]]); }
    add(dots(lit, DOTS.win));
  } else {
    const B = { brick: new Buf(), stucco: new Buf(), glass: new Buf(), blank: new Buf(), tile: new Buf(), gravel: new Buf() };
    const detail = lod > 1 ? { chimney: [], roofUnit: [] } : null;
    for (const b of d.b) building(b, B, detail, rnd);
    for (const k in B) { const m = B[k].mesh(MAT[k]); if (m) { m.castShadow = m.receiveShadow = true; add(m); } }
    if (detail) add(instanced(GEO.chimney, MAT.plain, detail.chimney), instanced(GEO.roofUnit, MAT.metal, detail.roofUnit));
    const t = ch.trees, trees = [];
    for (let i = 0; i < t.length; i += 4) trees.push([t[i], 0, -t[i + 1], i, t[i + 2], LEAF[t[i + 3]]]);
    add(instanced(GEO.tree[lod - 1], MAT.leaf, trees, lod > 1));
    if (lod > 1) {
      add(instanced(GEO.lampPost, MAT.metal, lampsAt), instanced(GEO.lampHead, MAT.lamp, lampsAt, false));
      const cones = instanced(GEO.lampCone, MAT.cone, lampsAt, false); if (cones) { cones.renderOrder = 3; add(cones); }
    }
  }
  add(dots(lampsAt.map(([x, y, z, r]) => [x + Math.cos(r) * .65, y + 4.92, z - Math.sin(r) * .65]), DOTS.lamp));
  // elevated metro: deck + pillars
  const deck = [], pil = [];
  for (const [k, h, p] of d.l) {
    if (k !== 2) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy), me = p[i] + dx / 2, mn = p[i + 1] + dy / 2;
      if (me < x0 || me >= x0 + CH || mn < y0 || mn >= y0 + CH) continue;
      deck.push([me, h - 1.3, -mn, Math.atan2(dy, dx), [l + .5, 1.3, 5.2], '#b3b1ad']);
      for (let s = 0; s < l; s += 24) pil.push([p[i] + dx * s / l, 0, -(p[i + 1] + dy * s / l), 0, [2, h - 1.3, 2], '#8d8b88']);
    }
  }
  add(...[deck, pil].map(l => { if (!l.length) return null; const g = M.box(1, 1, 1, 0, 0, 0, '#ffffff'); return instanced(g, MAT.plain, l); }));
  const wm = water.mesh(MAT.water); if (wm) { wm.userData.water = true; add(wm); }
  group.matrixAutoUpdate = false;
  group.userData.lod = lod; group.userData.lamps = lampsAt;
  return group;
}
export function disposeChunk(group) {
  group.traverse(o => { if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
  group.removeFromParent();
}
