"""Menu drone. usage: build-music.py <dark_ambient_drone_loop.flac> <out.mp3>

Source: "dark ambient drone" by Tsorthan Grove, CC0,
https://opengameart.org/content/dark-ambient-drone
Makes a seamless loop, adds upper harmonics so phone speakers can play it, and
pads both ends so the player can loop inside the file (see music() in audio.js).
"""
import subprocess, sys, numpy as np
SR, LOOP, PAD, FADE = 44100, 72.0, 0.5, 8.0
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', sys.argv[1], '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
a = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
L, F, P = int(LOOP * SR), int(FADE * SR), int(PAD * SR)
# loudest, steadiest stretch
e = np.convolve((a.mean(1) ** 2)[::SR // 10], np.ones(int((LOOP + FADE) * 10)), 'valid')
a = a[int(e.argmax()) * (SR // 10):][:L + F]
def band(x, lo, hi):
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR); S = np.fft.rfft(x, axis=0)
    w = np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) * np.clip((hi * 1.4 - f) / (hi * 0.4), 0, 1)
    return np.fft.irfft(S * w[:, None], n, axis=0)
a /= np.abs(a).max()
low, mid = band(a, 34, 240), band(a, 240, 5000)
warm = band(np.tanh(4.5 * band(a, 70, 400)), 240, 1800)  # harmonics of the bass, for small speakers
x = 0.8 * low + 2.2 * mid + 0.2 * warm
t = np.linspace(0, np.pi / 2, F)[:, None]
loop = x[:L].copy(); loop[:F] = x[:F] * np.sin(t) + x[L:L + F] * np.cos(t)  # equal-power join
out = np.concatenate([loop[-P:], loop, loop[:P]]); out *= 0.7 / np.abs(out).max()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '112k', sys.argv[2]], input=out.astype(np.float32).tobytes(), check=True)
