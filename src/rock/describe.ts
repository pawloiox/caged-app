import { TUNINGS, tabNames, type TuningId } from '../theory/tuning';
import type { RiffEvent, RiffNote } from './riff';

/** Pitch names as rock players spell them: sharps for F♯ and C♯, flats for B♭, E♭ and A♭. */
export const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const;

const LEN_NAME: Record<number, string> = {
  1: 'a sixteenth',
  2: 'an eighth',
  3: 'a dotted eighth',
  4: 'a quarter',
  6: 'a dotted quarter',
  8: 'a half note',
  12: 'a dotted half',
  16: 'a whole note',
};
export const lenName = (len: number): string => LEN_NAME[len] ?? `${len} sixteenths`;

export const noteName = (n: RiffNote, tuning: TuningId): string => NAMES[(TUNINGS[tuning].open[n.s]! + n.f) % 12]!;

/** A chord's name from its notes: a root with its 5th (and octave, or the 5th under it) is a power chord, "B5"; one note is its name. */
export function chordName(notes: readonly RiffNote[], tuning: TuningId): string {
  if (!notes.length) return '';
  const open = TUNINGS[tuning].open;
  const midis = notes.map((n) => open[n.s]! + n.f).sort((a, b) => a - b);
  const root = midis[0]!;
  const ivs = new Set(midis.map((m) => (m - root) % 12));
  const name = NAMES[root % 12]!;
  if (notes.length === 1) return name;
  if (ivs.size === 2 && ivs.has(0) && ivs.has(7)) return name + '5';
  // A 4th is a power chord upside down, the 5th under the root: D under G is G5.
  if (ivs.size === 2 && ivs.has(0) && ivs.has(5)) return NAMES[(root + 5) % 12]! + '5';
  return notes.map((n) => noteName(n, tuning)).join(' ');
}

/** A note's marks in words: "hammer-on", "bent a whole step". */
export function marksWords(n: RiffNote): string[] {
  const out: string[] = [];
  if (n.tie) out.push('held over');
  if (n.bend) out.push(`bent ${['', 'a half step', 'a whole step', 'a step and a half'][n.bend]}`);
  if (n.vib) out.push('with vibrato');
  if (n.h) out.push('hammer-on or pull-off to the next');
  if (n.sl) out.push(n.shift ? 'slide to the next and pick it' : 'legato slide to the next');
  return out;
}

/** One note in words: "A string fret 5, slide to the next", "D string dead". */
export function noteWords(n: RiffNote, tuning: TuningId): string {
  const where = `${tabNames(tuning)[n.s]} string ${n.x ? 'dead' : n.f === 0 ? 'open' : 'fret ' + n.f}`;
  return [where, ...marksWords(n)].join(', ');
}

/** Events in words, for whoever can't see the tab. */
export const describeEvents = (events: readonly RiffEvent[], tuning: TuningId): string =>
  events
    .map((e) =>
      e.notes.length
        ? `${e.mute ? 'palm-muted ' : ''}${e.notes.map((n) => noteWords(n, tuning)).join(' with ')}, ${lenName(e.len)}`
        : `rest, ${lenName(e.len)}`,
    )
    .join('; ');
