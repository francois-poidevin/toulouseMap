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
