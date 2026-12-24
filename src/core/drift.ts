import { CAMERA_Z, FOLDER_W, type FolderSpot, type Layout } from './layout';

/** How far a folder may stray from its place, in metres. Enough to notice, never enough to lose one. */
export const TETHER = 0.24;
/** Water that starts to lift a card folder, and water that carries it. */
const LIFTS = 0.018, FLOATS = 0.042;

/** The view narrows towards the camera; this leaves a folder there whole, with a little air. */
export const folderSide = (l: Layout, s: FolderSpot) => l.view.right * (CAMERA_Z - s.z - TETHER) / CAMERA_Z - (FOLDER_W / 2) * s.s - 0.04;

/**
 * One card folder standing in moving water. Dry, it stays put. In a few centimetres the current starts to slide it,
 * it rises a little, leans and turns, and a loose tether brings it back. On the way home the tether tightens.
 */
export class Drifter {
  x: number; z: number; yaw: number;
  /** Rise, lean across the current and lean along the view, on top of how it stands at rest. */
  lift = 0; roll = 0; pitch = 0;
  private vx = 0; private vz = 0; private vyaw = 0; private vroll = 0; private vpitch = 0; private vlift = 0;
  private wet = 0; private u = 0; private w = 0; private age = 0;
  /** The latest reading. The folder eases towards it, so rare readings never show. */
  private read = [0, 0, 0] as [number, number, number];
  /** `side` is how far from the middle its centre may go and still be wholly on screen. */
  constructor(readonly home: FolderSpot, private readonly seed: number, private readonly side = Infinity) { this.x = home.x; this.z = home.z; this.yaw = home.ry; }

  /** What the pool reports: depth, and the current at its foot. */
  feel(depth: number, u: number, w: number): void { const s = Math.hypot(u, w), k = s > 1.2 ? 1.2 / s : 1; this.read = [depth, u * k, w * k]; }
  rest(): void { this.x = this.home.x; this.z = this.home.z; this.yaw = this.home.ry; this.lift = this.roll = this.pitch = this.vx = this.vz = this.vyaw = this.vroll = this.vpitch = this.vlift = this.wet = this.u = this.w = this.age = 0; this.read = [0, 0, 0]; }

  /** True while it moves enough to need drawing again. */
  step(dt: number, leaving: boolean, calm: boolean): boolean {
    this.age += dt; const ease = 1 - Math.exp(-dt * 3); this.wet += (this.read[0] - this.wet) * ease; this.u += (this.read[1] - this.u) * ease; this.w += (this.read[2] - this.w) * ease;
    const h = this.home, up = leaving ? 0 : Math.max(0, Math.min(1, (this.wet - LIFTS) / (FLOATS - LIFTS))), a = up * up * (3 - 2 * up) * (calm ? 0.35 : 1);
    const dx = this.x - h.x, dz = this.z - h.z, far = Math.hypot(dx, dz), turned = this.yaw - h.ry;
    if (leaving) {
      // Home before the desk is dry: pulled, without overshoot.
      const k = 26, c = 2 * Math.sqrt(k); this.vx += (-k * dx - c * this.vx) * dt; this.vz += (-k * dz - c * this.vz) * dt; this.vyaw += (-k * turned - c * this.vyaw) * dt;
    } else {
      // The current carries it; whatever weight still rests on the desk holds it back.
      const drag = 2.6 * a, rub = 9 * (1 - a) + 0.5, pull = (1.1 + 26 * Math.max(0, far / TETHER - 0.72)) * (0.15 + a);
      const eddy = Math.sin(this.age * 0.61 + this.seed * 2.1) * 0.05 * a;
      this.vx += (drag * (this.u - this.vx) - rub * this.vx - pull * dx + eddy) * dt; this.vz += (drag * (this.w - this.vz) - rub * this.vz - pull * dz - eddy * 0.6) * dt;
      this.vyaw += (a * (1.5 * (this.u * Math.sin(this.yaw) + this.w * Math.cos(this.yaw)) * Math.sin(this.seed + 1) + 0.16 * Math.sin(this.age * 0.47 + this.seed * 1.7)) - (1.6 + 6 * (1 - a)) * this.vyaw - 1.5 * turned) * dt;
    }
    this.x += this.vx * dt; this.z += this.vz * dt; this.yaw += this.vyaw * dt;
    const most = 0.26; if (Math.abs(this.yaw - h.ry) > most) { this.yaw = h.ry + most * Math.sign(this.yaw - h.ry); this.vyaw = 0; } // its label keeps facing us
    const q = Math.hypot(this.x - h.x, this.z - h.z); if (q > TETHER) { const k = TETHER / q; this.x = h.x + (this.x - h.x) * k; this.z = h.z + (this.z - h.z) * k; this.vx *= 0.5; this.vz *= 0.5; }
    const edge = Math.max(this.side, Math.abs(h.x)); if (Math.abs(this.x) > edge) { this.x = edge * Math.sign(this.x); this.vx = 0; }
    // It bobs and leans like something light, with its foot in the water.
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), ru = this.u - this.vx, rw = this.w - this.vz, across = ru * cy - rw * sy, along = ru * sy + rw * cy;
    const lift = a * Math.min(0.022, Math.max(0, this.wet - LIFTS) * 0.55) + a * 0.003 * Math.sin(this.age * 1.9 + this.seed), roll = a * (-0.10 * across + 0.022 * Math.sin(this.age * 1.13 + this.seed * 3)), pitch = a * (0.16 * along - 0.03 + 0.018 * Math.sin(this.age * 0.83 + this.seed * 5));
    const K = 30, C = 7; this.vlift += (K * (lift - this.lift) - 2 * C * this.vlift) * dt; this.vroll += (K * (Math.max(-0.12, Math.min(0.12, roll)) - this.roll) - C * this.vroll) * dt; this.vpitch += (K * (Math.max(-0.14, Math.min(0.14, pitch)) - this.pitch) - C * this.vpitch) * dt;
    this.lift = Math.max(0, this.lift + this.vlift * dt); this.roll += this.vroll * dt; this.pitch += this.vpitch * dt;
    return a > 0 || Math.abs(this.vx) + Math.abs(this.vz) + Math.abs(this.vyaw) + Math.abs(this.vroll) + Math.abs(this.vpitch) > 1e-5;
  }
}
