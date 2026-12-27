// In-match interface: score, compass, cover meter, scope, and touch controls.
import { pad, padHint } from './pad.js';
const $ = (id) => document.getElementById(id);
export const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');

const key = (k, label) => `<span><kbd>${k}</kbd>${label}</span>`;
const HINTS = {
  hide: key('WASD', 'Move') + key('Shift', 'Run') + key('Space', 'Jump') + key('Q', 'Stance') + key('E', 'Lock in'),
  snipe: key('Shift', 'Scope') + key('Space', 'Fire') + key('F', 'Hold breath') + key('W', 'Zoom in') + key('S', 'Zoom out'),
  snipeMouse: key('Right mouse', 'Scope') + key('Wheel', 'Zoom') + key('Shift', 'Hold breath') + key('Left mouse', 'Fire'),
};

// Fewer eyes on you is better, but at least two must be able to find you.
export function coverRating(n, min) {
  if (n < min) return ['Too hidden', 'Show your whole head, an arm or a leg.', '#ff7d69'];
  if (n <= 6) return ['Great spot', 'Hard to see, still legal.', '#b3dc7d'];
  if (n <= 12) return ['Decent spot', 'Visible from parts of the far side.', '#f0cd6b'];
  return ['Wide open', 'Most of the far side can see you.', '#f0a35c'];
}

// The match-end lettering. Everything lands on a beat; the numbers roll up.
export function showEnd({ won, me, foe, name, stats }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, word = won ? 'Victory' : 'Defeat', box = $('matchEnd');
  $('matchResult').setAttribute('aria-label', word);
  $('matchResult').innerHTML = [...word].map((c, i) => `<span aria-hidden="true" style="--i:${i}">${c}</span>`).join('');
  $('endMe').innerHTML = `<b>${me}</b>You`; $('endFoe').innerHTML = `<b>${foe}</b>`; $('endFoe').append(name);
  $('endRounds').innerHTML = stats.rounds.slice(-14).map((r, i) => `<i class="${r}" style="--i:${i}"></i>`).join('');
  const rows = [['Longest shot', stats.longest, ' m'], ['Fastest kill', Number.isFinite(stats.fastest) ? Math.max(1, Math.round(stats.fastest)) : 0, ' s'], ['Shots on target', stats.hits, ` of ${stats.shots}`]].filter(([, n], i) => i === 2 ? stats.shots : n);
  $('endStats').innerHTML = rows.map(([label], i) => `<div style="--i:${i}"><dt>${label}</dt><dd></dd></div>`).join('');
  const cells = [...$('endStats').querySelectorAll('dd')], t0 = performance.now();
  const roll = () => {
    let busy = false; cells.forEach((el, i) => { const k = calm ? 1 : Math.min(1, Math.max(0, (performance.now() - t0 - (won ? 3360 : 1700) - i * 160) / 800)); if (k < 1) busy = true; el.textContent = Math.round(rows[i][1] * (1 - (1 - k) ** 3)) + rows[i][2]; });
    if (busy && !box.classList.contains('hidden')) requestAnimationFrame(roll);
  };
  box.className = 'overlay ' + (won ? 'win' : 'lose'); roll();
}

export class Hud {
  constructor({ scoreToWin, foe, rifle }) {
    this.max = scoreToWin; this.last = {};
    this.foe = foe; $('foeName').textContent = foe;
    $('rifleName').textContent = rifle.toLowerCase();
    this.cx = $('compass').getContext('2d');
    $('hud').classList.remove('hidden');
    let r = '';
    const line = (x1, y1, x2, y2, w) => { r += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${w}"/>`; };
    for (const [a, b] of [[-98, -34], [34, 98]]) { line(a, 0, b, 0, 5); if (b > 0) line(0, a, 0, b, 5); }
    line(-34, 0, -3, 0, 1.3); line(3, 0, 34, 0, 1.3); line(0, -98, 0, -3, 1.3); line(0, 3, 0, 34, 1.3);
    for (let i = 1; i <= 4; i++) { const d = i * 7, h = i % 2 ? 1.6 : 2.8; line(-d, -h, -d, h, 1.3); line(d, -h, d, h, 1.3); line(-h, d, h, d, 1.3); }
    $('reticle').innerHTML = r + '<circle class="dot" r=".9"/>';
  }
  // Only touch the DOM when something actually changed.
  set(id, prop, v) { const k = id + prop; if (this.last[k] === v) return; this.last[k] = v; if (prop === 'text') $(id).textContent = v; else if (prop === 'html') $(id).innerHTML = v; else if (prop === 'show') $(id).classList.toggle('hidden', !v); else $(id).style[prop] = v; }

  score(me, foe) {
    for (const [id, n] of [['pipsMe', me], ['pipsFoe', foe]]) $(id).innerHTML = this.max <= 5 ? Array.from({ length: this.max }, (_, i) => `<i class="${i < n ? 'won' : ''}"></i>`).join('') : String(n);
  }

  banner(main, sub, seconds, tone = '') {
    const b = $('bannerBox');
    $('banner').textContent = main; $('subBanner').textContent = sub || '';
    b.className = ''; void b.offsetWidth; b.className = 'on ' + tone;
    clearTimeout(this.to); this.to = setTimeout(() => b.classList.remove('on'), seconds * 1000);
  }

  phase(name, seconds, hints) {
    this.set('phaseName', 'text', name);
    const t = Math.max(0, Math.ceil(seconds));
    this.set('timer', 'text', name === 'Round over' ? '–' : t < 60 ? String(t) : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    $('clock').classList.toggle('urgent', t <= 10 && (name === 'Hide' || name === 'Hunt'));
    this.set('hint', 'html', (pad.active && hints ? padHint(hints === 'hide') : HINTS[hints]) || '');
  }

  // `pair`: once a friend is locked in, whether you two can see each other.
  cover(show, n, min, stance, pair = null, narrow = false) {
    this.set('cover', 'show', show); if (!show) return;
    const [w, note, col] = narrow && (pair ?? n >= min) ? ['View too narrow', 'You can only see a thin slice. Move somewhere more open.', '#ff7d69'] : pair === null ? coverRating(n, min)
      : pair ? ['Clear view', 'You can see each other. Lock in.', '#b3dc7d'] : ['No clear view', 'You can\'t see each other yet. Keep moving.', '#ff7d69'];
    this.set('coverBar', 'show', pair === null);
    this.set('coverWord', 'text', w); this.set('coverWord', 'color', col); this.set('coverNote', 'text', note); this.set('stance', 'text', stance);
    this.set('coverMark', 'left', `${narrow ? 3 : Math.min(100, n * 5)}%`);
  }

  rifle(show, bolt) {
    this.set('rifle', 'show', show); if (!show) return;
    this.set('boltFill', 'width', `${Math.round(bolt * 100)}%`); this.set('boltWord', 'text', bolt >= 1 ? 'Round chambered' : 'Cycling the bolt');
  }

  // Heading strip. yaw 0 faces north (-z); foe is the enemy's relative bearing.
  compass(yaw, foe) {
    const c = this.cx, W = 720, H = 76, head = ((-yaw * 180 / Math.PI) % 360 + 360) % 360, px = W / 120;
    c.clearRect(0, 0, W, H); c.textAlign = 'center'; c.lineWidth = 3; c.shadowColor = 'rgba(0,0,0,.8)'; c.shadowBlur = 6;
    for (let d = Math.floor((head - 62) / 15) * 15; d <= head + 62; d += 15) {
      const x = W / 2 + (d - head) * px, a = Math.max(0, 1 - Math.abs(x - W / 2) / (W / 2)), n = ((d % 360) + 360) % 360, card = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n];
      c.globalAlpha = Math.min(1, a * 1.8); c.strokeStyle = c.fillStyle = card ? '#ffc566' : '#efe9da';
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, n % 45 ? 12 : 20); c.stroke();
      if (n % 45 === 0) { c.font = `600 ${card ? 32 : 24}px Oswald, sans-serif`; c.fillText(card || { 45: 'NE', 135: 'SE', 225: 'SW', 315: 'NW' }[n], x, 52); }
    }
    c.globalAlpha = 1; c.fillStyle = '#efe9da'; c.beginPath(); c.moveTo(W / 2 - 9, 74); c.lineTo(W / 2 + 9, 74); c.lineTo(W / 2, 60); c.fill();
    if (foe !== null) {
      const f = ((foe + 180) % 360 + 360) % 360 - 180, x = Math.max(16, Math.min(W - 16, W / 2 + f * px));
      c.fillStyle = '#ff6a54'; c.beginPath(); c.moveTo(x - 13, 0); c.lineTo(x + 13, 0); c.lineTo(x, 22); c.fill();
    }
  }

  scope(on, { zoom, range, breath } = {}) {
    this.set('scope', 'show', on); $('hud').classList.toggle('scoped', on); if (!on) return;
    this.set('zoomLabel', 'text', zoom); this.set('rangeLabel', 'text', range ? `${Math.round(range)} m` : '— m');
    this.set('breathFill', 'width', `${Math.round(breath * 100)}%`); $('breath').classList.toggle('low', breath < 0.35);
  }
  hit() { const h = $('hitmark'); h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }
  hurt() { const f = $('damageFlash'); f.style.transition = 'none'; f.style.opacity = 0.85; requestAnimationFrame(() => { f.style.transition = 'opacity 1.4s'; f.style.opacity = 0; }); }
}

// Left thumb moves while hiding, then steadies and zooms; right thumb aims and
// fires. Fire, Scope and Lock in can be dragged to keep aiming without lifting.
export function bindTouch(game, canvas) {
  const stick = $('stick'), nub = stick.firstElementChild;
  $('touch').classList.remove('hidden');
  let moveId = null, lookId = null, ox = 0, oy = 0, lx = 0, ly = 0;
  const home = () => { for (const k of ['left', 'top', 'opacity']) stick.style[k] = ''; nub.style.transform = ''; };
  home(); addEventListener('resize', home);
  const startLook = (e) => { if (lookId === null) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; } };
  const down = (e) => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    game.skipCine();
    if (moveId === null && e.clientX < innerWidth * 0.45 && game.phase === 'hide' && !game.me.locked) { moveId = e.pointerId; ox = e.clientX; oy = e.clientY; stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; stick.style.opacity = 1; }
    else startLook(e);
  };
  const move = (e) => {
    if (e.pointerId === moveId) {
      let x = (e.clientX - ox) / 52, y = (e.clientY - oy) / 52; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      nub.style.transform = `translate(${x * 38}px, ${y * 38}px)`; stick.classList.toggle('run', m > 1.45); game.stick = { x, y: -y, run: m > 1.45 };
    } else if (e.pointerId === lookId) { game.look((e.clientX - lx) * 2.1, (e.clientY - ly) * 2.1); lx = e.clientX; ly = e.clientY; }
  };
  const up = (e) => { if (e.pointerId === moveId) { moveId = null; game.stick = null; stick.classList.remove('run'); home(); } if (e.pointerId === lookId) lookId = null; };
  const listen = (el) => { el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); };
  canvas.addEventListener('pointerdown', down); listen(canvas);
  for (const b of document.querySelectorAll('#touch .tb')) {
    const act = b.dataset.act;
    b.onpointerdown = (e) => {
      e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('press');
      if (act === 'fire' || act === 'scope' || act === 'lock') startLook(e);
      game.touchAct(act, true);
    };
    b.onpointerup = b.onpointercancel = () => { b.classList.remove('press'); game.touchAct(act, false); };
    listen(b);
  }
  $('btnPause').onclick = () => game.setPaused(true);
}

const last = {};
/** Live labels on the touch buttons. Each one names what a tap will do. */
export function touchState({ nextPose, scoped, zoom, bolt, breath }) {
  if (!isTouch) return;
  const put = (k, v, f) => { if (last[k] !== v) { last[k] = v; f(v); } };
  put('pose', nextPose, (p) => { $('poseNext').textContent = { stand: 'Stand up', crouch: 'Crouch', prone: 'Go prone' }[p]; $('poseIcon').src = `./assets/ui/${p}.png`; });
  put('scoped', scoped, (v) => { document.body.classList.toggle('on-glass', v); $('scopeWord').textContent = v ? 'Lower' : 'Scope'; });
  put('zoom', zoom, (v) => { $('zoomWord').textContent = `Zoom ${v}`; });
  put('bolt', Math.round(bolt * 40) / 40, (v) => { const b = document.querySelector('[data-act=fire]'); b.style.setProperty('--p', v); b.classList.toggle('wait', v < 1); });
  put('breath', Math.round(breath * 40) / 40, (v) => { const b = document.querySelector('[data-act=breath]'); b.style.setProperty('--p', v); b.classList.toggle('low', v < 0.35); });
}
export function touchPhase(phase, locked) {
  if (!isTouch) return;
  const hide = phase === 'hide' && !locked, snipe = phase === 'snipe';
  document.querySelectorAll('.hide-phase').forEach((b) => b.classList.toggle('hidden', !hide));
  document.querySelectorAll('.snipe-phase').forEach((b) => b.classList.toggle('hidden', !snipe));
  $('stick').classList.toggle('hidden', !hide);
}
