// The red/blue side split: a translucent "storm wall" style divider plus
// ground tinting (done in terrain.refreshColors via a tint callback).

import * as THREE from 'three';

export class Zones {
  constructor(scene) {
    this.scene = scene;
    this.axis = 'x';     // 'x': wall at x=offset (east/west sides); 'z': wall at z=offset
    this.offset = 0;
    this.visible = true;
    this.wall = null;
  }

  /** 'red' | 'blue' for a world position. Red owns the negative side. */
  sideOf(x, z) {
    const v = this.axis === 'x' ? x : z;
    return v < this.offset ? 'red' : 'blue';
  }

  /** Tint callback handed to the terrain (null when overlay hidden). */
  tintFn() {
    if (!this.visible) return null;
    return (x, z) => this.sideOf(x, z);
  }

  rebuild(terrain) {
    if (this.wall) {
      this.scene.remove(this.wall);
      this.wall.geometry.dispose();
      this.wall.material.dispose();
    }
    const span = (this.axis === 'x' ? terrain.depth : terrain.width) + 8;
    const height = 30;
    const geo = new THREE.PlaneGeometry(span, height);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa04ae0,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.wall = new THREE.Mesh(geo, mat);
    this.wall.position.y = height / 2 - 4;
    if (this.axis === 'x') {
      this.wall.rotation.y = Math.PI / 2;
      this.wall.position.x = this.offset;
    } else {
      this.wall.position.z = this.offset;
    }
    this.wall.visible = this.visible;
    this.wall.renderOrder = 5;
    this.scene.add(this.wall);
  }

  setVisible(v) {
    this.visible = v;
    if (this.wall) this.wall.visible = v;
  }

  /** Clamp a point onto the given side, keeping a small margin off the wall. */
  clampToSide(x, z, side, margin = 3) {
    if (this.axis === 'x') {
      if (side === 'red' && x > this.offset - margin) x = this.offset - margin;
      if (side === 'blue' && x < this.offset + margin) x = this.offset + margin;
    } else {
      if (side === 'red' && z > this.offset - margin) z = this.offset - margin;
      if (side === 'blue' && z < this.offset + margin) z = this.offset + margin;
    }
    return { x, z };
  }
}
