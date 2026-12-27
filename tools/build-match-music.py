"""Match and victory music. usage: build-match-music.py <Insistent.ogg> <horde_war_drums.wav> <menuDrone.mp3> <out dir>

"Insistent: background loop" by yd, CC0, https://opengameart.org/content/insistent-background-loop
"Horde War Drums loop" by William Hector, CC0, https://opengameart.org/content/horde-war-drums-loop
Prints the loop length for TUNES in audio.js.
"""
import subprocess, sys, numpy as np
SR = 44100
def load(p): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).reshape(-1, 2).astype(np.float64)
def save(x, p, rate): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, p], input=x.astype(np.float32).tobytes(), check=True)
def band(x, lo, hi):
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR); S = np.fft.rfft(x, axis=0)
    return np.fft.irfft(S * (np.clip((f - lo * 0.7) / (lo * 0.3), 0, 1) * np.clip((hi * 1.4 - f) / (hi * 0.4), 0, 1))[:, None], n, axis=0)
def untap(x, lo=450, n=2048, h=512):
    # Flatten the little knocks: in a sniper game they pass for the enemy handling their rifle.
    w = np.hanning(n + 1)[:-1]; m = np.pad(x[:, 0], n); F = np.fft.rfft(np.lib.stride_tricks.sliding_window_view(m, n)[::h] * w, axis=1)
    M = np.abs(F); r = 60; P = np.pad(M, ((r, r), (0, 0)), 'reflect'); mid = np.array([np.median(P[i:i + 2 * r + 1:3], axis=0) for i in range(len(M))])
    k = np.minimum(1, 1.25 * mid / (M + 1e-9)); k[:, np.fft.rfftfreq(n, 1 / SR) < lo] = 1; f = np.fft.irfft(F * k, n, axis=1) * w; y = np.zeros(len(m)); g = np.full(len(m), 1e-9)
    for i, s in enumerate(f): y[i * h:i * h + n] += s; g[i * h:i * h + n] += w * w
    return (y / np.maximum(g, 0.2))[n:n + len(x), None]
a = load(sys.argv[1]).mean(1, keepdims=True); a /= np.abs(a).max()
loud = np.flatnonzero(np.abs(a[:, 0]) > 0.02); a = a[loud[0]:loud[-1]]
w = SR; env = np.sqrt(np.convolve(a[:, 0] ** 2, np.hanning(w) / np.hanning(w).sum(), 'same')) + 0.03; a *= (0.16 / env ** 0.55)[:, None] / 0.16 ** 0.45  # even out swells and gaps
a = a / np.abs(a).max()
x = 0.8 * band(a, 45, 260) + 1.8 * band(a, 260, 5000) + 0.22 * band(np.tanh(4.5 * band(a, 80, 400)), 260, 1800)  # the last part is for phone speakers
x = untap(x)
F, P = 6 * SR, SR // 2; L = len(x) - F; t = np.linspace(0, np.pi / 2, F)[:, None]
loop = x[:L].copy(); loop[:F] = x[:F] * np.sin(t) + x[L:] * np.cos(t)
y = np.concatenate([loop[-P:], loop, loop[:P]]); save(y * 0.7 / np.abs(y).max(), sys.argv[4] + '/matchTension.mp3', '80k'); print('loop end', round(0.5 + L / SR, 3))

# Victory: the drums over the menu's drone. Five beats lead in under the camera cuts
# (CUTS and HERO in endscene.js), then two rounds of the loop.
beat = 60 / 130 * SR; at = lambda b: int(round(b * beat)); d = load(sys.argv[2]); d = d[:at(32)] / np.abs(d).max()
d = np.vstack([d, np.zeros((at(32) - len(d), 2))]); d = d + 0.5 * band(np.tanh(5 * band(d, 60, 500)), 220, 3200)  # so a phone speaker has something to play
two = np.vstack([d, d])[:at(64)]; two = np.vstack([two, np.zeros((at(64) - len(two), 2))])
g = load(sys.argv[3])[2 * SR:]; g /= np.abs(g).max(); f = 3 * SR; n = at(64); pad = g[:n].copy(); t = np.linspace(0, np.pi / 2, f)[:, None]; pad[:f] = g[:f] * np.sin(t) + g[n:n + f] * np.cos(t)
full = two + 0.3 * pad; lead = full[-at(5):] * np.linspace(0.45, 1, at(5))[:, None]; hit = d[:at(0.45)] * np.linspace(1, 0, at(0.45))[:, None]
for b in (0, 1.5, 3): k = at(b); lead[k:k + len(hit)] += hit[:len(lead) - k] * 0.75
P = SR // 2; y = np.vstack([lead, full, full[:P]]); y = np.tanh(y * 1.3 / np.abs(y).max()); save(y * 0.8 / np.abs(y).max(), sys.argv[4] + '/victory.mp3', '112k')
print('victory loop', round(at(5) / SR + 0.25, 4), round(at(5) / SR + 0.25 + n / SR, 4))
