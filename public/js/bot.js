// Bot opponent. It picks a sneaky-but-legal hiding spot, then searches your half
// through its scope. It only learns about you while its scope is really near
// you, so the glint you see is honest: it sweeps past, comes back closer,
// steadies, then fires. The first shot is often a near miss; later ones aren't.

import * as THREE from 'three';
import { POSE_HEIGHTS } from './soldier.js';

// rate: how fast looking near you gives you away. hunch: how often it checks
// your area without a reason. react: seconds to answer your missed shot.
const DIFFICULTY = {
  easy:   { rate: 0.13, hunch: 0.13, aimTime: 3.6, acc: [0.15, 0.34, 0.52, 0.65], scanPause: 2.8, react: 4.6 },
  normal: { rate: 0.18, hunch: 0.18, aimTime: 2.8, acc: [0.30, 0.52, 0.70, 0.80], scanPause: 2.2, react: 3.3 },
  hard:   { rate: 0.36, hunch: 0.28, aimTime: 2.1, acc: [0.52, 0.74, 0.88, 0.94], scanPause: 1.6, react: 2.2 },
};
const NOTICE = 0.2; // rad: how near its scope must point before it can notice you

export class Bot {
  constructor(game, difficulty = 'normal') {
    this.game = game;
    this.cfg = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.sideSign = -game.sideSign; // opposite half from the player
    this.reset();
  }

  reset() {
    this.state = 'hiding';
    this.hideDelay = 5 + Math.random() * 9; // seconds before it locks in
    this.detect = 0;
    this.shotsFired = 0;
    this.aimTimer = 0;
    this.boltTimer = 0;
    this.scanTimer = 0;
    this.losTimer = 0;
    this.hasLOS = false;
    this.scoped = false; this.restT = 1.2 + Math.random(); // eye off the glass now and then
    this.yaw = 0; this.pitch = 0;
    this.targetYaw = 0; this.targetPitch = 0;
    this.spot = null;
    // Pick a stance for the round — varied, and never the same twice in a row.
    const roll = Math.random();
    let pose = roll < 0.3 ? 'prone' : roll < 0.7 ? 'crouch' : 'stand';
    if (pose === this.lastPose) {
      pose = pose === 'crouch' ? (Math.random() < 0.5 ? 'stand' : 'prone') : 'crouch';
    }
    this.pose = pose;
    this.lastPose = pose;
  }

  // Choose a hiding spot: sample candidates, keep ones that are findable
  // (exposure >= 2 sample-eyes, not down a slit) but prefer the sneakiest of those.
  pickSpot() {
    const { world } = this.game;
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 36; i++) {
      const p = world.randomPointOnSide(this.sideSign);
      const exp = world.exposureCount(p, -this.sideSign, POSE_HEIGHTS[this.pose].head);
      if (exp < 2) continue; // would be too hidden — illegal spot
      const score = exp + Math.random() * 2; // low exposure wins, with variety
      if (score < bestScore && this.game.openSpot({ pos: p, pose: this.pose }, -this.sideSign)) { bestScore = score; best = p; }
    }
    if (!best) best = world.randomPointOnSide(this.sideSign); // fallback: wherever
    this.spot = best;
    // face the player's half
    this.yaw = this.targetYaw = Math.atan2(-(-this.sideSign), 0) + (Math.random() - 0.5) * 0.6;
    return best;
  }

  // --- Snipe phase brain ---
  update(dt) {
    const g = this.game;
    if (g.phase !== 'snipe') return;
    if (this.state === 'hiding') this.state = 'scanning';
    const cfg = this.cfg;

    this.restT -= dt;
    if (this.state === 'aiming') this.scoped = true;
    else if (this.restT <= 0) { this.scoped = !this.scoped; this.restT = this.scoped ? 7 + Math.random() * 8 : 1.2 + Math.random() * 1.6; }

    // Line-of-sight check, throttled.
    this.losTimer -= dt;
    if (this.losTimer <= 0) {
      this.losTimer = 0.25;
      this.hasLOS = g.world.losClear(this.eyePos(), g.playerHeadPos());
    }

    const toPlayer = g.playerHeadPos().clone().sub(this.eyePos());
    const dist = toPlayer.length();
    const dirToPlayer = toPlayer.normalize();
    const wantYaw = Math.atan2(-dirToPlayer.x, -dirToPlayer.z);
    const wantPitch = Math.asin(THREE.MathUtils.clamp(dirToPlayer.y, -1, 1));

    if (this.state === 'scanning') {
      // Sweep the player's half, pausing on random points.
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        this.scanTimer = cfg.scanPause + Math.random() * 1.5;
        // Half a feel for where you are, tightening as it grows suspicious.
        const near = this.hasLOS && Math.random() < cfg.hunch + this.detect * 0.5, p = near ? g.me.feet.clone() : g.world.randomPointOnSide(-this.sideSign);
        if (near) { const a = Math.random() * 6.283, m = (0.25 + Math.random()) * THREE.MathUtils.lerp(30, 7, this.detect); p.x += Math.cos(a) * m * 0.5; p.z += Math.sin(a) * m; p.y = g.world.getHeight(p.x, p.z) + 1; }
        const d = p.clone().sub(this.eyePos()).normalize();
        this.targetYaw = Math.atan2(-d.x, -d.z);
        this.targetPitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) + (Math.random() - 0.5) * 0.05;
      }
      this.turnToward(this.targetYaw, this.targetPitch, dt, 0.9);

      // Detection accumulates when the player is near the scan direction with LOS.
      if (this.hasLOS) {
        const off = Math.hypot(this.angleDelta(this.yaw, wantYaw), this.pitch - wantPitch);
        if (this.scoped && off < NOTICE) {
          const near = (1 - off / NOTICE) ** 2;
          const distFactor = THREE.MathUtils.clamp(1 - dist / 750, 0.15, 1);
          const exposeFactor = 0.5 + 0.5 * Math.min(g.playerExposure / 5, 1);
          this.detect += cfg.rate * dt * near * distFactor * exposeFactor * (1 + 1.4 * g.playerGlint);
        }
      } else {
        this.detect = Math.max(0, this.detect - dt * 0.01);
      }

      if (this.detect >= 1) {
        this.state = 'aiming';
        this.aimTimer = cfg.aimTime;
      }
    } else if (this.state === 'aiming') {
      // Locks onto the player with a wobble, then fires.
      this.turnToward(wantYaw, wantPitch, dt, 2.6);
      if (!this.hasLOS) {
        // lost sight (shouldn't happen since nobody moves, but be safe)
        this.detect = 0.6; this.state = 'scanning';
        return;
      }
      this.boltTimer -= dt;
      this.aimTimer -= dt;
      if (this.aimTimer <= 0 && this.boltTimer <= 0) {
        this.fire(dist);
      }
    }
  }

  fire(dist) {
    const cfg = this.cfg;
    const acc = cfg.acc[Math.min(this.shotsFired, cfg.acc.length - 1)];
    const distPenalty = THREE.MathUtils.clamp(1 - (dist - 150) / 900, 0.55, 1);
    const hit = Math.random() < acc * distPenalty;
    this.shotsFired++;
    this.boltTimer = 3.8;
    this.aimTimer = 0.4 + Math.random() * 0.9;
    this.game.enemyFired(hit);
  }

  onPlayerShot(missed) {
    // A muzzle flash across the valley is impossible to miss.
    if (this.game.phase !== 'snipe') return;
    if (missed && this.state === 'scanning') {
      this.detect = 1;
      this.state = 'aiming';
      this.aimTimer = this.cfg.react * (0.85 + Math.random() * 0.4);
    }
  }

  eyePos() {
    return new THREE.Vector3(this.spot.x, this.spot.y + POSE_HEIGHTS[this.pose].eye, this.spot.z);
  }

  turnToward(ty, tp, dt, speed) {
    const dy = this.angleDelta(this.yaw, ty);
    this.yaw += dy * Math.min(1, dt * speed);
    this.pitch += (tp - this.pitch) * Math.min(1, dt * speed);
  }

  angleDelta(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
}
