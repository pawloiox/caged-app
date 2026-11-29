import { describe, expect, it } from 'vitest';
import { AMP, clipCurve, driveGain } from '../src/audio/amp';
import { asciiTab, barLen, checkRiff, powerChord, riffEvents, riffMidi } from '../src/rock/riff';
import { barsToSlots, emptySlots, regrid, slotsToBars } from '../src/rock/slots';
import { ALL_RIFFS, ROCK_STEPS } from '../src/rock/steps';
import { normalizePrefs, normalizeProgress } from '../src/store/repository';
import { nextRockStep, rockStepDone, STEP_CRITERIA } from '../src/store/criteria';
import { defaultProgress, type NotebookRiff } from '../src/store/types';

describe('riffs as data', () => {
  it('every riff and drill in the course reads, fills its bars and stays on the neck', () => {
    expect(ALL_RIFFS.length).toBeGreaterThan(0);
    for (const r of ALL_RIFFS) expect(checkRiff(r), r.id).toEqual([]);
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

describe('the Notebook grid', () => {
  it('turns slots into tokens and back without losing anything', () => {
    const slots = emptySlots(2, 2);
    slots[0] = { notes: powerChord(0, 3, false), mute: false };
    slots[3] = { notes: [{ s: 0, f: 0 }], mute: true };
    slots[4] = { notes: [{ s: 0, f: 0 }], mute: true };
    slots[9] = { notes: powerChord(0, 6, true), mute: false };
    const bars = slotsToBars(slots, 2);
    expect(bars).toHaveLength(2);
    expect(checkRiff({ bars, tuning: 'E', meter: [4, 4] })).toEqual([]);
    expect(bars[0]).toBe('E3+A5/4. mE0/8 mE0/2');
    const back = barsToSlots(bars, 'E');
    expect(back.grid).toBe(2);
    expect(back.slots).toEqual(slots.map((s) => ({ notes: [...s.notes].sort((a, b) => a.s - b.s), mute: s.mute })));
  });
  it('splits a length no token can say into a note and rests', () => {
    const slots = emptySlots(1, 1);
    slots[0] = { notes: [{ s: 1, f: 2 }], mute: false };
    slots[5] = { notes: [{ s: 1, f: 3 }], mute: false };
    const bars = slotsToBars(slots, 1);
    expect(bars[0]).toBe('A2/4 r/16 A3/2 r/8.');
    expect(checkRiff({ bars, tuning: 'E', meter: [4, 4] })).toEqual([]);
  });
  it('an empty bar is a whole rest; a note off the eighths needs sixteenths', () => {
    expect(slotsToBars(emptySlots(1, 2), 2)).toEqual(['r/1']);
    expect(barsToSlots(['r/16 E0/16 r/8 r/4 r/2'], 'E').grid).toBe(1);
  });
  it('regrids both ways', () => {
    const s = emptySlots(1, 2);
    s[1] = { notes: [{ s: 0, f: 5 }], mute: false };
    const fine = regrid(s, 2, 1);
    expect(fine).toHaveLength(16);
    expect(fine[2]!.notes).toHaveLength(1);
    expect(regrid(fine, 1, 2)).toEqual(s);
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
  });
  it('clamps the Drive knob and the E♭ guitar setting', () => {
    expect(normalizePrefs({ drive: 4, ebGuitar: 'D' })).toMatchObject({ drive: 1, ebGuitar: 'Eb' });
    expect(normalizePrefs({ drive: 0.2, ebGuitar: 'E' })).toMatchObject({ drive: 0.2, ebGuitar: 'E' });
  });
});
