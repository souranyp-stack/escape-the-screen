import { Mixer } from './mixer';
import type { Tape } from './sound';
import { loadBank } from './sounds';

/** Renders a recorded run to samples, faster than real time and without a loudspeaker. */
export async function render(tape: Tape, seconds: number, volume = 1, rate = 48000): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), m = new Mixer(ctx, await loadBank(ctx), volume, 0);
  m.gate.gain.setValueAtTime(0, 0); m.gate.gain.linearRampToValueAtTime(1, 0.25);
  for (const e of tape) if (e.t < seconds) { if ('scene' in e) m.follow(e.scene, e.t); else m.cue(e.cue, e.strength, e.at, e.t); }
  return ctx.startRendering();
}
