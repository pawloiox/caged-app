# The rock path

Agreed with the user on 2026-11-29. The main course becomes real, applied rock and metal guitar built on the music
the user loves; the CAGED course stays, as a side course.

## Who it is for

The user plays songs from memory with decent technique, knows the open chords, a few pentatonic positions (not
the whole neck), is learning E minor, and has worked through CAGED Steps 1–3. The goal: pick up the guitar and
play this music, improvise in it, and later compose in it.

## Decisions

1. **Real riffs, public.** The riffs are the real ones from the records, written as tab from memory, and the
   site stays public. The user accepted the takedown risk. Every riff is data in one place so a wrong note is a
   one-line fix; the user's ears are the final check. A riff written from memory carries `unchecked` (the player
   says so) until it is checked against a transcription the user owns (their Guitar Pro files, kept out of git in
   `tabs/`); Iron Man and Smoke on the Water are checked, and so are Step 2's Black Night and Beat It, written in
   before the step is built (a step that is not ready lists them on its coming page). Each riff names its song and
   album and has a "Listen to the original" search link (YouTube); nothing is embedded or copied.
2. **The rock path is the main course; CAGED is a side course.** CAGED keeps its five steps and mic checks,
   untouched apart from moving address. Rock steps link across to CAGED where it helps (Step 3 points to CAGED's
   shapes up the neck).
3. **Starting point:** power chords. Tab is explained in passing; there is no beginner warm-up step.
4. **Every step has six parts, in this order:**
   1. _Hear it_: the riff played by the synth guitar through the step's amp preset, song and album named.
   2. _Hands_: a technique drill for exactly what the riff needs (gallops and palm muting, alternate picking and
      string skipping, bends matched by ear to a played target, vibrato, legato, economy picking and small
      sweeps, tapping).
   3. _Play it_: the riff as tab and on the neck, looped, with the tempo ladder.
   4. _Why it works_: one idea, shown on the neck.
   5. _Make it yours_: change the riff with that idea, or improvise over a loop of the song's chords with the
      right notes lit.
   6. _Write one_: a prompt to write a riff in the style, saved to the Notebook.
5. **No mic in the rock path.** Bends are matched by ear: the app plays the target note.
6. **Tempo ladder.** Each riff and drill loops at 60%, 75%, 90% and 100% of the record's tempo. The user ticks a
   rung when it is clean, and the loop moves up to the next. Every rung is open (the user asked on 2026-11-30): an
   easy part can start on a faster rung, and ticking it counts the slower ones as clean. A step is done when its
   riffs are ticked at full speed and one riff of the user's own is in the Notebook. Ticked drills come back in
   the Routine and Train on a spaced schedule, a little faster each time.
7. **Original tunings.** Each riff carries its tuning (E standard, E♭ standard, drop D). The Tuner offers it.
   For E♭ songs the user says whether the guitar is in E or E♭: the shapes are the same, only the pitch the app
   plays changes. Drop D riffs stay in drop D.
8. **Tone.** Synthesized, no recorded samples: overdrive into a speaker-cabinet filter, with delay and reverb.
   Voiced presets the riff picks itself — Clean (the CAGED course), Crunch (Blackmore, early Sabbath), Lead with
   delay (Gilmour), High gain (Tool, Malmsteen), Brown (Eddie) — plus a Drive knob in the View menu.
9. **The Notebook.** Write a riff as engraved tab, the way Guitar Pro and Songsterr write it: a cursor on the
   beats, frets typed or tapped on the neck, each beat a length, marks for the techniques. Hear it back through
   the amp, keep it on this device. (Asked for on 2026-12-01, with a Songsterr tab as the model: its layout, in
   our own ink and rules.)
10. **Nav.** Rock Steps 1–7 are the frets on the neck. The tools stay at five: CAGED ▾ (its five steps and the
    Explorer), Scales ▾ (patterns, finder), Notebook, Practice ▾ (Routine, Train), Tuner. Home leads to the next
    rock step. `/learn/1–5` redirect to `/caged/1–5`; CAGED progress carries over.
11. **Built in slices.** Slice 1 is the foundations (amp, riff player, tunings, nav) and all of Step 1. The user
    plays it and gives feedback before Steps 2–7 are built, one or two per round. Every push is asked first.

## The steps and their riffs

| Step                               | Riffs                                                                                                | Hands                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1. Power chords and palm muting    | Speed King, Into the Fire (Deep Purple, In Rock); Paranoid, Iron Man (Black Sabbath)                 | Palm-muted eighths and gallops against the click |
| 2. Single-note riffs               | Black Night (Deep Purple); Beat It main riff (Michael Jackson, E♭); Black or White (Michael Jackson) | Alternate picking, string skipping               |
| 3. Pentatonic across the neck      | Child in Time solo (In Rock); Money solo (Pink Floyd); Paranoid solo                                 | Joining the boxes, position shifts               |
| 4. Bends and vibrato               | Breathe, Time (The Dark Side of the Moon); Echoes (Meddle); Dogs (Animals)                           | Bends to pitch by ear, vibrato                   |
| 5. Odd meters                      | Money in 7/4 (Pink Floyd); Schism, Forty Six & 2 (Tool, drop D)                                      | Counting 5, 7 and mixed bars                     |
| 6. Harmonic minor and neoclassical | Black Star, Far Beyond the Sun (Yngwie Malmsteen)                                                    | Legato, economy picking, small sweeps            |
| 7. Tapping and Eddie's tricks      | Eruption tapping section, Ain't Talkin' 'bout Love (Van Halen); Beat It solo                         | Tapping, hammer-ons from nowhere                 |

Candidates for later: Dirty Diana, Give In to Me (Step 4); the Highway Star solo as a bridge into Step 6.

## How it is built

### Riffs are data

`src/rock/riffs/*.ts` holds one file per step. A riff is plain data, so a wrong note is a one-line fix:

```ts
interface Riff {
  id: string; // 'paranoid'
  song: string; // 'Paranoid'
  artist: string; // 'Black Sabbath'
  album: string; // 'Paranoid'
  tuning: TuningId; // 'E' | 'Eb' | 'dropD'
  tone: ToneId; // 'clean' | 'crunch' | 'lead' | 'high' | 'brown'
  bpm: number; // the record's tempo
  meter: [number, number]; // [4, 4], [7, 4] …
  bars: string[]; // one tab line per bar, in sixteenths (see below)
  note?: string; // what to listen for
}
```

A bar is a list of events on a sixteenth-note grid — `{ at, len, notes: [{ s, f, x?, h?, sl?, bend?, vib?, tie?
}], mute? }`, with `at` and `len` in sixteenths. A small parser turns compact tab text into these, and a unit test
checks every riff (frets in range, bars fill the meter, nothing overlaps on one string).

A token is the notes, a slash and a length: `E7p/8` a power chord on the low E at the 7th fret, an eighth;
`E7P/4` with the octave; `mE0/16` palm-muted; `A5+D7/8.` two notes, a dotted eighth; `r/8` a rest. A token with
no length takes the one before. After a fret come its marks: `h` hammer-on or pull-off to the next note on the
string, `s` slide to it legato (not picked there), `S` slide to it and pick it on arrival (a shift slide), `b1`/`b2`/`b3` bend a half, whole or step and a half, `~` vibrato, `t` tied from the note
before; `Ax` is a dead note (no fret, no marks). Playback follows the marks: a hammer-on or legato slide isn't picked
again, its pitch moves on the same string (a step, or a glide that eases in and out, the note it lands on taking
over with no pick in it, a little louder than the string had faded to); a shift slide glides the same way and the note it
reaches is picked; a bend rises over the first
half of the note; vibrato shakes it.

### Tunings

`src/theory/tuning.ts` gains `TUNINGS` (E standard, E♭ standard, drop D) with their open-string MIDI notes.
Riffs play from their own tuning. A pref, `ebGuitar: 'E' | 'Eb'`, says how the player's guitar is tuned for E♭
songs: the shapes stay, the pitch the app plays follows. The Tuner gains a tuning choice and opens on the one a
riff asks for (`/tuner?tuning=dropD`).

### The amp

`src/audio/amp.ts`: the guitar bus runs through a pre-EQ, a `WaveShaperNode` (soft clip, asymmetric for
Crunch and Brown), a speaker-cabinet filter (high-pass ~90 Hz, presence peak, low-pass ~5 kHz), a delay (Lead)
and the existing reverb. Presets set curve, gain, EQ and delay; the Drive knob scales the gain. The CAGED
course and every existing page stay on Clean. The Karplus-Strong voices are rendered longer and brighter for
driven presets, and palm-muted notes are rendered short and dark.

### The riff player

`src/rock/RiffPlayer.tsx` loops a riff on the existing Transport (`startLoop`), on a sixteenth grid, with the
count-in and the click. It shows the tab engraved (`src/rock/TabScore.tsx`, laid out by `src/rock/score.ts`):
staff lines with the frets on them, the rhythm in stems and beams under the staff, bar numbers, the time
signature and tempo, chord names, and the marks drawn as tab draws them (arcs for hammer-ons and ties, a line
for a slide, with an arc over it too when it is legato, an arrow and its amount for a bend, a wave for vibrato, P.M. and a dashed line). Bars wrap into
lines as wide as the page, each beat given room by its length. The beat playing is a soft band laid over the
staff, so nothing under it moves; when it goes to a line out of sight, the page follows. It lights the
notes on the existing `Fretboard`. Controls: play/stop, the tempo ladder (60 / 75 / 90 / 100 %), "Ticked it
clean" for the current rung, loop a bar range, and "Listen to the original".

### Progress

`Progress` gains `rock: { ladder: Record<riffId, 0–4>, notebook: number }` and `steps` accepts `rock-1 … rock-7`.
A rock step is done when every riff in it has ladder 4 and the Notebook holds at least one riff written in that
step. Ticked drills become review items (`drill:<id>`) for the Routine and Train, scheduled with the existing
Leitner boxes, their tempo rising a rung each clean review.

### The Notebook

`src/rock/Notebook.tsx`, on the model in `src/rock/beats.ts`: a riff is bars of beats, each beat a length
(whole to sixteenth, plain or dotted) holding the notes picked there, or a rest. A bar always adds up to its
meter: a shorter beat leaves rests behind it, a longer one takes only the rests after it, up to the bar line. A
note written into a rest takes the length last chosen, and the rest is split around it.

- Writing: the cursor is a beat and a string. Digits type a fret on the string (two quickly for 10–24); the neck
  taps a power chord (or one note) into the beat and moves on, or stays to build a chord.
- The toolbar and its keys: lengths (− and +, `.` for dotted, R for a rest); P.M., X dead note, H/P, Slide (S again: legato, picked, off), Bend
  (B again for ½, full, 1½), Vibrato, Tie; Undo and Redo (100 steps). Ctrl+C and Ctrl+V copy a bar over another.
  The buttons name their keys, and a Keys list under the tab has them all.
- Bars: add, repeat, copy, paste over, delete; up to 16. Time: 4/4, 3/4, 5/4, 6/8, 7/4 or 7/8; changing it rebars
  the beats, tying those cut by the new bar lines.
- For screen readers the tab is a list box of beats ("Bar 1, beat 2 and: G5, an eighth: …"), the score itself
  hidden; the status line under it says the same for everyone.
- "Type it instead" shows the riff as tokens to edit, checked before it replaces the tab.
- Play the whole riff or the bar under the cursor on a loop. Save keeps name, step, tuning, tone, tempo, meter
  and the bars as tokens, in IndexedDB beside progress, and included in Export. Copy the tab puts plain-text tab
  and the tokens on the clipboard.

### Routes and nav

- `/rock/1–7` the rock steps; `/` goes to the next unfinished rock step.
- `/caged/1–5` the CAGED steps (today's `/learn/1–5`, which redirect there).
- `/notebook`.
- Nav: Steps 1–7 on the frets; tools CAGED ▾ (Steps 1–5, Explorer), Scales ▾, Notebook, Practice ▾
  (Routine, Train), Tuner. One `NavMenu` (src/ui/NavMenu.tsx) gives every drop-down its floating menu (wide)
  and fold (drawer). On wide screens the steps are numbered pearls only, so the tools fit from 1280 px.
- The Routine adds a 2-minute Hands warm-up when a ticked rock drill is due again (`hands:<id>` review keys).

### Slices

1. Foundations and Step 1: tunings, amp presets, riff player, progress, Notebook, nav and routes, Step 1
   (Speed King, Into the Fire, Paranoid, Iron Man; palm-mute and gallop drills). Unit and Playwright tests,
   design doc updated. Then the user plays it.
2. Steps 2 and 3.
3. Steps 4 and 5.
4. Steps 6 and 7.
