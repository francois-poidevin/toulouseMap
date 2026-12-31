# AGENTS.md

Guidance for AI agents and contributors working on Pixel Toulouse. Read `README.md` (usage) and `SPECS.md` (design) first.

## Layout
- `scripts/` Node data pipeline (`extract` -> `build` -> `overview`); `common.mjs` holds the projection, extent, places.
- `public/` the whole website (static, no bundler). `public/js/`: `proj.js` camera math, `chunks.js` data prep + pixel rendering, `traffic.js` vehicles/lights, `main.js` camera, input, streaming, draw loop.
- `public/data/` **generated and committed** (deployed as-is). `data/` (pbf, raw) is git-ignored.
- `public/index.html` holds both viewers as `<template>`s; `?view=3d` selects 3D, `#viewBtn` (above the minimap) switches. 3D code is `public/js/v3d/` (three.js via CDN import map), skin `public/v3d.css`. It reuses `public/data`, `style.css` and the modules in `public/js/` (`traffic`, `rail`, `metro`, `planes`, `live`, `city`, `weather`, `prepChunk`); changing those affects both. Verify at `/?view=3d&t=15#0,0,500` and `/?view=3d&t=22#0,0,170`.
- `server.mjs` tiny static server. `.github/workflows/pages.yml` Pages deploy.

## Rules
- No runtime dependencies, no build step; plain ES modules, Node >= 22. Keep it that way unless asked.
- After changing anything that affects data (`scripts/*`, chunk format, palettes exported from `chunks.js`), run `npm run build` (never `build.mjs` alone: it drops the overview from the manifest). Commit the regenerated `public/data`.
- `overview.mjs` imports palettes from `public/js/chunks.js`; keep that module importable in Node (no DOM access at top level).
- Keep asset URLs relative (Pages project sites).
- Chunk canvases must stay aligned to the global integer pixel grid (`chunkGeom`); do not add per-chunk offsets.
- Draw order and the building/tree erase pass are load-bearing for occlusion; read `SPECS.md` before changing.
- Write `-webkit-backdrop-filter` and `backdrop-filter` as separate declarations.

## Testing
No test suite. Verify visually: `npm start`, then screenshot with headless Chrome at e.g. `#0,0,0.1` (overview), `#0,0,0.25`, `#600,150,3` (traffic, trees, lights), and check for console errors. Allow ~10-15 s for chunks to render.

## Gotchas
- 8080 may be taken; the server falls back to the next port.
- Overpass API is unreliable for this volume; use the pbf extract.
- Large builds need `--max-old-space-size` (set in npm scripts).
