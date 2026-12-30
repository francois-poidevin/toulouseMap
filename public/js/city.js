import { depth, pip, mulberry32 } from './proj.js';
import { SS, SW, NH, sprite } from './traffic.js';
import { proj } from './geo.js';

// City layers from open REST APIs, client side only (CORS is open on both):
//  - roadworks (Toulouse Metropole ORION): cones, barriers, signs, diggers and workers in each work area (fetched once)
//  - VeloToulouse (Cyclocity GBFS): bike racks, availability refreshed every 5 minutes, click for the status
//  - selective-collection trucks driving the streets collected today (Toulouse Metropole schedule; positions are simulated)
const ODS = 'https://data.toulouse-metropole.fr/api/explore/v2.1/catalog/datasets/', GBFS = 'https://api.cyclocity.fr/contracts/toulouse/gbfs/v2/';
export const BIKE_POLL_MS = 5 * 60 * 1000;
const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const hIdx = a => Math.round(((a / (Math.PI * 2)) % 1 + 1) % 1 * NH) % NH;
const fmtDate = s => s ? new Date(s).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : '?';
const hhmm = t => new Date(t * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const flat = ring => ring.flatMap(([lon, lat]) => proj(lat, lon));

// weekday name and ISO week parity in Paris time (collection rows read "Jeudi", "Jeudi semaine paire"...)
export function parisDay(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  const t = new Date(Date.UTC(+p.year, +p.month - 1, +p.day)), dow = t.getUTCDay();
  const th = new Date(t); th.setUTCDate(t.getUTCDate() + 4 - (dow || 7)); // Thursday of this ISO week
  const week = Math.ceil(((th - Date.UTC(th.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  return { name: DAYS[dow], week };
}
export const collectedToday = (label, day) => { // does a schedule label apply on this day?
  if (!label || !label.startsWith(day.name)) return false;
  return /impaire/.test(label) ? day.week % 2 === 1 : /paire/.test(label) ? day.week % 2 === 0 : true;
};

function along(pts, step, closed) { // points every `step` m along a flat polyline: [e, n, heading]
  const out = [], n = pts.length / 2, last = closed ? n : n - 1; let need = step / 2;
  for (let i = 0; i < last; i++) {
    const ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * ((i + 1) % n)], by = pts[2 * ((i + 1) % n) + 1], l = Math.hypot(bx - ax, by - ay), hd = Math.atan2(by - ay, bx - ax);
    let pos = need; for (; pos < l; pos += step) out.push([ax + (bx - ax) * pos / l, ay + (by - ay) * pos / l, hd]); need = pos - l;
  }
  return out;
}
const areaOf = r => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

export function buildSite(f) { // GeoJSON roadworks feature -> { props, items (static), actors (animated), cx, cy, r }
  const g = f.geometry, p = f.properties, rnd = mulberry32([...String(p.numero)].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7));
  const lines = g.type === 'Polygon' ? [flat(g.coordinates[0])] : g.type === 'LineString' ? [flat(g.coordinates)] : g.type === 'MultiLineString' ? g.coordinates.map(flat) : [];
  if (!lines.length || !lines[0].length) return null;
  const poly = g.type === 'Polygon', items = [], actors = [], all = lines.flat();
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < all.length; i += 2) { x0 = Math.min(x0, all[i]); x1 = Math.max(x1, all[i]); y0 = Math.min(y0, all[i + 1]); y1 = Math.max(y1, all[i + 1]); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2, area = poly ? areaOf(lines[0]) : 0;
  for (const ln of lines) {
    let len = 0; for (let i = 2; i < ln.length; i += 2) len += Math.hypot(ln[i] - ln[i - 2], ln[i + 1] - ln[i - 1]);
    const pts = along(ln, Math.min(30, Math.max(7, len / 10)), poly);
    pts.slice(0, 14).forEach(([e, n, hd], i) => items.push(i % 4 === 3 ? { type: 'barrier', e, n, h: hIdx(hd + Math.PI / 2) } : { type: 'cone', e, n, h: 0 }));
    if (pts.length) { const [e, n, hd] = pts[0]; items.push({ type: 'sign', e, n, h: hIdx(hd), lamp: rnd() }); }
  }
  const inside = () => { for (let k = 0; k < 40; k++) { const e = x0 + rnd() * (x1 - x0), n = y0 + rnd() * (y1 - y0); if (!poly || pip([lines[0]], e, n)) return [e, n]; } return [cx, cy]; };
  const nEx = poly ? (area > 1500 ? 2 : area > 150 ? 1 : 0) : (r > 40 ? 1 : 0), nWk = poly ? (area > 1500 ? 3 : area > 150 ? 2 : 1) : 1;
  const mid = lines[0].length >> 2 << 1; // a line corridor: the actors work on its middle
  const spot = () => poly ? inside() : [lines[0][mid] + (rnd() - .5) * 3, lines[0][mid + 1] + (rnd() - .5) * 3];
  for (let i = 0; i < nEx; i++) { const [e, n] = spot(); actors.push({ type: 'excavator', color: '#f2c418', e, n, ph: rnd() * 6.3 }); }
  for (let i = 0; i < nWk; i++) { const [e, n] = spot(); actors.push({ type: 'worker', color: '', e, n, ph: rnd() * 6.3 }); }
  for (let i = 0; i < (poly ? (area > 1500 ? 3 : area > 150 ? 2 : 1) : 1); i++) { const [e, n] = spot(); items.push({ type: 'earth', e, n, h: rnd() * NH | 0, ph: rnd() }); }
  return { kind: 'work', props: p, items, actors, cx, cy, r: r + 15 };
}

// diffuse smoke rising from the earth piles: every puff gets a new random path, size, shape and density on each life cycle.
// Stateless in t -> [e, n, z, radius m, alpha, shape seed 0..1]; puffs stay within ~2.5 m of their pile (inside the work area)
const PUFFS = 18;
export function smoke(w, t) {
  const out = [];
  for (const p of w.items) {
    if (p.type !== 'earth') continue;
    for (let i = 0; i < PUFFS; i++) {
      const c = t / 6 + i / PUFFS + p.ph, u = c % 1, rnd = mulberry32(Math.floor(c) * 977 + i * 131 + (p.ph * 1e6 | 0));
      const a = rnd() * 6.3, d = rnd() * .8 + u * (.3 + rnd() * 1.2), sway = Math.sin(t * .6 + a * 3) * u * .4, r = (.7 + u * 1.9) * (.6 + rnd() * .8);
      out.push([p.e + Math.cos(a) * d + sway, p.n + Math.sin(a) * d, .8 + r * .4 + u * (3.5 + rnd() * 2.5), r, Math.sin(u * Math.PI) * (.35 + rnd() * .65), rnd()]);
    }
  }
  return out;
}
let puffs = null;
function puffSprites() { // irregular noise clouds, built on first use (this module is also imported in Node)
  if (puffs) return puffs;
  const rnd = mulberry32(11), N = 64;
  return puffs = Array.from({ length: 8 }, () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const ctx = cv.getContext('2d'), im = ctx.createImageData(N, N);
    const grid = Array.from({ length: 33 * 33 }, rnd);
    const noise = (x, y) => { const i = x | 0, j = y | 0, fx = x - i, fy = y - j, g = (a, b) => grid[(b % 33) * 33 + a % 33]; return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const f = noise(x / 12, y / 12) * .65 + noise(x / 5, y / 5) * .35, d = Math.hypot(x - N / 2, y - N / 2) / (N / 2), q = Math.max(0, Math.min(1, (1 - d - (1 - f) * .6) * 2.5));
      im.data.set([200 + f * 40, 196 + f * 40, 188 + f * 40, q * q * (3 - 2 * q) * 255], (y * N + x) * 4);
    }
    ctx.putImageData(im, 0, 0); return cv;
  });
}

export class City {
  constructor() { this.works = []; this.stations = new Map(); this.segs = []; this.ends = new Map(); this.trucks = []; this.spawnT = 2; this.sel = null; this.roads = []; this.bikeAt = 0; this.day = null; this.err = {}; }

  async loadWorks() {
    try {
      const r = await fetch(ODS + 'chantiers-en-cours/exports/geojson'); if (!r.ok) throw new Error(r.status);
      this.works = (await r.json()).features.map(buildSite).filter(Boolean);
    } catch (e) { this.err.works = String(e.message || e); console.warn('roadworks', e); }
  }

  async loadBikes() { // station list once, status each call
    try {
      if (!this.stations.size) {
        const info = await (await fetch(GBFS + 'station_information.json')).json();
        for (const s of info.data.stations) { const [e, n] = proj(s.lat, s.lon); this.stations.set(String(s.station_id), { kind: 'bike', id: String(s.station_id), name: s.name, e, n, cap: s.capacity, h: 0 }); }
        for (const roads of this.roads) this.alignBikes(roads); // chunks loaded before the station list
      }
      const st = await (await fetch(GBFS + 'station_status.json')).json();
      for (const s of st.data.stations) {
        const o = this.stations.get(String(s.station_id)); if (!o) continue;
        const v = Object.fromEntries((s.vehicle_types_available || []).map(x => [x.vehicle_type_id, x.count]));
        Object.assign(o, { bikes: s.num_bikes_available, mech: v.mechanical ?? null, elec: v.electrical ?? null, docks: s.num_docks_available, renting: s.is_renting !== false, reported: s.last_reported });
      }
      this.bikeAt = Date.now() / 1000; delete this.err.bikes;
    } catch (e) { this.err.bikes = String(e.message || e); console.warn('velotoulouse', e); }
  }

  addRoads(roads) { this.roads.push(roads); this.alignBikes(roads); } // called for every loaded chunk (roads: chunk `r`)
  alignBikes(roads) { // turn each rack parallel to the nearest street within 60 m (service alleys, class 7, ignored)
    for (const s of this.stations.values()) for (const [cls, , , p] of roads) {
      if (cls === 7) continue;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], f = Math.max(0, Math.min(1, ((s.e - p[i]) * dx + (s.n - p[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(s.e - p[i] - dx * f, s.n - p[i + 1] - dy * f);
        if (d < (s.roadDist ?? 60) && (dx || dy)) { s.roadDist = d; s.h = (Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1 * NH; } // fractional sprite heading: exactly parallel
      }
    }
  }

  async loadTrash() { // streets collected today
    try {
      this.day = parisDay(); if (this.day.name === 'Dimanche') return;
      const u = new URL(ODS + 'dechets-collecte-selective/exports/geojson'); u.searchParams.set('where', `infobulle_pdi like "${this.day.name}%"`);
      const r = await fetch(u); if (!r.ok) throw new Error(r.status);
      for (const f of (await r.json()).features) {
        if (!collectedToday(f.properties.infobulle_pdi, this.day)) continue;
        const g = f.geometry, lines = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];
        for (const ln of lines) { const pts = flat(ln); if (pts.length < 4) continue; const cum = [0]; for (let i = 2; i < pts.length; i += 2) cum.push(cum.at(-1) + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])); if (cum.at(-1) >= 15) this.segs.push({ pts, cum, len: cum.at(-1), street: f.properties.libelle_voie }); }
      }
      const key = (e, n) => Math.round(e / 12) + ',' + Math.round(n / 12);
      this.segs.forEach((s, i) => { for (const [end, e, n] of [[0, s.pts[0], s.pts[1]], [1, s.pts.at(-2), s.pts.at(-1)]]) { const k = key(e, n); (this.ends.get(k) || this.ends.set(k, []).get(k)).push([i, end]); } });
      this.key = key;
    } catch (e) { this.err.trash = String(e.message || e); console.warn('collection', e); }
  }

  segAt(t, s) { // position and heading on the truck's segment, offset to its right-hand lane
    const g = this.segs[t.seg]; let d = Math.max(0, Math.min(g.len, t.dir > 0 ? s : g.len - s)), i = 1; while (i < g.cum.length - 1 && g.cum[i] < d) i++;
    const f = (d - g.cum[i - 1]) / ((g.cum[i] - g.cum[i - 1]) || 1), ax = g.pts[2 * i - 2], ay = g.pts[2 * i - 1], bx = g.pts[2 * i], by = g.pts[2 * i + 1], hd = Math.atan2(by - ay, bx - ax) + (t.dir > 0 ? 0 : Math.PI);
    return [ax + (bx - ax) * f + Math.sin(hd) * 1.8, ay + (by - ay) * f - Math.cos(hd) * 1.8, hd];
  }
  update(dt, inView) {
    if (!this.segs.length) return;
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 3 + Math.random() * 4;
      if (this.trucks.length < 6) {
        const vis = []; this.segs.forEach((g, i) => { const m = g.pts.length >> 2 << 1; if (inView(g.pts[m], g.pts[m + 1], 1)) vis.push(i); });
        if (vis.length) { const seg = vis[Math.random() * vis.length | 0]; this.trucks.push({ kind: 'truck', seg, dir: Math.random() < .5 ? 1 : -1, s: 0, v: 0, dwell: 0, nextStop: 12 + Math.random() * 25, seen: false, hidden: 0, age: 0, street: this.segs[seg].street }); }
      }
    }
    for (const t of this.trucks) {
      t.age += dt; const g = this.segs[t.seg];
      if (t.dwell > 0) { t.dwell -= dt; t.v = 0; } else {
        t.v = Math.min(4.2, t.v + 1.5 * dt); t.s += t.v * dt;
        if (t.s >= t.nextStop && t.s < g.len - 8) { t.dwell = 3 + Math.random() * 3; t.nextStop = t.s + 14 + Math.random() * 30; } // bins are emptied
      }
      if (t.s >= g.len) { // end of the street: continue on a connected street, else stop being simulated
        const cands = (this.ends.get(this.key(t.dir > 0 ? g.pts.at(-2) : g.pts[0], t.dir > 0 ? g.pts.at(-1) : g.pts[1])) || []).filter(([i]) => i !== t.seg);
        if (cands.length) { const [i, end] = cands[Math.random() * cands.length | 0]; t.seg = i; t.dir = end === 0 ? 1 : -1; t.s = 0; t.nextStop = 10 + Math.random() * 25; t.street = this.segs[i].street; } else t.done = true;
      }
      const [e, n] = this.segAt(t, t.s); t.e = e; t.n = n;
      if (inView(e, n, 1.7)) { t.seen = true; t.hidden = 0; } else t.hidden += dt;
      if ((t.seen && t.hidden > 3) || t.age > 400) t.done = true;
    }
    this.trucks = this.trucks.filter(t => !t.done);
  }

  onScreen(toS, W, H, e, n, r) { const [sx, sy] = toS(e, n), px = (r + 20) * this.scale; return sx > -px && sx < W + px && sy > -px && sy < H + px; }
  bikeColor(s) { return s.bikes === undefined ? '#8d9096' : !s.renting ? '#8d9096' : s.bikes === 0 ? '#d8352a' : s.bikes <= 3 ? '#f0a21e' : '#2fae5a'; }

  // everything visible, as [depth, e, n, z, type, color, h] for the sprite pass, plus lamps
  collect(toS, W, H, t) {
    const list = [], lamps = [], vis = (e, n, r) => this.onScreen(toS, W, H, e, n, r);
    for (const w of this.works) {
      if (!vis(w.cx, w.cy, w.r)) continue;
      for (const i of w.items) { list.push([depth(i.e, i.n), i.e, i.n, 0, i.type, '', i.h]); if (i.type === 'sign' && ((t * 1.6 + i.lamp * 5) % 1) < .5) lamps.push([i.e, i.n, 2.3]); }
      for (const a of w.actors) {
        const exc = a.type === 'excavator', h = exc ? Math.round(NH * (.25 + .35 * Math.sin(t * .5 + a.ph))) : Math.round(t * .8 + a.ph * 3) % NH, z = exc ? 0 : Math.abs(Math.sin(t * 3 + a.ph)) * .12;
        list.push([depth(a.e, a.n), a.e, a.n, z, a.type, a.color, (h % NH + NH) % NH]);
      }
    }
    for (const k of this.trucks) { const [, , hd] = this.segAt(k, k.s); list.push([depth(k.e, k.n), k.e, k.n, 0, 'trashtruck', '#2f7d4a', hIdx(hd)]); }
    return { list, lamps };
  }
  drawTop(ctx, toS, scale, W, H) { // bike racks go over buildings and trees so they stay visible and clickable
    this.scale = scale; const k = scale / SS, list = [];
    for (const s of this.stations.values()) if (this.onScreen(toS, W, H, s.e, s.n, 6)) list.push(s);
    list.sort((a, b) => depth(b.e, b.n) - depth(a.e, a.n));
    for (const s of list) {
      const [sx, sy] = toS(s.e, s.n, 0), col = this.bikeColor(s);
      ctx.fillStyle = col + '55'; ctx.beginPath(); ctx.ellipse(sx, sy, 3.6 * scale, 2.2 * scale, 0, 0, 6.3); ctx.fill();
      ctx.drawImage(sprite('bikerack', col, s.h), Math.round(sx - SW / 2 * k), Math.round(sy - (SW / 2 + 8) * k), SW * k, SW * k);
      const [px, py] = toS(s.e, s.n, 3.4), r = Math.max(2.5, scale * 1.1); // pin: readable even when zoomed out
      ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.3); ctx.fill(); ctx.stroke();
    }
  }
  draw(ctx, toS, scale, W, H, t) {
    this.scale = scale; const k = scale / SS, { list, lamps } = this.collect(toS, W, H, t);
    list.sort((a, b) => b[0] - a[0]);
    for (const [, e, n, z, type, color, h] of list) {
      const [sx, sy] = toS(e, n, z); if (sx < -SW * k || sx > W + SW * k || sy < -SW * k || sy > H + SW * k) continue;
      ctx.drawImage(sprite(type, color, h), Math.round(sx - SW / 2 * k), Math.round(sy - (SW / 2 + 8) * k), SW * k, SW * k);
    }
    for (const w of this.works) {
      if (!this.onScreen(toS, W, H, w.cx, w.cy, w.r)) continue;
      for (const [e, n, z, r, a, v] of smoke(w, t)) { const [sx, sy] = toS(e, n, z), d = r * 2.6 * scale; ctx.globalAlpha = a * .7; ctx.drawImage(puffSprites()[v * 8 | 0], sx - d / 2, sy - d / 2, d, d); }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffb000'; for (const [e, n, z] of lamps) { const [sx, sy] = toS(e, n, z), r = Math.max(1.5, scale * 1.4); ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.3); ctx.fill(); }
  }

  hit(px, py, toS, W, H, t) { // nearest clickable thing within 18 px, or null
    if (!this.scale || this.scale < .45) return null; let best = null, bd = 18;
    const test = (o, e, n, z) => { const [sx, sy] = toS(e, n, z), d = Math.hypot(sx - px, sy - py); if (d < bd) { bd = d; best = o; } };
    for (const s of this.stations.values()) test(s, s.e, s.n, 1);
    for (const k of this.trucks) test(k, k.e, k.n, 1.5);
    for (const w of this.works) if (this.onScreen(toS, W, H, w.cx, w.cy, w.r)) { for (const i of w.items) test(w, i.e, i.n, 0.5); for (const a of w.actors) test(w, a.e, a.n, 1); }
    return best;
  }
  select(o) { this.sel = o; }

  drawLabel(ctx, toS, W, H) { // the clicked item's label
    const o = this.sel; if (!o || this.scale < .45) return; let e, n, lines;
    if (o.kind === 'bike') {
      e = o.e; n = o.n;
      lines = [o.name, o.bikes === undefined ? 'état indisponible' : !o.renting ? 'station hors service' : `${o.bikes} vélo${o.bikes > 1 ? 's' : ''} disponible${o.bikes > 1 ? 's' : ''}` + (o.mech !== null ? ` (${o.mech} méca · ${o.elec ?? 0} élec)` : ''), o.docks === undefined ? '' : `${o.docks} place${o.docks > 1 ? 's' : ''} libre${o.docks > 1 ? 's' : ''} / ${o.cap}`, o.reported ? `relevé à ${hhmm(o.reported)}` : ''];
    } else if (o.kind === 'truck') { e = o.e; n = o.n; lines = ['Collecte sélective', o.street || '', `${this.day.name} (position simulée)`]; }
    else { const p = o.props; e = o.cx; n = o.cy; lines = [`Chantier · ${p.voie}${p.commune ? ', ' + p.commune : ''}`, `${fmtDate(p.datedebut)} → ${fmtDate(p.datefin)}`, p.entreprise || p.declarant || '', p.circulation || '', (p.libelle || '').length > 84 ? p.libelle.slice(0, 83) + '…' : p.libelle || '']; }
    lines = lines.filter(Boolean);
    ctx.font = '11px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const [sx, sy] = toS(e, n, 4), w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 14, h = lines.length * 15 + 8, x = Math.min(W - w - 6, Math.max(6, sx - w / 2)), y = Math.max(6, sy - 30 - h);
    ctx.fillStyle = '#fffc'; ctx.fillRect(Math.round(sx), Math.round(y + h), 1, Math.round(sy - y - h));
    ctx.fillStyle = '#20263af0'; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), h);
    ctx.fillStyle = o.kind === 'bike' ? this.bikeColor(o) : o.kind === 'truck' ? '#2f7d4a' : '#f0661e'; ctx.fillRect(Math.round(x), Math.round(y), 3, h);
    lines.forEach((l, i) => { ctx.fillStyle = i ? '#e8e8ea' : '#ffd6c0'; ctx.fillText(l, Math.round(x + 9), Math.round(y + 12 + i * 15)); });
    ctx.textBaseline = 'alphabetic';
  }
}
