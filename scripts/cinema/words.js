// The film's lettering, after the title cards of Lost at Sea: big plain words that rise through a mask one after another and stop. Here they lie over the picture.
const FACE = "'Instrument Sans Variable', system-ui, sans-serif", MINT = '#7feada', clamp = (v) => Math.min(1, Math.max(0, v));
export const FONTS = [`600 40px ${FACE}`, `500 40px ${FACE}`];

/** Draws `lines` (words split by spaces, *word* in mint) at `t` seconds. `x`, `y` is the middle or the left end of the first baseline. */
export function rise(c, lines, t, { x, y, size, centre = false }) {
  c.save(); c.font = `600 ${size}px ${FACE}`; c.letterSpacing = `${-0.035 * size}px`; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  const gap = 0.21 * size, lead = 1.1 * size; let i = 0, base = y; const a0 = c.globalAlpha;
  for (const line of lines) {
    const words = line.split(' ').map((w) => ({ text: w.replaceAll('*', ''), mint: w.includes('*') })), wide = words.map((w) => c.measureText(w.text).width);
    let at = centre ? x - (wide.reduce((a, b) => a + b, 0) + gap * (words.length - 1) - 0.035 * size) / 2 : x;
    words.forEach((w, j) => {
      const u = clamp((t - i++ * 0.07) / 0.75), k = u >= 1 ? 1 : 1 - 2 ** (-10 * u);
      if (u > 0) { c.save(); c.beginPath(); c.rect(at - 0.08 * size, base - 0.98 * size, wide[j] + 0.16 * size, 1.26 * size); c.clip(); c.globalAlpha = a0 * clamp(u * 3); c.filter = k < 0.995 ? `blur(${(1 - k) * 0.09 * size}px)` : 'none'; c.fillStyle = w.mint ? MINT : '#f5f3ee'; c.fillText(w.text, at, base + (1 - k) * 1.2 * size); c.restore(); }
      at += wide[j] + gap;
    });
    base += lead;
  }
  c.restore(); return base - lead;
}

/** A smaller line that fades up under the title. */
export function under(c, text, t, x, y, size) { const k = 1 - (1 - clamp(t / 0.8)) ** 4; if (k <= 0) return; c.save(); c.globalAlpha *= k * 0.86; c.fillStyle = '#e6e9e8'; c.font = `500 ${size}px ${FACE}`; c.letterSpacing = `${-0.01 * size}px`; c.fillText(text, x, y + (1 - k) * 0.45 * size); c.restore(); }

/** All the lettering of a shot at `t` seconds, see `words` in shots.js. A soft dark breath lies under it, so it reads on sand, sky and foam. */
export function write(c, soft, words, t) {
  const { width: W, height: H } = c.canvas; let on = false; c.clearRect(0, 0, W, H);
  for (const [from, to, lines, x, y, size, side, note] of words) {
    if (t < from || t >= to) continue; on = true; const k = clamp((t - to + 0.28) / 0.28) ** 2, s = size * W;
    c.save(); c.globalAlpha = 1 - k; c.translate(0, -k * 0.22 * s); const end = rise(c, lines, t - from + 0.05, { x: x * W, y: y * H, size: s, centre: side !== 'left' }); if (note) under(c, note, t - from - 0.6, x * W + 0.002 * W, end + W * 0.036, W * 0.0165); c.restore();
  }
  if (!on) return false;
  const g = soft.getContext('2d'), q = soft.width / W; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, soft.width, soft.height); g.filter = `blur(${0.011 * soft.width}px)`; g.drawImage(c.canvas, 0, 0, W * q, H * q); g.filter = 'none'; g.globalCompositeOperation = 'source-in'; g.fillStyle = '#041014'; g.fillRect(0, 0, soft.width, soft.height);
  c.save(); c.globalCompositeOperation = 'destination-over'; c.globalAlpha = 0.62; for (let i = 0; i < 2; i++) c.drawImage(soft, 0, 0, W, H); c.restore(); return true;
}
