import type { Cue, Where as Place } from '../core/cues';
import type { Scene } from '../core/mix';
import { Mixer } from './mixer';
import { loadBank } from './sounds';

/** `waiting` wants to play but the browser has not seen a click or key yet. */
export type SoundState = 'off' | 'waiting' | 'loading' | 'on' | 'failed';
export type Tape = ({ t: number; scene: Scene } | { t: number; cue: Cue; strength: number; at: Place })[];
const CLICKFREE = 0.012;

/**
 * Sound on the live page. Nothing is created, fetched or decoded until someone wants sound and has touched the page,
 * which is also when browsers allow it. Muted or in a hidden tab the audio engine is stopped, not just quiet.
 */
export class Sound {
  /** In capture mode nothing plays: what would have been heard is written down instead, to be rendered to a file. */
  readonly tape: Tape | null;
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private loading = false; private broken = false; private away = false; private gone = false;
  private sleep = 0;
  private readonly abort = new AbortController();

  constructor(private wanted: boolean, private loudness: number, capture: boolean, private readonly changed: (s: SoundState) => void = () => {}) {
    this.tape = capture ? [] : null;
    if (capture) return;
    const on = { signal: this.abort.signal, capture: true };
    // Safari counts the end of a touch, others the start. Harmless once it runs.
    for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.addEventListener(e, () => this.wake(), on);
    document.addEventListener('visibilitychange', () => { this.away = document.hidden; if (this.away) this.close(); else this.wake(); }, on);
  }

  get state(): SoundState { return !this.wanted ? 'off' : this.broken ? 'failed' : this.mixer && this.ctx!.state === 'running' ? 'on' : this.loading ? 'loading' : 'waiting'; }
  /** Single sounds in the air now. For tests. */
  get playing(): number { return this.mixer?.playing ?? 0; }
  get context(): AudioContext | null { return this.ctx; }
  get output(): AudioNode | null { return this.mixer?.gate ?? null; }
  private get open(): boolean { return this.mixer !== null && this.wanted && !this.away && this.ctx!.state === 'running'; }

  /** Call from a click or key press to be allowed to play. */
  setMuted(m: boolean): void { this.wanted = !m; if (m) this.close(); else { this.broken = false; this.wake(); } }
  setVolume(v: number): void { this.loudness = v; this.mixer?.setVolume(v); }

  follow(s: Scene, time: number): void { if (this.tape) this.tape.push({ t: time, scene: s }); else if (this.open) this.mixer!.follow(s); }
  /** A sound that nobody could hear is dropped, never kept for later. */
  cue(cue: Cue, strength: number, at: Place, time: number): void { if (this.tape) this.tape.push({ t: time, cue, strength, at }); else if (this.open) this.mixer!.cue(cue, strength, at); }

  private wake(): void {
    if (!this.wanted || this.away || this.gone || this.broken || this.tape) return;
    clearTimeout(this.sleep); this.sleep = 0;
    try { this.ctx ??= new AudioContext({ latencyHint: 'interactive' }); } catch { this.fail(); return; }
    const ctx = this.ctx;
    if (ctx.state !== 'running') void ctx.resume().then(() => this.rise(), () => {}); else this.rise();
    if (this.mixer || this.loading) return;
    this.loading = true; this.changed('loading');
    loadBank(ctx, this.abort.signal).then((bank) => { this.loading = false; if (this.gone) return; this.mixer = new Mixer(ctx, bank, this.loudness); this.rise(); }, () => { this.loading = false; if (!this.gone) this.fail(); });
  }

  private rise(): void {
    if (!this.open) return; const g = this.mixer!.gate.gain, t = this.ctx!.currentTime;
    if (g.value < 0.999) { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(1, t + 0.25); }
    this.changed('on');
  }

  /** Silent within a few milliseconds, just slow enough not to click. Then the engine stops. */
  private close(): void {
    const c = this.ctx; if (this.mixer && c) { const g = this.mixer.gate.gain, t = c.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + CLICKFREE); this.mixer.hush(0.05); }
    clearTimeout(this.sleep); this.sleep = window.setTimeout(() => { this.sleep = 0; if (c && (!this.wanted || this.away) && c.state === 'running') void c.suspend(); }, 120);
    this.changed(this.state);
  }

  private fail(): void { this.broken = true; this.changed('failed'); }

  dispose(): void { this.gone = true; this.abort.abort(); clearTimeout(this.sleep); this.mixer?.dispose(); this.mixer = null; void this.ctx?.close().catch(() => {}); this.ctx = null; }
}
