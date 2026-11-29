/**
 * Playing a riff: its events on the shared Transport, a sixteenth at a time, through the riff's amp preset, at a rung
 * of the tempo ladder. One quarter-note beat schedules its four sixteenths ahead of time with exact audio times, as
 * every loop in the app does; nothing musical uses setTimeout.
 */
import { engine } from '../audio/engine';
import { startLoop, stopLoop, isLooping } from '../audio/transport';
import { usePrefs } from '../store/app';
import { TUNINGS, type TuningId } from '../theory/tuning';
import { barLen, riffEvents, type Riff, type RiffEvent } from './riff';

export interface Playhead {
  /** The sixteenth the beat starts on, within the part being looped, and that beat's audio time. */
  pos: number;
  time: number;
  /** Seconds per sixteenth. */
  s16: number;
}

/** The pitch offset an E♭ song is played at: none on a guitar tuned down, a half step up on one in standard E. */
export const ebShift = (tuning: TuningId): number => (tuning === 'Eb' && usePrefs.getState().ebGuitar === 'E' ? 1 : 0);

/** Sound one event now or at `when`: a chord is a quick downstroke, and every string stops at the end of its length. */
export function playEvent(e: RiffEvent, tuning: TuningId, when: number, s16: number): void {
  if (!e.notes.length) return;
  const open = TUNINGS[tuning].open;
  const shift = ebShift(tuning);
  engine.strum(
    e.notes.map((n) => ({ s: n.s, f: n.f, midi: open[n.s]! + n.f + shift })),
    { when, gap: 0.007, vel: e.mute ? 0.7 : 0.85, mute: e.mute },
  );
  // Let go at the end of the note, a hair early so the next attack is clean.
  const off = when + Math.max(0.05, e.len * s16 - 0.02);
  for (const n of e.notes) engine.damp(n.s, off);
}

export interface PlaySpec {
  id: string;
  label: string;
  riff: Pick<Riff, 'bars' | 'tuning' | 'meter' | 'tone'>;
  /** Quarter notes per minute. */
  bpm: number;
  /** Bars to loop, 0-based and inclusive; all of them by default. */
  from?: number;
  to?: number;
  /** Play through once and stop, instead of looping. */
  once?: boolean;
  onBeat?: (p: Playhead) => void;
  onStop?: () => void;
}

export function playRiff(spec: PlaySpec): Promise<boolean> {
  const events = riffEvents(spec.riff);
  const bl = barLen(spec.riff.meter);
  const from = spec.from ?? 0;
  const to = spec.to ?? spec.riff.bars.length - 1;
  const start = from * bl;
  const total = (to - from + 1) * bl;
  const part = events.filter((e) => e.bar >= from && e.bar <= to);
  engine.setTone(spec.riff.tone);
  return startLoop<Playhead>({
    id: spec.id,
    label: spec.label,
    bpm: spec.bpm,
    beat: (time, n, spb) => {
      const s16 = spb / 4;
      const k0 = n * 4;
      if (spec.once && k0 >= total) return 'end';
      for (let i = 0; i < 4; i++) {
        const k = k0 + i;
        const pos = k % total;
        if (spec.once && k >= total) break;
        // The click keeps the beat, accented on each bar's first.
        if (i === 0) engine.click(time, pos % bl === 0, 0.55);
        for (const e of part) if (e.at - start === pos) playEvent(e, spec.riff.tuning, time + i * s16, s16);
      }
      return { pos: k0 % total, time, s16 };
    },
    ui: (ev) => {
      if (ev.kind === 'beat') spec.onBeat?.(ev.p);
    },
    onStop: spec.onStop,
  });
}

export const stopRiff = (id: string): void => {
  if (isLooping(id)) stopLoop();
};
