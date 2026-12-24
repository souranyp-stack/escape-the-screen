// The books, read back from the GPU: what leaves the lip against what lands on the desk. node scripts/spill.mjs [quality]
import { launch, open } from './browser.mjs';
const b = await launch([], 100000); const { page, log } = await open(b, { w: 1440, h: 900, dpr: 1, query: `debug&manual&quality=${process.argv[2] ?? 'high'}` });
const out = await page.evaluate(() => {
  const a = window.__ets, S = a.spill, r = a.renderer, rows = []; let poured = 0, finite = true, high = 0, k = 0;
  // Without the front runoff every drop must be found again.
  const cove = S.m.pool.uniforms.uCove.value; const z = cove.z;
  const run = (secs, each) => { for (let i = 0; i < Math.round(secs * 60); i++) { for (let q = 0; q < 2; q++) { a.clock.advance(1 / 120, (dt) => a.tick(dt)); a.pump(); if (S.active) { const s = S.row(r); poured += s; } } a.lagoon.update(r, a.clock.renderTime); k++; if (k % each === 0) { const s = S.stats(r); finite &&= s.finite; high = Math.max(high, s.high); rows.push({ t: +(k / 60).toFixed(1), state: a.machine.state, open: +S.open.toFixed(2), flow: +(s.row * 120).toFixed(4), bookFlow: +a.books.flow.toFixed(4), poured: +poured.toFixed(3), bookOut: +a.books.out.toFixed(3), pool: +s.pool.toFixed(3), bookPool: +a.books.pool.toFixed(3), air: +s.air.toFixed(3), area: +s.area.toFixed(1), drops: s.drops, lagoon: +a.books.fall.toFixed(3) }); } } };
  a.release(); run(3, 30); run(15, 120);
  const early = rows.find((x) => x.t === 2.5);
  return { rows, early: (early.pool + early.air) / early.poured, finite, high };
});
console.table(out.rows); console.log(`2.5 s in, before any runs off the desk: ${(out.early * 100).toFixed(1)}% of what left the lip is in the air or on the desk. deepest ${out.high.toFixed(3)} m, finite ${out.finite}`, log.length ? log : 'no console errors');
await b.close(); process.exit(0);
