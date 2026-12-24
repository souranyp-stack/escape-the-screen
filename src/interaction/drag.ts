import type { View } from '../core/view';
import type { WindowBody } from './windowBody';
import type { Layout } from '../core/layout';

/** Pointer dragging through ray-plane mapping, plus arrow keys. Mouse, pen and touch share one path. */
export class DragController {
  private pointer: number | null = null;
  private grab = { x: 0, y: 0 };
  private readonly abort = new AbortController();

  constructor(private readonly el: HTMLElement, private readonly view: View, private readonly body: WindowBody, private readonly layout: () => Layout) {
    const o = { signal: this.abort.signal };
    el.addEventListener('pointerdown', this.down, o);
    el.addEventListener('pointermove', this.move, o);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, this.up, o);
    window.addEventListener('blur', () => this.end(), o);
  }

  get active(): boolean { return this.pointer !== null; }

  private at(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    return this.view.toPlane(e.clientX - r.left, e.clientY - r.top);
  }

  private inside(p: { x: number; y: number }): boolean {
    const { w, h } = this.layout().win;
    return Math.abs(p.x - this.body.x) < w / 2 && Math.abs(p.y - this.body.y) < h / 2;
  }

  private down = (e: PointerEvent): void => {
    if (this.pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = this.at(e);
    if (!this.inside(p)) return;
    this.pointer = e.pointerId;
    this.el.setPointerCapture(e.pointerId);
    this.grab = { x: this.body.x - p.x, y: this.body.y - p.y };
    this.body.dragging = true;
    this.body.aim(this.body.x, this.body.y);
    this.el.style.cursor = 'grabbing';
    e.preventDefault();
  };

  private move = (e: PointerEvent): void => {
    const p = this.at(e);
    if (this.pointer === null) {
      if (e.pointerType === 'mouse') this.el.style.cursor = this.inside(p) ? 'grab' : 'default';
      return;
    }
    if (e.pointerId === this.pointer) this.body.aim(p.x + this.grab.x, p.y + this.grab.y);
  };

  private up = (e: PointerEvent): void => { if (e.pointerId === this.pointer) this.end(); };

  /** Safe to call at any time; resets, blurs and lost captures all land here. */
  end(): void {
    if (this.pointer === null) return;
    const id = this.pointer;
    this.pointer = null;
    if (this.el.hasPointerCapture(id)) this.el.releasePointerCapture(id);
    this.body.release();
    this.el.style.cursor = 'grab';
  }

  key(e: KeyboardEvent): boolean {
    const s = e.shiftKey ? 0.7 : 0.22;
    const d: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] };
    if (e.key === 'Home') { this.body.goHome(); return true; }
    const m = d[e.key];
    if (!m) return false;
    this.body.aim(this.body.targetX + m[0], this.body.targetY + m[1]);
    return true;
  }

  dispose(): void { this.end(); this.abort.abort(); }
}
