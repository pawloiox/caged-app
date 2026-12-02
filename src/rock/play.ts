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

/**
 * How a note runs into the next one on its string, and how far: hammered or pulled (h), slid legato (s), slid and
 * picked on arrival (S), or tied (t).
 */
export interface NoteLink {
  how: 'h' | 's' | 'S' | 't';
  /** Sixteenths from this note to the next, and the frets between them. */
  dt: number;
  df: number;
}

/** An event knowing which of its notes run on into the next (`links`) and which carry on from the last (`held`). */
export interface LinkedEvent extends RiffEvent {
  links?: Map<number, NoteLink>;
  /** Strings not picked again, and how many half steps each sounds from where it was picked. */
  held?: Map<number, number>;
}

/**
 * Link each hammer-on, slide and tie to the note it leads to, so the string sounds on instead of being picked. A
 * shift slide links too, for the glide, but its note is picked on arrival.
 */
export function linkEvents(events: readonly RiffEvent[]): LinkedEvent[] {
  const out: LinkedEvent[] = events.map((e) => ({ ...e }));
  out.forEach((e, i) => {
    for (const n of e.notes) {
      if (n.x) continue;
      const j = out.findIndex((x, k) => k > i && x.notes.some((m) => m.s === n.s));
      const next = j < 0 ? null : out[j]!.notes.find((m) => m.s === n.s)!;
      if (!next || next.x) continue;
      const how = next.tie ? 't' : n.h ? 'h' : n.sl ? (n.shift ? 'S' : 's') : null;
      if (!how) continue;
      (e.links ??= new Map()).set(n.s, { how, dt: out[j]!.at - e.at, df: next.f - n.f });
      // A shift slide's note is picked as it is reached, so it isn't held.
      if (how === 'S') continue;
      const from = e.held?.get(n.s) ?? 0;
      (out[j]!.held ??= new Map()).set(n.s, from + next.f - n.f);
    }
  });
  return out;
}

/**
 * Sound one event now or at `when`: a chord is a quick downstroke, and every string stops at the end of its length,
 * unless it runs on into a hammer-on, slide or tie. Bends rise over the first half of the note; vibrato shakes it.
 */
export function playEvent(e: LinkedEvent, tuning: TuningId, when: number, s16: number): void {
  if (!e.notes.length) return;
  const open = TUNINGS[tuning].open;
  const shift = ebShift(tuning);
  const used = new Set(e.notes.map((n) => n.s));
  for (let s = 0; s < 6; s++) if (!used.has(s)) engine.damp(s, when);
  const picked = e.notes.filter((n) => !n.x && !e.held?.has(n.s));
  engine.strum(
    picked.map((n) => ({ s: n.s, f: n.f, midi: open[n.s]! + n.f + shift })),
    { when, gap: 0.007, vel: e.mute ? 0.7 : 0.85, mute: e.mute, damp: false },
  );
  const len = e.len * s16;
  for (const n of e.notes) {
    if (n.x) {
      // A dead note: the string is picked under the fretting hand, a click with no pitch.
      engine.playNote(open[n.s]! + shift, when, 0.55, n.s, { s: n.s, f: 0 }, true);
      engine.damp(n.s, when + 0.04);
      continue;
    }
    const off = e.held?.get(n.s) ?? 0;
    let free = when + 0.02;
    if (n.bend) {
      const t1 = when + 0.03 + Math.min(0.2, len * 0.5);
      engine.pitch(n.s, (off + n.bend) * 100, when + 0.03, t1);
      free = t1;
    }
    const link = e.links?.get(n.s);
    if (n.vib) engine.vibrato(n.s, free, when + Math.max(0.1, len - (link ? 0.01 : 0.03)));
    if (link) {
      const t2 = when + link.dt * s16;
      const to = (off + link.df) * 100;
      if (link.how === 'h') engine.pitch(n.s, to, t2);
      else if (link.how !== 't') engine.slide(n.s, to, t2, link.how === 's');
      // It rings on into the next note (or, slid and picked there, until it is picked); that one lets go.
      continue;
    }
    // Let go at the end of the note, a hair early so the next attack is clean.
    engine.damp(n.s, when + Math.max(0.05, len - 0.02));
  }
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
  const events = linkEvents(riffEvents(spec.riff));
  const bl = barLen(spec.riff.meter);
  const from = spec.from ?? 0;
  const to = spec.to ?? spec.riff.bars.length - 1;
  const start = from * bl;
  const total = (to - from + 1) * bl;
  // A loop starts by picking: nothing carries over into its first notes from a bar outside it.
  const part = events
    .filter((e) => e.bar >= from && e.bar <= to)
    .map((e, i, all) => (i === 0 || e.at === all[0]!.at ? { ...e, held: undefined } : e));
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
