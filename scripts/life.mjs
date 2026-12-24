// Stage 05 on the live clock with a real pointer: folders in the flood, a reset in mid leap, the story and taking over, reduced motion, the low tier.
// node scripts/life.mjs [leap|story|still]   (no name: all three, two browsers at a time)
import { launch, open } from './browser.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (scope, name, pass, note = '') => results.push(`${pass ? 'PASS' : 'FAIL'}  ${scope}: ${name}${note !== '' ? `  (${note})` : ''}`);
const until = (page, f, ms = 8000) => page.waitForFunction(f, { timeout: ms, polling: 30 });
const sealed = (page) => until(page, () => window.__ets.machine.state === 'SEALED');
const centre = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id);
const size = { w: 1440, h: 900, dpr: 1.5 };

async function leap() {
  const b = await launch([], 90000), { page, log } = await open(b, { ...size, query: 'debug&quality=high' }), c = (n, p, note) => check('leap', n, p, note);
  const before = await centre(page, 'folder-charts'); await page.keyboard.press('r');
  await until(page, () => window.__ets.wildlife.leap.phase === 'air', 20000);
  await page.keyboard.press('Escape'); // reset while the fish is in the air
  const r = await page.evaluate(() => new Promise((done) => { const a = window.__ets, t0 = performance.now(), o = { dry: 0, wetLanding: null, low: 9 }; const tick = () => { const L = a.wildlife.leap; if (L.phase === 'air' && a.spill.drain > 0.02) o.dry++; if (L.phase !== 'air' && o.wetLanding === null) o.wetLanding = a.spill.stats(a.renderer).pool; if (a.machine.state === 'SEALED') done({ ...o, took: (performance.now() - t0) / 1000, fish: a.wildlife.outside.uShoal.value.w, roots: a.roots.system.grown, pool: a.spill.stats(a.renderer).pool }); else requestAnimationFrame(tick); }; tick(); }));
  c('a fish in the air lands in water, even when the desk is told to drain', r.dry === 0 && r.wetLanding > 0.1, `pool ${r.wetLanding?.toFixed(2)} m3 as it lands`);
  c('that reset still takes no longer than four seconds', r.took < 4, `${r.took.toFixed(1)} s`);
  c('nothing alive is left on the dry desk', r.fish === 0 && r.roots === 0 && r.pool === 0);
  // Again, and leave it alone: the folder drifts, and can still be pressed where it is seen.
  await page.keyboard.press('r'); await until(page, () => window.__ets.wildlife.leap.phase === 'done', 20000);
  const d = await page.evaluate(() => window.__ets.folders.items.map((f) => Math.hypot(f.drift.x - f.drift.home.x, f.drift.z - f.drift.home.z))), now = await centre(page, 'folder-charts');
  c('the folder in deep water has drifted', d[2] > 0.02 && Math.hypot(now[0] - before[0], now[1] - before[1]) > 2, `${(d[2] * 100).toFixed(0)} cm, ${Math.hypot(now[0] - before[0], now[1] - before[1]).toFixed(0)} px`);
  await page.mouse.click(...now); c('and opens when pressed there', await page.$eval('#folder-charts', (e) => e.getAttribute('aria-expanded')) === 'true');
  const n = await page.evaluate(() => { const a = window.__ets; let bad = 0; const s = a.roots.system; for (const k of s.strands) for (const p of k.pos) if (!p.every(Number.isFinite) || p[1] < -1e-4) bad++; return { bad, grown: s.grown }; }); c('roots are out and none is under the desk', !n.bad && n.grown > 0.5, `grown ${n.grown.toFixed(2)}`);
  // Throw the window about while everything is out.
  const at = await page.evaluate(() => { const a = window.__ets, l = a.layout; return [(a.body.x - l.view.left) * l.ppu, (l.view.top - a.body.y - 0.4) * l.ppu]; }); await page.mouse.move(...at); await page.mouse.down();
  for (let i = 0; i < 60; i++) { await page.mouse.move(at[0] + 260 * Math.sin(i / 3), at[1] + 60 * Math.cos(i / 4)); await wait(16); } await page.mouse.up();
  const q = await page.evaluate(() => { let worst = 0; const s = window.__ets.roots.system; for (const k of s.strands) { let len = 0; for (let i = 1; i < k.n; i++) len += Math.hypot(...k.pos[i].map((v, j) => v - k.pos[i - 1][j])); worst = Math.max(worst, len / k.spec.len); } return worst; }); c('thrown about, no root stretches', q < 1.2, `longest ${q.toFixed(2)} of its length`);
  await page.mouse.click(...await centre(page, 'reset')); await sealed(page); const home = await centre(page, 'folder-charts');
  c('a reset puts the folder back and shuts it', Math.hypot(home[0] - before[0], home[1] - before[1]) < 1 && await page.$eval('#folder-charts', (e) => e.getAttribute('aria-expanded')) === 'false');
  c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function story() {
  const b = await launch([], 120000), { page, log } = await open(b, { ...size, query: 'debug&story&quality=high' }), c = (n, p, note) => check('story', n, p, note);
  const cues = () => page.evaluate(() => { const a = window.__ets; window.__cues = []; a.cues.on((k) => { if (k !== 'jolt' && k !== 'lap') window.__cues.push(k); }); }); await cues(); const t0 = Date.now();
  c('starts by itself, with no pointer on screen', await page.evaluate(() => window.__ets.playing && getComputedStyle(document.querySelector('#view')).cursor === 'none'));
  await until(page, () => !window.__ets.playing, 45000); const took = (Date.now() - t0) / 1000, got = (await page.evaluate(() => window.__cues)).join(' ');
  c('plays from sealed to sealed', got.startsWith('latch strain breach flood roots') && got.endsWith('drain seal') && got.includes('leap splash') && await page.evaluate(() => window.__ets.machine.state === 'SEALED'), `${took.toFixed(1)} s: ${got}`);
  await page.keyboard.press('s'); await until(page, () => window.__ets.machine.state === 'FLOODING', 14000); const at = await page.evaluate(() => { const a = window.__ets, l = a.layout; return [(a.body.x - l.view.left) * l.ppu, (l.view.top - a.body.y - 0.4) * l.ppu]; });
  await page.mouse.move(...at); await page.mouse.down(); await page.mouse.move(at[0] + 90, at[1], { steps: 5 }); await wait(300);
  c('S plays it again, and a hand on the window takes over', await page.evaluate(() => !window.__ets.playing && window.__ets.body.dragging && window.__ets.body.x > 0.3 && !document.documentElement.classList.contains('story')));
  await page.mouse.up(); await page.keyboard.press('s'); await until(page, () => window.__ets.playing && !window.__ets.waiting, 8000); c('S in the middle of a flood resets first', await page.evaluate(() => window.__ets.machine.state === 'SEALED' && !window.__ets.spill.active));
  await page.keyboard.press('s'); c('S again stops it', await page.evaluate(() => !window.__ets.playing));
  c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function still() {
  const b = await launch([], 90000), { page, log } = await open(b, { w: 390, h: 844, dpr: 2, query: 'debug&quality=low' }), c = (n, p, note) => check('still', n, p, note);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); await wait(200); c('reduced motion is noticed', await page.evaluate(() => window.__ets.body.calm));
  await page.keyboard.press('r'); await until(page, () => window.__ets.outFor > 14.5, 25000); const s = await page.evaluate(() => { const a = window.__ets; return { leap: a.wildlife.leap.phase, grown: a.roots.system.grown, fish: a.wildlife.pool.fish.map((f) => f.seen), roll: Math.abs(a.folders.items[2].drift.roll) }; });
  c('nothing leaps, roots and fish still come', s.leap === 'waiting' && s.grown > 0.9 && s.fish.every((v) => v === 1), JSON.stringify(s));
  await page.keyboard.press('Escape'); await sealed(page); c('and it resets', await page.evaluate(() => !window.__ets.spill.active && window.__ets.roots.system.grown === 0));
  c('no console errors on the low tier', !log.length, log.join(' | ')); await b.close();
}
const all = { leap, story, still }, pick = process.argv[2], go = async (k) => { try { await all[k](); } catch (e) { check(k, 'script finished', false, String(e).slice(0, 300)); } };
if (pick) await go(pick); else await Promise.all([go('story'), go('leap').then(() => go('still'))]);
console.log(results.join('\n')); console.log(`${results.filter((r) => r.startsWith('PASS')).length} of ${results.length} pass`); process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
