// Reads the Geofabrik-style Haute-Garonne .osm.pbf (dependency-free decoder) and writes data/raw/all.json
import fs from 'node:fs';
import zlib from 'node:zlib';
import { BOUNDS, proj } from './common.mjs';

const PBF = process.argv[2] || 'data/haute_garonne.osm.pbf';
const PAD = 0.03;
const B = { s: BOUNDS.s - PAD, n: BOUNDS.n + PAD, w: BOUNDS.w - PAD, e: BOUNDS.e + PAD };
const buf = fs.readFileSync(PBF);

// ---- minimal protobuf reader
class R {
  constructor(b, p = 0, end = b.length) { this.b = b; this.p = p; this.end = end; }
  varint() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 0x7f) * m; m *= 128; } while (c & 0x80); return r; }
  svarint() { const v = this.varint(), h = Math.floor(v / 2); return v % 2 ? -(h + 1) : h; }
  bytes() { const l = this.varint(), s = this.p; this.p += l; return [s, s + l]; }
  packed(signed, delta = false) { const [s, e] = this.bytes(), r = new R(this.b, s, e), o = []; let a = 0; while (r.p < e) { const v = signed ? r.svarint() : r.varint(); if (delta) { a += v; o.push(a); } else o.push(v); } return o; }
  skip(t) { if (t === 0) this.varint(); else if (t === 2) this.bytes(); else if (t === 1) this.p += 8; else if (t === 5) this.p += 4; }
}
function* blobs() {
  let p = 0;
  while (p < buf.length) {
    const hl = buf.readUInt32BE(p); p += 4;
    const h = new R(buf, p, p + hl); let type = '', size = 0;
    while (h.p < h.end) { const t = h.varint(), f = t >> 3, w = t & 7; if (f === 1) { const [s, e] = h.bytes(); type = buf.toString('utf8', s, e); } else if (f === 3) size = h.varint(); else h.skip(w); }
    p += hl;
    if (type === 'OSMData') {
      const r = new R(buf, p, p + size); let raw = null;
      while (r.p < r.end) { const t = r.varint(), f = t >> 3, w = t & 7; if (f === 1) { const [s, e] = r.bytes(); raw = buf.subarray(s, e); } else if (f === 3) { const [s, e] = r.bytes(); raw = zlib.inflateSync(buf.subarray(s, e)); } else r.skip(w); }
      yield raw;
    }
    p += size;
  }
}
function parseBlock(raw, onNodes, onWay, onRel) {
  const r = new R(raw), strs = [], groups = []; let gran = 100, lat0 = 0, lon0 = 0;
  while (r.p < r.end) {
    const t = r.varint(), f = t >> 3, w = t & 7;
    if (f === 1) { const [s, e] = r.bytes(), sr = new R(raw, s, e); while (sr.p < sr.end) { const tt = sr.varint(); if ((tt >> 3) === 1) { const [a, b] = sr.bytes(); strs.push(raw.toString('utf8', a, b)); } else sr.skip(tt & 7); } }
    else if (f === 2) groups.push(r.bytes());
    else if (f === 17) gran = r.varint(); else if (f === 19) lat0 = r.svarint(); else if (f === 20) lon0 = r.svarint(); else r.skip(w);
  }
  const tags = (k, v) => { const o = {}; for (let i = 0; i < k.length; i++) o[strs[k[i]]] = strs[v[i]]; return o; };
  for (const [gs, ge] of groups) {
    const g = new R(raw, gs, ge);
    while (g.p < g.end) {
      const t = g.varint(), f = t >> 3, w = t & 7;
      if (f === 2 && onNodes) { // dense
        const [s, e] = g.bytes(), d = new R(raw, s, e); let ids = [], lats = [], lons = [], kv = [];
        while (d.p < d.end) { const tt = d.varint(), ff = tt >> 3; if (ff === 1) ids = d.packed(true, true); else if (ff === 8) lats = d.packed(true, true); else if (ff === 9) lons = d.packed(true, true); else if (ff === 10) kv = d.packed(false); else d.skip(tt & 7); }
        let k = 0;
        for (let i = 0; i < ids.length; i++) {
          let tg = null;
          if (kv.length) { while (kv[k] !== 0) { (tg ||= {})[strs[kv[k]]] = strs[kv[k + 1]]; k += 2; } k++; }
          onNodes(ids[i], (lat0 + gran * lats[i]) * 1e-9, (lon0 + gran * lons[i]) * 1e-9, tg);
        }
      } else if (f === 3 && onWay) {
        const [s, e] = g.bytes(), d = new R(raw, s, e); let id = 0, k = [], v = [], refs = [];
        while (d.p < d.end) { const tt = d.varint(), ff = tt >> 3; if (ff === 1) id = d.varint(); else if (ff === 2) k = d.packed(false); else if (ff === 3) v = d.packed(false); else if (ff === 8) refs = d.packed(true, true); else d.skip(tt & 7); }
        onWay(id, tags(k, v), refs);
      } else if (f === 4 && onRel) {
        const [s, e] = g.bytes(), d = new R(raw, s, e); let id = 0, k = [], v = [], roles = [], mem = [], types = [];
        while (d.p < d.end) { const tt = d.varint(), ff = tt >> 3; if (ff === 1) id = d.varint(); else if (ff === 2) k = d.packed(false); else if (ff === 3) v = d.packed(false); else if (ff === 8) roles = d.packed(false); else if (ff === 9) mem = d.packed(true, true); else if (ff === 10) types = d.packed(false); else d.skip(tt & 7); }
        onRel(id, tags(k, v), mem.map((m, i) => ({ id: m, type: types[i], role: strs[roles[i]] })));
      } else g.skip(w);
    }
  }
}

// ---- classification (same rules as before)
const polyKind = t => {
  if (t.natural === 'water' || t.waterway === 'riverbank') return 'water';
  if (t.landuse === 'forest' || t.natural === 'wood' || t.natural === 'scrub') return 'forest';
  if (['park', 'garden'].includes(t.leisure) || ['grass', 'meadow', 'recreation_ground', 'cemetery', 'village_green'].includes(t.landuse) || t.natural === 'grassland' || t.leisure === 'golf_course' || t.leisure === 'playground') return 'green';
  if (['farmland', 'allotments', 'orchard', 'vineyard'].includes(t.landuse)) return 'farm';
  if (['pitch', 'track', 'stadium', 'sports_centre'].includes(t.leisure)) return 'sport';
  if (['industrial', 'retail', 'commercial', 'railway', 'construction', 'quarry'].includes(t.landuse)) return 'industrial';
  if (t.landuse === 'residential') return 'residential';
  return null;
};
const HWC = { motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1, primary: 2, primary_link: 2, secondary: 3, secondary_link: 3, tertiary: 4, tertiary_link: 4, unclassified: 5, residential: 5, living_street: 6, service: 7, pedestrian: 8 };

// ---- pass 1: relations of interest
console.log('pass 1: relations');
const rels = [], needWays = new Set();
for (const raw of blobs()) parseBlock(raw, null, null, (id, t, mem) => {
  if (t.type !== 'multipolygon' && t.waterway !== 'riverbank') return;
  const k = t.building && t.building !== 'no' ? 'building' : polyKind(t); if (!k) return;
  rels.push({ id, k, t, mem: mem.filter(m => m.type === 1) });
  for (const m of rels[rels.length - 1].mem) needWays.add(m.id);
});
console.log(' relations', rels.length, 'member ways', needWays.size);

// ---- pass 2: nodes + ways
console.log('pass 2: nodes & ways');
const idx = new Map(), lat = new Float64Array(8e6), lon = new Float64Array(8e6); let nn = 0;
const out = { b: [], r: [], g: [], l: [], t: [], m: [], n: [], s: [] }, relGeom = new Map();
const flat = pts => pts.flatMap(i => proj(lat[i], lon[i]));
for (const raw of blobs()) parseBlock(raw,
  (id, la, lo, tg) => {
    if (la < B.s || la > B.n || lo < B.w || lo > B.e) return;
    idx.set(id, nn); lat[nn] = la; lon[nn] = lo; nn++;
    if (tg && (tg.railway === 'station' || tg.railway === 'halt') && tg.station !== 'subway' && tg.subway !== 'yes' && la > BOUNDS.s && la < BOUNDS.n && lo > BOUNDS.w && lo < BOUNDS.e) out.s.push([...proj(la, lo), tg.name || '']); // train stations / halts
    if (tg && tg.natural === 'tree' && la > BOUNDS.s && la < BOUNDS.n && lo > BOUNDS.w && lo < BOUNDS.e) out.t.push(proj(la, lo));
  },
  (id, t, refs) => {
    const pts = []; let anyIn = false;
    for (const r of refs) { const i = idx.get(r); if (i === undefined) continue; pts.push(i); }
    if (pts.length < 2) return;
    const full = pts.length === refs.length, closed = full && refs[0] === refs[refs.length - 1];
    if (needWays.has(id)) relGeom.set(id, flat(pts));
    if (t.building) { if (closed && pts.length >= 4) out.b.push([id, t, flat(pts.slice(0, -1))]); return; }
    if (t.highway) {
      const cls = HWC[t.highway]; if (cls === undefined || (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage')) return;
      let ow = (t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || t.junction === 'roundabout' || cls === 0 || (t.highway.endsWith('_link') && cls < 2)) ? 1 : (t.oneway === '-1' ? -1 : 0);
      let nodes = refs.filter(r => idx.has(r)), p = flat(nodes.map(r => idx.get(r)));
      if (ow === -1) { nodes = nodes.reverse(); const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; ow = 1; }
      out.r.push([id, cls, ow, t.bridge && t.bridge !== 'no' ? 1 : 0, nodes, p, parseInt(t.layer) || 0]); return;
    }
    if (t.railway === 'subway') { // metro: only elevated parts (bridge/viaduct/layer>0, not tunnel); the rest is underground. m = [id, 1, name, pts]
      if (!(t.tunnel && t.tunnel !== 'no') && ((t.bridge && t.bridge !== 'no') || parseInt(t.layer) > 0)) out.m.push([id, 1, t.name || '', flat(pts)]); return;
    }
    if (t.railway === 'rail' && !t.service && !t.tunnel) out.n.push([id, flat(pts)]); // main-line track where trains run (rail.json)
    if (t.railway === 'rail' || t.railway === 'tram') { if (!(t.tunnel && t.tunnel !== 'no')) out.l.push([id, 0, 3, flat(pts), t.bridge && t.bridge !== 'no' ? 1 : 0, parseInt(t.layer) || 0]); return; }
    if (t.waterway === 'river' || t.waterway === 'canal') { out.l.push([id, 1, t.waterway === 'river' ? 22 : 9, flat(pts)]); return; }
    const k = polyKind(t); if (k && closed) out.g.push([id, k, [flat(pts.slice(0, -1))]]);
  });
// ---- assemble relations
const polyArea = p => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a / 2; };
const bbox = p => { const b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[2] = Math.max(b[2], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[3] = Math.max(b[3], p[i + 1]); } return b; };
const pip = (r, x, y) => { let ins = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) ins = !ins; return ins; };
function clipBox(ring, x0, y0, x1, y1) { // Sutherland-Hodgman against an axis-aligned box
  let pts = []; for (let i = 0; i < ring.length; i += 2) pts.push([ring[i], ring[i + 1]]);
  const E = [[p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]], [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]], [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  for (const [inside, inter] of E) { const o = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], ia = inside(a), ib = inside(b); if (ia) o.push(a); if (ia !== ib) o.push(inter(a, b)); } pts = o; if (!pts.length) break; }
  return pts.length >= 3 ? pts.flatMap(p => p) : null;
}
const key = (a, b) => a + ',' + b;
for (const rel of rels) {
  const assemble = role => {
    const pool = rel.mem.filter(m => (role === 'inner' ? m.role === 'inner' : m.role !== 'inner') && relGeom.has(m.id)).map(m => relGeom.get(m.id)), rings = [];
    while (pool.length) {
      let cur = pool.pop().slice();
      for (let g = 0; g < 5000 && key(cur[0], cur[1]) !== key(cur[cur.length - 2], cur[cur.length - 1]); g++) {
        const e = key(cur[cur.length - 2], cur[cur.length - 1]);
        const i = pool.findIndex(s => key(s[0], s[1]) === e || key(s[s.length - 2], s[s.length - 1]) === e); if (i < 0) break;
        let s = pool.splice(i, 1)[0];
        if (key(s[0], s[1]) !== e) { const q = []; for (let k = s.length - 2; k >= 0; k -= 2) q.push(s[k], s[k + 1]); s = q; }
        cur = cur.concat(s.slice(2));
      }
      if (cur.length >= 8 && key(cur[0], cur[1]) === key(cur[cur.length - 2], cur[cur.length - 1])) rings.push(cur.slice(0, -2));
    }
    return rings;
  };
  const outer = assemble('outer');
  if (rel.k === 'building') { // building multipolygons; courtyards are cut out by splitting the footprint into boxes around each hole
    const inner = assemble('inner'); let n = 0;
    for (const ring of outer) {
      let pieces = [ring];
      for (const h of inner) {
        if (!pip(ring, h[0], h[1]) || Math.abs(polyArea(h)) < 40) continue;
        const bb = bbox(h), [x0, y0, x1, y1] = bb, B = 1e5, next = [];
        for (const pc of pieces) for (const r of [[-B, -B, x0, B], [x1, -B, B, B], [x0, -B, x1, y0], [x0, y1, x1, B]]) { const c = clipBox(pc, ...r); if (c && Math.abs(polyArea(c)) > 6) next.push(c); }
        pieces = next;
      }
      for (const pc of pieces) out.b.push(['r' + rel.id + '_' + n++, rel.t, pc]);
    }
    continue;
  }
  if (outer.length) out.g.push(['r' + rel.id, rel.k, outer.concat(assemble('inner'))]);
}
fs.writeFileSync('data/raw/all.json', JSON.stringify(out));
console.log('buildings', out.b.length, 'roads', out.r.length, 'polys', out.g.length, 'lines', out.l.length, 'trees', out.t.length);
