// Bot opponent. It picks a sneaky-but-legal hiding spot, then scans your half
// of the map. Detection builds while you're in its view cone with line-of-sight —
// faster if you're exposed, close, scoped (glint), or you just fired. Once it
// spots you it takes aim and starts shooting, getting more accurate each shot.

import * as THREE from 'three';
import { POSE_HEIGHTS } from './soldier.js';

const DIFFICULTY = {
  easy:   { rate: 0.55, aimTime: 2.6, acc: [0.40, 0.55, 0.70], scanPause: 3.2 },
  normal: { rate: 1.0,  aimTime: 1.9, acc: [0.55, 0.70, 0.85], scanPause: 2.4 },
  hard:   { rate: 1.6,  aimTime: 1.3, acc: [0.70, 0.85, 0.95], scanPause: 1.8 },
};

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
    this.glintTimer = 0.3;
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
  // (exposure >= 2 sample-eyes) but prefer the sneakiest of those.
  pickSpot() {
    const { world } = this.game;
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 36; i++) {
      const p = world.randomPointOnSide(this.sideSign);
      const exp = world.exposureCount(p, -this.sideSign, POSE_HEIGHTS[this.pose].head);
      if (exp < 2) continue; // would be too hidden — illegal spot
      const score = exp + Math.random() * 2; // low exposure wins, with variety
      if (score < bestScore) { bestScore = score; best = p; }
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

    // Same rule as yours: its scope only glints while pointed close to you.
    const onYou = g.aimedNear(this.eyePos(), this.yaw, this.pitch, g.me.feet, g.myPose);
    this.glintTimer = onYou ? this.glintTimer - dt : Math.max(this.glintTimer - dt, 0.3);
    if (onYou && this.glintTimer <= 0) { this.glintTimer = 2.4; g.showEnemyGlint(); }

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
        const p = g.world.randomPointOnSide(-this.sideSign);
        const d = p.clone().sub(this.eyePos()).normalize();
        this.targetYaw = Math.atan2(-d.x, -d.z);
        this.targetPitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) + (Math.random() - 0.5) * 0.05;
      }
      this.turnToward(this.targetYaw, this.targetPitch, dt, 0.9);

      // Detection accumulates when the player is near the scan direction with LOS.
      if (this.hasLOS) {
        let angDiff = Math.abs(this.angleDelta(this.yaw, wantYaw));
        const cone = 0.5; // ~28 degrees
        if (angDiff < cone) {
          const coneFactor = 1 - angDiff / cone;
          const distFactor = THREE.MathUtils.clamp(1 - dist / 750, 0.15, 1);
          const exposeFactor = 0.4 + 0.6 * Math.min(g.playerExposure / 5, 1);
          const glintFactor = g.playerGlinting ? 2.2 : (g.playerScoped ? 1.3 : 1);
          this.detect += cfg.rate * dt * 0.09 * coneFactor * distFactor * exposeFactor * glintFactor;
        }
      } else {
        this.detect = Math.max(0, this.detect - dt * 0.015);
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
    this.boltTimer = 3.4;
    this.aimTimer = 0.4 + Math.random() * 0.5;
    this.game.enemyFired(hit);
  }

  onPlayerShot(missed) {
    // A muzzle flash across the valley is impossible to miss.
    if (this.game.phase !== 'snipe') return;
    if (missed && this.state === 'scanning') {
      this.detect = 1;
      this.state = 'aiming';
      this.aimTimer = this.cfg.aimTime * (0.7 + Math.random() * 0.5);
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
