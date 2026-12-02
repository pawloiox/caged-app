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
 * A note can carry marks after its fret, in any order, and they apply to every note of a power chord:
 *
 *   G5h        hammer-on or pull-off to the next note on the string (an arc over the two)
 *   G5s        legato slide to the next note on the string, not picked there (a slanted line under an arc)
 *   G5S        shift slide: slide to the next note and pick it as you get there (a slanted line)
 *   G7b2       bend up 2 half steps, a whole step ("full"); b1 is "½", b3 "1½"
 *   G7~        vibrato
 *   G7t        tied: held over from the note before on the string, not picked again
 *   Ax         a dead note: muted with the fretting hand, a click with no pitch
 *
 * Strings are named low to high E A D G B e (lower-case e is the high string). Lengths: /1 /2 /4 /8 /16, a dot
 * adds half. Every bar must add up to the riff's meter; `checkRiff` (unit tested on every riff) says where not.
 */
import type { ToneId } from '../audio/amp';
import { TUNINGS, type TuningId } from '../theory/tuning';

export interface RiffNote {
  s: number;
  /** The fret; 0 for a dead note. */
  f: number;
  /** A dead note (x). */
  x?: boolean;
  /** Hammer-on or pull-off to the next note on this string. */
  h?: boolean;
  /** Slide to the next note on this string: legato, the next not picked, unless `shift`. */
  sl?: boolean;
  /** A shift slide: the note slid to is picked as the finger reaches it. */
  shift?: boolean;
  /** Bend up this many half steps (1–3). */
  bend?: number;
  vib?: boolean;
  /** Tied from the note before on this string: held, not picked. */
  tie?: boolean;
}

/** The marks a note can carry, as they are written after its fret. */
export type NoteMarks = Omit<RiffNote, 's' | 'f'>;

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

const PART = '[EADGBe](?:\\d{1,2}|x)[Pp]?(?:[hsSt~]|b[123])*';
const TOKEN = new RegExp(`^(m?)(${PART}(?:\\+${PART})*|r)(?:\\/(1|2|4|8|16)(\\.?))?$`);
const PART_RE = /^([EADGBe])(\d{1,2}|x)([Pp]?)((?:[hsSt~]|b[123])*)$/;

/** The marks written after a fret ("h", "b2~"), read. */
function readMarks(text: string): NoteMarks {
  const m: NoteMarks = {};
  if (text.includes('h')) m.h = true;
  if (text.includes('s')) m.sl = true;
  if (text.includes('S')) m.sl = m.shift = true;
  if (text.includes('~')) m.vib = true;
  if (text.includes('t')) m.tie = true;
  const b = /b([123])/.exec(text);
  if (b) m.bend = Number(b[1]);
  return m;
}

/** A note's marks as written after its fret, in a fixed order. */
export const marksText = (n: NoteMarks): string =>
  `${n.bend ? 'b' + n.bend : ''}${n.vib ? '~' : ''}${n.h ? 'h' : ''}${n.sl ? (n.shift ? 'S' : 's') : ''}${n.tie ? 't' : ''}`;

/** One note as a token part: "G5h", "Ax". */
export const noteToken = (n: RiffNote): string => `${STRING_LETTERS[n.s]}${n.x ? 'x' : n.f}${marksText(n)}`;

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
        const [, letter, fret, pc, marks] = PART_RE.exec(part)!;
        const s = STRING_LETTERS.indexOf(letter as 'E');
        const mk = readMarks(marks!);
        if (fret === 'x') {
          if (pc) throw new Error(`Bar ${bar + 1}: "${tok}" is a dead power chord; write each x`);
          if (marks)
            throw new Error(`Bar ${bar + 1}: "${tok}" marks a dead note, which has no pitch to bend, slide or tie`);
          notes.push({ s, f: 0, x: true });
        } else if (pc) notes.push(...powerChord(s, Number(fret), pc === 'P', tuning).map((n) => ({ ...n, ...mk })));
        else notes.push({ s, f: Number(fret), ...mk });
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
  // Every column as wide as the widest note in it, plus a dash.
  const width = Math.max(2, ...events.flatMap((e) => e.notes.map((n) => asciiNote(n).length + 1)));
  const rows = STRING_LETTERS.map(() => [] as string[]);
  for (let b = 0; b < bars; b++) {
    const cols: string[][] = STRING_LETTERS.map(() => Array.from({ length: bl }, () => '-'));
    for (const e of events.filter((x) => x.bar === b))
      for (const n of e.notes) cols[n.s]![e.at - b * bl] = asciiNote(n);
    cols.forEach((c, s) => rows[s]!.push(c.map((x) => x.padEnd(width, '-')).join('')));
  }
  return rows.map((r, s) => `${STRING_LETTERS[s]}|${r.join('|')}|`).reverse();
}

/** A note as plain-text tab writes it: 5h, 7b, 7~, x, (7) for a tie, 5/ for a slide. */
function asciiNote(n: RiffNote): string {
  const f = n.x ? 'x' : String(n.f);
  return `${n.tie ? `(${f})` : f}${n.bend ? 'b' : ''}${n.vib ? '~' : ''}${n.h ? 'h' : ''}${n.sl ? '/' : ''}`;
}
