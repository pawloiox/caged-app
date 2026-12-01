import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AMP } from '../audio/amp';
import { engine } from '../audio/engine';
import { usePlayer } from '../audio/transport';
import { NEUTRAL, NEUTRAL_ROOT } from '../fretboard/build';
import { Fretboard, type DotSpec } from '../fretboard/Fretboard';
import { LADDER_PCT } from '../store/criteria';
import { announce, tickRung, toast, useProgress } from '../store/app';
import { TUNINGS } from '../theory/tuning';
import { Seg } from '../ui/controls';
import { chordName, noteName } from './describe';
import { playEvent, playRiff, stopRiff, ebShift, type Playhead } from './play';
import { barLen, fretSpan, riffEvents, asciiTab, type Riff } from './riff';
import { describeEvents } from './describe';
import { TabScore } from './TabScore';

/** Where to hear the record itself: a search, so nothing is embedded or copied. */
export const listenHref = (r: Pick<Riff, 'song' | 'artist'>): string =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${r.artist} ${r.song}`)}`;

/** The tempo of a rung of the ladder (1–4), rounded to a whole BPM. */
export const rungBpm = (bpm: number, rung: number): number => Math.round((bpm * LADDER_PCT[rung - 1]!) / 100);

/** The sixteenth playing now, from the last beat's anchor and the audio clock, redrawn every frame while it plays. */
function usePlayhead(anchor: Playhead | null, playing: boolean, offset: number, total: number): number | null {
  const [pos, setPos] = useState<number | null>(null);
  useEffect(() => {
    if (!playing || !anchor) {
      setPos(null);
      return;
    }
    let raf = 0;
    const tick = () => {
      const k = anchor.pos + Math.floor(Math.max(0, engine.now() - anchor.time) / anchor.s16);
      setPos(offset + (k % total));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [anchor, playing, offset, total]);
  return pos;
}

/**
 * One riff or drill: hear it, see it as tab and on the neck, loop it at a rung of the tempo ladder, and tick the
 * rung once it is clean. Every rung is open, so a part that is already easy can start higher: ticking a rung counts
 * the slower ones as clean too, and moves the loop up to the next. The last rung is the record's own tempo.
 */
export function RiffPlayer({ riff, kind }: { riff: Riff; kind: 'riff' | 'drill' }) {
  const id = 'rock:' + riff.id;
  const best = useProgress((p) => p.rock.ladder[riff.id] ?? 0);
  const [rung, setRung] = useState(() => Math.min(LADDER_PCT.length, best + 1));
  const [loop, setLoop] = useState<number>(-1);
  const [anchor, setAnchor] = useState<Playhead | null>(null);
  const playing = usePlayer((p) => p.id === id);
  const heading = useId();
  const events = useMemo(() => riffEvents(riff), [riff]);
  const bl = barLen(riff.meter);
  const from = loop < 0 ? 0 : loop;
  const to = loop < 0 ? riff.bars.length - 1 : loop;
  const pos = usePlayhead(anchor, playing, from * bl, (to - from + 1) * bl);
  const bpm = rungBpm(riff.bpm, rung);
  const tuning = TUNINGS[riff.tuning];
  const allDone = best >= LADDER_PCT.length;
  const playBtn = useRef<HTMLButtonElement>(null);

  // A rung ticked elsewhere (another tab, an import) moves the ladder on here too.
  useEffect(() => setRung((r) => Math.max(r, Math.min(LADDER_PCT.length, best + 1))), [best]);
  useEffect(() => () => stopRiff(id), [id]);

  const start = (atBpm: number, once = false) =>
    void playRiff({
      id,
      label: `${riff.song}${kind === 'riff' ? `, ${riff.artist}` : ''} at ${atBpm} BPM`,
      riff,
      bpm: atBpm,
      from,
      to,
      once,
      onBeat: setAnchor,
      onStop: () => setAnchor(null),
    }).then((ok) => ok || toast("This browser can't play sound."));

  const toggle = () => (playing ? stopRiff(id) : start(bpm));

  const tick = () => {
    tickRung(riff.id, rung, kind === 'drill');
    const msg =
      rung >= LADDER_PCT.length
        ? `${riff.song}: clean at ${kind === 'riff' ? "the record's tempo" : 'full speed'}, ${bpm} BPM.`
        : `${riff.song}: clean at ${bpm} BPM. Next rung: ${rungBpm(riff.bpm, rung + 1)} BPM.`;
    toast(msg);
    announce(msg);
    if (rung < LADDER_PCT.length) {
      setRung(rung + 1);
      if (playing) start(rungBpm(riff.bpm, rung + 1));
    }
  };

  // On the neck: every place the riff goes, faint, and what is sounding now, bright, with its root marked.
  const [lo, hi] = fretSpan(events);
  const now = pos == null ? null : events.find((e) => e.at <= pos && pos < e.at + e.len && e.notes.length);
  const dots = useMemo(() => {
    const seen = new Map<string, DotSpec>();
    for (const e of events)
      for (const n of e.notes)
        seen.set(`${n.s}:${n.f}`, {
          s: n.s,
          f: n.f,
          colors: [NEUTRAL],
          dim: true,
          label: noteName(n, riff.tuning),
          desc: `${noteName(n, riff.tuning)}, in the riff`,
        });
    return seen;
  }, [events, riff.tuning]);
  const shown: DotSpec[] = [...dots.values()].map((d) => {
    const hit = now?.notes.find((n) => n.s === d.s && n.f === d.f);
    if (!hit) return d;
    const root = now!.notes[0]!.s === d.s;
    return { ...d, dim: false, colors: [root ? NEUTRAL_ROOT : NEUTRAL], root, desc: `${d.label}, playing now` };
  });

  const copy = () => {
    const text = [`${riff.song} (${riff.artist}), ${riff.part}`, ...asciiTab(events, riff.bars.length, bl)].join('\n');
    void navigator.clipboard?.writeText(text).then(
      () => toast('Tab copied'),
      () => toast("The tab couldn't be copied in this browser."),
    );
  };

  return (
    <section className={`riff riff-${kind}`} aria-labelledby={heading}>
      <header className="riff-head">
        <h3 id={heading} className="riff-title">
          {riff.song}
          <span className="riff-part">{riff.part}</span>
        </h3>
        {kind === 'riff' ? (
          <p className="riff-meta">
            {riff.artist}, from {riff.album}.{' '}
            <a href={listenHref(riff)} target="_blank" rel="noreferrer">
              Listen to the original
            </a>
          </p>
        ) : null}
        <p className="riff-meta">
          {AMP[riff.tone].name} tone, {riff.bpm} BPM, in <Link to={`/tuner?tuning=${riff.tuning}`}>{tuning.say}</Link>
          {ebShift(riff.tuning) ? ' (played a half step up, for your guitar in standard E)' : ''}.
        </p>
      </header>
      <p className="riff-note">{riff.note}</p>
      {riff.unchecked ? (
        <p className="riff-unchecked muted">
          Written from memory and not yet checked against the record. If a note sounds wrong, copy the tab and say what
          to change.
        </p>
      ) : null}
      <figure className="tab" aria-label={`${riff.song} as tab`}>
        <p className="sr-only">
          {riff.song} as tab: {describeEvents(events, riff.tuning)}.
        </p>
        <TabScore
          events={events}
          bars={riff.bars.length}
          meter={riff.meter}
          tuning={riff.tuning}
          bpm={riff.bpm}
          pos={pos}
        />
      </figure>
      <Fretboard
        from={Math.max(0, lo - 1)}
        to={Math.max(lo + 4, hi + 1)}
        cw={56}
        dots={shown}
        onCell={(s, f) =>
          playEvent({ at: 0, len: 4, bar: 0, notes: [{ s, f }] }, riff.tuning, engine.now() + 0.02, 0.15)
        }
        label={`${riff.song} on the neck${now ? `: ${chordName(now.notes, riff.tuning)} now` : ''}`}
      />
      <div className="toolbar">
        <Seg
          label="Tempo ladder"
          value={rung}
          onChange={(r) => {
            setRung(r);
            if (playing) start(rungBpm(riff.bpm, r));
          }}
          options={LADDER_PCT.map((pct, i) => [
            i + 1,
            <span key={pct} className="rung">
              {best > i ? <span aria-hidden="true">✓ </span> : null}
              {rungBpm(riff.bpm, i + 1)}
              <span className="rung-pct"> ({pct}%)</span>
              {best > i ? <span className="sr-only"> ticked</span> : null}
            </span>,
          ])}
        />
        {riff.bars.length > 1 ? (
          <Seg
            label="Loop"
            value={loop}
            onChange={(v) => {
              setLoop(v);
              if (playing) stopRiff(id);
            }}
            options={[[-1, 'Every bar'], ...riff.bars.map((_, i) => [i, `Bar ${i + 1}`] as const)]}
          />
        ) : null}
      </div>
      <div className="actions">
        <button ref={playBtn} type="button" className="btn primary" onClick={toggle} aria-pressed={playing}>
          {playing ? 'Stop' : `Loop it at ${bpm} BPM`}
        </button>
        {kind === 'riff' ? (
          <button type="button" className="btn" onClick={() => start(riff.bpm, true)}>
            Hear it at {riff.bpm} BPM
          </button>
        ) : null}
        <button type="button" className="btn" onClick={tick} disabled={best >= rung}>
          {best >= rung ? `Ticked at ${bpm} BPM` : `I played it clean at ${bpm} BPM`}
        </button>
        <button type="button" className="btn ghost" onClick={copy}>
          Copy the tab
        </button>
      </div>
      {allDone ? (
        <p className="feedback ok">✓ Clean at {kind === 'riff' ? "the record's tempo" : 'full speed'}.</p>
      ) : null}
    </section>
  );
}
