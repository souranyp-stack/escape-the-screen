// Live browser checks: real pointer, touch and keyboard input against the running page. Silent and headless.
import { launch, open } from './browser.mjs';
import { mkdirSync } from 'node:fs';
const OUT = process.argv[2] ?? 'docs/stage-01';
mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (scope, name, pass, note = '') => results.push({ scope, name, pass: !!pass, note });

/** Largest gap between where the GPU puts a control's corners and where the browser puts its button. */
const drift = (page) => page.evaluate(() => {
  const a = window.__ets; let worst = 0;
  const V = a.frame.group.position.constructor;
  const canvas = document.querySelector('#view').getBoundingClientRect();
  for (const id of ['release', 'sound', 'reset']) {
    const el = document.getElementById(id), r = el.getBoundingClientRect(), c = a.layout.controls[id];
    const w = parseFloat(el.style.width) / a.layout.ppu, h = parseFloat(el.style.height) / a.layout.ppu;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => a.view.toPixels(new V(c.x + i * w / 2, c.y + j * h / 2, 0).applyMatrix4(a.frame.group.matrixWorld)));
    const xs = pts.map((p) => p.x + canvas.x), ys = pts.map((p) => p.y + canvas.y);
    worst = Math.max(worst, Math.abs(Math.min(...xs) - r.left), Math.abs(Math.max(...xs) - r.right), Math.abs(Math.min(...ys) - r.top), Math.abs(Math.max(...ys) - r.bottom));
  }
  return worst;
});
const state = (page) => page.evaluate(() => { const a = window.__ets, s = a.body.sample(1); return { x: s.x, y: s.y, st: a.machine.state, muted: a.muted, b: a.layout.bounds, ppu: a.layout.ppu, v: a.layout.view, win: a.layout.win, dragging: a.body.dragging, latch: a.frame.latch.children[0].rotation.z, info: { ...a.renderer.info.memory, programs: a.renderer.info.programs.length, tier: a.tier.name } }; });
/** How far the water has climbed one side of the frame over the other, read back from the solver. */
const tilt = (page) => page.evaluate(() => { const a = window.__ets, q = a.lagoon.water.stats(a.renderer); return q.finite ? Math.abs(q.right - q.left) : NaN; });
const sealed = (page) => page.waitForFunction(() => window.__ets.machine.state === 'SEALED', { timeout: 6000 });
const px = (s, x, y) => [(x - s.v.left) * s.ppu, (s.v.top - y) * s.ppu];
const centre = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; }, id);

async function run(name, cfg) {
  const t0 = Date.now(), b = await launch([], 80000);
  // Quality is pinned: with several browsers at once the page would lower it by itself and change the counts below.
  const { page, log } = await open(b, { query: `debug&quality=${cfg.touch ? 'medium' : 'high'}`, ...cfg });
  const c = (n, p, note) => check(name, n, p, note);
  try {
    await page.screenshot({ path: `${OUT}/${name}-sealed.png` });
    let s = await state(page);
    const home = { x: s.x, y: s.y };
    const page0 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight }));
    c('no page scrolling', page0.sw <= page0.iw && page0.sh <= page0.ih, JSON.stringify(page0));
    for (const id of ['release', 'sound', 'reset']) { const r = await centre(page, id); c(`${id} hit area is 44px or more`, r[2] >= 43.5 && r[3] >= 43.5, `${r[2].toFixed(1)} x ${r[3].toFixed(1)}`); }
    c('controls aligned at rest', (await drift(page)) < 0.5, `${(await drift(page)).toFixed(3)} px`);

    // Drag, measuring alignment while it moves.
    const from = px(s, s.x, s.y - 0.4);
    const dx = Math.min(180, (s.b.maxX - s.x) * s.ppu * 1.6), dy = -40;
    let worst = 0, peak = 0;
    const touch = cfg.touch ? await page.touchscreen.touchStart(...from) : (await page.mouse.move(...from), await page.mouse.down(), null);
    for (let i = 1; i <= 14; i++) {
      const p = [from[0] + dx * i / 14, from[1] + dy * i / 14];
      if (touch) await touch.move(...p); else await page.mouse.move(...p);
      worst = Math.max(worst, await drift(page)); if (i % 4 === 0) peak = Math.max(peak, await tilt(page));
    }
    c('pointer capture holds the drag', (await state(page)).dragging);
    await wait(350);
    if (!touch) await page.screenshot({ path: `${OUT}/${name}-dragged.png` });
    if (touch) await touch.end(); else await page.mouse.up();
    await wait(700);
    s = await state(page);
    c(`${touch ? 'touch' : 'mouse'} drag moves the window`, s.x - home.x > 0.05 && s.y > home.y + 0.05, `dx ${(s.x - home.x).toFixed(2)}, dy ${(s.y - home.y).toFixed(2)} units`);
    c('no drift while dragging', worst < 0.5, `worst ${worst.toFixed(3)} px`);
    c('water answers the drag', peak > 0.02, `peak tilt ${peak.toFixed(3)}`);

    // Hurl it past each corner: it must stay on screen.
    let inside = true;
    for (const [tx, ty] of [[-900, -900], [cfg.w + 900, -900], [cfg.w + 900, cfg.h + 900], [-900, cfg.h + 900]]) {
      s = await state(page);
      await page.mouse.move(...px(s, s.x, s.y - 0.4)); await page.mouse.down(); await page.mouse.move(tx, ty, { steps: 3 }); await wait(380);
      s = await state(page); await page.mouse.up();
      const e = 0.02;
      inside &&= s.x - s.win.w / 2 >= s.v.left - e && s.x + s.win.w / 2 <= s.v.right + e && s.y + s.win.h / 2 <= s.v.top + e && s.y - s.win.h / 2 > 0;
    }
    c('window stays on screen when thrown at every corner', inside);
    // Throws this hard may well have broken the corner, which is the idea. Start the next part from a sealed window.
    if ((await state(page)).st !== 'SEALED') { await page.keyboard.press('Escape'); await sealed(page); }

    // Release, double release, reset: by pointer.
    let p = await centre(page, 'release');
    const tap = (q) => (cfg.touch ? page.touchscreen.tap(q[0], q[1]) : page.mouse.click(q[0], q[1]));
    await wait(500); p = await centre(page, 'release'); await tap(p); await wait(780);
    s = await state(page);
    c('Release opens the latch', ['STRAINING', 'BREACHING'].includes(s.st) && Math.abs(s.latch + Math.PI) < 0.02, `${s.st}, latch ${s.latch.toFixed(2)} rad`);
    await tap(await centre(page, 'release')); await wait(900);
    s = await state(page); c('second Release changes nothing', ['BREACHING', 'FLOODING'].includes(s.st), s.st);
    await page.screenshot({ path: `${OUT}/${name}-released.png` });
    await tap(await centre(page, 'reset')); await sealed(page); await wait(500);
    s = await state(page);
    c('Reset seals and recentres', s.st === 'SEALED' && Math.abs(s.latch) < 0.01 && Math.abs(s.x - home.x) < 0.01 && Math.abs(s.y - home.y) < 0.01, `${s.st}, off by ${Math.hypot(s.x - home.x, s.y - home.y).toFixed(4)}`);
    const m0 = s.muted; await tap(await centre(page, 'sound')); await wait(60);
    c('sound toggles and is remembered', (await state(page)).muted !== m0 && (await page.evaluate(() => localStorage.getItem('escape-the-screen:muted'))) === (m0 ? '0' : '1'));
    await tap(await centre(page, 'sound'));

    if (!cfg.touch) {
      await page.focus('#move'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowUp'); await wait(500);
      s = await state(page); c('arrow keys move the window', s.x > home.x + 0.15 && s.y > home.y + 0.1, `dx ${s.x.toFixed(2)}`);
      await page.keyboard.press('Home'); await wait(700); s = await state(page); c('Home recentres', Math.abs(s.x) < 0.01);
      const order = []; await page.evaluate(() => document.activeElement.blur());
      for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement.id)); }
      c('every control is reachable by Tab', ['move', 'sound', 'reset', 'release', 'folder-tides', 'folder-field-notes', 'folder-charts'].every((i) => order.includes(i)), order.map((i) => i || '(page)').join(' > '));
      await page.focus('#release'); await page.keyboard.press('Enter'); await wait(120); c('Enter activates Release', (await state(page)).st === 'STRAINING');
      await page.keyboard.press('Escape'); await sealed(page); c('Escape resets', (await state(page)).st === 'SEALED');

      // Ten fast cycles: nothing may pile up on the GPU.
      const before = (await state(page)).info;
      for (let i = 0; i < 10; i++) { await page.keyboard.press('r'); await wait(i % 2 ? 30 : 300); await page.keyboard.press('Escape'); await page.waitForFunction(() => window.__ets.machine.state === 'SEALED', { timeout: 3000 }); }
      s = await state(page); c('10 release/reset cycles leave nothing behind', JSON.stringify(before) === JSON.stringify(s.info) && s.st === 'SEALED', `${JSON.stringify(before)} -> ${JSON.stringify(s.info)}`);

      // Resize through portrait and back.
      await page.setViewport({ width: 700, height: 900, deviceScaleFactor: 2 }); await wait(250);
      const d = await drift(page); await page.setViewport({ width: cfg.w, height: cfg.h, deviceScaleFactor: cfg.dpr }); await wait(250);
      const after = (await state(page)).info;
      c('resize keeps alignment and frees old buffers', d < 0.5 && (await drift(page)) < 0.5 && after.textures <= s.info.textures && after.geometries <= s.info.geometries, `${d.toFixed(3)} px, ${JSON.stringify(after)}`);
    }
    c('no console errors or warnings', log.length === 0, log.join(' | ').slice(0, 300));
  } catch (e) { c('script finished', false, String(e).slice(0, 300)); }
  await b.close(); console.log(`${name} took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

async function extras() {
  const b = await launch();
  let { page, log } = await open(b, { w: 1280, h: 800, query: 'nowebgl' });
  check('fallback', 'message and poster shown without WebGL 2', await page.evaluate(() => { const i = document.querySelector('.fallback img'); return !!document.querySelector('.fallback p') && i.complete && i.naturalWidth > 0; }), log.join());
  await page.close();
  ({ page, log } = await open(b, { w: 1280, h: 800, media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }));
  const r = await page.evaluate(async () => { const a = window.__ets; a.release(); await new Promise((q) => setTimeout(q, 200)); return { push: a.body.push, calm: a.body.calm, st: a.machine.state, l: a.frame.latch.children[0].rotation.z }; });
  check('reduced motion', 'direct latch, no tilt, water not pushed', r.calm && r.push.x === 0 && r.push.z === 0 && r.st === 'STRAINING' && r.l < -3, JSON.stringify(r));
  // Lose and restore the GPU context, then dispose everything.
  const ivory = () => page.evaluate(() => { const a = window.__ets, g = a.renderer.getContext(), p = new Uint8Array(4), l = a.layout, c = a.renderer.domElement;
    a.render(); const x = (a.body.x - l.win.w * .28 - l.view.left) * l.ppu, y = (l.view.top - a.body.y - l.controls.title.y) * l.ppu, k = c.width / c.clientWidth;
    g.readPixels(Math.round(x * k), Math.round(c.height - y * k), 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return [...p].slice(0, 3); });
  const before = await ivory();
  await page.evaluate(async () => { const g = window.__ets.renderer.getContext().getExtension('WEBGL_lose_context'); g.loseContext(); await new Promise((q) => setTimeout(q, 200)); g.restoreContext(); await new Promise((q) => setTimeout(q, 1200)); });
  const back = await ivory();
  check('context loss', 'lighting identical after the GPU context is restored', before[0] > 150 && before.every((v, i) => Math.abs(v - back[i]) <= 4), `${before} vs ${back}`);
  await page.screenshot({ path: `${OUT}/context-restored.png` });
  const mem = await page.evaluate(() => { window.__ets.dispose(); return window.__ets.renderer.info.memory; });
  check('disposal', 'all geometry and textures released', mem.geometries === 0 && mem.textures <= 1, JSON.stringify(mem));
  await b.close();
}

// Two browsers at a time: more than that and they starve each other of the GPU, which spoils the timings.
await Promise.all([
  run('desktop-1440x900', { w: 1440, h: 900, dpr: 2 }).then(() => extras()),
  run('mobile-390x844', { w: 390, h: 844, dpr: 3, touch: true }).then(() => run('desktop-1920x1080', { w: 1920, h: 1080, dpr: 2 })),
]);
let bad = 0;
for (const r of results) { if (!r.pass) bad++; console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.scope}: ${r.name}${r.note ? `  (${r.note})` : ''}`); }
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
