/**
 * The Notebook's grid: a riff as equal slots (an eighth or a sixteenth each), every slot holding the notes that start
 * there, or nothing. A note lasts until the next slot that holds one. These turn into the same tab tokens the course's
 * riffs are written in, and back, so a riff of your own plays through the same player.
 */
import { STRING_LETTERS, riffEvents, type RiffNote } from './riff';
import type { TuningId } from '../theory/tuning';

export interface Slot {
  notes: RiffNote[];
  mute: boolean;
}

/** Sixteenths in a bar of 4/4, the only meter the Notebook writes in for now. */
export const NB_BAR = 16;

export const emptySlots = (bars: number, grid: 1 | 2): Slot[] =>
  Array.from({ length: (bars * NB_BAR) / grid }, () => ({ notes: [], mute: false }));

/** Lengths a token can say, longest first: whole, dotted half, half, dotted quarter, quarter, dotted eighth, eighth, sixteenth. */
const LENS: ReadonlyArray<readonly [number, string]> = [
  [16, '1'],
  [12, '2.'],
  [8, '2'],
  [6, '4.'],
  [4, '4'],
  [3, '8.'],
  [2, '8'],
  [1, '16'],
];

/** A length in sixteenths as the fewest token lengths that add up to it. */
function split(len: number): string[] {
  const out: string[] = [];
  let left = len;
  while (left > 0) {
    const [n, t] = LENS.find(([n]) => n <= left)!;
    out.push(t);
    left -= n;
  }
  return out;
}

const noteTok = (n: RiffNote) => `${STRING_LETTERS[n.s]}${n.f}`;

/** The grid as one line of tokens per bar. A note too long for one token is cut to the longest that fits, then rests. */
export function slotsToBars(slots: readonly Slot[], grid: 1 | 2): string[] {
  const per = NB_BAR / grid;
  const bars: string[] = [];
  for (let b = 0; b * per < slots.length; b++) {
    const toks: string[] = [];
    const bar = slots.slice(b * per, (b + 1) * per);
    let i = 0;
    while (i < bar.length) {
      let j = i + 1;
      while (j < bar.length && !bar[j]!.notes.length) j++;
      const len = (j - i) * grid;
      const s = bar[i]!;
      const [first, ...rest] = split(len);
      if (s.notes.length) {
        const body = [...s.notes]
          .sort((a, b) => a.s - b.s)
          .map(noteTok)
          .join('+');
        toks.push(`${s.mute ? 'm' : ''}${body}/${first}`);
      } else toks.push(`r/${first}`);
      for (const t of rest) toks.push(`r/${t}`);
      i = j;
    }
    bars.push(toks.join(' '));
  }
  return bars;
}

/** Tab tokens back into a grid: eighths if every note starts on one, otherwise sixteenths. Throws on a bad token. */
export function barsToSlots(bars: readonly string[], tuning: TuningId): { slots: Slot[]; grid: 1 | 2 } {
  const events = riffEvents({ bars: [...bars], tuning, meter: [4, 4] });
  const grid: 1 | 2 = events.every((e) => !e.notes.length || e.at % 2 === 0) ? 2 : 1;
  const slots = emptySlots(Math.max(1, bars.length), grid);
  for (const e of events)
    if (e.notes.length && slots[e.at / grid]) slots[e.at / grid] = { notes: e.notes, mute: !!e.mute };
  return { slots, grid };
}

/** The same riff on a finer or coarser grid. Going to eighths, a note on an off sixteenth moves to the eighth before. */
export function regrid(slots: readonly Slot[], from: 1 | 2, to: 1 | 2): Slot[] {
  if (from === to) return [...slots];
  if (to === 1) return slots.flatMap((s) => [s, { notes: [], mute: false }]);
  const out: Slot[] = [];
  for (let i = 0; i < slots.length; i += 2) out.push(slots[i]!.notes.length ? slots[i]! : slots[i + 1]!);
  return out;
}
