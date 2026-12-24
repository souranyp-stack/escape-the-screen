// Resets at every beat of the story on the simulated clock and compares what is left with a page that was never released.
// node scripts/reset.mjs [wide|tall]   Prints one line per moment. (scripts/sound.mjs cycles checks memory on the live clock.)
import { launch, open } from './browser.mjs';
const sizes = { wide: [1280, 720], tall: [540, 960] }, only = process.argv[2]; let bad = 0;
async function run(name) {
  const [w, h] = sizes[name], b = await launch([], 110000), { page, log } = await open(b, { w, h, dpr: 1, query: 'debug&manual&quality=low' });
  await page.evaluate(() => {
    const a = window.__ets; window.step = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); a.listen(); } };
    // Everything that could be left behind, as plain numbers.
    window.look = () => { const s = a.spill.stats(a.renderer), q = a.lagoon.water.stats(a.renderer), k = a.body, r = a.roots.system; return {
      state: a.machine.state, pool: s.pool, air: s.air, drops: s.drops, pouring: a.spill.active, open: a.spill.open, drain: a.spill.drain, sea: Math.abs(a.lagoon.uniforms.uSea.value) < 1e-6, books: [a.books.fall, a.books.flow, a.books.out, a.books.pool].every((v) => v === 0),
      roots: r.grown, leap: a.wildlife.leap.phase, poolFish: a.wildlife.pool?.here ?? 0, strain: a.strain.level, slosh: +a.cues.levels.slosh.toFixed(2), flow: a.cues.levels.flow, tweens: a.tweens,
      window: Math.hypot(k.x - a.layout.home.x, k.y - a.layout.home.y) < 0.002, still: Math.hypot(k.vx, k.vy) < 0.01, tilt: Math.abs(k.roll) + Math.abs(k.yaw) < 0.002, folders: a.folders.items.every((f, i) => !f.open && Math.abs(f.drift.x - a.layout.folders[i].x) < 0.002 && Math.abs(f.drift.z - a.layout.folders[i].z) < 0.002),
      waves: q.high < 0.1, released: document.querySelector('#release').getAttribute('aria-pressed') }; };
  });
  await page.evaluate(() => window.step(2)); const fresh = await page.evaluate(() => window.look()), want = JSON.stringify(fresh); console.log(name, 'never released:', want);
  for (const t of [0.2, 0.6, 0.9, 1.1, 1.6, 2.4, 4, 5.6, 8, 10.2, 11.6, 14, 19]) {
    const r = await page.evaluate((t) => { const a = window.__ets; a.release(); window.step(t); const from = a.machine.state, leap = a.wildlife.leap.phase; if (t > 3) a.folders.items[1] && a.toggleFolder(a.folders.items[1], document.querySelector('#folder-field-notes')); a.reset(); let s = 0; while (a.machine.state !== 'SEALED' && s < 8) { window.step(0.1); s += 0.1; } window.step(3); return { from, leap, s, ...{ left: window.look() } }; }, t);
    const diff = Object.keys(fresh).filter((k) => JSON.stringify(fresh[k]) !== JSON.stringify(r.left[k])), ok = !diff.length && r.s < 4.5; if (!ok) bad++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: reset ${t} s in, ${r.from}${r.leap === 'air' ? ', a fish in the air' : ''}: sealed after ${r.s.toFixed(1)} s${ok ? ', nothing left' : `, left: ${diff.map((k) => `${k} ${JSON.stringify(r.left[k])}`).join(', ')}`}`);
  }
  if (log.length) { bad++; console.log(log); } await b.close();
}
await Promise.all((only ? [only] : ['wide', 'tall']).map(run)); console.log(bad ? `${bad} failed` : 'all clean'); process.exit(bad ? 1 : 0);
