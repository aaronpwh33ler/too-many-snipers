#!/usr/bin/env python3
"""Cuts, layers and levels the CC0 source recordings into public/assets/sfx.

usage: build-sounds.py <folder with the unpacked source packs> <output folder>
Needs ffmpeg, numpy, scipy. Sources are listed in public/assets/sfx/CREDITS.txt.
"""
import glob, os, subprocess, sys, tempfile
import numpy as np
from scipy.signal import butter, sosfilt
SRC, OUT = sys.argv[1:3]
SR = 44100
rng = np.random.default_rng(4)

def load(name, ch=1, start=0, dur=None):
    f = glob.glob(f'{SRC}/**/{name}', recursive=True)[0]
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start)] + (['-t', str(dur)] if dur else []) + ['-i', f, '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).reshape(-1, ch).astype(float)
def filt(x, kind, hz, order=2): return sosfilt(butter(order, hz, kind, fs=SR, output='sos'), x, axis=0)
def norm(x, peak=0.9): return x / (np.abs(x).max() + 1e-9) * peak
def pitch(x, r): i = np.arange(0, len(x) - 1, r); return np.stack([np.interp(i, np.arange(len(x)), c) for c in x.T], 1)
def fade(x, a=0.002, b=0.05):
    x = x.copy(); n, m = int(a * SR), min(int(b * SR), len(x) // 3)
    x[:n] *= np.linspace(0, 1, n)[:, None]; x[-m:] *= np.linspace(1, 0, m)[:, None] ** 2; return x
def trim(x, pre=0.004):  # start right at the attack, drop dead air at the end
    e = np.abs(x).max(1); on = max(0, int(np.argmax(e > e.max() * 0.08)) - int(pre * SR)); off = len(e) - int(np.argmax(e[::-1] > e.max() * 0.012)); return x[on:off]
def attack(x, pre=0.002):
    e = np.abs(x).max(1); return x[max(0, int(np.argmax(e > e.max() * 0.08)) - int(pre * SR)):]
def mix(dur, *layers, ch=1):
    y = np.zeros((int(dur * SR), ch))
    for x, at, g in layers:
        i = int(at * SR); n = min(len(x), len(y) - i); y[i:i + n] += x[:n] * g
    return y
def punch(x, k=0.5, floor=0.004):  # a rifle is one huge spike and a quiet body; bring the body up
    a = np.abs(x).max(1); env = np.empty(len(a)); e = 0.0; fall = np.exp(-1 / (0.035 * SR))
    for i, v in enumerate(a): e = max(v, e * fall); env[i] = e
    env = np.maximum(env / env.max(), floor); return norm(x * (env ** -k)[:, None], 1)
def drive(x, k): return np.tanh(x * k) / np.tanh(k)
def thump(f0, f1, dur, ch=1):
    t = np.arange(int(dur * SR)) / SR; f = f1 + (f0 - f1) * np.exp(-t * 22); return np.repeat((np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 5 / dur))[:, None], ch, 1)
def noise(dur): return rng.standard_normal((int(dur * SR), 1))
def save(name, x, peak=0.9, kbps=80):
    x = norm(fade(x), peak); ch = x.shape[1]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{OUT}/{name}.mp3'], input=x.astype(np.float32).tobytes(), check=True)

# --- Rifles: Mosin-Nagant up close for you, from mid distance for the enemy ---
for i, at in enumerate((1.03, 5.02), 1):
    s = punch(attack(load('M_21P.wav', 2, at - 0.05, 2.7)))
    env = np.exp(-np.arange(len(s)) / SR * 1.5)[:, None]
    save(f'shot{i}', drive(mix(2.6, (norm(s, 1) * env, 0, 0.8), (norm(filt(punch(s, 0.35), 'bandpass', [450, 7000]), 1) * env, 0, 0.9), (thump(105, 42, 0.26, 2), 0.003, 0.3), ch=2), 1.5), 0.95, 128)
t = punch(load('B_24P.wav', 2, 1.36, 3.6), 0.4); save('shotTail', fade(filt(filt(t, 'highpass', 45), 'lowpass', 2600), 0.08, 1.4), 0.8, 112)
for i, at in enumerate((1.14, 6.10, 10.74), 1):
    s = punch(attack(load('M_26P.wav', 1, at - 0.05, 3.1)), 0.42); save(f'far{i}', drive(mix(3.0, (norm(s, 1), 0, 1), (thump(80, 40, 0.35), 0.004, 0.2)), 1.3), 0.9, 80)
# A near miss: the sonic crack, then the air closing behind the bullet.
for i, seed in enumerate((1, 2), 1):
    n = noise(0.5); tt = np.arange(len(n))[:, None] / SR
    snap = filt(noise(0.03), 'highpass', 1800) * np.exp(-np.arange(int(0.03 * SR)) / SR * 260)[:, None]
    head = filt(trim(load('M_21P.wav', 1, 0.98, 0.2)), 'highpass', 900)[:int(0.05 * SR)]
    whizz = filt(n, 'bandpass', [900 + 300 * i, 3600 + 500 * i]) * np.exp(-tt * 13) * np.minimum(1, tt * 60)
    save(f'crack{i}', mix(0.5, (norm(snap, 1), 0, 1), (norm(fade(head, 0.0005, 0.03), 1), 0.001, 0.8), (norm(whizz, 1), 0.012, 0.26)), 0.9)

# --- Working the bolt: lift, pull, push, lock ---
c = lambda n, r=1: norm(pitch(trim(load(n)), r), 1)
save('bolt', mix(1.0, (c('switch4.wav', 0.85), 0, 0.5), (c('metal_hit_05.ogg', 0.8), 0.02, 0.35), (c('metal_sheet_05.ogg', 1.25), 0.17, 0.5), (c('metal_close_01.ogg', 1.15), 0.2, 0.55),
     (c('metal_sheet_05.ogg', 1.05), 0.5, 0.45), (c('metal_hit_01.ogg', 0.8), 0.6, 0.8), (c('wood_hit_08.ogg', 1.3), 0.6, 0.45), (c('switch1.wav', 0.8), 0.71, 0.5)), 0.85, 96)
save('casing', mix(0.7, (c('metal_hit_02.ogg', 1.2), 0, 1), (c('metal_hit_02.ogg', 1.32), 0.13, 0.45), (c('metal_hit_04.ogg', 1.6), 0.21, 0.25), (c('metal_hit_02.ogg', 1.45), 0.27, 0.15)), 0.7)

# --- Feet and body ---
for kind, name in (('Sand', 'dirt'), ('Stone', 'stone')):
    for i, side in enumerate(('L1', 'R1', 'L2', 'R2', 'L3', 'R3'), 1):
        s = norm(trim(load(f'Fantozzi-{kind}{side}.ogg')), 1); s = filt(s, 'lowpass', 5200 if kind == 'Sand' else 7500)
        save(f'{name}{i}', mix(len(s) / SR + 0.02, (s, 0, 1), (thump(95, 60, 0.09), 0.006, 0.28)), 0.8, 64)
for i, n in enumerate(('paper_02.ogg', 'paper_01.ogg'), 1): save(f'cloth{i}', filt(filt(trim(load(n)), 'lowpass', 2300), 'highpass', 180), 0.6, 64)
save('heart', filt(load('heartbeat_slow_0.wav', 1, 0.24, 0.8), 'lowpass', 260) + 0.25 * filt(drive(norm(load('heartbeat_slow_0.wav', 1, 0.24, 0.8), 1), 4), 'bandpass', [90, 420]), 0.9, 64)

# --- Where bullets land ---
hit = lambda: norm(filt(noise(0.05), 'highpass', 1200) * np.exp(-np.arange(int(0.05 * SR)) / SR * 120)[:, None], 1)
save('metalHit1', mix(1.1, (c('metal_07.ogg', 1.2), 0, 0.9), (c('metal_hit_04.ogg'), 0, 0.7), (hit(), 0, 0.5))); save('metalHit2', mix(1.1, (c('metal_10.ogg', 1.3), 0, 0.9), (c('metal_hit_05.ogg'), 0, 0.7), (hit(), 0, 0.5)))
save('woodHit1', mix(0.7, (c('wood_hit_04.ogg', 0.8), 0, 0.9), (c('wood_cracking_02.ogg', 1.2), 0.01, 0.4), (hit(), 0, 0.3))); save('woodHit2', mix(0.7, (c('wood_hit_03.ogg', 0.8), 0, 0.9), (c('wood_cracking_03.ogg', 1.2), 0.01, 0.4), (hit(), 0, 0.3)))
save('stoneHit1', mix(0.8, (c('slam_05.ogg', 1.2), 0, 0.9), (hit(), 0, 0.8), (c('Fantozzi-StoneL1.ogg', 0.8), 0.07, 0.35))); save('stoneHit2', mix(0.8, (c('hit_01.ogg', 0.9), 0, 0.9), (hit(), 0, 0.8), (c('Fantozzi-StoneR2.ogg', 0.8), 0.06, 0.35)))
save('dirtHit1', mix(0.7, (c('slam_04.ogg', 1.1), 0, 0.9), (c('Fantozzi-SandL3.ogg', 0.8), 0.03, 0.6))); save('dirtHit2', mix(0.7, (c('slam_06.ogg', 1.1), 0, 0.8), (c('Fantozzi-SandR1.ogg', 0.8), 0.03, 0.6)))
save('body', drive(mix(0.7, (c('wood_hit_09.ogg', 0.8), 0, 1), (thump(130, 45, 0.3), 0, 0.9), (c('slam_02.ogg', 1.1), 0.004, 0.45), (filt(c('slime_03.ogg'), 'lowpass', 2500), 0.015, 0.3)), 1.5))

# --- Handling and interface ---
save('lock', mix(0.9, (c('metal_close_01.ogg', 0.9), 0, 0.8), (c('wood_hit_08.ogg'), 0.02, 0.6), (c('switch5.wav', 0.8), 0.2, 0.5)))
save('scopeUp', mix(0.45, (c('paper_01.ogg', 1.3), 0, 0.35), (c('switch_01.ogg', 0.9), 0.1, 0.8)), 0.7, 64); save('scopeDown', mix(0.4, (c('switch_01.ogg', 0.75), 0, 0.7), (c('paper_01.ogg', 1.1), 0.03, 0.4)), 0.6, 64)
save('zoom', c('switch_02.ogg', 1.15), 0.7, 64); save('click', c('click3.wav', 0.9), 0.7, 64)
def mallet(f, dur=1.8):
    t = np.arange(int(dur * SR)) / SR; return sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * d) for k, a, d in ((1, 1, 2.4), (2, 0.35, 4), (3.98, 0.18, 9), (0.5, 0.4, 3)))[:, None]
save('win', filt(mix(2.6, (mallet(293.7), 0, 0.7), (mallet(440), 0.13, 0.75), (mallet(587.3, 2.2), 0.26, 0.9), (thump(90, 50, 0.5), 0.26, 0.5)), 'lowpass', 4200), 0.8)
save('lose', filt(mix(2.6, (mallet(220), 0, 0.8), (mallet(174.6), 0.2, 0.8), (mallet(146.8, 2.1), 0.42, 0.9), (thump(70, 40, 0.7), 0.42, 0.7)), 'lowpass', 1800), 0.8)

# --- Beds. Each file is LEN seconds of seamless loop plus 0.45 s run-on past
# the seam, so MP3 padding never lands inside the loop (see LOOP in audio.js). ---
def bed(name, x, length, rms):
    n, f, extra = int(length * SR), int(1.2 * SR), int(0.45 * SR); y = x[:n].copy(); w = np.sqrt(np.linspace(0, 1, f))[:, None]
    y[:f] = x[:f] * w + x[n:n + f] * w[::-1]; y = np.concatenate([y, y[:extra]]); y *= rms / np.sqrt((y ** 2).mean()); y = drive(y, 1) * np.tanh(1)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '64k', f'{OUT}/{name}.mp3'], input=y.astype(np.float32).tobytes(), check=True)
bed('wind', filt(load('wind1.wav', 1, 8, 18), 'highpass', 90), 16, 0.12)
bed('forest', filt(load('Forest_Ambience.mp3', 1, 6, 18), 'highpass', 110), 16, 0.10)
bed('birds', load('birds-isaiah658_0.ogg', 1, 1.0, 22), 20, 0.06)
bed('river', filt(np.concatenate([load('loop_water_02.ogg')] * 2), 'highpass', 120), 7, 0.10)
