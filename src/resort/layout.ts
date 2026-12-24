import { CAMERA_Z, COVE, FOLDER_W, WALL_Z, type Layout } from '../core/layout';

/** One card: where it stands on the floor, and the rectangle it fills on the page, in px from the top left of the stage. */
export interface CardSpot { x: number; z: number; ry: number; w: number; h: number; px: { left: number; top: number; width: number; height: number } }

/**
 * The hero and the section below it are one tall picture, the stage. The window hangs in the first screen and its water
 * lands in the second. This file is plain arithmetic, so the page can lay itself out before any 3D has loaded.
 */
export interface HeroLayout extends Layout {
  hero: number; stage: number; margin: number;
  /** Window on the page. `openAt` is its left edge where the corner opens. */
  box: { left: number; top: number; width: number; height: number };
  cards: CardSpot[];
  /** Where the booking form starts. */
  formTop: number;
  /** Where the floor begins and where the fall lands. */
  footTop: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
export const HEADER = 72;
/** Cards float, so the water runs under them. As wide walls the three would dam the pool. */
const KEEL = 0;
/** How much bigger things look at depth z than on the window's face. */
export const near = (z: number) => CAMERA_Z / (CAMERA_Z - z);

export function heroLayout(vw: number, vh: number): HeroLayout {
  const wide = vw / Math.max(vh, 560) >= 1.05;
  const w = wide ? 6.6 : 3.7, h = 4;
  const margin = Math.max(clamp(vw * 0.045, 20, 72), (vw - 1640) / 2);
  // On a small phone the words keep their room and the first screen grows instead.
  const tall = Math.min((vw - margin * 2) / w, (Math.max(vh, 560) * 0.47) / h), hero = wide ? Math.max(vh, 560) : Math.max(vh, 390 + tall * h);
  const ppu = wide ? Math.min((vw * 0.54) / w, ((hero - HEADER) * 0.76) / h) : tall;
  const W = w * ppu, H = h * ppu;
  const box = { left: wide ? vw - margin - W : (vw - W) / 2, top: wide ? HEADER + (hero - HEADER - H) * 0.42 : hero - H - 36, width: W, height: H };
  const zero = box.left + W / 2; // px of x = 0

  // The eye looks straight at the window, as on the original page, so the lagoon keeps its depth.
  const eyeIn = wide ? 0.54 : 0.5, eyePx = box.top + (1 - eyeIn) * H;
  const seam = w / 2 - w * (wide ? 0.33 : 0.44), gap = wide ? clamp(vw * 0.022, 18, 36) : 10;
  // Cards fill the room beside the fall. On a phone they stand in front of it, side by side.
  const room = wide ? zero + (seam - 0.12) * ppu - margin : vw - margin * 2;
  const cw = Math.min((room - gap * 2) / 3, 330), ch = wide ? clamp(cw * 1.16, 292, 372) : clamp(cw * 1.42, 158, 260);
  const z = wide ? 1.6 : 2.3, base = hero + (wide ? 64 : 84) + ch;
  const eyeY = ((base - eyePx) / ppu) / near(z), drop = eyeY - h * eyeIn;
  const left = wide ? margin : (vw - cw * 3 - gap * 2) / 2;
  const cards = [0, 1, 2].map((i): CardSpot => {
    const zi = z + (wide ? [0.05, 0.16, -0.06] : [0, 0.12, 0])[i]!, k = near(zi) * ppu, l = left + i * (cw + gap), foot = eyePx + eyeY * k;
    return { x: (l + cw / 2 - zero) / k, z: zi, ry: (wide ? [0.05, -0.03, -0.05] : [0.05, 0, -0.05])[i]!, w: cw / k, h: ch / k, px: { left: l, top: foot - ch, width: cw, height: ch } };
  });

  const formTop = base + (wide ? 96 : 72), stage = Math.round(formTop + (wide ? 150 : 96));
  const view = { left: -zero / ppu, right: (vw - zero) / ppu, top: eyeY + eyePx / ppu, bottom: eyeY + (eyePx - stage) / ppu };
  const border = 0.13, rail = Math.max(0.43, 50 / ppu), opening = { x: 0, y: (border - rail) / 2, w: w - border * 2, h: h - border - rail };
  const railY = h / 2 - rail / 2 - 0.012, bh = clamp(32 / ppu, 0.235, 0.36), pill = Math.max(0.78, 82 / ppu), pad = Math.max(0.2, 15 / ppu);
  const release = { x: w / 2 - pad - pill / 2, y: railY, w: pill, h: bh }, titleW = Math.min(2.4, w - pad * 2 - pill - 0.1);
  const mid = (view.left + view.right) / 2, span = view.right - view.left, home = { x: 0, y: drop + h / 2 };
  return {
    kind: wide ? 'landscape' : 'portrait', vw, vh: stage, ppu, eyeY, view, opening, home,
    win: { w, h, rail, border, radius: 0.27, depth: 0.36 },
    waterY: opening.y - opening.h / 2 - 0.05, shoreShift: wide ? 0 : -0.45,
    bounds: { minX: -0.34, maxX: Math.min(0.34, margin / ppu), minY: home.y - 0.3, maxY: home.y + 0.3 },
    controls: { release, sound: release, reset: release, title: { x: -w / 2 + pad + titleW / 2, y: railY, w: titleW, h: bh }, grip: null },
    folders: cards.map((c) => ({ x: c.x, z: c.z, ry: c.ry, s: (c.w / FOLDER_W) * KEEL })),
    raise: Math.max(drop - 0.42, 0.01), basin: [mid, 1.5, span * (wide ? 0.47 : 0.62), wide ? 2.5 : 2.6],
    fish: wide ? { sizes: [0.54, 0.34, 0.28, 0.36, 0.25], zones: [[seam + 1.1, 1.75, 0.8, 0.22], [seam + 0.75, 1.55, 0.8, 0.34]], from: [seam + 0.3, 1.75], to: [w / 2 - 0.62, 1.95], high: 1.45 }
      : { sizes: [0.36, 0.22, 0.19], zones: [[seam - 0.5, 1.2, 0.5, 0.2]], from: [seam + 0.1, 1.0], to: [seam - 0.6, 1.2], high: 1.9 },
    hero, stage, margin, box, cards, formTop, footTop: eyePx + eyeY * near(WALL_Z + COVE) * ppu,
  };
}
