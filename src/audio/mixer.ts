import type { Cue, Where as Place } from '../core/cues';
import { CAMERA_Z } from '../core/layout';
import { mix, type Scene } from '../core/mix';
import { BEDS, PAD, type Bank, type Bed, type Shot } from './sounds';

interface Voice { src: AudioBufferSourceNode; gain: GainNode; pan: PannerNode; name: Shot; /** When it will be over. */ until: number }
/** Most single sounds at once. The oldest makes way. */
const VOICES = 10;

/**
 * The sound of the scene as a graph of audio nodes. It is told the time with every call, so the same code plays live
 * and renders a recorded run to a file without a loudspeaker.
 */
export class Mixer {
  /** Opens and closes the whole mix. Mute works here, last in line. */
  readonly gate: GainNode;
  private readonly volume: GainNode;
  private readonly sum: GainNode;
  private readonly beds = {} as Record<Bed, { src: AudioBufferSourceNode; gain: GainNode; last: number }>;
  private readonly fallPan: PannerNode;
  private readonly tone: BiquadFilterNode;
  private readonly voices: Voice[] = [];
  private readonly nodes: AudioNode[] = [];
  private due = -1; private bright = 0; private at = 99; private seed = 7;

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: Bank, volume: number, t = ctx.currentTime) {
    this.sum = ctx.createGain(); this.volume = ctx.createGain(); this.gate = ctx.createGain();
    this.sum.gain.value = 1.5; this.volume.gain.value = volume * volume; this.gate.gain.value = 0;
    // A safety net, not an effect: straight up to 0.6, then it bends and never passes 0.9. Input is halved so 2.0 still fits.
    const half = ctx.createGain(), limit = ctx.createWaveShaper(), curve = new Float32Array(4097); half.gain.value = 0.5;
    for (let i = 0; i < curve.length; i++) { const v = (i / 2048 - 1) * 2, a = Math.abs(v); curve[i] = a < 0.6 ? v : Math.sign(v) * (0.6 + 0.3 * Math.tanh((a - 0.6) / 0.3)); }
    limit.curve = curve;
    this.sum.connect(this.volume).connect(half).connect(limit).connect(this.gate).connect(ctx.destination);
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 4000; this.tone.Q.value = 0.4;
    this.fallPan = this.panner({ x: 2, y: 0.5, z: 0.1 }); this.tone.connect(this.fallPan).connect(this.sum);
    this.nodes.push(this.sum, this.volume, half, limit, this.gate, this.tone, this.fallPan);
    (Object.keys(BEDS) as Bed[]).forEach((n, i) => {
      const src = ctx.createBufferSource(), gain = ctx.createGain(); src.buffer = bank[n]; src.loop = true; src.loopStart = PAD; src.loopEnd = PAD + BEDS[n];
      gain.gain.value = 0; src.connect(gain).connect(n === 'fall' || n === 'trickle' ? this.tone : this.sum); src.start(t, PAD + ((i * 5.3) % BEDS[n]));
      this.beds[n] = { src, gain, last: 0 }; this.nodes.push(gain);
    });
  }

  get playing(): number { return this.voices.length; }

  setVolume(v: number, t = this.ctx.currentTime): void { this.volume.gain.setTargetAtTime(v * v, t, 0.02); }

  /** Follows the scene. Called every frame, it writes at most 25 times a second and only what has changed. */
  follow(s: Scene, t = this.ctx.currentTime): void {
    if (t < this.due) return; this.due = t + 0.04;
    const m = mix(s, t);
    for (const n of Object.keys(BEDS) as Bed[]) {
      const b = this.beds[n], v = m[n] < 0.002 ? 0 : m[n]; if (Math.abs(v - b.last) < 0.004 && (v !== 0 || b.last === 0)) continue;
      b.last = v; b.gain.gain.setTargetAtTime(v, t, n === 'shore' || n === 'breeze' ? 0.6 : 0.07);
    }
    if (Math.abs(m.bright - this.bright) > 120) { this.bright = m.bright; this.tone.frequency.setTargetAtTime(m.bright, t, 0.1); }
    if (Math.abs(s.x - this.at) > 0.02) { this.at = s.x; this.fallPan.positionX.setTargetAtTime(s.x * 1.6, t, 0.05); }
  }

  cue(c: Cue, strength: number, at: Place, t = this.ctx.currentTime): void {
    switch (c) {
      case 'jolt': this.play('tick', 0.1 + 0.25 * strength, at, t); break;
      case 'thump': this.play('thump', 0.4 * strength, at, t); this.play('tick', 0.3 * strength, at, t, 0.5); this.play('creak', 0.2 * strength, at, t + 0.03, 1.3); break;
      case 'rattle': this.play('tick', 0.26 * strength, at, t, 0.75); this.play('thump', 0.24 * strength, at, t, 1.5); break;
      case 'latch': this.play('latch', 0.4, at, t); break;
      case 'strain': this.play('creak', 0.32, at, t); break;
      case 'breach': this.play('spill', 0.95, at, t + 0.06); this.play('breach', 0.6, at, t + 0.3); break;
      case 'roots': this.play('roots', 0.3, at, t); break;
      case 'leap': this.play('splash2', 0.22, at, t); break;
      case 'splash': this.play('splash1', 0.75, at, t); break;
      case 'lap': this.play((['lap1', 'lap2', 'lap3'] as const)[Math.floor(this.dice() * 3)]!, 0.06 + 0.44 * strength ** 1.4, at, t); break;
      case 'drain': this.hush(0.35, t); if (strength > 0) this.play('drain', 0.4, at, t); break;
      case 'seal': this.hush(0.08, t); this.play('seal', 0.4, at, t); break;
    }
  }

  /** Fades out every single sound. */
  hush(seconds: number, t = this.ctx.currentTime): void {
    for (const v of this.voices) { v.gain.gain.cancelScheduledValues(t); v.gain.gain.setTargetAtTime(0, t, seconds / 4); v.src.stop(t + seconds); }
  }

  private play(name: Shot, level: number, at: Place, t: number, speed = 1): void {
    const ctx = this.ctx, src = ctx.createBufferSource(), gain = ctx.createGain(), pan = this.panner(at), rate = speed * (name === 'roots' || name === 'latch' || name === 'seal' ? 1 : 0.94 + 0.12 * this.dice()), v: Voice = { src, gain, pan, name, until: t + this.bank[name].duration / rate };
    src.buffer = this.bank[name]; src.playbackRate.value = rate; gain.gain.value = level;
    src.connect(gain).connect(pan).connect(this.sum); src.start(t);
    src.onended = () => { src.disconnect(); gain.disconnect(); pan.disconnect(); const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); };
    for (let i = this.voices.length; i--;) if (this.voices[i]!.until < t) this.voices.splice(i, 1);
    this.voices.push(v); if (this.voices.length > VOICES) this.voices.shift()!.src.stop(t + 0.03);
  }

  /** The listener sits at the camera. Sideways is widened, or a screen a few hand-widths across would sound like mono. */
  private panner(p: Place): PannerNode {
    const n = this.ctx.createPanner(); n.panningModel = 'equalpower'; n.distanceModel = 'inverse'; n.refDistance = CAMERA_Z; n.rolloffFactor = 0.8;
    n.positionX.value = p.x * 1.6; n.positionY.value = p.y - 2; n.positionZ.value = p.z - CAMERA_Z; return n;
  }

  private dice(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  dispose(): void {
    for (const v of [...this.voices]) { v.src.onended = null; v.src.stop(); v.src.disconnect(); v.gain.disconnect(); v.pan.disconnect(); } this.voices.length = 0;
    for (const b of Object.values(this.beds)) { b.src.stop(); b.src.disconnect(); }
    for (const n of this.nodes) n.disconnect();
  }
}
