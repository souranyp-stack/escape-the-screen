// The window shakes back, on the live clock with a real pointer. Muted and headless.
// node scripts/temper.mjs [desk|phone|still]   (no name: all). Run it with nothing else on the GPU: under 16 frames a second the page ignores jolts on purpose.
import { mkdirSync } from 'node:fs';
import { launch, open } from './browser.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), results = [], check = (scope, name, pass, note = '') => results.push(`${pass ? 'PASS' : 'FAIL'}  ${scope}: ${name}${note !== '' ? `  (${note})` : ''}`);
const watch = (page) => page.evaluate(() => { const a = window.__ets; window.__log = []; a.machine.on((s) => window.__log.push([s, performance.now()])); a.cues.on((c) => { if (c !== 'jolt' && c !== 'lap') window.__log.push([c, performance.now()]); }); window.__low = 9; window.__high = 0; const s = a.stir.bind(a); a.stir = (dt) => { const was = a.temper.active; s(dt); if (!was && a.temper.active) window.__log.push(['wake', performance.now()]); if (was && !a.temper.active) window.__log.push(['over', performance.now()]); if (a.temper.active) { const b = a.body, { w, h } = a.layout.win; window.__low = Math.min(window.__low, b.y - h / 2 * Math.cos(b.roll) - w / 2 * Math.abs(Math.sin(b.roll))); window.__high = Math.max(window.__high, Math.abs(b.roll)); } }; });
const log = (page) => page.evaluate(() => window.__log), names = async (page) => (await log(page)).map((q) => q[0]);
const spot = (page) => page.evaluate(() => { const a = window.__ets, l = a.layout; return [(a.body.x - l.view.left) * l.ppu, (l.view.top - a.body.y - l.win.h * 0.2) * l.ppu]; });
const saw = (page, n, ms = 9000) => page.waitForFunction((k) => window.__log.some((q) => q[0] === k), { timeout: ms, polling: 20 }, n).catch(async () => { throw new Error(`never saw "${n}": ${await page.evaluate(() => { const a = window.__ets, t = a.temper; return `${window.__log.map((q) => q[0]).join(' ')} | ${a.machine.state}, held ${a.body.dragging}, felt ${t.feel.level.toFixed(2)}, angry ${t.angry.toFixed(1)}, quiet ${t.quiet.toFixed(1)}`; })}`); });
const shake = async (page, secs, reach = 150) => { const [x, y] = await spot(page); await page.mouse.move(x, y); await page.mouse.down(); for (let t0 = performance.now(), t; (t = (performance.now() - t0) / 1000) < secs;) { await page.mouse.move(x + reach * Math.sign(Math.sin(t * 15)), y); await wait(14); } await page.mouse.move(x, y); await page.mouse.up(); return [x, y]; };
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });

async function desk() {
  const b = await launch([], 85000), { page, log: errors } = await open(b, { w: 1440, h: 900, dpr: 1.5, query: 'debug&quality=high' }), c = (n, p, note) => check('desk', n, p, note); await watch(page);
  let [x, y] = await shake(page, 1.1); c('a good shake does not break it in the hand', !(await names(page)).includes('STRAINING'));
  await page.mouse.move(x + 260, y, { steps: 5 }); await saw(page, 'wake'); const t0 = performance.now();
  if (shots) for (const [i, at] of [0.13, 0.78, 1.5, 2.1, 2.72, 2.95].entries()) { await wait(Math.max(0, at * 1000 - (performance.now() - t0))); await page.screenshot({ path: `${shots}/desk-${i}.png` }); }
  await wait(Math.max(0, 3300 - (performance.now() - t0))); await page.mouse.move(x - 330, y, { steps: 8 }); await wait(450); const px = await page.evaluate(() => window.__ets.body.x); if (shots) await page.screenshot({ path: `${shots}/desk-6.png` });
  c('it hunts the pointer to the other side', px < -0.4, `x ${px.toFixed(2)}`);
  await saw(page, 'BREACHING'); await wait(900); if (shots) await page.screenshot({ path: `${shots}/desk-7.png` });
  let l = await log(page), n = l.map((q) => q[0]); const woke = l.find((q) => q[0] === 'wake')[1], broke = l.find((q) => q[0] === 'BREACHING')[1];
  c('knocks, fit, lunge, then the corner goes by itself', n.filter((q) => q === 'thump').length === 3 && n.filter((q) => q === 'rattle').length > 8, `${((broke - woke) / 1000).toFixed(1)} s from the first knock to the breach`);
  const [low, high] = await page.evaluate(() => [window.__low, window.__high]); c('leans hard, never through the desk', low > 0 && high > 0.08, `${high.toFixed(3)} rad, ${low.toFixed(3)} left`);
  await saw(page, 'FLOODING'); await wait(1500); await page.evaluate(() => { window.__log.length = 0; }); await shake(page, 1.1); await saw(page, 'wake'); await saw(page, 'over'); await wait(200); n = await names(page); c('shaken again in the flood, it only stirs', n.includes('rattle') && !n.includes('STRAINING'), n.join(' '));
  await page.keyboard.press('Escape'); await saw(page, 'SEALED'); await wait(1200); await page.evaluate(() => { window.__log.length = 0; });
  await shake(page, 1.1); await saw(page, 'wake'); await wait(700); [x, y] = await spot(page); await page.mouse.move(x, y); await page.mouse.down(); await wait(150); const calm = await page.evaluate(() => { const a = window.__ets; return !a.temper.active && a.body.dragging && !a.body.driven; }); await page.mouse.up(); await wait(6000); n = await names(page); c('a hand on it calms it, and it stays calm', calm && !n.includes('STRAINING') && n.filter((q) => q === 'wake').length === 1, n.join(' '));
  await page.evaluate(() => { window.__log.length = 0; }); await shake(page, 1.1); await saw(page, 'wake'); await wait(1500); await page.keyboard.press('Escape'); await saw(page, 'SEALED'); await wait(1500); const h = await page.evaluate(() => { const a = window.__ets; return [a.body.x - a.layout.home.x, a.body.y - a.layout.home.y, a.body.roll, a.strain.level, a.temper.active, a.spill.open]; }); c('Reset ends it and brings it home', Math.abs(h[0]) + Math.abs(h[1]) + Math.abs(h[2]) < 0.01 && !h[4] && h[5] === 0, h.map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join(' '));
  await page.evaluate(() => { window.__log.length = 0; }); await shake(page, 1.1); await saw(page, 'wake'); await wait(1600); await page.focus('#move'); await page.keyboard.press('ArrowLeft'); await wait(900);
  const k = await page.evaluate(() => { const a = window.__ets, b = a.body; return { active: a.temper.active, driven: b.driven, tilt: b.tilt, roll: Math.abs(b.roll) }; }); await wait(3500); n = await names(page); c('an arrow key calms it too, and leaves it upright and free', !k.active && !k.driven && !k.tilt && k.roll < 0.01 && !n.includes('STRAINING'), JSON.stringify(k));
  c('no console errors', !errors.length, errors.join(' | ')); await b.close();
}
async function phone() {
  const b = await launch([], 60000), { page, log: errors } = await open(b, { w: 390, h: 844, dpr: 2, touch: true, query: 'debug&quality=low' }), c = (n, p, note) => check('phone', n, p, note); await watch(page);
  const [x, y] = await spot(page), t = await page.touchscreen.touchStart(x, y); for (let t0 = performance.now(), q; (q = (performance.now() - t0) / 1000) < 1.3;) { const s = Math.sign(Math.sin(q * 15)); await t.move(x + 25 * s, y - 45 - 45 * s); await wait(14); } await t.end();
  await saw(page, 'wake'); if (shots) for (const [i, ms] of [150, 1400, 1300].entries()) { await wait(ms); await page.screenshot({ path: `${shots}/phone-${i}.png` }); }
  await saw(page, 'FLOODING'); const [low, high] = await page.evaluate(() => [window.__low, window.__high]); c('shaken by touch it shakes back and breaks', low > 0, `${high.toFixed(3)} rad, ${low.toFixed(3)} left`); c('no console errors', !errors.length, errors.join(' | ')); await b.close();
}
async function still() {
  const b = await launch([], 40000), { page, log: errors } = await open(b, { w: 1440, h: 900, dpr: 1, query: 'debug&quality=high', media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }), c = (n, p, note) => check('reduced motion', n, p, note); await watch(page);
  await shake(page, 1.5); await wait(3000); const n = await names(page); c('it never shakes back', !n.length, n.join(' ')); c('no console errors', !errors.length, errors.join(' | ')); await b.close();
}
const all = { desk, phone, still }, pick = process.argv[2], go = async (k) => { try { await all[k](); } catch (e) { check(k, 'script finished', false, String(e).slice(0, 300)); } };
if (pick) await go(pick); else await Promise.all([go('desk'), go('phone').then(() => go('still'))]);
console.log(results.join('\n')); const bad = results.filter((r) => r.startsWith('FAIL')).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
