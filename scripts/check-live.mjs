// Self-checks for public/js/live.js: pure logic on a synthetic track, then a smoke test against the real endpoints (pass --offline to skip it).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Live, parseTripId } from '../public/js/live.js';

assert.deepEqual(parseTripId('OCESN8501F1187_F:OUI:FR:Line::A'), { n: '8501', ty: 'TGV' });
assert.deepEqual(parseTripId('OCEBO893410F5733_F:TER:FR:Line::A'), { n: '893410', ty: 'TER' });
assert.equal(parseTripId('OCESN462651R1187_R:CTE:FR:Line::A'), null, 'coaches are skipped');

const ways = [Array.from({ length: 41 }, (_, i) => [i * 100, 0]).flat()]; // 4 km straight track, ends at (0,0) and (4000,0)
const L = new Live(ways);
L.inside.set('A', { name: 'A', e: 500, n: 0 }); L.inside.set('B', { name: 'B', e: 3500, n: 0 });
L.names.set('A', L.inside.get('A')); L.names.set('B', L.inside.get('B')); L.names.set('X', { name: 'Xville', e: -9000, n: 0 });
const st = [{ uic: 'X', arr: 800, dep: 900, delay: null }, { uic: 'A', arr: 1000, dep: 1060, delay: 120 }, { uic: 'B', arr: 1300, dep: 1300, delay: null }];
const trip = L.build({ k: 't', n: '1', ty: 'TER', st });
assert(trip, 'trip built'); assert.equal(trip.route.len, 3500, 'lead 500 m + A-B 3000 m'); assert.equal(trip.to, 'B');
L.trips = [trip];
const at = (now, k = 't') => L.active(now).find(x => x.k === k);
assert.equal(at(500), undefined, 'not started'); assert.equal(at(1400), undefined, 'finished');
assert(Math.abs(at(1030).s - 500) < 1e-6, 'dwelling at A');
assert(Math.abs(at(1180).s - 2000) < 1e-6, 'midpoint A-B (lead 500 + 1500)');
assert.equal(at(1030).delaySec, 120);
assert.deepEqual(L.board('A', 1000).map(r => [r.n, r.ty, r.to, r.delaySec]), [['1', 'TER', 'B', 120]], 'board at A');
assert.equal(L.board('B', 1000).length, 0, 'terminus has no departures'); assert.equal(L.board('A', 2000).length, 0, 'past departures dropped');
assert.equal(L.build({ k: 'u', n: '2', ty: 'TER', st: [{ uic: 'X', arr: 1, dep: 2, delay: null }] }), null, 'trip never inside the map');

if (!process.argv.includes('--offline')) {
  const real = new Live(JSON.parse(fs.readFileSync('public/data/rail.json', 'utf8')).ways);
  await real.refresh(); assert.equal(real.err, null, 'refresh: ' + real.err);
  assert(real.stations().length >= 15, 'stations ' + real.stations().length);
  assert(real.trips.length > 10, 'trips ' + real.trips.length);
  const now = Date.now() / 1000; console.log('live ok:', real.trips.length, 'trips,', real.active(now).length, 'running now,', real.stations().length, 'stations, feed age', Math.round(now - real.feedTime), 's');
  console.log(real.board('87611004', now, 3));
} else console.log('live logic ok');
