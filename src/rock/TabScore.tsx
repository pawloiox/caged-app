import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { tabNames, type TuningId } from '../theory/tuning';
import { isDotted, plainLen, type Meter } from './beats';
import { chordName } from './describe';
import type { RiffEvent, RiffNote } from './riff';
import {
  beamGroups,
  layoutScore,
  GUTTER,
  STAFF_H,
  STEM,
  SY,
  SYSTEM_H,
  stringY,
  type BeatPos,
  type System,
} from './score';

const BEND = ['', '½', 'full', '1½'];

/** How wide a note's fret is drawn, for the gap left in its string's line. */
const noteW = (n: RiffNote): number => (n.x ? 8 : String(n.f).length * 7) + (n.tie ? 8 : 0);
const noteText = (n: RiffNote): string => (n.tie ? `(${n.x ? 'X' : n.f})` : n.x ? 'X' : String(n.f));

/** The next event after event i with a note on string s, for arcs, slides and ties. */
function nextIndex(events: readonly RiffEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  const last = new Map<number, number>();
  events.forEach((e, i) => {
    for (const n of e.notes) {
      const p = last.get(n.s);
      if (p != null) out.set(`${p}:${n.s}`, i);
      last.set(n.s, i);
    }
  });
  return out;
}

/** A rest's sign, drawn in the middle of the staff. */
function restSign(x: number, len: number, key: string): ReactNode {
  const pl = plainLen(len);
  const y = SY.staff + 30;
  const dot = isDotted(len) ? <circle cx={x + 8} cy={y - 2} r={1.6} className="ts-ink" /> : null;
  let sign: ReactNode;
  if (pl >= 16) sign = <rect x={x - 5} y={SY.staff + 24} width={10} height={5} className="ts-ink" />;
  else if (pl === 8) sign = <rect x={x - 5} y={SY.staff + 31} width={10} height={5} className="ts-ink" />;
  else if (pl === 4)
    sign = (
      <path
        d={`M${x - 1} ${y - 11} L${x + 3} ${y - 6} L${x - 2} ${y - 1} L${x + 3} ${y + 4} Q${x - 4} ${y + 2} ${x + 1} ${y + 10}`}
        className="ts-stroke"
        strokeWidth={2}
      />
    );
  else {
    const hooks = pl === 2 ? [y - 4] : [y - 8, y - 2];
    sign = (
      <>
        {hooks.map((hy, k) => (
          <g key={k}>
            <circle cx={x - 3 - k} cy={hy} r={2.1} className="ts-ink" />
            <path d={`M${x - 3 - k} ${hy + 1} Q${x} ${hy + 1.5} ${x + 3 - k} ${hy - 1}`} className="ts-stroke" />
          </g>
        ))}
        <path d={`M${x + 3} ${hooks[0]! - 1} L${x - 2} ${y + 9}`} className="ts-stroke" strokeWidth={1.3} />
      </>
    );
  }
  return (
    <g key={key}>
      {sign}
      {dot}
    </g>
  );
}

/** Stems, flags, beams and dots under the staff: the rhythm, so the tab says how long each note is. */
function rhythm(sys: System, meter: Meter): ReactNode[] {
  const out: ReactNode[] = [];
  for (const bar of sys.bars) {
    for (const b of bar.beats) {
      if (!b.ev.notes.length) continue;
      const pl = plainLen(b.ev.len);
      if (pl >= 16) continue;
      const top = pl === 8 ? STEM.top + 11 : STEM.top;
      out.push(<line key={`st${b.i}`} x1={b.x} x2={b.x} y1={top} y2={STEM.bottom} className="ts-stroke" />);
      if (isDotted(b.ev.len))
        out.push(<circle key={`dt${b.i}`} cx={b.x + 5} cy={STEM.bottom - 1.5} r={1.6} className="ts-ink" />);
    }
    for (const g of beamGroups(bar.beats, meter)) {
      if (g.length === 1) {
        const b = g[0]!;
        const flags = plainLen(b.ev.len) === 1 ? 2 : 1;
        for (let k = 0; k < flags; k++)
          out.push(
            <path
              key={`fl${b.i}:${k}`}
              d={`M${b.x} ${STEM.bottom - k * 5} q1 -4 7 -7`}
              className="ts-stroke"
              strokeWidth={1.5}
            />,
          );
        continue;
      }
      const first = g[0]!;
      const last = g.at(-1)!;
      out.push(
        <rect
          key={`bm${first.i}`}
          x={first.x}
          y={STEM.bottom - 3}
          width={last.x - first.x}
          height={3}
          className="ts-ink"
        />,
      );
      g.forEach((b, k) => {
        if (plainLen(b.ev.len) !== 1) return;
        const next = g[k + 1];
        const prev = g[k - 1];
        if (next && plainLen(next.ev.len) === 1)
          out.push(
            <rect key={`b2${b.i}`} x={b.x} y={STEM.bottom - 8} width={next.x - b.x} height={3} className="ts-ink" />,
          );
        else if (!(prev && plainLen(prev.ev.len) === 1)) {
          // A lone sixteenth in a beamed group: a stub toward its neighbour.
          const x0 = prev ? b.x - 7 : b.x;
          out.push(<rect key={`b2${b.i}`} x={x0} y={STEM.bottom - 8} width={7} height={3} className="ts-ink" />);
        }
      });
    }
  }
  return out;
}

/** A vibrato's wave from x0 to x1. */
function wave(x0: number, x1: number, y: number): string {
  let d = `M${x0} ${y}`;
  for (let x = x0; x + 6 <= x1; x += 6) d += ' q1.5 -2.6 3 0 q1.5 2.6 3 0';
  return d;
}

export interface TabCursor {
  /** The selected beat (an index into the events) and string. */
  i: number;
  s: number;
}

/**
 * Tab as it is engraved: six string lines with the frets on them, bar lines and numbers, the time signature, the
 * rhythm under the staff (stems, beams, flags, dots and rests), and the marks a riff is played with: palm muting,
 * hammer-ons and pull-offs, slides, bends, vibrato, ties and dead notes, with chord names over it. Bars wrap onto
 * new lines as the page narrows. Drawn for the eye only (aria-hidden): whoever uses it says the riff in words.
 *
 * `pos` lights the beat playing, `cursor` marks the beat and string being written, and `onPick` reports a click.
 */
export function TabScore({
  events,
  bars,
  meter,
  tuning,
  bpm,
  pos = null,
  cursor = null,
  onPick,
}: {
  events: readonly RiffEvent[];
  bars: number;
  meter: Meter;
  tuning: TuningId;
  bpm?: number;
  /** The sixteenth playing now, or null. */
  pos?: number | null;
  cursor?: TabCursor | null;
  onPick?: (i: number, s: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.clientWidth) || 720);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lay = useMemo(() => layoutScore(events, bars, meter, width), [events, bars, meter, width]);
  const next = useMemo(() => nextIndex(events), [events]);
  const names = tabNames(tuning);
  const playing = pos == null ? -1 : events.findIndex((e) => e.at <= pos && pos < e.at + e.len);

  // Keep the line being played (or written) on screen: it scrolls only when that line would be out of sight.
  const follow = playing >= 0 ? playing : cursor ? cursor.i : -1;
  const followSys = follow >= 0 ? (lay.where[follow]?.sys ?? -1) : -1;
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (followSys < 0) return;
    const g = svgRef.current?.querySelector(`[data-sys="${followSys}"]`);
    if (!g) return;
    const r = g.getBoundingClientRect();
    if (r.top >= 70 && r.bottom <= window.innerHeight - 70) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    g.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [followSys]);

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (!onPick) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const sys = lay.systems[Math.min(lay.systems.length - 1, Math.max(0, Math.floor(y / SYSTEM_H)))];
    if (!sys) return;
    const beats = sys.bars.flatMap((b) => b.beats);
    let best: BeatPos | null = null;
    for (const b of beats) if (!best || Math.abs(b.x - x) < Math.abs(best.x - x)) best = b;
    if (!best) return;
    const yIn = y - sys.y;
    const s = Math.max(0, Math.min(5, Math.round(5 - (yIn - SY.staff) / SY.line)));
    e.preventDefault();
    onPick(best.i, s);
  };

  const drawSystem = (sys: System, k: number) => {
    const right = sys.x + sys.w;
    const beats = sys.bars.flatMap((b) => b.beats);
    const isLast = k === lay.systems.length - 1;
    // Each string's line, broken where a fret is written on it (and around the time signature).
    const gaps: Array<Array<[number, number]>> = [[], [], [], [], [], []];
    for (const b of beats)
      for (const n of b.ev.notes) gaps[n.s]!.push([b.x - noteW(n) / 2 - 2, b.x + noteW(n) / 2 + 2]);
    const meterX = sys.bars[0]?.meter ? sys.bars[0].x + 18 : null;
    if (meterX != null) for (const g of gaps) g.push([meterX - 9, meterX + 9]);
    const lines = gaps.map((g, s) => {
      const y = stringY(s);
      let d = '';
      let x = sys.x;
      for (const [a, b] of [...g].sort((p, q) => p[0] - q[0])) {
        if (a > x) d += `M${x} ${y}H${a}`;
        x = Math.max(x, b);
      }
      if (x < right) d += `M${x} ${y}H${right}`;
      return <path key={`l${s}`} d={d} className="ts-line" />;
    });

    const marks: ReactNode[] = [];
    const notes: ReactNode[] = [];
    let lastChord = '';
    for (const b of beats) {
      const e = b.ev;
      if (!e.notes.length) {
        marks.push(restSign(b.x, e.len, `r${b.i}`));
        continue;
      }
      const sounding = e.notes.filter((n) => !n.x);
      if (sounding.length > 1 && !sounding.every((n) => n.tie)) {
        const name = chordName(sounding, tuning);
        if (name !== lastChord)
          marks.push(
            <text key={`c${b.i}`} x={b.x - 6} y={SY.chord} className="ts-chord">
              {name}
            </text>,
          );
        lastChord = name;
      }
      for (const n of e.notes) {
        const y = stringY(n.s);
        notes.push(
          <text key={`n${b.i}:${n.s}`} x={b.x} y={y + 4} className="ts-num">
            {noteText(n)}
          </text>,
        );
        const j = next.get(`${b.i}:${n.s}`);
        const to = j != null && lay.where[j]?.sys === k ? lay.where[j]!.x : null;
        const target = j != null ? events[j]!.notes.find((m) => m.s === n.s) : undefined;
        const w = noteW(n) / 2;
        // A legato slide also gets the arc, as Guitar Pro prints it: the note slid to isn't picked.
        if ((n.h || (n.sl && !n.shift)) && target) {
          const x1 = to ?? right + 4;
          marks.push(
            <path
              key={`h${b.i}:${n.s}`}
              d={`M${b.x + 1} ${y - 7} Q${(b.x + x1) / 2} ${y - 14} ${x1 - 1} ${y - 7}`}
              className="ts-stroke"
            />,
          );
        }
        if (n.sl) {
          const x1 = to != null ? to - noteW(target!) / 2 - 2 : b.x + w + 12;
          const up = !target || target.f >= n.f;
          marks.push(
            <line
              key={`s${b.i}:${n.s}`}
              x1={b.x + w + 2}
              x2={x1}
              y1={y + (up ? 3 : -3)}
              y2={y + (up ? -3 : 3)}
              className="ts-stroke"
            />,
          );
        }
        if (n.tie) {
          // The tie arcs under the line from the note it holds over (or from the start of the line).
          const p = [...next.entries()].find(([key, v]) => v === b.i && key.endsWith(`:${n.s}`));
          const pi = p ? Number(p[0].split(':')[0]) : null;
          const x0 = pi != null && lay.where[pi]?.sys === k ? lay.where[pi]!.x + 5 : sys.x + 2;
          marks.push(
            <path
              key={`t${b.i}:${n.s}`}
              d={`M${x0} ${y + 6} Q${(x0 + b.x - w) / 2} ${y + 12} ${b.x - w - 1} ${y + 6}`}
              className="ts-stroke"
            />,
          );
        }
        if (n.bend) {
          const tip = SY.chord + 5;
          const x1 = b.x + w + 9;
          marks.push(
            <g key={`b${b.i}:${n.s}`}>
              <path d={`M${b.x + w + 1} ${y - 1} Q${x1} ${y - 1} ${x1} ${tip + 5}`} className="ts-stroke" />
              <path d={`M${x1} ${tip} l-3 6 h6 z`} className="ts-ink" />
              <text x={x1} y={SY.chord - 2} className="ts-small" textAnchor="middle">
                {BEND[n.bend]}
              </text>
            </g>,
          );
        }
      }
      if (e.notes.some((n) => n.vib))
        marks.push(
          <path key={`v${b.i}`} d={wave(b.x - 4, b.x + Math.max(14, b.w * 0.8), SY.vib)} className="ts-stroke" />,
        );
    }

    // Palm muting: "P.M." over the first of a run of muted beats, a dashed line on to the last.
    for (let a = 0; a < beats.length; a++) {
      if (!beats[a]!.ev.mute) continue;
      let z = a;
      while (z + 1 < beats.length && beats[z + 1]!.ev.mute) z++;
      const x0 = beats[a]!.x - 6;
      const x1 = beats[z]!.x + 6;
      marks.push(
        <text key={`pm${a}`} x={x0} y={SY.pm} className="ts-small">
          P.M.
        </text>,
      );
      if (x1 > x0 + 26)
        marks.push(<path key={`pmd${a}`} d={`M${x0 + 22} ${SY.pm - 3}H${x1}v4`} className="ts-stroke ts-dash" />);
      a = z;
    }

    // Bar lines, bar numbers, the time signature and, at the very end, the closing double bar.
    const rules: ReactNode[] = [
      <line key="open" x1={sys.x} x2={sys.x} y1={SY.staff} y2={SY.staff + STAFF_H} className="ts-bar" />,
    ];
    for (const bar of sys.bars) {
      const end = bar.x + bar.w;
      const final = isLast && bar === sys.bars.at(-1);
      if (final)
        rules.push(
          <g key={`e${bar.bar}`}>
            <line x1={end - 5} x2={end - 5} y1={SY.staff} y2={SY.staff + STAFF_H} className="ts-bar" />
            <rect x={end - 3} y={SY.staff} width={3} height={STAFF_H} className="ts-ink" />
          </g>,
        );
      else
        rules.push(
          <line key={`e${bar.bar}`} x1={end} x2={end} y1={SY.staff} y2={SY.staff + STAFF_H} className="ts-bar" />,
        );
      rules.push(
        <text key={`no${bar.bar}`} x={bar.x + 2} y={SY.num} className="ts-barno">
          {bar.bar + 1}
        </text>,
      );
      if (bar.meter)
        rules.push(
          <g key="meter" className="ts-meter">
            <text x={bar.x + 18} y={SY.staff + 27} textAnchor="middle">
              {meter[0]}
            </text>
            <text x={bar.x + 18} y={SY.staff + 57} textAnchor="middle">
              {meter[1]}
            </text>
          </g>,
        );
    }
    if (k === 0 && bpm)
      rules.push(
        <text key="bpm" x={sys.x + 16} y={SY.num} className="ts-small">
          ♩ = {bpm}
        </text>,
      );

    const over: ReactNode[] = [];
    if (playing >= 0 && lay.where[playing]?.sys === k) {
      const x = lay.where[playing]!.x;
      over.push(
        <rect key="play" x={x - 12} y={SY.staff - 8} width={24} height={STAFF_H + 16} rx={12} className="ts-playing" />,
      );
    }
    if (cursor && lay.where[cursor.i]?.sys === k) {
      const x = lay.where[cursor.i]!.x;
      over.push(
        <rect key="cur" x={x - 13} y={SY.staff - 9} width={26} height={STAFF_H + 18} rx={13} className="ts-cursor" />,
        <rect key="caret" x={x - 10} y={stringY(cursor.s) - 7.5} width={20} height={15} rx={4} className="ts-caret" />,
      );
    }

    return (
      <g key={k} data-sys={k} transform={`translate(0 ${sys.y})`}>
        {names.map((nm, s) => (
          <text key={`sn${s}`} x={GUTTER / 2 - 1} y={stringY(s) + 3.5} className="ts-name" textAnchor="middle">
            {nm}
          </text>
        ))}
        {lines}
        {rules}
        {marks}
        {notes}
        {rhythm(sys, meter)}
        {over}
      </g>
    );
  };

  return (
    <div className={`score${onPick ? ' editable' : ''}`} ref={wrap} aria-hidden="true">
      <svg
        ref={svgRef}
        width={lay.width}
        height={lay.height}
        viewBox={`0 0 ${lay.width} ${lay.height}`}
        onPointerDown={onPick ? pick : undefined}
      >
        {lay.systems.map(drawSystem)}
      </svg>
    </div>
  );
}
