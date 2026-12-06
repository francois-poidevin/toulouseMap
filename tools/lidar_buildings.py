#!/usr/bin/env python3
"""Finds buildings missing from the OSM data using LiDAR HD heights (MNS-MNT) + BD ORTHO colours, and writes
data/lidar_buildings.json ([id, {building, height}, flat e/n points]) which scripts/build.mjs merges into the chunks.
Needs the memmaps made by `python3 tools/iso/build_iso_wide.py fetch` (1 m/px over the whole map). Needs numpy opencv-python-headless.

  python3 tools/lidar_buildings.py [--preview e,n,size]
"""
import os, sys, json, glob
import numpy as np, cv2
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'iso'))
import build_iso_wide as W

ROOT = W.B.ROOT; E0, N1, WW, HH = W.E0, W.N1, W.WW, W.HH
HMIN, AMIN, DIL, CORE, MARG = 3.0, 36, 3, 2000, 120   # min height (m), min footprint (m2), OSM dilation (m), block size / margin
ortho, zm = W.maps('r')
def px(p): return np.array([[p[i] - E0, N1 - p[i + 1]] for i in range(0, len(p), 2)], np.float32)

exist = np.zeros((HH, WW), np.uint8); bridge = np.zeros((HH, WW), np.uint8); nosm = 0
for f in glob.glob(os.path.join(ROOT, 'public', 'data', 'c', '*.json')):
    c = json.load(open(f))
    for _, _, _, p in c['b']: cv2.fillPoly(exist, [np.round(px(p)).astype(np.int32)], 1); nosm += 1
    for cl, ow, br, p in c['r']:
        if br: cv2.polylines(bridge, [np.round(px(p)).astype(np.int32)], False, 1, 14)
print('osm buildings', nosm, flush=True)
K3 = np.ones((3, 3), np.uint8); KD = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * DIL + 1, 2 * DIL + 1))
out = []
for by in range(0, HH, CORE):
    for bx in range(0, WW, CORE):
        y0, y1, x0, x1 = max(0, by - MARG), min(HH, by + CORE + MARG), max(0, bx - MARG), min(WW, bx + CORE + MARG)
        z = zm[y0:y1, x0:x1].astype(np.float32) / 2
        if z.max() < HMIN: continue
        rgb = np.asarray(ortho[y0:y1, x0:x1]).astype(np.int16); exg = 2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]
        sd = np.sqrt(np.maximum(cv2.blur(z * z, (3, 3)) - cv2.blur(z, (3, 3)) ** 2, 0)); rough = sd > .9   # tree canopy: very rough height surface
        green = cv2.blur((exg > 14).astype(np.float32), (3, 3)) > .5
        m = (z >= HMIN) & ~green & ~(cv2.blur(rough.astype(np.float32), (3, 3)) > .25)
        m &= ~(cv2.dilate(exist[y0:y1, x0:x1], KD) > 0) & (bridge[y0:y1, x0:x1] == 0)
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, K3)
        n, lab, st, cen = cv2.connectedComponentsWithStats(m, connectivity=4)
        for i in range(1, n):
            a = st[i, cv2.CC_STAT_AREA]; cx, cy = cen[i][0] + x0, cen[i][1] + y0
            if a < AMIN or not (bx <= cx < bx + CORE and by <= cy < by + CORE): continue
            x, y, w, h = st[i, :4]; sub = (lab[y:y + h, x:x + w] == i); zz = z[y:y + h, x:x + w][sub]
            hh = float(np.percentile(zz, 70))
            if hh < HMIN or w > 6 * h + 40 and False: continue
            cs, _ = cv2.findContours(sub.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            c = max(cs, key=cv2.contourArea); ap = cv2.approxPolyDP(c, 1.0, True)[:, 0, :]
            if len(ap) < 3 or cv2.contourArea(ap.astype(np.float32)) < AMIN: continue
            if rough[y:y + h, x:x + w][sub].mean() > .3: continue   # canopy-like: noisy heights
            ex = exg[y:y + h, x:x + w][sub]
            if ex.mean() > 4 or (ex > 10).mean() > .25: continue   # vegetation colour
            if cv2.contourArea(c) / max(1, cv2.contourArea(cv2.convexHull(c))) < .72: continue   # ragged = canopy
            if rgb[y:y + h, x:x + w][sub].mean() < 62: continue   # dark shaded canopy
            solid = a / max(1, cv2.contourArea(ap.astype(np.float32)))
            if solid < .7 and a < 80: continue
            pts = [round(v, 1) for X, Y in ap for v in (E0 + x0 + x + X + .5, N1 - (y0 + y + Y) - .5)]
            ar = cv2.contourArea(ap.astype(np.float32))
            bt = 'house' if ar < 220 and hh < 9 else 'industrial' if ar > 1500 and hh < 14 else 'apartments' if hh >= 12 else 'yes'
            out.append([9_000_000_000 + len(out), {'building': bt, 'height': str(round(hh, 1))}, pts])
    print('row', by, 'x', len(out), flush=True)
json.dump(out, open(os.path.join(ROOT, 'data', 'lidar_buildings.json'), 'w'), separators=(',', ':'))
print('lidar buildings', len(out), 'area km2', sum(abs(cv2.contourArea(px(o[2]))) for o in out) / 1e6)
