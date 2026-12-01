# Technical specs

## Pipeline
1. **extract** (`scripts/extract.mjs`): dependency-free `.osm.pbf` decoder, two passes (relations first to find multipolygon member ways, then nodes+ways). Keeps buildings, highways, rail/tram, rivers/canals, land-cover polygons (water, forest, green, farm, sport, industrial, residential), `natural=tree`. Output `data/raw/all.json` in local meters.
2. **build** (`scripts/build.mjs`): splits into 500 m chunks `public/data/c/{cx}_{cy}.json`; writes `manifest.json` (extent, chunk list, places, 250 m minimap grid).
3. **overview** (`scripts/overview.mjs`): software-rasterizes the whole city at 0.15 px/m to `overview.png` and adds `ov` to the manifest.
4. **client** (`public/js`): loads visible chunks lazily, renders them to canvases, animates on top.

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
