# Technical specs

## Pipeline
1. **extract** (`scripts/extract.mjs`): dependency-free `.osm.pbf` decoder, two passes (relations first to find multipolygon member ways, then nodes+ways). Keeps buildings, highways, rail/tram, rivers/canals, land-cover polygons (water, forest, green, farm, sport, industrial, residential), `natural=tree`. Output `data/raw/all.json` in local meters.
2. **build** (`scripts/build.mjs`): splits into 500 m chunks `public/data/c/{cx}_{cy}.json`; writes `manifest.json` (extent, chunk list, places, 250 m minimap grid).
3. **overview** (`scripts/overview.mjs`): software-rasterizes the whole city at 0.15 px/m to `overview.png` and adds `ov` to the manifest.
4. **client** (`public/js`): loads visible chunks lazily, renders them to canvases, animates on top.

## Live SNCF trains (`gtfsrt.js`, `railnet.js`, `live.js`, `rail.js`, `main.js`)
No build step or stored timetable. `live.js` polls the SNCF GTFS-RT trip updates every 120 s (hand-written protobuf reader, `gtfsrt.js`), keeps trips with a stop in a map station (the 16 stations come from the open-data `gares-de-voyageurs` bbox query; other station names/positions from `liste-des-gares`, cached in localStorage), and decodes type/number from the trip id (`OCESN8501F1187_F:OUI:...`; coaches skipped). Each stop has estimated absolute times (arrival, departure). `railnet.js` joins the `rail.json` ways into a vertex graph (way ends < 12 m apart, plus the closest tips of separate pieces < 130 m: tunnels), snaps stations (<= 150 m) and runs Dijkstra between consecutive stops. A trip coming from / going to outside the map is extended along the track to the way end near the map edge (`exits`) closest to the outside stop (25 m/s). Anchors `[route distance, epoch s]` (two per stop) are interpolated every frame (`Live.active`), so trains move smoothly between polls; delays shown are the feed's per-stop delay (ignored above 6 h). `rail.js` draws the consist centred on the distance (TGV/OUIGO 10 cars, TER loco+3, IC loco+6), labels are drawn last in `main.js`. Random trains do not spawn near a live train and vanish within 80 m of one.

## City layers (`city.js`, `geo.js`)
Three REST feeds with open CORS, no storage: Toulouse Metropole `chantiers-en-cours` GeoJSON (once), Cyclocity GBFS station information (once) and status (every 5 min), and `dechets-collecte-selective` filtered by today's weekday (`infobulle_pdi like "Jeudi%"`, then ISO-week parity for "semaine paire/impaire"). Works: per feature (Polygon, LineString or MultiLineString) cones every ~perimeter/10 m (7-30 m, max 14), every 4th a barrier across the edge, a sign with a blinking lamp, earth piles (1-3 by area) emitting procedural noise smoke that stays near the pile, diggers (area > 150 m2, 2 above 1500 m2) whose heading swings and workers that bob, placed by rejection sampling inside the polygon; random generator seeded by the work number so the furniture is stable. Trucks: street segments joined by endpoint (12 m grid), a truck follows a segment on its right-hand lane (1.8 m) at up to 4.2 m/s, stops 3-6 s every 14-44 m (bins), continues on a connected segment at the end, and is dropped when out of view (max 6). Sprites (`traffic.js`): cone, barrier, sign, excavator, worker, bikerack (colour = availability), trashtruck. Works and trucks are drawn with the traffic layer (buildings and trees occlude them); bike racks and their pins are drawn after the buildings so they stay visible and clickable. Click/tap (pointer moved < 6 px) selects the nearest asset within 18 px and draws its label last; Escape clears it.

## Weather (`weather.js`)
One fullscreen-triangle fragment shader, raw WebGL2 on its own canvas above the map canvas, rendered at 1/3 resolution and at most 30 fps, hidden when there is nothing to draw. Each view supplies the pixel rays (parallel for 2D, perspective for 3D), so clouds are world-anchored in a 900-1900 m slab. Noise: 64^3 RG tileable texture built on the CPU at first use (r Perlin-Worley shapes, g Worley detail); 24 view steps, 4 light steps, Beer-Lambert + dual-lobe Henyey-Greenstein. Technique after FarazzShaikh/three-volumetric-clouds (own code, no dependency). Cloud opacity fades in below 2D zoom 0.6 / above 3D distance 1.5 km.

## Over/under crossings (`scripts/elevate.mjs`, 3D only)
`build.mjs` finds OSM bridge ways that cross the other network with a higher `layer` (road over rail: deck 6 m, ramps 6 %; rail or tram over road: deck 5 m, ramps 2.5 %), spreads the height along the connected ways and adds points every 10 m. Stored as an optional 5th element of road records, 4th of rail lines (`[0, width, pts, z]`), and `up` in `rail.json` (train heights). The 2D views ignore it. Heights are estimates (flat ground, no terrain); tunnels stay dropped, without portals. Road-over-road bridges stay at 0.6 m. Self-check: `node scripts/check-elevate.mjs`.

## Coordinates & camera (`proj.js`, `scripts/common.mjs`)
- World: `e` east, `n` north, meters from origin (43.6045 N, 1.444 E, Capitole). Extent lat 43.52-43.68, lon 1.30-1.58.
- Camera: orthographic, rotation 15 deg, tilt 45 deg: `X = e*cos - n*sin`, `Y = -(n*cos + e*sin)*0.7071 - z*0.7071`. Depth (painter order, far first) = `n*cos + e*sin`.
- Sun from WSW; faces visible when `normal . (sin, cos) < 0`.

## Data format (per chunk)
`b` buildings `[height, type 0-7, variant 0-7, flat pts]`; `r` roads `[class 0-8, oneway, bridge, pts]` (split at junction nodes); `g` ground `[kind 0-6, rings]` (clipped to chunk+15 m, even-odd); `l` lines `[0 rail|1 water, width, pts]`; `t` trees `[e,n,...]`. Coordinates rounded to 0.1 m. Roads/ground are duplicated into every chunk they touch; buildings belong to the chunk of their centroid.

## Rendering (`chunks.js`)
- Three LODs: 0.25 / 0.8 / 2 px per meter, picked from zoom; per chunk a **ground**, **buildings** and **trees** canvas, pixel-aligned to a global integer grid so neighbours match. Output is posterized (14-step channels, alpha threshold).
- Draw order on screen: overview image -> ground -> water glints -> cars -> buildings -> trees (per chunk, far to near) -> birds. Cars are therefore occluded by buildings and trees for free.
- Trees layer: nearer buildings erase farther trees (`destination-out`). Sway = horizontal bands of the tree canvas shifted by a travelling sine gust.
- Memory: LRU eviction above ~70 M canvas pixels; max ~10 ms render budget per frame (at least one chunk).
- Below zoom 0.2 only `overview.png` is drawn.

## Simulation (`traffic.js`, `main.js`)
- Directed edges from road ways (classes <= 6), graph keyed by endpoint coordinates. Right-hand traffic, 1.8 m lane offset on two-way roads.
- Car-following: IDM (a=1.4, b=2.2, s0=2.2, T=1.3); turn slow-down; spawn/despawn around the viewport; cap ~450.
- Junctions (3+ neighbours): signals where >= 2 major roads (class <= 4) cross, two phases (axis grouping), 70 s cycle = 31 green / 3 yellow / 1 all-red per phase; otherwise one-car-at-a-time junction box. Deadlock breaker: holder blocked > 12 s or any car stopped > 50 s is removed.
- Vehicles are tiny box models pre-rendered to 32-heading sprites. Birds: flocks circling parks (>= 40 m). Water: random glint pixels.

## UI
Canvas 2D full-screen, DPR <= 2, CSS `backdrop-filter` blur masks (top/bottom) for tilt-shift (prefixed and unprefixed written separately), minimap from manifest grid, URL hash state.

## Known limitations / ideas
Heights guessed when untagged; no foreground masks for bridges; cars don't yield at unsignalled crossings beyond the box rule; no building relations (complex buildings); no tile pyramid (client renders per chunk); overview is a software raster without shadows/trees; no tests.
