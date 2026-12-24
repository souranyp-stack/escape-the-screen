// Cold-start timing: makes every shader unique so neither Chrome nor Metal can use a cached build.
import { BASE, launch } from './browser.mjs';
const [quality = 'high', w = '1440', h = '900'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const b = await launch();
try {
  const p = await b.newPage();
  await p.setViewport({ width: +w, height: +h, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument((salt, detail) => {
    const P = WebGL2RenderingContext.prototype, src = P.shaderSource, link = P.linkProgram, get = P.getProgramParameter;
    window.__t = { programs: 0, blockedMs: 0 };
    P.shaderSource = function (s, t) { return src.call(this, s, t.replace(/void main\s*\(\s*\)\s*\{/, `$& if(gl_Position_salt() > 2.) { return; } `).replace(/(\n)(?=[^\n]*void main)/, `\nfloat gl_salt_dummy(){ return ${salt}; }\n`).replace('gl_Position_salt', 'gl_salt_dummy').replaceAll('gl_salt_dummy', 'saltValue')); };
    // --detail: flush after every program's first draw to see which pipeline build is slow.
    if (detail) {
      const names = new WeakMap(), srcs = new WeakMap(), seen = new WeakSet(), att = P.attachShader, use = P.useProgram; let cur;
      const s2 = P.shaderSource; P.shaderSource = function (s, t) { srcs.set(s, t); return s2.call(this, s, t); };
      P.attachShader = function (pr, sh) { const t = srcs.get(sh) ?? ''; names.set(pr, (names.get(pr) ?? '') + ((t.match(/#define SHADER_NAME (\S+)/) ?? [])[1] ?? '') + (t.includes('underwater(vP') ? '*water' : '') + (t.includes('tReflect') ? '*desk' : '') + (t.includes('cloudAt') ? '*sky' : '') + (t.includes('#define PHYSICAL') || t.includes('#define STANDARD') ? '*std' : '') + ' '); return att.call(this, pr, sh); };
      P.useProgram = function (x) { cur = x; return use.call(this, x); };
      window.__t.draws = []; window.__t.links = [];
      for (const k of ['getProgramInfoLog', 'getProgramParameter', 'getAttribLocation', 'getShaderInfoLog']) { const g = P[k]; P[k] = function (...a) { const t = performance.now(); const r = g.apply(this, a); const d = performance.now() - t; if (d > 15) window.__t.links.push([Math.round(d), k, names.get(a[0]) ?? '']); return r; }; }
      for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced']) { const d = P[k]; P[k] = function (...a) {
        if (!cur || seen.has(cur)) return d.apply(this, a);
        seen.add(cur); const t = performance.now(); d.apply(this, a); const px = new Uint8Array(4), fx = new Float32Array(4); this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, px); if (this.getError()) { this.readPixels(0, 0, 1, 1, this.RGBA, this.FLOAT, fx); this.getError(); }
        window.__t.draws.push([Math.round(performance.now() - t), names.get(cur)]); }; }
    }
    P.linkProgram = function (x) { window.__t.programs++; return link.call(this, x); };
    P.getProgramParameter = function (...a) { const t = performance.now(); const r = get.apply(this, a); window.__t.blockedMs += performance.now() - t; return r; };
  }, (Math.random()).toFixed(9), process.argv.includes('--detail'));
  const errs = []; p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
  const t = Date.now();
  await p.goto(`${BASE}/?debug&quality=${quality}`, { waitUntil: 'load' });
  let ok = true; await p.waitForSelector('#app.ready', { timeout: 40000 }).catch(() => { ok = false; });
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const r = await p.evaluate(() => window.__t);
  if (r.draws) r.draws = r.draws.sort((x, y) => y[0] - x[0]).slice(0, 10).map((d) => d.join(' '));
  if (r.links) r.links = r.links.sort((x, y) => y[0] - x[0]).slice(0, 24).map((d) => d.join(' '));
  const marks = await p.evaluate(() => performance.getEntriesByType('mark').map((m) => `${m.name}@${Math.round(m.startTime)}`));
  console.log(quality, ok ? 'ready' : 'TIMEOUT', Date.now() - t, 'ms', JSON.stringify(r, null, 1), marks, errs);
} finally { await b.close(); }
