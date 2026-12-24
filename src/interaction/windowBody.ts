import type { Layout } from '../core/layout';
import { waterPush, type Push } from '../core/tank';

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

/**
 * The window as a heavy object on a damped spring, stepped at a fixed rate. The smoothed acceleration
 * it reports is what drives the water, see `push`.
 */
export class WindowBody {
  x = 0; y = 0; vx = 0; vy = 0; ax = 0; ay = 0;
  roll = 0; yaw = 0;
  dragging = false;
  /** It moves by its own will: as firmly as in a hand, though nobody holds it. */
  driven = false;
  /** A lean of its own on top of the one its weight gives it. It never puts a corner through the desk. */
  tilt = 0;
  targetX = 0; targetY = 0;
  private swing = 0; private lean = 0;
  private vRoll = 0; private vYaw = 0;
  private kick = 0; private heave = 0;
  /** Extra room kept under the window, so a bent corner never touches the desk. */
  clearance = 0;
  private prev = { x: 0, y: 0, roll: 0, yaw: 0 };
  calm = false;

  constructor(private layout: Layout) {
    this.snapHome();
  }

  setLayout(layout: Layout): void {
    // Keep the same relative place inside the new limits.
    const rel = (v: number, a: number, b: number) => (b > a ? (v - a) / (b - a) : 0.5);
    const o = this.layout.bounds;
    const fx = rel(this.targetX, o.minX, o.maxX);
    const dy = this.targetY - this.layout.home.y;
    this.layout = layout;
    const b = layout.bounds;
    this.dragging = this.driven = false; this.tilt = 0;
    this.targetX = this.x = b.minX + fx * (b.maxX - b.minX);
    this.targetY = this.y = clamp(layout.home.y + dy, b.minY, b.maxY);
    this.vx = this.vy = 0;
    this.savePrev();
  }

  snapHome(): void {
    this.targetX = this.x = this.layout.home.x;
    this.targetY = this.y = this.layout.home.y;
    this.vx = this.vy = this.ax = this.ay = 0;
    this.roll = this.yaw = this.vRoll = this.vYaw = this.swing = this.lean = this.tilt = 0; this.driven = false;
    this.kick = this.heave = 0;
    this.savePrev();
  }

  aim(x: number, y: number): void {
    const b = this.layout.bounds;
    this.targetX = clamp(x, b.minX, b.maxX);
    this.targetY = clamp(y, b.minY + this.clearance, b.maxY);
  }

  goHome(): void { this.dragging = false; this.aim(this.layout.home.x, this.layout.home.y); }

  /** Let go: the window glides on for a moment instead of stopping dead. */
  release(): void {
    if (!this.dragging) return;
    this.dragging = false;
    const glide = this.calm ? 0 : 0.14;
    this.aim(this.x + this.vx * glide, this.y + this.vy * glide);
  }

  step(dt: number): void {
    this.savePrev();
    const firm = this.dragging || this.driven, k = firm ? 560 : 120;
    const c = 2 * (firm ? 0.88 : 0.95) * Math.sqrt(k);
    const ax = clamp(k * (this.targetX - this.x) - c * this.vx, -260, 260);
    const b = this.layout.bounds, minY = b.minY + this.clearance;
    const ay = clamp(k * (Math.max(this.targetY, minY) - this.y) - c * this.vy, -260, 260);
    this.vx += ax * dt; this.vy += ay * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.x < b.minX || this.x > b.maxX) { this.x = clamp(this.x, b.minX, b.maxX); this.vx = 0; }
    if (this.y < minY || this.y > b.maxY) { this.y = clamp(this.y, minY, b.maxY); this.vy = 0; }

    // Low-passed acceleration: what the water and the frame actually feel.
    const f = 1 - Math.exp(-dt * 38);
    this.ax += (ax - this.ax) * f;
    this.ay += (ay - this.ay) * f;

    if (this.calm) { this.roll = this.swing = this.lean = this.yaw = this.kick = this.heave = 0; return; }

    this.vRoll += (190 * (clamp(-this.ax * 0.0006, -0.022, 0.022) - this.swing) - 17 * this.vRoll) * dt;
    this.swing += this.vRoll * dt;
    this.lean = Math.abs(this.lean) + Math.abs(this.tilt) < 1e-5 ? 0 : this.lean + (this.tilt - this.lean) * (1 - Math.exp(-dt * 40));
    const { w, h } = this.layout.win, most = Math.max(Math.abs(this.swing), (this.y - h / 2 - this.clearance - 0.04) / (w / 2));
    this.roll = this.lean ? clamp(this.swing + this.lean, -most, most) : this.swing;
    this.vYaw += (150 * (clamp(this.vx * 0.012, -0.07, 0.07) - this.yaw) - 16 * this.vYaw) * dt;
    this.yaw += this.vYaw * dt;

    this.kick *= Math.exp(-dt * 14);
    this.heave *= Math.exp(-dt * 3.2);
  }

  /** A soft knock on the frame, felt only by the water. Used when the latch opens. */
  nudge(v: number): void { if (!this.calm) this.kick += v; }

  /** The whole lagoon leans on the glass: sends a wave at the corner as it opens. */
  surge(v: number): void { if (!this.calm) this.heave = v; }

  /** What the water feels right now. Nothing at all when motion is reduced. */
  get push(): Push {
    if (this.calm) return waterPush(0, 0, 0);
    const p = waterPush(this.ax + this.kick, this.ay, this.roll, this.layout.kind === 'portrait' ? 2.4 : 1);
    p.z -= this.heave;
    return p;
  }

  sample(alpha: number) {
    const p = this.prev;
    const m = (a: number, b: number) => a + (b - a) * alpha;
    return { x: m(p.x, this.x), y: m(p.y, this.y), roll: m(p.roll, this.roll), yaw: m(p.yaw, this.yaw) };
  }

  private savePrev(): void {
    const p = this.prev;
    p.x = this.x; p.y = this.y; p.roll = this.roll; p.yaw = this.yaw;
  }
}
