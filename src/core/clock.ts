/**
 * Fixed-step simulation clock. Real time is accumulated and spent in equal steps, so the
 * simulation gives the same result at 30, 60 or 120 fps. `alpha` blends the last two states.
 */
export class FixedClock {
  readonly step: number;
  private readonly maxDelta: number;
  private acc = 0;
  private ticks = 0;

  constructor(hz = 120, maxDelta = 0.1) {
    this.step = 1 / hz;
    this.maxDelta = maxDelta;
  }

  get time(): number { return this.ticks * this.step; }
  get alpha(): number { return this.acc / this.step; }
  /** Simulated time including the unspent fraction. */
  get renderTime(): number { return this.time + this.acc; }

  /** Long gaps (hidden tab, breakpoint) are dropped instead of replayed. */
  advance(delta: number, tick: (dt: number, time: number) => void): number {
    this.acc += Math.min(Math.max(delta, 0), this.maxDelta);
    let n = 0;
    while (this.acc >= this.step - 1e-9) {
      this.acc = Math.max(0, this.acc - this.step);
      this.ticks++;
      n++;
      tick(this.step, this.time);
    }
    return n;
  }

  reset(): void { this.acc = 0; this.ticks = 0; }
}
