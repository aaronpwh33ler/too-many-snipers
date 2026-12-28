// Controllers. One loop reads the pad and turns it into the same calls the mouse,
// keys and touch buttons make: sticks and triggers in a match, a moving highlight
// in the menus. Whichever device was used last decides the on-screen prompts.
import { settings } from './settings.js';

const $ = (id) => document.getElementById(id);
export const pad = { active: false, kind: 'xbox' };

// Standard layout, by position.
const B = { down: 0, right: 1, left: 2, up: 3, LB: 4, RB: 5, LT: 6, RT: 7, back: 8, menu: 9, L3: 10, R3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15 };
const NAMES = {
  xbox: { down: 'A', right: 'B', left: 'X', up: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', L3: 'L3', menu: 'Menu' },
  play: { down: '✕', right: '○', left: '□', up: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', L3: 'L3', menu: 'Options' },
  switch: { down: 'B', right: 'A', left: 'Y', up: 'X', LB: 'L', RB: 'R', LT: 'ZL', RT: 'ZR', L3: 'L3', menu: '+' },
};
const kindOf = (id) => /054c|dualsense|dualshock|playstation|^wireless controller/i.test(id) ? 'play' : /057e|nintendo|joy-?con|switch/i.test(id) ? 'switch' : 'xbox';
const chip = (k, label) => `<span><kbd>${NAMES[pad.kind][k] || k}</kbd>${label}</span>`;
export const padHint = (hiding) => hiding ? chip('L3', 'Run') + chip('down', 'Jump') + chip('right', 'Stance') + chip('left', 'Lock in')
  : chip('LT', 'Scope') + chip('RT', 'Fire') + chip('R3', 'Hold breath') + chip('D-pad ▲▼', 'Zoom');

let current = null, getGame = () => null, silent = () => false;
export function rumble(ms, strong, weak) {
  if (!pad.active || !settings.rumble) return;
  current?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
}

const bar = () => {
  const ok = pad.kind === 'switch' ? 'right' : 'down', n = NAMES[pad.kind];
  $('padBar').innerHTML = `<span><kbd>${n.LB}</kbd><kbd>${n.RB}</kbd>Operative</span><span><kbd>${n.LT}</kbd><kbd>${n.RT}</kbd>Rifle</span>` + chip(ok, 'Select') + chip('menu', 'Start') + (silent() ? '<em>Click or press a key once for sound</em>' : '');
};
function use(on, id = '') {
  const kind = on ? kindOf(id) : pad.kind;
  if (on === pad.active && kind === pad.kind) return;
  pad.active = on; pad.kind = kind; document.body.classList.toggle('pad', on);
  if (on) bar(); else release(getGame());
}
function release(g) { if (!g) return; if (g.padMoves) { g.stick = null; g.padMoves = false; } g.padScope = g.padSteady = g.padJump = g.padRun = false; }

// ---------------- Menus ----------------
const shown = (id) => { const e = $(id); return e && !e.classList.contains('hidden'); };
const screen = () => shown('settings') ? 'settings' : shown('resume') ? 'resume' : shown('matchEnd') ? 'matchEnd' : shown('loading') ? 'loading' : shown('menu') ? 'menu' : 'play';
const seen = (el) => !el.disabled && el.getClientRects().length > 0 && (el.checkVisibility?.({ visibilityProperty: true }) ?? true);
const choices = (where) => [...$(where).querySelectorAll('button, input')].filter(seen);
const main = (list) => list.find((e) => e.classList.contains('go')) || list[0];
let editing = -1; // letter being chosen in the room code, or -1

function focusOn(el) { el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
function go(where, dx, dy) {
  const list = choices(where), at = document.activeElement; if (!list.length) return;
  if (!list.includes(at)) { focusOn(main(list)); return; }
  if (at.type === 'range' && dx) { at.value = +at.value + dx * +at.step * (at.max > 1 ? 2 : 1); at.dispatchEvent(new Event('input')); at.dispatchEvent(new Event('change')); return; }
  const a = at.getBoundingClientRect(); let best = null, least = Infinity;
  for (const el of list) {
    if (el === at) continue;
    const b = el.getBoundingClientRect(), cx = (b.left + b.right - a.left - a.right) / 2, cy = (b.top + b.bottom - a.top - a.bottom) / 2, along = cx * dx + cy * dy;
    if (along < 6) continue;
    const gap = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right); // 0 when they line up
    if (dx && gap > a.height) continue; // sideways never jumps to another row
    // Up and down go to the next row, wherever it is.
    const cost = dx ? along + gap * 3 + Math.abs(cy) * 2 : along * 3 + gap * 0.5 + Math.abs(cx) * 0.1; if (cost < least) { least = cost; best = el; }
  }
  const row = best?.parentElement; // land on what is picked in that row
  if (best) focusOn(dy && row !== at.parentElement && row.matches('.seg, #mapCards') ? row.querySelector('.on') || best : best);
}
// Room codes without a keyboard: up and down change the letter, right moves on.
function spell(dx, dy) {
  const box = $('joinCode'), v = [...(box.value.toUpperCase().replace(/[^A-Z]/g, '') || 'A')];
  if (dy) v[editing] = String.fromCharCode(65 + (v[editing].charCodeAt(0) - 65 + dy + 26) % 26);
  if (dx) { editing = Math.max(0, Math.min(3, editing + dx)); v[editing] ??= 'A'; }
  box.value = v.join(''); box.setSelectionRange(editing, editing + 1);
}
function menuPress(where, k) {
  const ok = pad.kind === 'switch' ? 'right' : 'down', no = ok === 'down' ? 'right' : 'down', at = document.activeElement;
  const dir = { dUp: [0, -1], dDown: [0, 1], dLeft: [-1, 0], dRight: [1, 0] }[k];
  if (editing >= 0) {
    if (at !== $('joinCode')) editing = -1;
    else if (dir) return spell(...dir);
    else if (k === ok && $('joinCode').value.length < 4) return spell(1, 0);
    else if (k === ok || k === no) { editing = -1; focusOn($('btnJoin')); return; }
  }
  if (dir) return go(where, ...dir);
  if (k === ok) {
    const list = choices(where); if (!list.includes(at)) { focusOn(main(list)); return; }
    if (at.id === 'joinCode') { editing = 0; spell(0, 0); } else if (at.tagName === 'BUTTON') { const { id, value } = at, group = at.parentElement; const n = [...group.children].indexOf(at); at.click(); if (!at.isConnected && !id && !value) focusOn(group.children[n]); } // map cards are redrawn when picked
    return;
  }
  if (where === 'settings') { if (k === no || k === 'menu') { $('btnSettingsDone').click(); focusOn($('btnSettings')); } }
  else if (where === 'resume') { if (k === no || k === 'menu') $('btnResume').click(); }
  else if (where === 'menu') {
    const press = { LB: 'charPrev', RB: 'charNext', LT: 'gunPrev', RT: 'gunNext' }[k];
    if (press) $(press).click();
    else if (k === no) { if (shown('hostInfo')) $('btnCancelHost').click(); else $('tabBot').click(); }
    else if (k === 'menu') [$('btnBotStart'), $('btnHost')].find(seen)?.click();
  }
}

// ---------------- The match ----------------
// Round dead zone, then a curve: gentle near the middle for lining up a shot.
function stick(x, y, dead = 0.13) { const m = Math.hypot(x, y); if (m < dead) return [0, 0, 0]; const u = Math.min(1, (m - dead) / (0.95 - dead)); return [x / m * u, y / m * u, u]; }
let push = 0, click = 0;
function play(g, gp, on, hit, dt) {
  const hiding = g.phase === 'hide' && !g.me.locked, [mx, my, mm] = stick(gp.axes[0] || 0, gp.axes[1] || 0);
  if (hiding && mm) { if (hit('L3')) g.padRun = !g.padRun; g.stick = { x: mx, y: -my, run: g.padRun }; g.padMoves = true; }
  else { g.padRun = false; if (g.padMoves) { g.stick = null; g.padMoves = false; } }

  // Pressing the stick in to hold your breath always knocks it a little, so for
  // that instant it barely moves the aim.
  click = on('R3') ? Math.min(1, click + dt * 6) : 0;
  const [lx, ly, lm] = stick(gp.axes[2] || 0, gp.axes[3] || 0);
  if (lm && g.phase !== 'matchEnd') {
    const curve = (0.3 + 0.7 * lm * lm) * (g.playerScoped ? 0.85 : 1); // look() already slows down with zoom
    push = lm > 0.96 && !g.playerScoped ? Math.min(1, push + dt * 2.5) : 0; // held right over: a faster turn
    const k = 2.9 * curve * (1 + 0.6 * push) * (on('R3') ? click : 1) * dt / 0.0022;
    g.look(lx * k, ly * k * 0.72 * (settings.invert ? -1 : 1));
  } else push = 0;

  g.padScope = on('LT'); g.padSteady = !hiding && on('R3'); g.padJump = hiding && on('down');
  if (hit('menu')) { release(g); g.setPaused(true); return; }
  if (hiding) {
    if (hit('right')) g.myPose = g.nextPose;
    if (hit('left')) g.tryLock(false);
  } else if (g.phase === 'snipe') {
    if (hit('RT')) g.fire();
    if (hit('dUp')) g.zoomBy(1); if (hit('dDown')) g.zoomBy(-1);
  } else if (hit('down')) g.skipCine();
  if (g.phase === 'hide' && hit('up')) g.thirdPerson = !g.thirdPerson;
}

// ---------------- The loop ----------------
export function startPad(opts) {
  ({ getGame, silent } = opts);
  let was = {}, block = {}, lastScreen = '', then = performance.now(), rep = null, moved = 0;
  const read = () => {
    let list = []; try { list = [...navigator.getGamepads()].filter((g) => g?.connected && g.buttons.length >= 10); } catch (e) { /* not allowed here */ }
    const busy = (g) => g.buttons.some((b) => b.pressed || b.value > 0.5) || Math.max(...g.axes.slice(0, 4).map(Math.abs)) > 0.4;
    const next = list.find(busy); if (next && (!pad.active || next.index !== current?.index)) { was = {}; use(true, next.id); current = next; }
    return pad.active ? list.find((g) => g.index === current?.index) || null : null;
  };
  const loop = () => {
    requestAnimationFrame(loop);
    const now = performance.now(), dt = Math.min(0.1, (now - then) / 1000); then = now;
    const gp = read(); if (!gp) return; current = gp;
    const where = screen(), g = getGame(), is = {};
    for (const [k, i] of Object.entries(B)) { const b = gp.buttons[i]; is[k] = !!b && (b.pressed || b.value > (was[k] ? 0.25 : 0.45)); }
    if (where !== 'play' && editing < 0 || editing >= 0) { const [x, y] = [gp.axes[0] || 0, gp.axes[1] || 0]; if (Math.max(Math.abs(x), Math.abs(y)) > 0.6) is[Math.abs(x) > Math.abs(y) ? (x > 0 ? 'dRight' : 'dLeft') : y > 0 ? 'dDown' : 'dUp'] = true; }
    if (where !== lastScreen) { // whatever was held on the last screen means nothing on this one
      block = { ...is }; lastScreen = where; editing = -1; release(g);
      if (where === 'menu') bar(); else document.activeElement?.blur?.();
    }
    for (const k in block) if (block[k] && !is[k]) block[k] = false;
    const on = (k) => is[k] && !block[k], hit = (k) => on(k) && !was[k];
    if (where === 'play') { if (g && !g.destroyed) play(g, gp, on, hit, dt); }
    else if (where !== 'loading') {
      if (!choices(where).includes(document.activeElement)) { const m = main(choices(where)); if (m) { focusOn(m); for (const k in is) if (is[k] && !was[k]) block[k] = true; } } // appears first, then answers
      for (const k of Object.keys(B)) if (hit(k)) { menuPress(where, k); if (k[0] === 'd' && k !== 'down') rep = { k, at: now + 380 }; }
      if (rep) { if (!on(rep.k)) rep = null; else if (now > rep.at) { rep.at = now + 120; menuPress(where, rep.k); } }
    }
    was = is;
  };
  loop();

  const inMatch = () => screen() === 'play' && getGame() && !getGame().destroyed;
  // Back to the mouse or keys. In a match that takes a click or key, not a nudge of the desk.
  addEventListener('pointermove', (e) => { if (!pad.active || inMatch() || !e.isTrusted) return; moved += Math.abs(e.movementX) + Math.abs(e.movementY); if (moved > 24) { moved = 0; use(false); } });
  const other = (e) => { if (!pad.active || !e.isTrusted) return; const g = getGame(), playing = inMatch(); use(false); if (playing) { if (e.key === 'Escape') g.setPaused(true); else g.requestLock(); } };
  addEventListener('pointerdown', other, true); addEventListener('keydown', (e) => { if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) other(e); }, true);
  addEventListener('blur', () => { if (pad.active && inMatch()) { release(getGame()); getGame().setPaused(true); } });
  addEventListener('gamepaddisconnected', (e) => {
    if (!pad.active || e.gamepad.index !== current?.index) return;
    const playing = inMatch(); use(false); current = null;
    if (playing) { getGame().setPaused(true); $('pauseNote').textContent = 'Controller disconnected. ' + $('pauseNote').textContent; }
  });
}
