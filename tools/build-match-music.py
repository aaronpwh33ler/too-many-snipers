"""Match and victory music. usage: build-match-music.py <Insistent.ogg> <Victory1.mp3> <out dir>

"Insistent: background loop" by yd, CC0, https://opengameart.org/content/insistent-background-loop
"Victory theme for RPG" by cynicmusic, CC0, https://opengameart.org/content/victory-theme-for-rpg
Prints the loop length for TUNES in audio.js.
"""
import subprocess, sys, numpy as np
SR = 44100
def load(p): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).reshape(-1, 2).astype(np.float64)
def save(x, p, rate): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, p], input=x.astype(np.float32).tobytes(), check=True)
def band(x, lo, hi):
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR); S = np.fft.rfft(x, axis=0)
    return np.fft.irfft(S * (np.clip((f - lo * 0.7) / (lo * 0.3), 0, 1) * np.clip((hi * 1.4 - f) / (hi * 0.4), 0, 1))[:, None], n, axis=0)
a = load(sys.argv[1]).mean(1, keepdims=True); a /= np.abs(a).max()
loud = np.flatnonzero(np.abs(a[:, 0]) > 0.02); a = a[loud[0]:loud[-1]]
w = SR; env = np.sqrt(np.convolve(a[:, 0] ** 2, np.hanning(w) / np.hanning(w).sum(), 'same')) + 0.03; a *= (0.16 / env ** 0.55)[:, None] / 0.16 ** 0.45  # even out swells and gaps
a = a / np.abs(a).max()
x = 0.8 * band(a, 45, 260) + 1.8 * band(a, 260, 5000) + 0.22 * band(np.tanh(4.5 * band(a, 80, 400)), 260, 1800)  # the last part is for phone speakers
F, P = 6 * SR, SR // 2; L = len(x) - F; t = np.linspace(0, np.pi / 2, F)[:, None]
loop = x[:L].copy(); loop[:F] = x[:F] * np.sin(t) + x[L:] * np.cos(t)
y = np.concatenate([loop[-P:], loop, loop[:P]]); save(y * 0.7 / np.abs(y).max(), sys.argv[3] + '/matchTension.mp3', '80k'); print('loop end', round(0.5 + L / SR, 3))
v = load(sys.argv[2]); v = v * 0.8 / np.abs(v).max(); n = 3 * SR; v[-n:] *= np.linspace(1, 0, n)[:, None] ** 1.5; save(v, sys.argv[3] + '/victory.mp3', '112k')
