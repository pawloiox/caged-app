/**
 * Riffs as data. A bar is written as compact tab text, one token per event, so a wrong note is a one-line fix:
 *
 *   E7P/4      a power chord with its root on the low E string, 7th fret, for a quarter note
 *   E7p/8      the same without the octave (root and 5th only), an eighth
 *   mE0/16     the open low E, palm-muted, a sixteenth
 *   A5+D7/8.   any notes at once, joined by +, a dotted eighth
 *   r/8        a rest
 *   E3P        no length: the same length as the token before
 *
 * Strings are named low to high E A D G B e (lower-case e is the high string). Lengths: /1 /2 /4 /8 /16, a dot
 * adds half. Every bar must add up to the riff's meter; `checkRiff` (unit tested on every riff) says where not.
 */
import type { ToneId } from '../audio/amp';
import { TUNINGS, type TuningId } from '../theory/tuning';

export interface RiffNote {
  s: number;
  f: number;
}

export interface RiffEvent {
  /** Start, in sixteenths from the start of the riff. */
  at: number;
  /** Length, in sixteenths. */
  len: number;
  /** Empty for a rest. */
  notes: RiffNote[];
  mute?: boolean;
  /** The bar it is in (0-based). */
  bar: number;
}

export interface Riff {
  id: string;
  song: string;
  artist: string;
  album: string;
  /** The part of the song: "Main riff", "Intro". */
  part: string;
  tuning: TuningId;
  tone: ToneId;
  /** The record's tempo, in quarter notes per minute. */
  bpm: number;
  /** Beats per bar and the beat's note value. */
  meter: [number, 4 | 8];
  bars: string[];
  /** What to listen for, in a sentence. */
  note: string;
  /** Written from memory and not yet checked against the record by ear. */
  unchecked?: boolean;
}

export const STRING_LETTERS = ['E', 'A', 'D', 'G', 'B', 'e'] as const;
const LEN: Record<string, number> = { '1': 16, '2': 8, '4': 4, '8': 2, '16': 1 };

/** Sixteenths in one bar of a meter. */
export const barLen = (meter: Riff['meter']): number => (meter[0] * 16) / meter[1];

/** The notes a power chord built on (s, f) holds: root, 5th and, with the octave, the root again. */
export function powerChord(s: number, f: number, octave: boolean, tuning: TuningId = 'E'): RiffNote[] {
  if (s > 4) throw new Error('A power chord needs a string above its root');
  const open = TUNINGS[tuning].open;
  // The 5th is 7 semitones up: on the next string, at the fret that sounds it (2 up, or level in drop D).
  const fifth = open[s]! + f + 7 - open[s + 1]!;
  const out: RiffNote[] = [
    { s, f },
    { s: s + 1, f: fifth },
  ];
  if (octave && s < 4) {
    const oct = open[s]! + f + 12 - open[s + 2]!;
    out.push({ s: s + 2, f: oct });
  }
  return out;
}

const TOKEN = /^(m?)((?:[EADGBe]\d{1,2}[Pp]?)(?:\+[EADGBe]\d{1,2})*|r)(?:\/(1|2|4|8|16)(\.?))?$/;

/** Parse one bar's tokens. Throws with the offending token. */
export function parseBar(text: string, tuning: TuningId, start: number, bar: number, prevLen: number) {
  const events: RiffEvent[] = [];
  let at = start;
  let last = prevLen;
  for (const tok of text.trim().split(/\s+/).filter(Boolean)) {
    const m = TOKEN.exec(tok);
    if (!m) throw new Error(`Bar ${bar + 1}: can't read "${tok}"`);
    const [, mute, body, l, dot] = m;
    const len = l ? LEN[l]! * (dot ? 1.5 : 1) : last;
    if (!Number.isInteger(len)) throw new Error(`Bar ${bar + 1}: "${tok}" is shorter than a sixteenth`);
    last = len;
    const notes: RiffNote[] = [];
    if (body !== 'r')
      for (const part of body!.split('+')) {
        const s = STRING_LETTERS.indexOf(part[0] as 'E');
        const pc = /[Pp]$/.exec(part);
        const f = Number(part.slice(1, pc ? -1 : undefined));
        if (pc) notes.push(...powerChord(s, f, pc[0] === 'P', tuning));
        else notes.push({ s, f });
      }
    events.push({ at, len, notes, bar, ...(mute ? { mute: true } : {}) });
    at += len;
  }
  return { events, end: at, last };
}

/** Every event of a riff, in order. Throws if a bar can't be read. */
export function riffEvents(r: Pick<Riff, 'bars' | 'tuning' | 'meter'>): RiffEvent[] {
  const out: RiffEvent[] = [];
  const bl = barLen(r.meter);
  let last = 4;
  r.bars.forEach((b, i) => {
    const p = parseBar(b, r.tuning, i * bl, i, last);
    last = p.last;
    out.push(...p.events);
  });
  return out;
}

/** What is wrong with a riff, or [] if nothing: bars that don't fill the meter, frets off the neck, two notes on one string. */
export function checkRiff(r: Pick<Riff, 'bars' | 'tuning' | 'meter'>): string[] {
  const problems: string[] = [];
  const bl = barLen(r.meter);
  let last = 4;
  r.bars.forEach((b, i) => {
    try {
      const p = parseBar(b, r.tuning, 0, i, last);
      last = p.last;
      if (p.end !== bl) problems.push(`Bar ${i + 1} has ${p.end} sixteenths, not ${bl}`);
      for (const e of p.events) {
        for (const n of e.notes) if (n.f < 0 || n.f > 24) problems.push(`Bar ${i + 1}: fret ${n.f} is off the neck`);
        if (new Set(e.notes.map((n) => n.s)).size !== e.notes.length)
          problems.push(`Bar ${i + 1}: two notes on one string at once`);
      }
    } catch (err) {
      problems.push((err as Error).message);
    }
  });
  return problems;
}

/** The sounding MIDI note of a riff note in its tuning, or in E standard when an E♭ song is played on a guitar in E. */
export const riffMidi = (n: RiffNote, tuning: TuningId): number => TUNINGS[tuning].open[n.s]! + n.f;

/** The lowest and highest fret a riff uses, for the neck's window. */
export function fretSpan(events: readonly RiffEvent[]): [number, number] {
  const fs = events.flatMap((e) => e.notes.map((n) => n.f));
  return fs.length ? [Math.min(...fs), Math.max(...fs)] : [0, 5];
}

/** A riff's events back as one tab line per string (high e on top), for showing and for copying out. */
export function asciiTab(events: readonly RiffEvent[], bars: number, bl: number): string[] {
  const rows = STRING_LETTERS.map(() => [] as string[]);
  for (let b = 0; b < bars; b++) {
    const cols: string[][] = STRING_LETTERS.map(() => Array.from({ length: bl }, () => '-'));
    for (const e of events.filter((x) => x.bar === b)) for (const n of e.notes) cols[n.s]![e.at - b * bl] = String(n.f);
    cols.forEach((c, s) => rows[s]!.push(c.map((x) => x.padEnd(2, '-')).join('')));
  }
  return rows.map((r, s) => `${STRING_LETTERS[s]}|${r.join('|')}|`).reverse();
}
