// Sound engine: recorded samples (assets/sfx, all CC0; see CREDITS.txt there)
// placed in 3D, run through a valley echo and a limiter.
// Everything is a silent no-op until its file has loaded.
import { settings } from './settings.js';

const FILES = ['shot1', 'shot2', 'shotTail', 'far1', 'far2', 'far3', 'bolt', 'crack1', 'crack2', 'casing',
  'dirt1', 'dirt2', 'dirt3', 'dirt4', 'dirt5', 'dirt6', 'stone1', 'stone2', 'stone3', 'stone4', 'stone5', 'stone6',
  'metalHit1', 'metalHit2', 'woodHit1', 'woodHit2', 'stoneHit1', 'stoneHit2', 'dirtHit1', 'dirtHit2', 'body',
  'lock', 'scopeUp', 'scopeDown', 'zoom', 'cloth1', 'cloth2', 'click', 'heart', 'win', 'lose',
  'wind', 'river', 'birds', 'forest'];
const SOUND_SPEED = 340;
const buf = {};
let ctx = null, master, dry, duck, echo, bed, bedNodes = [], loading = null, lastPick = {};

function ac() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older iOS */ } // play even with the ring switch off
  const limiter = ctx.createDynamicsCompressor();
  Object.entries({ threshold: -10, knee: 8, ratio: 12, attack: 0.002, release: 0.18 }).forEach(([k, v]) => { limiter[k].value = v; });
  master = ctx.createGain(); master.gain.value = settings.volume;
  dry = ctx.createGain(); bed = ctx.createGain(); const bedLevel = ctx.createGain(); bedLevel.gain.value = 0.42; echo = ctx.createConvolver();
  const wet = ctx.createGain(); wet.gain.value = 0.5;
  dry.connect(limiter); bed.connect(bedLevel).connect(limiter); echo.connect(wet).connect(limiter); limiter.connect(master).connect(ctx.destination);
  duck = ctx.createGain(); duck.connect(dry); // music steps back for a shot
  setSpace([2.8, [0.31, 0.62, 1.05, 1.5]]);
  const wake = () => { if (ctx.state !== 'running') ctx.resume(); };
  for (const e of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(e, wake, { passive: true }); // browsers only start sound from a tap
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else ctx.resume(); });
  return ctx;
}

// Echo off the far wall: a soft wash plus a few distinct slaps that get duller.
function setSpace([len, slaps]) { // from the map's own file: seconds of tail, when each slap returns
  const sr = ctx.sampleRate, b = ctx.createBuffer(2, len * sr, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let low = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr; let env = 0.16 * Math.exp(-t * 3.2) * Math.min(1, t * 30);
      slaps.forEach((s, k) => { const u = t - s - ch * 0.013 * (k + 1); if (u > 0) env += 0.5 * Math.pow(0.6, k) * Math.exp(-u * 26); });
      const bright = Math.max(0.05, 0.5 * Math.exp(-t * 2.2)); // air eats the highs first
      low += (Math.random() * 2 - 1 - low) * bright; d[i] = low * env;
    }
  }
  echo.buffer = b;
}

// Sounds nobody recorded: steady rain, a city's low roar, crickets, a generator, boots in dry snow.
function loopOf(sec, shape) { // the end fades into what came before the start, so the seam can't be heard
  const sr = ctx.sampleRate, L = sec * sr | 0, F = sr >> 1, T = 0.3 * sr | 0, x = shape(F + L, sr), b = ctx.createBuffer(1, L + T, sr), d = b.getChannelData(0);
  for (let i = 0; i < L; i++) d[i] = x[F + i];
  for (let k = 0; k < F; k++) d[L - F + k] = d[L - F + k] * Math.sqrt(1 - k / F) + x[k] * Math.sqrt(k / F);
  for (let i = 0; i < T; i++) d[L + i] = d[i];
  return b;
}
const hiss = () => Math.random() * 2 - 1;
function synthesize() {
  const pole = (hz, sr) => 1 - Math.exp(-6.283 * hz / sr);
  buf.rain = loopOf(LOOP.rain, (n, sr) => {
    const x = new Float32Array(n), a = pole(900, sr), b = pole(6500, sr); let lo = 0, hi = 0;
    for (let i = 0; i < n; i++) { const w = hiss(); lo += (w - lo) * a; hi += (w - lo - hi) * b; x[i] = hi * (0.2 + 0.05 * Math.sin(i / sr * 1.3)); }
    for (let k = 0; k < n / sr * 34; k++) { const at = Math.random() * (n - 900) | 0, f = 1400 + Math.random() * 3200, g = 0.03 + Math.random() * 0.07; for (let i = 0; i < 700; i++) x[at + i] += Math.sin(i / sr * 6.283 * f) * Math.exp(-i / 90) * g; }
    return x;
  });
  buf.city = loopOf(LOOP.city, (n, sr) => {
    const x = new Float32Array(n), a = pole(120, sr), b = pole(620, sr); let p = 0, q = 0, r = 0;
    for (let i = 0; i < n; i++) { const w = hiss(), t = i / sr; p += (w - p) * a; q += (p - q) * a; r += (w - r) * b; x[i] = q * (3.4 + 1.2 * Math.sin(t * 0.7)) + r * 0.06 * (1 + 0.6 * Math.sin(t * 0.43 + 1)) + Math.sin(t * 6.283 * 60) * 0.012; }
    return x;
  });
  buf.crickets = loopOf(LOOP.crickets, (n, sr) => { // a handful of them, each with its own pitch and pace
    const x = new Float32Array(n);
    for (let c = 0; c < 6; c++) {
      const f = 4000 + c * 210 + Math.random() * 120, gap = 0.52 + Math.random() * 0.36, amp = 0.3 / (1 + c * 0.75), syll = 3 + (c % 2);
      for (let t = Math.random() * gap; t < n / sr - 0.3; t += gap * (0.94 + Math.random() * 0.12) + (Math.random() < 0.1 ? 1.2 + Math.random() * 1.6 : 0)) for (let k = 0; k < syll; k++) {
        const at = (t + k * 0.034) * sr | 0, m = 0.021 * sr | 0; for (let i = 0; i < m && at + i < n; i++) { const e = Math.sin(i / m * Math.PI); x[at + i] += Math.sin(i / sr * 6.283 * (f - i / m * 90)) * e * e * amp * (0.7 + k * 0.12); }
      }
    }
    return x;
  });
  buf.hum = loopOf(LOOP.hum, (n, sr) => { // a diesel set running somewhere behind the huts
    const x = new Float32Array(n), a = pole(240, sr); let p = 0;
    for (let i = 0; i < n; i++) { const t = i / sr, beat = 0.72 + 0.28 * Math.sin(t * 6.283 * 14); p += (hiss() - p) * a; x[i] = (Math.sin(t * 6.283 * 56) * 0.3 + Math.sin(t * 6.283 * 112 + 1) * 0.16 + Math.sin(t * 6.283 * 168 + 2) * 0.07 + p * 1.3 * beat) * (0.9 + 0.1 * Math.sin(t * 0.9)); }
    return x;
  });
  for (let v = 1; v <= 5; v++) { // heel, then toe: a few dozen grains breaking under each
    const sr = ctx.sampleRate, n = 0.34 * sr | 0, b = buf['snow' + v] = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), a = pole(4600, sr); let lo = 0;
    for (const [t0, len, k] of [[0.004, 0.07, 46], [0.1 + Math.random() * 0.03, 0.09, 58]]) for (let g = 0; g < k; g++) {
      const at = (t0 + Math.random() ** 1.4 * len) * sr | 0, m = (0.0012 + Math.random() * 0.004) * sr, amp = (0.25 + Math.random() * 0.75) * (1 - g / k * 0.5);
      for (let i = 0; i < m * 5 && at + i < n; i++) d[at + i] += hiss() * amp * Math.exp(-i / m);
    }
    for (let i = 0; i < n; i++) { lo += (d[i] - lo) * a; d[i] = lo * 0.75 * Math.min(1, (n - i) / 900); }
  }
}

export const isSilent = () => !ctx || ctx.state !== 'running';
export function preload() {
  const c = ac();
  if (!loading) synthesize();
  return loading ||= Promise.all(FILES.map(async (n) => {
    try { buf[n] = await c.decodeAudioData(await (await fetch(`./assets/sfx/${n}.mp3`)).arrayBuffer()); } catch (e) { /* that one stays silent */ }
  }));
}
export function setVolume(v) { if (ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.03); }

// Random take, never the same one twice running.
function pick(base, n) {
  let k; do { k = 1 + ((Math.random() * n) | 0); } while (n > 1 && k === lastPick[base]);
  lastPick[base] = k; return base + k;
}

function play(name, { gain = 1, rate = 1, vary = 0, delay = 0, at = null, lowpass = 0, wet = 0 } = {}) {
  if (!buf[name] || settings.volume <= 0 || ctx.state !== 'running') return null;
  const t = ctx.currentTime + delay, src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf[name]; src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 2 * vary); g.gain.value = gain;
  let out = src.connect(g);
  if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; out = out.connect(f); }
  if (at) {
    const p = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1e6, positionX: at.x, positionY: at.y, positionZ: at.z }); // direction only; loudness is set by hand
    out = out.connect(p);
  }
  out.connect(dry);
  if (wet) { const w = ctx.createGain(); w.gain.value = wet; out.connect(w).connect(echo); }
  src.start(t);
  return src;
}

/** Put the ears where the camera is. */
export function listen(cam) {
  if (!ctx) return;
  const l = ctx.listener, e = cam.matrixWorld.elements, v = { positionX: e[12], positionY: e[13], positionZ: e[14], forwardX: -e[8], forwardY: -e[9], forwardZ: -e[10], upX: e[4], upY: e[5], upZ: e[6] };
  if (l.positionX) for (const k in v) l[k].value = v[k];
  else { l.setPosition(e[12], e[13], e[14]); l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
}

// ---------------- Rifle ----------------
let after = [];
export function shot(mine = true) { // the bolt and the brass are only ever heard from your own rifle
  play(pick('shot', 2), { gain: 1.9, vary: 0.02, wet: 0.8 });
  play('shotTail', { gain: 1.1, delay: 0.05, vary: 0.03 });
  after = !mine ? [] : [play('bolt', { gain: 0.36, delay: 0.75, vary: 0.02 }), play('casing', { gain: 0.16, delay: 1.35, vary: 0.08 })];
  if (!ctx) return; // the valley goes quiet for a moment after a shot
  const t = ctx.currentTime; for (const [g, low] of [[bed.gain, 0.15], [duck.gain, 0.3]]) { g.cancelScheduledValues(t); g.setTargetAtTime(low, t, 0.02); g.setTargetAtTime(1, t + 0.7, 0.8); }
}

// `kind` is what it hit: metal, wood, stone or dirt. It takes time to fly there and for the sound to return.
export function impact(kind, point, dist) {
  const n = { metal: 'metalHit', wood: 'woodHit', stone: 'stoneHit' }[kind] || 'dirtHit';
  play(pick(n, 2), { gain: Math.min(0.9, 60 / (dist + 30)), at: point, delay: dist / 850 + dist / SOUND_SPEED, lowpass: Math.max(1400, 9000 - dist * 28), vary: 0.08, wet: 0.35 });
}

// Someone else's rifle. Bullets outrun their own sound, so a miss cracks past
// first and the report rolls in after, from where the shooter is.
export function enemyShot(from, dist, hit) {
  const fly = dist / 850;
  if (hit) play('body', { gain: 1 });
  else play(pick('crack', 2), { gain: 0.85, delay: fly, vary: 0.05, wet: 0.25 });
  play(pick('far', 3), { gain: Math.min(0.9, 0.3 + 40 / (dist + 40)), at: from, delay: Math.max(0.05, dist / SOUND_SPEED), lowpass: Math.max(1800, 9000 - dist * 25), vary: 0.03, wet: 1 });
}
// The last shot: air tearing past, rising all the way in, then everything lands at once.
export function bulletCam(flight, impact) {
  for (const s of after) s?.stop();
  if (!buf.wind || !ctx) return;
  const t = ctx.currentTime + impact - flight, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf.wind; s.playbackRate.setValueAtTime(1.6, t); s.playbackRate.exponentialRampToValueAtTime(5, t + flight);
  f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3800, t + flight);
  g.gain.setValueAtTime(0.01, t); g.gain.exponentialRampToValueAtTime(3.2, t + flight - 0.02); g.gain.linearRampToValueAtTime(0, t + flight);
  s.connect(f).connect(g).connect(dry); s.start(t, 2); s.stop(t + flight + 0.05);
}
export function finalHit() {
  play('crack1', { gain: 0.9 }); play('body', { gain: 1.7, rate: 0.85, wet: 0.4 }); play('dirtHit1', { gain: 1.1, rate: 0.7, wet: 0.3 });
  play('shot2', { gain: 1.3, rate: 0.45, lowpass: 420, wet: 0.7 }); // felt more than heard
  play('cloth2', { gain: 0.9, delay: 0.12, rate: 0.8 });
}
export function bodyFall(near) { play('dirtHit2', { gain: 0.9 * near, rate: 0.55, lowpass: 1500 }); play('cloth1', { gain: 0.8 * near, rate: 0.7 }); play('metalHit2', { gain: 0.18 * near, delay: 0.22, rate: 0.8 }); }
export function confirmHit() { play('body', { gain: 0.8 }); }
export function roundWon() { play('win', { gain: 0.32, delay: 0.5 }); }
export function roundLost() { play('lose', { gain: 0.38, delay: 0.7 }); }

// ---------------- Body ----------------
export function step(on, loud = 1) { play(pick(on, on === 'snow' ? 5 : 6), { gain: 0.3 * loud, vary: 0.07 }); } // on: stone, dirt or snow
export function land(on) { step(on, 1.7); play('cloth1', { gain: 0.35, rate: 0.85 }); }
export function jump() { play('cloth2', { gain: 0.35, rate: 1.1 }); }
export function stance() { play(pick('cloth', 2), { gain: 0.6, vary: 0.08 }); }
export function heartbeat(level) { play('heart', { gain: 0.25 + level * 0.75 }); }

// ---------------- Interface ----------------
export function scope(up) { play(up ? 'scopeUp' : 'scopeDown', { gain: 0.45 }); }
export function zoom() { play('zoom', { gain: 0.35 }); }
export function lockIn() { play('lock', { gain: 0.5 }); }
// Music: a low drone in the menu, slow suspense under the match, a march for the
// winner. One piece at a time, cross-faded; only the current one stays decoded.
// Loops carry half a second of padding either side. Sound starts on the first tap.
const TUNES = { menu: { file: 'menuDrone', level: 0.55, loop: [0.5, 72.5] }, match: { file: 'matchTension', level: 0.62, loop: [0.5, 117.832] }, victory: { file: 'victory', level: 0.27, loop: [2.5577, 32.0961], hit: true } };
let tune = null, tuneWanted = null, moodNow = 1;
const tuneLevel = () => settings.music * (tune ? tune.level : 0) * (tune?.name === 'match' ? moodNow : 1);
const fade = (to, time) => { if (!tune) return; const g = tune.g.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(to, t, time); };
let early = null;
const decode = async (name) => { try { return await ac().decodeAudioData(await (await fetch(`./assets/sfx/${TUNES[name].file}.mp3`)).arrayBuffer()); } catch (e) { return null; } };
export function cue(name) { early = { name, b: decode(name) }; } // ready to start on the instant
export async function music(name) {
  if (tuneWanted === name) return;
  tuneWanted = name; const c = ac();
  if (tune) { fade(0, 0.6); tune.src.stop(c.currentTime + 4); tune = null; }
  const T = TUNES[name]; if (!T) return;
  const b = await (early?.name === name ? early.b : decode(name)); early = null; if (!b) return;
  if (tuneWanted !== name) return;
  const src = c.createBufferSource(), g = c.createGain(); src.buffer = b;
  if (T.loop) { src.loop = true; [src.loopStart, src.loopEnd] = T.loop; }
  g.gain.value = 0; src.connect(g).connect(duck); src.start(0, T.hit ? 0 : 0.5); tune = { src, g, name, level: T.level };
  const rise = () => { if (tune?.src === src) fade(tuneLevel(), T.hit ? 0.01 : 1.6); if (T.hit) g.gain.setTargetAtTime(tuneLevel() * 0.5, c.currentTime + 9, 2.5); }; // then sits back under the results
  if (c.state === 'running') rise(); else c.addEventListener('statechange', function up() { if (c.state === 'running') { c.removeEventListener('statechange', up); rise(); } });
}
export function setMusic() { fade(tuneLevel(), 0.1); }
// How much the match music presses: low while hiding, full in the hunt, nearly out for the kill.
export function mood(v) { if (moodNow === v) return; moodNow = v; if (tune?.name === 'match') fade(tuneLevel(), v < 0.5 ? 0.3 : 1.5); }
export function click() { play('click', { gain: 0.3 }); }
export function tick(last) { play('heart', { gain: last ? 1 : 0.7, rate: last ? 0.85 : 1.1, wet: last ? 0.4 : 0 }); } // nothing that could pass for someone's scope

// ---------------- Place ----------------
const LOOP = { wind: 16, forest: 16, birds: 20, river: 7, rain: 5, city: 9, crickets: 11, hum: 6 }; // seconds
let riverGain = null, riverBase = 0;
export function ambience({ space, beds }) { // a map's `sound`
  stopAmbience(); ac(); setSpace(space);
  for (const [n, level] of Object.entries(beds)) {
    if (!buf[n]) continue;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf[n]; s.loop = true;
    // Files carry extra tail past the seam, so MP3 padding never lands in the loop.
    s.loopStart = 0.15; s.loopEnd = 0.15 + LOOP[n];
    g.gain.value = 0; g.gain.setTargetAtTime(level, ctx.currentTime, 1.2);
    s.connect(g).connect(bed); s.start(0, 0.15 + Math.random() * (s.loopEnd - 0.2)); bedNodes.push(s);
    if (n === 'river') { riverGain = g.gain; riverBase = level; }
  }
}
export function riverDistance(d) { if (riverGain) riverGain.setTargetAtTime(riverBase * Math.min(1, 14 / (d + 6)), ctx.currentTime, 0.4); }
export function stopAmbience() { for (const s of bedNodes) s.stop(); bedNodes = []; riverGain = null; }
