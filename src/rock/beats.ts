/**
 * The Notebook's model: a riff as bars of beats, the way Guitar Pro and Songsterr write it. A beat is one length
 * (whole to sixteenth, plain or dotted) holding the notes picked there, or none for a rest. Every bar always adds
 * up to its meter: making a beat shorter leaves rests behind it, making it longer takes the rests after it. Beats
 * turn into the same tab tokens the course's riffs are written in, and back.
 */
import { barLen, marksText, riffEvents, STRING_LETTERS, type Riff, type RiffNote } from './riff';
import type { TuningId } from '../theory/tuning';

export interface Beat {
  /** Length in sixteenths: one of LENS. */
  len: number;
  /** Empty for a rest. */
  notes: RiffNote[];
  mute: boolean;
}
export type Bar = Beat[];
export type Meter = Riff['meter'];

/** Lengths a beat can have, longest first: whole, dotted half, half, dotted quarter, quarter, dotted eighth, eighth, sixteenth. */
export const LENS = [16, 12, 8, 6, 4, 3, 2, 1] as const;
const TOK: Record<number, string> = { 16: '1', 12: '2.', 8: '2', 6: '4.', 4: '4', 3: '8.', 2: '8', 1: '16' };

/** The meters the Notebook writes in. */
export const METERS: ReadonlyArray<Meter> = [
  [4, 4],
  [3, 4],
  [5, 4],
  [6, 8],
  [7, 4],
  [7, 8],
];

/** The plain (undotted) length of a beat, and whether it is dotted. */
export const plainLen = (len: number): number => (len === 12 || len === 6 || len === 3 ? (len / 3) * 2 : len);
export const isDotted = (len: number): boolean => len === 12 || len === 6 || len === 3;

const rest = (len: number): Beat => ({ len, notes: [], mute: false });

/**
 * Rests from `start` to `end` (sixteenths into the bar), each on a boundary of its own length, so they read the way
 * a player counts: from the "and" of 1 to the end of a bar of 4/4 is an eighth, a quarter, then a half.
 */
export function restsBetween(start: number, end: number): Beat[] {
  const out: Beat[] = [];
  let at = start;
  while (at < end) {
    const len = [16, 8, 4, 2, 1].find((l) => at % l === 0 && at + l <= end)!;
    out.push(rest(len));
    at += len;
  }
  return out;
}

/** A bar of nothing: one rest as long as the bar where a length says it, otherwise the fewest that do. */
export function emptyBar(meter: Meter): Bar {
  const out: Beat[] = [];
  let left = barLen(meter);
  while (left > 0) {
    const len = LENS.find((l) => l <= left)!;
    out.push(rest(len));
    left -= len;
  }
  return out;
}

/** Where each beat of a bar starts, in sixteenths from the bar's start. */
export const starts = (bar: Bar): number[] => {
  let at = 0;
  return bar.map((b) => {
    const s = at;
    at += b.len;
    return s;
  });
};

/**
 * Give beat i the length `len`. Shorter: rests fill the gap behind it. Longer: it takes rests after it, never notes,
 * and stops at the bar line, so it may come out shorter than asked. Returns the new bar and the length it got.
 */
export function setLen(bar: Bar, i: number, len: number): { bar: Bar; len: number } {
  const at = starts(bar);
  const cur = bar[i]!;
  if (len === cur.len) return { bar, len };
  if (len < cur.len) {
    const out = [
      ...bar.slice(0, i),
      { ...cur, len },
      ...restsBetween(at[i]! + len, at[i]! + cur.len),
      ...bar.slice(i + 1),
    ];
    return { bar: out, len };
  }
  // Longer: the room is this beat and the rests straight after it.
  let room = cur.len;
  let j = i + 1;
  while (j < bar.length && !bar[j]!.notes.length && room < len) room += bar[j++]!.len;
  const got = LENS.find((l) => l <= Math.min(len, room))!;
  const out = [...bar.slice(0, i), { ...cur, len: got }, ...restsBetween(at[i]! + got, at[i]! + room), ...bar.slice(j)];
  return { bar: out, len: got };
}

/**
 * Write into beat i at the length a new note should take. A rest longer than that is split, so the note gets the
 * chosen length and rests fill the rest of it; a beat that already holds notes keeps its length.
 */
export function fitForWriting(bar: Bar, i: number, len: number): Bar {
  const cur = bar[i]!;
  if (cur.notes.length || cur.len === len) return bar;
  return setLen(bar, i, len).bar;
}

/** One beat as a token. */
function beatToken(b: Beat): string {
  if (!b.notes.length) return `r/${TOK[b.len]}`;
  const body = [...b.notes]
    .sort((a, c) => a.s - c.s)
    .map((n) => `${STRING_LETTERS[n.s]}${n.x ? 'x' : n.f}${marksText(n)}`)
    .join('+');
  return `${b.mute ? 'm' : ''}${body}/${TOK[b.len]}`;
}

/** The bars as one line of tokens each. */
export const beatsToBars = (bars: readonly Bar[]): string[] => bars.map((b) => b.map(beatToken).join(' '));

/**
 * Tab tokens back into bars of beats. A length no single beat can have (a note held five sixteenths, say) is cut
 * into ones that can, tied. Throws on a token it can't read.
 */
export function barsToBeats(bars: readonly string[], tuning: TuningId, meter: Meter): Bar[] {
  const events = riffEvents({ bars: [...bars], tuning, meter });
  const out: Bar[] = bars.map(() => []);
  for (const e of events) {
    let left = e.len;
    let first = true;
    while (left > 0) {
      const len = LENS.find((l) => l <= left)!;
      const notes = first ? e.notes : e.notes.map((n) => ({ s: n.s, f: n.f, tie: true }));
      out[e.bar]!.push({ len, notes, mute: !!e.mute });
      left -= len;
      first = false;
    }
  }
  return out.map((b) => (b.length ? b : emptyBar(meter)));
}

/** The beats as the events the player and the tab draw from. */
export function beatsToEvents(bars: readonly Bar[], meter: Meter) {
  const bl = barLen(meter);
  return bars.flatMap((bar, b) => {
    const at = starts(bar);
    return bar.map((beat, i) => ({
      at: b * bl + at[i]!,
      len: beat.len,
      notes: beat.notes,
      bar: b,
      ...(beat.mute ? { mute: true } : {}),
    }));
  });
}

/**
 * The same beats in another meter: laid end to end and cut into the new bars. A beat across a new bar line is cut
 * in two, the second half tied; the last bar is filled with rests.
 */
export function rebar(bars: readonly Bar[], to: Meter): Bar[] {
  const bl = barLen(to);
  const out: Bar[] = [];
  let cur: Beat[] = [];
  let at = 0;
  const push = (b: Beat) => {
    let left = b.len;
    let first = true;
    while (left > 0) {
      const room = bl - at;
      const len = LENS.find((l) => l <= Math.min(left, room))!;
      cur.push({ ...b, len, notes: first ? b.notes : b.notes.map((n) => ({ s: n.s, f: n.f, tie: true })) });
      first = false;
      left -= len;
      at += len;
      if (at === bl) {
        out.push(cur);
        cur = [];
        at = 0;
      }
    }
  };
  for (const bar of bars) for (const b of bar) push(b);
  if (cur.length) out.push([...cur, ...restsBetween(at, bl)]);
  // Trailing bars of nothing but rests go, though one bar always stays.
  while (out.length > 1 && out.at(-1)!.every((b) => !b.notes.length)) out.pop();
  return out.length ? out : [emptyBar(to)];
}

/** A beat's place in words, the way it is counted: "Bar 2, beat 3 and". */
export function beatName(bar: number, at: number, meter: Meter): string {
  const unit = 16 / meter[1];
  const beat = Math.floor(at / unit) + 1;
  const sub = at % unit;
  const word = unit === 4 ? ['', ' e', ' and', ' a'][sub] : sub ? ' and' : '';
  return `Bar ${bar + 1}, beat ${beat}${word ?? ''}`;
}
