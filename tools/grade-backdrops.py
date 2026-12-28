# python3 tools/grade-backdrops.py <out dir>   (run in the folder holding bd_<map>_0.jpg or .png, 1920x1080 renders of the real maps)
# Writes the menu's backdrops <map>.jpg and the small cards <map>_small.jpg.
import os, sys; from PIL import Image, ImageFilter; import numpy as np
# map: shadow tint, highlight tint, gamma, gain, colour, haze in the valley, light at the right, its colour
T = {
    'highlands': ((.66, .8, .94), (1.14, 1.0, .8), 1.22, .9, .74, .22, .17, (1, .84, .6)),
    'canyon': ((.62, .78, .95), (1.12, .98, .78), 1.28, .86, .66, .2, .17, (1, .78, .5)),
    'quarry': ((.7, .72, .84), (1.2, .96, .72), 1.32, .84, .66, .16, .17, (1, .78, .5)),
    'rooftops': ((.66, .76, .94), (1.18, .95, .74), 1.28, .86, .66, .18, .17, (1, .78, .5)),
    'foundry': ((.7, .82, .92), (.98, 1.0, .98), 1.22, .86, .7, .26, .07, (.8, .92, 1)),
    'outpost': ((.7, .86, 1.1), (1.0, .98, .98), 1.4, .82, .78, .12, .1, (1, .84, .74)),
    'neon': ((.86, .84, 1.12), (1.06, .98, 1.04), 1.0, 1.12, .98, .1, .06, (.8, .5, 1)),
    'highsteel': ((.64, .76, .96), (1.18, .97, .74), 1.26, .88, .7, .16, .16, (1, .8, .52)),
    'frontier': ((.74, .68, .84), (1.2, .92, .66), 1.24, .88, .74, .16, .18, (1, .68, .42)),
}
out = sys.argv[1]
for m, (sh, hi, gamma, gain, colour, mist, glow, lamp) in T.items():
    src = next((f'bd_{m}_0.{e}' for e in ('png', 'jpg') if os.path.exists(f'bd_{m}_0.{e}')), None)
    if not src: print('no render of', m); continue
    im = Image.open(src).convert('RGB').resize((1920, 1080), Image.LANCZOS)

    def grade(im, vignette):
        a = np.asarray(im).astype(np.float32) / 255; y = (a * [.3, .59, .11]).sum(-1, keepdims=True)
        a = y + (a - y) * colour; a = np.clip(a, 0, None) ** gamma * gain     # calmer colour, later in the day
        k = np.clip(y * 1.5, 0, 1); a = a * (np.array(sh) * (1 - k) + np.array(hi) * k)
        H, W = a.shape[:2]; v = np.linspace(0, 1, H)[:, None, None]; u = np.linspace(0, 1, W)[None, :, None]
        haze = np.exp(-((v - .36) / .16) ** 2) * mist; a = a * (1 - haze) + np.array(hi) * .62 * haze
        a = 1 - (1 - a) * (1 - np.exp(-(((u - .62) / .42) ** 2 + ((v - .2) / .4) ** 2)) * glow * np.array(lamp))
        if vignette: a = a * (1 - .42 * np.clip(np.hypot((u - .55) * 1.15, (v - .45) * 1.1) - .32, 0, 1) ** 1.2 * 1.6)
        return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))

    # Behind the operative, so slightly out of focus; the card is small, so crisp.
    grade(im.filter(ImageFilter.GaussianBlur(1.6)), True).save(f'{out}/{m}.jpg', quality=80, optimize=True, progressive=True)
    grade(im.resize((320, 180), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1, 60, 2)), False).save(f'{out}/{m}_small.jpg', quality=78, optimize=True)
