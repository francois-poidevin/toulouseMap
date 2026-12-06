#!/usr/bin/env python3
"""IGN photo layer for the WHOLE map (BOUNDS of scripts/common.mjs) at 1 px/m, i.e. pyramid levels 2..4
(level 2 = 1 px/m). The centre keeps its 4 px/m levels 0-1 from build_iso.py; run that first, then:

  python3 tools/iso/build_iso_wide.py fetch    # IGN WMS blocks -> memmaps in tools/iso/cache (resumable)
  python3 tools/iso/build_iso_wide.py render   # shots -> level-2 tiles (composited under existing centre tiles) + coarser levels
  python3 tools/iso/build_iso_wide.py all
Data (c) IGN, Licence Ouverte."""
import os, sys, json, glob, time, urllib.request, io
from concurrent.futures import ThreadPoolExecutor
from math import floor, ceil
import numpy as np, tifffile as T
from PIL import Image, ImageDraw
import build_iso as B
Image.MAX_IMAGE_PIXELS = None

SC, TS, SHOT, PAD, LEVELS, BLK = 1, 512, 2048, 16, 5, 1000
BE0, BE1 = (1.30 - B.LON0) * B.MX, (1.58 - B.LON0) * B.MX     # map bounds, metres (e)
BN0, BN1 = (43.52 - B.LAT0) * B.MY, (43.68 - B.LAT0) * B.MY                      # (n)
E0, N1 = floor(BE0 / BLK) * BLK, ceil(BN1 / BLK) * BLK                           # grid origin (west edge, north edge)
NC, NR = ceil((BE1 - E0) / BLK), ceil((N1 - BN0) / BLK); WW, HH = NC * BLK, NR * BLK
C, S, K = B.C, B.S, B.K
CACHE, OUT, DEST = B.CACHE, B.OUT, B.DEST
f_o, f_z, f_d = (os.path.join(CACHE, n) for n in ('w_ortho.u8', 'w_z.u8', 'w_done.json'))
def maps(mode):
    for f, sh in ((f_o, (HH, WW, 3)), (f_z, (HH, WW))):
        if not os.path.exists(f): np.memmap(f, np.uint8, 'w+', shape=sh).flush()
    return np.memmap(f_o, np.uint8, mode, shape=(HH, WW, 3)), np.memmap(f_z, np.uint8, mode, shape=(HH, WW))

def get(layer, bb, fmt):
    url = f'{B.WMS}&LAYERS={layer}&BBOX={bb}&WIDTH={BLK}&HEIGHT={BLK}&FORMAT={fmt}'
    for a in range(6):
        try:
            d = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'pixel-toulouse'}), timeout=300).read()
            if len(d) < 3000: raise IOError(d[:200])
            return d
        except Exception as ex: print('retry', ex, flush=True); time.sleep(4)
    raise SystemExit('fetch failed ' + url)

def fetch():
    ortho, z = maps('r+'); done = set(json.load(open(f_d))) if os.path.exists(f_d) else set()
    def one(ij):
        bi, bj = ij; e0, n0 = E0 + bi * BLK, N1 - (bj + 1) * BLK
        bb = ','.join('%.7f' % v for v in (B.LAT0 + n0 / B.MY, B.LON0 + e0 / B.MX, B.LAT0 + (n0 + BLK) / B.MY, B.LON0 + (e0 + BLK) / B.MX))
        L = B.LAY; o = np.asarray(Image.open(io.BytesIO(get(L['ortho'][0], bb, 'image/png'))).convert('RGB'))
        s, t = (T.imread(io.BytesIO(get(L[k][0], bb, 'image/geotiff'))) for k in ('mns', 'mnt'))
        h = np.clip(np.maximum(s - t, 0), 0, 127); h[h < .8] = 0
        r0, c0 = bj * BLK, bi * BLK; ortho[r0:r0 + BLK, c0:c0 + BLK] = o; z[r0:r0 + BLK, c0:c0 + BLK] = np.round(h * 2)   # 0.5 m steps
        return ij
    todo = [(i, j) for j in range(NR) for i in range(NC) if f'{i}_{j}' not in done]; print(len(todo), 'blocks to fetch', flush=True)
    with ThreadPoolExecutor(4) as ex:
        for n, ij in enumerate(ex.map(one, todo)):
            done.add('%d_%d' % ij)
            if n % 10 == 9 or n == len(todo) - 1: ortho.flush(); z.flush(); json.dump(sorted(done), open(f_d, 'w')); print(n + 1, '/', len(todo), flush=True)

def roads():  # drivable OSM roads, 1 m/px over the grid
    im = Image.new('L', (WW, HH)); d = ImageDraw.Draw(im)
    for f in glob.glob(os.path.join(B.ROOT, 'public', 'data', 'c', '*.json')):
        for cl, _, _, p in json.load(open(f))['r']:
            if cl <= 6: d.line([(p[i] - E0, N1 - p[i + 1]) for i in range(0, len(p), 2)], fill=255, width=12)
    return np.asarray(im) > 0

def render():
    ortho, zm = maps('r'); road = roads(); zmax = 127.
    us = [(e * C - n * S) * SC for e in (BE0, BE1) for n in (BN0, BN1)]; vs = [-((n * C + e * S) + z) * K * SC for e in (BE0, BE1) for n in (BN0, BN1) for z in (0, zmax)]
    sx0, sx1, sy0, sy1 = floor(min(us) / SHOT), floor(max(us) / SHOT), floor(min(vs) / SHOT), floor(max(vs) / SHOT); W = SHOT + 2 * PAD
    man = json.load(open(os.path.join(DEST, 'manifest.json'))); sets = {'base': [set(a) for a in man['base']], 'fg': [set(a) for a in man['fg']]}
    for sy in range(sy0, sy1 + 1):
        for sx in range(sx0, sx1 + 1):
            t0 = time.time(); X0, Y0 = sx * SHOT - PAD, sy * SHOT - PAD
            cs = [(e, n) for u in (X0, X0 + W) for v in (Y0, Y0 + W) for zz in (0, zmax) for D in [-v / SC / K - zz] for x in [u / SC] for e, n in [(x * C + D * S, -x * S + D * C)]]
            i0 = max(0, int(min(c[0] for c in cs) - E0)); i1 = min(WW, int(max(c[0] for c in cs) - E0) + 1)
            j0 = max(0, int(N1 - max(c[1] for c in cs))); j1 = min(HH, int(N1 - min(c[1] for c in cs)) + 1)
            if i1 <= i0 or j1 <= j0: continue
            col = np.asarray(ortho[j0:j1, i0:i1]); zw = zm[j0:j1, i0:i1].astype(np.float32) / 2; h, w = zw.shape
            jj, ii = np.mgrid[j0:j1, i0:i1]; e = E0 + ii + .5; n = N1 - jj - .5
            ok = (e >= BE0) & (e <= BE1) & (n >= BN0) & (n <= BN1)
            if not ok.any(): continue
            zp = np.pad(zw, 1, mode='edge'); zmn = zw.copy()
            for y in range(3):
                for x in range(3): zmn = np.minimum(zmn, zp[y:y + h, x:x + w])
            dz = zw - zmn
            U = np.floor((e * C - n * S) * SC).astype(np.int32) - X0; Dp = (n * C + e * S).astype(np.float32)
            def smp(m, zz, c):
                v = np.floor(-(Dp[m] + zz) * K * SC).astype(np.int32) - Y0; u = U[m]; g = (u >= 0) & (u < W) & (v >= 0) & (v < W)
                return v[g] * W + u[g], (Dp[m] - zz)[g], c[g], zz[g]
            parts = [smp(ok, zw[ok], col[ok])]
            wall = ok & (dz > .5); wz, wd, wc, wu, wp = zw[wall], dz[wall], col[wall], U[wall], Dp[wall]
            for s in range(1, int(wd.max()) + 1 if wall.any() else 1):
                k = wd >= s
                if not k.any(): break
                wz, wd, wc, wu, wp = wz[k], wd[k], wc[k], wu[k], wp[k]
                zz = wz - s; v = np.floor(-(wp + zz) * K * SC).astype(np.int32) - Y0; g = (wu >= 0) & (wu < W) & (v >= 0) & (v < W)
                parts.append((v[g] * W + wu[g], (wp - zz)[g], (wc[g] * .62).astype(np.uint8), zz[g]))
            idx, key, cc, zs = (np.concatenate([p[q] for p in parts]) for q in range(4))
            o = np.argsort(-key, kind='stable'); img = np.zeros((W * W, 4), np.float32); hit = np.zeros(W * W, bool)
            img[idx[o], :3] = cc[o]; img[idx[o], 3] = zs[o]; hit[idx[o]] = True
            if not hit.any(): continue
            img, hit = B.fill(img.reshape(W, W, 4), hit.reshape(W, W))
            img = img[PAD:PAD + SHOT, PAD:PAD + SHOT]; hit = hit[PAD:PAD + SHOT, PAD:PAD + SHOT]
            if not hit.any(): continue
            rgba = np.dstack([np.clip(img[..., :3], 0, 255).astype(np.uint8), hit.astype(np.uint8) * 255])
            uu, vv = np.meshgrid(np.arange(SHOT) + sx * SHOT, np.arange(SHOT) + sy * SHOT)
            xi = (uu + .5) / SC; D = -((vv + .5) / SC) / K; ge = xi * C + D * S; gn = -xi * S + D * C
            ri = np.floor(ge - E0).astype(int); rj = np.floor(N1 - gn).astype(int); inb = (ri >= 0) & (ri < WW) & (rj >= 0) & (rj < HH)
            onroad = np.zeros((SHOT, SHOT), bool); onroad[inb] = road[rj[inb], ri[inb]]
            fa = hit & (img[..., 3] > B.FGZ) & onroad; frgba = rgba.copy(); frgba[..., 3] = fa * 255
            for im, fg, al in ((rgba, False, hit), (frgba, True, fa)):
                I = Image.fromarray(im)
                for j in range(SHOT // TS):
                    for i in range(SHOT // TS):
                        box = (i * TS, j * TS, (i + 1) * TS, (j + 1) * TS)
                        if not al[box[1]:box[3], box[0]:box[2]].any(): continue
                        tx, ty = sx * SHOT // TS + i, sy * SHOT // TS + j; p = B.path(2, tx, ty, fg); t = I.crop(box)
                        if os.path.exists(p): t = Image.alpha_composite(t, Image.open(p).convert('RGBA'))   # keep existing (centre) pixels on top
                        B.save(t, 2, tx, ty, fg); sets['fg' if fg else 'base'][2].add(f'{tx}_{ty}')
            print(f'shot {sx},{sy} {time.time() - t0:.0f}s', flush=True)
    for L in range(3, LEVELS):   # coarser levels, rebuilt from the level below
        for kind, fg in (('base', False), ('fg', True)):
            for px, py in {(int(a) >> 1, int(b) >> 1) for a, b in (s.split('_') for s in sets[kind][L - 1])}:
                big = Image.new('RGBa', (2 * TS, 2 * TS))
                for dj in (0, 1):
                    for di in (0, 1):
                        if f'{2 * px + di}_{2 * py + dj}' in sets[kind][L - 1]: big.paste(Image.open(B.path(L - 1, 2 * px + di, 2 * py + dj, fg)).convert('RGBA').convert('RGBa'), (di * TS, dj * TS))
                B.save(big.resize((TS, TS), Image.BOX).convert('RGBA'), L, px, py, fg); sets[kind][L].add(f'{px}_{py}')
    patch(sets['base'])
    man['region'] = {'e0': round(BE0), 'e1': round(BE1), 'n0': round(BN0), 'n1': round(BN1)}
    for kind in ('base', 'fg'): man[kind] = [sorted(s) for s in sets[kind]]
    json.dump(man, open(os.path.join(DEST, 'manifest.json'), 'w'), separators=(',', ':'))
    print('tiles per level', [len(s) for s in sets['base']], 'fg', [len(s) for s in sets['fg']])

def patch(base):  # centre tiles on the photo's edge are partly transparent: put the upscaled 1 px/m ancestor under them
    for L in (0, 1):
        d = 2 - L
        for k in base[L]:
            x, y = map(int, k.split('_')); p = B.path(L, x, y, False); t = Image.open(p).convert('RGBA')
            if t.getchannel('A').getextrema()[0] == 255: continue
            a = Image.open(B.path(2, x >> d, y >> d, False)).convert('RGBA'); w = TS >> d
            a = a.crop(((x - ((x >> d) << d)) * w, (y - ((y >> d) << d)) * w, (x - ((x >> d) << d) + 1) * w, (y - ((y >> d) << d) + 1) * w)).resize((TS, TS), Image.NEAREST)
            B.save(Image.alpha_composite(a, t), L, x, y, False)

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if cmd in ('fetch', 'all'): fetch()
    if cmd in ('render', 'all'): render()
    if cmd == 'patch': patch([set(a) for a in json.load(open(os.path.join(DEST, 'manifest.json')))['base']])
