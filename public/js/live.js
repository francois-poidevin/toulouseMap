import { decodeTripUpdates } from './gtfsrt.js';
import { RailNet } from './railnet.js';
// Live SNCF trains: GTFS-RT trip updates (absolute stop times, REST, no stored timetable) -> trains on the OSM track + departures boards.
// Station names/positions come from the SNCF open-data REST API (Opendatasoft), cached in localStorage.
export const RT_URL = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates';
const ODS = 'https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/', BOUNDS = { s: 43.52, n: 43.68, w: 1.30, e: 1.58 };
const LAT0 = 43.6045, LON0 = 1.444, MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MY = 110950; // same projection as scripts/common.mjs
const proj = (lat, lon) => [Math.round((lon - LON0) * MX * 10) / 10, Math.round((lat - LAT0) * MY * 10) / 10];
const TYPES = { TER: 'TER', OUI: 'TGV', OGO: 'OUIGO', IC: 'IC', ICN: 'IC' }; // trip-id type code -> label (coaches such as CTE are skipped)
const NAMES = { 87391003: 'Paris Montparnasse' }; // missing from the open-data lists
const EXT_SPEED = 25, MAX_DELAY = 6 * 3600, uic = id => id.split('-').pop();
const hhmm = t => new Date(t * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const clean = d => d === null || Math.abs(d) > MAX_DELAY ? null : d;

export function parseTripId(k) { const m = /^OCE[A-Z]*?(\d+)[FR]\d+_[FR]:([A-Za-z]+):/.exec(k); return m && TYPES[m[2]] ? { n: m[1], ty: TYPES[m[2]] } : null; }

export class Live {
  constructor(railWays) {
    this.net = new RailNet(railWays); this.names = new Map(); this.inside = new Map(); this.trips = []; this.updated = 0; this.feedTime = 0; this.err = null; this.busy = false; this.routes = new Map();
    try { for (const [k, v] of JSON.parse(localStorage.getItem('pxt.uic.v1') || '[]')) this.names.set(k, v); } catch {}
  }
  async ods(dataset, where, select) {
    const u = new URL(ODS + dataset + '/records'); u.searchParams.set('where', where); u.searchParams.set('select', select); u.searchParams.set('limit', '100');
    const r = await fetch(u); if (!r.ok) throw new Error('ODS ' + r.status); return (await r.json()).results;
  }
  async loadStations() { // passenger stations inside the map
    const rows = await this.ods('gares-de-voyageurs', `in_bbox(position_geographique,${BOUNDS.s},${BOUNDS.w},${BOUNDS.n},${BOUNDS.e})`, 'nom,codes_uic,position_geographique');
    for (const r of rows) for (const c of String(r.codes_uic).split(/[,;\s]+/).filter(Boolean)) { const [e, n] = proj(r.position_geographique.lat, r.position_geographique.lon); const o = { name: r.nom, e, n }; this.inside.set(c, o); this.names.set(c, o); }
  }
  async lookup(codes) { // names/positions of stations outside the map (destinations, route extension)
    const need = [...new Set(codes)].filter(c => !this.names.has(c) && !(c in NAMES));
    for (let i = 0; i < need.length; i += 50) {
      const part = need.slice(i, i + 50);
      try {
        for (const r of await this.ods('liste-des-gares', `code_uic in (${part.map(c => `"${c}"`).join(',')})`, 'code_uic,libelle,x_wgs84,y_wgs84')) { const [e, n] = proj(r.y_wgs84, r.x_wgs84); this.names.set(r.code_uic, { name: r.libelle, e, n }); }
      } catch (e) { console.warn('station lookup failed', e.message || e); }
    }
  }
  save() { try { localStorage.setItem('pxt.uic.v1', JSON.stringify([...this.names].filter(([k]) => !this.inside.has(k)))); } catch {} }
  name(c) { return NAMES[c] || this.names.get(c)?.name || 'gare ' + c; }
  async refresh() {
    if (this.busy) return; this.busy = true;
    try {
      if (!this.inside.size) await this.loadStations();
      const r = await fetch(RT_URL); if (!r.ok) throw new Error('GTFS-RT ' + r.status);
      const rt = decodeTripUpdates(await r.arrayBuffer()), raw = [];
      for (const [k, u] of rt) {
        const id = parseTripId(k); if (!id || u.cancelled) continue;
        const st = []; for (const [sid, s] of u.stops) { const a = s.arr ?? s.dep, d = s.dep ?? s.arr; if (a !== null) st.push({ uic: uic(sid), arr: a, dep: d, delay: clean(s.dd ?? s.ad) }); }
        if (!st.some(s => this.inside.has(s.uic))) continue;
        for (let i = 0, t = 0; i < st.length; i++) { st[i].arr = Math.max(st[i].arr, t); st[i].dep = Math.max(st[i].dep, st[i].arr); t = st[i].dep; }
        raw.push({ k, ...id, st });
      }
      await this.lookup(raw.flatMap(t => { const c = t.st.map(s => s.uic), i = c.findIndex(x => this.inside.has(x)), j = c.findLastIndex(x => this.inside.has(x)); return [c.at(-1), c[i - 1], c[j + 1]].filter(Boolean); }));
      this.save(); this.trips = raw.map(t => this.build(t)).filter(Boolean); this.feedTime = rt.timestamp || 0; this.updated = Date.now() / 1000; this.err = null;
    } catch (e) { this.err = e.message || String(e); console.warn('live refresh failed', this.err); } finally { this.busy = false; }
  }
  extend(fromV, c) { // track path from vertex fromV to the exit nearest to station c (outside the map), or null
    const p = this.names.get(c); if (!p) return null; const { dist } = this.net.tree(fromV);
    let best = -1, bd = 1e12; for (const x of this.net.exits) if (isFinite(dist[x]) && x !== fromV) { const d = Math.hypot(this.net.V[x][0] - p.e, this.net.V[x][1] - p.n); if (d < bd) { bd = d; best = x; } }
    return best < 0 ? null : this.net.path(fromV, best);
  }
  tail(fromV, c) { // extra track from fromV to the exit towards station c: [points after fromV, length], or null
    const p = this.extend(fromV, c); if (!p || p.length < 2) return null;
    const V = this.net.V, q = p.slice(1).map(v => V[v]); let L = 0; q.forEach((x, i) => { const y = i ? q[i - 1] : V[p[0]]; L += Math.hypot(x[0] - y[0], x[1] - y[1]); }); return [q, L];
  }
  build(t) {
    const { net } = this, V = net.V, run = [];
    t.st.forEach((s, i) => { const p = this.inside.get(s.uic); if (!p) return; const v = net.snap(p.e, p.n); if (v >= 0) run.push({ i, s, v }); });
    if (!run.length) return null;
    const pts = [V[run[0].v]], at = [0];
    for (let k = 1; k < run.length; k++) { const seg = net.path(run[k - 1].v, run[k].v); if (!seg) return null; for (const v of seg.slice(1)) pts.push(V[v]); at.push(pts.length - 1); }
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    let r = pts, lead = 0, a = run.flatMap((x, k) => [[cum[at[k]], x.s.arr], [cum[at[k]], x.s.dep]]);
    const before = t.st[run[0].i - 1], after = t.st[run.at(-1).i + 1], hd = before && this.tail(run[0].v, before.uic), tl = after && this.tail(run.at(-1).v, after.uic);
    if (hd) { [r, lead] = [hd[0].reverse().concat(r), hd[1]]; a = a.map(([d, x]) => [d + lead, x]); a.unshift([0, Math.min(a[0][1], Math.max(before.dep, a[0][1] - lead / EXT_SPEED))]); }
    if (tl) { r = r.concat(tl[0]); a.push([a.at(-1)[0] + tl[1], Math.min(Math.max(after.arr, a.at(-1)[1]), a.at(-1)[1] + tl[1] / EXT_SPEED)]); }
    if (a.at(-1)[0] - a[0][0] < 50) return null;
    const rc = [0]; for (let k = 1; k < r.length; k++) rc.push(rc[k - 1] + Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1]));
    return { k: t.k, n: t.n, ty: t.ty, to: this.name(t.st.at(-1).uic), last: t.st.at(-1).uic, st: t.st, route: { pts: r, cum: rc, len: rc.at(-1) }, a, sd: run.map((x, k) => [x.s.uic, cum[at[k]] + lead, x.s.delay]) };
  }
  stations() { return [...this.inside].map(([idx, s]) => ({ idx, ...s })).sort((x, y) => x.name.localeCompare(y.name, 'fr')); }
  active(now = Date.now() / 1000) {
    const out = [];
    for (const t of this.trips) {
      const a = t.a; if (now < a[0][1] || now > a.at(-1)[1]) continue;
      let i = 1; while (i < a.length - 1 && a[i][1] < now) i++;
      const f = (now - a[i - 1][1]) / (a[i][1] - a[i - 1][1] || 1), s = a[i - 1][0] + (a[i][0] - a[i - 1][0]) * Math.min(1, Math.max(0, f));
      let d = null; for (const [, ds, dl] of t.sd) if (dl !== null && (ds <= s || d === null)) d = dl;
      out.push({ k: t.k, n: t.n, ty: t.ty, to: t.to, route: t.route, s, delaySec: d ?? 0 });
    }
    return out;
  }
  board(code, now = Date.now() / 1000, max = 8) {
    const rows = [];
    for (const t of this.trips) for (const s of t.st) {
      if (s.uic !== code || t.last === code) continue; const at = s.dep;
      if (at >= now - 60) rows.push({ at, time: hhmm(at - (s.delay ?? 0)), delaySec: s.delay ?? 0, n: t.n, ty: t.ty, to: t.to, k: t.k });
    }
    return rows.sort((a, b) => a.at - b.at).slice(0, max);
  }
  stamp() { return this.updated ? hhmm(this.updated) : null; }
}
