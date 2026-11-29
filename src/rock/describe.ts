import { TUNINGS, type TuningId } from '../theory/tuning';
import type { RiffNote } from './riff';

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
  16: 'a whole bar',
};
export const lenName = (len: number): string => LEN_NAME[len] ?? `${len} sixteenths`;

export const noteName = (n: RiffNote, tuning: TuningId): string => NAMES[(TUNINGS[tuning].open[n.s]! + n.f) % 12]!;

/** A chord's name from its notes: a root with its 5th (and octave) is a power chord, "B5"; one note is its name. */
export function chordName(notes: readonly RiffNote[], tuning: TuningId): string {
  if (!notes.length) return '';
  const open = TUNINGS[tuning].open;
  const midis = notes.map((n) => open[n.s]! + n.f).sort((a, b) => a - b);
  const root = midis[0]!;
  const ivs = new Set(midis.map((m) => (m - root) % 12));
  const name = NAMES[root % 12]!;
  if (notes.length === 1) return name;
  if (ivs.size === 2 && ivs.has(0) && ivs.has(7)) return name + '5';
  return notes.map((n) => noteName(n, tuning)).join(' ');
}
