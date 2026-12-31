// Self-check for public/js/weather.js. `--offline` skips the live Open-Meteo call.
import assert from 'node:assert';
import { KINDS, classify, icon } from '../public/js/weather.js';

const cases = { 0: 'clear', 1: 'partly', 2: 'cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'drizzle', 57: 'drizzle', 61: 'rain', 67: 'rain', 71: 'snow', 77: 'snow', 80: 'rain', 82: 'rain', 85: 'snow', 86: 'snow', 95: 'storm', 99: 'storm' };
for (const [code, kind] of Object.entries(cases)) assert.equal(classify(+code), kind, `code ${code}`);
for (const kind of Object.keys(KINDS)) for (const day of [true, false]) assert.ok(!icon(kind, day).includes('undefined'), kind);
if (!process.argv.includes('--offline')) {
  const c = (await (await fetch('https://api.open-meteo.com/v1/forecast?latitude=43.6045&longitude=1.444&current=temperature_2m,weather_code')).json()).current;
  assert.ok(Number.isFinite(c.temperature_2m) && KINDS[classify(c.weather_code)]);
  console.log('live:', classify(c.weather_code), c.temperature_2m, '°C');
}
console.log('weather ok');
