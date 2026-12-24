// Sound on the live page, in a muted headless browser: what is measured is the signal inside the page, never a loudspeaker.
// node scripts/sound.mjs [live|away|cycles|fail]   (no name: all, two browsers at a time)
import { execFileSync } from 'node:child_process';
import { launch, open } from './browser.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [], check = (scope, name, pass, note = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${scope}: ${name}${note !== '' ? `  (${note})` : ''}`); };
const size = { w: 1280, h: 720, dpr: 1 }, on = (page) => page.waitForFunction(() => window.__ets.sound.state === 'on', { timeout: 12000, polling: 30 });
const spot = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, l: r.x, w: r.width }; }, id);
const click = async (page, id) => { const s = await spot(page, id); await page.mouse.click(s.x, s.y); };
/** Loudness inside the page over `ms`, after volume and mute, as RMS and peak. */
const meter = (page, ms = 400) => page.evaluate(async (ms) => {
  const a = window.__ets.sound, c = a.context; if (!c || !a.output) return { rms: 0, peak: 0 };
  if (window.__of !== a.output) { window.__of = a.output; window.__an = c.createAnalyser(); window.__an.fftSize = 2048; a.output.connect(window.__an); }
  const b = new Float32Array(2048); let sum = 0, n = 0, peak = 0;
  for (const t0 = performance.now(); performance.now() - t0 < ms;) { window.__an.getFloatTimeDomainData(b); for (const v of b) { sum += v * v; peak = Math.max(peak, Math.abs(v)); } n += b.length; await new Promise((r) => setTimeout(r, 30)); }
  return { rms: Math.sqrt(sum / n), peak };
}, ms);
const db = (v) => (v > 0 ? `${(20 * Math.log10(v)).toFixed(1)} dB` : 'silence');

async function live() {
  const b = await launch([], 90000), { page, log } = await open(b, { ...size, query: 'debug&quality=low' }), c = (n, p, note) => check('live', n, p, note), got = []; page.on('request', (r) => { if (r.url().includes('/audio/') && r.url().endsWith('.mp3')) got.push(r.url()); });
  await page.mouse.click(640, 330); await wait(300);
  c('off by default: no audio engine and nothing fetched, even after a click', await page.evaluate(() => !window.__ets.sound.context && window.__ets.sound.state === 'off') && !got.length);
  const t0 = performance.now(); await click(page, 'sound'); await on(page); c('one press turns it on', true, `${(performance.now() - t0).toFixed(0)} ms, ${got.length} files`);
  await wait(600); const idle = await meter(page, 1500); c('the shore is heard, softly', idle.rms > 0.0015 && idle.rms < 0.05, db(idle.rms));
  await page.keyboard.press('r'); await page.waitForFunction(() => window.__ets.machine.state === 'FLOODING'); const flood = await meter(page, 2500); c('the flood is much louder, and never harsh', flood.rms > idle.rms * 2.5 && flood.peak < 0.9, `${db(flood.rms)}, peak ${db(flood.peak)}`);
  // Volume, with a real drag along the grille.
  const g = await spot(page, 'volume'), v0 = await page.evaluate(() => window.__ets.volume); await page.mouse.move(g.l + g.w * 0.8, g.y); await page.mouse.down(); await page.mouse.move(g.l + g.w * 0.4, g.y, { steps: 5 }); await page.mouse.up(); await wait(250);
  const v1 = await page.evaluate(() => window.__ets.volume), low = await meter(page, 1500); c('dragging along the grille turns it down', v0 === 0.8 && Math.abs(v1 - 0.4) <= 0.05 && low.rms < flood.rms * 0.45, `${v0} -> ${v1}, ${db(low.rms)}`);
  await page.keyboard.press('='); c('and + turns it up', Math.abs(await page.evaluate(() => window.__ets.volume) - v1 - 0.1) < 0.01);
  // Mute, timed inside the page.
  await meter(page, 60); const quiet = await page.evaluate(async () => { const a = window.__ets, c = a.sound.context, b = new Float32Array(256), an = window.__an; an.fftSize = 256; const t = c.currentTime; a.toggleMute(); for (let i = 0; i < 400; i++) { an.getFloatTimeDomainData(b); if (b.every((v) => v === 0)) return (c.currentTime - t) * 1000; await new Promise((r) => setTimeout(r, 1)); } return -1; });
  await wait(300); c('mute is instant, and stops the engine', quiet >= 0 && quiet < 60 && await page.evaluate(() => window.__ets.sound.context.state === 'suspended'), `silent after ${quiet.toFixed(0)} ms`);
  await page.keyboard.press('0'); await page.waitForFunction(() => window.__ets.machine.state === 'SEALED'); c('sounds that fell in the silence are dropped, not saved up', await page.evaluate(() => window.__ets.sound.playing) === 0);
  await page.keyboard.press('m'); await on(page); await wait(400); c('and back on', (await meter(page)).rms > 0.0003);
  // Remembered, and polite: no engine until a hand touches the page.
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector('#app.ready'); await wait(300);
  const kept = await page.evaluate(() => ({ muted: window.__ets.muted, volume: window.__ets.volume, state: window.__ets.sound.state, ctx: !!window.__ets.sound.context })); c('remembered after a reload, and waiting for a touch', !kept.muted && Math.abs(kept.volume - v1 - 0.1) < 0.01 && kept.state === 'waiting' && !kept.ctx, JSON.stringify(kept));
  await page.mouse.click(640, 330); await on(page); await wait(400); c('any touch then starts it', (await meter(page)).rms > 0.0003);
  // The story goes on when only the sound is touched.
  await page.keyboard.press('s'); await wait(400); await click(page, 'sound'); await page.keyboard.press('-'); c('touching the sound does not stop the story', await page.evaluate(() => window.__ets.playing)); await page.keyboard.press('Shift'); await page.mouse.click(640, 330); c('touching the window does', !(await page.evaluate(() => window.__ets.playing)));
  c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function away() {
  const b = await launch([], 60000), { page, log } = await open(b, { ...size, query: 'debug&quality=low' }), c = (n, p, note) => check('away', n, p, note);
  await click(page, 'sound'); await on(page); await page.keyboard.press('r'); await page.waitForFunction(() => window.__ets.machine.state === 'FLOODING'); await wait(600);
  const look = () => page.evaluate(() => { const a = window.__ets; return { t: a.clock.time, fall: a.books.fall, st: a.machine.state, ctx: a.sound.context.state, vis: document.visibilityState }; });
  const other = await b.newPage(); await other.bringToFront(); await wait(700); const h0 = await look(); await wait(2000); const h1 = await look();
  c('in a hidden tab the sound stops', h1.vis === 'hidden' && h1.ctx === 'suspended', `${h1.vis}, ${h1.ctx}`); c('and the scene waits', h1.t - h0.t < 0.15, `${(h1.t - h0.t).toFixed(2)} s passed`);
  await page.bringToFront(); await on(page); await wait(400); const s = await look(), m = await meter(page); c('back in front both go on', s.t > h1.t && s.fall > 0 && m.rms > 0.001 && s.t - h1.t < 2, `${s.st}, ${db(m.rms)}`);
  for (const [w, h] of [[700, 900], [1280, 720], [390, 844], [1280, 720]]) { await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 }); await wait(250); }
  c('resizing leaves the sound alone', await page.evaluate(() => window.__ets.sound.state) === 'on' && (await meter(page)).rms > 0.001);
  await other.close(); await page.close();
  // A phone: no room for the grille, so the button itself slides.
  const p = await open(b, { w: 390, h: 844, dpr: 2, touch: true, query: 'debug&quality=low' }); await p.page.evaluate(() => { localStorage.clear(); }); await p.page.reload({ waitUntil: 'load' }); await p.page.waitForSelector('#app.ready'); const q = await spot(p.page, 'sound');
  const t = await p.page.touchscreen.touchStart(q.x, q.y); for (let i = 1; i <= 8; i++) { await t.move(q.x - i * 2, q.y); } for (let i = 1; i <= 10; i++) await t.move(q.x - 16 + i * 11, q.y); await t.end(); await wait(100);
  const v = await p.page.evaluate(() => ({ v: window.__ets.volume, m: window.__ets.muted, hidden: document.querySelector('#volume').hidden })); c('phone: holding the sound button and sliding sets the volume', !v.m && v.v > 0.3 && v.v < 0.8 && v.hidden, JSON.stringify(v));
  await on(p.page); await p.page.touchscreen.tap(q.x, q.y); await wait(100); c('phone: a tap still mutes', await p.page.evaluate(() => window.__ets.muted));
  c('no console errors', !log.length && !p.log.length, [...log, ...p.log].join(' | ')); await b.close();
}

async function cycles() {
  const b = await launch(['--js-flags=--expose-gc'], 100000), { page, log } = await open(b, { ...size, query: 'debug&quality=low' }), c = (n, p, note) => check('cycles', n, p, note);
  await click(page, 'sound'); await on(page);
  const look = () => page.evaluate(async () => { const a = window.__ets; for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 60)); } return { heap: performance.memory.usedJSHeapSize / 1e6, voices: a.sound.playing, tweens: a.tweens, ...a.renderer.info.memory, programs: a.renderer.info.programs.length, dom: document.querySelectorAll('*').length }; });
  const go = async (ms) => { await page.keyboard.press('r'); await wait(ms); await page.keyboard.press('0'); await page.waitForFunction(() => window.__ets.machine.state === 'SEALED', { timeout: 9000 }); };
  await go(5200); await wait(1500); const first = await look();
  for (const ms of [200, 700, 1000, 1300, 1800, 2600, 4800, 5600, 900, 3000]) await go(ms);
  await wait(1500); const last = await look(), same = ['voices', 'tweens', 'geometries', 'textures', 'programs', 'dom'].every((k) => first[k] === last[k]);
  c('ten wet cycles with sound on: nothing is left over', same && last.voices === 0 && last.tweens === 0, `${JSON.stringify(first)} -> ${JSON.stringify(last)}`); c('and memory does not grow', last.heap - first.heap < 6, `${first.heap.toFixed(1)} -> ${last.heap.toFixed(1)} MB`);
  const m = await meter(page, 1200); c('the shore is back to its quiet self', m.rms > 0.001 && m.rms < 0.05, db(m.rms)); c('no console errors', !log.length, log.join(' | ')); await b.close();
}

async function fail() {
  const b = await launch([], 40000), { page, log } = await open(b, { ...size, query: 'debug&quality=low' }), c = (n, p, note) => check('fail', n, p, note);
  let broken = true; await page.setRequestInterception(true); page.on('request', (r) => (broken && r.url().endsWith('fall.mp3') ? r.abort() : r.continue()));
  await click(page, 'sound'); await page.waitForFunction(() => window.__ets.sound.state !== 'loading' && window.__ets.muted, { timeout: 8000 });
  const s = await page.evaluate(() => ({ pressed: document.querySelector('#sound').getAttribute('aria-pressed'), said: document.querySelector('#status').textContent })); c('a sound that will not load turns the button back off and says so', s.pressed === 'false' && /could not/.test(s.said), JSON.stringify(s));
  await page.keyboard.press('r'); await page.waitForFunction(() => window.__ets.machine.state === 'FLOODING'); c('and the scene plays on', !log.some((l) => l.startsWith('pageerror')));
  broken = false; await click(page, 'sound'); await on(page); c('pressing again tries again', true); await b.close();
}

/** Looks for a jump where each loop starts over, in the files as shipped: the step between samples there against the largest within a second. */
function seams() {
  for (const [n, len] of Object.entries({ shore: 22, breeze: 18, fall: 20, trickle: 19, slosh: 14 })) {
    const b = execFileSync('ffmpeg', ['-v', 'error', '-i', `public/audio/${n}.mp3`, '-ac', 1, '-ar', 44100, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), a = Math.round(0.3 * 44100), z = a + len * 44100;
    let usual = 0; for (let i = z - 22050; i < z; i++) usual = Math.max(usual, Math.abs(x[i] - x[i - 1])); const jump = Math.abs(x[a] - x[z - 1]), r = (from, m = 4410) => { let s = 0; for (let i = 0; i < m; i++) s += x[from + i] ** 2; return Math.sqrt(s / m); }, step = 20 * Math.log10(r(a) / r(z - 4410));
    let most = 0; for (let i = a; i < z - 8820; i += 4410) most = Math.max(most, Math.abs(20 * Math.log10(r(i + 4410) / r(i)))); check('loops', `${n} runs into itself`, jump <= usual * 1.05 && Math.abs(step) <= most, `step ${jump.toFixed(4)} of ${usual.toFixed(4)}, level ${step.toFixed(1)} dB of ${most.toFixed(1)}`);
  }
}
const parts = { live, away, cycles, fail }, want = process.argv[2]; seams();
if (want) await parts[want](); else await Promise.all([live().then(fail), cycles().then(away)]);
console.log(`\n${results.filter(Boolean).length} of ${results.length} pass`); process.exit(results.every(Boolean) ? 0 : 1);
