// Synthesized sound effects via WebAudio — no asset files needed.

let ctx = null;
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noiseBuffer(c, seconds) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

// Big rifle crack — the player's own shot.
export function shot() {
  const c = ac(), t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 0.5);
  const filt = c.createBiquadFilter(); filt.type = 'lowpass';
  filt.frequency.setValueAtTime(6000, t);
  filt.frequency.exponentialRampToValueAtTime(150, t + 0.45);
  const g = c.createGain();
  g.gain.setValueAtTime(0.9, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  src.connect(filt).connect(g).connect(c.destination);
  src.start(t);
  const osc = c.createOscillator(); osc.type = 'triangle';
  osc.frequency.setValueAtTime(110, t);
  osc.frequency.exponentialRampToValueAtTime(35, t + 0.18);
  const og = c.createGain();
  og.gain.setValueAtTime(0.5, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  osc.connect(og).connect(c.destination);
  osc.start(t); osc.stop(t + 0.22);
}

// Distant enemy rifle — muffled boom.
export function distantShot() {
  const c = ac(), t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 0.7);
  const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 350;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.55, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  src.connect(filt).connect(g).connect(c.destination);
  src.start(t);
}

// Supersonic snap of a bullet passing close by.
export function crack() {
  const c = ac(), t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 0.08);
  const filt = c.createBiquadFilter(); filt.type = 'highpass'; filt.frequency.value = 2500;
  const g = c.createGain();
  g.gain.setValueAtTime(0.8, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  src.connect(filt).connect(g).connect(c.destination);
  src.start(t);
}

export function hitDing() {
  const c = ac(), t = c.currentTime;
  const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.value = 1320;
  const g = c.createGain();
  g.gain.setValueAtTime(0.35, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  osc.connect(g).connect(c.destination);
  osc.start(t); osc.stop(t + 0.4);
}

export function lockIn() {
  const c = ac(), t = c.currentTime;
  [520, 780].forEach((f, i) => {
    const osc = c.createOscillator(); osc.type = 'square'; osc.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.12, t + i * 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.12);
    osc.connect(g).connect(c.destination);
    osc.start(t + i * 0.09); osc.stop(t + i * 0.09 + 0.15);
  });
}

export function beep(high = false) {
  const c = ac(), t = c.currentTime;
  const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.value = high ? 990 : 660;
  const g = c.createGain();
  g.gain.setValueAtTime(0.22, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.4 : 0.12));
  osc.connect(g).connect(c.destination);
  osc.start(t); osc.stop(t + 0.45);
}

export function bolt() {
  const c = ac(), t = c.currentTime;
  [0, 0.13].forEach((dt) => {
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 0.04);
    const filt = c.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 1800; filt.Q.value = 2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.25, t + dt);
    g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.05);
    src.connect(filt).connect(g).connect(c.destination);
    src.start(t + dt);
  });
}
