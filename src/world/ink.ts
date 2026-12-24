import * as THREE from 'three';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

/**
 * Lettering and icons printed onto scene surfaces at the exact pixel density they are seen at.
 * Because they live in the scene, water and roots can later pass in front of them correctly.
 */
export class Ink {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private w = 0; private h = 0; private density = 1;

  constructor(private draw: Draw) {
    const map = new THREE.CanvasTexture(this.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, premultipliedAlpha: true }),
    );
    this.mesh.renderOrder = 5;
  }

  /** `ppu` = CSS px per unit; the draw callback works in CSS px. */
  set(w: number, h: number, ppu: number, dpr: number): void {
    this.w = w * ppu; this.h = h * ppu;
    this.density = dpr;
    this.mesh.scale.set(w, h, 1);
    this.canvas.width = Math.max(2, Math.round(this.w * dpr));
    this.canvas.height = Math.max(2, Math.round(this.h * dpr));
    this.mesh.material.map!.dispose();
    this.redraw();
  }

  redraw(draw?: Draw): void {
    if (draw) this.draw = draw;
    const c = this.canvas.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.scale(this.density, this.density);
    this.draw(c, this.w, this.h);
    this.mesh.material.map!.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.map!.dispose();
    this.mesh.material.dispose();
  }
}

export const SERIF = '"Newsreader Variable"';
export const SANS = '"Instrument Sans Variable"';
