// Films the shots in shots.js from the real page. node scripts/cinema/film.mjs <outdir> <still|draft|final> [shot ids, comma]
//   still: start, middle and end of each shot as pictures. draft: 960x540 at 30. final: 3840x2160 at 60, about 90 Mbit/s, one file per shot.
// Every shot starts from a fresh page and the same clock, so any of them can be filmed again alone. Needs the dev server. Makes no sound.
process.setMaxListeners(20); const LOOKS = Number(process.env.LOOKS ?? 4); // stills per shot
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { launch, open } from '../browser.mjs';
import { SHOTS } from './shots.js';
const [out, mode = 'still', ids = ''] = process.argv.slice(2), final = mode === 'final', still = mode === 'still', fps = final ? 60 : 30, dpr = final ? 2 : still ? 1 : 0.5; mkdirSync(out, { recursive: true });
const list = SHOTS.filter((s) => !ids || ids.split(',').some((i) => s.id === i || s.id.split('-')[0] === i));
for (const shot of list) {
  const t0 = Date.now(), b = await launch([], final ? 900000 : 110000), { page, log } = await open(b, { w: 1920, h: 1080, dpr, query: `debug&manual&quality=high&dpr=${dpr}` }), frames = Math.round(shot.secs * fps);
  await page.addScriptTag({ type: 'module', content: "import '/scripts/cinema/lens.js'; import { SHOTS, at } from '/scripts/cinema/shots.js'; import { FONTS } from '/scripts/cinema/words.js'; window.__fonts = FONTS; window.__shots = SHOTS; window.__at = at; window.__lens = new window.__Lens(window.__ets);" }); await page.waitForFunction(() => window.__lens, { timeout: 9000 });
  await page.evaluate(async (id, fps, frames, scale, encode) => {
    const L = window.__lens, a = window.__ets, s = window.__shots.find((x) => x.id === id), c = a.renderer.domElement; await document.fonts.ready;
    for (const f of window.__fonts) await document.fonts.load(f); L.skip(8 + Math.min(0, s.sim[0])); if (s.hand) { if (s.after) { a.release(); L.skip(s.after); } L.hold(s.hand, !s.after); if (!s.after) L.lace(); L.skip(s.sim[0]); } else if (s.sim[0] >= 0) { a.release(); L.skip(s.sim[0]); }
    const step = (s.sim[1] - s.sim[0]) / frames, n = Math.max(4, Math.round(s.n * scale)), ramp = (t, w) => { const k = Math.min(1, Math.max(0, (t - w[0]) / (w[1] - w[0]))); return k * k * (3 - 2 * k); };
    if (s.noShoal) Object.defineProperty(a.lagoon, 'fishOn', { set() { a.lagoon.fishy.visible = false; } }); // too close to the glass to read as fish
    window.__one = (i) => { const t = i / fps, u = L.out.u; if (s.words) L.letter(s.words, t); u.dim.value = s.black ? 1 - ramp(t, s.black) : 1; const sh = s.shutter ?? 1; L.frame(n, step * sh, (k) => { L.shot = window.__at(s, (i + k * sh) / frames); }); if (sh < 1) L.pass(step * (1 - sh)); };
    window.__leap = (i) => { const go = (i - (window.__done ?? 0)); if (go > 0) L.skip(go * step); window.__done = i + 1; window.__one(i); return c.toDataURL('image/jpeg', 0.94); };
    if (!encode) return; const conf = { codec: 'avc1.640034', width: c.width, height: c.height, bitrate: c.width > 2000 ? 90e6 : 8e6, framerate: fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality', avc: { format: 'annexb' } }; if (!(await VideoEncoder.isConfigSupported(conf)).supported) throw new Error('no encoder for this size');
    window.__parts = []; window.__bad = ''; window.__enc = new VideoEncoder({ output: (q) => { const u = new Uint8Array(q.byteLength); q.copyTo(u); window.__parts.push(u); }, error: (e) => { window.__bad = String(e); } }); window.__enc.configure(conf);
    window.__roll = async (from, to, last) => { for (let i = from; i < to; i++) { window.__one(i); const f = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps), alpha: 'discard' }); window.__enc.encode(f, { keyFrame: i % fps === 0 }); f.close(); while (window.__enc.encodeQueueSize > 2) await new Promise((r) => setTimeout(r, 2)); }
      if (last) await window.__enc.flush(); if (window.__bad) throw new Error(window.__bad); const got = window.__parts.splice(0), s = await new Promise((r) => { const d = new FileReader(); d.onload = () => r(d.result); d.readAsDataURL(new Blob(got)); }); return { n: got.length, s: s.slice(s.indexOf(',') + 1) }; };
  }, shot.id, fps, frames, final ? 1.1 : still ? 1.6 : 0.5, !still);
  if (still) { for (const [j, i] of Array.from({ length: LOOKS }, (_, q) => Math.round((q * (frames - 1)) / (LOOKS - 1))).entries()) writeFileSync(`${out}/${shot.id}-${j}.jpg`, Buffer.from((await page.evaluate((i) => window.__leap(i), i)).split(',')[1], 'base64')); }
  else {
    const parts = []; let got = 0; for (let i = 0; i < frames; i += 15) { const r = await page.evaluate((a, b, l) => window.__roll(a, b, l), i, Math.min(frames, i + 15), i + 15 >= frames); got += r.n; parts.push(Buffer.from(r.s, 'base64')); }
    const raw = `${out}/${shot.id}.h264`; writeFileSync(raw, Buffer.concat(parts)); try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-r', String(fps), '-f', 'h264', '-i', raw, '-c:v', 'copy', '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', '-movflags', '+faststart', `${out}/${shot.id}.mp4`]); } finally { rmSync(raw, { force: true }); }
    if (got !== frames) { console.log(`${shot.id}: only ${got} of ${frames} frames`); process.exitCode = 1; }
  }
  await b.close(); console.log(`${shot.id}: ${still ? 'stills' : `${frames} frames`} in ${((Date.now() - t0) / 1000).toFixed(0)} s ${log.length ? log.join(' | ') : 'clean'}`); if (log.length) process.exitCode = 1;
}
process.exit();
