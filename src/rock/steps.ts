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
  // Checked against the Guitar Pro transcription. B5, D5 D5, E5 E5, then G5 F♯5 G5 F♯5 G5, D5 D5, E5 E5: root and 5th
  // only, no octave, every chord on the low E string, and most of them slide into the next.
  bars: ['E7ps/4 E10p/8. r/16 E10ps/8 E12p/8 E12ps/4', 'E15ps/16 E14p E15ps E14p E15ps/8 E10p E10ps E12p E12p/4'],
  note: 'Keep one shape and slide it: B5 up to D5, D5 up to E5, and the quick G5 to F♯5 shakes are slides too. The 16th rest after the first D5 is the hiccup that makes it Iron Man.',
};

export const SMOKE: Riff = {
  id: 'smoke-on-the-water',
  song: 'Smoke on the Water',
  artist: 'Deep Purple',
  album: 'Machine Head',
  part: 'Main riff',
  tuning: 'E',
  tone: 'crunch',
  bpm: 114,
  meter: [4, 4],
  // Checked against the Guitar Pro transcription. Blackmore plays it as fourths on the D and G strings (a power chord
  // upside down, the 5th under the root), G5 B♭5 C5, then B♭5 D♭5 C5 off the beat, with muted strums (x) between.
  bars: [
    'A5+D5/4 D3+G3/4 D5+G5/4 Dx+Gx/8 A5+D5/8',
    'r/8 D3+G3/8 r/8 D6+G6/8 D5+G5/4 Dx+Gx/4',
    'A5+D5/4 D3+G3/4 D5+G5/4 Dx+Gx/8 D3+G3/8',
    'r/8 A5+D5/4. A5t+D5t/4 Ax+Dx/4',
  ],
  note: 'Two fingers, one fret, two strings: play each pair with your fingers, not a pick, the way Blackmore does. The D♭ in bar 2 (fret 6) is the blue note; it comes off the beat, after a rest, so count the gaps.',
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
