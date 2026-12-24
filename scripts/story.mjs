// The story as a film strip, played on two fresh pages to prove it repeats exactly.
// node scripts/story.mjs <outDir> [w:h:dpr:quality] [20 for the short cut]   Writes strip-<w>x<h>.png (12 moments) and prints the beats.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { launch, open } from './browser.mjs';
const [dir, size = '1280:720:1:high', cut = ''] = process.argv.slice(2), [w, h, dpr, q] = size.split(':');
const shots = cut ? [1, 4, 5.6, 6.6, 7.6, 9.5, 11.5, 13.5, 15.9, 17, 18.4, 19.95] : [1, 3.6, 5.6, 7, 8.2, 10, 13, 16.5, 19, 21.5, 24.5, 27];
async function run(save) {
  const b = await launch([], 180000), { page, log } = await open(b, { w: +w, h: +h, dpr: +dpr, query: `debug&manual&story${cut ? `=${cut}` : ''}&quality=${q}` }), files = [], marks = [];
  await page.evaluate(() => { const a = window.__ets; window.__log = []; window.__n = 0; a.cues.on((c) => { if (c !== 'jolt' && c !== 'lap') window.__log.push(`${c} ${a.clock.time.toFixed(1)}`); }); });
  for (const [i, t] of shots.entries()) {
    await page.evaluate((t) => { const a = window.__ets; while (window.__n < Math.round(t * 60)) { window.__n++; if (window.__n > t * 60 - 3) a.advance(1 / 60); else { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); } } }, t);
    const png = await page.screenshot(save ? { path: `${dir}/story-${w}-${i}.png` } : {}); files.push('-i', `${dir}/story-${w}-${i}.png`); marks.push(createHash('md5').update(png).digest('hex'));
  }
  const end = await page.evaluate(() => { const a = window.__ets; let n = 0; while (a.playing && n++ < 60 * 12) { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.pump(); } return { log: window.__log, over: !a.playing, at: a.clock.time.toFixed(1), state: a.machine.state, active: a.spill.active }; });
  await b.close(); return { files, marks, end, log };
}
const [a, b] = await Promise.all([run(true), run(false)]), cols = +w > +h ? 4 : 6;
const n = shots.length, tw = +w > +h ? 960 : 480, cell = shots.map((_, i) => `[${i}]scale=${tw}:-2[c${i}];`).join(''), rows = n / cols;
execFileSync('ffmpeg', ['-v', 'error', '-y', ...a.files, '-filter_complex', cell + Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => `[c${r * cols + c}]`).join('') + `hstack=${cols}[r${r}];`).join('') + Array.from({ length: rows }, (_, r) => `[r${r}]`).join('') + `vstack=${rows}`, `${dir}/strip-${w}x${h}.png`]);
const same = a.marks.filter((m, i) => m === b.marks[i]).length;
console.log(`${w}x${h}: ${a.end.log.join(' | ')} | ended ${a.end.over} at ${a.end.at} s, ${a.end.state}, water ${a.end.active}`);
console.log(`${same === n ? 'PASS' : 'FAIL'}  two fresh pages draw the same ${same} of ${n} pictures;  console ${a.log.length ? a.log.join(' | ') : 'clean'}`);
process.exit(same === n && a.end.over && !a.log.length ? 0 : 1);
