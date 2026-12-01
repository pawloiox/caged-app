/**
 * Laying out tab the way engraved tab is printed (Guitar Pro, Songsterr): bars flow along lines across the page and
 * wrap to the next, each beat gets room by its length (a sixteenth less than a quarter, a quarter less than a half),
 * and every line but a short last one is stretched to the full width. Pure numbers, so it is unit tested; the SVG
 * that draws it is TabScore.tsx.
 */
import type { RiffEvent } from './riff';
import { barLen } from './riff';
import type { Meter } from './beats';

/** Vertical measures, in px, from the top of a line of tab ("system"). */
export const SY = {
  /** Gap between strings. */
  line: 12,
  /** Bar number and tempo baseline. */
  num: 11,
  /** Chord names and bend amounts. */
  chord: 24,
  /** Vibrato's wave, centred. */
  vib: 35,
  /** "P.M." baseline. */
  pm: 46,
  /** Top string's line. */
  staff: 54,
} as const;
export const STAFF_H = SY.line * 5;
/** Rhythm stems hang under the staff, from here to there. */
export const STEM = { top: SY.staff + STAFF_H + 8, bottom: SY.staff + STAFF_H + 30 } as const;
export const SYSTEM_H = STEM.bottom + 26;
/** Left gutter for the string names. */
export const GUTTER = 18;
const PAD_L = 14;
const PAD_R = 8;
const METER_W = 22;

/** The room a beat takes before stretching: 20 px for a sixteenth, 10 more each time the length doubles. */
export const room = (len: number): number => 20 + 10 * Math.log2(len);

export interface BeatPos {
  /** Index into the events. */
  i: number;
  ev: RiffEvent;
  /** Where its notes are centred, and the width of its cell. */
  x: number;
  w: number;
}
export interface BarPos {
  bar: number;
  x: number;
  w: number;
  /** Shows the time signature (the first bar). */
  meter: boolean;
  beats: BeatPos[];
}
export interface System {
  y: number;
  x: number;
  w: number;
  bars: BarPos[];
}
export interface ScoreLayout {
  systems: System[];
  width: number;
  height: number;
  /** For each event, its line and its x. */
  where: Array<{ sys: number; x: number }>;
}

/** The y of string s (0 = low E) from the top of a line: the high e on top. */
export const stringY = (s: number): number => SY.staff + (5 - s) * SY.line;

/** Lay out `bars` bars of events in a box `width` wide. */
export function layoutScore(events: readonly RiffEvent[], bars: number, meter: Meter, width: number): ScoreLayout {
  const bl = barLen(meter);
  const byBar: Array<Array<{ i: number; ev: RiffEvent }>> = Array.from({ length: bars }, () => []);
  events.forEach((ev, i) => {
    const b = Math.floor(ev.at / bl);
    if (b < bars) byBar[b]!.push({ i, ev });
  });
  const natural = byBar.map((bs, b) => ({
    fixed: PAD_L + PAD_R + (b === 0 ? METER_W : 0),
    flex: bs.reduce((n, x) => n + room(x.ev.len), 0) || room(bl),
  }));
  // A px spare at the right, for the half of the last bar line that would stick out.
  const avail = Math.max(120, width - GUTTER - 1);

  // Fill lines greedily: a bar goes on the line if it fits, and a line always takes at least one bar.
  const lines: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  natural.forEach((n, b) => {
    const w = n.fixed + n.flex;
    if (cur.length && used + w > avail) {
      lines.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(b);
    used += w;
  });
  if (cur.length) lines.push(cur);

  const where: ScoreLayout['where'] = events.map(() => ({ sys: 0, x: 0 }));
  let widest = width;
  const systems = lines.map((line, k) => {
    const fixed = line.reduce((n, b) => n + natural[b]!.fixed, 0);
    const flex = line.reduce((n, b) => n + natural[b]!.flex, 0);
    const fit = (avail - fixed) / flex;
    const last = k === lines.length - 1;
    // Full lines stretch to the edge; a short last line stretches a little; one bar too wide squeezes a little.
    const scale = fit < 1 ? Math.max(0.8, fit) : last ? Math.min(fit, 1.5) : fit;
    let x = GUTTER;
    const out: BarPos[] = line.map((b) => {
      const n = natural[b]!;
      const meterW = b === 0 ? METER_W : 0;
      let bx = x + PAD_L + meterW;
      const beats = byBar[b]!.map(({ i, ev }) => {
        const w = room(ev.len) * scale;
        const pos = { i, ev, x: bx + 10 * Math.min(1, scale), w };
        where[i] = { sys: k, x: pos.x };
        bx += w;
        return pos;
      });
      const w = n.fixed + n.flex * scale;
      const bar = { bar: b, x, w, meter: b === 0, beats };
      x += w;
      return bar;
    });
    widest = Math.max(widest, Math.ceil(x + 1));
    return { y: k * SYSTEM_H, x: GUTTER, w: x - GUTTER, bars: out };
  });
  return { systems, width: widest, height: systems.length * SYSTEM_H, where };
}

/** Beams: runs of eighths and shorter inside one beat (a dotted quarter in 6/8, 7/8 and the like), rests breaking them. */
export function beamGroups(beats: readonly BeatPos[], meter: Meter): BeatPos[][] {
  const unit = meter[1] === 8 && meter[0] % 3 === 0 ? 6 : meter[1] === 8 ? 2 : 4;
  const bl = barLen(meter);
  const groups: BeatPos[][] = [];
  let cur: BeatPos[] = [];
  let win = -1;
  const flush = () => {
    if (cur.length) groups.push(cur);
    cur = [];
  };
  for (const b of beats) {
    const at = b.ev.at % bl;
    const w = Math.floor(at / unit);
    const beamable = b.ev.notes.length > 0 && b.ev.len < 4 && Math.floor((at + b.ev.len - 1) / unit) === w;
    if (!beamable || w !== win) flush();
    if (beamable) {
      cur.push(b);
      win = w;
    } else win = -1;
  }
  flush();
  return groups;
}
