import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AMP, type ToneId } from '../audio/amp';
import { engine } from '../audio/engine';
import { usePlayer } from '../audio/transport';
import { NEUTRAL, NEUTRAL_ROOT } from '../fretboard/build';
import { Fretboard, type DotSpec } from '../fretboard/Fretboard';
import { announce, deleteNotebookRiff, saveNotebookRiff, toast, useProgress } from '../store/app';
import type { NotebookRiff } from '../store/types';
import { TUNINGS, tabNames, type TuningId } from '../theory/tuning';
import { Check, PageHead, Seg } from '../ui/controls';
import {
  METERS,
  barsToBeats,
  beatName,
  beatsToBars,
  beatsToEvents,
  emptyBar,
  fitForWriting,
  isDotted,
  plainLen,
  rebar,
  setLen,
  starts,
  type Bar,
  type Beat,
  type Meter,
} from './beats';
import { chordName, lenName, noteName, noteWords } from './describe';
import { playEvent, playRiff, stopRiff, type Playhead } from './play';
import { asciiTab, barLen, checkRiff, powerChord, type NoteMarks, type RiffNote } from './riff';
import { ROCK_STEPS } from './steps';
import { TabScore } from './TabScore';

const PLAY_ID = 'notebook';
const TONES: ToneId[] = ['clean', 'crunch', 'lead', 'high', 'brown'];
const TUNING_IDS: TuningId[] = ['E', 'Eb', 'dropD'];
const MAX_BARS = 16;
const PLAIN = [16, 8, 4, 2, 1] as const;
const LEN_LABEL: Record<number, string> = {
  16: 'Whole note',
  8: 'Half note',
  4: 'Quarter note',
  2: 'Eighth note',
  1: 'Sixteenth note',
};
const BEND_WORD = ['', '½', 'full', '1½'];
/** A slide's kind, on its button: the next note slurred, or picked as the finger gets there. */
const slideWord = (n: RiffNote): string => (n.shift ? 'picked' : 'legato');

interface Draft {
  id: string;
  name: string;
  step: number | null;
  tuning: TuningId;
  tone: ToneId;
  bpm: number;
  meter: Meter;
  bars: Bar[];
  created: number;
}

interface Cur {
  bar: number;
  beat: number;
  /** The string being written on, 0 = low E. */
  s: number;
}

const newId = () => `nb-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function blank(step: number | null, count: number): Draft {
  return {
    id: newId(),
    name: `Riff ${count + 1}`,
    step,
    tuning: 'E',
    tone: step ? (ROCK_STEPS[step - 1]?.riffs[0]?.tone ?? 'crunch') : 'crunch',
    bpm: 100,
    meter: [4, 4],
    bars: [emptyBar([4, 4]), emptyBar([4, 4])],
    created: Date.now(),
  };
}

function fromSaved(r: NotebookRiff): Draft {
  const meter = r.meter ?? [4, 4];
  try {
    return { ...r, meter, bars: barsToBeats(r.bars, r.tuning, meter) };
  } catch {
    return { ...r, meter, bars: [emptyBar(meter)] };
  }
}

const sameNotes = (a: readonly RiffNote[], b: readonly RiffNote[]) =>
  a.length === b.length && a.every((n) => b.some((m) => m.s === n.s && m.f === n.f && !m.x));

/** The next length down or up the plain lengths, keeping a dot where the new length can have one. */
function stepLen(len: number, dir: 1 | -1): number {
  const p = plainLen(len);
  const k = PLAIN.indexOf(p as 16);
  const np = PLAIN[Math.max(0, Math.min(PLAIN.length - 1, k - dir))]!;
  return isDotted(len) && np >= 2 && np <= 8 ? np * 1.5 : np;
}

/** A note value drawn small, for the length buttons: a head, hollow for whole and half, a stem and its flags. */
function NoteIcon({ len }: { len: number }) {
  const hollow = len >= 8;
  const flags = len === 2 ? 1 : len === 1 ? 2 : 0;
  return (
    <svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true" className="nb-note-icon">
      <ellipse
        cx="6.5"
        cy="17"
        rx="4.4"
        ry="3.1"
        transform="rotate(-22 6.5 17)"
        fill={hollow ? 'none' : 'currentColor'}
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {len < 16 ? <line x1="10.4" x2="10.4" y1="16" y2="2" stroke="currentColor" strokeWidth="1.4" /> : null}
      {Array.from({ length: flags }, (_, k) => (
        <path key={k} d={`M10.4 ${2 + k * 4.5} q4.5 2.5 3.6 7.5`} fill="none" stroke="currentColor" strokeWidth="1.5" />
      ))}
    </svg>
  );
}

/** One button of the writing toolbar: its shortcut in its name and tooltip, pressed when it is what the beat has. */
function Tool({
  label,
  keys,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  keys: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="nb-tool"
      aria-label={label}
      aria-keyshortcuts={keys}
      title={`${label} (${keys.replace('Control+', 'Ctrl+')})`}
      aria-pressed={pressed}
      disabled={disabled}
      // Keep the focus on the tab, so the keys go on working after a click.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The Notebook: write riffs of your own as engraved tab, the way Guitar Pro and Songsterr write it. A cursor walks
 * the beats; type frets onto strings or tap them on the neck, set each beat's length, and mark palm mutes, dead
 * notes, hammer-ons and pull-offs, slides (legato, or picked on arrival), bends, vibrato and ties. Hear it back through the amp, and keep it on
 * this device. The same tokens the course's riffs are written in can be typed instead.
 */
export default function Notebook() {
  const [params, setParams] = useSearchParams();
  const saved = useProgress((p) => p.rock.notebook);
  const [draft, setDraft] = useState<Draft>(() => {
    const open = saved.find((r) => r.id === params.get('open'));
    if (open) return fromSaved(open);
    const step = Number(params.get('step'));
    return blank(step >= 1 && step <= 7 ? step : null, saved.length);
  });
  const [cur, setCur] = useState<Cur>({ bar: 0, beat: 0, s: 0 });
  const [hist, setHist] = useState<{ past: Bar[][]; future: Bar[][] }>({ past: [], future: [] });
  /** The length a note written into a rest takes. */
  const [dur, setDur] = useState(2);
  const [pc, setPc] = useState(true);
  const [octave, setOctave] = useState(false);
  const [stay, setStay] = useState(false);
  const [loopBar, setLoopBar] = useState(false);
  const [hint, setHint] = useState('');
  const [anchor, setAnchor] = useState<Playhead | null>(null);
  const playing = usePlayer((p) => p.id === PLAY_ID);
  const [typed, setTyped] = useState<string | null>(null);
  const [typedErr, setTypedErr] = useState<string[]>([]);
  const lastDigit = useRef<{ t: number; key: string; f: number } | null>(null);
  const clip = useRef<Bar | null>(null);
  const scoreRef = useRef<HTMLDivElement>(null);

  const bars = useMemo(() => beatsToBars(draft.bars), [draft.bars]);
  const events = useMemo(() => beatsToEvents(draft.bars, draft.meter), [draft.bars, draft.meter]);
  const bl = barLen(draft.meter);
  const isSaved = saved.some((r) => r.id === draft.id);
  const stored = saved.find((r) => r.id === draft.id);
  const dirty =
    !stored ||
    stored.name !== draft.name ||
    stored.step !== draft.step ||
    stored.tuning !== draft.tuning ||
    stored.tone !== draft.tone ||
    stored.bpm !== draft.bpm ||
    (stored.meter ?? [4, 4]).join('/') !== draft.meter.join('/') ||
    stored.bars.join('|') !== bars.join('|');

  // A link from a step's "Write one" (?step=) or the list (?open=) loads that riff in place.
  const qOpen = params.get('open');
  const qNew = params.get('new');
  useEffect(() => {
    if (qOpen && qOpen !== draft.id) {
      const r = useProgress.getState().rock.notebook.find((x) => x.id === qOpen);
      if (r) load(fromSaved(r));
    } else if (qNew) {
      const step = Number(params.get('step'));
      load(blank(step >= 1 && step <= 7 ? step : null, useProgress.getState().rock.notebook.length));
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qOpen, qNew]);

  useEffect(() => {
    engine.setTone(draft.tone);
  }, [draft.tone]);
  useEffect(
    () => () => {
      stopRiff(PLAY_ID);
      engine.setTone('clean');
    },
    [],
  );

  function load(d: Draft) {
    stopRiff(PLAY_ID);
    setDraft(d);
    setCur({ bar: 0, beat: 0, s: 0 });
    setHist({ past: [], future: [] });
    setTyped(null);
    setTypedErr([]);
    setHint('');
  }

  const set = (patch: Partial<Draft>) => {
    if (playing && ('bars' in patch || 'bpm' in patch || 'tuning' in patch || 'meter' in patch)) stopRiff(PLAY_ID);
    setDraft((d) => ({ ...d, ...patch }));
  };

  /** Change the bars, as one step that Undo takes back (or, with `merge`, as part of the last one). */
  const edit = (next: Bar[], merge = false) => {
    if (!merge) setHist((h) => ({ past: [...h.past.slice(-99), draft.bars], future: [] }));
    set({ bars: next });
  };
  const withBar = (b: number, bar: Bar) => draft.bars.map((x, i) => (i === b ? bar : x));
  const undo = () => {
    const prev = hist.past.at(-1);
    if (!prev) return;
    setHist({ past: hist.past.slice(0, -1), future: [draft.bars, ...hist.future] });
    set({ bars: prev });
    setCur((c) => clampCur(c, prev));
  };
  const redo = () => {
    const nxt = hist.future[0];
    if (!nxt) return;
    setHist({ past: [...hist.past, draft.bars], future: hist.future.slice(1) });
    set({ bars: nxt });
    setCur((c) => clampCur(c, nxt));
  };
  const clampCur = (c: Cur, bs: Bar[]): Cur => {
    const bar = Math.min(c.bar, bs.length - 1);
    return { ...c, bar, beat: Math.min(c.beat, bs[bar]!.length - 1) };
  };

  const beat: Beat = draft.bars[cur.bar]![cur.beat]!;
  const note = beat.notes.find((n) => n.s === cur.s);
  const at = starts(draft.bars[cur.bar]!)[cur.beat]!;
  const here = beatName(cur.bar, at, draft.meter);
  const names = tabNames(draft.tuning);

  /** Move by beats, across bar lines; past the end of the last bar a new one is added. */
  const move = (dir: 1 | -1) => {
    lastDigit.current = null;
    if (dir === 1) {
      if (cur.beat + 1 < draft.bars[cur.bar]!.length) return setCur({ ...cur, beat: cur.beat + 1 });
      if (cur.bar + 1 < draft.bars.length) return setCur({ ...cur, bar: cur.bar + 1, beat: 0 });
      if (draft.bars.length < MAX_BARS) {
        edit([...draft.bars, emptyBar(draft.meter)]);
        setCur({ ...cur, bar: cur.bar + 1, beat: 0 });
      }
      return;
    }
    if (cur.beat > 0) return setCur({ ...cur, beat: cur.beat - 1 });
    if (cur.bar > 0) setCur({ ...cur, bar: cur.bar - 1, beat: draft.bars[cur.bar - 1]!.length - 1 });
  };
  const toBar = (b: number) => {
    lastDigit.current = null;
    setCur({ ...cur, bar: Math.max(0, Math.min(draft.bars.length - 1, b)), beat: 0 });
  };
  const toString = (s: number) => {
    const ns = Math.max(0, Math.min(5, s));
    if (ns === cur.s) return;
    lastDigit.current = null;
    setCur({ ...cur, s: ns });
    announce(`${names[ns]} string`);
  };

  const sound = (b: Beat) =>
    b.notes.length &&
    playEvent({ at: 0, len: 4, bar: 0, notes: b.notes, mute: b.mute }, draft.tuning, engine.now() + 0.01, 0.12);

  /** Put notes into the beat under the cursor, splitting a rest so they take the chosen length. */
  const write = (notes: (b: Beat) => RiffNote[], merge = false): Beat => {
    const bar = fitForWriting(draft.bars[cur.bar]!, cur.beat, dur);
    const b = bar[cur.beat]!;
    const nb = { ...b, notes: notes(b) };
    edit(
      withBar(
        cur.bar,
        bar.map((x, i) => (i === cur.beat ? nb : x)),
      ),
      merge,
    );
    return nb;
  };

  /** A fret typed on the keyboard: two digits in a row on the same string make one fret (1 then 2 is 12). */
  const typeFret = (d: number) => {
    const key = `${cur.bar}:${cur.beat}:${cur.s}`;
    const prev = lastDigit.current;
    const now = performance.now();
    const join = prev && prev.key === key && now - prev.t < 1000 && prev.f * 10 + d <= 24;
    const f = join ? prev.f * 10 + d : d;
    lastDigit.current = { t: now, key, f };
    const nb = write((b) => [...b.notes.filter((n) => n.s !== cur.s), { s: cur.s, f }], !!join);
    sound(nb);
    setHint('');
  };

  // Tap the neck: a power chord (or one note) goes into the beat under the cursor, and the cursor moves on, unless
  // it is set to stay for building a chord. Tapping exactly what is already there takes it out again.
  const tap = (s: number, f: number) => {
    const add = pc && s <= 4 ? powerChord(s, f, octave, draft.tuning) : [{ s, f }];
    let removed = false;
    const nb = write((b) => {
      if (sameNotes(b.notes, add) || (!pc && b.notes.some((n) => n.s === s && n.f === f && !n.x))) {
        removed = true;
        return pc ? [] : b.notes.filter((n) => n.s !== s);
      }
      return pc ? add : [...b.notes.filter((n) => n.s !== s), ...add];
    });
    setCur((c) => ({ ...c, s }));
    if (removed) return;
    sound(nb);
    if (!stay) {
      // The bar may just have been split: move on within the new beats.
      const bar = fitForWriting(draft.bars[cur.bar]!, cur.beat, dur);
      if (cur.beat + 1 < bar.length) setCur({ bar: cur.bar, beat: cur.beat + 1, s });
      else if (cur.bar + 1 < draft.bars.length) setCur({ bar: cur.bar + 1, beat: 0, s });
    }
  };

  /** Set the marks of the note under the cursor. */
  const mark = (fn: (n: RiffNote) => NoteMarks) => {
    if (!note) return;
    edit(
      withBar(
        cur.bar,
        draft.bars[cur.bar]!.map((b, i) =>
          i === cur.beat ? { ...b, notes: b.notes.map((n) => (n.s === cur.s ? { ...n, ...fn(n) } : n)) } : b,
        ),
      ),
    );
  };
  const toggleMark = (k: 'h' | 'vib' | 'tie') => mark((n) => ({ [k]: !n[k] || undefined }));
  // Off, a legato slide (the next note not picked), a slide picked on arrival, off again.
  const cycleSlide = () =>
    mark((n) => (n.sl ? (n.shift ? { sl: undefined, shift: undefined } : { shift: true }) : { sl: true }));
  const cycleBend = () => mark((n) => ({ bend: ((n.bend ?? 0) + 1) % 4 || undefined }));
  const dead = () => {
    const nb = write((b) =>
      note?.x
        ? b.notes.filter((n) => n.s !== cur.s)
        : [...b.notes.filter((n) => n.s !== cur.s), { s: cur.s, f: 0, x: true }],
    );
    sound(nb);
  };
  const palmMute = () =>
    edit(
      withBar(
        cur.bar,
        draft.bars[cur.bar]!.map((b, i) => (i === cur.beat ? { ...b, mute: !b.mute } : b)),
      ),
    );
  const clearNote = () => {
    if (!note) return;
    edit(
      withBar(
        cur.bar,
        draft.bars[cur.bar]!.map((b, i) =>
          i === cur.beat ? { ...b, notes: b.notes.filter((n) => n.s !== cur.s) } : b,
        ),
      ),
    );
  };
  const clearBeat = () =>
    edit(
      withBar(
        cur.bar,
        draft.bars[cur.bar]!.map((b, i) => (i === cur.beat ? { ...b, notes: [], mute: false } : b)),
      ),
    );

  /** Give the beat under the cursor a length; the next note written into a rest takes it too. */
  const length = (len: number) => {
    const r = setLen(draft.bars[cur.bar]!, cur.beat, len);
    setDur(len);
    if (r.bar !== draft.bars[cur.bar]) edit(withBar(cur.bar, r.bar));
    setHint(r.len < len ? `Only ${lenName(r.len)} fits there: notes after it, or the bar line, are in the way.` : '');
  };
  const dot = () => {
    const p = plainLen(beat.len);
    if (isDotted(beat.len)) length(p);
    else if (p >= 2 && p <= 8) length(p * 1.5);
  };

  // Bars: add after this one, duplicate it, copy and paste it, delete it.
  const insertBar = (bar: Bar) => {
    if (draft.bars.length >= MAX_BARS) return setHint(`${MAX_BARS} bars at most.`);
    edit([...draft.bars.slice(0, cur.bar + 1), bar, ...draft.bars.slice(cur.bar + 1)]);
    setCur({ ...cur, bar: cur.bar + 1, beat: 0 });
  };
  const deleteBar = () => {
    if (draft.bars.length <= 1) return edit([emptyBar(draft.meter)]);
    const next = draft.bars.filter((_, i) => i !== cur.bar);
    edit(next);
    setCur(clampCur({ ...cur, beat: 0 }, next));
  };
  const copyBar = () => {
    clip.current = draft.bars[cur.bar]!;
    setHint(`Bar ${cur.bar + 1} copied. Paste it over any bar.`);
  };
  const pasteBar = () => {
    if (!clip.current) return;
    edit(withBar(cur.bar, clip.current));
    setCur({ ...cur, beat: 0 });
  };

  const setMeter = (m: Meter) => {
    if (m.join('/') === draft.meter.join('/')) return;
    setHist((h) => ({ past: [...h.past.slice(-99), draft.bars], future: [] }));
    set({ meter: m, bars: rebar(draft.bars, m) });
    setCur({ bar: 0, beat: 0, s: cur.s });
  };

  const riff = { bars, tuning: draft.tuning, meter: draft.meter, tone: draft.tone };
  const loopFrom = loopBar ? cur.bar : 0;
  const loopTo = loopBar ? cur.bar : draft.bars.length - 1;
  const toggle = () =>
    playing
      ? stopRiff(PLAY_ID)
      : void playRiff({
          id: PLAY_ID,
          label: `${draft.name} at ${draft.bpm} BPM`,
          riff,
          bpm: draft.bpm,
          from: loopFrom,
          to: loopTo,
          onBeat: setAnchor,
          onStop: () => setAnchor(null),
        }).then((ok) => ok || toast("This browser can't play sound."));

  // The sixteenth playing now, from the last beat and the audio clock.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!playing || !anchor) {
      setNow(null);
      return;
    }
    let raf = 0;
    const total = (loopTo - loopFrom + 1) * bl;
    const tick = () => {
      const k = anchor.pos + Math.floor(Math.max(0, engine.now() - anchor.time) / anchor.s16);
      setNow(loopFrom * bl + (k % total));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [anchor, playing, loopFrom, loopTo, bl]);

  const keys = (e: KeyboardEvent) => {
    const k = e.key;
    const mod = e.ctrlKey || e.metaKey;
    const run = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (mod) {
      const lk = k.toLowerCase();
      if (lk === 'z') return run(e.shiftKey ? redo : undo);
      if (lk === 'y') return run(redo);
      if (lk === 'c') return run(copyBar);
      if (lk === 'v') return run(pasteBar);
      if (k === 'ArrowRight') return run(() => toBar(cur.bar + 1));
      if (k === 'ArrowLeft') return run(() => toBar(cur.bar - 1));
      return;
    }
    if (e.altKey) return;
    if (/^[0-9]$/.test(k)) return run(() => typeFret(Number(k)));
    switch (k) {
      case 'ArrowRight':
        return run(() => move(1));
      case 'ArrowLeft':
        return run(() => move(-1));
      case 'ArrowUp':
        return run(() => toString(cur.s + 1));
      case 'ArrowDown':
        return run(() => toString(cur.s - 1));
      case 'Home':
        return run(() => setCur({ ...cur, bar: 0, beat: 0 }));
      case 'End':
        return run(() => setCur({ ...cur, bar: draft.bars.length - 1, beat: draft.bars.at(-1)!.length - 1 }));
      case 'Delete':
      case 'Backspace':
        return run(e.shiftKey ? clearBeat : clearNote);
      case ' ':
        return run(toggle);
      case '-':
        return run(() => length(stepLen(beat.len, -1)));
      case '+':
      case '=':
        return run(() => length(stepLen(beat.len, 1)));
      case '.':
        return run(dot);
    }
    switch (k.toLowerCase()) {
      case 'x':
        return run(dead);
      case 'r':
        return run(clearBeat);
      case 'p':
        return run(palmMute);
      case 'h':
        return run(() => toggleMark('h'));
      case 's':
        return run(cycleSlide);
      case 'b':
        return run(cycleBend);
      case 'v':
        return run(() => toggleMark('vib'));
      case 't':
        return run(() => toggleMark('tie'));
    }
  };

  const save = () => {
    const name = draft.name.trim() || 'Untitled riff';
    saveNotebookRiff({
      id: draft.id,
      name,
      step: draft.step,
      tuning: draft.tuning,
      tone: draft.tone,
      bpm: draft.bpm,
      meter: draft.meter,
      bars,
      created: draft.created,
      updated: Date.now(),
    });
    setDraft((d) => ({ ...d, name }));
    const msg = `${name} saved${draft.step ? ` for Step ${draft.step}` : ''}.`;
    toast(msg);
    announce(msg);
  };

  const remove = () => {
    if (!window.confirm(`Delete ${draft.name}? It can't be brought back.`)) return;
    deleteNotebookRiff(draft.id);
    toast(`${draft.name} deleted.`);
    load(blank(draft.step, useProgress.getState().rock.notebook.length));
  };

  const copy = () => {
    const text = [
      `${draft.name}, in ${TUNINGS[draft.tuning].say}, ${draft.meter.join('/')}, ${draft.bpm} BPM`,
      ...asciiTab(events, bars.length, bl),
      '',
      ...bars,
    ].join('\n');
    void navigator.clipboard?.writeText(text).then(
      () => toast('Tab copied'),
      () => toast("The tab couldn't be copied in this browser."),
    );
  };

  const applyTyped = () => {
    if (typed == null) return;
    const lines = typed
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const problems = lines.length
      ? checkRiff({ bars: lines, tuning: draft.tuning, meter: draft.meter })
      : ['Write at least one bar.'];
    if (lines.length > MAX_BARS) problems.push(`${MAX_BARS} bars at most.`);
    setTypedErr(problems);
    if (problems.length) return;
    edit(barsToBeats(lines, draft.tuning, draft.meter));
    setCur({ bar: 0, beat: 0, s: cur.s });
    setTyped(null);
  };

  // On the neck: every note in the riff, faint, and the beat under the cursor, bright.
  const used = new Map<string, DotSpec>();
  for (const e of events)
    for (const n of e.notes)
      if (!n.x)
        used.set(`${n.s}:${n.f}`, {
          s: n.s,
          f: n.f,
          colors: [NEUTRAL],
          dim: true,
          label: noteName(n, draft.tuning),
          desc: `${noteName(n, draft.tuning)}, in the riff`,
        });
  const lit = beat.notes.filter((n) => !n.x);
  for (const n of lit)
    used.set(`${n.s}:${n.f}`, {
      s: n.s,
      f: n.f,
      colors: [n.s === lit[0]!.s ? NEUTRAL_ROOT : NEUTRAL],
      root: n.s === lit[0]!.s,
      label: noteName(n, draft.tuning),
      desc: `${noteName(n, draft.tuning)}, in the selected beat`,
    });

  const beatDesc = (b: Beat) =>
    b.notes.length
      ? `${b.mute ? 'palm-muted ' : ''}${
          chordName(
            b.notes.filter((n) => !n.x),
            draft.tuning,
          ) || 'dead notes'
        }, ${lenName(b.len)}: ${b.notes.map((n) => noteWords(n, draft.tuning)).join('; ')}`
      : `rest, ${lenName(b.len)}`;
  const flat = draft.bars.flatMap((bar, b) => bar.map((_, i) => ({ b, i })));
  const curIndex = flat.findIndex((x) => x.b === cur.bar && x.i === cur.beat);
  const pick = (i: number, s: number) => {
    const t = flat[i];
    if (!t) return;
    lastDigit.current = null;
    setCur({ bar: t.b, beat: t.i, s });
    scoreRef.current?.focus({ preventScroll: true });
  };

  const plain = plainLen(beat.len);
  const noNote = !note || !!note.x;

  return (
    <>
      <PageHead
        title="Notebook"
        lede="Your own riffs, written as tab. Type frets or tap the neck, give each beat its length and its marks, hear it through the amp, and keep it on this device."
      />
      <div className="nb">
        <aside className="nb-list" aria-label="Your riffs">
          <button type="button" className="btn" onClick={() => load(blank(draft.step, saved.length))}>
            New riff
          </button>
          {saved.length ? (
            <ul>
              {saved.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/notebook?open=${r.id}`}
                    aria-current={r.id === draft.id ? 'true' : undefined}
                    className="nb-item"
                  >
                    <span className="nb-item-name">{r.name}</span>
                    <span className="nb-item-meta">
                      {r.step ? `Step ${r.step}, ` : ''}
                      {r.bars.length} {r.bars.length === 1 ? 'bar' : 'bars'}, {r.bpm} BPM
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Nothing saved yet. Every step of the course ends with a riff of your own; they land here.
            </p>
          )}
        </aside>
        <section className="nb-edit" aria-label="Riff">
          <div className="nb-fields">
            <label className="field">
              <span>Name</span>
              <input value={draft.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <label className="field">
              <span>Written for</span>
              <select
                value={draft.step ?? ''}
                onChange={(e) => set({ step: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">No step</option>
                {ROCK_STEPS.map((s) => (
                  <option key={s.n} value={s.n}>
                    Step {s.n}, {s.short.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="field narrow">
              <span>BPM</span>
              <input
                type="number"
                min={40}
                max={240}
                value={draft.bpm}
                onChange={(e) => set({ bpm: Math.max(40, Math.min(240, Math.round(Number(e.target.value) || 100))) })}
              />
            </label>
            <label className="field">
              <span>Time</span>
              <select
                value={draft.meter.join('/')}
                onChange={(e) => setMeter(METERS.find((m) => m.join('/') === e.target.value)!)}
              >
                {METERS.map((m) => (
                  <option key={m.join('/')} value={m.join('/')}>
                    {m.join('/')}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tuning</span>
              <select value={draft.tuning} onChange={(e) => set({ tuning: e.target.value as TuningId })}>
                {TUNING_IDS.map((t) => (
                  <option key={t} value={t}>
                    {TUNINGS[t].short}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tone</span>
              <select value={draft.tone} onChange={(e) => set({ tone: e.target.value as ToneId })}>
                {TONES.map((t) => (
                  <option key={t} value={t}>
                    {AMP[t].name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="nb-tools" role="toolbar" aria-label="Writing" aria-controls="nb-score">
            <div className="nb-tool-group" role="group" aria-label="Length">
              {PLAIN.map((l) => (
                <Tool
                  key={l}
                  label={LEN_LABEL[l]!}
                  keys={l === 1 ? '-' : l === 16 ? '+' : ''}
                  pressed={plain === l}
                  onClick={() => length(isDotted(beat.len) && l >= 2 && l <= 8 ? l * 1.5 : l)}
                >
                  <NoteIcon len={l} />
                </Tool>
              ))}
              <Tool
                label="Dotted"
                keys="."
                pressed={isDotted(beat.len)}
                disabled={plain < 2 || plain > 8}
                onClick={dot}
              >
                <span className="nb-tool-dot" aria-hidden="true">
                  ♩.
                </span>
              </Tool>
              <Tool label="Rest" keys="R" pressed={!beat.notes.length} onClick={clearBeat}>
                Rest
              </Tool>
            </div>
            <div className="nb-tool-group" role="group" aria-label="Marks">
              <Tool label="P.M., palm mute" keys="P" pressed={beat.mute} onClick={palmMute}>
                P.M.
              </Tool>
              <Tool label="X, dead note" keys="X" pressed={!!note?.x} onClick={dead}>
                X
              </Tool>
              <Tool
                label="H/P, hammer-on or pull-off"
                keys="H"
                pressed={!!note?.h}
                disabled={noNote}
                onClick={() => toggleMark('h')}
              >
                H/P
              </Tool>
              <Tool
                label={`Slide${note?.sl ? `, ${slideWord(note)}` : ''}`}
                keys="S"
                pressed={!!note?.sl}
                disabled={noNote}
                onClick={cycleSlide}
              >
                Slide{note?.sl ? ` ${slideWord(note)}` : ''}
              </Tool>
              <Tool
                label={`Bend${note?.bend ? `, ${BEND_WORD[note.bend]}` : ''}`}
                keys="B"
                pressed={!!note?.bend}
                disabled={noNote}
                onClick={cycleBend}
              >
                Bend{note?.bend ? ` ${BEND_WORD[note.bend]}` : ''}
              </Tool>
              <Tool label="Vibrato" keys="V" pressed={!!note?.vib} disabled={noNote} onClick={() => toggleMark('vib')}>
                Vibrato
              </Tool>
              <Tool label="Tie" keys="T" pressed={!!note?.tie} disabled={noNote} onClick={() => toggleMark('tie')}>
                Tie
              </Tool>
            </div>
            <div className="nb-tool-group" role="group" aria-label="Undo">
              <Tool label="Undo" keys="Control+Z" disabled={!hist.past.length} onClick={undo}>
                Undo
              </Tool>
              <Tool label="Redo" keys="Control+Y" disabled={!hist.future.length} onClick={redo}>
                Redo
              </Tool>
            </div>
          </div>

          <div
            id="nb-score"
            ref={scoreRef}
            className="nb-score"
            role="listbox"
            aria-label={`The riff as tab, ${draft.meter.join('/')}. Arrows move, digits write a fret on the ${names[cur.s]} string; each button in the toolbar says its key.`}
            aria-activedescendant={`nb-beat-${curIndex}`}
            tabIndex={0}
            onKeyDown={keys}
          >
            <TabScore
              events={events}
              bars={draft.bars.length}
              meter={draft.meter}
              tuning={draft.tuning}
              bpm={draft.bpm}
              pos={now}
              cursor={{ i: curIndex, s: cur.s }}
              onPick={pick}
            />
            {flat.map((x, i) => {
              const b = draft.bars[x.b]![x.i]!;
              return (
                <div
                  key={i}
                  id={`nb-beat-${i}`}
                  role="option"
                  aria-selected={i === curIndex}
                  className="sr-only"
                  onClick={() => pick(i, cur.s)}
                >
                  {`${beatName(x.b, starts(draft.bars[x.b]!)[x.i]!, draft.meter)}: ${beatDesc(b)}`}
                </div>
              );
            })}
          </div>
          <p className="nb-sel">
            <strong>{here}</strong>, {names[cur.s]} string:{' '}
            {note ? noteWords(note, draft.tuning).split(', ').slice(1).join(', ') || 'open' : 'nothing yet'}.{' '}
            {beat.notes.length
              ? `The beat is ${lenName(beat.len)}${beat.mute ? ', palm-muted' : ''}.`
              : `A rest, ${lenName(beat.len)}.`}
            {hint ? <span className="nb-hint"> {hint}</span> : null}
          </p>

          <div className="toolbar">
            <Check checked={pc} onChange={setPc}>
              Tap a power chord
            </Check>
            <Check checked={octave} onChange={setOctave} disabled={!pc}>
              With the octave
            </Check>
            <Check checked={stay} onChange={setStay}>
              Stay on the beat (to build a chord)
            </Check>
          </div>
          <Fretboard
            from={0}
            to={15}
            cw={46}
            dots={[...used.values()]}
            onCell={tap}
            label={`The neck in ${TUNINGS[draft.tuning].say}: tap to write into ${here}`}
          />
          <div className="actions">
            <button type="button" className="btn ghost" onClick={() => insertBar(emptyBar(draft.meter))}>
              Add a bar after this one
            </button>
            <button type="button" className="btn ghost" onClick={() => insertBar(draft.bars[cur.bar]!)}>
              Repeat this bar
            </button>
            <button type="button" className="btn ghost" onClick={copyBar}>
              Copy this bar
            </button>
            <button type="button" className="btn ghost" onClick={pasteBar} disabled={!clip.current}>
              Paste over this bar
            </button>
            <button type="button" className="btn ghost" onClick={deleteBar}>
              {draft.bars.length > 1 ? 'Delete this bar' : 'Clear this bar'}
            </button>
          </div>
          <div className="toolbar">
            <Seg
              label="Play"
              value={loopBar ? 1 : 0}
              onChange={(v) => {
                setLoopBar(v === 1);
                if (playing) stopRiff(PLAY_ID);
              }}
              options={[
                [0, 'The whole riff'],
                [1, `Bar ${cur.bar + 1} on a loop`],
              ]}
            />
          </div>
          <div className="actions">
            <button type="button" className="btn primary" onClick={toggle} aria-pressed={playing}>
              {playing ? 'Stop' : `Play it at ${draft.bpm} BPM`}
            </button>
            <button type="button" className="btn" onClick={save} disabled={isSaved && !dirty}>
              {isSaved && !dirty ? 'Saved' : 'Save'}
            </button>
            <button type="button" className="btn ghost" onClick={copy}>
              Copy the tab
            </button>
            {isSaved ? (
              <button type="button" className="btn ghost danger" onClick={remove}>
                Delete
              </button>
            ) : null}
          </div>

          <details className="nb-type nb-keys">
            <summary>Keys</summary>
            <dl>
              <dt>← →</dt>
              <dd>Beat before or after; past the end, a new bar</dd>
              <dt>↑ ↓</dt>
              <dd>String above or below</dd>
              <dt>Ctrl ← →</dt>
              <dd>Bar before or after</dd>
              <dt>0–9</dt>
              <dd>Fret on the string; two digits quickly for 10–24</dd>
              <dt>− + .</dt>
              <dd>Shorter, longer, dotted</dd>
              <dt>Delete</dt>
              <dd>Take the note off the string (Shift: the whole beat)</dd>
              <dt>R</dt>
              <dd>Make the beat a rest</dd>
              <dt>P X</dt>
              <dd>Palm mute the beat; dead note on the string</dd>
              <dt>H S</dt>
              <dd>
                Hammer-on or pull-off to the next note on the string; slide to it (again: picked as you get there)
              </dd>
              <dt>B V T</dt>
              <dd>Bend (½, full, 1½), vibrato, tie</dd>
              <dt>Space</dt>
              <dd>Play or stop</dd>
              <dt>Ctrl Z, Ctrl Y</dt>
              <dd>Undo, redo</dd>
              <dt>Ctrl C, Ctrl V</dt>
              <dd>Copy a bar, paste it over another</dd>
            </dl>
          </details>

          <details
            className="nb-type"
            open={typed != null}
            onToggle={(e) => (e.currentTarget.open ? setTyped((t) => t ?? bars.join('\n')) : setTyped(null))}
          >
            <summary>Type it instead</summary>
            <p className="muted">
              One bar of {draft.meter.join('/')} per line, the way the course's riffs are written: <code>E7p/8</code> a
              power chord on the low E at the 7th fret, an eighth; <code>E7P/4</code> with the octave, a quarter;{' '}
              <code>mE0/16</code> the open E palm-muted, a sixteenth; <code>A5+D7/8.</code> two notes at once, a dotted
              eighth; <code>r/8</code> a rest. After a fret: <code>h</code> hammer-on or pull-off, <code>s</code> slide
              without picking the next note, <code>S</code> slide and pick it, <code>b2</code> bend a whole step,{' '}
              <code>~</code> vibrato, <code>t</code> tied; <code>Ax</code> is a dead note. A token without a length
              takes the one before.
            </p>
            <label className="field wide">
              <span className="sr-only">The riff as tokens</span>
              <textarea
                rows={Math.max(2, bars.length)}
                value={typed ?? ''}
                spellCheck={false}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            {typedErr.length ? (
              <ul className="feedback bad" role="alert">
                {typedErr.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : null}
            <button type="button" className="btn" onClick={applyTyped}>
              Use what I typed
            </button>
          </details>
        </section>
      </div>
    </>
  );
}
