# TODO

Open items after the live SNCF trains and the city layers (road works, VeloToulouse, collection trucks). Status as of 2026-12-18.

## To verify (implemented, not tested)
- [ ] Click/tap on a **collection truck** (label code exists, only works and bike racks were clicked in tests).
- [ ] **Touch input** and small screens: tap detection (pointer moved < 6 px, < 600 ms), label placement near screen edges, station panel height.
- [ ] Behaviour in "Vue photo IGN" mode: depth/occlusion of works, trucks and bike racks over the photo layer.
- [ ] Performance on a real GPU / low-end phone (only measured in software-rendered headless Chrome: 37 fps at zoom 0.46 with 753 work sites).
- [ ] ISO-week parity for "semaine paire / impaire" collection rows (assumed ISO week number, not confirmed with the metropole).
- [ ] The Cyclocity API echoes any `Origin`: if it ever restricts CORS, bikes need a proxy.

## Known limits
- Trains: the board only covers what the GTFS-RT feed announces (about the next hour); track data has gaps at tunnels (trains jump straight across); positions are interpolated from estimated stop times.
- Trucks: positions are simulated (no public GPS feed); the schedule has no hours, so trucks run all day; recycling (selective collection) only, no general or green waste.
- Road works: only active works from ORION, polygons drawn as furniture, no dates filtering beyond what the feed returns; assets are not clipped to the road surface.
- Bike racks and pins are drawn over buildings and trees (not occluded) so they stay clickable.
- Random planes, metro and trains are still simulated (see "Planes" below).

## Planes and airport (not started)
Feasibility checked on 2026-12-17, details in the conversation notes:
- [ ] Real aircraft positions: ADS-B feeds (adsb.fi, adsb.lol, OpenSky) have **no usable CORS** from a static site, so a small proxy is needed (Cloudflare Worker, free plan: 100,000 requests/day; cache upstream 10 s with `cf.cacheTtl`).
- [ ] Draw real planes with a label (callsign, type, altitude) using the existing plane renderer (`planes.js` already draws at any position/altitude/heading); keep the random planes as a fallback when the feed is empty.
- [ ] Airport board (departures/arrivals): only source found is the airport's own endpoint `https://www.toulouse.aeroport.fr/ajax/flights-informations?informationsType=departures|arrivals&langcode=fr&date=YYYY-MM-DD` (JSON encoded twice, no CORS, undocumented). Needs the same proxy and a check of the airport's terms of use before publishing.
- [ ] Optional route enrichment (origin/destination, flight number): Flightradar24 `data-cloud.flightradar24.com/zones/fcgi/feed.js` (the old `data-live` host is dead, see `francois-poidevin/flighttracker`). Unofficial, CORS restricted to flightradar24.com, terms of use to check.
- [ ] Match planes to board rows by flight number (`AF 7419` on the board, `AFR7419` as callsign).

## Other layers found, not implemented
- [ ] **Tisséo** real-time vehicles: the real-time API is documented as a PDF only (`api-temps-reel-tisseo` dataset); check whether a key is needed. GTFS static is open.
- [ ] **Events**: `agenda-des-manifestations-culturelles-so-toulouse` (214 events, last modified 2025-12-31, may be stale) and marathon routes.
- [ ] **River level**: Hub'Eau hydrometry (`hubeau.eaufrance.fr`, CORS open); station code for the Garonne at Toulouse still to identify. Vigicrues endpoint to find.
- [ ] Traffic counts (`comptages_tout_mode`), noise maps, low-emission zone, fountains, drop-off points, recycling centres.
- [ ] Not available anywhere found: police/gendarmerie positions, fire brigade interventions, water pipe network or leaks, real trash-truck GPS.

## Housekeeping
- [ ] Add a scheduled check (CI) that runs `node scripts/check-live.mjs`, `node scripts/check-city.mjs` and `node scripts/check-weather.mjs` against the real endpoints to detect upstream changes early.
- [ ] Confirm reuse terms for the data shown on a public site: SNCF open data, Toulouse Metropole (licence on each dataset), Cyclocity GBFS.
- [ ] `public/js/main.js` has grown large (input, live trains UI, city layers wiring): consider splitting the UI panels into their own module.

## New features (not started)
- [x] **Street lamps light the ground** (3D): done with a light map around the view (`drawLampMap`, `lampLit` in `js/v3d/world.js`). Ground only, within about 1 km of the view centre.
- [x] **Trains pass under road bridges** (3D): done in `scripts/elevate.mjs` (decks and ramps at road x rail crossings).
- [ ] Crossing follow-up: tunnel portals, road-over-road bridge heights, tune deck heights with IGN BD TOPO altitudes, train pitch on ramps.
- [ ] **Keep rail tracks visible at far zoom**: 3D skips them at level of detail 0 (`js/v3d/world.js`); in 2D the overview image draws them too thin to read (`scripts/overview.mjs`, then `npm run build`).
- [x] **Live weather** (2D and 3D): done in `js/weather.js` (Open-Meteo, 5 min polling, badge toggles the overlay; rain is deliberately not drawn). Self-check: `node scripts/check-weather.mjs`.
- [ ] Weather follow-up: view snow, fog, night and mobile layout; measure frame rate on a real GPU.
