/**
 * Audio engine: one native AudioContext shared with Tone.js (Tone drives the Transport; voices are
 * native buffer sources for low overhead). Separate guitar and metronome buses, per-string voices with
 * damping, strum direction and round-robin variants. The guitar is a Karplus-Strong physical model
 * (src/audio/ks.ts) rendered to cached buffers; no recorded samples are used.
 */
import { AMP, clipCurve, driveGain, type ToneId } from './amp';
import { renderPluck, mulberry32 } from './ks';
import { OPEN } from '../theory/tuning';
import type { Note } from '../theory/instances';

export interface PlayableNote {
  s: number;
  f: number;
  midi: number;
}

type Visual = { s: number; f: number };
type VisualListener = (v: Visual) => void;

/** RMS of a buffer over `len` seconds from `from`. */
function rms(b: AudioBuffer, from: number, len: number): number {
  const d = b.getChannelData(0);
  const a = Math.floor(from * b.sampleRate);
  const n = Math.min(d.length - a, Math.floor(len * b.sampleRate));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += d[a + i]! ** 2;
  return n > 0 ? Math.sqrt(sum / n) : 0;
}

interface Voice {
  src: AudioBufferSourceNode;
  g: GainNode;
  /** The detune it was plucked at, and how far (in cents) it has been moved since, by a bend, slide or hammer-on. */
  base: number;
  cents: number;
  /** When it was picked, how hard, and the pitch (cents from the note first picked on the string) its buffer sounds. */
  t: number;
  vel: number;
  off: number;
}

const RR = 3;

class Engine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private guitar: GainNode | null = null;
  private metro: GainNode | null = null;
  /** The two paths out of the guitar bus: straight (Clean) and through the amp (src/audio/amp.ts). */
  private amp: {
    clean: GainNode;
    pre: GainNode;
    mid: BiquadFilterNode;
    shaper: WaveShaperNode;
    low: BiquadFilterNode;
    presence: BiquadFilterNode;
    high: BiquadFilterNode;
    level: GainNode;
    delay: DelayNode;
    delayMix: GainNode;
  } | null = null;
  tone: ToneId = 'clean';
  /** The Drive knob, 0…1: 0.5 is each preset as voiced. */
  drive = 0.5;
  private cache = new Map<string, AudioBuffer>();
  private voices: Array<Voice | null> = [null, null, null, null, null, null];
  private voiceMidi = new WeakMap<AudioBufferSourceNode, number>();
  private rr = 0;
  private visualQ: Array<{ t: number; v: Visual }> = [];
  private raf = 0;
  private listeners = new Set<VisualListener>();
  muted = false;
  /** Why the browser last refused to start audio, for the diagnostics page ('' if it never has). */
  refused = '';
  guitarVol = 0.9;
  clickVol = 0.7;

  /** Create (or resume) the context. Call from a user gesture. */
  ensure(): AudioContext | null {
    if (!this.ctx) {
      const C =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      try {
        const ctx = new C({ latencyHint: 'interactive' });
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : 1;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 3;
        master.connect(comp);
        comp.connect(ctx.destination);

        const guitar = ctx.createGain();
        guitar.gain.value = this.guitarVol;
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = 210;
        body.Q.value = 0.9;
        body.gain.value = 4;
        const air = ctx.createBiquadFilter();
        air.type = 'highshelf';
        air.frequency.value = 3200;
        air.gain.value = 2;
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = 6500;
        const verb = ctx.createConvolver();
        verb.buffer = this.impulse(ctx, 1.6);
        const wet = ctx.createGain();
        wet.gain.value = 0.14;
        // Clean goes straight to the body filters; every other preset goes through the amp first.
        const clean = ctx.createGain();
        const pre = ctx.createGain();
        pre.gain.value = 0;
        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.Q.value = 0.8;
        const shaper = ctx.createWaveShaper();
        shaper.oversample = '4x';
        const low = ctx.createBiquadFilter();
        low.type = 'highpass';
        low.Q.value = 0.7;
        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.Q.value = 1.1;
        const high = ctx.createBiquadFilter();
        high.type = 'lowpass';
        high.Q.value = 0.9;
        const level = ctx.createGain();
        const delay = ctx.createDelay(1.5);
        const feedback = ctx.createGain();
        feedback.gain.value = 0.32;
        const delayMix = ctx.createGain();
        delayMix.gain.value = 0;
        guitar.connect(clean).connect(body);
        guitar.connect(pre).connect(mid).connect(shaper).connect(low).connect(presence).connect(high).connect(level);
        level.connect(body);
        level.connect(delay).connect(feedback).connect(delay);
        delay.connect(delayMix).connect(body);
        body.connect(air).connect(tone);
        this.amp = { clean, pre, mid, shaper, low, presence, high, level, delay, delayMix };
        tone.connect(master);
        tone.connect(verb).connect(wet).connect(master);

        const metro = ctx.createGain();
        metro.gain.value = this.clickVol;
        metro.connect(master);

        this.ctx = ctx;
        this.master = master;
        this.guitar = guitar;
        this.metro = metro;
        this.applyTone(true);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended')
      void this.ctx.resume().then(
        () => (this.refused = ''),
        (e: unknown) => (this.refused = e instanceof Error ? e.message : String(e)),
      );
    return this.ctx;
  }

  now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02);
  }
  setGuitarVol(v: number): void {
    this.guitarVol = v;
    if (this.guitar && this.ctx) this.guitar.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }
  setClickVol(v: number): void {
    this.clickVol = v;
    if (this.metro && this.ctx) this.metro.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Switch the amp preset (each riff picks its own; leaving a rock page goes back to Clean). */
  setTone(id: ToneId): void {
    if (id === this.tone) return;
    this.tone = id;
    this.applyTone();
  }
  setDrive(d: number): void {
    this.drive = Math.max(0, Math.min(1, d));
    this.applyTone();
  }

  private applyTone(now = false): void {
    const a = this.amp;
    const ctx = this.ctx;
    if (!a || !ctx) return;
    const p = AMP[this.tone];
    const on = p.gain > 0;
    const t = ctx.currentTime;
    const set = (param: AudioParam, v: number) => (now ? (param.value = v) : param.setTargetAtTime(v, t, 0.03));
    set(a.clean.gain, on ? 0 : 1);
    set(a.pre.gain, driveGain(p, this.drive));
    a.mid.frequency.value = p.mid[0];
    set(a.mid.gain, p.mid[1]);
    a.shaper.curve = clipCurve(p.asym);
    a.low.frequency.value = p.low;
    a.presence.frequency.value = p.presence[0];
    set(a.presence.gain, p.presence[1]);
    a.high.frequency.value = p.high;
    set(a.level.gain, on ? p.level : 0);
    if (p.delay[0]) a.delay.delayTime.value = p.delay[0];
    set(a.delayMix.gain, p.delay[1]);
  }

  private impulse(ctx: BaseAudioContext, sec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    const rng = mulberry32(42);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (rng() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return b;
  }

  /** Synth buffer for a note, with RR round-robin variants. */
  private synthBuffer(midi: number, vel: number, mute = false): AudioBuffer {
    const ctx = this.ctx!;
    const rr = this.rr++ % RR;
    const layer = vel > 0.7 ? 1 : 0;
    const key = `${midi}:${rr}:${layer}${mute ? ':m' : ''}`;
    let b = this.cache.get(key);
    if (!b) {
      const data = renderPluck(midi, ctx.sampleRate, {
        rng: mulberry32(midi * 31 + rr * 7 + layer),
        velocity: layer ? 0.95 : 0.6,
        pickPos: 0.11 + rr * 0.025,
        mute,
      });
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.cache.set(key, b);
    }
    return b;
  }

  /** Damp whatever is ringing on string s at time t. */
  damp(s: number, t: number): void {
    const prev = this.voices[s];
    if (!prev) return;
    try {
      prev.g.gain.setTargetAtTime(0, t, 0.018);
      prev.src.stop(t + 0.2);
    } catch {
      /* already stopped */
    }
    this.voices[s] = null;
  }

  playNote(midi: number, when = 0, vel = 0.8, s: number | null = null, visual?: Visual, mute = false): void {
    const ctx = this.ensure();
    if (!ctx || !this.guitar) return;
    const t = Math.max(ctx.currentTime, when || ctx.currentTime);
    const src = ctx.createBufferSource();
    src.buffer = this.synthBuffer(midi, vel, mute);
    this.voiceMidi.set(src, midi);
    const base = (Math.random() - 0.5) * 5;
    src.detune.value = base;
    const g = ctx.createGain();
    g.gain.value = vel;
    src.connect(g).connect(this.guitar);
    src.start(t);
    if (s != null) {
      this.damp(s, t);
      this.voices[s] = { src, g, base, cents: 0, t, vel, off: 0 };
    }
    if (visual) this.visualAt(t, visual);
  }

  /**
   * Move what string s is sounding to `cents` from the pitch it was picked at, without picking again: gliding from
   * t0 to t1 (a bend or a slide), or at once when they are equal (a hammer-on or pull-off).
   */
  pitch(s: number, cents: number, t0: number, t1 = t0): void {
    const v = this.voices[s];
    if (!v) return;
    try {
      const d = v.src.detune;
      d.setValueAtTime(v.base + v.cents - v.off, t0);
      d.linearRampToValueAtTime(v.base + cents - v.off, Math.max(t1, t0 + 0.004));
      v.cents = cents;
    } catch {
      /* stopped, or the time has passed */
    }
  }

  /**
   * Slide what string s is sounding to `cents` (from the note first picked on it), arriving at `t1`. The finger
   * speeds up and settles, so the glide eases in and out, and it takes longer the more frets it crosses. A legato
   * slide (`land`) isn't picked again at the new fret: the note there takes over from the gliding one with no pick
   * in it, a little louder than the string had faded to, as a real string livens when the finger lands. A shift slide only glides; the note it reaches
   * is picked by whoever plays it.
   */
  slide(s: number, cents: number, t1: number, land: boolean): void {
    const v = this.voices[s];
    const ctx = this.ctx;
    if (!v || !ctx || !this.guitar) return;
    const from = v.cents;
    const frets = Math.abs(Math.round((cents - from) / 100));
    const dur = Math.max(0.03, Math.min(t1 - v.t - 0.02, 0.09 + 0.025 * frets));
    const ts = t1 - dur;
    const n = 24;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1);
      curve[i] = v.base - v.off + from + (cents - from) * x * x * (3 - 2 * x);
    }
    try {
      v.src.detune.cancelScheduledValues(ts);
      v.src.detune.setValueCurveAtTime(curve, ts, dur);
      v.cents = cents;
      if (!land) return;
      const midi = (this.voiceMidi.get(v.src) ?? 0) + Math.round((cents - v.off) / 100);
      const src = ctx.createBufferSource();
      const buf = this.synthBuffer(midi, 0.5);
      src.buffer = buf;
      src.detune.value = v.base;
      // Its pluck is skipped: the string was never picked again, it rings on from past where the click is, turned up
      // to a little over what the string had faded to by now, and fades in across the gliding note.
      const skip = 0.12;
      const fade = 0.02;
      const k = Math.min(8, rms(buf, 0, 0.05) / Math.max(1e-6, rms(buf, skip, 0.05)));
      const vel = v.vel * 0.28;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t1 - fade);
      g.gain.linearRampToValueAtTime(vel * k, t1 + fade);
      src.connect(g).connect(this.guitar);
      src.start(t1 - fade, skip);
      v.g.gain.setTargetAtTime(0, t1, 0.03);
      v.src.stop(t1 + 0.3);
      this.voiceMidi.set(src, midi);
      this.voices[s] = { src, g, base: v.base, cents, t: t1, vel, off: cents };
    } catch {
      /* stopped, or the time has passed */
    }
  }

  /** Vibrato on string s from t0 to t1: a slow sideways shake of the pitch, a quarter tone wide at most. */
  vibrato(s: number, t0: number, t1: number, depth = 30, rate = 5.5): void {
    const v = this.voices[s];
    if (!v || t1 - t0 < 0.08) return;
    const n = Math.max(16, Math.round((t1 - t0) * 60));
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * (t1 - t0);
      // It eases in, the way a player's wrist starts.
      curve[i] = v.base + v.cents - v.off + depth * Math.min(1, t / 0.15) * Math.sin(2 * Math.PI * rate * t);
    }
    curve[0] = v.base + v.cents - v.off;
    try {
      v.src.detune.setValueCurveAtTime(curve, t0, t1 - t0);
    } catch {
      /* another change is scheduled across it */
    }
  }

  /** Strum a chord. Strings not in the chord are damped, as a player's hand would. */
  strum(
    notes: readonly PlayableNote[],
    opt: { when?: number; down?: boolean; gap?: number; vel?: number; damp?: boolean; mute?: boolean } = {},
  ): void {
    const ctx = this.ensure();
    if (!ctx || !notes.length) return;
    const t0 = opt.when ?? ctx.currentTime + 0.03;
    const down = opt.down !== false;
    const gap = opt.gap ?? 0.026;
    const vel = opt.vel ?? 0.75;
    if (opt.damp !== false) {
      const used = new Set(notes.map((n) => n.s));
      for (let s = 0; s < 6; s++) if (!used.has(s)) this.damp(s, t0);
    }
    const ordered = [...notes].sort((a, b) => (down ? a.s - b.s : b.s - a.s));
    ordered.forEach((n, i) => {
      const jitter = (Math.random() - 0.5) * 0.004;
      // Down-strums hit the bass harder; up-strums favour the treble strings.
      const shade = down ? 1 - i * 0.035 : 0.85 + i * 0.02;
      this.playNote(n.midi, t0 + i * gap + jitter, vel * shade, n.s, { s: n.s, f: n.f }, opt.mute);
    });
  }

  arpeggio(notes: readonly PlayableNote[], step = 0.22): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.03;
    [...notes]
      .sort((a, b) => a.midi - b.midi)
      .forEach((n, i) => this.playNote(n.midi, t0 + i * step, 0.8, n.s, { s: n.s, f: n.f }));
  }

  playOne(s: number, f: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.playNote(OPEN[s as 0]! + f, 0, 0.85, s, { s, f });
  }

  /** Metronome click on its own bus: a short woodblock-like tone. */
  click(t: number, accent = false, vol = 1): void {
    const ctx = this.ensure();
    if (!ctx || !this.metro) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.value = accent ? 1800 : 1250;
    bp.type = 'bandpass';
    bp.frequency.value = accent ? 1800 : 1250;
    bp.Q.value = 4;
    const peak = (accent ? 0.5 : 0.32) * vol;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(bp).connect(g).connect(this.metro);
    o.start(t);
    o.stop(t + 0.07);
  }

  private beep(freq: number, when: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(this.metro!);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  chime(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    this.beep(659.3, t, 0.6, 0.25);
    this.beep(987.8, t + 0.16, 0.9, 0.22);
  }

  /** Stop every ringing string now. */
  silence(): void {
    const t = this.now();
    for (let s = 0; s < 6; s++) this.damp(s, t);
  }

  /* ---- visuals synced to the audio clock (rAF, not setTimeout) ---- */
  onVisual(fn: VisualListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private visualAt(t: number, v: Visual): void {
    this.visualQ.push({ t, v });
    if (!this.raf) this.raf = requestAnimationFrame(this.pump);
  }

  private pump = (): void => {
    const now = this.now();
    const due = this.visualQ.filter((e) => e.t <= now + 0.008);
    this.visualQ = this.visualQ.filter((e) => e.t > now + 0.008);
    for (const e of due) this.listeners.forEach((l) => l(e.v));
    this.raf = this.visualQ.length ? requestAnimationFrame(this.pump) : 0;
  };
}

export const engine = new Engine();

export const toPlayable = (notes: readonly Note[]): PlayableNote[] =>
  notes.map((n) => ({ s: n.s, f: n.f, midi: n.midi }));
