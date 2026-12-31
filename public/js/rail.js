import { depth } from './proj.js';
import { SS, SW, NH, sprite } from './traffic.js';

// Trains on the main-line OSM railways (public/data/rail.json). A train is spawned just outside the view: a route is walked back and forward
// through the junctions (smoothest continuation), and the consist runs along it. 80s locomotive + Corail, TGV Sud-Est, long freight.
const GAP = .4, FRT = ['#7a4a38', '#6b6f74', '#44566a', '#8a7a5a', '#a2452f', '#3d6b4a'], CONT = ['#b8452f', '#2f5f8a', '#d8a030', '#5d7a52', '#8d9096'];
const pick = a => a[Math.random() * a.length | 0];
function consist(kind) { // [type, colour, reversed] from head to tail
  if (kind === 'tgv') return [['tgvhead', '#d9731f', 0], ...Array(8).fill(['tgv', '#d9731f', 0]), ['tgvhead', '#d9731f', 1]];
  if (kind === 'loco') return [['loco', '#5b7592', 0], ...Array(5 + (Math.random() * 3 | 0)).fill(['coach', '', 0])];
  const u = [['loco', '#3d6b4a', 0]], n = 22 + (Math.random() * 10 | 0), flat = Math.random() < .35; // freight: boxcars or container flats
  for (let i = 0; i < n; i++) u.push(flat ? ['flat', pick(CONT), 0] : ['wagon', pick(FRT), 0]);
  return u;
}
const SCHED = { TGV: ['#c9ced6', 8], OUIGO: ['#e0388c', 8], TER: ['#b8315a', 3], IC: ['#3d6b4a', 6] }; // real timetable trains: colour, cars
export function schedConsist(ty) {
  const [col, n] = SCHED[ty] || SCHED.TER;
  return ty === 'TGV' || ty === 'OUIGO' ? [['tgvhead', col, 0], ...Array(n).fill(['tgv', col, 0]), ['tgvhead', col, 1]] : [['loco', col, 0], ...Array(n).fill(['coach', '', 0])];
}
const SPEED = { tgv: 38, loco: 24, freight: 15 };
const cell = (e, n) => Math.floor(e / 100) + ',' + Math.floor(n / 100);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Rails {
  constructor({ ways, stations = [], up = [] }) {
    this.up = new Map(); // raised track segments by 100 m cell
    for (const [p, z] of up) for (let i = 0; i + 3 < p.length; i += 2) {
      const s = [p[i], p[i + 1], p[i + 2], p[i + 3], z[i / 2], z[i / 2 + 1]];
      for (const k of new Set([cell(s[0], s[1]), cell(s[2], s[3])])) (this.up.get(k) || this.up.set(k, []).get(k)).push(s);
    }
    this.ways = ways.filter(p => p.length >= 4); this.stations = stations; this.trains = []; this.spawnT = 1; this.blockers = []; // [e, n] centres of timetable trains
    this.node = new Map(); const k = (p, i) => p[i] + ',' + p[i + 1];
    this.ways.forEach((p, i) => { for (const [e, end] of [[k(p, 0), 0], [k(p, p.length - 2), 1]]) (this.node.get(e) || this.node.set(e, []).get(e)).push([i, end]); });
    this.mid = this.ways.map(p => { const m = p.length >> 2 << 1; return [p[m], p[m + 1]]; });
  }
  pts(w, d) { const p = this.ways[w], o = []; if (d > 0) for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); else for (let i = p.length - 2; i >= 0; i -= 2) o.push([p[i], p[i + 1]]); return o; }
  // follows way w in direction d (1: first->last point) then keeps going through junctions while the turn is gentle, up to ~len metres
  walk(w, d, len) {
    const out = [], used = []; let acc = 0, guard = 0;
    while (guard++ < 400) {
      used.push(w);
      const q = this.pts(w, d); for (let i = out.length ? 1 : 0; i < q.length; i++) { if (out.length) acc += dist(out[out.length - 1], q[i]); out.push(q[i]); }
      if (acc >= len) break;
      const tip = out[out.length - 1], a = out[out.length - 2], hd = Math.atan2(tip[1] - a[1], tip[0] - a[0]), cands = [];
      for (const [j, end] of this.node.get(tip[0] + ',' + tip[1]) || []) {
        if (j === w) continue; const dj = end === 0 ? 1 : -1, r = this.pts(j, dj), t = Math.atan2(r[1][1] - r[0][1], r[1][0] - r[0][0]);
        if (Math.cos(t - hd) > .64) cands.push([j, dj]);
      }
      if (!cands.length) break; [w, d] = pick(cands);
    }
    out.used = used; return out;
  }
  spawn(inView, spanM) {
    const vis = []; this.mid.forEach((m, i) => { if (inView(m[0], m[1], 1)) vis.push(i); }); if (!vis.length) return;
    const r = Math.random(), kind = r < .3 ? 'tgv' : r < .6 ? 'loco' : 'freight', cons = consist(kind), w = pick(vis), d = Math.random() < .5 ? 1 : -1;
    const total = cons.reduce((a, [t]) => a + this.L(t) + GAP, 0), bk = this.walk(w, -d, spanM + total), back = bk.slice().reverse(), fw = this.walk(w, d, spanM * 2 + total);
    const route = back.concat(fw.slice(this.ways[w].length / 2)), cum = [0]; for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + dist(route[i], route[i - 1]));
    if (cum[cum.length - 1] < total + 50) return;
    for (const b of this.blockers) if (route.some(p => dist(p, b) < 150)) return; // a timetable train is about: keep clear of it
    const ways = new Set([...bk.used, ...fw.used]);
    for (const o of this.trains) for (const x of ways) if (o.ways.has(x)) return; // a track is never shared by two trains
    const t = { route, cum, len: cum[cum.length - 1], cons, total, s: total, v: 0, vc: SPEED[kind] * (.85 + Math.random() * .3), ways, seen: false, hidden: 0, age: 0, dwell: 0, stops: [] };
    if (kind !== 'freight') { // passenger trains stop at the stations on their route (train centred on the platform point)
      for (const [e, n, name] of this.stations) {
        let bi = -1, bd = 60; for (let i = 0; i < route.length; i++) { const dd = dist(route[i], [e, n]); if (dd < bd) { bd = dd; bi = i; } }
        if (bi >= 0 && cum[bi] + total / 2 > t.s + 30) t.stops.push({ s: cum[bi] + total / 2, name });
      }
      t.stops.sort((a, b) => a.s - b.s);
    }
    t.v = t.vc; this.trains.push(t);
  }
  height(e, n) { // track height at a point of the line (bridges over roads), 0 elsewhere
    for (const [ax, ay, bx, by, za, zb] of this.up.get(cell(e, n)) || []) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(e - ax - dx * t, n - ay - dy * t) < 1) return za + (zb - za) * t;
    }
    return 0;
  }
  schedPos(x) { return this.at({ route: x.route.pts, cum: x.route.cum, len: x.route.len }, x.s); } // -> e, n, heading
  L(t) { return { loco: 17, coach: 18, tgvhead: 18, tgv: 18, wagon: 14, flat: 14 }[t]; }
  at(t, s) { // -> e, n, heading
    s = Math.max(0, Math.min(t.len, s)); let i = 1; while (i < t.cum.length - 1 && t.cum[i] < s) i++;
    const a = t.route[i - 1], b = t.route[i], f = (s - t.cum[i - 1]) / ((t.cum[i] - t.cum[i - 1]) || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
  }
  update(dt, inView, spanM, maxTrains = 4) {
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 4 + Math.random() * 8; if (this.trains.length < maxTrains) this.spawn(inView, spanM); }
    for (const t of this.trains) {
      t.age += dt;
      const st = t.stops[0];
      if (t.dwell > 0) { t.dwell -= dt; t.v = 0; if (t.dwell <= 0) t.stops.shift(); }
      else {
        const gap = st ? st.s - t.s : 1e9, vt = st ? Math.min(t.vc, Math.sqrt(2 * 1.6 * Math.max(0, gap)) + 1) : t.vc; // brake at 1.6 m/s2
        t.v = t.v < vt ? Math.min(vt, t.v + 1.2 * dt) : vt;
        if (st && gap < 1.5) { t.s = st.s; t.v = 0; t.dwell = 5; }
      }
      t.s += t.v * dt;
      let on = false; for (const f of [0, .25, .5, .75, 1]) { const [e, n] = this.at(t, t.s - f * t.total); if (inView(e, n, 1.7)) { on = true; break; } }
      if (on) { t.seen = true; t.hidden = 0; } else t.hidden += dt;
      for (const b of this.blockers) if (dist(this.at(t, t.s - t.total / 2), b) < 80) t.done = true; // never drive through a timetable train
      t.done = t.done || t.s - t.total > t.len || (t.seen && t.hidden > 3) || t.age > 240;
    }
    this.trains = this.trains.filter(t => !t.done);
  }
  draw(ctx, toS, scale, sched = []) { // sched: Sncf.active() items, train centred on route distance s
    const k = scale / SS, list = [];
    for (const x of sched) {
      const cons = schedConsist(x.ty), tt = { route: x.route.pts, cum: x.route.cum, len: x.route.len }, total = cons.reduce((a, [t]) => a + this.L(t) + GAP, 0);
      let off = 0;
      for (const [type, color, rev] of cons) {
        const L = this.L(type), c = x.s + total / 2 - off - L / 2; off += L + GAP;
        if (c < 0 || c > tt.len) continue;
        const [e, n, hd] = this.at(tt, c); list.push([depth(e, n), e, n, hd + (rev ? Math.PI : 0), type, color]);
      }
    }
    for (const t of this.trains) {
      let off = 0;
      for (const [type, color, rev] of t.cons) {
        const L = this.L(type), c = t.s - off - L / 2; off += L + GAP;
        if (c < 0 || c > t.len) continue; // still / no longer on the route
        const [e, n, hd] = this.at(t, c); list.push([depth(e, n), e, n, hd + (rev ? Math.PI : 0), type, color]);
      }
    }
    list.sort((a, b) => b[0] - a[0]);
    for (const [, e, n, hd, type, color] of list) {
      const [sx, sy] = toS(e, n, 0); if (sx < -SW * k || sx > 1e5 || sy < -SW * k) continue;
      const h = Math.round(((hd / (Math.PI * 2)) % 1 + 1) % 1 * NH) % NH;
      ctx.drawImage(sprite(type, color, h), Math.round(sx - SW / 2 * k), Math.round(sy - (SW / 2 + 8) * k), SW * k, SW * k);
    }
  }
}
