#!/usr/bin/env python3
"""IGN photo layer: renders the site's own camera (15 deg rotation, 45 deg tilt, 4 px/m = 0.25 m/px) from
IGN BD ORTHO + LiDAR HD (MNS/MNT) and publishes a sparse 512 px tile pyramid into public/data/iso/.

  python3 tools/iso/build_iso.py fetch    # download IGN WMS blocks into tools/iso/cache
  python3 tools/iso/build_iso.py render   # 2048 px shots (+ foreground occluder shots) into tools/iso/out
  python3 tools/iso/build_iso.py tiles [--src DIR]  # cut shots (or AI redraws of them, same names) into the pyramid
  python3 tools/iso/build_iso.py all

Needs: numpy pillow tifffile. Data (c) IGN, Licence Ouverte.
"""
import os, sys, json, glob, time, urllib.request
from math import cos, sin, radians, sqrt
import numpy as np, tifffile as T
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None

LAT0, LON0 = 43.6045, 1.444                       # same local frame as scripts/common.mjs
MX, MY = 111320 * cos(radians(LAT0)), 110950
R = 1000                                          # covered area: e,n in [-R, R] metres around the Capitole
PX, SC0, TS, SHOT, PAD = 0.25, 4, 512, 2048, 16   # m/px, px per metre, tile, shot, shot margin
LEVELS = 5                                        # 4, 2, 1, 0.5, 0.25 px per metre
ZMAX, FGZ = 130, 3.5                              # height cap; min height (m) of a surface that hides cars
C, S, K = cos(radians(15)), sin(radians(15)), sqrt(.5)
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..')
CACHE, OUT, DEST = os.path.join(HERE, 'cache'), os.path.join(HERE, 'out'), os.path.join(ROOT, 'public', 'data', 'iso')
N = int(2 * R / PX); BLK = 1000; NB = 2 * R // BLK
WMS = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:4326'
LAY = {'ortho': ('HR.ORTHOIMAGERY.ORTHOPHOTOS', 4000, 'image/png', 'png'),
       'mns': ('IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93', 2000, 'image/geotiff', 'tif'),
       'mnt': ('IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93', 2000, 'image/geotiff', 'tif')}
for d in (CACHE, OUT, DEST): os.makedirs(d, exist_ok=True)

def fetch():
    for bi in range(NB):
        for bj in range(NB):
            e0, n0 = -R + bi * BLK, -R + bj * BLK
            bb = ','.join('%.7f' % v for v in (LAT0 + n0 / MY, LON0 + e0 / MX, LAT0 + (n0 + BLK) / MY, LON0 + (e0 + BLK) / MX))
            for k, (layer, sz, fmt, ext) in LAY.items():
                f = os.path.join(CACHE, f'{k}_{bi}_{bj}.{ext}')
                if os.path.exists(f): continue
                url = f'{WMS}&LAYERS={layer}&BBOX={bb}&WIDTH={sz}&HEIGHT={sz}&FORMAT={fmt}'
                for a in range(5):
                    try:
                        data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'pixel-toulouse'}), timeout=300).read()
                        if len(data) < 5000: raise IOError(data[:200])
                        open(f, 'wb').write(data); print('fetched', f, len(data) >> 20, 'MB'); break
                    except Exception as ex: print('retry', f, ex); time.sleep(3)
                else: sys.exit('fetch failed ' + f)

def up(a, n): return np.asarray(Image.fromarray(a.astype(np.float32), 'F').resize((n, n), Image.BILINEAR))

def mosaic():
    ortho = np.zeros((N, N, 3), np.uint8); z = np.zeros((N, N), np.float32)
    for bi in range(NB):
        for bj in range(NB):
            r0, c0 = N - (bj + 1) * 4000, bi * 4000
            ortho[r0:r0 + 4000, c0:c0 + 4000] = np.asarray(Image.open(os.path.join(CACHE, f'ortho_{bi}_{bj}.png')).convert('RGB'))
            s, t = (T.imread(os.path.join(CACHE, f'{k}_{bi}_{bj}.tif')) for k in ('mns', 'mnt'))
            z[r0:r0 + 4000, c0:c0 + 4000] = up(s, 4000) - up(t, 4000)
    z = np.maximum(z, 0); z[z < .8] = 0; return ortho, np.minimum(z, ZMAX)   # height above terrain; ground noise flattened

def roads():  # OSM roads (drivable classes) at 1 m/px: where cars can be, plus margin for the sprite
    im = Image.new('L', (2 * R, 2 * R)); d = ImageDraw.Draw(im)
    for f in glob.glob(os.path.join(ROOT, 'public', 'data', 'c', '*.json')):
        for cl, _, _, p in json.load(open(f))['r']:
            if cl <= 6: d.line([(p[i] + R, R - p[i + 1]) for i in range(0, len(p), 2)], fill=255, width=12)
    return np.asarray(im) > 0

def fill(a, hit, passes=2):  # close pinholes: empty pixels with >= 5 of 8 neighbours set take their mean
    h, w = hit.shape
    for _ in range(passes):
        ap = np.pad(a * hit[..., None], ((1, 1), (1, 1), (0, 0))); hp = np.pad(hit, 1).astype(np.float32)
        acc = sum(ap[y:y + h, x:x + w] for y in range(3) for x in range(3)); cnt = sum(hp[y:y + h, x:x + w] for y in range(3) for x in range(3))
        m = ~hit & (cnt >= 5); a[m] = acc[m] / cnt[m, None]; hit = hit | m
    return a, hit

def shot_range(zmax):
    us, vs = [], []
    for e in (-R, R):
        for n in (-R, R):
            for z in (0, zmax):
                us.append((e * C - n * S) * SC0); vs.append(-((n * C + e * S) + z) * K * SC0)
    return (int(np.floor(min(us) / SHOT)), int(np.floor(max(us) / SHOT))), (int(np.floor(min(vs) / SHOT)), int(np.floor(max(vs) / SHOT)))

def render():
    ortho, z = mosaic(); road = roads(); zmax = float(z.max()); print('zmax', zmax)
    (sx0, sx1), (sy0, sy1) = shot_range(zmax); W = SHOT + 2 * PAD
    for sy in range(sy0, sy1 + 1):
        for sx in range(sx0, sx1 + 1):
            fo = os.path.join(OUT, f'shot_{sx}_{sy}.png')
            if os.path.exists(fo): continue
            t0 = time.time(); X0, Y0 = sx * SHOT - PAD, sy * SHOT - PAD
            cs = [(e, n) for u in (X0, X0 + W) for v in (Y0, Y0 + W) for zz in (0, zmax) for D in [-v / SC0 / K - zz] for x in [u / SC0] for e, n in [(x * C + D * S, -x * S + D * C)]]
            i0 = max(0, int((min(c[0] for c in cs) + R) / PX)); i1 = min(N, int((max(c[0] for c in cs) + R) / PX) + 1)
            j0 = max(0, int((R - max(c[1] for c in cs)) / PX)); j1 = min(N, int((R - min(c[1] for c in cs)) / PX) + 1)
            if i1 <= i0 or j1 <= j0: continue
            col = ortho[j0:j1, i0:i1]; zw = z[j0:j1, i0:i1]; h, w = zw.shape
            zp = np.pad(zw, 1, mode='edge'); zmn = zw.copy()
            for y in range(3):
                for x in range(3): zmn = np.minimum(zmn, zp[y:y + h, x:x + w])
            dz = zw - zmn
            jj, ii = np.mgrid[j0:j1, i0:i1]; e = -R + (ii + .5) * PX; n = R - (jj + .5) * PX
            U = np.floor((e * C - n * S) * SC0).astype(np.int32) - X0; Dp = (n * C + e * S).astype(np.float32)
            def smp(m, zz, c, f=1.):
                v = np.floor(-(Dp[m] + zz) * K * SC0).astype(np.int32) - Y0; u = U[m]; ok = (u >= 0) & (u < W) & (v >= 0) & (v < W)
                return v[ok] * W + u[ok], (Dp[m] - zz)[ok], (c[ok] * f), zz[ok] if zz.ndim else np.full(ok.sum(), zz)
            allm = np.ones((h, w), bool); parts = [smp(allm, zw[allm], col[allm])]
            wall = dz > .5; wz = zw[wall]; wd = dz[wall]; wc = col[wall]; wu = U[wall]; wp = Dp[wall]
            for s in range(1, int(wd.max() / PX) + 1 if wall.any() else 1):
                k = wd >= s * PX
                if not k.any(): break
                wz, wd, wc, wu, wp = wz[k], wd[k], wc[k], wu[k], wp[k]   # only columns still tall enough
                zz = wz - s * PX; v = np.floor(-(wp + zz) * K * SC0).astype(np.int32) - Y0; ok = (wu >= 0) & (wu < W) & (v >= 0) & (v < W)
                parts.append((v[ok] * W + wu[ok], (wp - zz)[ok], (wc[ok] * .62).astype(np.uint8), zz[ok]))
            idx = np.concatenate([p[0] for p in parts]); key = np.concatenate([p[1] for p in parts]); cc = np.concatenate([p[2] for p in parts]); zs = np.concatenate([p[3] for p in parts])
            o = np.argsort(-key, kind='stable')  # far first, nearer samples overwrite
            img = np.zeros((W * W, 4), np.float32); hit = np.zeros(W * W, bool)
            img[idx[o], :3] = cc[o]; img[idx[o], 3] = zs[o]; hit[idx[o]] = True
            if not hit.any(): continue
            img, hit = fill(img.reshape(W, W, 4), hit.reshape(W, W))
            img = img[PAD:PAD + SHOT, PAD:PAD + SHOT]; hit = hit[PAD:PAD + SHOT, PAD:PAD + SHOT]
            if not hit.any(): continue
            rgba = np.dstack([np.clip(img[..., :3], 0, 255).astype(np.uint8), hit.astype(np.uint8) * 255])
            # occluders: surfaces taller than a car whose "road behind" (ground point on the same screen pixel) is a drivable road
            uu, vv = np.meshgrid(np.arange(SHOT) + sx * SHOT, np.arange(SHOT) + sy * SHOT)
            xi = (uu + .5) / SC0; yi = (vv + .5) / SC0; D = -yi / K; ge = xi * C + D * S; gn = -xi * S + D * C
            ri = np.floor(ge + R).astype(int); rj = np.floor(R - gn).astype(int); inb = (ri >= 0) & (ri < 2 * R) & (rj >= 0) & (rj < 2 * R)
            onroad = np.zeros((SHOT, SHOT), bool); onroad[inb] = road[rj[inb], ri[inb]]
            fg = hit & (img[..., 3] > FGZ) & onroad; frgba = rgba.copy(); frgba[..., 3] = fg * 255
            Image.fromarray(frgba).save(os.path.join(OUT, f'fg_{sx}_{sy}.png'))
            Image.fromarray(rgba).save(fo); print(f'shot {sx},{sy}  {time.time() - t0:.0f}s  fg {fg.mean() * 100:.1f}%', flush=True)

def tiles(src=None):
    base, fgs = [set() for _ in range(LEVELS)], [set() for _ in range(LEVELS)]
    for f in sorted(glob.glob(os.path.join(OUT, 'shot_*.png'))):
        sx, sy = map(int, os.path.basename(f)[5:-4].split('_'))
        a = Image.open(f).convert('RGBA'); alpha = np.asarray(a)[..., 3]
        if src and os.path.exists(os.path.join(src, os.path.basename(f))):  # AI redraw: keep our alpha footprint
            b = Image.open(os.path.join(src, os.path.basename(f))).convert('RGB').resize((SHOT, SHOT), Image.LANCZOS); a = Image.merge('RGBA', (*b.split(), Image.fromarray(alpha)))
        fgi = Image.open(os.path.join(OUT, 'fg_' + os.path.basename(f)[5:])).convert('RGBA'); fa = np.asarray(fgi)[..., 3]
        if src:  # foreground pixels take the redrawn colours
            fgi = Image.merge('RGBA', (*a.split()[:3], fgi.split()[3]))
        for j in range(SHOT // TS):
            for i in range(SHOT // TS):
                tx, ty = sx * SHOT // TS + i, sy * SHOT // TS + j; box = (i * TS, j * TS, (i + 1) * TS, (j + 1) * TS)
                if alpha[box[1]:box[3], box[0]:box[2]].any():
                    save(a.crop(box), 0, tx, ty, False); base[0].add((tx, ty))
                if fa[box[1]:box[3], box[0]:box[2]].any():
                    save(fgi.crop(box), 0, tx, ty, True); fgs[0].add((tx, ty))
    for L in range(1, LEVELS):
        for sets, fg in ((base, False), (fgs, True)):
            for (px, py) in {(x >> 1, y >> 1) for x, y in sets[L - 1]}:
                big = Image.new('RGBa', (2 * TS, 2 * TS))
                for dj in (0, 1):
                    for di in (0, 1):
                        if (2 * px + di, 2 * py + dj) in sets[L - 1]:
                            big.paste(Image.open(path(L - 1, 2 * px + di, 2 * py + dj, fg)).convert('RGBA').convert('RGBa'), (di * TS, dj * TS))
                save(big.resize((TS, TS), Image.BOX).convert('RGBA'), L, px, py, fg); sets[L].add((px, py))
    man = {'tile': TS, 's0': SC0, 'levels': LEVELS, 'region': {'e0': -R, 'e1': R, 'n0': -R, 'n1': R},
           'base': [sorted(f'{x}_{y}' for x, y in s) for s in base], 'fg': [sorted(f'{x}_{y}' for x, y in s) for s in fgs]}
    json.dump(man, open(os.path.join(DEST, 'manifest.json'), 'w'), separators=(',', ':'))
    print('tiles per level', [len(s) for s in base], 'fg', [len(s) for s in fgs])

def path(L, x, y, fg): os.makedirs(os.path.join(DEST, str(L)), exist_ok=True); return os.path.join(DEST, str(L), f'{x}_{y}{"_f" if fg else ""}.webp')
def save(im, L, x, y, fg):
    if fg: im.save(path(L, x, y, fg), lossless=True, quality=100, method=4)
    else: im.save(path(L, x, y, fg), quality=82, method=4)

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if cmd in ('fetch', 'all'): fetch()
    if cmd in ('render', 'all'): render()
    if cmd in ('tiles', 'all'): tiles(sys.argv[sys.argv.index('--src') + 1] if '--src' in sys.argv else None)
