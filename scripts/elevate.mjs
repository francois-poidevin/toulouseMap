// Over/under for road x rail crossings. The upper way (OSM bridge with the higher layer) is lifted to a fixed deck height and
// the height runs down as a ramp along its own network. Heights are estimates: the ground of the 3D view is flat.
export const DECK = { road: 6, rail: 5 }, SLOPE = { road: .06, rail: .025 };
const STEP = 10, CELL = 100;
const key = (p, i) => p[i] + ',' + p[i + 1];
export const level = w => w.layer || (w.br ? 1 : 0);

function crosses(a, i, b, j) {
  const ax = a[i], ay = a[i + 1], dx = a[i + 2] - ax, dy = a[i + 3] - ay, ex = b[j + 2] - b[j], ey = b[j + 3] - b[j + 1], s = dx * ey - dy * ex;
  if (!s) return false;
  const t = ((b[j] - ax) * ey - (b[j + 1] - ay) * ex) / s, u = ((b[j] - ax) * dy - (b[j + 1] - ay) * dx) / s;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}
function cells(p, i, fn) {
  for (let x = Math.floor(Math.min(p[i], p[i + 2]) / CELL); x <= Math.floor(Math.max(p[i], p[i + 2]) / CELL); x++)
    for (let y = Math.floor(Math.min(p[i + 1], p[i + 3]) / CELL); y <= Math.floor(Math.max(p[i + 1], p[i + 3]) / CELL); y++) fn(x + ',' + y);
}
// bridge ways of `upper` that pass over a way of `lower`
export function decks(upper, lower) {
  const grid = new Map();
  for (const w of lower) for (let j = 0; j + 3 < w.p.length; j += 2) cells(w.p, j, k => (grid.get(k) || grid.set(k, []).get(k)).push([w, j]));
  return upper.filter(u => {
    if (!u.br) return false;
    let hit = false;
    for (let i = 0; i + 3 < u.p.length && !hit; i += 2) cells(u.p, i, k => { hit ||= (grid.get(k) || []).some(([w, j]) => level(u) > level(w) && crosses(u.p, i, w.p, j)); });
    return hit;
  });
}
// heights of a network's vertices: full on the decks, minus slope x distance away from them
export function ramps(ways, up, deck, slope) {
  const adj = new Map(), link = (a, b, l) => (adj.get(a) || adj.set(a, []).get(a)).push([b, l]);
  for (const { p } of ways) for (let i = 0; i + 3 < p.length; i += 2) {
    const a = key(p, i), b = key(p, i + 2), l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); link(a, b, l); link(b, a, l);
  }
  const h = new Map(), todo = [];
  for (const { p } of up) for (let i = 0; i < p.length; i += 2) { h.set(key(p, i), deck); todo.push(key(p, i)); }
  for (let n = 0; n < todo.length; n++) for (const [b, l] of adj.get(todo[n]) || []) {
    const v = h.get(todo[n]) - slope * l;
    if (v > (h.get(b) || 0) + .05) { h.set(b, v); todo.push(b); }
  }
  return h;
}
// polyline -> [pts, z per vertex | null], with points added every ~STEP m where it is off the ground
export function profile(p, h, slope) {
  const at = i => h.get(key(p, i)) || 0, out = [p[0], p[1]], z = [at(0)];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ha = at(i), hb = at(i + 2), l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = ha || hb ? Math.ceil(l / STEP) : 1;
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      out.push(k === n ? p[i + 2] : Math.round((p[i] + (p[i + 2] - p[i]) * f) * 10) / 10, k === n ? p[i + 3] : Math.round((p[i + 1] + (p[i + 3] - p[i + 1]) * f) * 10) / 10);
      z.push(k === n ? hb : Math.max(0, ha - slope * l * f, hb - slope * l * (1 - f)));
    }
  }
  return z.some(v => v > .05) ? [out, z.map(v => Math.round(v * 10) / 10)] : [p, null];
}
