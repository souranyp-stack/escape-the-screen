import type * as THREE from 'three';
import type { View } from '../core/view';

export interface Spot { x: number; y: number; w: number; h: number }

interface Pinned { el: HTMLElement; world: THREE.Matrix4; spot: Spot }

/**
 * Real HTML buttons laid exactly over the objects drawn in the scene. They are invisible apart
 * from their focus ring: the scene draws the button, the browser provides the semantics.
 */
export class Controls {
  private readonly pinned: Pinned[] = [];
  private ppu = 100;

  constructor(private readonly host: HTMLElement, private readonly view: View) {}

  add(opts: { id: string; label: string; world: THREE.Matrix4; onPress?: () => void; keyboardOnly?: boolean; className?: string }): HTMLButtonElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = opts.id;
    el.className = `pin ${opts.className ?? ''}`;
    el.setAttribute('aria-label', opts.label);
    if (opts.keyboardOnly) el.classList.add('keys-only');
    if (opts.onPress) el.addEventListener('click', opts.onPress);
    this.host.append(el);
    this.pinned.push({ el, world: opts.world, spot: { x: 0, y: 0, w: 1, h: 1 } });
    return el;
  }

  /** The same for a slider, 0 to 100. */
  slide(opts: { id: string; label: string; world: THREE.Matrix4; value: number; onInput: (v: number) => void }): HTMLInputElement {
    const el = document.createElement('input');
    el.type = 'range'; el.min = '0'; el.max = '100'; el.step = '5'; el.value = String(opts.value);
    el.id = opts.id; el.className = 'pin'; el.setAttribute('aria-label', opts.label);
    el.addEventListener('input', () => opts.onInput(Number(el.value)));
    this.host.append(el);
    this.pinned.push({ el, world: opts.world, spot: { x: 0, y: 0, w: 1, h: 1 } });
    return el;
  }

  setPpu(ppu: number): void { this.ppu = ppu; }

  /** Sizes a control, growing its hit area to 44 CSS px without moving its centre. */
  place(id: string, spot: Spot, scale = 1, min = 44): void {
    const p = this.pinned.find((q) => q.el.id === id)!;
    const m = min / (this.ppu * scale);
    p.spot = { x: spot.x, y: spot.y, w: Math.max(spot.w, m), h: Math.max(spot.h, m) };
    p.el.style.width = `${p.spot.w * this.ppu}px`;
    p.el.style.height = `${p.spot.h * this.ppu}px`;
  }

  update(): void {
    for (const p of this.pinned) {
      p.el.style.transform = this.view.cssMatrix(p.world, p.spot.x, p.spot.y, p.spot.w, p.spot.h, this.ppu);
    }
  }

  dispose(): void { this.host.replaceChildren(); this.pinned.length = 0; }
}
