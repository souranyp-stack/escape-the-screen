import * as THREE from 'three';
import { CAMERA_Z, type Layout } from './layout';

/** Camera with a shifted lens. It never pitches, so verticals stay vertical and z = 0 maps 1:1 to CSS px. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.5, 1400);
  /** Same lens, mirrored in the floor, for the reflection pass. */
  readonly mirror = new THREE.PerspectiveCamera(40, 1, 0.5, 1400);
  private readonly css = new THREE.Matrix4();
  private readonly tmp = new THREE.Matrix4();
  private readonly ray = new THREE.Vector3();
  private vw = 1; private vh = 1;

  constructor() { this.mirror.matrixAutoUpdate = false; }

  /** `part` draws only a band of the picture: how far down it starts and how tall it is, in CSS px. */
  setLayout(l: Layout, part?: { top: number; height: number }): void {
    this.vw = l.vw; this.vh = part ? part.height : l.vh;
    const top = l.view.top - (part ? part.top / l.ppu : 0), bottom = part ? top - part.height / l.ppu : l.view.bottom;
    const c = this.camera;
    const k = c.near / CAMERA_Z;
    c.position.set(0, l.eyeY, CAMERA_Z);
    c.projectionMatrix.makePerspective(l.view.left * k, l.view.right * k, (top - l.eyeY) * k, (bottom - l.eyeY) * k, c.near, c.far);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.updateMatrixWorld();

    // Reflecting across y = 0 and rolling half a turn keeps triangle winding intact.
    const m = this.mirror;
    if (l.view.left === -l.view.right) m.projectionMatrix.copy(c.projectionMatrix);
    else m.projectionMatrix.makePerspective(-l.view.right * k, -l.view.left * k, (top - l.eyeY) * k, (bottom - l.eyeY) * k, c.near, c.far); // half a turn swaps the sides
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    m.matrix.makeRotationZ(Math.PI).setPosition(0, -l.eyeY, CAMERA_Z);
    m.matrixWorld.copy(m.matrix);
    m.matrixWorldInverse.copy(m.matrix).invert();
  }

  /** World to reflection-texture coordinates. */
  reflectionMatrix(out: THREE.Matrix4): void {
    out.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(this.mirror.projectionMatrix).multiply(this.mirror.matrixWorldInverse);
  }

  /** Pointer (CSS px in the canvas) to the plane z = `z`. */
  toPlane(px: number, py: number, z = 0): { x: number; y: number } {
    const c = this.camera;
    this.ray.set((px / this.vw) * 2 - 1, 1 - (py / this.vh) * 2, 0.5).unproject(c).sub(c.position);
    const t = (z - c.position.z) / this.ray.z;
    return { x: c.position.x + this.ray.x * t, y: c.position.y + this.ray.y * t };
  }

  toPixels(p: THREE.Vector3): { x: number; y: number } {
    const v = this.ray.copy(p).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.vw, y: ((1 - v.y) / 2) * this.vh };
  }

  /**
   * CSS transform that pins an element of w x h units to a rectangle in an object's space,
   * using the very same matrices the GPU uses. Drift is impossible by construction.
   */
  cssMatrix(world: THREE.Matrix4, x: number, y: number, w: number, h: number, pxPerUnit: number): string {
    const s = 1 / pxPerUnit;
    this.css.set(this.vw / 2, 0, 0, this.vw / 2, 0, -this.vh / 2, 0, this.vh / 2, 0, 0, 1, 0, 0, 0, 0, 1)
      .multiply(this.camera.projectionMatrix)
      .multiply(this.camera.matrixWorldInverse)
      .multiply(world)
      .multiply(this.tmp.set(s, 0, 0, x - w / 2, 0, -s, 0, y + h / 2, 0, 0, 1, 0, 0, 0, 0, 1));
    const e = this.css.elements;
    const k = 1 / e[15]!;
    const f = (i: number) => (e[i]! * k).toFixed(9);
    // The depth row is flattened: these are flat hit areas, not a 3D context.
    return `matrix3d(${f(0)},${f(1)},0,${f(3)},${f(4)},${f(5)},0,${f(7)},0,0,1,0,${f(12)},${f(13)},0,1)`;
  }
}
