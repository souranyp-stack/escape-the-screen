import * as THREE from 'three';
import { Drifter } from '../core/drift';
import { CAMERA_Z } from '../core/layout';
import { roundedRect, slab } from '../world/shapes';
import type { CardSpot, HeroLayout } from './layout';

/** Share of a card that is picture. The page's CSS uses the same number. */
export const PICTURE = 0.5;
const THICK = 0.045, smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

/**
 * The solid part of a card: a stiff ivory board with its picture. The words are HTML laid over it by the page. A board waits
 * out of sight behind the window, comes down with the fall, and rides the water to its place.
 */
export class Board {
  readonly group = new THREE.Group();
  drift: Drifter;
  /** 0 at the foot of the fall, 1 in place. */
  way = 0;
  /** Height above the water while it comes down, and its speed. */
  y = 0; private vy = 0; private high = 0; landed = false;
  /** 0 to 1: how much of it is clear of the falling water, so the words can be laid on it. */
  clear = 0; private lip = 0;
  /** Share of the drift it may use, so it never leaves the page or covers its neighbour. */
  private room = 1;
  x = 0; z = 0; yaw = 0;
  spot!: CardSpot;
  private pace = 0; private wet = 0; private from = { x: 0, z: 0, yaw: 0 };
  private readonly slab: THREE.Mesh; private readonly photo: THREE.Mesh;

  constructor(private readonly i: number, paper: THREE.Material, picture: THREE.Texture) {
    this.slab = new THREE.Mesh(new THREE.BufferGeometry(), paper);
    this.photo = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: picture, roughness: 0.55, envMapIntensity: 0.25 }));
    this.slab.castShadow = true; // they receive none: a phone's small shadow map would draw stripes on them
    this.group.add(this.slab, this.photo);
    this.drift = new Drifter({ x: 0, z: 0, ry: 0, s: 1 }, i);
  }

  setLayout(l: HeroLayout): void {
    const s = this.spot = l.cards[this.i]!, r = 0.075, wide = l.kind === 'landscape';
    this.slab.geometry.dispose(); this.photo.geometry.dispose();
    this.slab.geometry = slab(roundedRect(s.w, s.h, r, 0, s.h / 2), THICK, 0.008, 10);
    const ph = s.h * PICTURE, g = new THREE.ShapeGeometry(topRound(s.w - 0.012, ph, r - 0.006, s.h - 0.006), 10).translate(0, 0, 0.0015);
    // The picture fills its half of the card and is cropped, never stretched.
    const p = g.getAttribute('position'), uv = g.getAttribute('uv'), a = s.w / ph, b = 16 / 9, kx = Math.min(1, a / b), ky = Math.min(1, b / a);
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + (p.getX(i) / s.w) * kx, 0.5 + ((p.getY(i) - (s.h - ph / 2)) / ph) * ky);
    this.photo.geometry = g;
    this.room = Math.min(1, Math.max(0.08, Math.min(l.cards[0]!.px.left - 8, (l.cards[1]!.px.left - l.cards[0]!.px.left - s.px.width) * 0.42) / (0.34 * (s.px.width / s.w))));
    this.lip = l.win.w / 2 - l.win.w * (wide ? 0.33 : 0.44);
    this.high = l.raise! + 0.42 + 0.25; this.from = { x: Math.min(l.win.w / 2 - s.w / 2 + 0.12, this.lip + 1.2), z: -0.95 + this.i * 0.12, yaw: 0.45 };
    this.drift = new Drifter({ x: s.x, z: s.z, ry: s.ry, s: s.w / 0.72 }, this.i);
    if (!this.landed) this.y = this.high;
    this.pose();
  }

  /** Behind the window again, or straight to its place. */
  rest(home: boolean): void { this.landed = home; this.y = home ? 0 : this.high; this.vy = 0; this.way = home ? 1 : 0; this.pace = this.wet = 0; this.drift.rest(); this.pose(); }
  feel(depth: number, u: number, w: number): void { this.wet = depth; this.drift.feel(depth, u * 0.22, w * 0.6); /* the push along the floor must not crowd the cards */ }

  /** `late` carries it even where the water is thin, so nobody waits for a card. */
  /** True in the tick it strikes the water. */
  fall(dt: number): boolean {
    if (this.landed && !this.y && !this.vy) return false;
    if (!this.landed) { this.vy -= 9.81 * dt; this.y += this.vy * dt; if (this.y > 0) return false; this.landed = true; this.vy *= 0.2; return true; }
    this.vy += (-90 * this.y - 9 * this.vy) * dt; this.y += this.vy * dt; if (Math.abs(this.y) + Math.abs(this.vy) < 1e-3) this.y = this.vy = 0; // dips, and comes back up
    return false;
  }

  step(dt: number, late: boolean): void {
    if (this.way < 1 && this.landed) {
      const k = Math.max(late ? 1 : 0, smooth(0.006, 0.018, this.wet)), w = 2.7;
      this.pace += (k * w * w * (1 - this.way) - (2 * w * k + 7 * (1 - k)) * this.pace) * dt; this.way += this.pace * dt;
      if (this.way > 0.9995) this.way = 1;
    }
    this.drift.step(dt, false, false); this.pose();
  }

  private pose(): void {
    const d = this.drift, k = this.way, s = this.spot, f = this.from, q = 1 - k;
    this.x = s.x + (d.x - s.x) * this.room + (f.x - s.x) * q; this.z = d.z + (f.z - s.z) * q ** 1.5; this.yaw = d.yaw + (f.yaw - s.ry) * q + 0.35 * Math.sin(k * Math.PI) * (this.i % 2 ? -1 : 1);
    const s2 = (Math.cos(this.yaw) * s.w) / 2, out = (v: number) => (v * CAMERA_Z) / (CAMERA_Z - this.z);
    this.clear = this.landed ? Math.max(1 - smooth(-0.35, 0.15, out(this.x + s2) - this.lip), smooth(0.7, 1.2, this.z)) : 0;
    this.slab.castShadow = this.landed || this.vy < -0.5;
    this.group.position.set(this.x, 0.001 + this.y + d.lift + Math.abs(Math.sin(d.roll)) * (s.w / 2), this.z);
    this.group.rotation.set(-0.05 - 0.10 * q + d.pitch * 0.6, this.yaw, d.roll * 0.55, 'YXZ');
    this.group.updateMatrixWorld(true);
  }

  dispose(): void { this.slab.geometry.dispose(); this.photo.geometry.dispose(); (this.photo.material as THREE.MeshStandardMaterial).map?.dispose(); (this.photo.material as THREE.Material).dispose(); }
}

/** A picture's outline: round at the top like the card, square below. */
function topRound(w: number, h: number, r: number, top: number): THREE.Shape {
  const s = new THREE.Shape(), x = w / 2, y = top - h; s.moveTo(-x, y); s.lineTo(x, y); s.lineTo(x, top - r); s.absarc(x - r, top - r, r, 0, Math.PI / 2, false); s.lineTo(-x + r, top); s.absarc(-x + r, top - r, r, Math.PI / 2, Math.PI, false); s.closePath(); return s;
}
