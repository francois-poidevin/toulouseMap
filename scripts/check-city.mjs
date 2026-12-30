// Self-checks for public/js/city.js (pure logic), then a smoke test of the three open REST endpoints (--offline skips it).
import assert from 'node:assert/strict';
import { City, buildSite, parisDay, collectedToday } from '../public/js/city.js';

const d = parisDay(new Date('2026-12-17T10:00:00Z')); // a Thursday, ISO week 51
assert.deepEqual(d, { name: 'Jeudi', week: 51 });
assert.equal(parisDay(new Date('2026-12-20T10:00:00Z')).name, 'Dimanche');
assert.equal(parisDay(new Date('2026-12-31T23:30:00Z')).name, 'Vendredi', 'Paris is already on 1 Jan 2027');
assert(collectedToday('Jeudi', d) && collectedToday('Jeudi semaine impaire', d) && !collectedToday('Jeudi semaine paire', d) && !collectedToday('Lundi', d) && !collectedToday('Pour plus d’informations', d));

const ring = [[1.444, 43.6045], [1.4445, 43.6045], [1.4445, 43.605], [1.444, 43.605], [1.444, 43.6045]]; // about 40 x 55 m
const poly = buildSite({ geometry: { type: 'Polygon', coordinates: [ring] }, properties: { numero: 'T1', voie: 'RUE X' } });
assert(poly && poly.items.filter(i => i.type === 'cone').length >= 4 && poly.items.some(i => i.type === 'sign') && poly.actors.some(a => a.type === 'worker'), 'polygon site furniture');
assert(poly.items.length <= 30, 'bounded number of assets');
for (const a of poly.actors) assert(Math.abs(a.e - poly.cx) < 60 && Math.abs(a.n - poly.cy) < 60, 'actors stay in the work area');
const line = buildSite({ geometry: { type: 'LineString', coordinates: [[1.444, 43.6045], [1.446, 43.6045]] }, properties: { numero: 'T2', voie: 'RUE Y' } });
assert(line && line.items.length >= 3 && line.actors.length >= 1, 'line site');
assert.equal(buildSite({ geometry: { type: 'Point', coordinates: [1, 43] }, properties: { numero: 'T3' } }), null, 'unsupported geometry ignored');
const a = buildSite({ geometry: { type: 'Polygon', coordinates: [ring] }, properties: { numero: 'T1' } });
assert.deepEqual(a.items, poly.items, 'deterministic for the same work number');

const c = new City(); // two connected streets, trucks follow them and stop at bins
c.segs = [{ pts: [0, 0, 100, 0], cum: [0, 100], len: 100, street: 'A' }, { pts: [100, 0, 100, 100], cum: [0, 100], len: 100, street: 'B' }];
c.key = (e, n) => Math.round(e / 12) + ',' + Math.round(n / 12);
c.segs.forEach((s, i) => { for (const [end, e, n] of [[0, s.pts[0], s.pts[1]], [1, s.pts.at(-2), s.pts.at(-1)]]) { const k = c.key(e, n); (c.ends.get(k) || c.ends.set(k, []).get(k)).push([i, end]); } });
c.spawnT = 1e9; c.trucks = [{ kind: 'truck', seg: 0, dir: 1, s: 0, v: 0, dwell: 0, nextStop: 1e9, seen: false, hidden: 0, age: 0, street: 'A' }];
for (let i = 0; i < 40; i++) c.update(1, () => true);
assert(c.trucks.length === 1 && c.trucks[0].seg === 1 && c.trucks[0].street === 'B', 'truck continues on the connected street');
c.trucks[0].dwell = 5; const before = c.trucks[0].s; c.update(1, () => true); assert.equal(c.trucks[0].s, before, 'truck waits while bins are emptied');
c.trucks[0].seen = true; c.update(1, () => false); c.update(1, () => false); c.update(1, () => false); c.update(1, () => false); assert.equal(c.trucks.length, 0, 'truck leaves once out of view');

const s = { bikes: 5, renting: true }; assert.equal(c.bikeColor(s), '#2fae5a'); assert.equal(c.bikeColor({ bikes: 0, renting: true }), '#d8352a'); assert.equal(c.bikeColor({ bikes: 2, renting: true }), '#f0a21e'); assert.equal(c.bikeColor({ bikes: 5, renting: false }), '#8d9096');

c.stations.set('1', { e: 50, n: 8, h: 0 }); // racks align with the nearest street, whatever order chunks arrive in
c.addRoads([[5, 0, 0, [80, 0, 80, 100]], [7, 0, 0, [40, 9, 60, 10]]]); c.addRoads([[5, 0, 0, [0, 0, 70, 70]]]); c.addRoads([[5, 0, 0, [0, 0, 100, 0]]]);
assert.equal(c.stations.get('1').h, 0, 'parallel to the closest street, service alley ignored');
c.stations.set('2', { e: 78, n: 50, h: 0 }); c.alignBikes(c.roads[0]); assert.equal(c.stations.get('2').h, 8, 'north-south street');

if (!process.argv.includes('--offline')) {
  globalThis.localStorage = undefined;
  const live = new City(); await Promise.all([live.loadWorks(), live.loadBikes(), live.loadTrash()]);
  assert.deepEqual(live.err, {}, 'endpoint errors ' + JSON.stringify(live.err));
  assert(live.works.length > 100 && live.stations.size > 100 && [...live.stations.values()].some(x => x.bikes !== undefined), 'data loaded');
  assert(live.segs.length > 0 || live.day.name === 'Dimanche', 'collection streets for ' + live.day.name);
  console.log('city ok:', live.works.length, 'work sites,', live.stations.size, 'bike stations,', live.segs.length, 'streets collected on', live.day.name, 'week', live.day.week);
} else console.log('city logic ok');
