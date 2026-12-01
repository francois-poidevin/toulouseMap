// Shared projection / extent. Local metric frame: e = east, n = north (meters) from the Capitole.
export const LAT0 = 43.6045, LON0 = 1.444;
export const MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MY = 110950;
export const BOUNDS = { s: 43.52, n: 43.68, w: 1.30, e: 1.58 };
export const CHUNK = 500;
export const proj = (lat, lon) => [Math.round((lon - LON0) * MX * 10) / 10, Math.round((lat - LAT0) * MY * 10) / 10];
export const PLACES = [
  ['Toulouse', 43.6045, 1.444], ['Blagnac', 43.6365, 1.39], ['Colomiers', 43.611, 1.337],
  ['Tournefeuille', 43.586, 1.342], ['Cugnaux', 43.5375, 1.344], ['Balma', 43.611, 1.499],
  ["L'Union", 43.654, 1.48], ['Ramonville', 43.548, 1.476], ['Labège', 43.545, 1.51],
  ['Saint-Orens', 43.55, 1.534], ['Aucamville', 43.66, 1.43], ['Aéroport Blagnac', 43.629, 1.364],
  ['Airbus Saint-Martin', 43.6, 1.38], ['Stadium', 43.5833, 1.434], ['Basilique St-Sernin', 43.6082, 1.4419],
  ['Pont Neuf', 43.5977, 1.4372], ['Canal du Midi', 43.6095, 1.4575], ['Cité de l\'Espace', 43.5866, 1.4936],
].map(([name, lat, lon]) => { const [e, n] = proj(lat, lon); return { name, e, n }; });
