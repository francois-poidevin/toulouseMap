import { C, S, K, fromIso, toIso, depth, mulberry32 } from './proj.js';
import { LODS, CH, chunkGeom, prepChunk, renderLod } from './chunks.js';
import { Traffic } from './traffic.js';
import { Metro } from './metro.js';
import { Rails } from './rail.js';
import { Live } from './live.js';
import { City, BIKE_POLL_MS } from './city.js';
import { Planes } from './planes.js';
import { createSky, isoRays, wx } from './weather.js';

const cv = document.getElementById('map'), ctx = cv.getContext('2d'), mini = document.getElementById('mini'), mctx = mini.getContext('2d'), status = document.getElementById('status');
let W = 0, H = 0, DPR = Math.min(2, window.devicePixelRatio || 1);
const cam = { x: 0, y: 0, z: 0.9 }, tgt = { x: 0, y: 0, z: 0.9, on: false };
const man = await (await fetch('data/manifest.json')).json();
let rails = null; const railJson = fetch('data/rail.json').then(r => r.json()); railJson.then(j => { rails = new Rails(j); }).catch(() => {});
const planes = new Planes();
const sky = createSky(cv);
const city = new City(); // roadworks (once), VeloToulouse (every 5 min), selective-collection trucks: open REST APIs, client side only
city.loadWorks(); city.loadBikes(); city.loadTrash();
setInterval(() => { if (!document.hidden) city.loadBikes(); }, BIKE_POLL_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() / 1000 - city.bikeAt > BIKE_POLL_MS / 1000) city.loadBikes(); });
// live SNCF trains (GTFS-RT, REST only) and the stations board
let live = null, selStation = null; const POLL_MS = 120000; // live SNCF feed polled every 2 minutes
const metro = new Metro(await fetch('data/metro.json').then(r => r.ok ? r.json() : []).catch(() => []));
const have = new Set(man.chunks), chunks = new Map(), traffic = new Traffic();
const ZMIN = 0.05, ZMAX = 10, ZOV = 0.2; // below ZOV only the prebuilt overview image is drawn
const ov = new Image(); if (man.ov) ov.src = 'data/overview.png';
// IGN photo layer (BD ORTHO + LiDAR HD re-projected with this camera): 512 px tile pyramid, 4 px/m at level 0, halving per level
const iso = await fetch('data/iso/manifest.json').then(r => r.ok ? r.json() : null).catch(() => null);
const isoSet = iso && { base: iso.base.map(a => new Set(a)), fg: iso.fg.map(a => new Set(a)) }, isoImgs = new Map();
let isoOn = !!iso && (new URLSearchParams(location.search).get('iso') ?? localStorage.getItem('iso')) === '1';
const isoTgl = document.getElementById('isoTgl');
if (iso) { isoTgl.checked = isoOn; isoTgl.onchange = () => { isoOn = isoTgl.checked; localStorage.setItem('iso', isoOn ? '1' : '0'); }; document.getElementById('isoSw').hidden = false; }

// ---------------------------------------------------------------- state from URL hash
function setCamWorld(e, n, z) { const [x, y] = toIso(e, n, 0); cam.x = x; cam.y = y; cam.z = z; }
{ const m = location.hash.match(/^#(-?[\d.]+),(-?[\d.]+),([\d.]+)/); m ? setCamWorld(+m[1], +m[2], Math.min(ZMAX, Math.max(ZMIN, +m[3]))) : setCamWorld(0, 0, 0.9); }
let hashT = 0;
const saveHash = () => { clearTimeout(hashT); hashT = setTimeout(() => { const [e, n] = fromIso(cam.x, cam.y); history.replaceState(null, '', `#${Math.round(e)},${Math.round(n)},${cam.z.toFixed(3)}`); }, 300); };

function resize() { W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
addEventListener('resize', resize); resize();
const toScreen = (e, n, z = 0) => [((e * C - n * S) - cam.x) * cam.z + W / 2, ((-(n * C + e * S) * K - z * K) - cam.y) * cam.z + H / 2];

// ---------------------------------------------------------------- places + minimap
const placesEl = document.getElementById('places');
for (const p of man.places) { const b = document.createElement('button'); b.textContent = p.name; b.onclick = () => flyTo(p.e, p.n, p.name === 'Toulouse' ? .9 : 1.1); placesEl.append(b); }
const stBtn = document.getElementById('stBtn'), stPanel = document.getElementById('stPanel'), stList = document.getElementById('stList'), boardEl = document.getElementById('board');
function syncStations() { // the station list comes from the SNCF open-data API: fill it as soon as it is available
  const sts = live.stations(); stBtn.hidden = !sts.length;
  if (!stList.children.length) for (const st of sts) { const b = document.createElement('button'); b.textContent = st.name; b.dataset.idx = st.idx; b.onclick = () => { selStation = st; flyTo(st.e, st.n, 1.4); renderBoard(); }; stList.append(b); }
}
function renderBoard() {
  for (const b of stList.children) b.classList.toggle('sel', !!selStation && b.dataset.idx === selStation.idx);
  if (stPanel.hidden || !selStation) { boardEl.replaceChildren(); return; }
  const rows = live.board(selStation.idx), h = document.createElement('h2'), info = document.createElement('p'); h.textContent = selStation.name; boardEl.replaceChildren(h);
  info.className = 'info'; info.textContent = live.stamp() ? `temps réel SNCF · mis à jour ${live.stamp()}${live.err ? ' (service indisponible)' : ''}` : 'chargement…'; boardEl.append(info);
  if (!rows.length) { const p = document.createElement('p'); p.textContent = 'Aucun départ annoncé pour le moment'; boardEl.append(p); return; }
  for (const r of rows) {
    const d = document.createElement('div'), late = Math.round(r.delaySec / 60);
    d.textContent = `${r.time}  ${r.ty} ${r.n} → ${r.to}`;
    if (late > 0) { const l = document.createElement('b'); l.textContent = ` +${late} min`; d.append(l); }
    boardEl.append(d);
  }
}
const helpOv = document.getElementById('helpOv');
document.getElementById('helpBtn').onclick = () => { helpOv.hidden = false; };
document.getElementById('helpX').onclick = () => { helpOv.hidden = true; };
helpOv.onclick = e => { if (e.target === helpOv) helpOv.hidden = true; };
addEventListener('keydown', e => { if (e.key === 'Escape') { helpOv.hidden = true; stPanel.hidden = true; city.select(null); } });
async function pollLive() { await live.refresh(); syncStations(); renderBoard(); }
railJson.then(j => {
  live = new Live(j.ways); pollLive(); stBtn.onclick = () => { stPanel.hidden = !stPanel.hidden; renderBoard(); };
  setInterval(() => { if (!document.hidden) pollLive(); }, POLL_MS); setInterval(renderBoard, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() / 1000 - live.updated > POLL_MS / 1000) pollLive(); });
}).catch(e => console.warn('live trains', e));
function drawLabels(sched, toS) {
  ctx.font = '11px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  const pill = (sx, sy, text, bg) => { const w = ctx.measureText(text).width + 10; if (sx < -w || sx > W + w || sy < -20 || sy > H + 20) return; ctx.fillStyle = bg; ctx.fillRect(Math.round(sx - w / 2), Math.round(sy - 8), w, 16); ctx.fillStyle = '#fff'; ctx.fillText(text, Math.round(sx), Math.round(sy)); };
  if (cam.z > .45 && rails) for (const x of sched) {
    if (x.s < 0 || x.s > x.route.len) continue;
    const [e, n] = rails.schedPos(x), [sx, sy] = toS(e, n, 6), late = Math.round(x.delaySec / 60);
    ctx.fillStyle = '#fffc'; ctx.fillRect(Math.round(sx), Math.round(sy - 26), 1, 24);
    pill(sx, sy - 34, `${x.ty} ${x.n}${late > 0 ? ' +' + late : ''}`, late >= 5 ? '#b8431fe6' : '#20263ae6');
  }
  if (selStation && !stPanel.hidden) { const [sx, sy] = toS(selStation.e, selStation.n, 0); ctx.fillStyle = '#ffd6c0'; ctx.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 5, 5); pill(sx, sy - 14, selStation.name, '#c4553aee'); }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}
function flyTo(e, n, z) { const [x, y] = toIso(e, n, 0); Object.assign(tgt, { x, y, z, on: true }); }
const mw = mini.width, mh = Math.round(mw * (man.y1 - man.y0) / (man.x1 - man.x0)); mini.height = mh;
const miniBase = document.createElement('canvas'); miniBase.width = man.mini.w; miniBase.height = man.mini.h;
{
  const c = miniBase.getContext('2d'), im = c.createImageData(man.mini.w, man.mini.h), d = Uint8Array.from(atob(man.mini.d), ch => ch.charCodeAt(0));
  const COL = [[201, 192, 168], [120, 168, 90], [96, 150, 180], [200, 150, 120], [170, 90, 70]];
  for (let y = 0; y < man.mini.h; y++) for (let x = 0; x < man.mini.w; x++) { const col = COL[d[y * man.mini.w + x]], o = ((man.mini.h - 1 - y) * man.mini.w + x) * 4; im.data.set([...col, 255], o); }
  c.putImageData(im, 0, 0);
}
const toMini = (e, n) => [(e - man.x0) / (man.x1 - man.x0) * mw, (1 - (n - man.y0) / (man.y1 - man.y0)) * mh];
function drawMini() {
  mctx.imageSmoothingEnabled = false; mctx.drawImage(miniBase, 0, 0, mw, mh);
  mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5; mctx.beginPath();
  [[0, 0], [W, 0], [W, H], [0, H]].forEach(([px, py], i) => { const [e, n] = fromIso(cam.x + (px - W / 2) / cam.z, cam.y + (py - H / 2) / cam.z); const [mx, my] = toMini(e, n); i ? mctx.lineTo(mx, my) : mctx.moveTo(mx, my); });
  mctx.closePath(); mctx.stroke();
  mctx.fillStyle = '#fff'; for (const p of man.places.slice(0, 11)) { const [mx, my] = toMini(p.e, p.n); mctx.fillRect(mx - 1, my - 1, 2, 2); }
}
mini.addEventListener('pointerdown', ev => { const r = mini.getBoundingClientRect(); const e = man.x0 + (ev.clientX - r.left) / r.width * (man.x1 - man.x0), n = man.y0 + (1 - (ev.clientY - r.top) / r.height) * (man.y1 - man.y0); flyTo(e, n, Math.max(cam.z, .5)); ev.stopPropagation(); });

// ---------------------------------------------------------------- input
const ptrs = new Map(); let vel = [0, 0], pinch = 0, tap = null;
const zoomAt = (px, py, f) => { const nz = Math.min(ZMAX, Math.max(ZMIN, cam.z * f)); const ix = cam.x + (px - W / 2) / cam.z, iy = cam.y + (py - H / 2) / cam.z; cam.z = nz; cam.x = ix - (px - W / 2) / nz; cam.y = iy - (py - H / 2) / nz; tgt.on = false; saveHash(); };
cv.addEventListener('pointerdown', e => { tap = ptrs.size ? null : { x: e.clientX, y: e.clientY, at: performance.now() }; cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); tgt.on = false; vel = [0, 0]; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
cv.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) tap = null;
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
  if (ptrs.size === 1) { cam.x -= dx / cam.z; cam.y -= dy / cam.z; vel = [dx / cam.z, dy / cam.z]; saveHash(); }
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; }
});
const up = e => { ptrs.delete(e.pointerId); pinch = 0; if (tap && e.type === 'pointerup' && performance.now() - tap.at < 600) city.select(city.hit(tap.x, tap.y, toScreen, W, H, performance.now() / 1000)); tap = null; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016))); }, { passive: false });
addEventListener('keydown', e => {
  const st = 80 / cam.z; tgt.on = false;
  if (e.key === 'ArrowLeft') cam.x -= st; else if (e.key === 'ArrowRight') cam.x += st; else if (e.key === 'ArrowUp') cam.y -= st; else if (e.key === 'ArrowDown') cam.y += st;
  else if (e.key === '+' || e.key === '=') zoomAt(W / 2, H / 2, 1.25); else if (e.key === '-') zoomAt(W / 2, H / 2, .8); saveHash();
});

// ---------------------------------------------------------------- chunk streaming
const loadQ = []; let loading = 0;
function pumpLoads() {
  while (loading < 8 && loadQ.length) {
    const ch = loadQ.shift(); loading++;
    fetch(`data/c/${ch.key}.json`).then(r => r.json()).then(j => { ch.data = j; prepChunk(ch); traffic.addChunk(ch); city.addRoads(j.r); ch.ready = true; }).catch(() => { ch.failed = true; }).finally(() => { loading--; pumpLoads(); });
  }
}
function getChunk(cx, cy) {
  const key = cx + '_' + cy; let ch = chunks.get(key);
  if (!ch && have.has(key)) { ch = { key, cx, cy, geom: chunkGeom(cx, cy, 1), lods: [], ready: false, queued: false }; chunks.set(key, ch); }
  return ch;
}
const MEM = 70e6; let totalPx = 0;

// ---------------------------------------------------------------- birds + vehicles overlay
const flocks = new Map();
function updateFlocks(vis, t) {
  if (cam.z < .7) { flocks.clear(); return; }
  for (const ch of vis) if (ch.ready) ch.parks.forEach((p, i) => {
    const k = ch.key + ':' + i; if (flocks.has(k)) return;
    const r = mulberry32(ch.cx * 977 + ch.cy * 131 + i), rad = 22 + r() * 36;
    flocks.set(k, { e: p[0], n: p[1], rad, ph: r() * 6.28, sp: (5 + r() * 3) / rad, n_: 6 + (r() * 9 | 0), alt: 13 + r() * 12, dir: r() < .5 ? 1 : -1, seed: r() * 100 });
  });
}
function drawFlocks(toS, t) {
  ctx.lineCap = 'round';
  for (const f of flocks.values()) {
    for (let j = 0; j < f.n_; j++) {
      const a = f.ph + f.dir * t * f.sp + j * .23, rr = f.rad * (1 + .12 * Math.sin(j * 7 + f.seed)), e = f.e + Math.cos(a) * rr, n = f.n + Math.sin(a) * rr * .8;
      const hd = a + f.dir * Math.PI / 2, [gx, gy] = toS(e, n, 0), [bx, by] = toS(e, n, f.alt + Math.sin(j) * 2);
      if (bx < -20 || bx > W + 20 || by < -40 || by > H + 20) continue;
      ctx.fillStyle = 'rgba(20,30,50,.22)'; ctx.fillRect(gx - cam.z, gy - cam.z * .5, cam.z * 1.6, cam.z * .8);
      const wx = -Math.sin(hd) * 1.3, wy = Math.cos(hd) * 1.3, [w1x, w1y] = toS(e + wx, n + wy, f.alt), [w2x, w2y] = toS(e - wx, n - wy, f.alt), fl = Math.sin(t * 16 + j * 2) * cam.z * 1.1;
      ctx.strokeStyle = '#f4f4f0'; ctx.lineWidth = Math.max(1, cam.z * .55); ctx.beginPath(); ctx.moveTo(w1x, w1y - fl); ctx.lineTo(bx, by); ctx.lineTo(w2x, w2y - fl); ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- IGN layer drawing
function isoImg(L, k, fg, frame) {
  const key = `${L}/${k}${fg ? '_f' : ''}`; let o = isoImgs.get(key);
  if (!o) { o = { img: new Image(), used: 0 }; o.img.src = `data/iso/${key}.webp`; isoImgs.set(key, o); }
  o.used = frame; return o.img.complete && o.img.naturalWidth ? o.img : null;
}
function drawIso(fg, frame) {
  const zd = cam.z * DPR; let L = 0; for (let i = iso.levels - 1; i > 0; i--) if (iso.s0 / 2 ** i >= zd * .75) { L = i; break; } // coarsest level that is still sharp enough
  const s = iso.s0 / 2 ** L, tm = iso.tile / s, set = (fg ? isoSet.fg : isoSet.base)[L], px = v => Math.round(v * DPR) / DPR;
  ctx.imageSmoothingEnabled = zd < s * .55;
  for (let ty = Math.floor((cam.y - H / 2 / cam.z) / tm); ty <= Math.floor((cam.y + H / 2 / cam.z) / tm); ty++) for (let tx = Math.floor((cam.x - W / 2 / cam.z) / tm); tx <= Math.floor((cam.x + W / 2 / cam.z) / tm); tx++) {
    const key = tx + '_' + ty, have = set.has(key); // tiles missing at this level (wide area is 1 px/m only) fall back to a coarser ancestor
    if (!have && fg && isoSet.base[L].has(key)) continue;
    const x0 = px((tx * tm - cam.x) * cam.z + W / 2), y0 = px((ty * tm - cam.y) * cam.z + H / 2), x1 = px(((tx + 1) * tm - cam.x) * cam.z + W / 2), y1 = px(((ty + 1) * tm - cam.y) * cam.z + H / 2);
    const img = have && isoImg(L, key, fg, frame);
    if (img) { ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0); continue; }
    for (let l = L + 1; l < iso.levels; l++) { // not loaded yet: show a coarser ancestor
      const d = l - L, k = (tx >> d) + '_' + (ty >> d); if (!(fg ? isoSet.fg : isoSet.base)[l].has(k)) continue;
      const p = isoImg(l, k, fg, frame); if (!p) continue;
      const w = iso.tile / 2 ** d; ctx.drawImage(p, (tx - ((tx >> d) << d)) * w, (ty - ((ty >> d) << d)) * w, w, w, x0, y0, x1 - x0, y1 - y0); break;
    }
  }
  if (isoImgs.size > 500) for (const [k, o] of isoImgs) if (o.used < frame - 120) isoImgs.delete(k);
}
// clip to everything outside the photo region (procedural buildings/trees/glints must not paint over the photo); returns the restore fn
function clipOut(toS) {
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); const R = iso.region;
  [[R.e0, R.n0], [R.e1, R.n0], [R.e1, R.n1], [R.e0, R.n1]].forEach(([e, n], i) => { const [x, y] = toS(e, n, 0); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.closePath(); ctx.clip('evenodd'); return () => ctx.restore();
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), frame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(.1, (now - last) / 1000); last = now; frame++; const t = now / 1000;
  // camera animation / inertia
  if (tgt.on) { const k = 1 - Math.exp(-dt * 5); cam.x += (tgt.x - cam.x) * k; cam.y += (tgt.y - cam.y) * k; cam.z *= Math.pow(tgt.z / cam.z, k); if (Math.abs(tgt.x - cam.x) < .5 && Math.abs(tgt.y - cam.y) < .5 && Math.abs(Math.log(tgt.z / cam.z)) < .005) tgt.on = false; saveHash(); }
  else if (!ptrs.size && (Math.abs(vel[0]) > .01 || Math.abs(vel[1]) > .01)) { cam.x -= vel[0]; cam.y -= vel[1]; vel = [vel[0] * .92, vel[1] * .92]; saveHash(); }
  const zd = cam.z * DPR, li = (() => { for (let i = 0; i < LODS.length; i++) if (LODS[i] >= zd * .75) return i; return LODS.length - 1; })();
  // visible chunks
  const hw = W / 2 / cam.z + 30, hh = H / 2 / cam.z + 30, vx0 = cam.x - hw, vx1 = cam.x + hw, vy0 = cam.y - hh, vy1 = cam.y + hh;
  let ex0 = 1e9, ex1 = -1e9, en0 = 1e9, en1 = -1e9;
  for (const [x, y] of [[vx0, vy0], [vx1, vy0], [vx0, vy1 + 120], [vx1, vy1 + 120]]) { const [e, n] = fromIso(x, y); ex0 = Math.min(ex0, e); ex1 = Math.max(ex1, e); en0 = Math.min(en0, n); en1 = Math.max(en1, n); }
  const vis = [];
  for (let cy = Math.floor(en0 / CH) - 1; cy <= Math.floor(en1 / CH) + 1; cy++) for (let cx = Math.floor(ex0 / CH) - 1; cx <= Math.floor(ex1 / CH) + 1; cx++) {
    const ch = getChunk(cx, cy); if (!ch) continue; const g = ch.geom;
    if (g.x > vx1 || g.x + g.w < vx0 || g.y > vy1 || g.y + g.h < vy0) continue;
    ch.dist = Math.hypot(g.x + g.w / 2 - cam.x, g.y + g.h / 2 - cam.y); vis.push(ch);
  }
  if (cam.z < ZOV) vis.length = 0;
  vis.sort((a, b) => a.dist - b.dist);
  for (const ch of vis) if (!ch.queued) { ch.queued = true; loadQ.push(ch); }
  if (cam.z < ZOV) { for (const c of loadQ) c.queued = false; loadQ.length = 0; }
  loadQ.sort((a, b) => a.dist - b.dist); pumpLoads();
  // render budget
  const t0 = performance.now(); let rendered = 0, pending = 0;
  for (const ch of vis) {
    if (!ch.ready || ch.lods[li]) continue; pending++;
    if (rendered === 0 || performance.now() - t0 < 10) { const L = renderLod(ch, li); ch.lods[li] = L; totalPx += L.px; rendered++; pending--; }
  }
  for (const ch of vis) for (const L of ch.lods) if (L) L.used = frame;
  if (totalPx > MEM) {
    const all = []; for (const ch of chunks.values()) ch.lods.forEach((L, i) => { if (L && L.used < frame - 30) all.push([L.used, ch, i]); });
    all.sort((a, b) => a[0] - b[0]);
    for (const [, ch, i] of all) { if (totalPx < MEM * .8) break; totalPx -= ch.lods[i].px; ch.lods[i] = null; }
  }
  // draw
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = '#232a3b'; ctx.fillRect(0, 0, W, H);
  if (man.ov && ov.complete && ov.naturalWidth) {
    const o = man.ov; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ov, ((o.x - cam.x) * cam.z + W / 2), ((o.y - cam.y) * cam.z + H / 2), o.w / o.s * cam.z, o.h / o.s * cam.z);
  }
  const toS = (e, n, z = 0) => [((e * C - n * S) - cam.x) * cam.z + W / 2, ((-(n * C + e * S) * K - z * K) - cam.y) * cam.z + H / 2];
  const pick = ch => { let best = null, bd = 9; ch.lods.forEach((L, i) => { if (L && Math.abs(i - li) < bd) { bd = Math.abs(i - li); best = [L, i]; } }); return best; };
  const blit = (ch, which) => {
    const p = pick(ch); if (!p) return; const [L, i] = p, s = LODS[i], g = L.g;
    if (which === 2 && !L.trees) return;
    ctx.imageSmoothingEnabled = zd < s * .55;
    const x0 = Math.round(((g.x - cam.x) * cam.z + W / 2) * DPR) / DPR, y0 = Math.round(((g.y - cam.y) * cam.z + H / 2) * DPR) / DPR;
    const x1 = Math.round(((g.x + g.w / s - cam.x) * cam.z + W / 2) * DPR) / DPR, y1 = Math.round(((g.y + g.h / s - cam.y) * cam.z + H / 2) * DPR) / DPR;
    const img = which === 0 ? L.ground : which === 1 ? L.bld : L.trees;
    if (which === 2 && zd >= .9) { // trees sway: horizontal bands shifted by a gust travelling from the north-west
      const band = 6, sc = (x1 - x0) / L.g.w, amp = Math.min(1.6, .5 + zd * .25);
      for (let y = 0; y < L.g.h; y += band) {
        const sh = Math.round(Math.sin(t * 1.7 - (g.x * s + L.g.w / 2) * .004 - (g.y * s + y) * .012) * amp + Math.sin(t * 7.3 + y * .31) * .35);
        ctx.drawImage(img, 0, y, L.g.w, Math.min(band, L.g.h - y), x0 + sh * sc, y0 + y * (y1 - y0) / L.g.h, x1 - x0, Math.min(band, L.g.h - y) * (y1 - y0) / L.g.h + .5);
      }
    } else ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
  };
  for (const ch of vis) if (ch.ready) blit(ch, 0);
  const isoActive = isoOn;
  if (isoActive) drawIso(false, frame); // photo tiles over the ground; glints/buildings/trees are then drawn only outside the photo region
  const rs1 = isoActive ? clipOut(toS) : () => {};
  // water glints
  if (cam.z > .5) {
    ctx.fillStyle = 'rgba(235,248,255,.85)'; const gs = Math.max(1, cam.z * .8);
    for (const ch of vis) if (ch.ready && ch.water.length) for (let i = 0; i < ch.water.length; i += 3) {
      if (Math.sin(t * 2.4 + ch.water[i + 2] * 5) < .96) continue;
      const [sx, sy] = toS(ch.water[i], ch.water[i + 1]); ctx.fillRect(Math.round(sx), Math.round(sy), gs * 2, gs);
    }
  }
  rs1();
  // traffic sits between ground and buildings so that buildings/trees occlude cars
  let sched = []; const sim = cam.z > .45, loaded = new Set(vis.filter(c => c.ready).map(c => c.key));
  if (sim) {
    const inView = (e, n, f = 1) => { const [sx, sy] = toS(e, n); const m = f === 1 ? .1 : .45; return sx > -W * m && sx < W * (1 + m) && sy > -H * m && sy < H * (1 + m); };
    const km2 = (W / cam.z) * (H / cam.z) / K / 1e6;
    traffic.update(dt, loaded, inView, Math.min(450, Math.round(40 + 380 * km2)));
    sched = live ? live.active() : [];
    if (rails) { rails.blockers = sched.map(x => rails.schedPos(x)); rails.update(dt, inView, Math.hypot(W, H) / cam.z * .9); }
    metro.update(dt, inView);
    if (rails) rails.draw(ctx, toS, cam.z, sched); city.update(dt, inView); city.draw(ctx, toS, cam.z, W, H, t); traffic.draw(ctx, toS, cam.z, isoActive ? 'ground' : 'all'); traffic.drawLights(ctx, toS, cam.z, W, H);
  } else if (traffic.cars.length) { for (const c of traffic.cars) { const i = c.e.cars.indexOf(c); if (i >= 0) c.e.cars.splice(i, 1); } traffic.cars = []; }
  const order = vis.filter(c => c.ready).sort((a, b) => depth(b.cx * CH + 250, b.cy * CH + 250) - depth(a.cx * CH + 250, a.cy * CH + 250));
  if (isoActive && cam.z > .45) { drawIso(true, frame); traffic.draw(ctx, toS, cam.z, 'bridge'); } // photo foreground (surfaces in front of roads) hides cars; bridge decks are in it, so their cars are drawn after, lifted to the deck
  const rs2 = isoActive ? clipOut(toS) : () => {};
  for (const ch of order) { blit(ch, 1); if (sim && !isoActive) metro.draw(ctx, toS, cam.z, ch.key, CH); blit(ch, 2); }
  rs2();
  if (sim) city.drawTop(ctx, toS, cam.z, W, H);
  if (cam.z >= ZOV) { // planes fly above everything
    const inV = (e, n, f = 1) => { const [sx, sy] = toS(e, n); const m = f === 1 ? .1 : .45; return sx > -W * m && sx < W * (1 + m) && sy > -H * m && sy < H * (1 + m); };
    planes.update(dt, inV, Math.hypot(W, H) / cam.z * .9); planes.draw(ctx, toS, cam.z);
  }
  if (sim && isoActive) metro.draw(ctx, toS, cam.z, null, CH); // photo view: the viaduct is in the photo, trains ride on it
  updateFlocks(vis, t); drawFlocks(toS, t);
  drawLabels(sched, toS); city.drawLabel(ctx, toS, W, H);
  sky(t, isoRays(cam, W, H), Math.min(1, Math.max(0, (.6 - cam.z) / .4)), wx.day ? 0 : .45); // clouds fade in below zoom 0.6
  if (frame % 6 === 0) { drawMini(); status.textContent = `zoom ${cam.z.toFixed(2)} · voitures ${traffic.cars.length} · tuiles ${loaded.size}/${vis.length}${loading + pending ? ' · chargement…' : ''}`; }
}
requestAnimationFrame(loop);
window.__cam = cam; window.__dbg = { chunks, traffic, toScreen, get live() { return live; }, get city() { return city; } };
