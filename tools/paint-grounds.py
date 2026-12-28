#!/usr/bin/env python3
"""Paints the tiling snow, sand and heather surfaces (public/assets/terrain).
usage: paint-grounds.py <output folder>   needs numpy, scipy, pillow"""
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates
N = 512; S = 2 * N  # painted at twice the size, then reduced
yy, xx = np.mgrid[0:S, 0:S].astype(float) / S
def wn(r, cx, cy=None):  # tiling smooth noise, 0..1
    cy = cy or cx; g = r.random((cy, cx)); return map_coordinates(g, [yy * cy, xx * cx], order=3, mode='grid-wrap')
def fbm(r, c, o=4): return sum(wn(r, c * 2 ** k) * 0.5 ** k for k in range(o)) / sum(0.5 ** k for k in range(o))
def rgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
def ramp(t, cols):
    t = np.clip(t, 0, 0.9999) * (len(cols) - 1); i = t.astype(int); f = (t - i)[..., None]; c = np.array([rgb(q) for q in cols]); return c[i] * (1 - f) + c[i + 1] * f
def lit(h, k):  # light from the upper left
    h = gaussian_filter(h, 2.2, mode='wrap'); return (np.roll(h, -3, 1) - np.roll(h, 3, 1) + np.roll(h, -3, 0) - np.roll(h, 3, 0)) * k
def steps(t, n, keep=0.5): return np.round(t * n) / n * keep + t * (1 - keep)  # flat strokes of paint over a soft blend
def save(img, name): Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).resize((N, N), Image.LANCZOS).save(f'{sys.argv[1]}/{name}.jpg', quality=86)
def speck(img, r, n, lo, hi, cols, shade):  # pebbles, lit from the upper left, casting a short shadow
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)); d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, a, q = r.random() * S, r.random() * S, lo + (hi - lo) * r.random() ** 2.5, 0.65 + r.random() * 0.35; c = (rgb(cols[r.integers(len(cols))]) * 255).astype(int)
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                X, Y = x + ox, y + oy
                if not (-20 < X < S + 20 and -20 < Y < S + 20): continue
                d.ellipse([X - a + a * .5, Y - a * q + a * .5, X + a + a * .5, Y + a * q + a * .5], fill=tuple((rgb(shade) * 255).astype(int)))
                d.ellipse([X - a, Y - a * q, X + a, Y + a * q], fill=tuple(c)); d.ellipse([X - a * .7, Y - a * q * .75, X + a * .25, Y + a * q * .1], fill=tuple(np.minimum(255, c * 1.22).astype(int)))
    return np.asarray(im) / 255
# Snow: wind-packed ridges, blue in the hollows, a little sparkle.
r = np.random.default_rng(4); wy = yy * 9 + (fbm(r, 3) - 0.5) * 3.2; g = r.random((9, 5)); ridge = map_coordinates(g, [wy, (xx + (fbm(r, 4) - 0.5) * 0.3) * 5], order=3, mode='grid-wrap')
h = ridge * 0.62 + fbm(r, 5) * 0.5 + fbm(r, 22, 2) * 0.07; t = np.clip(0.62 + lit(h, 6.4) + (h - h.mean()) * 0.8, 0, 1)
img = ramp(steps(t, 9), ['#7f9fc8', '#a3bfdf', '#c6d9ec', '#e2ecf5', '#f6f9fb', '#ffffff']); sp = r.random((S, S)) > 0.99965; sp = gaussian_filter(sp.astype(float), 1.1, mode='wrap')[..., None] * 6
save(img + sp, 'snow')
# Sand: ripples that fork and fade, with grit gathered in the troughs.
r = np.random.default_rng(12); w = (fbm(r, 3) - 0.5) * 2.6 + (fbm(r, 9, 2) - 0.5) * 0.5; ph = (yy * 15 + w + xx * 2) % 1; rip = np.where(ph < 0.68, ph / 0.68, (1 - ph) / 0.32); amp = np.clip((fbm(r, 4) - 0.30) * 3.2, 0.12, 1)
h = rip * amp * 0.34 + fbm(r, 4) * 0.5; t = np.clip(0.5 + lit(h, 2.6) + (fbm(r, 5) - 0.5) * 0.9 + (rip - 0.5) * amp * 0.16, 0, 1)
img = ramp(steps(t, 10), ['#a5794a', '#bb8d59', '#cfa36d', '#dfb983', '#ebcc9b', '#f6dfb6']); save(speck(img, r, 330, 1.6, 9, ['#a98a66', '#c9ab84', '#8f7a63', '#dcc6a2', '#b7703f'], '#8f6a42'), 'sand')
# Heather: low springy tufts, dark at the root, mauve where they flower.
r = np.random.default_rng(31); im = Image.fromarray((ramp(fbm(r, 6), ['#20281a', '#333a22', '#4a4b2b']) * 255).astype(np.uint8)); d = ImageDraw.Draw(im); drift = fbm(r, 3, 2)
tufts = sorted([(r.random() * S, r.random() * S, 26 + r.random() * 34) for _ in range(980)], key=lambda q: q[1]); G = ['#2c3620', '#454f2b', '#626838', '#85814a', '#9c8f5a']; P = ['#3a2a35', '#573f50', '#75566c', '#937088', '#ad8ea2']
for x, y, R in tufts:
    pal = P if (drift[int(y), int(x)] - 0.5) * 0.35 + r.random() > 0.56 else G
    for k in range(34):
        a = -np.pi / 2 + (r.random() - 0.5) * 3.6; L = R * (0.35 + 0.65 * r.random()); f = k / 34; c = pal[min(len(pal) - 1, int(f * len(pal) * (0.75 + 0.35 * r.random())))]; c = tuple((np.clip(rgb(c) * (0.86 + 0.28 * r.random()), 0, 1) * 255).astype(int))
        x0, y0 = x + (r.random() - 0.5) * R * 0.5, y + (r.random() - 0.5) * R * 0.3; x1, y1 = x0 + np.cos(a) * L, y0 + np.sin(a) * L * 0.8
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if -60 < x1 + ox < S + 60 and -60 < y1 + oy < S + 60:
                    d.line([x0 + ox, y0 + oy, x1 + ox, y1 + oy], fill=c, width=3 + int(3 * (1 - f)))
                    if f > 0.45: q = 2.2 + 3.2 * r.random(); d.ellipse([x1 + ox - q, y1 + oy - q, x1 + ox + q, y1 + oy + q], fill=c)
save(np.asarray(im) / 255, 'heath')
