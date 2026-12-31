import { C, S, K, depth, shade } from './proj.js';

// ---------------------------------------------------------------- vehicle sprites (32 headings, tiny 3D boxes drawn through the map camera)
export const SS = 4, SW = 96, NH = 32;
const CAR_COLORS = ['#e8e8e8', '#e8e8e8', '#e8e8e8', '#2a2c30', '#2a2c30', '#8f949b', '#b9bdc3', '#b9bdc3', '#b23a34', '#3c5f94', '#cbb98e', '#3d6b4a', '#d49a2a'];
const TYPES = { car: { L: 4.3, W: 1.8 }, van: { L: 5.2, W: 2.0 }, bus: { L: 11, W: 2.5 }, truck: { L: 8, W: 2.5 }, metro: { L: 13, W: 2.2 }, loco: { L: 17, W: 2.9 }, coach: { L: 18, W: 2.9 }, tgvhead: { L: 18, W: 2.9 }, tgv: { L: 18, W: 2.9 }, wagon: { L: 14, W: 2.6 }, flat: { L: 14, W: 2.6 },
  earth: { L: 3.6, W: 3 }, cone: { L: .7, W: .7 }, barrier: { L: 2.2, W: .6 }, sign: { L: 1, W: 1 }, excavator: { L: 7, W: 2.8 }, worker: { L: .6, W: .6 }, bikerack: { L: 3.2, W: 1.6 }, trashtruck: { L: 9, W: 2.5 } }; // + city furniture (roadworks, bike stations, collection truck)
const sprites = new Map();

export function box(ctx, ang, ox, oy, L, W, z0, z1, side, top, ax, ay) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const pt = (u, v) => { const e = (ox + u) * ca - (oy + v) * sa, n = (ox + u) * sa + (oy + v) * ca; return [e, n]; };
  const X = e => 0, _ = X;
  const P = (e, n, z) => [(e * C - n * S) * SS + ax, (-(n * C + e * S) * K - z * K) * SS + ay];
  const cs = [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(([u, v]) => pt(u, v));
  for (let i = 0; i < 4; i++) {
    const a = cs[i], b = cs[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l; // ccw -> outward (dy,-dx)
    if (nx * S + ny * C >= 0) continue;
    ctx.fillStyle = shade(side, 0.62 + 0.5 * Math.max(0, nx * -0.83 + ny * -0.5));
    const A0 = P(a[0], a[1], z0), B0 = P(b[0], b[1], z0), B1 = P(b[0], b[1], z1), A1 = P(a[0], a[1], z1);
    ctx.beginPath(); ctx.moveTo(...A0); ctx.lineTo(...B0); ctx.lineTo(...B1); ctx.lineTo(...A1); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = shade(top, 1.08); ctx.beginPath(); cs.forEach((c, i) => { const q = P(c[0], c[1], z1); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }); ctx.closePath(); ctx.fill();
}

function make(type, color, h) {
  const cv = document.createElement('canvas'); cv.width = cv.height = SW; const ctx = cv.getContext('2d'), ang = h / NH * Math.PI * 2, { L, W } = TYPES[type];
  const ax = SW / 2, ay = SW / 2 + 8;
  const P = (e, n, z) => [(e * C - n * S) * SS + ax, (-(n * C + e * S) * K - z * K) * SS + ay];
  ctx.fillStyle = 'rgba(25,35,60,.28)'; const sh = P(.8 * L / 4, .5 * L / 4, 0);
  ctx.beginPath(); ctx.ellipse(sh[0], sh[1], L * SS * .5, W * SS * .4, 0, 0, 6.3); ctx.fill();
  if (type === 'car') { box(ctx, ang, 0, 0, L, W, .3, 1.0, color, color, ax, ay); box(ctx, ang, -.25, 0, 2.3, W * .9, 1.0, 1.55, '#34455c', color, ax, ay); }
  else if (type === 'van') { box(ctx, ang, 0, 0, L, W, .3, 1.2, color, color, ax, ay); box(ctx, ang, 0, 0, L * .8, W * .96, 1.2, 2.2, color, color, ax, ay); }
  else if (type === 'loco') { box(ctx, ang, 0, 0, L, W, .9, 3.9, color, color, ax, ay); box(ctx, ang, 0, 0, L + .04, W + .06, 2.5, 3.0, '#e4e4e0', '#e4e4e0', ax, ay); box(ctx, ang, 0, 0, L - 1.2, W * .7, 3.9, 4.2, '#6b6f74', '#6b6f74', ax, ay); } // 80s electric loco (BB "beton" livery)
  else if (type === 'coach') { box(ctx, ang, 0, 0, L, W, .8, 4.0, '#c9ccd0', '#d6d8dc', ax, ay); box(ctx, ang, 0, 0, L + .04, W + .06, 1.6, 2.3, '#2f5c8a', '#2f5c8a', ax, ay); box(ctx, ang, 0, 0, L - .8, W + .08, 2.6, 3.4, '#2e3b4d', '#2e3b4d', ax, ay); } // Corail
  else if (type === 'tgvhead') { box(ctx, ang, -1.8, 0, L - 3.6, W, .8, 4.0, color, color, ax, ay); box(ctx, ang, L / 2 - 1.8, 0, 3.6, W * .84, .8, 2.7, color, color, ax, ay); box(ctx, ang, -1.8, 0, L - 5, W * .7, 4.0, 4.3, '#6b6f74', '#6b6f74', ax, ay); box(ctx, ang, L / 2 - 1.8, 0, 3.4, W * .5, 2.7, 3.0, '#2e3b4d', '#2e3b4d', ax, ay); } // TGV Sud-Est power car, nose on +u
  else if (type === 'tgv') { box(ctx, ang, 0, 0, L, W, .8, 4.0, color, color, ax, ay); box(ctx, ang, 0, 0, L + .04, W + .06, 2.1, 3.2, '#efefea', '#efefea', ax, ay); box(ctx, ang, 0, 0, L - 1, W * .7, 4.0, 4.3, '#6b6f74', '#6b6f74', ax, ay); }
  else if (type === 'wagon') box(ctx, ang, 0, 0, L, W, .8, 3.7, color, color, ax, ay);
  else if (type === 'flat') { box(ctx, ang, 0, 0, L, W, .8, 1.1, '#44464b', '#44464b', ax, ay); box(ctx, ang, 0, 0, L - 1.2, W * .96, 1.1, 3.7, color, color, ax, ay); }
  else if (type === 'metro') { box(ctx, ang, 0, 0, L, W, .5, 3.5, '#e6e8ec', '#eef0f3', ax, ay); box(ctx, ang, 0, 0, L + .04, W + .06, .5, 1.2, color, color, ax, ay); box(ctx, ang, 0, 0, L - .6, W + .08, 1.7, 2.7, '#2e3b4d', '#e6e8ec', ax, ay); }
  else if (type === 'bus') { box(ctx, ang, 0, 0, L, W, .4, 3.1, color, color, ax, ay); box(ctx, ang, 0, 0, L - .5, W + .06, 1.5, 2.5, '#2e3b4d', color, ax, ay); }
  else if (type === 'earth') { for (const [u, v, l, w, z0, z1, col] of [[0, 0, 3.4, 2.8, 0, .4, '#7a5a3c'], [-.2, .1, 2.5, 2, .4, .8, '#8a6744'], [.1, -.1, 1.5, 1.2, .8, 1.15, '#77553a'], [0, 0, .7, .6, 1.15, 1.4, '#8f6c48'], [1.7, .9, .6, .5, 0, .3, '#8a6744']]) box(ctx, ang + z0, u, v, l, w, z0, z1, col, col, ax, ay); }
  else if (type === 'cone') { box(ctx, ang, 0, 0, .7, .7, 0, .08, '#2d2f33', '#2d2f33', ax, ay); box(ctx, ang, 0, 0, .46, .46, .08, .7, '#f0661e', '#f0661e', ax, ay); box(ctx, ang, 0, 0, .5, .5, .34, .46, '#f4f4f0', '#f4f4f0', ax, ay); }
  else if (type === 'barrier') { for (const u of [-.9, .9]) box(ctx, ang, u, 0, .12, .3, 0, .9, '#8d9096', '#8d9096', ax, ay); for (const [i, z] of [[0, .45], [1, .7]]) for (let k = 0; k < 4; k++) box(ctx, ang, -.8 + k * .53, 0, .54, .1, z - .1, z + .1, (k + i) % 2 ? '#f4f4f0' : '#d8352a', (k + i) % 2 ? '#f4f4f0' : '#d8352a', ax, ay); }
  else if (type === 'sign') { box(ctx, ang, 0, 0, .1, .1, 0, 1.9, '#8d9096', '#8d9096', ax, ay); box(ctx, ang, 0, 0, .08, .95, 1.1, 2.1, '#d8352a', '#d8352a', ax, ay); box(ctx, ang, .02, 0, .08, .55, 1.3, 1.9, '#f4f4f0', '#f4f4f0', ax, ay); box(ctx, ang, .04, 0, .08, .12, 1.45, 1.75, '#2d2f33', '#2d2f33', ax, ay); }
  else if (type === 'excavator') { box(ctx, ang, 0, 0, 4.6, 2.8, 0, .8, '#2d2f33', '#2d2f33', ax, ay); box(ctx, ang, -.5, 0, 2.6, 2.4, .8, 2.7, color, color, ax, ay); box(ctx, ang, .5, .25, 1.3, 1.5, 1.6, 2.5, '#34455c', color, ax, ay); box(ctx, ang, 2.6, 0, 3.4, .5, 2.1, 2.7, color, color, ax, ay); box(ctx, ang, 4.7, 0, 2.2, .45, 1.2, 1.8, color, color, ax, ay); box(ctx, ang, 5.8, 0, .8, 1.1, .3, 1.2, '#44464b', '#44464b', ax, ay); }
  else if (type === 'worker') { box(ctx, ang, 0, 0, .3, .4, 0, .8, '#2f3b52', '#2f3b52', ax, ay); box(ctx, ang, 0, 0, .34, .5, .8, 1.45, '#f0661e', '#f0661e', ax, ay); box(ctx, ang, 0, 0, .26, .26, 1.45, 1.7, '#d9a77c', '#d9a77c', ax, ay); box(ctx, ang, 0, 0, .3, .3, 1.7, 1.86, '#f2c418', '#f2c418', ax, ay); }
  else if (type === 'bikerack') { box(ctx, ang, 0, 0, 3.2, 1.6, 0, .12, '#7d8189', '#9a9ea6', ax, ay); for (let k = 0; k < 6; k++) { box(ctx, ang, -1.3 + k * .52, -.45, .08, .08, .12, 1.0, '#2e8b8b', '#2e8b8b', ax, ay); box(ctx, ang, -1.3 + k * .52, .45, .08, .08, .12, 1.0, '#2e8b8b', '#2e8b8b', ax, ay); box(ctx, ang, -1.3 + k * .52, 0, .08, .98, .94, 1.04, '#2e8b8b', '#2e8b8b', ax, ay); if (k % 2 === 0) box(ctx, ang, -1.3 + k * .52, 0, .06, 1.3, .3, .9, '#3a3d44', '#3a3d44', ax, ay); } box(ctx, ang, 1.7, 0, .3, .5, 0, 1.7, '#e8e8e8', '#e8e8e8', ax, ay); box(ctx, ang, 1.7, 0, .34, .56, 1.7, 2.3, color, color, ax, ay); }
  else if (type === 'trashtruck') { box(ctx, ang, 3.2, 0, 2.4, W, .55, 2.4, '#f1f1ee', '#f1f1ee', ax, ay); box(ctx, ang, 4.0, 0, .9, W * .9, 1.4, 2.1, '#34455c', '#34455c', ax, ay); box(ctx, ang, -.9, 0, 6.2, W, .55, 3.0, color, color, ax, ay); box(ctx, ang, -3.7, 0, .9, W * .96, .55, 3.2, '#3a3d44', '#3a3d44', ax, ay); box(ctx, ang, -.9, 0, 6.2, W + .04, 2.0, 2.2, '#f0661e', '#f0661e', ax, ay); for (const u of [3.2, -2.2, -.4]) for (const v of [-1.1, 1.1]) box(ctx, ang, u, v, 1, .3, 0, .9, '#1d1f22', '#1d1f22', ax, ay); box(ctx, ang, 1.7, 0, .5, .4, 3.0, 3.25, '#f2a31c', '#f2a31c', ax, ay); }
  else { box(ctx, ang, -2.6, 0, 5.2, W, .5, 3.4, '#f1f1ee', '#f1f1ee', ax, ay); box(ctx, ang, 2.6, 0, 2.2, W * .95, .4, 2.3, color, color, ax, ay); } // +u is the heading: cab in front, cargo box behind
  return cv;
}
export function sprite(type, color, h) { const k = type + color + h; let s = sprites.get(k); if (!s) sprites.set(k, s = make(type, color, h)); return s; }

// ---------------------------------------------------------------- graph + simulation
const WIDTH = [14, 12, 11, 9, 8, 6.5, 5];
const V0 = [27, 20, 15, 13.5, 12, 9.5, 5];
const A = 1.4, B = 2.2, S0 = 2.2, TH = 1.3, SQ = 2 * Math.sqrt(A * B);

export class Traffic {
  constructor() { this.out = new Map(); this.inn = new Map(); this.nodes = new Map(); this.ver = 0; this.time = 0; this.signals = []; this.edges = []; this.cars = []; this.chunkEdges = new Map(); this.spawnT = 0; }
  addChunk(ch) {
    const list = [];
    for (const [cls, ow, br, p, z] of ch.data.r) {
      if (cls > 6) continue;
      const mi = p.length >> 2 << 1, me = p[mi], mn = p[mi + 1];
      if (Math.floor(me / 500) !== ch.cx || Math.floor(mn / 500) !== ch.cy) continue; // owner chunk only
      list.push(this.mk(p, cls, !ow, br, z));
      if (!ow) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); list.push(this.mk(q, cls, true, br, z && z.slice().reverse())); }
    }
    this.chunkEdges.set(ch.key, list);
  }
  mk(p, cls, rev, br = 0, z = null) {
    const cum = [0]; for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    const e = { p, cum, len: cum[cum.length - 1], cls, a: p[0] + ',' + p[1], b: p[p.length - 2] + ',' + p[p.length - 1], cars: [], two: !!rev, v0: V0[cls], br, z };  // br: 0, or deck height in m (1 = bridge of unknown height)
    if (e.len < 1) e.len = 1;
    let l = this.out.get(e.a); if (!l) this.out.set(e.a, l = []); l.push(e); this.edges.push(e);
    let li = this.inn.get(e.b); if (!li) this.inn.set(e.b, li = []); li.push(e);
    this.ver++; this.nodes.delete(e.a); this.nodes.delete(e.b);
    return e;
  }
  // junction info (lazy, invalidated when edges are added): signalised (>=2 major roads cross) or priority box
  node(e) {
    if (e._v === this.ver) return e._n;
    let n = this.nodes.get(e.b);
    if (!n) {
      const ins = this.inn.get(e.b) || [], outs = this.out.get(e.b) || [], nb = new Set();
      for (const i of ins) nb.add(i.a); for (const o of outs) nb.add(o.b);
      n = { key: e.b, junction: nb.size >= 3, sig: null, holder: null, off: 0 };
      const major = ins.filter(i => i.cls <= 4);
      if (n.junction && major.length >= 2) {
        const ax = i => Math.atan2(i.p[i.p.length - 1] - i.p[i.p.length - 3], i.p[i.p.length - 2] - i.p[i.p.length - 4]), a0 = ax(major[0]), grp = new Map(); let g1 = 0;
        for (const i of ins) { const g = Math.abs(Math.sin(ax(i) - a0)) < .72 ? 0 : 1; grp.set(i, g); g1 += g; }
        if (g1 > 0) { n.sig = grp; let h = 0; for (const ch of n.key) h = (h * 31 + ch.charCodeAt(0)) | 0; n.off = (h >>> 0) % 70; n.e = major[0].p[major[0].p.length - 2]; n.n = major[0].p[major[0].p.length - 1]; this.signals.push(n); }
      }
      this.nodes.set(e.b, n);
    }
    e._v = this.ver; e._n = n; return n;
  }
  light(n, e) { // 70 s cycle: 31 green, 3 yellow, 1 all-red per phase
    const g = n.sig.get(e), u = ((this.time + n.off - g * 35) % 70 + 70) % 70;
    return u < 31 ? 'g' : u < 34 ? 'y' : 'r';
  }
  pos(e, s) { // -> e,n,heading
    const p = e.p, cum = e.cum; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(.01, cum[i] - cum[i - 1]), x0 = p[i * 2 - 2], y0 = p[i * 2 - 1], x1 = p[i * 2], y1 = p[i * 2 + 1];
    return [x0 + (x1 - x0) * Math.min(1, Math.max(0, t)), y0 + (y1 - y0) * Math.min(1, Math.max(0, t)), Math.atan2(y1 - y0, x1 - x0)];
  }
  pickNext(e) {
    const l = (this.out.get(e.b) || []).filter(o => !(o.b === e.a && o.a === e.b)); if (!l.length) return null;
    const hd = Math.atan2(e.p[e.p.length - 1] - e.p[e.p.length - 3], e.p[e.p.length - 2] - e.p[e.p.length - 4]);
    let best = null, ba = 9;
    const ang = o => { let d = Math.atan2(o.p[3] - o.p[1], o.p[2] - o.p[0]) - hd; while (d > Math.PI) d -= 6.283; while (d < -Math.PI) d += 6.283; return Math.abs(d); };
    for (const o of l) { const a = ang(o); if (a < ba) { ba = a; best = o; } }
    const pick = Math.random() < .62 ? best : l[Math.random() * l.length | 0];
    return { e: pick, turn: ang(pick) };
  }
  spawn(ce, cn, loaded, inView) {
    const keys = [...loaded]; if (!keys.length) return;
    const list = this.chunkEdges.get(keys[Math.random() * keys.length | 0]); if (!list || !list.length) return;
    const e = list[Math.random() * list.length | 0]; if (Math.random() > Math.min(1, e.len / 60) * (e.cls <= 4 ? 1 : .55)) return;
    const s = Math.random() * e.len, [pe, pn] = this.pos(e, s);
    if (!inView(pe, pn)) return;
    for (const c of e.cars) if (Math.abs(c.s - s) < 12) return;
    const r = Math.random(); let type = 'car';
    if (r > .97 && e.cls <= 4) type = 'bus'; else if (r > .92 && e.cls <= 3) type = 'truck'; else if (r > .86) type = 'van';
    const color = type === 'bus' ? (Math.random() < .5 ? '#c8352f' : '#e8e8e8') : type === 'truck' ? '#4b6a96' : CAR_COLORS[Math.random() * CAR_COLORS.length | 0];
    const nx = this.pickNext(e);
    const car = { e, s, v: e.v0 * .6, type, color, L: TYPES[type].L, lane: (Math.random() - .5) * (e.cls <= 3 ? 3.2 : 0), next: nx, vf: .85 + Math.random() * .3 };
    this.cars.push(car); e.cars.push(car);
  }
  update(dt, loaded, inView, cap) {
    dt = Math.min(dt, .05); this.time += dt;
    for (const car of this.cars) car.e.sorted = false;
    for (const car of this.cars) { const e = car.e; if (!e.sorted) { e.sorted = true; if (e.cars.length > 1) e.cars.sort((a, b) => a.s - b.s); } }
    for (const car of this.cars) {
      const e = car.e, idx = e.cars.indexOf(car); let gap = 1e9, vl = car.v;
      const lead = e.cars[idx + 1];
      if (lead) { gap = lead.s - car.s - (lead.L + car.L) / 2; vl = lead.v; }
      else if (car.next) { const rem = e.len - car.s; if (rem < 50) { const nc = car.next.e.cars; if (nc.length) { const f = nc[0]; gap = rem + f.s - (f.L + car.L) / 2; vl = f.v; } } }
      const rem = e.len - car.s;
      if (car.next && rem < 60) {
        const nd = this.node(e); let stop = false;
        if (nd.sig && nd.sig.has(e)) { const st = this.light(nd, e); if (st !== 'g' && rem > .8 && car.v * car.v / 7 < rem + 2) stop = true; }
        else if (nd.junction) {
          const h = nd.holder;
          if (h && (h.dead || h.hold !== nd)) nd.holder = null;
          if (nd.holder && nd.holder !== car) { if (rem < 30) stop = true; }
          else if (rem < 12) { nd.holder = car; car.hold = nd; }
        }
        if (stop) { const gv = Math.max(.1, rem - 1.8); if (gv < gap) { gap = gv; vl = 0; } }
      }
      let v0 = e.v0 * car.vf;
      if (car.next && rem < 20 && car.next.turn > .6) v0 = Math.min(v0, 4.5 + rem * .25); else if (car.next && rem < 14 && car.next.turn > .25) v0 = Math.min(v0, 8);
      const dv = car.v - vl, sStar = S0 + Math.max(0, car.v * TH + car.v * dv / SQ);
      const acc = Math.max(-6, A * (1 - (car.v / v0) ** 4 - (sStar / Math.max(.1, gap)) ** 2));
      car.v = Math.max(0, car.v + acc * dt); car.s += car.v * dt;
      car.wait = car.v < .2 ? (car.wait || 0) + dt : 0;
      if (car.hold && ((car.e.a === car.hold.key && car.s > 9) || (car.e.a !== car.hold.key && car.e.b !== car.hold.key))) { if (car.hold.holder === car) car.hold.holder = null; car.hold = null; }
      if (car.wait > (car.hold ? 12 : 50)) car.dead = true; // deadlock breaker
    }
    const keep = [];
    for (const car of this.cars) {
      let dead = !!car.dead;
      while (!dead && car.s >= car.e.len) {
        if (!car.next) { dead = true; break; }
        const old = car.e; car.s -= old.len; old.cars.splice(old.cars.indexOf(car), 1);
        car.e = car.next.e; car.e.cars.push(car); car.next = this.pickNext(car.e);
      }
      if (!dead) { const [pe, pn] = this.pos(car.e, car.s); if (!inView(pe, pn, 1.7)) dead = true; }
      if (dead) { car.dead = true; if (car.hold && car.hold.holder === car) car.hold.holder = null; const i = car.e.cars.indexOf(car); if (i >= 0) car.e.cars.splice(i, 1); } else keep.push(car);
    }
    this.cars = keep;
    this.spawnT += dt;
    for (let i = 0; i < 4 && this.cars.length < cap; i++) this.spawn(0, 0, loaded, inView);
  }
  drawLights(ctx, toScreen, z, W, H) {
    if (z < 1.1) return;
    const sz = Math.max(2, z * .9);
    for (const n of this.signals) {
      const [sx, sy] = toScreen(n.e, n.n, 0); if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) continue;
      for (const [e, g] of n.sig) {
        const p = e.p, k = p.length, dx = p[k - 2] - p[k - 4], dy = p[k - 1] - p[k - 3], l = Math.hypot(dx, dy) || 1;
        const le = p[k - 2] + (dy / l) * 5 - dx / l * 3, ln = p[k - 1] - (dx / l) * 5 - dy / l * 3; // right-hand side, before the stop line
        const st = this.light(n, e), [px, py] = toScreen(le, ln, 3.4);
        ctx.fillStyle = '#222'; ctx.fillRect(Math.round(px - sz * .6), Math.round(py - sz * .6), sz * 1.2, sz * 2.4);
        ctx.fillStyle = st === 'g' ? '#4dff6a' : st === 'y' ? '#ffc933' : '#ff3b30'; ctx.fillRect(Math.round(px - sz * .4), Math.round(py - sz * (st === 'r' ? .4 : st === 'y' ? .4 + .8 : .4 + 1.6)), sz * .8, sz * .8);
      }
    }
  }
  // returns drawable list [depth, e, n, heading, car]
  // pass: 'all' | 'ground' (not on bridges) | 'bridge' (only on bridges, lifted to the LiDAR deck height; drawn above the photo foreground)
  draw(ctx, toScreen, scale, pass = 'all') {
    const list = [];
    for (const car of this.cars) {
      if (pass !== 'all' && (pass === 'bridge') !== !!car.e.br) continue;
      const [pe, pn, hd] = this.pos(car.e, car.s), off = car.e.two ? 1.8 : 0, ll = off + car.lane; // right-hand traffic
      list.push([depth(pe, pn), pe + Math.sin(hd) * ll, pn - Math.cos(hd) * ll, hd, car]);
    }
    list.sort((a, b) => b[0] - a[0]);
    const k = scale / SS;
    for (const [, e, n, hd, car] of list) {
      const h = Math.round(((hd / (Math.PI * 2)) % 1 + 1) % 1 * NH) % NH, sp = sprite(car.type, car.color, h), [sx, sy] = toScreen(e, n, pass === 'bridge' && car.e.br > 1 ? car.e.br : 0);
      ctx.drawImage(sp, Math.round(sx - SW / 2 * k), Math.round(sy - (SW / 2 + 8) * k), SW * k, SW * k);
    }
  }
}
