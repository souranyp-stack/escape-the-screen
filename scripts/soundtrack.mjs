// Renders the story's sound to a WAV without a loudspeaker: the run is stepped, what would be heard is written down, and the same
// mixer the page uses renders it. node scripts/soundtrack.mjs <out.wav> [w:h] [volume 0..1] [20 for the short cut] [high|medium|low]   Prints cues, loudness and peaks.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { launch, open } from './browser.mjs';
const [out, size = '1280:720', volume = '1', cut = '', tier = 'high'] = process.argv.slice(2), [w, h] = size.split(':');
const b = await launch([], 110000), { page, log } = await open(b, { w: +w, h: +h, dpr: 1, query: `debug&manual&story${cut ? `=${cut}` : ''}&quality=${tier}` });
const r = await page.evaluate(async (volume) => {
  const a = window.__ets; let n = 0;
  while (a.playing && n++ < 60 * 60) { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); a.listen(); }
  const { render } = await import('/src/audio/offline.ts'), tape = a.sound.tape, long = tape.at(-1).t + 0.5, buf = await render(tape, long, volume);
  const L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Int16Array(L.length * 2); let over = 0;
  for (let i = 0; i < L.length; i++) { for (const [c, d] of [L, R].entries()) { const v = d[i]; if (!Number.isFinite(v)) throw new Error('not a number in the sound'); if (Math.abs(v) > 0.6) over++; pcm[i * 2 + c] = Math.round(v * 32767); } }
  const bytes = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const flow = tape.filter((e) => e.scene).filter((_, i) => i % 60 === 0).map((e) => `${e.scene.flow.toFixed(2)}/${e.scene.slosh.toFixed(2)}`);
  return { pcm: btoa(s), rate: buf.sampleRate, long, over, flow, cues: tape.filter((e) => e.cue).map((e) => `${e.t.toFixed(1)} ${e.cue}${e.strength === 1 ? '' : ` ${e.strength.toFixed(2)}`}`) };
}, +volume);
await b.close();
const pcm = Buffer.from(r.pcm, 'base64'), head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(r.rate, 24); head.writeUInt32LE(r.rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
writeFileSync(out, Buffer.concat([head, pcm]));
console.log(`${r.long.toFixed(1)} s, ${r.cues.length} cues, ${r.over} samples touched the limiter`); console.log(r.cues.join(' | ')); console.log('flow/slosh each second:', r.flow.join(' '));
console.log(execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${out}" -af ebur128=peak=true:framelog=quiet -f null - 2>&1 | grep -E 'I:|LRA:|Peak:' | tr -s ' \\n' ' '`]).toString()); console.log(log.length ? log : 'console clean'); process.exit(0);
