import { ROCK_STEPS } from '../rock/steps';
import type { Progress } from './types';

/** The rock path's tempo ladder: the share of the record's tempo at each rung. */
export const LADDER_PCT = [60, 75, 90, 100] as const;

/** A rock step is done when it is built, each riff is ticked at the record's tempo, and one riff of your own is saved for it. */
export const rockStepDone = (p: Progress, n: number): boolean => {
  const st = ROCK_STEPS[n - 1];
  return (
    !!st?.ready &&
    st.riffs.every((r) => (p.rock.ladder[r.id] ?? 0) >= LADDER_PCT.length) &&
    p.rock.notebook.some((r) => r.step === n)
  );
};

/** What finishing each step requires. Every one needs doing, not clicking. */
export const CHECK_LEN = 10;
export const CHECK_PASS = 8;
export const PRED_NEED = 3;
export const S2_NEED = 3;

/** Drill keys look like "major7" or "minor0". Any C (major, minor or 7th) is still C, so it doesn't count. */
export const drillKeysOtherThanC = (p: Progress): number =>
  Object.keys(p.drills).filter((k) => !/^(major|minor|dom7)0$/.test(k)).length;

export const STEP_CRITERIA: Record<string, (p: Progress) => boolean> = {
  'step-1': (p) => (p.seen.s1 ?? []).length >= 5,
  'step-2': (p) => (p.seen.s2 ?? 0) >= S2_NEED,
  'step-3': (p) => (p.seen.s3check ?? 0) >= CHECK_PASS && !!p.drills.major0,
  'step-4': (p) => (p.seen.s4pred ?? []).length >= PRED_NEED && drillKeysOtherThanC(p) >= 1,
  'step-5': (p) => (p.seen.s5 ?? []).length >= 2,
  ...Object.fromEntries(ROCK_STEPS.map((s) => ['rock-' + s.n, (p: Progress) => rockStepDone(p, s.n)])),
};

/** Steps whose criteria are met but which are not yet marked complete. */
export const newlyComplete = (p: Progress): string[] =>
  Object.keys(STEP_CRITERIA).filter((id) => !p.steps[id] && STEP_CRITERIA[id]!(p));

/** The first rock step not yet done (the home page goes there), or null once all seven are. */
export const nextRockStep = (p: Progress): number | null => ROCK_STEPS.find((s) => !p.steps['rock-' + s.n])?.n ?? null;

export const nextStep = (p: Progress): number | null => {
  const n = [1, 2, 3, 4, 5].find((i) => !p.steps['step-' + i]);
  return n ?? null;
};
