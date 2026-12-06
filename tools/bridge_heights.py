#!/usr/bin/env python3
"""Replaces the bridge flag (1) of road segments in public/data/c/*.json by the deck height (m above ground, median of
LiDAR HD MNS-MNT along the segment) so the photo view can lift cars onto bridges. Run after `npm run build` (idempotent: rebuild resets it).
Needs the memmaps of `python3 tools/iso/build_iso_wide.py fetch`."""
import os, sys, json, glob
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'iso'))
import build_iso_wide as W
_, zm = W.maps('r'); n = 0; hs = []
for f in glob.glob(os.path.join(W.B.ROOT, 'public', 'data', 'c', '*.json')):
    c = json.load(open(f)); ch = False
    for r in c['r']:
        if not r[2]: continue
        p = np.array(r[3], float).reshape(-1, 2); s = []
        for a, b in zip(p[:-1], p[1:]):
            k = max(2, int(np.hypot(*(b - a))))
            for t in np.linspace(0, 1, k):
                e, nn = a + (b - a) * t; x, y = int(e - W.E0), int(W.N1 - nn)
                if 0 <= x < W.WW and 0 <= y < W.HH: s.append(zm[y, x] / 2)
        h = float(np.median(s)) if s else 0; v = round(min(h, 40), 1) if h >= 2 else 1
        if r[2] != v: r[2] = v; ch = True
        n += 1; hs.append(v)
    if ch: json.dump(c, open(f, 'w'), separators=(',', ':'))
print('bridge segments', n, 'median deck', np.median(hs), 'unknown', sum(h == 1 for h in hs))

# elevated metro: deck height per chain (median LiDAR height along the track) -> metro.json (z per vertex) and the k=2 lines of the chunks
mp = os.path.join(W.B.ROOT, 'public', 'data', 'metro.json'); chains = json.load(open(mp)); hv = {}
def lidar(p):
    s = []
    for a, b in zip(p[:-1], p[1:]):
        for t in np.linspace(0, 1, max(2, int(np.hypot(*(b - a))))):
            e, nn = a + (b - a) * t; x, y = int(e - W.E0), int(W.N1 - nn)
            if 0 <= x < W.WW and 0 <= y < W.HH: s.append(zm[y, x] / 2)
    return float(np.median(s)) if s else 0
for c in chains:
    p = np.array(c['p'], float).reshape(-1, 2); h = lidar(p); h = round(min(h, 20), 1) if h >= 3 else 8
    c['z'] = [h if z else 0 for z in c['z']]
    for q in p: hv[f'{round(q[0], 1)},{round(q[1], 1)}'] = h
json.dump(chains, open(mp, 'w'), separators=(',', ':')); print('metro chain deck heights', sorted(set(hv.values())))
for f in glob.glob(os.path.join(W.B.ROOT, 'public', 'data', 'c', '*.json')):
    c = json.load(open(f)); ch = False
    for l in c['l']:
        if l[0] == 2:
            v = hv.get(f'{round(l[2][0], 1)},{round(l[2][1], 1)}')
            if v and l[1] != v: l[1] = v; ch = True
    if ch: json.dump(c, open(f, 'w'), separators=(',', ':'))
