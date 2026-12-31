// Real-time weather for both views: Open-Meteo current conditions (no key, CORS open), a badge left of the minimap, and a
// WebGL2 overlay with ray-marched clouds, snow, fog and lightning (no rain). Clicking the badge turns the overlay off. Cloud technique (Perlin-Worley 3D noise,
// coverage envelope, Beer-Lambert + Henyey-Greenstein lighting) follows github.com/FarazzShaikh/three-volumetric-clouds.
// Importable in Node (no DOM access at top level). Preview any case with ?wx=clear|partly|cloudy|overcast|fog|drizzle|rain|snow|storm
import { C, S, fromIso } from './proj.js';

export const POLL_MS = 5 * 60 * 1000;
const URL_ = 'https://api.open-meteo.com/v1/forecast?latitude=43.6045&longitude=1.444&wind_speed_unit=ms' +
  '&current=temperature_2m,weather_code,cloud_cover,is_day,wind_speed_10m,wind_direction_10m';

// per case: cloud coverage floor, snowfall density (rain is deliberately not drawn), grey veil, fog
export const KINDS = {
  clear:    { label: 'Ciel dégagé', cover: 0, snow: 0, dim: 0, fog: 0 },
  partly:   { label: 'Éclaircies', cover: .4, snow: 0, dim: 0, fog: 0 },
  cloudy:   { label: 'Nuageux', cover: .65, snow: 0, dim: .08, fog: 0 },
  overcast: { label: 'Couvert', cover: .95, snow: 0, dim: .2, fog: 0 },
  fog:      { label: 'Brouillard', cover: .3, snow: 0, dim: .05, fog: 1 },
  drizzle:  { label: 'Bruine', cover: .8, snow: 0, dim: .2, fog: .15 },
  rain:     { label: 'Pluie', cover: .9, snow: 0, dim: .3, fog: 0 },
  snow:     { label: 'Neige', cover: .85, snow: .8, dim: .1, fog: .2 },
  storm:    { label: 'Orage', cover: 1, snow: 0, dim: .42, fog: 0 },
};
export function classify(code) { // WMO weather interpretation codes
  if (code === 0) return 'clear';
  if (code <= 2) return code === 1 ? 'partly' : 'cloudy';
  if (code === 3) return 'overcast';
  if (code <= 48) return 'fog';
  if (code <= 57) return 'drizzle';
  if (code <= 67) return 'rain';
  if (code <= 77) return 'snow';
  if (code <= 82) return 'rain';
  if (code <= 86) return 'snow';
  return 'storm';
}

export function icon(kind, day) {
  const sun = (x, y, r) => `<g stroke="#ffc93c" stroke-width="2" stroke-linecap="round"><circle cx="${x}" cy="${y}" r="${r}" fill="#ffc93c"/>${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<path d="M${x} ${y - r - 2}v-2.5" transform="rotate(${a} ${x} ${y})"/>`).join('')}</g>`;
  const moon = (x, y, r) => `<path d="M${x + r * .3} ${y - r}a${r} ${r} 0 1 0 ${r * .7} ${r * 1.5}a${r * .8} ${r * .8} 0 0 1 ${-r * .7} ${-r * 1.5}z" fill="#ffe9a8"/>`;
  const sky = day ? sun : moon, cloud = (c, dy = 0, dx = 0) => `<path transform="translate(${dx} ${dy})" d="M9 24a5 5 0 0 1 0-10 7 7 0 0 1 13.500-2A6 6 0 0 1 23 24z" fill="${c}"/>`;
  const drops = xs => xs.map(x => `<path d="M${x} 24l-2 5" stroke="#6cc4ff" stroke-width="2" stroke-linecap="round"/>`).join('');
  const body = {
    clear: sky(16, 16, 7),
    partly: sky(21, 11, 5) + cloud('#eef2f8', 3, -2),
    cloudy: cloud('#aab4c6', -4, 4) + cloud('#eef2f8', 3, -2),
    overcast: cloud('#8792a8', -3, 4) + cloud('#c3ccdb', 3, -2),
    fog: cloud('#c3ccdb', -5) + '<path d="M5 23h22M8 27h18" stroke="#dfe6f0" stroke-width="2" stroke-linecap="round"/>',
    drizzle: cloud('#c3ccdb', -4) + drops([13, 21]),
    rain: cloud('#aab4c6', -4) + drops([11, 17, 23]),
    snow: cloud('#eef2f8', -4) + [[11, 25], [17, 28], [23, 25]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#fff"/>`).join(''),
    storm: cloud('#6f7a92', -5) + '<path d="M17 17l-6 9h5l-2 6 8-10h-5l3-5z" fill="#ffd23c"/>',
  }[kind];
  return `<svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">${body}</svg>`;
}

// ---------------------------------------------------------------- data
const stored = () => typeof localStorage !== 'undefined' && localStorage.getItem('wx') === '0';
export const wx = { off: stored(), kind: null, temp: null, day: true, cover: 0, windE: 0, windN: 0, at: 0 };
function apply(c, force) {
  const kind = force || classify(c.weather_code), from = c.wind_direction_10m * Math.PI / 180;
  Object.assign(wx, {
    kind, temp: c.temperature_2m, day: !!c.is_day,
    cover: force ? KINDS[kind].cover : Math.max(KINDS[kind].cover, c.cloud_cover / 100),
    windE: -Math.sin(from) * c.wind_speed_10m, windN: -Math.cos(from) * c.wind_speed_10m, // direction is where it comes from
  });
}
function badge() {
  const el = document.getElementById('wx'); if (!el || !wx.kind) return;
  const label = `${KINDS[wx.kind].label}, ${Math.round(wx.temp)} °C à Toulouse — ${wx.off ? 'afficher' : 'masquer'} la météo sur la carte`;
  el.innerHTML = `${icon(wx.kind, wx.day)}<b>${Math.round(wx.temp)}°</b>`; el.title = label; el.setAttribute('aria-label', label); el.setAttribute('aria-pressed', !wx.off); el.hidden = false;
  el.onclick = () => { wx.off = !wx.off; localStorage.setItem('wx', wx.off ? '0' : '1'); badge(); };
}
async function load() {
  wx.at = Date.now(); // stamped before the call: a failure also waits 5 minutes
  try {
    const r = await fetch(URL_); if (!r.ok) throw new Error(r.status);
    apply((await r.json()).current, KINDS[new URLSearchParams(location.search).get('wx')] && new URLSearchParams(location.search).get('wx'));
    badge();
  } catch (e) { console.warn('weather', e); }
}
function poll() {
  const due = () => { if (!document.hidden && Date.now() - wx.at >= POLL_MS) load(); };
  load(); setInterval(due, 15000); document.addEventListener('visibilitychange', due);
}

// ---------------------------------------------------------------- overlay
// A ray per pixel: origin O + u*Ou + v*Ov, direction D + u*Du + v*Dv (world = east, north, up metres; u, v in 0..1 from bottom-left).
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D noise;
uniform vec3 O, Ou, Ov, D, Du, Dv;
uniform vec2 res, drift;
uniform float time, cover, clouds, snow, dim, fog, night, flash, slant;
out vec4 frag;
const float Z0 = 900., Z1 = 1900.;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float density(vec3 p) {
  vec2 q = p.xy - drift;
  float h = (p.z - Z0) / (Z1 - Z0);
  float env = smoothstep(0., .15, h) * smoothstep(1., .35, h);                       // flat base, rounded top
  float shape = texture(noise, vec3(q / 7000., h * .2)).r;
  float patchy = texture(noise, vec3(q / 19000., .7)).r;
  float cov = clamp(cover + (patchy - .5) * .7 * (1. - cover * cover), 0., 1.);
  float d = clamp((shape * env - (1. - cov)) * 2.5, 0., 1.);
  float detail = texture(noise, vec3(q / 1700., h * .55)).g;
  return clamp(d - (1. - detail) * .35 * (1. - d), 0., 1.);                          // erode the edges
}
float hg(float c, float g) { return (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5); }
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1. - top.a); }             // premultiplied
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec3 ro = O + uv.x * Ou + uv.y * Ov, rd = normalize(D + uv.x * Du + uv.y * Dv);
  float grey = mix(.55, .08, night);
  vec4 col = vec4(vec3(.25, .29, .38) * (1. - night * .7), 1.) * dim;                // dull light under the clouds
  float mist = fog * (.45 + .25 * texture(noise, vec3((ro.xy + uv * 3000. - drift) / 5000., time * .004)).r);
  col = over(vec4(vec3(grey + .25) * mist, mist), col);
  if (clouds > 0. && cover > .01 && rd.z < -.05) {
    float t0 = max((Z1 - ro.z) / rd.z, 0.), t1 = max((Z0 - ro.z) / rd.z, 0.);
    if (t1 > t0) {
      vec3 sun = normalize(vec3(-.75, -.45, .6));
      float ct = dot(rd, sun), phase = mix(hg(ct, .5), hg(ct, -.3), .5);
      float dt = (t1 - t0) / 24., t = t0 + dt * hash(gl_FragCoord.xy), T = 1.;
      vec3 L = vec3(0.);
      vec3 lit = mix(vec3(1., .96, .9), vec3(.18, .22, .34), night) * (1. - dim * 1.1);
      vec3 amb = mix(vec3(.55, .63, .78), vec3(.07, .09, .16), night) * (1. - dim);
      for (int i = 0; i < 24 && T > .03; i++, t += dt) {
        vec3 p = ro + rd * t;
        float d = density(p);
        if (d <= 0.) continue;
        float od = 0.;
        for (int j = 1; j <= 4; j++) od += density(p + sun * float(j) * 130.);
        float a = 1. - exp(-d * dt * .008);
        L += T * a * (lit * (exp(-od * 1.1) * .75 + exp(-od * .25) * .25) * (.55 + .45 * phase) + amb * (.35 + .4 * (p.z - Z0) / (Z1 - Z0)) + flash * .8);
        T *= 1. - a;
      }
      col = over(vec4(L, 1. - T) * clouds * mix(.88, .7, smoothstep(.6, 1., cover)), col);
    }
  }
  if (snow > 0.) {
    vec2 px = gl_FragCoord.xy;
    for (int k = 0; k < 2; k++) {
      float s = 1. + float(k) * .6;
      vec2 p = (px + vec2(sin(time * .7 + px.y * .02) * 9. - time * slant * 40., time * 34. / s)) / (16. / s);
      float a = step(1. - snow * .3, hash(floor(p) + float(k) * 31.)) * smoothstep(.2, .08, length(fract(p) - .5)) / s;
      col = over(vec4(1.) * a, col);
    }
  }
  col = over(vec4(.9, .92, 1., 1.) * flash * .35, col);
  frag = col;
}`;

// tileable 64^3 noise: r = Perlin-like fbm eroded by Worley (cloud shapes), g = finer Worley (edge detail)
function noiseData(N = 64) {
  let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const grid = (f, k) => Float32Array.from({ length: f * f * f * k }, rnd);
  const value = f => {
    const g = grid(f, 1), at = (x, y, z) => g[(x % f) + f * ((y % f) + f * (z % f))], mix = (a, b, t) => a + (b - a) * t;
    return (x, y, z) => {
      x *= f / N; y *= f / N; z *= f / N;
      const i = x | 0, j = y | 0, k = z | 0; let u = x - i, v = y - j, w = z - k;
      u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w);
      return mix(mix(mix(at(i, j, k), at(i + 1, j, k), u), mix(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
        mix(mix(at(i, j, k + 1), at(i + 1, j, k + 1), u), mix(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v), w);
    };
  };
  const worley = f => {
    const g = grid(f, 3);
    return (x, y, z) => {
      x *= f / N; y *= f / N; z *= f / N;
      const i = x | 0, j = y | 0, k = z | 0; let m = 1;
      for (let c = k - 1; c <= k + 1; c++) for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
        const o = 3 * (((a + f) % f) + f * (((b + f) % f) + f * ((c + f) % f)));
        const d = (a + g[o] - x) ** 2 + (b + g[o + 1] - y) ** 2 + (c + g[o + 2] - z) ** 2;
        if (d < m) m = d;
      }
      return 1 - Math.sqrt(m);
    };
  };
  const p = [value(4), value(8), value(16)], w = [worley(4), worley(8), worley(16)], out = new Uint8Array(N * N * N * 2), clamp = v => Math.max(0, Math.min(255, v * 255));
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 2) {
    const perlin = p[0](x, y, z) * .57 + p[1](x, y, z) * .29 + p[2](x, y, z) * .14;
    const low = w[0](x, y, z) * .625 + w[1](x, y, z) * .25 + w[2](x, y, z) * .125;
    out[o] = clamp((perlin - .5) * 1.6 + low * .9); // billowy Perlin-Worley, spread over 0..1
    out[o + 1] = clamp(w[1](x, y, z) * .6 + w[2](x, y, z) * .4);
  }
  return out;
}

function initGl(cv) {
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false }); if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, FRAG]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, 64, 64, 64, 0, gl.RG, gl.UNSIGNED_BYTE, noiseData());
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); // wrap defaults to REPEAT
  const u = {}; const loc = n => u[n] ??= gl.getUniformLocation(prog, n);
  return { gl, set: (n, ...v) => gl[`uniform${v.length}f`](loc(n), ...v) };
}

// The overlay canvas goes right above the map canvas `under`; starts polling.
export function createSky(under) {
  const cv = document.createElement('canvas'); cv.id = 'weather'; under.after(cv); poll();
  let g, last = 0, flash = 0, lost = false;
  const drift = [0, 0];
  cv.addEventListener('webglcontextlost', () => { lost = true; });
  // rays: { O, Ou, Ov, D, Du, Dv }; far 0..1 = how zoomed out (clouds appear); night 0..1
  return function draw(now, rays, far, night) {
    const k = KINDS[wx.kind], dt = Math.min(.2, now - last);
    if (now - last < 1 / 30 || lost) return; // 30 fps is enough for weather
    last = now;
    const show = k && !wx.off && (k.snow || k.fog || k.dim || (far > 0 && wx.cover > .01));
    cv.style.display = show ? '' : 'none'; if (!show) return;
    if (g === undefined) g = initGl(cv);
    if (!g) return;
    const w = Math.ceil(innerWidth / 3), h = Math.ceil(innerHeight / 3); // low resolution: cheap, and it matches the pixel look
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; g.gl.viewport(0, 0, w, h); }
    drift[0] += wx.windE * dt * 12; drift[1] += wx.windN * dt * 12; // x12 so the movement is visible
    flash = wx.kind === 'storm' && Math.random() < dt * .25 ? 1 : flash * Math.exp(-dt * 9);
    for (const [name, v] of Object.entries(rays)) g.set(name, ...v);
    g.set('res', w, h); g.set('drift', ...drift); g.set('time', now % 3600);
    g.set('cover', wx.cover); g.set('clouds', far); g.set('snow', k.snow);
    g.set('dim', k.dim); g.set('fog', k.fog); g.set('night', night); g.set('flash', flash);
    g.set('slant', Math.max(-.6, Math.min(.6, (wx.windE * C - wx.windN * S) * .05)));
    g.gl.drawArrays(g.gl.TRIANGLES, 0, 3);
  };
}

// rays of the 2D orthographic camera (see proj.js): parallel, going north-north-east and down at 45 degrees
export function isoRays(cam, W, H) {
  const H0 = 3000, at = (u, v) => { const [e, n] = fromIso(cam.x + (u - .5) * W / cam.z, cam.y + (.5 - v) * H / cam.z); return [e - S * H0, n - C * H0, H0]; };
  const O = at(0, 0), sub = p => p.map((v, i) => v - O[i]);
  return { O, Ou: sub(at(1, 0)), Ov: sub(at(0, 1)), D: [S, C, -1], Du: [0, 0, 0], Dv: [0, 0, 0] };
}
