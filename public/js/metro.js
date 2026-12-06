import { depth } from './proj.js';
import { SS, SW, NH, sprite } from './traffic.js';

// Elevated metro: 2-car trains run along each chain of elevated track (public/data/metro.json) and vanish where the chain ends (tunnel portal).
const CAR = 13.5, V = 15, COLORS = { A: '#c8352f', B: '#e0a82a' };
export class Metro {
  constructor(chains) {
    this.chains = chains.map(c => { const cum = [0]; for (let i = 2; i < c.p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(c.p[i] - c.p[i - 2], c.p[i + 1] - c.p[i - 1])); return { ...c, cum, len: cum[cum.length - 1], train: null, wait: Math.random() * 4 }; });
  }
  at(c, s) { // -> e, n, heading, z along the chain
    s = Math.max(0, Math.min(c.len, s)); let i = 1; while (i < c.cum.length - 1 && c.cum[i] < s) i++;
    const f = (s - c.cum[i - 1]) / ((c.cum[i] - c.cum[i - 1]) || 1), a = (i - 1) * 2, b = i * 2, p = c.p;
    return [p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f, Math.atan2(p[b + 1] - p[a + 1], p[b] - p[a]), c.z[i - 1] + (c.z[i] - c.z[i - 1]) * f];
  }
  update(dt, inView) {
    for (const c of this.chains) {
      const vis = inView(...this.at(c, 0).slice(0, 2)) || inView(...this.at(c, c.len / 2).slice(0, 2)) || inView(...this.at(c, c.len).slice(0, 2));
      if (c.train) { c.train.s += V * dt; if (!vis || c.train.s - 2 * CAR > c.len) c.train = null; }  // tail past the end: gone underground
      else if (vis && (c.wait -= dt) <= 0) { c.train = { s: 0 }; c.wait = 12 + Math.random() * 25; }
    }
  }
  // draws the trains whose head is in chunk `key` (or all when key is null)
  draw(ctx, toS, scale, key, CH) {
    const k = scale / SS;
    for (const c of this.chains) {
      if (!c.train) continue;
      for (let j = 0; j < 2; j++) {
        const s = c.train.s - j * CAR - CAR / 2; if (s < 0 || s > c.len) continue; // not yet out of / already back in the tunnel
        const [e, n, hd, z] = this.at(c, s);
        if (key && `${Math.floor(e / CH)}_${Math.floor(n / CH)}` !== key) continue;
        const h = Math.round(((hd / (Math.PI * 2)) % 1 + 1) % 1 * NH) % NH, sp = sprite('metro', COLORS[c.line], h), [sx, sy] = toS(e, n, z);
        ctx.drawImage(sp, Math.round(sx - SW / 2 * k), Math.round(sy - (SW / 2 + 8) * k), SW * k, SW * k);
      }
    }
  }
}
