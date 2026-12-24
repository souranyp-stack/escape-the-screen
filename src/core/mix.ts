/** What the ear needs to know about the scene, sampled once a frame. */
export interface Scene {
  /** Water over the lip, 0..1. */ flow: number;
  /** Metres from the lip to the desk. */ drop: number;
  /** How much the lagoon is swinging, 0..1. */ slosh: number;
  /** Middle of the fall, on the plane of the glass. */ x: number;
}

export interface Mix { shore: number; breeze: number; fall: number; trickle: number; slosh: number; /** Hz: thin falls are dull, big ones bright. */ bright: number }

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Levels for the five running sounds. The fall hands over between a trickle and a full pour at equal power, so
 * there is no dip in the middle, and both are silent the moment nothing runs. `t` only makes the air wander.
 */
export function mix(s: Scene, t: number): Mix {
  const flow = Math.min(1, Math.max(0, s.flow)), body = smooth(0.03, 0.34, flow), far = 0.55 + 0.45 * Math.min(1, Math.max(0, s.drop) / 0.9);
  const on = Math.min(1, flow / 0.04), duck = 1 - 0.4 * body;
  // Three slow, unrelated swells: with loops of unequal length the background never repeats within an hour.
  const air = 1 + 0.22 * Math.sin(t * 0.113) + 0.16 * Math.sin(t * 0.271 + 1), sea = 1 + 0.16 * Math.sin(t * 0.087 + 2) + 0.08 * Math.sin(t * 0.197);
  return {
    shore: 0.5 * sea * duck, breeze: 0.55 * air * duck,
    fall: on * Math.sin((body * Math.PI) / 2) * (0.4 + 1.1 * flow ** 0.6) * far,
    trickle: on * Math.cos((body * Math.PI) / 2) * (0.45 + 0.55 * Math.min(1, flow / 0.3)) * far,
    slosh: 0.85 * Math.max(0, Math.min(1, s.slosh) - 0.05) ** 0.8,
    bright: 2600 + 12400 * Math.sqrt(flow),
  };
}
