// Orthographic "isometric" camera: 15 deg rotation, 45 deg tilt. World = (e,n,z) meters; iso = meters on the image plane.
export const ROT = 15 * Math.PI / 180, C = Math.cos(ROT), S = Math.sin(ROT), K = Math.SQRT1_2;
const sl = Math.hypot(-0.75, -0.45);
export const SUN_E = -0.75 / sl, SUN_N = -0.45 / sl; // horizontal direction towards the sun (west-south-west)
export const toIso = (e, n, z = 0) => [e * C - n * S, -(n * C + e * S) * K - z * K];
export const fromIso = (x, y) => { const D = -y / K; return [x * C + D * S, -x * S + D * C]; };
export const depth = (e, n) => n * C + e * S; // larger = farther from camera
export function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hc = new Map();
export function rgb(h) { let v = hc.get(h); if (!v) { v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hc.set(h, v); } return v; }
const sc = new Map();
export function shade(h, f) { f = Math.round(f * 16) / 16; const k = h + f; let v = sc.get(k); if (!v) { const c = rgb(h); v = `rgb(${Math.min(255, c[0] * f | 0)},${Math.min(255, c[1] * f | 0)},${Math.min(255, c[2] * f | 0)})`; sc.set(k, v); } return v; }
export function pip(rings, x, y) { let ins = false; for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) ins = !ins; return ins; }
