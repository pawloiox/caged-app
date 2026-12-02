import { describe, expect, it } from 'vitest';
import { AMP, clipCurve, driveGain } from '../src/audio/amp';
import { asciiTab, barLen, checkRiff, noteToken, powerChord, riffEvents, riffMidi } from '../src/rock/riff';
import {
  barsToBeats,
  beatName,
  beatsToBars,
  beatsToEvents,
  emptyBar,
  fitForWriting,
  rebar,
  restsBetween,
  setLen,
  type Bar,
} from '../src/rock/beats';
import { chordName } from '../src/rock/describe';
import { linkEvents } from '../src/rock/play';
import { beamGroups, layoutScore } from '../src/rock/score';
import { ALL_RIFFS, ROCK_STEPS } from '../src/rock/steps';
import { normalizePrefs, normalizeProgress } from '../src/store/repository';
import { nextRockStep, rockStepDone, STEP_CRITERIA } from '../src/store/criteria';
import { defaultProgress, type NotebookRiff } from '../src/store/types';

describe('riffs as data', () => {
  it('every riff and drill in the course reads, fills its bars and stays on the neck', () => {
    expect(ALL_RIFFS.length).toBeGreaterThan(0);
    for (const r of ALL_RIFFS) expect(checkRiff(r), r.id).toEqual([]);
  });
  it('names power chords right side up and upside down', () => {
    const name = (bar: string) => chordName(riffEvents({ bars: [bar], tuning: 'E', meter: [4, 4] })[0]!.notes, 'E');
    expect(name('E7p/1')).toBe('B5');
    expect(name('E7P/1')).toBe('B5');
    // Smoke on the Water's fourths: the 5th under the root.
    expect(name('A5+D5/1')).toBe('G5');
    expect(name('D3+G3/1')).toBe('B♭5');
    expect(name('A5+D4/1')).toBe('D F♯');
  });
  it('riff ids are unique and safe as review keys', () => {
    const ids = ALL_RIFFS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });
  it('reads tokens: power chords, palm mutes, dots, chords and remembered lengths', () => {
    const ev = riffEvents({ bars: ['E3P/4 mE0/8 E0 A5+D7/8. r/16 E3p/4'], tuning: 'E', meter: [4, 4] });
    expect(ev.map((e) => [e.at, e.len])).toEqual([
      [0, 4],
      [4, 2],
      [6, 2],
      [8, 3],
      [11, 1],
      [12, 4],
    ]);
    expect(ev[0]!.notes).toEqual([
      { s: 0, f: 3 },
      { s: 1, f: 5 },
      { s: 2, f: 5 },
    ]);
    expect(ev[1]!.mute).toBe(true);
    expect(ev[2]!.mute).toBeUndefined();
    expect(ev[4]!.notes).toEqual([]);
    expect(ev[5]!.notes).toHaveLength(2);
  });
  it('says what is wrong with a bad riff', () => {
    expect(checkRiff({ bars: ['E3p/4 E5p/4'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/8 sixteenths, not 16/);
    expect(checkRiff({ bars: ['X3/1'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/can't read "X3\/1"/);
    expect(checkRiff({ bars: ['E30/1'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/off the neck/);
    expect(checkRiff({ bars: ['E3+E5/1'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/two notes on one string/);
    expect(checkRiff({ bars: ['E0/4 E0 E0 E0 E0 E0 E0'], tuning: 'E', meter: [7, 4] })).toEqual([]);
    expect(barLen([7, 8])).toBe(14);
  });
  it('builds power chords a 5th and an octave up, in any tuning', () => {
    for (const t of ['E', 'Eb', 'dropD'] as const)
      for (const s of [0, 1, 2])
        for (const f of [0, 3, 7]) {
          const [r, fifth, oct] = powerChord(s, f, true, t);
          expect(riffMidi(fifth!, t) - riffMidi(r!, t)).toBe(7);
          expect(riffMidi(oct!, t) - riffMidi(r!, t)).toBe(12);
        }
    // Drop D: the one-finger power chord, all three at one fret.
    expect(powerChord(0, 5, true, 'dropD').map((n) => n.f)).toEqual([5, 5, 5]);
    // The G string to the B is a major 3rd: the 5th on the B string sits a fret higher.
    expect(powerChord(3, 5, false)).toEqual([
      { s: 3, f: 5 },
      { s: 4, f: 8 },
    ]);
  });
  it('writes tab text with the high e on top', () => {
    const ev = riffEvents({ bars: ['E3p/2 r/2'], tuning: 'E', meter: [4, 4] });
    const tab = asciiTab(ev, 1, 16);
    expect(tab[0]!.startsWith('e|')).toBe(true);
    expect(tab[5]).toMatch(/^E\|3-/);
    expect(tab[4]).toMatch(/^A\|5-/);
  });
});

describe('marks on notes', () => {
  it('reads hammer-ons, slides, bends, vibrato, ties and dead notes, and writes them back the same', () => {
    const ev = riffEvents({ bars: ['G5h/8 G7/8 A5s/8 A7~/8 G7b2/4 G7t/8 Ax+Dx/8'], tuning: 'E', meter: [4, 4] });
    expect(ev[0]!.notes[0]).toEqual({ s: 3, f: 5, h: true });
    expect(ev[2]!.notes[0]).toEqual({ s: 1, f: 5, sl: true });
    expect(riffEvents({ bars: ['A5S/1'], tuning: 'E', meter: [4, 4] })[0]!.notes[0]).toEqual({
      s: 1,
      f: 5,
      sl: true,
      shift: true,
    });
    expect(noteToken({ s: 1, f: 5, sl: true, shift: true })).toBe('A5S');
    expect(ev[3]!.notes[0]).toEqual({ s: 1, f: 7, vib: true });
    expect(ev[4]!.notes[0]).toEqual({ s: 3, f: 7, bend: 2 });
    expect(ev[5]!.notes[0]).toEqual({ s: 3, f: 7, tie: true });
    expect(ev[6]!.notes).toEqual([
      { s: 1, f: 0, x: true },
      { s: 2, f: 0, x: true },
    ]);
    for (const e of ev)
      for (const n of e.notes)
        expect(riffEvents({ bars: [`${noteToken(n)}/1`], tuning: 'E', meter: [4, 4] })[0]!.notes[0]).toEqual(n);
    // Marks on a power chord go on every note of it.
    expect(riffEvents({ bars: ['E5ph/1'], tuning: 'E', meter: [4, 4] })[0]!.notes.every((n) => n.h)).toBe(true);
  });
  it("won't tie a dead note or kill a power chord", () => {
    expect(checkRiff({ bars: ['Axt/1'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/marks a dead note/);
    expect(checkRiff({ bars: ['Exp/1'], tuning: 'E', meter: [4, 4] })[0]).toMatch(/dead power chord/);
  });
  it('writes the marks into tab text', () => {
    const ev = riffEvents({ bars: ['G5h/8 G7b2/8 G7t/4 Ax/2'], tuning: 'E', meter: [4, 4] });
    const g = asciiTab(ev, 1, 16)[2]!;
    expect(g).toContain('5h');
    expect(g).toContain('7b');
    expect(g).toContain('(7)');
    expect(asciiTab(ev, 1, 16)[4]).toContain('x');
  });
  it('links a note into the next one on its string: hammer, slide or tie', () => {
    const ev = linkEvents(riffEvents({ bars: ['G5h/8 G7s/8 G9/8 G9t/8 r/2'], tuning: 'E', meter: [4, 4] }));
    expect(ev[0]!.links?.get(3)).toEqual({ how: 'h', dt: 2, df: 2 });
    expect(ev[1]!.links?.get(3)).toEqual({ how: 's', dt: 2, df: 2 });
    expect(ev[2]!.links?.get(3)).toEqual({ how: 't', dt: 2, df: 0 });
    // Held notes aren't picked again: the pitch is carried from the first note picked.
    expect(ev[1]!.held?.get(3)).toBe(2);
    expect(ev[2]!.held?.get(3)).toBe(4);
    expect(ev[0]!.held).toBeUndefined();
  });
  it('a shift slide glides into the next note, which is picked there', () => {
    const ev = linkEvents(riffEvents({ bars: ['G5S/8 G7s/8 G9/4 r/2'], tuning: 'E', meter: [4, 4] }));
    expect(ev[0]!.links?.get(3)).toEqual({ how: 'S', dt: 2, df: 2 });
    expect(ev[1]!.held).toBeUndefined();
    expect(ev[1]!.links?.get(3)).toEqual({ how: 's', dt: 2, df: 2 });
    expect(ev[2]!.held?.get(3)).toBe(2);
  });
});

describe('the Notebook: bars of beats', () => {
  const g = (f: number) => ({ len: 2, notes: [{ s: 3, f }], mute: false });
  it('fills an empty bar with the fewest rests, and rests fall on their own boundaries', () => {
    expect(emptyBar([4, 4]).map((b) => b.len)).toEqual([16]);
    expect(emptyBar([7, 8]).map((b) => b.len)).toEqual([12, 2]);
    expect(restsBetween(2, 16).map((b) => b.len)).toEqual([2, 4, 8]);
  });
  it('a shorter beat leaves rests; a longer one takes only rests, up to the bar line', () => {
    const bar: Bar = [{ len: 8, notes: [{ s: 0, f: 3 }], mute: false }, ...restsBetween(8, 16)];
    const short = setLen(bar, 0, 2);
    expect(short.bar.map((b) => b.len)).toEqual([2, 2, 4, 8]);
    expect(setLen(short.bar, 0, 16)).toMatchObject({ len: 16 });
    // A note in the way: only as long as the room before it.
    const blocked: Bar = [g(1), g(2), ...restsBetween(4, 16)];
    expect(setLen(blocked, 0, 8)).toMatchObject({ len: 2 });
    // Dotted lengths come out when the room is there.
    expect(setLen(short.bar, 0, 6).bar.map((b) => b.len)).toEqual([6, 2, 8]);
  });
  it('splits a rest so a new note gets the length chosen', () => {
    const bar = fitForWriting(emptyBar([4, 4]), 0, 2);
    expect(bar.map((b) => b.len)).toEqual([2, 2, 4, 8]);
    expect(fitForWriting([g(1), ...restsBetween(2, 16)], 0, 4)[0]!.len).toBe(2);
  });
  it('turns beats into tokens and back, marks and all', () => {
    const bars: Bar[] = [
      [
        { len: 6, notes: powerChord(0, 3, false), mute: false },
        { len: 2, notes: [{ s: 0, f: 0 }], mute: true },
        { len: 2, notes: [{ s: 3, f: 5, h: true }], mute: false },
        { len: 2, notes: [{ s: 3, f: 7, vib: true }], mute: false },
        { len: 4, notes: [{ s: 1, f: 0, x: true }], mute: false },
      ],
      emptyBar([4, 4]),
    ];
    const text = beatsToBars(bars);
    expect(text).toEqual(['E3+A5/4. mE0/8 G5h/8 G7~/8 Ax/4', 'r/1']);
    expect(checkRiff({ bars: text, tuning: 'E', meter: [4, 4] })).toEqual([]);
    expect(barsToBeats(text, 'E', [4, 4])).toEqual(bars);
    expect(beatsToEvents(bars, [4, 4]).map((e) => e.at)).toEqual([0, 6, 8, 10, 12, 16]);
  });
  it('cuts a length no beat can have into tied ones', () => {
    // A dotted whole (24 sixteenths) is longer than any one beat: a whole, then a half tied to it.
    const bar = barsToBeats(['E0/1. E0/4'], 'E', [7, 4])[0]!;
    expect(bar.map((b) => b.len)).toEqual([16, 8, 4]);
    expect(bar[1]!.notes).toEqual([{ s: 0, f: 0, tie: true }]);
  });
  it('rebars into another meter, tying across new bar lines', () => {
    const four: Bar[] = [[{ len: 16, notes: [{ s: 0, f: 0 }], mute: false }]];
    const three = rebar(four, [3, 4]);
    expect(three.map((b) => b.map((x) => x.len))).toEqual([[12], [4, 4, 4]]);
    expect(three[1]![0]!.notes[0]!.tie).toBe(true);
    // Trailing empty bars go.
    expect(rebar([emptyBar([4, 4]), emptyBar([4, 4])], [3, 4])).toHaveLength(1);
  });
  it('names a beat the way it is counted', () => {
    expect(beatName(0, 0, [4, 4])).toBe('Bar 1, beat 1');
    expect(beatName(1, 6, [4, 4])).toBe('Bar 2, beat 2 and');
    expect(beatName(0, 5, [4, 4])).toBe('Bar 1, beat 2 e');
    expect(beatName(0, 2, [6, 8])).toBe('Bar 1, beat 2');
  });
});

describe('engraved tab layout', () => {
  const ev = riffEvents({
    bars: Array.from({ length: 8 }, () => 'E0/8 E0 E3 E3 E5 E5 E3 E3'),
    tuning: 'E',
    meter: [4, 4],
  });
  it('wraps bars onto lines that fit the width, and stretches full lines to it', () => {
    const wide = layoutScore(ev, 8, [4, 4], 1400);
    const narrow = layoutScore(ev, 8, [4, 4], 400);
    expect(narrow.systems.length).toBeGreaterThan(wide.systems.length);
    for (const l of [wide, narrow]) {
      expect(l.systems.flatMap((s) => s.bars.map((b) => b.bar))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      for (const s of l.systems.slice(0, -1)) expect(s.x + s.w).toBeLessThanOrEqual(l.width + 0.5);
    }
    const full = narrow.systems[0]!;
    expect(full.x + full.w).toBeGreaterThan(400 - 4);
    // Beats go left to right within a line.
    const xs = full.bars.flatMap((b) => b.beats.map((x) => x.x));
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(narrow.where).toHaveLength(ev.length);
  });
  it('beams eighths in quarter-note groups, and rests break them', () => {
    const l = layoutScore(ev, 1, [4, 4], 800);
    expect(beamGroups(l.systems[0]!.bars[0]!.beats, [4, 4]).map((g) => g.length)).toEqual([2, 2, 2, 2]);
    const r = riffEvents({ bars: ['E0/8 r/8 E0/16 E0 E0 E0 E0/4 E0/4'], tuning: 'E', meter: [4, 4] });
    const lr = layoutScore(r, 1, [4, 4], 800);
    expect(beamGroups(lr.systems[0]!.bars[0]!.beats, [4, 4]).map((g) => g.length)).toEqual([1, 4]);
    const six = riffEvents({ bars: ['E0/8 E0 E0 E0 E0 E0'], tuning: 'E', meter: [6, 8] });
    const l6 = layoutScore(six, 1, [6, 8], 800);
    expect(beamGroups(l6.systems[0]!.bars[0]!.beats, [6, 8]).map((g) => g.length)).toEqual([3, 3]);
  });
});

describe('the amp', () => {
  it('clips into -1…1, centred, and the Drive knob scales the gain around the voiced preset', () => {
    for (const asym of [0, 0.35]) {
      const c = clipCurve(asym, 257);
      expect(Math.max(...c)).toBeLessThanOrEqual(1);
      expect(Math.min(...c)).toBeGreaterThanOrEqual(-1);
      expect(Math.abs(c[128]!)).toBeLessThan(1e-6);
    }
    expect(driveGain(AMP.crunch, 0.5)).toBeCloseTo(AMP.crunch.gain);
    expect(driveGain(AMP.crunch, 1)).toBeCloseTo(AMP.crunch.gain * 2);
    expect(driveGain(AMP.crunch, 0)).toBeCloseTo(AMP.crunch.gain / 2);
  });
});

describe('rock progress', () => {
  const step1 = ROCK_STEPS[0]!;
  const nb = (step: number | null): NotebookRiff => ({
    id: 'nb-1',
    name: 'Mine',
    step,
    tuning: 'E',
    tone: 'crunch',
    bpm: 100,
    bars: ['E3p/1'],
    created: 1,
    updated: 1,
  });
  it('a step is done with every riff at the record’s tempo and a riff of your own for it', () => {
    const p = defaultProgress();
    expect(rockStepDone(p, 1)).toBe(false);
    expect(nextRockStep(p)).toBe(1);
    const ladder = Object.fromEntries(step1.riffs.map((r) => [r.id, 4]));
    const full = { ...p, rock: { ladder, notebook: [] } };
    expect(rockStepDone(full, 1)).toBe(false);
    expect(rockStepDone({ ...full, rock: { ladder, notebook: [nb(2)] } }, 1)).toBe(false);
    const done = { ...full, rock: { ladder, notebook: [nb(1)] } };
    expect(rockStepDone(done, 1)).toBe(true);
    expect(STEP_CRITERIA['rock-1']!(done)).toBe(true);
    // A step that is still being written is never done.
    expect(rockStepDone({ ...done, rock: { ladder, notebook: [nb(2)] } }, 2)).toBe(false);
  });
  it('keeps good rock progress and drops what is broken', () => {
    const p = normalizeProgress({
      ...defaultProgress(),
      steps: { 'rock-1': true, 'rock-9': true, 'step-2': true },
      rock: {
        ladder: { 'iron-man': 3, 'Bad Id': 2, smoke: 9, gallop: 0 },
        notebook: [nb(1), { ...nb(1), id: 'x', bars: 'nope' }, { ...nb(12), id: 'nb-2' }, null],
      },
    });
    expect(Object.keys(p.steps).sort()).toEqual(['rock-1', 'step-2']);
    // Rungs out of range are clamped to the ladder; ids that can't be a riff's, and rungs never ticked, are dropped.
    expect(p.rock.ladder).toEqual({ 'iron-man': 3, smoke: 4 });
    expect(p.rock.notebook.map((r) => [r.id, r.step])).toEqual([
      ['nb-1', 1],
      ['nb-2', null],
    ]);
    expect(normalizeProgress({ ...defaultProgress(), rock: undefined }).rock).toEqual({ ladder: {}, notebook: [] });
    // A time signature the Notebook writes in is kept; any other is dropped, which reads as 4/4.
    const meters = normalizeProgress({
      ...defaultProgress(),
      rock: {
        ladder: {},
        notebook: [
          { ...nb(1), meter: [6, 8] },
          { ...nb(1), id: 'nb-3', meter: [9, 16] },
        ],
      },
    }).rock.notebook;
    expect(meters.map((r) => r.meter)).toEqual([[6, 8], undefined]);
  });
  it('clamps the Drive knob and the E♭ guitar setting', () => {
    expect(normalizePrefs({ drive: 4, ebGuitar: 'D' })).toMatchObject({ drive: 1, ebGuitar: 'Eb' });
    expect(normalizePrefs({ drive: 0.2, ebGuitar: 'E' })).toMatchObject({ drive: 0.2, ebGuitar: 'E' });
  });
});
