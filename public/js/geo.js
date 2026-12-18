// Local metric frame shared with scripts/common.mjs: e = east, n = north (metres) from the Capitole.
const LAT0 = 43.6045, LON0 = 1.444, MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MY = 110950;
export const proj = (lat, lon) => [Math.round((lon - LON0) * MX * 10) / 10, Math.round((lat - LAT0) * MY * 10) / 10];
