// Track graph built from public/data/rail.json (OSM main-line ways): snap a point on the track and find the shortest track path between two points.
const GAP = 12, TUNNEL = 130, SNAP = 150; // ways cut by chunks end < GAP m apart; separate pieces (tunnels) are bridged below TUNNEL m
export class RailNet {
  constructor(ways) {
    const id = new Map(); this.V = []; this.adj = []; this.trees = new Map();
    const vx = (e, n) => { const k = e + ',' + n; let i = id.get(k); if (i === undefined) { i = this.V.length; id.set(k, i); this.V.push([e, n]); this.adj.push([]); } return i; };
    const link = (a, b, d) => { this.adj[a].push([b, d]); this.adj[b].push([a, d]); };
    for (const w of ways) for (let i = 2; i < w.length; i += 2) link(vx(w[i - 2], w[i - 1]), vx(w[i], w[i + 1]), Math.hypot(w[i] - w[i - 2], w[i + 1] - w[i - 1]));
    const V = this.V, tips = ways.filter(w => w.length >= 4).flatMap(w => [vx(w[0], w[1]), vx(w[w.length - 2], w[w.length - 1])]), d = (a, b) => Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]);
    for (let i = 0; i < tips.length; i++) for (let j = i + 1; j < tips.length; j++) if (tips[i] !== tips[j] && d(tips[i], tips[j]) < GAP) link(tips[i], tips[j], d(tips[i], tips[j]));
    const comp = new Int32Array(V.length).fill(-1);
    for (let i = 0, nc = 0; i < V.length; i++) if (comp[i] < 0) { const st = [i]; comp[i] = nc++; while (st.length) { const u = st.pop(); for (const [v] of this.adj[u]) if (comp[v] < 0) { comp[v] = comp[i]; st.push(v); } } }
    for (let i = 0; i < tips.length; i++) for (let j = i + 1; j < tips.length; j++) if (comp[tips[i]] !== comp[tips[j]] && d(tips[i], tips[j]) < TUNNEL) link(tips[i], tips[j], d(tips[i], tips[j]));
    const xs = V.map(v => v[0]), ys = V.map(v => v[1]), b = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; // exits: way ends within 600 m of the data edge (lines leaving the map)
    this.exits = [...new Set(tips)].filter(i => Math.min(V[i][0] - b[0], b[1] - V[i][0], V[i][1] - b[2], b[3] - V[i][1]) < 600);
  }
  snap(e, n) { let bi = -1, bd = SNAP; this.V.forEach((v, i) => { const d = Math.hypot(v[0] - e, v[1] - n); if (d < bd) { bd = d; bi = i; } }); return bi; }
  tree(src) { // Dijkstra from vertex src, cached
    let t = this.trees.get(src); if (t) return t;
    const dist = new Float64Array(this.V.length).fill(Infinity), prev = new Int32Array(this.V.length).fill(-1), h = [[0, src]]; dist[src] = 0;
    const push = x => { h.push(x); let i = h.length - 1; while (i && h[i][0] < h[i - 1 >> 1][0]) { [h[i], h[i - 1 >> 1]] = [h[i - 1 >> 1], h[i]]; i = i - 1 >> 1; } };
    const pop = () => { const top = h[0], l = h.pop(); if (h.length) { h[0] = l; let i = 0; for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < h.length && h[c][0] < h[m][0]) m = c; if (m === i) break; [h[i], h[m]] = [h[m], h[i]]; i = m; } } return top; };
    while (h.length) { const [d, u] = pop(); if (d > dist[u]) continue; for (const [v, w] of this.adj[u]) if (d + w < dist[v]) { dist[v] = d + w; prev[v] = u; push([d + w, v]); } }
    this.trees.set(src, t = { dist, prev }); return t;
  }
  path(a, b) { // vertex indices a -> b, or null
    const { dist, prev } = this.tree(a); if (!isFinite(dist[b])) return null;
    const p = []; for (let v = b; v !== -1; v = prev[v]) p.push(v); return p.reverse();
  }
}
