/** Seconds of the loop repeated at both ends of each file, so a decoder's added silence never falls inside the loop. Matches scripts/assets/audio.mjs. */
export const PAD = 0.3;
/** Running sounds and the length of one turn, in seconds. */
export const BEDS = { shore: 22, breeze: 18, fall: 20, trickle: 19, slosh: 14 } as const;
export const SHOTS = ['latch', 'seal', 'creak', 'tick', 'breach', 'spill', 'lap1', 'lap2', 'lap3', 'splash1', 'splash2', 'roots', 'drain'] as const;
export type Bed = keyof typeof BEDS;
/** `thump` is made here, not loaded: the weight of the window coming down. */
export type Shot = (typeof SHOTS)[number] | 'thump';
export type Bank = Record<Bed | Shot, AudioBuffer>;

export async function loadBank(ctx: BaseAudioContext, signal?: AbortSignal): Promise<Bank> {
  const names = [...(Object.keys(BEDS) as Bed[]), ...SHOTS];
  const all = await Promise.all(names.map(async (n) => {
    const r = await fetch(`${import.meta.env.BASE_URL}audio/${n}.mp3`, { signal: signal ?? null });
    if (!r.ok) throw new Error(`${n}: ${r.status}`);
    return [n, await ctx.decodeAudioData(await r.arrayBuffer())] as const;
  }));
  return { ...Object.fromEntries(all), thump: thump(ctx) } as Bank;
}

/** A low, falling note that dies at once, with a dull knock at its front so small loudspeakers have something to play. */
function thump(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate, n = Math.round(rate * 0.7), b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0); let turn = 0, seed = 11, dull = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate; turn += (2 * Math.PI * (40 + 62 * Math.exp(-t * 16))) / rate; seed = (seed * 16807) % 2147483647; dull += (seed / 1073741823.5 - 1 - dull) * 0.09;
    d[i] = Math.min(1, t / 0.003) * Math.min(1, (0.7 - t) / 0.05) * (0.8 * Math.sin(turn) * Math.exp(-t * 8) + 1.1 * dull * Math.exp(-t * 38));
  }
  return b;
}
