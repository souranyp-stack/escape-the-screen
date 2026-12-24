import type { TankDetail } from './tank';

export type TierName = 'high' | 'medium' | 'low';

export interface Tier {
  name: TierName;
  maxDpr: number;
  /** Reflection target size relative to the canvas. 0 turns the pass off. The lowest tier only pays for it while water lies on the desk. */
  reflection: number;
  shadowMap: number;
  marchSteps: number;
  waterSegments: number;
  /** Size of the still-water mirror relative to the canvas. 0 reflects the sky only. */
  mirror: number;
  /** Grid and rate of the wave solver. */
  tank: TankDetail;
  /** The escaped water: parcels along the lip, layers of falling sheet, spray budget, size of a pool cell, and whether water bends what is behind it. */
  spill: { cols: number; layers: number; drops: number; cell: number; grab: boolean };
  /** Share of the plants that are grown. Fixed when the page loads. */
  foliage: number;
}

export const TIERS: Record<TierName, Tier> = {
  high: { name: 'high', maxDpr: 2, reflection: 0.5, shadowMap: 2048, marchSteps: 14, waterSegments: 340, mirror: 0.5, tank: { nx: 256, nz: 160, hz: 240 }, spill: { cols: 160, layers: 2, drops: 4096, cell: 0.034, grab: true }, foliage: 1 },
  medium: { name: 'medium', maxDpr: 2, reflection: 0.33, shadowMap: 1024, marchSteps: 11, waterSegments: 230, mirror: 0.33, tank: { nx: 192, nz: 120, hz: 240 }, spill: { cols: 112, layers: 2, drops: 2048, cell: 0.042, grab: true }, foliage: 0.55 },
  low: { name: 'low', maxDpr: 1.25, reflection: 0.25, shadowMap: 512, marchSteps: 9, waterSegments: 130, mirror: 0, tank: { nx: 128, nz: 80, hz: 120 }, spill: { cols: 72, layers: 1, drops: 768, cell: 0.055, grab: false }, foliage: 0.4 },
};

export function chooseTier(env: { coarse: boolean; cores: number; override?: string | null }): Tier {
  const o = env.override as TierName | null | undefined;
  if (o && o in TIERS) return TIERS[o];
  if (env.cores <= 4) return TIERS.low;
  return env.coarse ? TIERS.medium : TIERS.high;
}

/**
 * Whether the lighter copies of the scans and pictures will do (a fifth of the download): on a phone, whose screen cannot show more,
 * and for anyone saving data. `side` is the shorter side of the screen in CSS px, so turning the phone changes nothing. Tablets get it all.
 */
export function lightAssets(env: { coarse: boolean; side: number; saveData: boolean; override?: string | null }): boolean {
  if (env.override === 'full' || env.override === 'lite') return env.override === 'lite';
  return env.saveData || (env.coarse && env.side < 600);
}

/** From best to lightest. A slightly softer picture is far less noticeable than fewer leaves, so that goes first. */
const LADDER: [TierName, number][] = [['high', 1], ['high', 0.84], ['high', 0.7], ['medium', 0.84], ['low', 1]];

/**
 * Steps down the ladder when the average frame rate stays low. Never steps back up, so it cannot flicker.
 * The average matters: a scene just over budget drops every other frame, never two in a row.
 * Slow pacing alone proves nothing: browsers throttle covered windows, and phones cap at 30 fps to
 * save power. So before giving up quality it asks `probe` what a frame really costs to draw.
 */
export class QualityGovernor {
  /** Share of the screen's own sharpness to draw at. */
  scale = 1;
  private sum = 0;
  private count = 0;
  private rest = 0;
  constructor(public tier: Tier, private readonly budgetMs = 19.5, private patience = 100, private readonly costMs = 15, private readonly badMs = 27) {}

  sample(frameMs: number, probe: () => number): boolean {
    if (frameMs > 250) return false; // a hidden tab or a stall, not a slow GPU
    if (this.rest > 0) { this.rest--; return false; } // let the last change settle: rebuilding buffers costs a few frames
    this.sum += frameMs;
    if (++this.count < this.patience) return false;
    const mean = this.sum / this.count;
    this.sum = this.count = 0;
    if (this.tier.name === 'low') return false;
    const at = LADDER.findIndex(([n, s]) => n === this.tier.name && s <= this.scale), [name, scale] = LADDER[at + 1]!;
    // Losing a little sharpness is cheap. Losing plants and reflections takes a much slower machine.
    if (mean <= (name === this.tier.name ? this.budgetMs : this.badMs)) return false;
    if (probe() < this.costMs) {
      this.patience = Math.min(this.patience * 2, 1440); // throttled, not slow: ask less often
      return false;
    }
    this.tier = TIERS[name]; this.scale = scale; this.rest = 40;
    return true;
  }
}
