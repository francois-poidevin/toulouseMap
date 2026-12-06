import { C, S, K, SUN_E, SUN_N, depth, mulberry32, shade, pip } from './proj.js';

export const LODS = [0.25, 0.8, 2];
export const CH = 500, MG = 40, HT = 110, GM = 15;

const BASE = '#c9c0a8';
export const GROUND = ['#c6bba3', '#aeaba3', '#d3c98c', '#8fb86b', '#5d8f4f', '#80ab5d', '#6f9fb4'];
const ROADW = [14, 12, 11, 9, 8, 6.5, 5, 3.6, 3];
export const WALLS = {
  0: ['#d9a98a', '#e3cfae', '#cf9a7b', '#e6d6bd', '#c98363', '#dfc6a6', '#bfa38f', '#d6a98a'],
  1: ['#e3cfae', '#d9b99a', '#e8d9c0', '#cf9c7e', '#d9a98a', '#efe2cc', '#c98b6c', '#dfc6a6'],
  2: ['#d9b9a0', '#cf9a7b', '#e6d6bd', '#c98363', '#bfa38f', '#e9ddc9', '#d6a98a', '#b8785a'],
  3: ['#b9bcc2', '#a5adb8', '#cfc8bd', '#9aa6b3', '#d8d2c6', '#b0b7bd', '#c5beb2', '#8f99a6'],
  4: ['#a8a9a6', '#b5b2a8', '#9fa4a8', '#c0bcb0', '#a9aeb2', '#b9b6ae', '#9c9d98', '#c4c0b6'],
  5: ['#dccfb4', '#d8c9ac', '#e0d4bc', '#d4c6a8', '#dccfb4', '#d8c9ac', '#e0d4bc', '#d4c6a8'],
  6: ['#e0b99c', '#d8a98a', '#e3cdb0', '#d19f80', '#e8c8a8', '#dcb494', '#d6a688', '#e3cdb0'],
  7: ['#b8b2a6', '#c4bcae', '#aaa89f', '#cfc8b8', '#b4aea0', '#c0baa8', '#a9a69a', '#cac2b2'],
};
export const TILE = ['#c4553a', '#b84a32', '#cf6340', '#a8442f', '#c96a48', '#b85a3c', '#9e4a36', '#d07048'];
export const FLAT = ['#8e9196', '#a2a5aa', '#7c8087', '#b0b2b0', '#999c9a', '#868a8f', '#a8a49c', '#94979c'];
const CROWN = [['#35703a', '#4a8a45', '#7db35f'], ['#3b6f40', '#528f4a', '#86bc6a'], ['#2f6a36', '#43803f', '#74aa58'], ['#4b7a38', '#629a48', '#98c46c']];

export function chunkGeom(cx, cy, s) {
  const x0 = cx * CH - MG, x1 = (cx + 1) * CH + MG, y0 = cy * CH - MG, y1 = (cy + 1) * CH + MG;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [e, n] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    const X = e * C - n * S, Y = -(n * C + e * S) * K;
    minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y);
  }
  minY -= HT * K;
  const ox = Math.floor(minX * s), oy = Math.floor(minY * s);
  return { ox, oy, w: Math.ceil(maxX * s) - ox, h: Math.ceil(maxY * s) - oy, x: ox / s, y: oy / s };
}

// ------------------------------------------------------------------ data preparation (trees, water glints, parks)
export function prepChunk(ch) {
  const d = ch.data, x0 = ch.cx * CH, y0 = ch.cy * CH, rnd = mulberry32((ch.cx * 73856093) ^ (ch.cy * 19349663) ^ 7);
  const bh = new Map(), bc = (e, n) => ((e / 20) | 0) * 8192 + ((n / 20) | 0), bpoly = [];
  // building centroid depth + spatial hash
  ch.bdepth = new Float32Array(d.b.length);
  d.b.forEach((b, i) => {
    const p = b[3]; let ce = 0, cn = 0, a = 1e9, bb = 1e9, c = -1e9, dd = -1e9;
    for (let k = 0; k < p.length; k += 2) { ce += p[k]; cn += p[k + 1]; a = Math.min(a, p[k]); c = Math.max(c, p[k]); bb = Math.min(bb, p[k + 1]); dd = Math.max(dd, p[k + 1]); }
    ce /= p.length / 2; cn /= p.length / 2; ch.bdepth[i] = depth(ce, cn);
    for (let x = Math.floor(a / 20); x <= Math.floor(c / 20); x++) for (let y = Math.floor(bb / 20); y <= Math.floor(dd / 20); y++) { const k = x * 8192 + y; let l = bh.get(k); if (!l) bh.set(k, l = []); l.push(i); }
  });
  const blocked = (e, n) => { const l = bh.get(bc(e, n)); if (l) for (const i of l) if (pip([d.b[i][3]], e, n)) return true; return false; };
  const roadCells = new Set(), rc = (e, n) => Math.floor(e / 5) * 8192 + Math.floor(n / 5);
  for (const [cls, , , p] of d.r) {
    const hw = ROADW[cls] / 2 + 1.5, rad = Math.ceil(hw / 5);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], len = Math.hypot(dx, dy), st = Math.max(1, Math.ceil(len / 3));
      for (let k = 0; k <= st; k++) { const e = p[i] + dx * k / st, n = p[i + 1] + dy * k / st; for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) roadCells.add(rc(e + a * 5, n + b * 5)); }
    }
  }
  const inCore = (e, n) => e >= x0 && e < x0 + CH && n >= y0 && n < y0 + CH;
  const trees = [];
  for (let i = 0; i < d.t.length; i += 2) if (inCore(d.t[i], d.t[i + 1])) trees.push(d.t[i], d.t[i + 1], 2 + rnd() * 1.6, rnd() * 4 | 0);
  ch.parks = [];
  for (const [k, rings] of d.g) {
    if (k !== 3 && k !== 4) continue;
    let a = 1e9, b = 1e9, c = -1e9, e = -1e9;
    for (let i = 0; i < rings[0].length; i += 2) { a = Math.min(a, rings[0][i]); c = Math.max(c, rings[0][i]); b = Math.min(b, rings[0][i + 1]); e = Math.max(e, rings[0][i + 1]); }
    const sp = k === 4 ? 6.5 : 12, pr = k === 4 ? 0.95 : 0.5;
    for (let gx = Math.max(a, x0); gx < Math.min(c, x0 + CH); gx += sp) for (let gy = Math.max(b, y0); gy < Math.min(e, y0 + CH); gy += sp) {
      const px = gx + (rnd() - .5) * sp, py = gy + (rnd() - .5) * sp;
      if (rnd() > pr || trees.length > 18000) continue;
      if (!inCore(px, py) || !pip(rings, px, py) || roadCells.has(rc(px, py)) || blocked(px, py)) continue;
      trees.push(px, py, (k === 4 ? 2.4 : 2.2) + rnd() * 1.7, rnd() * 4 | 0);
    }
    if (k === 3 && c - a > 40 && e - b > 40) { const cx = (a + c) / 2, cy = (b + e) / 2; if (inCore(cx, cy) && pip(rings, cx, cy) && ch.parks.length < 2) ch.parks.push([cx, cy]); }
  }
  for (const [cls, , br, p] of d.r) {
    if (cls < 3 || cls > 6 || br) continue;
    const off = ROADW[cls] / 2 + 2.6; let carry = 8;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], len = Math.hypot(dx, dy); if (len < 1) continue;
      const nx = -dy / len, ny = dx / len;
      for (let t = carry; t < len; t += 17) {
        const e = p[i] + dx * t / len, n = p[i + 1] + dy * t / len;
        for (const sd of [-1, 1]) { const te = e + nx * off * sd, tn = n + ny * off * sd; if (rnd() < .38 && inCore(te, tn) && !blocked(te, tn)) trees.push(te, tn, 1.8 + rnd() * 1.4, rnd() * 4 | 0); }
        carry = t + 17 - len;
      }
      carry = Math.max(0, carry);
    }
  }
  ch.trees = trees;
  // water glint points
  ch.water = [];
  for (const [k, rings] of d.g) {
    if (k !== 6) continue;
    let a = 1e9, b = 1e9, c = -1e9, e = -1e9;
    for (let i = 0; i < rings[0].length; i += 2) { a = Math.min(a, rings[0][i]); c = Math.max(c, rings[0][i]); b = Math.min(b, rings[0][i + 1]); e = Math.max(e, rings[0][i + 1]); }
    for (let gx = Math.max(a, x0); gx < Math.min(c, x0 + CH); gx += 14) for (let gy = Math.max(b, y0); gy < Math.min(e, y0 + CH); gy += 14) {
      const px = gx + rnd() * 14, py = gy + rnd() * 14;
      if (ch.water.length < 600 && inCore(px, py) && pip(rings, px, py)) ch.water.push(px, py, rnd() * 6.28);
    }
  }
}

// ------------------------------------------------------------------ rendering
function posterize(ctx, w, h) {
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 110) { d[i + 3] = 0; continue; }
    d[i + 3] = 255; d[i] = (d[i] + 7) / 14 | 0; d[i] *= 14; d[i + 1] = (d[i + 1] + 7) / 14 | 0; d[i + 1] *= 14; d[i + 2] = (d[i + 2] + 7) / 14 | 0; d[i + 2] *= 14;
  }
  ctx.putImageData(im, 0, 0);
}

function drawGround(ctx, ch, s, g) {
  const d = ch.data, x0 = ch.cx * CH, y0 = ch.cy * CH;
  ctx.setTransform(s * C, -s * S * K, -s * S, -s * C * K, -g.ox, -g.oy);
  ctx.save(); ctx.beginPath(); ctx.rect(x0 - GM, y0 - GM, CH + 2 * GM, CH + 2 * GM); ctx.clip();
  ctx.fillStyle = BASE; ctx.fillRect(x0 - 1, y0 - 1, CH + 2, CH + 2);
  for (const [k, rings] of d.g) {
    ctx.beginPath();
    for (const r of rings) { ctx.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]); ctx.closePath(); }
    ctx.fillStyle = GROUND[k]; ctx.fill('evenodd');
  }
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const [k, w, p] of d.l) {
    if (k === 2) continue; // elevated metro: drawn with the buildings
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    if (k === 1) { ctx.strokeStyle = GROUND[6]; ctx.lineWidth = w; ctx.stroke(); }
    else { ctx.strokeStyle = '#59595f'; ctx.lineWidth = 2.2; ctx.stroke(); ctx.strokeStyle = '#968a78'; ctx.lineWidth = 3.2; ctx.setLineDash([.7, 1.5]); ctx.stroke(); ctx.setLineDash([]); }
  }
  const byCls = [[], [], [], [], [], [], [], [], []], bridges = [];
  for (const r of d.r) (r[2] ? bridges : byCls[r[0]]).push(r);
  for (let cls = 8; cls >= 0; cls--) {
    const l = byCls[cls]; if (!l.length) continue;
    const w = ROADW[cls]; ctx.lineWidth = cls >= 8 ? w : w + 1.8; ctx.strokeStyle = cls >= 8 ? '#dbcdb2' : '#bdb7a9';
    ctx.beginPath(); for (const r of l) { const p = r[3]; ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); } ctx.stroke();
  }
  for (let cls = 7; cls >= 0; cls--) {
    const l = byCls[cls]; if (!l.length) continue;
    ctx.lineWidth = ROADW[cls]; ctx.strokeStyle = cls <= 2 ? '#575a63' : cls <= 4 ? '#64666e' : '#74747a';
    ctx.beginPath(); for (const r of l) { const p = r[3]; ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); } ctx.stroke();
  }
  if (s >= 0.7) {
    ctx.lineCap = 'butt'; ctx.lineWidth = Math.max(.3, .9 / s); ctx.strokeStyle = '#d6d2c2'; ctx.setLineDash([3, 4.5]);
    ctx.beginPath(); for (let cls = 0; cls <= 4; cls++) for (const r of byCls[cls]) { if (r[1]) continue; const p = r[3]; ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); } ctx.stroke();
    ctx.setLineDash([]); ctx.lineCap = 'round';
  }
  if (bridges.length) {
    for (const [wd, col] of [[1.8, '#4a4a50'], [0, '#6e7077']]) {
      for (const r of bridges) { ctx.lineWidth = ROADW[r[0]] + wd; ctx.strokeStyle = col; ctx.beginPath(); const p = r[3]; ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); }
    }
  }
  ctx.restore();
}

const hull = pts => { // monotone chain on [x,y] pairs
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
};
const SHE = -SUN_E, SHN = -SUN_N;

function drawBuilding(ctx, b, s, ox, oy, detail) {
  const [h, type, v, p] = b, n = p.length / 2;
  const X = (e, nn) => (e * C - nn * S) * s - ox, Y = (e, nn, z) => (-(nn * C + e * S) * K - z * K) * s - oy;
  let a2 = 0, minu = 1e9, maxu = -1e9; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a2 += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  const area = Math.abs(a2) / 2, ccw = a2 > 0;
  // pitched roof candidate (near-rectangular footprints)
  let pitched = false, ang = 0, u0 = 0, u1 = 0, v0 = 0, v1 = 0;
  const wantPitch = type === 1 || (type === 0 && area < 260) || (type === 2 && v % 2 === 0 && area < 700) || ((type === 6 || type === 7) && area < 300);
  if (wantPitch && n >= 4 && n <= 12) {
    let best = 0, bl = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); if (l > bl) { bl = l; best = i; } }
    const j = (best + 1) % n; ang = Math.atan2(p[j * 2 + 1] - p[best * 2 + 1], p[j * 2] - p[best * 2]);
    const ca = Math.cos(ang), sa = Math.sin(ang); u0 = v0 = 1e9; u1 = v1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { const u = p[i] * ca + p[i + 1] * sa, w = -p[i] * sa + p[i + 1] * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, w); v1 = Math.max(v1, w); }
    pitched = area / ((u1 - u0) * (v1 - v0)) > 0.8 && v1 - v0 < 16 && v1 - v0 > 2.5;
  }
  const wallHex = WALLS[type][v], roofHex = pitched ? (type === 5 ? '#6f7885' : TILE[(v + type) & 7]) : FLAT[(v + 3) & 7];
  // walls
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, e1 = p[i * 2], n1 = p[i * 2 + 1], e2 = p[j * 2], n2 = p[j * 2 + 1];
    const dx = e2 - e1, dy = n2 - n1, len = Math.hypot(dx, dy); if (len < 0.3) continue;
    const nx = (ccw ? dy : -dy) / len, ny = (ccw ? -dx : dx) / len;
    if (nx * S + ny * C >= 0) continue;
    const lit = Math.max(0, nx * SUN_E + ny * SUN_N);
    ctx.fillStyle = shade(wallHex, 0.66 + 0.5 * lit);
    ctx.beginPath(); ctx.moveTo(X(e1, n1), Y(e1, n1, 0)); ctx.lineTo(X(e2, n2), Y(e2, n2, 0)); ctx.lineTo(X(e2, n2), Y(e2, n2, h)); ctx.lineTo(X(e1, n1), Y(e1, n1, h)); ctx.closePath(); ctx.fill();
    if (detail && len > 3.2 && h >= 5.5) {
      ctx.fillStyle = h < 9 && type !== 3 ? shade('#46566e', 0.7 + 0.5 * lit) : shade('#3b4a63', 0.7 + 0.5 * lit);
      ctx.beginPath(); const ux = dx / len, uy = dy / len;
      for (let z = 1.1; z + 1.5 < h; z += 3) for (let t = 1; t + 1.2 < len - .6; t += 2.7) {
        const ae = e1 + ux * t, an = n1 + uy * t, be = ae + ux * 1.2, bn = an + uy * 1.2;
        ctx.moveTo(X(ae, an), Y(ae, an, z)); ctx.lineTo(X(be, bn), Y(be, bn, z)); ctx.lineTo(X(be, bn), Y(be, bn, z + 1.5)); ctx.lineTo(X(ae, an), Y(ae, an, z + 1.5));
      }
      ctx.fill();
    }
  }
  // roof
  if (pitched) {
    const ca = Math.cos(ang), sa = Math.sin(ang), vm = (v0 + v1) / 2, rh = Math.min(4, (v1 - v0) * 0.36);
    const W = (u, w, z) => { const e = u * ca - w * sa, nn = u * sa + w * ca; return [X(e, nn), Y(e, nn, z)]; };
    for (const eu of [u0, u1]) { // gable triangles
      const nx = eu === u1 ? ca : -ca, ny = eu === u1 ? sa : -sa; if (nx * S + ny * C >= 0) continue;
      ctx.fillStyle = shade(wallHex, 0.66 + 0.5 * Math.max(0, nx * SUN_E + ny * SUN_N));
      const A = W(eu, v0, h), B = W(eu, v1, h), T = W(eu, vm, h + rh);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(T[0], T[1]); ctx.closePath(); ctx.fill();
    }
    for (const sd of [-1, 1]) {
      const wa = sd < 0 ? v0 : v1, hn = [-sd * sa, sd * ca]; // horizontal outward normal of this plane
      const nl = Math.hypot(rh, (v1 - v0) / 2), n3 = [hn[0] * rh / nl, hn[1] * rh / nl, ((v1 - v0) / 2) / nl];
      const lit = Math.max(0, n3[0] * SUN_E * .64 + n3[1] * SUN_N * .64 + n3[2] * .77);
      ctx.fillStyle = shade(roofHex, 0.5 + 0.8 * lit);
      const A = W(u0, wa, h), B = W(u1, wa, h), Cc = W(u1, vm, h + rh), D = W(u0, vm, h + rh);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(Cc[0], Cc[1]); ctx.lineTo(D[0], D[1]); ctx.closePath(); ctx.fill();
    }
  } else {
    ctx.fillStyle = shade(roofHex, 1.02); ctx.beginPath(); ctx.moveTo(X(p[0], p[1]), Y(p[0], p[1], h));
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(X(p[i], p[i + 1]), Y(p[i], p[i + 1], h)); ctx.closePath(); ctx.fill();
    if (detail) { ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.stroke(); }
  }
}

// one slab of the elevated metro: a box from z0 to z1 along a rectangle [e,n,...] (4 corners, counter-clockwise)
function drawSlab(ctx, q, z0, z1, s, ox, oy, wallHex, topHex) {
  const X = (e, n) => (e * C - n * S) * s - ox, Y = (e, n, z) => (-(n * C + e * S) * K - z * K) * s - oy;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, e1 = q[i * 2], n1 = q[i * 2 + 1], e2 = q[j * 2], n2 = q[j * 2 + 1], dx = e2 - e1, dy = n2 - n1, l = Math.hypot(dx, dy); if (l < .05) continue;
    const nx = dy / l, ny = -dx / l; if (nx * S + ny * C >= 0) continue;
    ctx.fillStyle = shade(wallHex, 0.66 + 0.5 * Math.max(0, nx * SUN_E + ny * SUN_N));
    ctx.beginPath(); ctx.moveTo(X(e1, n1), Y(e1, n1, z0)); ctx.lineTo(X(e2, n2), Y(e2, n2, z0)); ctx.lineTo(X(e2, n2), Y(e2, n2, z1)); ctx.lineTo(X(e1, n1), Y(e1, n1, z1)); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = topHex; ctx.beginPath(); for (let i = 0; i < 4; i++) { const x = X(q[i * 2], q[i * 2 + 1]), y = Y(q[i * 2], q[i * 2 + 1], z1); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); ctx.fill();
}
const rect = (e1, n1, e2, n2, hw) => { const dx = e2 - e1, dy = n2 - n1, l = Math.hypot(dx, dy) || 1, nx = -dy / l * hw, ny = dx / l * hw; return [e1 - nx, n1 - ny, e2 - nx, n2 - ny, e2 + nx, n2 + ny, e1 + nx, n1 + ny]; };
// elevated metro pieces (<= 12 m) owned by this chunk: deck [h-1.3, h], rails strip, pillars every ~24 m
function metroPieces(ch) {
  const out = [], x0 = ch.cx * CH, y0 = ch.cy * CH;
  for (const [k, h, p] of ch.data.l) {
    if (k !== 2) continue;
    let acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const e1 = p[i], n1 = p[i + 1], dx = p[i + 2] - e1, dy = p[i + 3] - n1, len = Math.hypot(dx, dy), st = Math.max(1, Math.ceil(len / 12));
      for (let t = 0; t < st; t++) {
        const a = [e1 + dx * t / st, n1 + dy * t / st], b = [e1 + dx * (t + 1) / st, n1 + dy * (t + 1) / st], me = (a[0] + b[0]) / 2, mn = (a[1] + b[1]) / 2;
        acc += len / st; if (me < x0 || me >= x0 + CH || mn < y0 || mn >= y0 + CH) continue;
        out.push({ a, b, h, d: depth(me, mn), pillar: acc > 24 && (acc = 0, true) });
      }
    }
  }
  return out;
}
function drawMetro(ctx, m, s, ox, oy) {
  const [a, b] = [m.a, m.b], h = m.h;
  if (m.pillar && h > 3) drawSlab(ctx, [a[0] - 1.1, a[1] - 1.1, a[0] + 1.1, a[1] - 1.1, a[0] + 1.1, a[1] + 1.1, a[0] - 1.1, a[1] + 1.1], 0, h - 1.3, s, ox, oy, '#8d8b88', '#a8a6a2');
  drawSlab(ctx, rect(a[0], a[1], b[0], b[1], 2.6), h - 1.3, h, s, ox, oy, '#9a9894', '#b3b1ad');
  drawSlab(ctx, rect(a[0], a[1], b[0], b[1], .9), h, h + .15, s, ox, oy, '#4a4a50', '#5a5a62');
}

function drawTree(ctx, e, n, r, tint, s, ox, oy, detail) {
  const X = (a, b) => (a * C - b * S) * s - ox, Y = (a, b, z) => (-(b * C + a * S) * K - z * K) * s - oy;
  const hc = r * 1.5 + 1.6, xc = X(e, n), yc = Y(e, n, hc), rr = Math.max(1, r * s);
  ctx.fillStyle = 'rgba(25,35,60,.26)'; ctx.beginPath(); ctx.ellipse(X(e + SHE * r, n + SHN * r), Y(e + SHE * r, n + SHN * r, 0), rr * 1.05, rr * .65, 0, 0, 6.3); ctx.fill();
  if (detail) { ctx.strokeStyle = '#6b4a32'; ctx.lineWidth = Math.max(1, .45 * s); ctx.beginPath(); ctx.moveTo(X(e, n), Y(e, n, 0)); ctx.lineTo(xc, yc); ctx.stroke(); }
  const cs = CROWN[tint];
  ctx.fillStyle = cs[0]; ctx.beginPath(); ctx.arc(xc, yc, rr, 0, 6.3); ctx.fill();
  if (rr > 1.6) {
    ctx.fillStyle = cs[1]; ctx.beginPath(); ctx.arc(xc - .12 * rr, yc - .16 * rr, rr * .8, 0, 6.3); ctx.fill();
    ctx.fillStyle = cs[2]; ctx.beginPath(); ctx.arc(xc - .3 * rr, yc - .36 * rr, rr * .4, 0, 6.3); ctx.fill();
  }
}

function drawBuildingLayer(ctx, tc, ch, s, g) {
  const d = ch.data, detail = s >= 1.5;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const X = (e, n) => (e * C - n * S) * s - g.ox, Y = (e, n, z) => (-(n * C + e * S) * K - z * K) * s - g.oy;
  // shadows
  ctx.fillStyle = 'rgba(30,38,70,.30)';
  for (const [h, , , p] of d.b) {
    if (h < 3.5) continue; const L = Math.min(Math.max(h * .7, 2), 26), pts = [];
    for (let i = 0; i < p.length; i += 2) { pts.push([X(p[i], p[i + 1]), Y(p[i], p[i + 1], 0)]); pts.push([X(p[i] + SHE * L, p[i + 1] + SHN * L), Y(p[i] + SHE * L, p[i + 1] + SHN * L, 0)]); }
    const hl = hull(pts); ctx.beginPath(); ctx.moveTo(hl[0][0], hl[0][1]); for (let i = 1; i < hl.length; i++) ctx.lineTo(hl[i][0], hl[i][1]); ctx.closePath(); ctx.fill();
  }
  const items = [];
  for (let i = 0; i < d.b.length; i++) items.push([ch.bdepth[i], 0, i]);
  for (const m of metroPieces(ch)) items.push([m.d, 2, m]);
  if (tc) for (let i = 0; i < ch.trees.length; i += 4) items.push([depth(ch.trees[i], ch.trees[i + 1]), 1, i]);
  items.sort((a, b) => b[0] - a[0]);
  if (tc) tc.setTransform(1, 0, 0, 1, 0, 0);
  for (const [, k, i] of items) {
    if (k === 2) { drawMetro(ctx, i, s, g.ox, g.oy); if (tc) { tc.globalCompositeOperation = 'destination-out'; drawMetro(tc, i, s, g.ox, g.oy); tc.globalCompositeOperation = 'source-over'; } }
    else if (k === 0) {
      drawBuilding(ctx, d.b[i], s, g.ox, g.oy, detail);
      if (tc) { tc.globalCompositeOperation = 'destination-out'; drawBuilding(tc, d.b[i], s, g.ox, g.oy, false); tc.globalCompositeOperation = 'source-over'; } // nearer buildings hide farther trees
    } else drawTree(tc, ch.trees[i], ch.trees[i + 1], ch.trees[i + 2], ch.trees[i + 3], s, g.ox, g.oy, detail);
  }
}

export function renderLod(ch, li) {
  const s = LODS[li], g = chunkGeom(ch.cx, ch.cy, s), hasTrees = s >= 0.7;
  const mk = () => { const c = document.createElement('canvas'); c.width = g.w; c.height = g.h; return c; };
  const ground = mk(), bld = mk(), trees = hasTrees ? mk() : null;
  const gc = ground.getContext('2d', { willReadFrequently: true }), bc = bld.getContext('2d', { willReadFrequently: true }), tc = trees && trees.getContext('2d', { willReadFrequently: true });
  drawGround(gc, ch, s, g); drawBuildingLayer(bc, tc, ch, s, g);
  gc.setTransform(1, 0, 0, 1, 0, 0); posterize(gc, g.w, g.h); posterize(bc, g.w, g.h); if (tc) posterize(tc, g.w, g.h);
  return { g, ground, bld, trees, px: g.w * g.h * (hasTrees ? 3 : 2), used: 0 };
}
