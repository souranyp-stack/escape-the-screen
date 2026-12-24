import * as THREE from 'three';
import { FOLDER_H, FOLDER_W, type Layout } from '../core/layout';
import { Drifter, folderSide } from '../core/drift';
import { cover, pressedFern, print, sheet } from './folderArt';
import { Ink, SERIF } from './ink';
import { slab } from './shapes';

/** The set: one build, three subjects. Colours come from the lagoon: its deep water, its sand, its warm rock. */
const SET = [
  { name: 'Tides', about: 'tides', cloth: 0x35595a, foil: '#e9d3a4', ink: '#faf4e6' },
  { name: 'Field notes', about: 'notes', cloth: 0xb7a483, foil: '#6f5a35', ink: '#33291a' },
  { name: 'Charts', about: 'charts', cloth: 0x8b5f4e, foil: '#f0d6a8', ink: '#faf4e6' },
] as const;
/** Height of the pocket at its left and right edge, and of the tab above the back. */
const LEFT = 0.372, RIGHT = 0.300, TAB = 0.052, BACK = FOLDER_H - 0.035;
const SHUT = 0.1, WIDE_OPEN = 0.34;

/** One thing kept in a folder: where it stands, and where it goes when the folder opens. */
interface Leaf { mesh: THREE.Object3D; x: number; y: number; turn: number; out: [x: number, y: number, turn: number] }
export interface Folder { name: string; group: THREE.Group; flap: THREE.Group; label: Ink; open: number; /** How far open it is drawn, 0 to 1. */ lean: number; leaves: Leaf[]; drift: Drifter; size: number }

/** Three cloth-bound folders standing on the floor, with their papers in them. They drift when the water arrives. */
export class Folders {
  readonly group = new THREE.Group();
  readonly items: Folder[];
  /** Settles once the photographs are in place. */
  readonly ready: Promise<unknown>;
  private readonly spent: { dispose(): void }[] = [];

  constructor(grain: THREE.Texture) {
    const keep = <T extends { dispose(): void }>(o: T): T => { this.spent.push(o); return o; }, base = import.meta.env.BASE_URL;
    const photos = { tides: print(`${base}folders/cove.webp`), notes: print(`${base}folders/arch.webp`) }; this.ready = Promise.all([photos.tides.ready, photos.notes.ready]);
    const paper = (map: THREE.Texture, roughness = 0.86) => keep(new THREE.MeshStandardMaterial({ map: keep(map), roughness, bumpMap: grain, bumpScale: 0.06, envMapIntensity: 0.4, side: THREE.DoubleSide }));
    const pages = { tides: paper(sheet('tides', 0.6, 0.42)), notes: paper(sheet('notes', 0.6, 0.42)), charts: paper(sheet('charts', 0.6, 0.42)), blank: paper(sheet('blank', 0.6, 0.42)) };
    const prints = { tides: paper(photos.tides.map, 0.5), notes: paper(photos.notes.map, 0.5) };
    const fern = keep(new THREE.MeshStandardMaterial({ color: 0x74854a, roughness: 0.7, side: THREE.DoubleSide, envMapIntensity: 0.4 }));

    const w = FOLDER_W, r = 0.042, full = BACK + TAB;
    const back = keep(planar(slab(backShape(w, r), 0.030, 0.009, 10), w, full)), front = keep(planar(slab(frontShape(w, r), 0.026, 0.010, 12), w, full));

    this.items = SET.map(({ name, about, cloth, foil, ink }, i) => {
      const { map, relief } = cover(about, cloth, foil, full / w, i + 3); keep(map); keep(relief);
      const card = keep(new THREE.MeshStandardMaterial({ map, bumpMap: relief, bumpScale: 0.8, roughnessMap: relief, metalnessMap: relief, roughness: 1, metalness: 1, envMapIntensity: 0.9 }));
      const group = new THREE.Group(), flap = new THREE.Group(), leaves: Leaf[] = [];
      const leaf = (o: THREE.Object3D, z: number, x: number, y: number, turn: number, out: Leaf['out']) => { o.position.z = z; group.add(o); leaves.push({ mesh: o, x, y, turn, out }); };
      const page = (m: THREE.Material, pw: number, ph: number) => new THREE.Mesh(keep(curl(pw, ph)), m);
      group.add(new THREE.Mesh(back, card));
      // Back to front. Each stands a little higher or lower and none quite straight, as papers do.
      if (about === 'tides') {
        leaf(page(pages.blank, 0.60, 0.42), 0.005, 0.015, 0.020, -0.012, [0.02, 0.05, -0.03]);
        leaf(page(prints.tides, 0.36, 0.28), 0.011, 0.115, 0.262, -0.085, [0.14, 0.36, -0.15]);
        leaf(page(pages.tides, 0.60, 0.42), 0.018, -0.015, 0.008, 0.014, [-0.02, 0.07, 0.035]);
      } else if (about === 'notes') {
        leaf(page(pages.blank, 0.60, 0.42), 0.005, -0.01, 0.022, 0.012, [-0.02, 0.05, 0.03]);
        leaf(new THREE.Mesh(keep(pressedFern(0.44)), fern), 0.013, -0.20, 0.185, 0.06, [-0.22, 0.27, 0.13]);
        leaf(page(prints.notes, 0.34, 0.265), 0.017, 0.125, 0.248, 0.055, [0.15, 0.345, 0.02]);
        leaf(page(pages.notes, 0.58, 0.40), 0.023, 0.01, 0.006, -0.016, [0.01, 0.06, -0.04]);
      } else {
        leaf(page(pages.blank, 0.60, 0.42), 0.005, 0.0, 0.018, 0.014, [0.02, 0.05, 0.035]);
        leaf(page(pages.charts, 0.60, 0.44), 0.012, 0.0, 0.085, -0.030, [-0.01, 0.17, -0.055]);
        leaf(page(pages.notes, 0.50, 0.36), 0.020, -0.035, 0.040, 0.026, [-0.05, 0.08, 0.06]);
      }

      const face = new THREE.Mesh(front, card); face.position.z = 0.026; flap.add(face); flap.position.z = 0.030;
      const label = new Ink((c, lw, lh) => {
        const size = Math.max(11, Math.min(17, lw * 0.195));
        c.font = `520 ${size}px ${SERIF}`;
        const wide = c.measureText(name).width; // on a small phone the name has to give way, never lose a letter
        if (wide > lw - 1) c.font = `520 ${(size * (lw - 1)) / wide}px ${SERIF}`;
        c.textBaseline = 'alphabetic';
        c.fillStyle = ink;
        c.fillText(name, 0, lh - size * 0.35);
      });
      label.mesh.position.set(-0.09, 0.110, 0.0275);
      flap.add(label.mesh);

      group.add(flap);
      group.traverse((o) => { if (o instanceof THREE.Mesh && o !== label.mesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(group);
      const f: Folder = { name, group, flap, label, open: 0, lean: 0, leaves, drift: new Drifter({ x: 0, z: 0, ry: 0, s: 1 }, i), size: 1 }; this.show(f, 0);
      return f;
    });
  }

  /** Draws a folder this far open: the pocket leans out and the papers rise and fan. */
  show(f: Folder, lean: number): void {
    f.lean = lean; f.flap.rotation.x = SHUT + WIDE_OPEN * lean;
    for (const k of f.leaves) { k.mesh.position.x = k.x + (k.out[0] - k.x) * lean; k.mesh.position.y = k.y + (k.out[1] - k.y) * lean; k.mesh.rotation.z = k.turn + (k.out[2] - k.turn) * lean; k.mesh.rotation.x = 0.03 + 0.05 * lean; }
  }

  setLayout(l: Layout, dpr: number): void {
    this.items.forEach((f, i) => {
      const s = l.folders[i]!;
      f.drift = new Drifter(s, i, folderSide(l, s)); f.size = s.s;
      f.group.scale.setScalar(s.s);
      f.label.set(FOLDER_W - 0.28, 0.17, l.ppu * s.s * 1.15, dpr);
    });
    this.pose();
  }

  /** One step of drifting. `leaving` brings them home. */
  step(dt: number, leaving: boolean, calm: boolean): void { let moved = false; for (const f of this.items) moved = f.drift.step(dt, leaving, calm) || moved; if (moved) this.pose(); }
  rest(): void { for (const f of this.items) f.drift.rest(); this.pose(); }

  private pose(): void {
    for (const { group, drift: d, size } of this.items) {
      // It leans about its foot: rolling also raises the low corner, so no corner is pushed into the desk.
      group.position.set(d.x, 0.001 + d.lift + Math.abs(Math.sin(d.roll)) * (FOLDER_W / 2) * size, d.z);
      group.rotation.set(-0.13 + d.pitch, d.yaw, d.roll, 'YXZ');
    }
  }

  dispose(): void { for (const o of this.spent) o.dispose(); for (const f of this.items) f.label.dispose(); }
}

/** The back board, with its tab on the left and a soft step down from it. */
function backShape(w: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), h = BACK, x = -w / 2;
  s.moveTo(x + r, 0); s.lineTo(-x - r, 0); s.absarc(-x - r, r, r, -Math.PI / 2, 0, false); s.lineTo(-x, h - r); s.absarc(-x - r, h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + 0.35, h); s.bezierCurveTo(x + 0.305, h, x + 0.300, h + TAB, x + 0.255, h + TAB); s.lineTo(x + r, h + TAB); s.absarc(x + r, h + TAB - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, r); s.absarc(x + r, r, r, Math.PI, Math.PI * 1.5, false); return s;
}

/** The pocket: high on the left, then one long curve down to the right, so the papers show. */
function frontShape(w: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), x = -w / 2;
  s.moveTo(x + r, 0); s.lineTo(-x - r, 0); s.absarc(-x - r, r, r, -Math.PI / 2, 0, false); s.lineTo(-x, RIGHT - r); s.absarc(-x - r, RIGHT - r, r, 0, Math.PI / 2, false);
  s.lineTo(0.17, RIGHT); s.bezierCurveTo(0.04, RIGHT, 0.0, LEFT, -0.12, LEFT); s.lineTo(x + r, LEFT); s.absarc(x + r, LEFT - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, r); s.absarc(x + r, r, r, Math.PI, Math.PI * 1.5, false); return s;
}

/** Lays one picture straight over the front of a board, edges included, so cloth wraps round them. */
function planar(g: THREE.BufferGeometry, w: number, h: number): THREE.BufferGeometry {
  const p = g.getAttribute('position'), uv = g.getAttribute('uv'); for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h); return g;
}

/** A sheet standing on its lower edge, its top falling back a little and one corner more than the other. */
function curl(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 8, 8).translate(0, h / 2, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + 0.5, v = p.getY(i) / h; p.setZ(i, 0.004 * v * v * (u - 0.35)); } g.computeVertexNormals(); return g;
}
