/**
 * The single source of truth for where everything is. All values are world units unless named px.
 * Frame mesh, portal, water bounds, drag limits and HTML hit areas are derived from this.
 */
export const GLASS_Z = -0.12;
export const WALL_Z = -2.4;
export const CAMERA_Z = 8.5;
/** Radius of the curve joining floor and wall. */
export const COVE = 1.15;
export const FOLDER_W = 0.72;
export const FOLDER_H = 0.52;

export interface Rect { x: number; y: number; w: number; h: number }
export interface FolderSpot { x: number; z: number; ry: number; s: number }

export interface Layout {
  kind: 'landscape' | 'portrait';
  vw: number;
  vh: number;
  /** CSS pixels per world unit on the window's front face. */
  ppu: number;
  eyeY: number;
  /** Visible rectangle on the plane z = 0. */
  view: { left: number; right: number; bottom: number; top: number };
  win: { w: number; h: number; rail: number; border: number; radius: number; depth: number };
  /** Glass opening in window space (origin at the window centre). */
  opening: Rect;
  /** Waterline in window space. */
  waterY: number;
  /** Slides the terrain so the shoreline stays in shot on narrow screens. */
  shoreShift: number;
  home: { x: number; y: number };
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Rail controls in window space. `hit` grows to at least 44 CSS px. */
  controls: { release: Rect; sound: Rect; reset: Rect; title: Rect; grip: Rect | null };
  folders: FolderSpot[];
  /** Metres the window hangs above its usual place. The fall is that much longer. */
  raise?: number;
  /** Where the pool may lie, if not in the usual place: centre x and z, half its width and depth. */
  basin?: [number, number, number, number];
  /** Where the pool's fish keep to and leap, if not beside a low window. x is measured from the window's middle. */
  fish?: { sizes: number[]; zones: [x: number, z: number, rx: number, rz: number][]; from: [number, number]; to: [number, number]; high: number };
}

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

export function computeLayout(vw: number, vh: number): Layout {
  const kind = vw / vh >= 1.05 ? 'landscape' : 'portrait';
  const wide = kind === 'landscape';
  const w = wide ? 6.6 : 3.7;
  const ppu = wide
    ? Math.min((vw * 0.66) / w, (vh * 0.67) / 4)
    : Math.min((vw * 0.86) / w, (vh * 0.62) / 4.2);
  const h = wide ? 4 : clamp((vh * 0.54) / ppu, 3.6, 5.1);
  const border = 0.13;
  const rail = Math.max(0.43, 50 / ppu);
  const win = { w, h, rail, border, radius: 0.27, depth: 0.36 };

  const gap = 0.42; // window underside to the floor
  const viewW = vw / ppu;
  const viewH = vh / ppu;
  const spare = viewH - h - gap;
  const topMargin = spare * (wide ? 0.4 : 0.34);
  const top = gap + h + topMargin;
  const view = { left: -viewW / 2, right: viewW / 2, bottom: top - viewH, top };

  const opening: Rect = {
    x: 0,
    y: (border - rail) / 2,
    w: w - border * 2,
    h: h - border - rail,
  };
  const sill = opening.y - opening.h / 2;
  // The waterline rests just under the lip of the sill, so the sea runs right up to the frame and no
  // cut edge shows. The sloshing lifts it into view, and stage 04 pours it over the broken corner.
  const head = -0.05;

  const edge = Math.max(0.1, 8 / ppu);
  const roomX = Math.max(0, viewW / 2 - w / 2 - edge);
  const home = { x: 0, y: gap + h / 2 };

  // Rail controls, laid out from the right edge inwards.
  const railY = h / 2 - rail / 2 - 0.012;
  const bh = clamp(32 / ppu, 0.235, 0.36);
  const pillW = Math.max(0.78, 82 / ppu);
  const pad = Math.max(0.2, 15 / ppu);
  const g = Math.max(0.1, 9 / ppu);
  let cx = w / 2 - pad;
  const take = (cw: number): Rect => {
    const r = { x: cx - cw / 2, y: railY, w: cw, h: bh };
    cx -= cw + g;
    return r;
  };
  const release = take(pillW);
  const reset = take(bh);
  const sound = take(bh);
  const titleW = Math.min(1.9, cx + w / 2 - pad);
  const title = { x: -w / 2 + pad + titleW / 2, y: railY, w: titleW, h: bh };
  const grip = wide ? { x: 0, y: railY, w: 0.92, h: 0.13 } : null;

  const folders: FolderSpot[] = wide
    ? [
        { x: -viewW * 0.408, z: 0.55, ry: 0.27, s: 1.1 },
        { x: -viewW * 0.312, z: 1.12, ry: 0.27, s: 1.1 },
        { x: viewW * 0.402, z: 0.6, ry: -0.27, s: 1.1 },
      ]
    : [
        // Near the front of the desk, so the fall lands in the open behind them.
        { x: -1.0, z: 2.75, ry: 0.2, s: 0.92 },
        { x: 0.0, z: 2.95, ry: 0.02, s: 0.92 },
        { x: 1.0, z: 2.75, ry: -0.2, s: 0.92 },
      ];

  return {
    kind, vw, vh, ppu, view, win, opening, home, folders,
    eyeY: gap + h * (wide ? 0.54 : 0.5),
    waterY: sill + head,
    shoreShift: wide ? 0 : -0.45,
    bounds: {
      minX: -roomX, maxX: roomX,
      minY: 0.2 + h / 2,
      maxY: Math.max(home.y, top - edge - h / 2),
    },
    controls: { release, reset, sound, title, grip },
  };
}
