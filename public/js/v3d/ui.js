// Same controls and open-API layers as the 2D map: places, SNCF stations board, help, minimap, labels, live trains, city feeds.
import * as THREE from 'three';
import { Live } from '../live.js';
import { City, BIKE_POLL_MS } from '../city.js';

const $ = id => document.getElementById(id), POLL_MS = 120000;
export const city = new City();
export let live = null;
let selStation = null, cam, controls, man, flyTo_ = null, trains = [];
export const sched = () => trains = live ? live.active() : [];

city.loadWorks(); city.loadBikes(); city.loadTrash();
setInterval(() => { if (!document.hidden) city.loadBikes(); }, BIKE_POLL_MS);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (Date.now() / 1000 - city.bikeAt > BIKE_POLL_MS / 1000) city.loadBikes();
  if (live && Date.now() / 1000 - live.updated > POLL_MS / 1000) pollLive();
});

function syncStations() {
  const sts = live.stations(), list = $('stList'); $('stBtn').hidden = !sts.length;
  if (!list.children.length) for (const st of sts) { const b = document.createElement('button'); b.textContent = st.name; b.dataset.idx = st.idx; b.onclick = () => { selStation = st; flyTo(st.e, st.n, 450); renderBoard(); }; list.append(b); }
}
function renderBoard() {
  const board = $('board');
  for (const b of $('stList').children) b.classList.toggle('sel', !!selStation && b.dataset.idx === selStation.idx);
  if ($('stPanel').hidden || !selStation) return board.replaceChildren();
  const rows = live.board(selStation.idx), h = document.createElement('h2'), info = document.createElement('p'); h.textContent = selStation.name; board.replaceChildren(h);
  info.className = 'info'; info.textContent = live.stamp() ? `temps réel SNCF · mis à jour ${live.stamp()}${live.err ? ' (service indisponible)' : ''}` : 'chargement…'; board.append(info);
  if (!rows.length) { const p = document.createElement('p'); p.textContent = 'Aucun départ annoncé pour le moment'; board.append(p); }
  for (const r of rows) {
    const d = document.createElement('div'), late = Math.round(r.delaySec / 60); d.textContent = `${r.time}  ${r.ty} ${r.n} → ${r.to}`;
    if (late > 0) { const l = document.createElement('b'); l.textContent = ` +${late} min`; d.append(l); }
    board.append(d);
  }
}
async function pollLive() { await live.refresh(); syncStations(); renderBoard(); }

// ---------------------------------------------------------------- camera flights
function flyTo(e, n, d) {
  const off = cam.position.clone().sub(controls.target); off.setLength(d ?? off.length());
  flyTo_ = { t: new THREE.Vector3(e, 0, -n), off };
}
export function fly(dt) {
  if (!flyTo_) return;
  const k = 1 - Math.exp(-dt * 5), off = cam.position.clone().sub(controls.target).lerp(flyTo_.off, k);
  controls.target.lerp(flyTo_.t, k); cam.position.copy(controls.target).add(off);
  if (controls.target.distanceTo(flyTo_.t) < 1 && off.distanceTo(flyTo_.off) < 1) flyTo_ = null;
}

// ---------------------------------------------------------------- screen overlay: labels, bike pins, minimap
const ov = $('overlay'), ctx = ov.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d'), miniBase = document.createElement('canvas'), v = new THREE.Vector3();
let mw, mh, miniT = 0;
const toS = (e, n, z = 0) => { v.set(e, z, -n).project(cam); return v.z > 1 || v.z < -1 ? [-1e6, -1e6] : [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
const toMini = (e, n) => [(e - man.x0) / (man.x1 - man.x0) * mw, (1 - (n - man.y0) / (man.y1 - man.y0)) * mh];
function pill(sx, sy, text, bg) { const w = ctx.measureText(text).width + 10; ctx.fillStyle = bg; ctx.fillRect(Math.round(sx - w / 2), Math.round(sy - 8), w, 16); ctx.fillStyle = '#fff'; ctx.fillText(text, Math.round(sx), Math.round(sy)); }

export function drawOverlay(camera, dist, rails) {
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  city.scale = Math.max(.5, H / (2 * Math.tan(camera.fov * Math.PI / 360) * dist)); // px per metre at the view centre (City uses it for hit tests)
  if (dist < 2500) for (const s of city.stations.values()) {
    const [x, y] = toS(s.e, s.n, 3.4); ctx.fillStyle = city.bikeColor(s); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.3); ctx.fill(); ctx.stroke();
  }
  ctx.font = '11px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  if (rails && dist < 3000) for (const x of trains) {
    if (x.s < 0 || x.s > x.route.len) continue;
    const [e, n] = rails.schedPos(x), [sx, sy] = toS(e, n, 6), late = Math.round(x.delaySec / 60);
    ctx.fillStyle = '#fffc'; ctx.fillRect(Math.round(sx), Math.round(sy - 26), 1, 24);
    pill(sx, sy - 34, `${x.ty} ${x.n}${late > 0 ? ' +' + late : ''}`, late >= 5 ? '#b8431fe6' : '#20263ae6');
  }
  if (selStation && !$('stPanel').hidden) { const [sx, sy] = toS(selStation.e, selStation.n); pill(sx, sy - 14, selStation.name, '#c4553aee'); }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  city.drawLabel(ctx, toS, W, H);
  if (performance.now() - miniT > 100) { miniT = performance.now(); drawMini(); }
}
function drawMini() {
  mctx.imageSmoothingEnabled = false; mctx.drawImage(miniBase, 0, 0, mw, mh);
  // view footprint: screen corners cast on the ground (rays at or above the horizon are clamped to a far distance)
  const ray = new THREE.Vector3(), far = cam.position.distanceTo(controls.target) * 4;
  mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5; mctx.beginPath();
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
    ray.set(x, y, .5).unproject(cam).sub(cam.position).normalize();
    const d = ray.y < 0 ? Math.min(far, -cam.position.y / ray.y) : far; ray.multiplyScalar(d).add(cam.position);
    const [mx, my] = toMini(ray.x, -ray.z); i ? mctx.lineTo(mx, my) : mctx.moveTo(mx, my);
  });
  mctx.closePath(); mctx.stroke();
  mctx.fillStyle = '#fff'; for (const p of man.places.slice(0, 11)) { const [mx, my] = toMini(p.e, p.n); mctx.fillRect(mx - 1, my - 1, 2, 2); }
}

export function initUI(manifest, camera, orbit, dom) {
  man = manifest; cam = camera; controls = orbit;
  for (const p of man.places) { const b = document.createElement('button'); b.textContent = p.name; b.onclick = () => flyTo(p.e, p.n, 600); $('places').append(b); }
  // minimap
  mw = mini.width; mh = Math.round(mw * (man.y1 - man.y0) / (man.x1 - man.x0)); mini.height = mh;
  miniBase.width = man.mini.w; miniBase.height = man.mini.h;
  const c = miniBase.getContext('2d'), im = c.createImageData(man.mini.w, man.mini.h), d = Uint8Array.from(atob(man.mini.d), ch => ch.charCodeAt(0));
  const COL = [[201, 192, 168], [120, 168, 90], [96, 150, 180], [200, 150, 120], [170, 90, 70]];
  for (let y = 0; y < man.mini.h; y++) for (let x = 0; x < man.mini.w; x++) im.data.set([...COL[d[y * man.mini.w + x]], 255], ((man.mini.h - 1 - y) * man.mini.w + x) * 4);
  c.putImageData(im, 0, 0);
  mini.addEventListener('pointerdown', ev => { const r = mini.getBoundingClientRect(); flyTo(man.x0 + (ev.clientX - r.left) / r.width * (man.x1 - man.x0), man.y0 + (1 - (ev.clientY - r.top) / r.height) * (man.y1 - man.y0)); });
  // click on a work site, truck or bike station (a drag is not a click)
  let tap = null;
  dom.addEventListener('pointerdown', e => { flyTo_ = null; tap = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY, performance.now()] : null; });
  dom.addEventListener('pointerup', e => { if (tap && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 6 && performance.now() - tap[2] < 600) city.select(city.hit(tap[0], tap[1], toS, innerWidth, innerHeight)); tap = null; });
  dom.addEventListener('wheel', () => { flyTo_ = null; }, { passive: true });
  // keyboard, help
  controls.listenToKeyEvents(window); controls.keyPanSpeed = 40;
  const help = $('helpOv'), close = () => { help.hidden = true; };
  $('helpBtn').onclick = () => { help.hidden = false; }; $('helpX').onclick = close; help.onclick = e => { if (e.target === help) close(); };
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); $('stPanel').hidden = true; city.select(null); }
    else if (e.key === '+' || e.key === '=' || e.key === '-') { const off = cam.position.clone().sub(controls.target); off.setLength(THREE.MathUtils.clamp(off.length() * (e.key === '-' ? 1.25 : .8), controls.minDistance, controls.maxDistance)); cam.position.copy(controls.target).add(off); }
  });
  // live SNCF trains and stations board
  fetch('data/rail.json').then(r => r.json()).then(j => {
    live = new Live(j.ways); pollLive(); $('stBtn').onclick = () => { $('stPanel').hidden = !$('stPanel').hidden; renderBoard(); };
    setInterval(() => { if (!document.hidden) pollLive(); }, POLL_MS); setInterval(renderBoard, 15000);
  }).catch(e => console.warn('live trains', e));
}
