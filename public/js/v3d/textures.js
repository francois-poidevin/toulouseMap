// Procedural PBR texture sets (albedo, normal, roughness, emissive), generated once on canvases: no downloads.
import * as THREE from 'three';
import { mulberry32 } from '../proj.js';

const N = 512;
const rnd = mulberry32(1234);
const cv = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };

// draw(a, h, r, e): 2D contexts for albedo, height, roughness, emissive
function pbr(draw, bump = 2, emissive = false) {
  const c = [cv(), cv(), cv(), emissive ? cv() : null], x = c.map(k => k && k.getContext('2d', { willReadFrequently: true }));
  x[1].fillStyle = '#808080'; x[1].fillRect(0, 0, N, N);
  x[2].fillStyle = '#e8e8e8'; x[2].fillRect(0, 0, N, N);
  if (emissive) { x[3].fillStyle = '#000'; x[3].fillRect(0, 0, N, N); }
  draw(x[0], x[1], x[2], x[3]);
  // normal map from the height canvas (Sobel, wrapping)
  const h = x[1].getImageData(0, 0, N, N).data, nc = cv(), nx = nc.getContext('2d'), im = nx.createImageData(N, N), H = (i, j) => h[(((j + N) % N) * N + ((i + N) % N)) * 4] / 255;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (H(i + 1, j) - H(i - 1, j)) * bump, dy = (H(i, j + 1) - H(i, j - 1)) * bump, l = Math.hypot(dx, dy, 1), o = (j * N + i) * 4;
    im.data[o] = (-dx / l * .5 + .5) * 255; im.data[o + 1] = (dy / l * .5 + .5) * 255; im.data[o + 2] = (1 / l * .5 + .5) * 255; im.data[o + 3] = 255;
  }
  nx.putImageData(im, 0, 0);
  const m = { map: tex(c[0], true), normalMap: tex(nc), roughnessMap: tex(c[2]) };
  if (emissive) m.emissiveMap = tex(c[3], true);
  return m;
}
function noise(ctx, base, amp, cell = 4) {
  for (let y = 0; y < N; y += cell) for (let x = 0; x < N; x += cell) {
    const v = (rnd() - .5) * amp;
    ctx.fillStyle = `rgb(${base[0] + v | 0},${base[1] + v | 0},${base[2] + v | 0})`; ctx.fillRect(x, y, cell, cell);
  }
}
const rect = (ctx, col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
function bricks(a, h) {
  const bw = 32, bh = 12;
  rect(a, '#cbb7a2', 0, 0, N, N); rect(h, '#555', 0, 0, N, N);
  for (let y = 0, r = 0; y < N; y += bh, r++) for (let x = -(r & 1) * bw / 2; x < N; x += bw) {
    const v = rnd() * 40 - 20; rect(a, `rgb(${196 + v | 0},${112 + v * .7 | 0},${86 + v * .5 | 0})`, x + 1, y + 1, bw - 2, bh - 2); rect(h, '#999', x + 1, y + 1, bw - 2, bh - 2);
  }
}
// facade tile = 4 window bays (3 m) x 4 floors (3 m)
function facade(a, h, r, e, shutter) {
  const b = N / 4;
  for (let fy = 0; fy < 4; fy++) for (let fx = 0; fx < 4; fx++) {
    const x = fx * b + b * .3, y = fy * b + b * .2, w = b * .4, ht = b * .6;
    rect(a, '#efe7d8', x - 6, y - 6, w + 12, ht + 12); rect(h, '#ddd', x - 6, y - 6, w + 12, ht + 12);
    rect(a, '#2b3a4f', x, y, w, ht); rect(h, '#222', x, y, w, ht); rect(r, '#222', x, y, w, ht);
    rect(a, '#efe7d8', x + w / 2 - 2, y, 4, ht); rect(a, '#efe7d8', x, y + ht * .35, w, 3);
    if (shutter) for (const sx of [x - 24, x + w + 8]) { rect(a, shutter, sx, y, 16, ht); rect(h, '#bbb', sx, y, 16, ht); for (let k = 4; k < ht; k += 8) rect(h, '#777', sx, y + k, 16, 3); }
    rect(a, '#b9ab97', x - 10, y + ht + 6, w + 20, 7); rect(h, '#fff', x - 10, y + ht + 6, w + 20, 7);
    if (rnd() < .38) { rect(e, ['#ffc978', '#ffb45c', '#ffe2b0', '#cfe2ff'][rnd() * 4 | 0], x, y, w, ht); rect(e, '#000', x + w / 2 - 2, y, 4, ht); rect(e, '#000', x, y + ht * .35, w, 3); }
  }
}
export function makeTextures() {
  return {
    brick: pbr((a, h, r, e) => { bricks(a, h); facade(a, h, r, e, '#7d9a92'); }, 3, true),
    stucco: pbr((a, h, r, e) => { noise(a, [228, 214, 192], 18); noise(h, [128, 128, 128], 30); facade(a, h, r, e, '#8a6a55'); }, 2, true),
    glass: pbr((a, h, r, e) => {
      noise(a, [120, 140, 160], 10, 64); rect(r, '#222', 0, 0, N, N);
      for (let y = 0; y < N; y += N / 4) for (let x = 0; x < N; x += N / 8) if (rnd() < .3) rect(e, rnd() < .7 ? '#d8e8ff' : '#ffd9a0', x + 4, y + 20, N / 8 - 8, N / 4 - 36);
      for (let y = 0; y < N; y += N / 4) { rect(a, '#c8ccd0', 0, y, N, 14); rect(h, '#fff', 0, y, N, 14); rect(r, '#aaa', 0, y, N, 14); rect(e, '#000', 0, y, N, 14); }
      for (let x = 0; x < N; x += N / 8) { rect(a, '#8d949c', x, 0, 4, N); rect(h, '#eee', x, 0, 4, N); }
    }, 2, true),
    blank: pbr((a, h) => { bricks(a, h); }, 3),
    tile: pbr((a, h, r) => {
      const w = 32, t = 42;
      for (let y = 0; y < N; y += t) for (let x = 0; x < N; x += w) {
        const v = rnd() * 50 - 25, g = h.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#333'); g.addColorStop(.5, '#eee'); g.addColorStop(1, '#333');
        rect(a, `rgb(${188 + v | 0},${92 + v * .6 | 0},${62 + v * .4 | 0})`, x, y, w, t); h.fillStyle = g; h.fillRect(x, y, w, t);
        rect(a, 'rgba(0,0,0,.35)', x, y + t - 5, w, 5); rect(h, '#222', x, y + t - 5, w, 5);
      }
    }, 3),
    gravel: pbr((a, h) => { noise(a, [150, 150, 148], 50); noise(h, [128, 128, 128], 120); }, 2),
    asphalt: pbr((a, h, r) => { noise(a, [74, 76, 82], 30, 2); noise(h, [128, 128, 128], 90, 2); noise(r, [200, 200, 200], 60, 8); }, 1.5),
    paving: pbr((a, h) => { noise(a, [190, 181, 165], 22); rect(h, '#aaa', 0, 0, N, N); for (let k = 0; k < N; k += 32) { rect(a, '#9d9486', 0, k, N, 2); rect(a, '#9d9486', k, 0, 2, N); rect(h, '#444', 0, k, N, 2); rect(h, '#444', k, 0, 2, N); } }, 2),
    grass: pbr((a, h) => { noise(a, [205, 205, 205], 80, 3); noise(h, [128, 128, 128], 120, 3); }, 2),
  };
}
// tangent-space ripples for the water
export function waterNormals() {
  return pbr((a, h) => {
    const im = h.createImageData(N, N), T = Math.PI * 2 / N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = 128 + 30 * Math.sin((3 * x + 7 * y) * T) + 25 * Math.sin((11 * x - 5 * y) * T + 1) + 18 * Math.sin((-17 * x - 13 * y) * T + 2) + 12 * Math.sin((29 * x + 23 * y) * T), o = (y * N + x) * 4;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255;
    }
    h.putImageData(im, 0, 0);
  }, 6).normalMap;
}
