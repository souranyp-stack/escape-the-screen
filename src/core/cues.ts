export interface Where { x: number; y: number; z: number }
/** Moments worth hearing. Nothing here makes a sound; src/audio listens. */
export type Cue = 'jolt' | 'thump' | 'rattle' | 'lap' | 'latch' | 'strain' | 'breach' | 'flood' | 'roots' | 'leap' | 'splash' | 'settle' | 'drain' | 'seal';

export class Cues {
  /** 0..1, read every frame: water over the lip, and how much the lagoon is swinging. */
  readonly levels = { flow: 0, slosh: 0 };
  private readonly listeners = new Set<(c: Cue, strength: number, at: Where) => void>();
  on(fn: (c: Cue, strength: number, at: Where) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** `at` is where it happens in the room. */
  send(c: Cue, at: Where, strength = 1): void { for (const fn of this.listeners) fn(c, strength, at); }
}
