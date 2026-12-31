// Self-check for scripts/elevate.mjs
import assert from 'node:assert';
import { decks, ramps, profile } from './elevate.mjs';

const rail = [{ p: [0, -50, 0, 50], br: 0, layer: 0 }];
const bridge = { p: [-10, 0, 10, 0], br: 1, layer: 1 }, road = [{ p: [-200, 0, -10, 0], br: 0, layer: 0 }, bridge];
assert.deepEqual(decks(road, rail), [bridge]);
assert.deepEqual(decks(rail, road), []);                                       // the rail stays on the ground
assert.deepEqual(decks([{ ...bridge, br: 0, layer: 0 }], rail), []);           // level crossing
const h = ramps(road, [bridge], 6, .06), [p, z] = profile(road[0].p, h, .06);
assert.equal(z.at(-1), 6); assert.equal(z[0], 0); assert.equal(p.length, z.length * 2);
assert.ok(z.every((v, i) => !i || v >= z[i - 1]) && z.length > 10);            // smooth ramp up to the deck
assert.equal(profile(rail[0].p, new Map(), .025)[1], null);
console.log('elevate ok');
