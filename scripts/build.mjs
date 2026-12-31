// Merges raw cells into 500 m chunk files + manifest (with a coarse overview grid for the minimap).
import fs from 'node:fs';
import { BOUNDS, CHUNK, proj, PLACES } from './common.mjs';
import { DECK, SLOPE, decks, ramps, profile } from './elevate.mjs';

const M = 15; // margin (m) around a chunk in which features are kept
const raw = fs.readdirSync('data/raw').filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync('data/raw/' + f)));
// buildings found from LiDAR HD + ortho that OSM lacks (tools/lidar_buildings.py); optional
if (fs.existsSync('data/lidar_buildings.json')) raw.push({ b: JSON.parse(fs.readFileSync('data/lidar_buildings.json')), r: [], g: [], l: [], t: [] });
const bw = proj(BOUNDS.s, BOUNDS.w), be = proj(BOUNDS.n, BOUNDS.e);
const X0 = bw[0], X1 = be[0], Y0 = bw[1], Y1 = be[1];
const chunks = new Map();
const chunk = (cx, cy) => { const k = cx + '_' + cy; let c = chunks.get(k); if (!c) chunks.set(k, c = { b: [], r: [], g: [], l: [], t: [] }); return c; };
const hash = n => { n = Math.imul(Number(String(n).replace(/\D/g, '').slice(-9)) | 0, 2654435761); return (n >>> 8) & 0xffff; };
const bbox = p => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; };
const range = (bb, m) => ({ x0: Math.floor((bb[0] - m) / CHUNK), x1: Math.floor((bb[2] + m) / CHUNK), y0: Math.floor((bb[1] - m) / CHUNK), y1: Math.floor((bb[3] + m) / CHUNK) });
const each = (bb, m, fn) => { const r = range(bb, m); for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) fn(chunk(x, y)); };
const r1 = v => Math.round(v * 10) / 10;

// Sutherland-Hodgman against axis-aligned box
function clip(ring, x0, y0, x1, y1) {
  let pts = []; for (let i = 0; i < ring.length; i += 2) pts.push([ring[i], ring[i + 1]]);
  const edges = [[p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]], [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]], [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  for (const [inside, inter] of edges) {
    const o = []; if (!pts.length) break;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], ia = inside(a), ib = inside(b);
      if (ia) o.push(a); if (ia !== ib) o.push(inter(a, b));
    }
    pts = o;
  }
  return pts.length >= 3 ? pts.flatMap(p => [r1(p[0]), r1(p[1])]) : null;
}
function area(p) { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a / 2; }

const seen = new Set();
// ---- buildings
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'residential', 'bungalow']);
for (const c of raw) for (const [id, t, p] of c.b) {
  if (seen.has('b' + id)) continue; seen.add('b' + id);
  const a = Math.abs(area(p));
  if (a < 12) continue;
  const bt = t.building;
  let type = 0;
  if (HOUSE.has(bt)) type = 1; else if (['apartments', 'dormitory'].includes(bt)) type = 2;
  else if (['commercial', 'retail', 'office', 'hotel', 'supermarket'].includes(bt)) type = 3;
  else if (['industrial', 'warehouse', 'factory', 'hangar'].includes(bt)) type = 4;
  else if (['church', 'cathedral', 'chapel', 'mosque', 'temple'].includes(bt)) type = 5;
  else if (['school', 'hospital', 'university', 'public', 'civic', 'government', 'college', 'stadium'].includes(bt)) type = 6;
  else if (['garage', 'garages', 'shed', 'roof', 'carport', 'service', 'greenhouse', 'barn'].includes(bt)) type = 7;
  const v = hash(id);
  let h = parseFloat(t.height);
  if (!(h > 0)) { const lv = parseFloat(t['building:levels']); h = lv > 0 ? lv * 3 + 1 : NaN; }
  if (!(h > 0)) h = [0, 6.5, 15, 11, 9, 18, 13, 3][type] || (a < 90 ? 5 : a < 300 ? 7 + v % 3 : 9 + v % 7);
  if (type === 0 && a < 220 && !t.height && !t['building:levels']) { type = 1; h = 5.5 + v % 3; }
  h = Math.min(Math.max(h, 2.5), 160);
  let cx = 0, cy = 0; for (let i = 0; i < p.length; i += 2) { cx += p[i]; cy += p[i + 1]; } cx /= p.length / 2; cy /= p.length / 2;
  chunk(Math.floor(cx / CHUNK), Math.floor(cy / CHUNK)).b.push([r1(h), type, v & 7, p.map(r1)]);
}
// ---- trees
for (const c of raw) for (const [e, n] of c.t) chunk(Math.floor(e / CHUNK), Math.floor(n / CHUNK)).t.push(e, n);
// ---- ground polygons
const ORDER = ['residential', 'industrial', 'farm', 'green', 'forest', 'sport', 'water'];
for (const c of raw) for (const [id, kind, rings] of c.g) {
  if (seen.has('g' + id)) continue; seen.add('g' + id);
  const r = range(bbox(rings[0]), M);
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
    const cr = rings.map(ri => clip(ri, x * CHUNK - M, y * CHUNK - M, (x + 1) * CHUNK + M, (y + 1) * CHUNK + M)).filter(Boolean);
    if (cr.length) chunk(x, y).g.push([ORDER.indexOf(kind), cr]);
  }
}
// ---- over/under at road x rail crossings (elevate.mjs): deck and ramp heights per vertex of both networks
const rails = [], roads = [];
for (const c of raw) for (const [id, k, , p, br, layer] of c.l) if (k === 0) rails.push({ p: p.map(r1), br, layer });
for (const c of raw) for (const w of c.r) roads.push({ p: w[5].map(r1), br: w[3], layer: w[6] });
const roadUp = decks(roads, rails), railUp = decks(rails, roads);
const roadH = ramps(roads, roadUp, DECK.road, SLOPE.road), railH = ramps(rails, railUp, DECK.rail, SLOPE.rail);
console.log('crossings: road over rail', roadUp.length, 'ways, rail over road', railUp.length, 'ways');
// ---- lines (rail, rivers/canals)
for (const c of raw) for (const [id, k, w, p] of c.l) {
  if (seen.has('l' + id)) continue; seen.add('l' + id);
  const [q, z] = k === 0 ? profile(p.map(r1), railH, SLOPE.rail) : [p.map(r1), null];
  each(bbox(q), M, ch => ch.l.push(z ? [k, w, q, z] : [k, w, q]));
}
// ---- metro: elevated ways become viaduct lines [2, deck height m, pts] (height refined from LiDAR by tools/bridge_heights.py), at-grade ways plain rail;
// consecutive ways are joined into chains (metro.json) along which the trains run; trains vanish where a chain ends (tunnel portal)
const metro = [], mways = [];
for (const c of raw) for (const m of c.m || []) if (!seen.has('m' + m[0])) { seen.add('m' + m[0]); mways.push({ up: m[1], name: m[2], p: m[3].map(r1) }); }
for (const w of mways) each(bbox(w.p), M, ch => ch.l.push(w.up ? [2, 8, w.p] : [0, 3, w.p]));
{
  const ends = new Map(), k = (p, i) => p[i] + ',' + p[i + 1];
  mways.forEach((w, i) => { for (const e of [k(w.p, 0), k(w.p, w.p.length - 2)]) (ends.get(e) || ends.set(e, []).get(e)).push(i); });
  const used = new Set(), flip = (p) => { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
  const next = (pt, from) => (ends.get(pt) || []).find(i => !used.has(i) && i !== from);
  mways.forEach((w0, i0) => {
    if (used.has(i0)) return; used.add(i0);
    let pts = w0.p.slice(), flags = new Array(pts.length / 2).fill(w0.up);
    for (const side of [0, 1]) {
      for (;;) {
        const tip = k(pts, pts.length - 2), j = next(tip, -1); if (j === undefined) break; used.add(j);
        let q = mways[j].p; if (k(q, 0) !== tip) q = flip(q);
        pts = pts.concat(q.slice(2)); for (let n = 1; n < q.length / 2; n++) flags.push(mways[j].up);
      }
      if (!side) { pts = flip(pts); flags.reverse(); }
    }
    let len = 0; for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    if (flags.some(Boolean) && len > 60) metro.push({ p: pts, z: flags.map(f => f ? 1 : 0), line: /B/.test(w0.name) ? 'B' : 'A' });
  });
}
fs.mkdirSync('public/data', { recursive: true }); fs.writeFileSync('public/data/metro.json', JSON.stringify(metro));
console.log('metro chains', metro.length, metro.map(c => Math.round(c.p.length / 2)).join(','));
// ---- main-line rail ways for the trains (joined at run time into routes through junctions)
{ const rail = []; for (const c of raw) for (const [id, p] of c.n || []) if (!seen.has('n' + id)) { seen.add('n' + id); rail.push(p.map(r1)); }
  const stations = raw.flatMap(c => c.s || []);
  const up = []; for (const p of rail) { const [q, z] = profile(p, railH, SLOPE.rail); if (z) up.push([q, z]); } // raised parts, for the train heights
  fs.writeFileSync('public/data/rail.json', JSON.stringify({ ways: rail, stations, up })); console.log('rail ways', rail.length, 'stations', stations.length, stations.map(s => s[2]).join('|')); }
// ---- roads: split at junction nodes
const use = new Map(); const ways = [];
for (const c of raw) for (const w of c.r) { if (seen.has('r' + w[0])) continue; seen.add('r' + w[0]); ways.push(w); for (const n of w[4]) use.set(n, (use.get(n) || 0) + 1); }
let nEdges = 0;
for (const [id, cls, ow, br, nodes, p] of ways) {
  let start = 0;
  for (let i = 1; i < nodes.length; i++) {
    if (i === nodes.length - 1 || use.get(nodes[i]) >= 2) {
      if (i > start) {
        const [seg, z] = profile(p.slice(start * 2, i * 2 + 2).map(r1), roadH, SLOPE.road); nEdges++;
        each(bbox(seg), M, ch => ch.r.push(z ? [cls, ow, br, seg, z] : [cls, ow, br, seg]));
      }
      start = i;
    }
  }
}
// ---- write
fs.rmSync('public/data/c', { recursive: true, force: true }); fs.mkdirSync('public/data/c', { recursive: true });
const keys = [];
for (const [k, c] of chunks) {
  const [cx, cy] = k.split('_').map(Number);
  if (cx * CHUNK > X1 || cy * CHUNK > Y1 || (cx + 1) * CHUNK < X0 || (cy + 1) * CHUNK < Y0) continue;
  c.g.sort((a, b) => a[0] - b[0]);
  fs.writeFileSync(`public/data/c/${k}.json`, JSON.stringify(c)); keys.push(k);
}
// ---- coarse overview grid (250 m cells): 0 land 1 green 2 water 3 built-low 4 built-dense
const MC = 250, gw = Math.ceil((X1 - X0) / MC), gh = Math.ceil((Y1 - Y0) / MC);
const grid = new Uint8Array(gw * gh), bcount = new Uint16Array(gw * gh);
const gi = (e, n) => { const x = Math.floor((e - X0) / MC), y = Math.floor((n - Y0) / MC); return x >= 0 && y >= 0 && x < gw && y < gh ? y * gw + x : -1; };
for (const c of chunks.values()) for (const b of c.b) { const p = b[3]; const i = gi(p[0], p[1]); if (i >= 0) bcount[i]++; }
const pip = (rings, x, y) => { let ins = false; for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) ins = !ins; return ins; };
const polys = []; for (const c of raw) for (const [id, kind, rings] of c.g) polys.push([kind, rings, bbox(rings[0])]);
for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
  const i = y * gw + x, e = X0 + (x + .5) * MC, n = Y0 + (y + .5) * MC; let v = 0;
  if (bcount[i] > 40) v = 4; else if (bcount[i] > 6) v = 3;
  for (const [kind, rings, bb] of polys) { if (e < bb[0] || e > bb[2] || n < bb[1] || n > bb[3]) continue; if (!pip(rings, e, n)) continue; if (kind === 'water') { v = 2; break; } if ((kind === 'green' || kind === 'forest') && v < 3) v = 1; }
  grid[i] = v;
}
fs.writeFileSync('public/data/manifest.json', JSON.stringify({ chunk: CHUNK, x0: X0, x1: X1, y0: Y0, y1: Y1, chunks: keys, places: PLACES, mini: { w: gw, h: gh, cell: MC, d: Buffer.from(grid).toString('base64') } }));
console.log('chunks', keys.length, 'edges', nEdges, 'buildings', [...chunks.values()].reduce((a, c) => a + c.b.length, 0));
