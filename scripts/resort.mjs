// The resort hero. node scripts/resort.mjs poster : renders the still pictures the page shows first (dev server must run).
import sharp from 'sharp';
import { BASE, launch } from './browser.mjs';

const ROOM = 1.25; // metres round the window, as in src/resort/main.ts
/** Quiet, headless, and with its own clock. */
export async function visit(browser, { w, h, dpr = 1, touch = false, query = '', media = [], wait = true }) {
  const page = await browser.newPage(), log = [];
  page.on('console', (m) => ['error', 'warn'].includes(m.type()) && log.push(m.text().slice(0, 300))); page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`)); page.on('response', (r) => r.status() >= 400 && log.push(`${r.status()} ${r.url()}`));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch }); if (media.length) await page.emulateMediaFeatures(media);
  await page.goto(`${BASE}/resort/?${query}`, { waitUntil: 'load' });
  if (wait) await page.waitForSelector('html.live', { timeout: 25000 });
  return { page, log };
}

if (process.argv[2] === 'poster') await Promise.all([['wide', 1920, 1080, 2], ['tall', 430, 932, 3]].map(async ([name, w, h, dpr]) => {
  const b = await launch([], 55000), { page, log } = await visit(b, { w, h, dpr, query: `debug&manual&quality=high&assets=full&dpr=${dpr}` });
  await page.addStyleTag({ content: '.bar,.intro,#stay,#pause,#open,#book{visibility:hidden!important} #water{transition:none!important}' });
  const box = await page.evaluate(() => { const s = window.__hero; for (let i = 0; i < 90; i++) s.advance(1 / 60); return { ...s.layout.box, ppu: s.layout.ppu }; });
  const m = ROOM * box.ppu, full = { left: box.left - m, top: box.top - m, width: box.width + m * 2, height: box.height + m * 2 };
  const shot = sharp(await page.screenshot({ type: 'png' })), W = Math.round(full.width * dpr), H = Math.round(full.height * dpr);
  // Whatever lies outside the screen stays clear, and the wall fades out before the edge, so it sits on the page's own colour.
  const x0 = Math.max(0, full.left), y0 = Math.max(0, full.top), x1 = Math.min(w, full.left + full.width), y1 = Math.min(h, full.top + full.height);
  const cut = await shot.extract({ left: Math.round(x0 * dpr), top: Math.round(y0 * dpr), width: Math.floor((x1 - x0) * dpr), height: Math.floor((y1 - y0) * dpr) }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const ox = Math.round((x0 - full.left) * dpr), oy = Math.round((y0 - full.top) * dpr), out = Buffer.alloc(W * H * 4), cw = cut.info.width, ch = cut.info.height, s = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
  // On each side the fade takes the room there is, up to 0.95 m, and never touches the window.
  const gap = (v) => Math.max(1, Math.min(0.95 * box.ppu, v - 6) * dpr), fl = gap(box.left - x0), fr = gap(x1 - box.left - box.width), ft = gap(box.top - y0), fb = gap(y1 - box.top - box.height);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (y * cw + x) * 4, X = x + ox, Y = y + oy; if (X >= W || Y >= H) continue; const o = (Y * W + X) * 4; out[o] = cut.data[i]; out[o + 1] = cut.data[i + 1]; out[o + 2] = cut.data[i + 2]; out[o + 3] = Math.round(255 * s(x / fl) * s((cw - x) / fr) * s(y / ft) * s((ch - y) / fb)); }
  const img = () => sharp(out, { raw: { width: W, height: H, channels: 4 } });
  const save = async (file, k, quality) => { const r = await img().resize(Math.round(W * k)).webp({ quality, smartSubsample: true, effort: 6 }).toFile(`public/resort/${file}.webp`); console.log(file, r.width, r.height, `${Math.round(r.size / 1000)} KB`); };
  if (name === 'wide') await Promise.all([save('poster-wide-2x', 1, 74), save('poster-wide', 0.5, 80)]); else await save('poster-tall', 1, 72);
  if (log.length) console.log(name, log); await b.close();
}));
if (process.argv[2] === 'poster') process.exit(0);

// node scripts/resort.mjs check [group ...] : uses the page as visitors do, in real time. Groups: mouse touch life keys still slow perf
const GROUPS = {
  async mouse(ok) {
    const b = await launch([], 58000), { page, log } = await visit(b, { w: 1440, h: 900, query: 'debug' });
    ok('cards wait unseen before the water', await page.evaluate(() => [...document.querySelectorAll('.card')].every((c) => +getComputedStyle(c).opacity === 0)));
    ok('nothing runs until asked', await page.evaluate(() => window.__hero.since === -1));
    await page.mouse.move(400, 500); const from = await page.evaluate(() => performance.now()); let moved = [];
    for (let i = 0; i < 8; i++) { await page.mouse.wheel({ deltaY: 100 }); await sleep(120); moved.push(await page.evaluate(() => scrollY)); }
    ok('the wheel scrolls the page as usual', Math.abs(moved.at(-1) - 800) < 30, moved.join(' '));
    ok('scrolling lets the water in', await page.evaluate(() => window.__hero.since > 0));
    await page.waitForFunction(() => [...document.querySelectorAll('.card')].every((c) => +c.style.opacity > 0.95), { timeout: 9000 });
    const took = await page.evaluate((t) => performance.now() - t, from); ok('all three cards can be read within 4.5 s of the first scroll', took < 4500, `${(took / 1000).toFixed(1)} s`);
    await page.waitForFunction(() => window.__hero.since > 7);
    const fit = await page.evaluate(() => window.__hero.boards.map((k, i) => { const r = document.querySelectorAll('.card')[i].getBoundingClientRect(), p = k.spot.px, s = document.querySelector('#stage').getBoundingClientRect(); return Math.round(Math.hypot(r.left + r.width / 2 - p.left - p.width / 2, r.top - s.top + r.height / 2 - p.top - p.height / 2)); }));
    ok('cards float near their places', fit.every((v) => v < 40), `${fit.join(' ')} px off`);
    ok('water reaches every card', await page.evaluate(() => window.__hero.boards.every((k) => k.wet > 0.004)), await page.evaluate(() => window.__hero.boards.map((k) => (k.wet * 1000).toFixed(0) + ' mm').join(' ')));
    ok('no card covers another', await page.evaluate(() => { const r = [...document.querySelectorAll('.card')].map((c) => c.getBoundingClientRect()); return r[0].right < r[1].left + 6 && r[1].right < r[2].left + 6; }));
    const spots = await page.evaluate(() => [...document.querySelectorAll('.card')].map((c) => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * 0.7]; }));
    await page.mouse.click(...spots[2]); await sleep(900);
    ok('Offers fills in four nights and the price', /\$1,260 for 4 nights in the Reef villa, with one night free/.test(await text(page, '#price')), await text(page, '#price'));
    ok('and brings the form into view', await page.evaluate(() => { const r = document.querySelector('#book').getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight; }));
    await page.evaluate(() => { window.sent = null; document.addEventListener('stay', (e) => { window.sent = e.detail; }); }); await page.click('#stay-form .button');
    ok('sending hands over the booking', await page.evaluate(() => window.sent?.villa === 'reef' && window.sent.nights === 4 && window.sent.total === 1260), await text(page, '#price'));
    await page.select('[name=guests]', '5'); ok('a villa too small says so', /sleeps 2\. The Cliff villa has room for 5/.test(await text(page, '#price')), await text(page, '#price'));
    await page.evaluate(() => { document.querySelector('[data-villa=cliff]').click(); }); ok('choosing a villa further down fixes it', /\$2,340/.test(await text(page, '#price')), await text(page, '#price'));
    await page.click('#pause'); const c0 = await page.evaluate(() => window.__hero.clock.time); await sleep(300); ok('pause stops the water', await page.evaluate((t) => window.__hero.clock.time === t, c0));
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await sleep(300); await page.setViewport({ width: 1100, height: 760 }); await sleep(700);
    ok('resizing lays the page out again', await page.evaluate(() => window.__hero.layout.vw === document.documentElement.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    ok('no errors', !log.length, log.join(' | ')); await b.close();
  },
  async touch(ok) {
    const b = await launch([], 58000), { page, log } = await visit(b, { w: 390, h: 844, dpr: 3, touch: true, query: 'debug' });
    const cdp = await page.createCDPSession(), swipe = (y) => cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 600, yDistance: -y, gestureSourceType: 'touch', speed: 1400 });
    await swipe(300); ok('a swipe that starts on the window scrolls the page', await page.evaluate(() => scrollY > 200), String(await page.evaluate(() => Math.round(scrollY))));
    ok('and lets the water in', await page.evaluate(() => window.__hero.since > 0)); await swipe(400);
    await page.waitForFunction(() => window.__hero.since > 5); const hits = await page.evaluate(() => [...document.querySelectorAll('.card')].map((c) => { const r = c.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.card') === c && r.left >= 0 && r.right <= innerWidth || `${Math.round(r.left)}..${Math.round(r.right)}`; }));
    ok('all three cards are on screen and can be tapped', hits.every((v) => v === true), hits.join(' '));
    const small = await page.evaluate(() => [...document.querySelectorAll('a, button, input, select')].filter((e) => e.offsetParent && !e.classList.contains('skip')).map((e) => [e.id || e.name || e.textContent.trim().slice(0, 16), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44)); ok('everything to tap is 44 px or taller', !small.length, small.join(' '));
    ok('nothing sticks out sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const r = await page.evaluate(() => { const q = document.querySelectorAll('.card')[1].getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; }); await page.touchscreen.tap(...r); await sleep(900);
    ok('tapping Dates goes to the date field', await page.evaluate(() => document.activeElement.name === 'from'));
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true }); await sleep(900); ok('turning the phone works', await page.evaluate(() => window.__hero.layout.kind === 'landscape' && document.documentElement.scrollWidth <= innerWidth));
    ok('no errors', !log.length, log.join(' | ')); await b.close();
  },
  async life(ok) {
    await Promise.all([['desktop', 1440, 900, 1, false], ['phone', 390, 844, 2, true]].map(async ([name, w, h, dpr, touch]) => {
      const b = await launch([], 58000), { page, log } = await visit(b, { w, h, dpr, touch, query: 'debug' });
      ok(`${name}: no roots before the water`, await page.evaluate(() => window.__hero.roots.system.grown === 0 && !window.__hero.roots.group.visible));
      await page.evaluate(() => { const s = window.__hero; window.air = []; s.release(); scrollTo({ top: innerHeight * 0.75, behavior: 'instant' }); const see = () => { const L = s.wildlife.leap; if (L.phase === 'air') { const v = new s.wildlife.mesh.position.constructor(L.p.x, L.p.y, L.p.z).project(s.view.camera), r = document.querySelector('#water').getBoundingClientRect(); window.air.push([s.since, r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]); } requestAnimationFrame(see); }; see(); });
      await page.waitForFunction(() => window.__hero.since > 10.2, { timeout: 25000 });
      const r = await page.evaluate(() => { const s = window.__hero; return { grown: s.roots.system.grown, leaves: s.greenery.leaf.count, fish: s.wildlife.pool.fish.filter((f) => f.seen > 0.9).length, all: s.wildlife.pool.fish.length, air: window.air, w: innerWidth, h: innerHeight }; });
      ok(`${name}: roots are fully out within 10 s`, r.grown === 1, `${r.leaves} leaves`); ok(`${name}: fish swim in the pool`, r.fish === r.all, `${r.fish} of ${r.all}`);
      ok(`${name}: one leaps, on screen the whole way`, r.air.length > 20 && r.air.every(([, x, y]) => x > 0 && x < r.w && y > 60 && y < r.h), r.air.length ? `${r.air[0][0].toFixed(1)} to ${r.air.at(-1)[0].toFixed(1)} s` : 'never'); ok(`${name}: no errors`, !log.length, log.slice(0, 2).join(' | ')); await b.close();
    }));
  },
  async keys(ok) {
    const b = await launch([], 58000), { page, log } = await visit(b, { w: 1440, h: 900, query: 'debug' }), order = [];
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); await sleep(60); order.push(await page.evaluate(() => { const e = document.activeElement; return e.id || e.dataset.pick || e.name || e.textContent.trim(); })); if (order.at(-1) === 'villa') break; }
    ok('Tab goes through the page in reading order', order.join() === 'Skip to booking,Tidehold,Villas,Getting here,Book a stay,open,Book a stay,let-in,villa', order.join(', ')); await sleep(600);
    const seen = await page.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return { opacity: +e.style.opacity, top: Math.round(r.top), bottom: Math.round(r.bottom), high: innerHeight }; }); ok('a card reached by keyboard is there at once', seen.opacity === 1 && seen.top > 60 && seen.bottom < seen.high, JSON.stringify(seen));
    await page.keyboard.press('Enter'); await sleep(700); ok('Enter opens the villa choice', await page.evaluate(() => document.activeElement.name === 'villa'));
    ok('no errors', !log.length, log.join(' | ')); await b.close();
  },
  async still(ok) {
    for (const [name, extra, media] of [['reduced motion', [], [{ name: 'prefers-reduced-motion', value: 'reduce' }]], ['no WebGL', ['--disable-3d-apis'], []]]) {
      const b = await launch(extra, 30000), { page, log } = await visit(b, { w: 1280, h: 720, media, wait: false }); await sleep(500);
      const r = await page.evaluate(() => ({ cards: [...document.querySelectorAll('.card')].every((c) => +getComputedStyle(c).opacity === 1 && c.getBoundingClientRect().height > 100), img: document.querySelector('.poster img').naturalWidth > 0, big: performance.getEntriesByType('resource').some((e) => /\.glb|lite/.test(e.name)) }));
      ok(`${name}: picture and cards are there, no 3D is fetched`, r.cards && r.img && !r.big, JSON.stringify(r));
      await page.evaluate(() => document.querySelector('[data-pick=offer]').click()); ok(`${name}: booking works`, /\$1,260/.test(await text(page, '#price'))); ok(`${name}: no errors`, !log.length, log.join(' | ')); await b.close();
    }
  },
  async slow(ok) { // a middling phone connection
    const b = await launch([], 58000), page = await b.newPage(), cdp = await page.createCDPSession(); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 70, downloadThroughput: 1.25e6, uploadThroughput: 4e5 });
    const bytes = { page: 0, all: 0 }; let loaded = false; cdp.on('Network.loadingFinished', (e) => { bytes.all += e.encodedDataLength; if (!loaded) bytes.page += e.encodedDataLength; });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.lcp = [e.startTime, e.element?.tagName]; }).observe({ type: 'largest-contentful-paint', buffered: true }); window.cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    await page.goto(`${BASE}/resort/`, { waitUntil: 'load' }); loaded = true; await sleep(250);
    await page.evaluate(() => document.querySelector('[data-pick=offer]').click()); ok('booking works before any 3D has arrived', await page.evaluate(() => !document.documentElement.classList.contains('live') && /\$1,260/.test(document.querySelector('#price').textContent)));
    await page.waitForSelector('html.live', { timeout: 40000 }); const r = await page.evaluate(() => ({ lcp: window.lcp, cls: window.cls, water: performance.getEntriesByName('water')[0].startTime }));
    ok('largest picture within 2.5 s at 10 Mbit/s', r.lcp[0] < 2500, `${(r.lcp[0] / 1000).toFixed(2)} s (${r.lcp[1]})`); ok('nothing jumps while loading', r.cls < 0.05, r.cls.toFixed(3));
    console.log(`     first view ${(bytes.page / 1e6).toFixed(2)} MB, all with 3D ${(bytes.all / 1e6).toFixed(2)} MB, water ready after ${(r.water / 1000).toFixed(1)} s at 10 Mbit/s`); await b.close();
  },
  async perf(ok) {
    for (const [name, w, h, dpr] of [['1440x900 at 2x', 1440, 900, 2], ['1920x1080 at 1x', 1920, 1080, 1], ['390x844 at 3x', 390, 844, 3]]) {
      const b = await launch([], 40000), { page } = await visit(b, { w, h, dpr, touch: w < 700, query: 'debug' }); await page.evaluate(() => { window.__hero.release(); }); await sleep(2500);
      await page.evaluate(() => { window.__hero.frameMs.length = 0; scrollTo({ top: innerHeight * 0.8, behavior: 'smooth' }); }); await sleep(6000);
      const r = await page.evaluate(() => { const s = window.__hero, f = [...s.frameMs].sort((a, b) => a - b); return { fps: (1000 * f.length) / f.reduce((a, b) => a + b, 0), p95: f[Math.floor(f.length * 0.95)], tier: s.tier.name, dpr: s.dpr }; });
      ok(`${name}: 45 frames a second or more`, r.fps >= 45, `${r.fps.toFixed(0)} fps, slowest 5% ${r.p95.toFixed(0)} ms, ${r.tier}, drawn at ${r.dpr.toFixed(2)}x`); await b.close();
    }
  },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), text = (page, s) => page.$eval(s, (e) => e.textContent.trim());
if (process.argv[2] === 'check') {
  let bad = 0, n = 0; const want = process.argv.slice(3), ok = (t, v, more = '') => { n++; if (!v) bad++; console.log(`${v ? 'ok  ' : 'FAIL'} ${t}${more && more !== t ? `  (${more})` : ''}`); };
  for (const g of want.length ? want : Object.keys(GROUPS)) await GROUPS[g](ok).catch((e) => ok(`${g} ran to the end`, false, e.message));
  console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0);
}
