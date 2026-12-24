import { GRAVITY, WAVE_DEPTH } from './tank';

/**
 * The swing of the lagoon as one heavy mass, for the ear only: the picture uses the real solver on the GPU, which
 * cannot be read every frame. It is pushed by the same force, swings at the pace of a wave crossing the front of the
 * tank and back, and tells when it piles up against a side.
 */
export class Slosh {
  private x = 0; private v = 0; private e = 0; private rest = 0;
  private readonly w: number;
  constructor(width = 3) { this.w = (Math.PI * Math.sqrt(GRAVITY * WAVE_DEPTH)) / width; }

  /** How much it is moving, 0..1. Rises quickly, dies away slowly. */
  get energy(): number { return this.e; }

  /** Returns how hard the water has just met a side, signed: minus is left. Zero at every other moment. */
  step(dt: number, push: number): number {
    const was = this.v, w = this.w;
    this.v += (push - w * w * this.x - 2 * 0.13 * w * this.v) * dt; this.x += this.v * dt; this.rest -= dt;
    const now = Math.min(1, Math.hypot(this.v, w * this.x) / 1.6);
    this.e += (now - this.e) * (1 - Math.exp(-dt * (now > this.e ? 9 : 1.1)));
    if (was * this.v > 0 || this.rest > 0) return 0;
    const hit = Math.min(1, Math.abs(this.x) * w / 1.6); if (hit < 0.16) return 0;
    this.rest = 0.45; return hit * Math.sign(this.x);
  }

  still(): void { this.x = this.v = this.e = this.rest = 0; }
}
