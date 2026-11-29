/**
 * The rock path: seven steps, each built on real riffs from the records (docs/rock-path.md). Riffs live here as data;
 * a wrong note is a one-line fix in its bar.
 */
import type { Riff } from './riff';

export interface RockStep {
  n: number;
  /** Short, for the fret on the neck. */
  short: string;
  title: string;
  /** Built yet? Steps after the current slice show what is coming. */
  ready: boolean;
  riffs: Riff[];
  /** The Hands drills: technique for exactly what the riffs need. Our own exercises, not from records. */
  drills: Riff[];
  /** Songs planned for the step, shown until its riffs are written in. */
  planned: string[];
}

export const IRON_MAN: Riff = {
  id: 'iron-man',
  song: 'Iron Man',
  artist: 'Black Sabbath',
  album: 'Paranoid',
  part: 'Main riff',
  tuning: 'E',
  tone: 'crunch',
  bpm: 76,
  meter: [4, 4],
  // B5, D5 D5, E5 E5, then G5 F♯5 back and forth, and D5 D5 E5 E5 again: every chord rooted on the low E string.
  bars: [
    'E7P/2 E10P/4 E10P',
    'E12P/4 E12P E15P/8 E14P E15P E14P',
    'E15P/8 E14P E15P E14P E10P/4 E10P',
    'E12P/4 E12P/2.',
  ],
  note: 'Slow and heavy: let each chord ring for its full length, and move up the low E string without lifting the shape.',
  unchecked: true,
};

export const SMOKE: Riff = {
  id: 'smoke-on-the-water',
  song: 'Smoke on the Water',
  artist: 'Deep Purple',
  album: 'Machine Head',
  part: 'Main riff',
  tuning: 'E',
  tone: 'crunch',
  bpm: 112,
  meter: [4, 4],
  // G5 B♭5 C5, G5 B♭5 D♭5 C5, G5 B♭5 C5, B♭5 G5: Blackmore plays it as two-note fourths; here as power chords.
  bars: ['E3p/4 E6p E8p/2', 'E3p/4 E6p E9p/8 E8p/4.', 'E3p/4 E6p E8p/2', 'E6p/4 E3p/2.'],
  note: 'The ♭5 (D♭, fret 9) in bar 2 is the blue note that makes it sound sinister. Hit it and slide straight back to C.',
  unchecked: true,
};

const drill = (d: Omit<Riff, 'artist' | 'album' | 'part' | 'tuning'> & Partial<Pick<Riff, 'tuning'>>): Riff => ({
  artist: '',
  album: '',
  part: 'Hands',
  tuning: 'E',
  ...d,
});

const STEP1_DRILLS: Riff[] = [
  drill({
    id: 'chug',
    song: 'Palm-muted eighths',
    tone: 'crunch',
    bpm: 120,
    meter: [4, 4],
    bars: ['mE0/8 mE0 mE0 mE0 mE0 mE0 mE0 mE0', 'mE0/8 mE0 mE0 mE0 E0p/4 E0p'],
    note: 'Down-strokes only, the edge of your picking hand resting on the strings at the bridge. In bar 2, lift the hand for the two open E5 chords and hear them bloom.',
  }),
  drill({
    id: 'gallop',
    song: 'The gallop',
    tone: 'crunch',
    bpm: 132,
    meter: [4, 4],
    bars: [
      'mE0/8 mE0/16 mE0 mE0/8 mE0/16 mE0 mE0/8 mE0/16 mE0 mE0/8 mE0/16 mE0',
      'mE3p/8 mE3p/16 mE3p mE3p/8 mE3p/16 mE3p mE5p/8 mE5p/16 mE5p mE5p/8 mE5p/16 mE5p',
    ],
    note: 'One eighth and two sixteenths, down, down-up: the rhythm behind half of metal. Keep the eighth on the click.',
  }),
  drill({
    id: 'shift',
    song: 'Moving the shape',
    tone: 'crunch',
    bpm: 100,
    meter: [4, 4],
    bars: ['E3P/4 E5P E7P E8P', 'E10P/4 E8P E7P E5P'],
    note: 'Keep the three fingers locked in the shape and move your whole hand. Ease off the pressure as you slide so the chord stops cleanly.',
  }),
];

export const ROCK_STEPS: RockStep[] = [
  {
    n: 1,
    short: 'Power chords',
    title: 'Power chords and palm muting',
    ready: true,
    riffs: [IRON_MAN, SMOKE],
    drills: STEP1_DRILLS,
    planned: ['Paranoid (Black Sabbath)', 'Speed King (Deep Purple, In Rock)', 'Into the Fire (Deep Purple, In Rock)'],
  },
  {
    n: 2,
    short: 'Single-note riffs',
    title: 'Single-note riffs',
    ready: false,
    riffs: [],
    drills: [],
    planned: ['Black Night (Deep Purple)', 'Beat It, main riff (Michael Jackson)', 'Black or White (Michael Jackson)'],
  },
  {
    n: 3,
    short: 'Pentatonic',
    title: 'The pentatonic across the neck',
    ready: false,
    riffs: [],
    drills: [],
    planned: [
      'Child in Time, solo (Deep Purple, In Rock)',
      'Money, solo (Pink Floyd)',
      'Paranoid, solo (Black Sabbath)',
    ],
  },
  {
    n: 4,
    short: 'Bends',
    title: 'Bends and vibrato',
    ready: false,
    riffs: [],
    drills: [],
    planned: [
      'Breathe (Pink Floyd, The Dark Side of the Moon)',
      'Time, solo (Pink Floyd, The Dark Side of the Moon)',
      'Echoes (Pink Floyd, Meddle)',
      'Dogs (Pink Floyd, Animals)',
    ],
  },
  {
    n: 5,
    short: 'Odd meters',
    title: 'Odd meters',
    ready: false,
    riffs: [],
    drills: [],
    planned: ['Money, in 7/4 (Pink Floyd)', 'Schism (Tool, drop D)', 'Forty Six & 2 (Tool, drop D)'],
  },
  {
    n: 6,
    short: 'Harmonic minor',
    title: 'Harmonic minor and neoclassical runs',
    ready: false,
    riffs: [],
    drills: [],
    planned: ['Black Star (Yngwie Malmsteen)', 'Far Beyond the Sun (Yngwie Malmsteen)'],
  },
  {
    n: 7,
    short: 'Tapping',
    title: "Tapping and Eddie's tricks",
    ready: false,
    riffs: [],
    drills: [],
    planned: [
      'Eruption, tapping section (Van Halen)',
      "Ain't Talkin' 'bout Love (Van Halen)",
      'Beat It, solo (Michael Jackson)',
    ],
  },
];

export const ALL_RIFFS: Riff[] = ROCK_STEPS.flatMap((s) => [...s.riffs, ...s.drills]);
export const riffById = (id: string): Riff | undefined => ALL_RIFFS.find((r) => r.id === id);
