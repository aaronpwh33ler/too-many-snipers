#!/usr/bin/env python3
"""Paints the extra tiling rock surfaces (public/assets/terrain/rock2.jpg, rock3.jpg).
usage: paint-rocks.py <output folder>   needs numpy, scipy, pillow"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
N = 512; S = 2 * N  # painted at twice the size, then reduced
yy, xx = np.mgrid[0:S, 0:S].astype(float) / S
def wn(r, cells):  # tiling smooth noise, 0..1
    g = r.random((cells, cells)); return map_coordinates(g, [yy * cells, xx * cells], order=3, mode='grid-wrap')
def fbm(r, c, o=4): return sum(wn(r, c * 2 ** k) * 0.5 ** k for k in range(o)) / sum(0.5 ** k for k in range(o))
def cells(r, n, sx=1, sy=1, warp=0.0):  # tiling Voronoi: id, distance to edge
    px, py = r.random(n), r.random(n); u = xx + warp * (fbm(r, 5) - 0.5); v = yy + warp * (fbm(r, 5) - 0.5)
    d1 = np.full((S, S), 9.0); d2 = d1.copy(); idx = np.zeros((S, S), int); ox = d1.copy(); oy = d1.copy()
    for i in range(n):
        dx = (u - px[i] + 0.5) % 1 - 0.5; dy = (v - py[i] + 0.5) % 1 - 0.5; d = np.hypot(dx * sx, dy * sy); m = d < d1
        d2 = np.where(m, d1, np.minimum(d2, d)); idx[m] = i; ox[m] = dx[m]; oy[m] = dy[m]; d1 = np.where(m, d, d1)
    return idx, d2 - d1, ox, oy
def rgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
def ramp(t, cols):
    t = np.clip(t, 0, 0.9999) * (len(cols) - 1); i = t.astype(int); f = (t - i)[..., None]; c = np.array([rgb(q) for q in cols]); return c[i] * (1 - f) + c[i + 1] * f
def paint(seed, n, sx, sy, warp, cols, crack, chip, tilt, gap):
    r = np.random.default_rng(seed); idx, e, ox, oy = cells(r, n, sx, sy, warp); idx2, e2, ox2, oy2 = cells(r, n * 5, sx, sy, warp * 0.7)
    ang = r.random(n) * 6.283; a2 = r.random(n * 5) * 6.283
    face = r.random(n)[idx] * 0.45 + tilt * (np.cos(ang)[idx] * ox + np.sin(ang)[idx] * oy) * np.sqrt(n)  # each block is a tilted plane
    face += chip * ((r.random(n * 5)[idx2] - 0.5) + 0.8 * (np.cos(a2)[idx2] * ox2 + np.sin(a2)[idx2] * oy2) * np.sqrt(n * 5))
    brush = map_coordinates(r.random((96, 24)), [yy * 96, (xx + 0.12 * np.sin(yy * 12.566)) * 24], order=3, mode='grid-wrap') - 0.5  # dry-brush streaks
    img = ramp(np.round((0.36 + face * 0.5 + brush * 0.16 + (fbm(r, 6) - 0.5) * 0.5) * 9) / 9 * 0.55 + 0.45 * (0.36 + face * 0.5), cols)
    h = np.clip(e / gap, 0, 1); lit = gaussian_filter(h, 2, mode='wrap'); gx = np.roll(lit, -3, 1) - np.roll(lit, 3, 1); gy = np.roll(lit, -3, 0) - np.roll(lit, 3, 0)
    img = img + np.clip(gx + gy, 0, 1)[..., None] * 0.55 * np.array([1, 0.97, 0.9]) - np.clip(-gx - gy, 0, 1)[..., None] * 0.3  # lit upper-left rims, shaded lower-right
    h2 = np.clip(e2 / (gap * 0.45), 0, 1); img = img * (0.86 + 0.14 * h2)[..., None]
    line = np.clip(e / (gap * 0.42) + (fbm(r, 24, 2) - 0.5) * 0.9, 0, 1)[..., None]
    return img * line + rgb(crack) * (1 - line), r, h
def save(img, name): Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).resize((N, N), Image.LANCZOS).save(f'{sys.argv[1]}/{name}.jpg', quality=88)
# 2: layered sandstone. Long flat slabs in warm bands.
img, r, h = paint(8, 34, 0.42, 2.1, 0.10, ['#4f4238', '#7c6650', '#a4876a', '#c4a684', '#dcc4a0'], '#2e2620', 0.32, 0.42, 0.045)
band = map_coordinates(r.random((14, 1)).repeat(2, 1), [((yy + 0.05 * (fbm(r, 3) - 0.5)) % 1) * 14, xx * 0], order=1, mode='grid-wrap'); save(img * (0.84 + 0.3 * band)[..., None], 'rock2')
# 3: dark weathered granite with moss and lichen settling in the cracks.
img, r, h = paint(23, 26, 1, 1.15, 0.13, ['#33352f', '#50534b', '#6e7167', '#8e9084', '#b0b1a3'], '#1c2021', 0.4, 0.5, 0.05)
m = np.clip((fbm(r, 5) - 0.53) * 6 + (1 - h) * 0.55 + (fbm(r, 40, 2) - 0.5) * 1.6, 0, 1)[..., None]; img = img * (1 - m) + ramp(fbm(r, 48, 2) * 1.3 - 0.15, ['#2c3820', '#46562c', '#66753c', '#8b9355']) * m
sp = (np.clip((fbm(r, 70, 2) - 0.72) * 9, 0, 1) * np.clip((fbm(r, 6) - 0.45) * 5, 0, 1))[..., None] * 0.45; img = img * (1 - sp) + rgb('#c2c6a8') * sp; save(img, 'rock3')
