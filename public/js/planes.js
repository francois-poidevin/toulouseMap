import { SUN_E, SUN_N, depth } from './proj.js';
import { box, SS } from './traffic.js';

// Planes flying the Toulouse-Blagnac runway axes (14R/32L: 3488 m, arrivals; 14L/32R: 3017 m, departures; OSM runway ends, metres from the Capitole).
// One runway direction at a time (it only changes when no plane is left). Arrivals follow a 3 deg glide path, departures roll and climb straight out.
// A lane (arrivals or departures of the current direction) never holds two planes closer than 4.5 km, and a follower never outruns a flying leader.
const RWY = { R: [[-7905.3, 4395.8], [-5795, 1606.6]], L: [[-6963.8, 3648], [-5138.8, 1234.9]] };
const APP_LEN = 18000, TD = 350, GLIDE = Math.tan(3 * Math.PI / 180), MAXS = 26000, SEP = 4500;
const SHE = -SUN_E, SHN = -SUN_N;
const TYPES = { // L fuselage length, W/H fuselage width/height, span, chord, va approach speed, vr rotation, vd climb speed, grade climb gradient, roll landing roll, eng engines
  small: { L: 27, W: 2.8, H: 2.8, span: 27, chord: 2.6, va: 55, vr: 50, vd: 80, grade: .12, roll: 1000, eng: 0, fin: 4 },
  medium: { L: 37.6, W: 4, H: 4.1, span: 35.8, chord: 5.5, va: 70, vr: 75, vd: 100, grade: .09, roll: 1700, eng: 2, fin: 6 },
  huge: { L: 72.7, W: 7.1, H: 8, span: 79.8, chord: 11, va: 78, vr: 80, vd: 105, grade: .07, roll: 2300, eng: 4, fin: 12 },
};
const TAILS = ['#c8352f', '#2f5c8a', '#1f4a8a', '#e0a82a', '#2a6a4a', '#7a3a8a', '#e8e8e8', '#d9731f'], BODY = ['#eceeef', '#e4e6e8', '#f2f2f0'];
const pick = a => a[Math.random() * a.length | 0];
const AC = 2.2, CLIMB_ACC = 1;

function lanes(dir) { // dir: 1 = runway 14 (towards the south-east), -1 = runway 32
  const a = dir > 0 ? RWY.R : [RWY.R[1], RWY.R[0]], d = dir > 0 ? RWY.L : [RWY.L[1], RWY.L[0]];
  const u = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
  const ua = u(a[0], a[1]), ud = u(d[0], d[1]);
  return {
    arr: { o: [a[0][0] + ua[0] * TD - ua[0] * APP_LEN, a[0][1] + ua[1] * TD - ua[1] * APP_LEN], u: ua, s0: 0, arrival: true },
    dep: { o: d[0], u: ud, s0: 0, arrival: false },
  };
}
const pos = (ln, s) => [ln.o[0] + ln.u[0] * s, ln.o[1] + ln.u[1] * s];

export class Planes {
  constructor() { this.planes = []; this.dir = 1; this.lanes = lanes(1); this.spawnT = 2; this.pending = 0; }
  // nominal speed and altitude of plane p at path position s
  state(p, s) {
    const T = p.t;
    if (p.arrival) {
      const td = APP_LEN; if (s < td) return [T.va, Math.max(0, (td - s) * GLIDE)];
      return [Math.sqrt(Math.max(0, T.va * T.va - 2 * 2.4 * (s - td))), 0];
    }
    const sl = T.vr * T.vr / (2 * AC);
    if (s < sl) return [Math.max(3, Math.sqrt(2 * AC * s)), 0]; // (3 m/s floor: the roll starts from rest)
    return [Math.min(T.vd, Math.sqrt(T.vr * T.vr + 2 * CLIMB_ACC * (s - sl))), (s - sl) * T.grade];
  }
  spawn(inView, spanM) {
    if (this.pending) return;
    const arrival = Math.random() < .5, ln = arrival ? this.lanes.arr : this.lanes.dep;
    let sp = null; for (let s = 0; s <= (arrival ? APP_LEN + 2500 : MAXS); s += 250) { const [e, n] = pos(ln, s); if (inView(e, n, 1)) { sp = s; break; } }
    if (sp === null) return;
    const r = Math.random(), t = r < .3 ? 'small' : r < .8 ? 'medium' : 'huge', T = TYPES[t];
    const s0 = Math.max(0, sp - spanM);
    const sep = t === 'huge' ? SEP + 1500 : SEP;
    for (const o of this.planes) if (o.ln === ln && Math.abs(o.s - s0) < (o.type === 'huge' ? SEP + 1500 : sep)) return; // lane occupied
    const p = { type: t, t: T, ln, arrival, s: s0, v: 0, alt: 0, seen: false, hidden: 0, done: false, tail: pick(TAILS), body: pick(BODY), age: 0 };
    [p.v, p.alt] = this.state(p, s0); this.planes.push(p);
  }
  update(dt, inView, spanM) {
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 5 + Math.random() * 10; if (this.planes.length < 5) this.spawn(inView, spanM); }
    // runway direction changes every ~8 min: stop spawning, wait until the sky is empty, then flip
    this.flipT = (this.flipT || 0) + dt; if (this.flipT > 480) this.pending = 1;
    if (this.pending && !this.planes.length) { this.dir = -this.dir; this.lanes = lanes(this.dir); this.pending = 0; this.flipT = 0; }
    for (const lane of ['arr', 'dep']) {
      const ln = this.lanes[lane], list = this.planes.filter(p => p.ln === ln).sort((a, b) => b.s - a.s); // leaders first
      list.forEach((p, i) => {
        let [v, alt] = this.state(p, p.s); const L = list[i - 1];
        if (L && L.s - p.s < SEP + 1000 && L.alt > 0 && L.v > 0) v = Math.min(v, L.v * .98); // never outrun a flying leader
        p.v = v; p.alt = alt; p.s += v * dt; p.age += dt;
        const [e, n] = pos(ln, p.s); if (inView(e, n, 1.7)) { p.seen = true; p.hidden = 0; } else p.hidden += dt;
        p.done = (p.arrival && p.v < 12 && p.s > APP_LEN) || p.s > MAXS || (p.seen && p.hidden > 3) || p.age > 400 || (!p.arrival && p.s < 0);
      });
    }
    this.planes = this.planes.filter(p => !p.done);
  }
  // the old lanes' planes are dropped when direction flips only after the sky is empty, so p.ln always matches
  draw(ctx, toS, scale) {
    const k = scale / SS;
    const list = this.planes.map(p => { const [e, n] = pos(p.ln, p.s), hd = Math.atan2(p.ln.u[1], p.ln.u[0]); return { p, e, n, hd, z: p.alt }; });
    // shadows first (all planes), then bodies far-to-near
    for (const { p, e, n, hd, z } of list) {
      const T = p.t, off = Math.min(z * .7, 160), se = e + SHE * off, sn = n + SHN * off, [sx, sy] = toS(se, sn, 0);
      ctx.save(); ctx.setTransform(k, 0, 0, k, sx, sy); ctx.globalAlpha = .26;
      const sh = (ox, L, W) => box(ctx, hd, ox, 0, L, W, 0, 0.01, '#19233c', '#19233c', 0, 0);
      sh(0, T.L, T.W * .9); sh(T.L * .05, T.chord, T.span); ctx.restore();
    }
    list.sort((a, b) => depth(b.e, b.n) - depth(a.e, a.n)); // far first
    for (const { p, e, n, hd, z } of list) {
      const T = p.t, [sx, sy] = toS(e, n, 0), g = (ox, L, W, z0, z1, c, top = c) => box(ctx, hd, ox, 0, L, W, z + z0, z + z1, c, top, 0, 0);
      ctx.save(); ctx.setTransform(k, 0, 0, k, sx, sy);
      const wz = T.H * .28;
      g(T.L * .05, T.chord, T.span, wz, wz + .35, '#c3c6c9', '#d4d6d9');                                   // wings
      for (let i = 0; i < T.eng; i++) { const side = (i % 2 ? 1 : -1), y = side * (T.span * (T.eng === 4 ? (i < 2 ? .17 : .33) : .22)); box(ctx, hd, T.L * .05 + 1, y, T.chord * .9, T.W * .5, z + wz - T.W * .45, z + wz + T.W * .05, '#9a9da1', '#b4b6ba', 0, 0); }
      g(0, T.L, T.W, 0, T.H, p.body, '#f6f6f4');                                                           // fuselage
      g(T.L * .36, T.L * .22, T.W * .8, T.H * .2, T.H * .75, '#2e3b4d', '#2e3b4d');                       // cockpit glazing hint
      g(-T.L * .43, T.chord * .7, T.span * .34, T.H * .6, T.H * .6 + .3, '#c3c6c9', '#d4d6d9');            // tailplane
      g(-T.L * .43, T.chord * .9, T.W * .22, T.H, T.H + T.fin, p.tail, p.tail);                            // fin
      ctx.restore();
    }
  }
}
