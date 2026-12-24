// Turns the recordings in assets-src/audio into the game's sounds. node scripts/assets/audio.mjs
// Nothing is played: ffmpeg decodes, this file cuts, loops and levels, ffmpeg encodes. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
const SRC = 'assets-src/audio', OUT = 'public/audio', RATE = 44100;
mkdirSync(OUT, { recursive: true });

/** Loops, folded over themselves so the end runs into the start. `len` is one turn; files carry PAD extra at both ends, see src/audio/sounds.ts. */
export const PAD = 0.3;
const BEDS = {
  shore: { from: 'shore-bed', len: 22, low: 60, lufs: -26, knee: 0.22 }, breeze: { from: 'breeze-bed', len: 18, low: 90, lufs: -28 },
  fall: { from: 'waterfall-full', len: 20, low: 70, lufs: -23 }, trickle: { from: 'thin-b', len: 19, low: 180, lufs: -27 },
  slosh: { from: 'slosh-bed', len: 14, low: 150, lufs: -27 },
};
/** Single sounds, in mono so they can be placed in the room. `cut` is start and end in seconds. */
const SHOTS = {
  latch: { from: 'latch', cut: [0.3, 0.75], low: 80 }, seal: { from: 'seal', cut: [0, 0.95], low: 70 },
  creak: { from: 'strain-b', cut: [0, 1.18], low: 90 }, tick: { from: 'strain-c', cut: [0, 0.98], low: 110 },
  breach: { from: 'breach-c', cut: [0, 1.9], low: 60, eq: 'equalizer=f=378:t=o:w=0.7:g=-17,equalizer=f=298:t=o:w=0.4:g=-8' }, spill: { from: 'breach-b', cut: [0.24, 2.3], low: 70 },
  lap1: { from: 'lap-a', cut: [0, 1.5], low: 115 }, lap2: { from: 'lap-b', cut: [0.05, 1.95], low: 115 }, lap3: { from: 'lap-c', cut: [0.05, 1.3], low: 100 },
  splash1: { from: 'fish-splash-a', cut: [0.4, 1.15], low: 90 }, splash2: { from: 'fish-splash-b', cut: [0.05, 0.75], low: 90 },
  roots: { from: 'roots-b', cut: [0, 9.9], low: 170 }, drain: { from: 'drain-away', cut: [0.2, 2.4], low: 170 },
};
const read = (f, ch, low, eq) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', `${SRC}/${f}.mp3`, '-af', `highpass=f=${low},highpass=f=${low}${eq ? `,${eq}` : ''}`, '-ac', ch, '-ar', RATE, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const write = (name, x, ch, q) => { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', RATE, '-ac', ch, '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', q, `${OUT}/${name}.mp3`], { input: Buffer.from(x.buffer) }); return statSync(`${OUT}/${name}.mp3`).size; };
const loud = (x, ch) => { const r = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -f f32le -ar ${RATE} -ac ${ch} -i - -af ebur128=framelog=quiet -f null - 2>&1 | grep 'I:' | tail -1`], { input: Buffer.from(x.buffer) }); return parseFloat(String(r).split('I:')[1]); };
let total = 0;
for (const [name, o] of Object.entries(BEDS)) {
  const x = read(o.from, 2, o.low), n = Math.round(o.len * RATE), over = Math.min(Math.round(1.5 * RATE), x.length / 2 - n - 2000), pad = Math.round(PAD * RATE), one = new Float32Array(n * 2), y = new Float32Array((n + pad * 2) * 2), skip = 1000; // the codec's own silence at the start
  if (over < RATE * 0.5) throw new Error(`${name} is too short to fold`);
  // Equal power, because the two ends have nothing in common.
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { const a = x[(skip + i) * 2 + c], t = i / over; one[i * 2 + c] = i < over ? a * Math.sin(t * Math.PI / 2) + x[(skip + n + i) * 2 + c] * Math.cos(t * Math.PI / 2) : a; }
  const g = 10 ** ((o.lufs - loud(one, 2)) / 20); let peak = 0;
  for (let i = 0; i < y.length / 2; i++) for (let c = 0; c < 2; c++) { const v = one[(((i - pad) % n + n) % n) * 2 + c] * g, k = o.knee ?? 0.5, s = Math.abs(v) < k ? v : Math.sign(v) * (k + 0.8 * k * Math.tanh((Math.abs(v) - k) / (0.8 * k))); y[i * 2 + c] = s; peak = Math.max(peak, Math.abs(s)); }
  const size = write(name, y, 2, 4); total += size; console.log(name.padEnd(9), `${o.len} s loop`, `gain ${(20 * Math.log10(g)).toFixed(1)} dB`, `peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS`, `${(size / 1024).toFixed(0)} kB`);
}
for (const [name, o] of Object.entries(SHOTS)) {
  const x = read(o.from, 1, o.low, o.eq).slice(Math.round(o.cut[0] * RATE), Math.round(o.cut[1] * RATE)), a = Math.round(0.004 * RATE), z = Math.round(Math.min(0.35, x.length / RATE / 3) * RATE); let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const g = 0.5 / peak; for (let i = 0; i < x.length; i++) x[i] *= g * Math.min(1, i / a) * Math.min(1, (x.length - 1 - i) / z) ** 1.5;
  const size = write(name, x, 1, 4); total += size; console.log(name.padEnd(9), `${(x.length / RATE).toFixed(2)} s`, `gain ${(20 * Math.log10(g)).toFixed(1)} dB`, `${(size / 1024).toFixed(0)} kB`);
}
console.log(`${(total / 1048576).toFixed(2)} MB in all`);
