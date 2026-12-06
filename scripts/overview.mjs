// Pre-renders a whole-city overview PNG (isometric, 0.15 px/m) so far-out views need no chunk loading.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { C, S, K, depth } from '../public/js/proj.js';
import { GROUND, WALLS, TILE, FLAT } from '../public/js/chunks.js';

const man = JSON.parse(fs.readFileSync('public/data/manifest.json'));
const SC = 0.15, ROADW = [14, 12, 11, 9, 8, 6.5, 5, 3.6, 3];
let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
for (const [e, n] of [[man.x0, man.y0], [man.x1, man.y0], [man.x0, man.y1], [man.x1, man.y1]]) { const X = e * C - n * S, Y = -(n * C + e * S) * K; minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y); }
minY -= 160 * K; minX -= 20; maxX += 20; maxY += 20;
const W = Math.ceil((maxX - minX) * SC), H = Math.ceil((maxY - minY) * SC), buf = Buffer.alloc(W * H * 3);
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const tx = (e, n) => (e * C - n * S - minX) * SC, ty = (e, n, z = 0) => (-(n * C + e * S) * K - z * K - minY) * SC;
const base = hex('#c9c0a8'); for (let i = 0; i < buf.length; i += 3) { buf[i] = base[0]; buf[i + 1] = base[1]; buf[i + 2] = base[2]; }

function fill(rings, col) { // rings: arrays of [x,y] image px; even-odd scanline
  let y0 = 1e9, y1 = -1e9; for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(H - 1, Math.ceil(y1));
  for (let y = y0; y <= y1; y++) {
    const xs = [], yc = y + .5;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i]; if ((a[1] > yc) !== (b[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) { const xa = Math.max(0, Math.round(xs[k])), xb = Math.min(W, Math.round(xs[k + 1])); for (let x = xa; x < xb; x++) { const o = (y * W + x) * 3; buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; } }
  }
}
const line = (p, w, col) => { // stroke polyline in world space as quads
  const hw = Math.max(w / 2, .55 / SC);
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy); if (l < .01) continue;
    const nx = -dy / l * hw, ny = dx / l * hw, ex = dx / l * hw, ey = dy / l * hw;
    const q = [[p[i] - ex + nx, p[i + 1] - ey + ny], [p[i + 2] + ex + nx, p[i + 3] + ey + ny], [p[i + 2] + ex - nx, p[i + 3] + ey - ny], [p[i] - ex - nx, p[i + 1] - ey - ny]];
    fill([q.map(([e, n]) => [tx(e, n), ty(e, n)])], col);
  }
};
const ring = (r, z = 0) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([tx(r[i], r[i + 1]), ty(r[i], r[i + 1], z)]); return o; };
const dark = (c, f) => c.map(v => Math.min(255, v * f | 0));

const chunks = fs.readdirSync('public/data/c').map(f => JSON.parse(fs.readFileSync('public/data/c/' + f)));
console.log('chunks loaded', chunks.length, 'image', W, 'x', H);
for (let k = 0; k <= 6; k++) for (const c of chunks) for (const [kk, rings] of c.g) if (kk === k) fill(rings.map(r => ring(r)), hex(GROUND[k]));
for (const c of chunks) for (const [k, w, p] of c.l) line(p, k === 2 ? 5 : w, k === 1 ? hex(GROUND[6]) : [90, 90, 96]);
for (let cls = 8; cls >= 0; cls--) for (const c of chunks) for (const [cc, , br, p] of c.r) if (cc === cls && !br) line(p, ROADW[cls] + (cls < 8 ? 1.5 : 0), cls >= 8 ? [219, 205, 178] : cls <= 2 ? [87, 90, 99] : cls <= 4 ? [100, 102, 110] : [116, 116, 122]);
for (const c of chunks) for (const [, , br, p] of c.r) if (br) line(p, 8, [110, 112, 119]);
const bl = []; for (const c of chunks) for (let i = 0; i < c.b.length; i++) bl.push(c.b[i]);
const cen = b => { let e = 0, n = 0; const p = b[3]; for (let i = 0; i < p.length; i += 2) { e += p[i]; n += p[i + 1]; } return [e / (p.length / 2), n / (p.length / 2)]; };
const keyed = bl.map(b => { const [e, n] = cen(b); return [depth(e, n), b]; }).sort((a, b) => b[0] - a[0]);
for (const [, b] of keyed) {
  const [h, type, v, p] = b; let a2 = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a2 += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  const area = Math.abs(a2) / 2, pitched = type === 1 || (type === 0 && area < 260) || (type === 2 && v % 2 === 0 && area < 700);
  const wall = hex(WALLS[type][v]), roof = hex(pitched ? TILE[(v + type) & 7] : FLAT[(v + 3) & 7]);
  fill([ring(p, 0)], dark(wall, .75)); fill([ring(p, h * .5)], dark(wall, .8)); fill([ring(p, h)], pitched ? roof : dark(roof, 1.02));
}
// PNG
const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) buf.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync('public/data/overview.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
man.ov = { s: SC, x: minX, y: minY, w: W, h: H }; fs.writeFileSync('public/data/manifest.json', JSON.stringify(man));
console.log('overview written', (fs.statSync('public/data/overview.png').size / 1e6).toFixed(1), 'MB');
