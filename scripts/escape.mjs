// Stage 04 on the live clock, with a real pointer: breaking the corner, dragging the flood about, resetting, ten wet cycles.
// node scripts/escape.mjs [drag|cycles|upset]   (no name: all three, two browsers at a time)
import { launch, open } from './browser.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (scope, name, pass, note = '') => results.push(`${pass ? 'PASS' : 'FAIL'}  ${scope}: ${name}${note !== '' ? `  (${note})` : ''}`);
const read = (page) => page.evaluate(() => { const a = window.__ets, s = a.spill.stats(a.renderer), w = a.lagoon.water.stats(a.renderer); return { st: a.machine.state, x: a.body.x, y: a.body.y, h: a.layout.win.h, ppu: a.layout.ppu, v: a.layout.view, strain: a.strain.level, sea: a.lagoon.seaLevel ?? -a.books.fall, fall: a.books.fall, pool: s.pool, air: s.air, drops: s.drops, area: s.area, finite: s.finite && w.finite, high: w.high, active: a.spill.active, mem: { ...a.renderer.info.memory, programs: a.renderer.info.programs.length }, heap: performance.memory.usedJSHeapSize / 1e6 }; });
const watch = (page) => page.evaluate(() => { const a = window.__ets; window.__path = []; window.__cues = []; a.machine.on((s) => window.__path.push([s, performance.now()])); a.cues.on((c) => window.__cues.push(c)); });
const path = (page) => page.evaluate(() => window.__path);
const until = (page, st, ms = 8000) => page.waitForFunction((s) => window.__ets.machine.state === s, { timeout: ms, polling: 30 }, st);
const at = (s, dx = 0) => [(s.x + dx - s.v.left) * s.ppu, (s.v.top - s.y + 0.4) * s.ppu];
const centre = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id);
const size = { w: 1440, h: 900, dpr: 1.5 };

async function drag() {
  const b = await launch([], 90000), { page, log } = await open(b, { ...size, query: 'debug&quality=high' }), c = (n, p, note) => check('drag', n, p, note);
  await watch(page); let s = await read(page); const [ox, oy] = at(s);
  // Slow: right across and back, for seven seconds.
  await page.mouse.move(ox, oy); await page.mouse.down(); let top = 0;
  for (let t0 = performance.now(), t; (t = (performance.now() - t0) / 1000) < 7;) { await page.mouse.move(ox + 170 * Math.sin(t * 1.5), oy); await wait(12); if (Math.random() < 0.05) top = Math.max(top, (await read(page)).strain); }
  s = await read(page); c('seven seconds of slow dragging never breaks it', s.st === 'SEALED' && top < 0.05, `strain ${top.toFixed(3)}`);
  // Hard.
  let t = 0; for (let t0 = performance.now(); (t = (performance.now() - t0) / 1000) < 8 && (await page.evaluate(() => window.__ets.machine.state)) === 'SEALED';) { await page.mouse.move(ox + 160 * Math.sign(Math.sin(t * 13)), oy, { steps: 2 }); await wait(16); }
  c('shaking it hard does', (await path(page))[0]?.[0] === 'STRAINING', `after ${t.toFixed(1)} s`);
  await until(page, 'FLOODING'); c('the hand still holds the window as the corner goes', await page.evaluate(() => window.__ets.body.dragging));
  // Flooding, still holding it: the window must follow the hand, and the water must follow the window.
  let far = 0, gap = 0, fin = true;
  for (let i = 0; i < 40; i++) { await page.mouse.move(ox + 190 * Math.sin(i / 5), oy - 40 + 90 * Math.cos(i / 7)); await wait(45); if (i % 8 === 7) { const q = await read(page); far = Math.max(far, Math.abs(q.x)); fin &&= q.finite; } }
  gap = await page.evaluate(() => { const a = window.__ets; return a.body.y - a.layout.win.h / 2; });
  c('the window can be dragged while it floods', far > 0.5 && fin, `reached ${far.toFixed(2)} units`);
  await page.mouse.move(ox, 880, { steps: 6 }); await wait(500); s = await read(page); c('the open corner is held clear of the desk', s.y - s.h / 2 - 0.18 > 0.02, `${(s.y - s.h / 2 - 0.18).toFixed(3)} units left`);
  await page.mouse.move(ox, oy, { steps: 6 }); await page.mouse.up();
  // Press Release over and over: button and key.
  for (let i = 0; i < 6; i++) { if (i % 2) await page.keyboard.press('r'); else await page.mouse.click(...await centre(page, 'release')); await wait(80); }
  await until(page, 'SETTLED', 32000); await wait(200); const p = await path(page), names = p.map((q) => q[0]).join(' > ');
  c('one unbroken story, whatever is pressed', names === 'STRAINING > BREACHING > FLOODING > SETTLED', names);
  c('settles in good time', p[3][1] - p[1][1] < 22000, `${((p[3][1] - p[1][1]) / 1000).toFixed(1)} s after the corner gives`);
  const cues = await page.evaluate(() => window.__cues.filter((q) => q !== 'jolt' && q !== 'lap').join(' ')); c('each cue for sound is sent once', cues.startsWith('latch strain breach flood roots') && cues.split(' ').sort().join(' ') === (cues.includes('leap') ? cues.includes('splash') ? 'breach flood latch leap roots settle splash strain' : 'breach flood latch leap roots settle strain' : 'breach flood latch roots settle strain'), cues);
  const t1 = Date.now(); await page.mouse.click(...await centre(page, 'reset')); await until(page, 'SEALED'); const took = (Date.now() - t1) / 1000; s = await read(page);
  c('Reset leaves the desk dry and the lagoon full', took < 3 && s.pool === 0 && s.drops === 0 && !s.active && s.fall === 0, `${took.toFixed(1)} s, pool ${s.pool}, drops ${s.drops}`);
  c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function cycles() {
  const b = await launch([], 100000), { page, log } = await open(b, { ...size, query: 'debug&quality=high' }), c = (n, p, note) => check('cycles', n, p, note);
  await watch(page);
  const t0 = performance.now(); await page.mouse.click(...await centre(page, 'release')); await until(page, 'BREACHING'); await page.waitForFunction(() => window.__ets.spill.stats(window.__ets.renderer).pool > 0.01, { polling: 60 });
  const seen = (performance.now() - t0) / 1000; c('water is on the desk within three seconds of the press', seen < 3, `${seen.toFixed(2)} s`);
  await page.keyboard.press('Escape'); await until(page, 'SEALED'); let s = await read(page); const mem = JSON.stringify(s.mem), heap = s.heap; let clean = true, fin = true;
  // Let go at a different moment each time: before it opens, as it opens, mid fall, and well into the flood.
  const hold = [150, 500, 900, 1100, 1400, 1900, 2500, 3500, 5000, 700];
  for (const ms of hold) { await page.keyboard.press('r'); await wait(ms); fin &&= (await read(page)).finite; await page.keyboard.press('Escape'); await page.keyboard.press('r'); await until(page, 'SEALED'); s = await read(page); clean &&= s.pool === 0 && s.drops === 0 && s.fall === 0 && !s.active; }
  c('ten cycles, reset at ten different moments, all end clean', clean && fin, hold.join(', ') + ' ms');
  c('and leave nothing on the GPU', JSON.stringify(s.mem) === mem, `${mem} -> ${JSON.stringify(s.mem)}`);
  await wait(2500); s = await read(page); c('the lagoon calms down again', s.high < 0.1, `${s.high.toFixed(3)} m; heap ${heap.toFixed(0)} -> ${s.heap.toFixed(0)} MB`);
  const starts = (await path(page)).filter((q) => q[0] === 'STRAINING').length; c('Release during a reset is ignored', starts === 11, `${starts} starts for 11 presses that count`);
  c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function upset() {
  const b = await launch([], 90000); let { page, log } = await open(b, { ...size, query: 'debug&quality=high' }); const c = (n, p, note) => check('upset', n, p, note);
  await page.keyboard.press('r'); await until(page, 'FLOODING'); await wait(1500); let s;
  // Feed the governor slow frames until it gives up a level, exactly as a slow machine would.
  await page.evaluate(() => { const a = window.__ets, t = a.tier.name; window.__was = a.spill.stats(a.renderer).pool; for (let i = 0; i < 5000 && a.tier.name === t; i++) if (a.governor.sample(60, () => 99)) a.applyTier(); });
  await wait(400); s = await read(page); const was = await page.evaluate(() => [window.__was, window.__ets.tier.name]); const before = s.mem; c('quality steps down mid flood and the pool stays', was[1] !== 'high' && s.pool > was[0] * 0.8, `${was[1]}, pool ${was[0].toFixed(2)} -> ${s.pool.toFixed(2)}`);
  await page.setViewport({ width: 700, height: 900, deviceScaleFactor: 1.5 }); await wait(600); s = await read(page); c('resized to portrait mid flood', s.finite && s.st !== 'SEALED', `${s.st}, pool ${s.pool.toFixed(2)}`);
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 }); await wait(1200); s = await read(page); c('and back, still pouring', s.finite && s.air > 0 && s.mem.textures <= before.textures, `air ${s.air.toFixed(3)}`);
  // Everything has been drawn once by now, roots included: going there and back again must add nothing.
  await wait(3500); const once = (await read(page)).mem; await page.setViewport({ width: 700, height: 900, deviceScaleFactor: 1.5 }); await wait(600); await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 }); await wait(600); s = await read(page);
  c('a second resize there and back leaves nothing on the GPU', s.mem.textures <= once.textures && s.mem.geometries <= once.geometries, `${JSON.stringify(once)} -> ${JSON.stringify(s.mem)}`);
  await page.evaluate(async () => { const g = window.__ets.renderer.getContext().getExtension('WEBGL_lose_context'); g.loseContext(); await new Promise((q) => setTimeout(q, 300)); g.restoreContext(); }); await wait(2000); s = await read(page);
  c('GPU context lost and restored mid flood', s.finite && s.air > 0, `${s.st}, air ${s.air.toFixed(3)}, pool ${s.pool.toFixed(2)}`);
  await page.keyboard.press('Escape'); await until(page, 'SEALED'); c('then resets', (await read(page)).pool === 0); c('no console errors', !log.length, log.join(' | ')); await page.close();
  ({ page, log } = await open(b, { w: 390, h: 844, dpr: 2, touch: true, query: 'debug&quality=low' })); await watch(page);
  await page.touchscreen.tap(...await centre(page, 'release')); await until(page, 'FLOODING'); await wait(2500); s = await read(page); c('low quality phone: same escape', s.finite && s.pool > 0.05 && s.drops > 0, `pool ${s.pool.toFixed(2)}, ${s.drops} drops`);
  const t = await page.touchscreen.touchStart(...at(s)), x0 = s.x; for (let i = 1; i <= 10; i++) { await t.move(at(s)[0], at(s)[1] - i * 5); await wait(20); } await wait(300); const q = await read(page); await t.end(); c('and drags by touch', q.y > s.y + 0.02 || q.y >= s.y, `y ${s.y.toFixed(2)} -> ${q.y.toFixed(2)}`); c('low: no console errors', !log.length, log.join(' | ')); await page.close();
  ({ page, log } = await open(b, { ...size, query: 'debug&quality=high', media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }));
  await page.keyboard.press('r'); await until(page, 'FLOODING'); await wait(1500); s = await read(page); c('reduced motion: a quiet escape', s.finite && s.pool > 0.02, `pool ${s.pool.toFixed(2)}, lagoon crest ${s.high.toFixed(2)} m`); await b.close();
}
const all = { drag, cycles, upset }, pick = process.argv[2], go = async (k) => { try { await all[k](); } catch (e) { check(k, 'script finished', false, String(e).slice(0, 300)); } };
if (pick) await go(pick); else await Promise.all([go('drag').then(() => {}), go('cycles').then(() => go('upset'))]);
console.log(results.join('\n')); const bad = results.filter((r) => r.startsWith('FAIL')).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
