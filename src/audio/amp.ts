/**
 * The amp the rock path plays through: a pre-EQ, a waveshaper (soft clipping, asymmetric for the vintage voices),
 * a speaker-cabinet filter and, for leads, a delay. Synthesized like the guitar itself: no recorded samples or
 * impulse responses. The CAGED course and every other page stay on Clean, which bypasses it.
 */
export type ToneId = 'clean' | 'crunch' | 'lead' | 'high' | 'brown';

export interface AmpPreset {
  name: string;
  /** Who it is voiced for, as shown beside the name. */
  for: string;
  /** Gain into the clipper at Drive 0.5; 0 bypasses the amp (Clean). */
  gain: number;
  /** How much the negative half clips less than the positive: 0 symmetric (modern), up to ~0.4 (vintage). */
  asym: number;
  /** Pre-EQ: a mid boost before the clipper (Hz, dB), which decides the voice's character. */
  mid: [number, number];
  /** Cabinet: low cut, presence peak and high roll-off (Hz). */
  low: number;
  presence: [number, number];
  high: number;
  /** Delay time (s) and mix (0 = none). */
  delay: [number, number];
  /** Output level, so each preset sits at about the same loudness as Clean. */
  level: number;
}

export const AMP: Record<ToneId, AmpPreset> = {
  clean: {
    name: 'Clean',
    for: 'the CAGED course',
    gain: 0,
    asym: 0,
    mid: [800, 0],
    low: 60,
    presence: [2500, 0],
    high: 7000,
    delay: [0, 0],
    level: 1,
  },
  crunch: {
    name: 'Crunch',
    for: 'Blackmore, early Sabbath',
    gain: 9,
    asym: 0.3,
    mid: [900, 5],
    low: 95,
    presence: [2300, 4],
    high: 4800,
    delay: [0, 0],
    level: 0.5,
  },
  lead: {
    name: 'Lead',
    for: 'Gilmour',
    gain: 14,
    asym: 0.15,
    mid: [1000, 6],
    low: 110,
    presence: [2800, 3],
    high: 5200,
    delay: [0.42, 0.26],
    level: 0.42,
  },
  high: {
    name: 'High gain',
    for: 'Tool, Malmsteen',
    gain: 30,
    asym: 0.05,
    mid: [700, 3],
    low: 100,
    presence: [3000, 5],
    high: 5000,
    delay: [0, 0],
    level: 0.34,
  },
  brown: {
    name: 'Brown',
    for: 'Eddie Van Halen',
    gain: 18,
    asym: 0.35,
    mid: [750, 6],
    low: 90,
    presence: [2600, 5],
    high: 5400,
    delay: [0, 0],
    level: 0.4,
  },
};

export const isTone = (x: unknown): x is ToneId => typeof x === 'string' && x in AMP;

/**
 * The clipper's transfer curve: tanh, with the negative half driven less when asym > 0 (the even harmonics of an
 * older amp). Pure, so it is unit tested.
 */
export function clipCurve(asym: number, n = 2048): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = x >= 0 ? Math.tanh(x * 2.2) : Math.tanh(x * 2.2 * (1 - asym)) * (1 - asym * 0.5);
  }
  // Remove the offset asymmetry leaves at rest, so a silent input stays silent.
  const mid = c[(n - 1) >> 1]!;
  for (let i = 0; i < n; i++) c[i]! -= mid;
  return c;
}

/** Gain into the clipper for a preset at a Drive setting (0…1): Drive 0.5 is the preset as voiced. */
export const driveGain = (p: AmpPreset, drive: number): number =>
  p.gain === 0 ? 0 : p.gain * Math.pow(4, Math.max(0, Math.min(1, drive)) - 0.5);
