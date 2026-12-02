import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AMP } from '../audio/amp';
import { engine } from '../audio/engine';
import { NEUTRAL, NEUTRAL_ROOT } from '../fretboard/build';
import { Fretboard, type DotSpec } from '../fretboard/Fretboard';
import { LADDER_PCT } from '../store/criteria';
import { useProgress, useUi } from '../store/app';
import { Check, NextLink, Seg, StepPlan } from '../ui/controls';
import { noteName } from './describe';
import { playEvent, playRiff } from './play';
import { powerChord } from './riff';
import { listenHref, RiffPlayer } from './RiffPlayer';
import { ROCK_STEPS, type RockStep as Step } from './steps';

function RockHead({ step }: { step: Step }) {
  const just = useUi((u) => u.justCompleted.includes('rock-' + step.n));
  const next = ROCK_STEPS[step.n];
  return (
    <header className="lesson-head">
      <p className="step-n">Step {step.n} of 7</p>
      <h1 tabIndex={-1}>{step.title}</h1>
      <p className="lede">{LEDE[step.n]}</p>
      {just ? (
        <div className="callout good">
          <p>
            <strong>Step {step.n} complete, +50 XP.</strong>{' '}
            {next ? <Link to={`/rock/${next.n}`}>Go on to Step {next.n}</Link> : null}
          </p>
        </div>
      ) : null}
    </header>
  );
}

const LEDE: Record<number, string> = {
  1: 'Two notes and a palm: the sound under Sabbath, Purple and every metal band since. Learn the shape that moves anywhere on the neck, mute it into a chug, and play two riffs everyone knows.',
  2: 'Riffs played one note at a time, with alternate picking and string skipping.',
  3: 'The pentatonic boxes you know, joined across the whole neck, the way Blackmore, Iommi and Gilmour solo.',
  4: 'Bending a string to an exact note, and making it sing with vibrato: Gilmour on Dark Side, Meddle and Animals.',
  5: 'Riffs in 7, in 5 and in bars that change length: Money and Tool.',
  6: 'The scale that makes Malmsteen sound like Bach, and the picking that makes it fast.',
  7: 'Tapping, hammer-ons from nowhere, and the rest of what Eddie brought to the guitar.',
};

/** A section of the step: its number in the order the page is used, and a heading. */
function Part({ n, title, children, id }: { n: number; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="rock-part" aria-labelledby={`part-${n}`} id={id}>
      <h2 id={`part-${n}`} className="rock-part-title">
        <span className="rock-part-n" aria-hidden="true">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Coming({ step }: { step: Step }) {
  return (
    <>
      <RockHead step={step} />
      <section className="callout" aria-label="Coming next">
        <p>
          <strong>This step is being written.</strong> It follows the same six parts as Step 1, built on these songs:
        </p>
        <ul className="list-disc">
          {[...step.riffs.map((r) => `${r.song}, ${r.part.toLowerCase()} (${r.artist})`), ...step.planned].map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <p>
          Until then, <Link to="/rock/1">Step 1</Link> is ready, and the <Link to="/caged/1">CAGED course</Link> builds
          the neck knowledge the later steps lean on.
        </p>
      </section>
    </>
  );
}

const PAD_KEYS: Record<'E' | 'G', { name: string; root: number; frets: number[] }> = {
  E: { name: 'E minor', root: 0, frets: [0, 3, 5, 6, 7, 10, 12, 15] },
  G: { name: 'G minor', root: 3, frets: [1, 3, 6, 8, 9, 10, 13, 15] },
};

/**
 * Make it yours: the low E string with a key's minor pentatonic and its blue note marked. Every tap is a power chord
 * on that root, so any order of taps is a riff in the key.
 */
function PowerPad() {
  const [key, setKey] = useState<'E' | 'G'>('E');
  const [mute, setMute] = useState(true);
  const [octave, setOctave] = useState(true);
  const k = PAD_KEYS[key];
  const blue = (k.root + 6) % 12;
  const dots: DotSpec[] = k.frets.map((f) => {
    const n = noteName({ s: 0, f }, 'E');
    const isRoot = f % 12 === k.root % 12;
    const isBlue = f % 12 === blue;
    return {
      s: 0,
      f,
      colors: [isRoot ? NEUTRAL_ROOT : NEUTRAL],
      root: isRoot,
      ring: isBlue,
      label: n,
      desc: isRoot ? `${n}, the root` : isBlue ? `${n}, the blue note` : `${n}, in the pentatonic`,
    };
  });
  const play = (f: number) => {
    const notes = powerChord(0, f, octave);
    playEvent({ at: 0, len: mute ? 2 : 8, bar: 0, notes, mute }, 'E', engine.now() + 0.01, 0.12);
  };
  return (
    <div className="bench">
      <div className="toolbar">
        <Seg
          label="Key"
          value={key}
          onChange={setKey}
          options={[
            ['E', 'E minor'],
            ['G', 'G minor'],
          ]}
        />
        <Check checked={mute} onChange={setMute}>
          Palm mute
        </Check>
        <Check checked={octave} onChange={setOctave}>
          Add the octave
        </Check>
      </div>
      <Fretboard
        from={0}
        to={15}
        cw={46}
        dots={dots}
        onCell={(s, f) => (s === 0 && k.frets.includes(f) ? play(f) : engine.playOne(s, f))}
        label={`Power chords in ${k.name} on the low E string`}
      />
      <p className="muted">
        Tap a marked fret for a power chord on it. The ringed one is the blue note, the ♭5. Start the metronome in the
        top bar and improvise: root, root, somewhere else, back to the root.
      </p>
    </div>
  );
}

function Step1Why() {
  const g5: DotSpec[] = powerChord(0, 3, true).map((n, i) => ({
    s: n.s,
    f: n.f,
    colors: [i === 1 ? NEUTRAL : NEUTRAL_ROOT],
    root: i !== 1,
    label: ['R', '5', 'R'][i],
    desc: ['G, the root', 'D, the 5th', 'G, the root an octave up'][i],
  }));
  return (
    <div className="rock-why">
      <div className="rock-why-text">
        <p>
          A power chord is a root and its 5th, seven half steps up, with the root again an octave on top if you like.
          There is no 3rd, so it is neither major nor minor. That is why it stays clear under distortion, where a full
          chord turns to mud.
        </p>
        <p>
          The shape is the same everywhere on the low E string, so a riff is just the root moving. Both riffs here move
          it through a minor pentatonic with one extra note, the ♭5, the blue note. Smoke on the Water walks G, B♭ and
          C, and grinds through D♭ on the way. Iron Man stays in B minor: B, D, E, then G and F♯.
        </p>
        <p>
          The palm mute is the other half of the sound. Rest the edge of your picking hand on the strings just where
          they leave the bridge. Too far toward the neck and the notes die; too far back and nothing mutes.
        </p>
      </div>
      <Fretboard from={0} to={6} cw={64} dots={g5} label="G5, a power chord: root, 5th and octave" />
    </div>
  );
}

export default function RockStep({ n }: { n: number }) {
  const step = ROCK_STEPS[n - 1]!;
  const ladder = useProgress((p) => p.rock.ladder);
  const notebook = useProgress((p) => p.rock.notebook);
  const mine = useMemo(() => notebook.filter((r) => r.step === n), [notebook, n]);
  // The step's own tone, so the neck sounds like the riffs; every other page plays clean.
  const tone = step.riffs[0]?.tone ?? 'clean';
  useEffect(() => {
    engine.setTone(tone);
    return () => engine.setTone('clean');
  }, [tone]);

  if (!step.ready) return <Coming step={step} />;
  const full = LADDER_PCT.length;

  return (
    <>
      <RockHead step={step} />
      <StepPlan
        tasks={[
          {
            title: 'Warm up your hands',
            detail: 'Climb each drill up its tempo ladder. Ticked drills come back in your daily routine.',
          },
          {
            title: 'Play each riff at the record’s tempo',
            detail:
              'Loop it slow, tick the rung once it is clean, and climb: 60, 75, 90 and finally 100% of the record’s tempo. If a riff is already easy, start on a faster rung: ticking it counts the slower ones too.',
            done: step.riffs.every((r) => (ladder[r.id] ?? 0) >= full),
            progress: (
              <ul className="pchips" aria-label="Riffs at the record's tempo">
                {step.riffs.map((r) => {
                  const ok = (ladder[r.id] ?? 0) >= full;
                  return (
                    <li key={r.id} className={`pchip${ok ? ' done' : ''}`}>
                      {r.song}
                      <span className="sr-only">{ok ? ' done' : ` ${ladder[r.id] ?? 0} of ${full} rungs`}</span>
                    </li>
                  );
                })}
              </ul>
            ),
          },
          {
            title: 'Write a riff of your own',
            detail: 'Save it in the Notebook for this step.',
            done: mine.length > 0,
          },
        ]}
      />
      <Part n={1} title="Hear it">
        <p>
          Everything here plays through the {AMP[tone].name.toLowerCase()} tone, voiced for{' '}
          {AMP[tone].for.replace(', ', ' and ')}. Turn the Drive knob under View for more or less grit.
        </p>
        <ul className="hear-list">
          {step.riffs.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="btn"
                onClick={() => void playRiff({ id: 'rock:' + r.id, label: r.song, riff: r, bpm: r.bpm, once: true })}
              >
                Hear {r.song}
              </button>
              <span>
                {r.artist}, {r.album}.{' '}
                <a href={listenHref(r)} target="_blank" rel="noreferrer">
                  Listen to the original
                </a>
              </span>
            </li>
          ))}
        </ul>
      </Part>
      <Part n={2} title="Hands" id="hands">
        {step.drills.map((d) => (
          <RiffPlayer key={d.id} riff={d} kind="drill" />
        ))}
      </Part>
      <Part n={3} title="Play it">
        {step.riffs.map((r) => (
          <RiffPlayer key={r.id} riff={r} kind="riff" />
        ))}
        {step.planned.length ? (
          <p className="muted">
            Still to be written in, once their tab is checked: {step.planned.join(', ')}. If you know one of them, tab
            it in the <Link to="/notebook">Notebook</Link> and send it over.
          </p>
        ) : null}
      </Part>
      <Part n={4} title="Why it works">
        {n === 1 ? <Step1Why /> : null}
      </Part>
      <Part n={5} title="Make it yours">
        {n === 1 ? <PowerPad /> : null}
      </Part>
      <Part n={6} title="Write one">
        <p>
          {n === 1
            ? 'Write a two-bar riff in E or G: power chords on the low E string only, at least one palm-muted chug, and the blue note somewhere on the way. Iron Man slides its chords along the low E string; Smoke on the Water leans on the blue note.'
            : ''}
        </p>
        <p>
          <Link className="btn primary" to={`/notebook?new=1&step=${n}`}>
            Write it in the Notebook
          </Link>
        </p>
        {mine.length ? (
          <ul className="list-disc">
            {mine.map((r) => (
              <li key={r.id}>
                <Link to={`/notebook?open=${r.id}`}>{r.name}</Link>
              </li>
            ))}
          </ul>
        ) : null}
      </Part>
      {ROCK_STEPS[n] ? (
        <NextLink to={`/rock/${n + 1}`}>
          Step {n + 1}, {ROCK_STEPS[n]!.short.toLowerCase()}
        </NextLink>
      ) : null}
    </>
  );
}
