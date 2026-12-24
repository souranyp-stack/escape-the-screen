// Films the 20 second shot from the real page: the simulation is stepped 1/60 s at a time and every frame of the canvas is encoded at
// full size inside the page (H.264, about 80 Mbit/s). Nothing is sped up, scaled or retouched. Needs the dev server. Makes no sound.
// node scripts/film.mjs <out.mp4> <w:h> [sound.wav] [seconds]   e.g. films/a.mp4 1920:1080 -> 3840x2160 (always two pixels to one)
// Make the sound first, with scripts/soundtrack.mjs at the same w:h, volume 1, cut 20.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { launch, open } from './browser.mjs';
const [out, size = '1920:1080', wav = '', secs = '20'] = process.argv.slice(2), [w, h] = size.split(':').map(Number), W = w * 2, H = h * 2, frames = Math.round(+secs * 60);
const b = await launch([], 400000), page0 = await b.newPage(); await page0.goto(`${process.env.BASE_URL ?? 'http://localhost:5178'}/poster.webp`); await page0.evaluate(() => localStorage.setItem('escape-the-screen:muted', '0')); await page0.close(); // so the controls show sound as on, as it is in the film
const { page, log } = await open(b, { w, h, dpr: 2, query: 'debug&manual&story=20&quality=high' }), t0 = Date.now();
await page.evaluate(async (W, H) => {
  const a = window.__ets, c = a.renderer.domElement; if (c.width !== W || c.height !== H) throw new Error(`the canvas is ${c.width}x${c.height}, not ${W}x${H}`);
  window.__beats = []; a.cues.on((k) => { if (k !== 'jolt' && k !== 'lap') window.__beats.push(`${k} ${a.clock.time.toFixed(1)}`); });
  const conf = { codec: 'avc1.640034', width: W, height: H, bitrate: 80e6, framerate: 60, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality', avc: { format: 'annexb' } }; if (!(await VideoEncoder.isConfigSupported(conf)).supported) throw new Error('no 4K encoder here');
  window.__parts = []; window.__n = 0; window.__bad = '';
  window.__enc = new VideoEncoder({ output: (q) => { const u = new Uint8Array(q.byteLength); q.copyTo(u); window.__parts.push(u); }, error: (e) => { window.__bad = String(e); } }); window.__enc.configure(conf);
  window.__shoot = async (n, last) => {
    for (let k = 0; k < n; k++) { a.advance(1 / 60); const i = window.__n++, f = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / 60), duration: 16667, alpha: 'discard' }); window.__enc.encode(f, { keyFrame: i % 60 === 0 }); f.close(); while (window.__enc.encodeQueueSize > 2) await new Promise((r) => setTimeout(r, 2)); }
    if (last) await window.__enc.flush(); if (window.__bad) throw new Error(window.__bad);
    const got = window.__parts.splice(0), blob = new Blob(got), s = await new Promise((r) => { const d = new FileReader(); d.onload = () => r(d.result); d.readAsDataURL(blob); }); return { n: got.length, s: s.slice(s.indexOf(',') + 1) };
  };
}, W, H);
const parts = []; let got = 0;
for (let i = 0; i < frames; i += 60) { const r = await page.evaluate((n, l) => window.__shoot(n, l), Math.min(60, frames - i), i + 60 >= frames); got += r.n; parts.push(Buffer.from(r.s, 'base64')); }
const end = await page.evaluate(() => ({ beats: window.__beats.join(' | '), state: window.__ets.machine.state })); await b.close();
const raw = `${out}.h264`; writeFileSync(raw, Buffer.concat(parts));
try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-r', '60', '-f', 'h264', '-i', raw, ...(wav ? ['-i', wav] : []), '-map', '0:v', ...(wav ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '320k', '-af', `volume=2.5dB,apad,afade=t=out:st=${+secs - 0.35}:d=0.35`] : []), '-c:v', 'copy', '-bsf:v', 'h264_metadata=transfer_characteristics=1', '-color_trc', 'bt709', '-t', secs, '-movflags', '+faststart', out]); } finally { rmSync(raw, { force: true }); }
console.log(`${got} of ${frames} frames at ${W}x${H} in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${end.state} at the end: ${end.beats}\n${log.length ? log.join(' | ') : 'console clean'}`); process.exit(got === frames && !log.length ? 0 : 1);
