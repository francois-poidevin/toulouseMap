# Pixel Toulouse

An isometric pixel-art map of **Toulouse and its surrounding towns** (Blagnac, Colomiers, Tournefeuille, Cugnaux, Balma, L'Union, Ramonville, Labège, Saint-Orens...), inspired by [How Isometric Pixel City Was Made](https://www.yadongxie.com/blog/how-isometric-pixel-city-was-made) (Pixel Singapore / Pixel San Francisco).

Pan and zoom around a city of ~330k buildings with moving traffic, traffic lights, swaying trees, pigeons, sparkling water and a tilt-shift miniature blur.

## How it differs from the original
The original redraws Google 3D Tiles with an image model (GPU, Cesium token). This project has no such dependency: the whole map is **drawn procedurally in the browser from OpenStreetMap data** (extruded footprints, terracotta roofs, pink brick walls, shadows, trees), then posterized into a pixel look. It is a stylized 3D map, not AI-drawn art.

## Run it
```bash
npm start          # http://localhost:8080 (next free port if busy; PORT=3000 npm start)
```
No install step, no dependencies (Node >= 22). The built data is committed in `public/data`.

Controls: drag = pan, wheel / pinch = zoom, arrows and +/- = keyboard, place buttons and minimap = teleport.
The URL hash `#east_m,north_m,zoom` (meters from the Capitole) is shareable, e.g. `#0,0,2`.
Traffic and birds appear above zoom ~0.45 / 0.7; lights above ~1.1.

## 3D version
The round **3D** / **2D** button above the minimap switches views, keeping the position. `http://localhost:8080/?view=3d` renders the same OSM chunk data fully in 3D with three.js (loaded from the jsDelivr CDN, no install or build). Drag = pan, right-drag = rotate/tilt, wheel = zoom, arrows and +/-; the slider sets the time of day. Same controls as the 2D map: place buttons, Gares SNCF board, help panel, minimap. URL: `#east,north,distance,azimuth,polar` (`&t=21` after `?view=3d` sets the hour).
- Three levels of detail by camera distance: instanced blocks, extruded buildings with low-poly trees, then pitched roofs, roof details, street lamps and high-poly models.
- Procedural PBR textures, instanced assets, planar water reflections when close, bloom, light cones / sun shafts, colour grading.
- Moving cars, traffic lights, trains, metro, planes and birds reuse the 2D simulations. Live SNCF trains, roadworks, VeloToulouse stations and collection trucks use the same open APIs as the 2D map (click for details). Main-line tracks, and at night street, window and car lights, stay visible when zoomed far out. Not ported: IGN photo layer.

## Rebuild the data
```bash
curl -o data/haute_garonne.osm.pbf https://download.openstreetmap.fr/extracts/europe/france/midi_pyrenees/haute_garonne.osm.pbf
npm run extract    # pbf -> data/raw/all.json   (~10 s, own protobuf decoder)
npm run build      # -> public/data/c/*.json, manifest.json, overview.png
```
`build` always regenerates the manifest *and* the overview; do not run `scripts/build.mjs` alone.

## Deploy
Push to `main`; `.github/workflows/pages.yml` publishes `public/` to GitHub Pages. Enable once in Settings -> Pages -> Source: **GitHub Actions**. Paths are relative, so project sites work.

## Credits
Map data (c) [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via the OpenStreetMap France extract. Traffic and birds are simulated; this is a technical exploration, not a map to rely on.

See [`SPECS.md`](SPECS.md) for the technical design and [`AGENTS.md`](AGENTS.md) for contributor/agent guidance.

## IGN photo layer (toggle "Vue photo IGN")
The whole map can be shown as IGN aerial photos (BD ORTHO) lifted with LiDAR HD heights and re-projected through the site's own camera at 0.25 m/px. Tiles are a 512 px pyramid (4, 2, 1, 0.5, 0.25 px/m) in `public/data/iso/`; a foreground layer (`*_f.webp`) hides cars behind buildings/trees. The 2 x 2 km around the Capitole is 4 px/m (levels 0-1, `python3 tools/iso/build_iso.py all`); the rest of the map is 1 px/m (levels 2-4, then `python3 tools/iso/build_iso_wide.py all`, resumable, ~20 min). Rebuild centre first: (needs numpy, pillow, tifffile). To use AI redraws: generate images named like `tools/iso/out/shot_X_Y.png` (2048 px, same framing) in a folder, then `python3 tools/iso/build_iso.py tiles --src that_folder`. Photo data (c) IGN, Licence Ouverte.

## Buildings missing from OSM
`python3 tools/lidar_buildings.py` detects buildings absent from OSM (LiDAR HD height >= 3 m, minus vegetation, canopy texture and OSM footprints; needs `tools/iso/build_iso_wide.py fetch` first) and writes `data/lidar_buildings.json`; `npm run build` merges them (about 7,300 added, heights from LiDAR). `build.mjs` now only replaces `public/data/c` and `manifest.json`, so `public/data/iso` is preserved.

Bridge decks: after `npm run build`, run `python3 tools/bridge_heights.py` (stores each bridge's LiDAR deck height in the road's bridge field, and the metro viaduct deck heights) so cars on bridges stay visible and lifted in "Vue photo IGN".

Elevated metro (Line A viaducts, from OSM `railway=subway` + `bridge`/`layer>0`): drawn as deck + pillars with the buildings, plus 2-car trains (`public/js/metro.js`, chains in `public/data/metro.json`) that run along each elevated chain and vanish at its ends (tunnel portals). Underground parts are not drawn.

Trains (`public/js/rail.js`): spawned just outside the view on the main-line OSM railways (`public/data/rail.json`, `railway=rail` without `service`, no tunnels), following the smoothest path through junctions. Three kinds: 80s BB loco hauling Corail coaches, orange TGV Sud-Est (2 power cars + 8 cars), long freight (loco + 22-31 boxcars or container flats). Up to 4 at a time; a track is never shared by two trains (route reservation at spawn), and passenger trains slow down and stop 5 s at the OSM stations/halts on their route (freight does not stop).

## Live SNCF trains
Nothing is stored for this feature: the browser calls two open REST APIs. The SNCF GTFS-RT trip-updates feed (`proxy.transport.data.gouv.fr`, CORS open, no key) gives every trip's estimated stop times, polled every 2 minutes (paused while the tab is hidden; the last data stays if a call fails). The SNCF open-data API (`ressources.data.sncf.com`) gives the station list/positions and names of destinations (cached in `localStorage`). Routes are drawn on the OSM track of `public/data/rail.json`.
The **Gares SNCF** button lists the stations in the map; clicking one flies the camera there and shows the next departures (the feed covers roughly the next hour) with delays. Trains run on the track at their estimated position (interpolated between estimated stop times) with a label (`TER 870320`, `+N` when late), alongside the random trains. Data (c) SNCF, Open Data. Self-check: `node scripts/check-live.mjs` (`--offline` skips the network part).

## Weather
`public/js/weather.js` (both views): current conditions for Toulouse from [Open-Meteo](https://open-meteo.com) (CC BY 4.0, no key), requested at most every 5 minutes and not while the tab is hidden. A badge left of the minimap shows icon and temperature (WMO codes: clear, partly cloudy, cloudy, overcast, fog, drizzle, rain, snow, storm; day/night variants). A low-resolution WebGL2 overlay draws ray-marched clouds when zoomed out (cover and wind drift from the data), plus snow, fog, dimmed light and lightning (rain is not drawn, only shown by the badge). Clicking the badge hides or shows the overlay (remembered in `localStorage`). Preview a case with `?wx=storm` (or `clear`, `partly`, ...). Self-check: `node scripts/check-weather.mjs` (`--offline` skips the network part).

## City layers (open REST APIs, client side only)
`public/js/city.js` loads three CORS-open feeds straight from the browser (nothing stored, no proxy, no key):
- **Roadworks**: Toulouse Metropole ORION `chantiers-en-cours` (GeoJSON, fetched once at startup). Each work area gets cones, barriers, a sign with a blinking lamp, plus a digger swinging its turntable and workers moving inside the polygon, plus earth piles giving off diffuse procedural smoke (random shape and density). Click a work for its street, dates, company, traffic restrictions and description.
- **VeloToulouse**: Cyclocity GBFS `station_information.json` (once) and `station_status.json` (every 5 minutes, paused while the tab is hidden). A bike rack with a colour pin per station (green: > 3 bikes, orange: 1-3, red: none, grey: out of service); click for bikes (mechanical / electric), free docks and the report time.
- **Selective-collection trucks**: the `dechets-collecte-selective` schedule (streets and weekdays, week parity handled) for today in Paris time; up to 6 trucks near the view drive the collected streets at 15 km/h and stop at bins. Positions are simulated (no GPS feed exists). None on Sundays.
Self-check: `node scripts/check-city.mjs` (`--offline` skips the network part).
