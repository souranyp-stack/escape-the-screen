import { CAMERA_Z, GLASS_Z, type Layout } from './layout';

/**
 * The body of water the solver works on, derived from the frame. Lagoon space, D = metres behind the glass.
 *
 * Walls: the glass (D = 0) and the frame's right side, carried back along the line of sight so water climbs
 * the frame at every distance. The left is the beach. The far end is open sea, which soaks waves up.
 * The grid is sheared to follow that slanted wall, and its rows widen with distance:
 *   x = xi + shear * D,   D = a * (exp(v) - 1),   v = 0..1
 */
export interface Tank {
  nx: number; nz: number;
  /** Left and right limits of xi. `xi1` is the inside of the frame. */
  xi0: number; xi1: number;
  shear: number; a: number; far: number;
  /** Seconds per solver step. */
  dt: number;
  /** Fastest wave plus flow, in m/s, that the grid can carry without blowing up. */
  limit: number;
}

export interface TankDetail { nx: number; nz: number; hz: number }

export const FAR = 12.5;
/** Deepest water the waves feel. The sea looks deeper, but at window scale faster waves would read as a shaking bowl. */
export const WAVE_DEPTH = 0.62;
export const GRAVITY = 9.81;
/** Flow is capped here, well inside `limit`. */
export const MAX_SPEED = 2.8;
/** From the camera to the glass. */
const EYE = CAMERA_Z - GLASS_Z;

export function computeTank(l: Pick<Layout, 'opening' | 'shoreShift'>, q: TankDetail, shoreX: (d: number) => number): Tank {
  const xi1 = l.opening.x + l.opening.w / 2, shear = xi1 / EYE;
  let xi0 = Infinity; // far enough left to leave dry sand beyond the highest wave
  for (let d = 0; d <= FAR - 1; d += 0.25) xi0 = Math.min(xi0, shoreX(d) + l.shoreShift - shear * d - 0.9);
  const a = FAR / (Math.E - 1), dt = 1 / q.hz;
  const dx = (xi1 - xi0) / q.nx, dz = a / q.nz;
  return { nx: q.nx, nz: q.nz, xi0, xi1, shear, a, far: FAR, dt, limit: 1 / (dt * (Math.hypot(1, shear) / dx + 1 / dz)) };
}

export const depthAt = (t: Tank, v: number) => t.a * (Math.exp(v) - 1);

export interface Push { x: number; z: number; g: number }

/**
 * What the water feels when the window is shoved: the opposite of the frame's acceleration, scaled to the
 * lagoon and softly limited so no drag, however violent, can throw it out of the frame. `gain` makes up for
 * narrow screens, where the window has little room to be thrown about.
 */
export function waterPush(ax: number, ay: number, roll: number, gain = 1): Push {
  const soft = (v: number, lim: number) => lim * Math.tanh(v / lim);
  return {
    x: soft(-ax * 0.22 * gain, 12) - GRAVITY * Math.sin(roll),
    z: soft(ay * 0.08 * gain, 5),                       // lifting tips the frame back a little, so vertical drags move water too
    g: GRAVITY + soft(ay * 0.12, 4.5),             // lifted: heavier. dropped: lighter
  };
}
