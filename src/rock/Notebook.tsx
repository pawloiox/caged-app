import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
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
import { chordName, noteName } from './describe';
import { playEvent, playRiff, stopRiff, type Playhead } from './play';
import { asciiTab, checkRiff, powerChord, riffEvents, type RiffNote } from './riff';
import { NB_BAR, barsToSlots, emptySlots, regrid, slotsToBars, type Slot } from './slots';
import { ROCK_STEPS } from './steps';
import { TabNames, useFollowCol } from './TabView';

const PLAY_ID = 'notebook';
const TONES: ToneId[] = ['clean', 'crunch', 'lead', 'high', 'brown'];
const TUNING_IDS: TuningId[] = ['E', 'Eb', 'dropD'];

interface Draft {
  id: string;
  name: string;
  step: number | null;
  tuning: TuningId;
  tone: ToneId;
  bpm: number;
  grid: 1 | 2;
  slots: Slot[];
  created: number;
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
    grid: 2,
    slots: emptySlots(2, 2),
    created: Date.now(),
  };
}

function fromSaved(r: NotebookRiff): Draft {
  try {
    const { slots, grid } = barsToSlots(r.bars, r.tuning);
    return { ...r, slots, grid };
  } catch {
    return { ...r, slots: emptySlots(2, 2), grid: 2 };
  }
}

const sameNotes = (a: readonly RiffNote[], b: readonly RiffNote[]) =>
  a.length === b.length && a.every((n) => b.some((m) => m.s === n.s && m.f === n.f));

/**
 * The Notebook: write riffs of your own as tab, on a grid of eighths or sixteenths, by tapping the neck or typing the
 * same tokens the course's riffs use. Hear them back through the amp, and keep them on this device.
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
  const [cursor, setCursor] = useState(0);
  const [pc, setPc] = useState(true);
  const [octave, setOctave] = useState(false);
  const [anchor, setAnchor] = useState<Playhead | null>(null);
  const playing = usePlayer((p) => p.id === PLAY_ID);
  const bars = useMemo(() => slotsToBars(draft.slots, draft.grid), [draft.slots, draft.grid]);
  const [typed, setTyped] = useState<string | null>(null);
  const [typedErr, setTypedErr] = useState<string[]>([]);
  const isSaved = saved.some((r) => r.id === draft.id);
  const stored = saved.find((r) => r.id === draft.id);
  const dirty =
    !stored ||
    stored.name !== draft.name ||
    stored.step !== draft.step ||
    stored.tuning !== draft.tuning ||
    stored.tone !== draft.tone ||
    stored.bpm !== draft.bpm ||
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
    setCursor(0);
    setTyped(null);
    setTypedErr([]);
  }

  const set = (patch: Partial<Draft>) => {
    if (playing && ('slots' in patch || 'bpm' in patch || 'tuning' in patch)) stopRiff(PLAY_ID);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const setSlot = (i: number, s: Slot) => set({ slots: draft.slots.map((x, j) => (j === i ? s : x)) });
  const per = NB_BAR / draft.grid;
  const barCount = draft.slots.length / per;

  // Tap the neck: the note (or a power chord on it) goes into the slot under the cursor and the cursor moves on.
  // Tapping exactly what is already there takes it out again.
  const tap = (s: number, f: number) => {
    const add = pc && s <= 4 ? powerChord(s, f, octave, draft.tuning) : [{ s, f }];
    const cur = draft.slots[cursor]!;
    const notes = sameNotes(cur.notes, add) ? [] : pc ? add : [...cur.notes.filter((n) => n.s !== s), ...add];
    setSlot(cursor, { ...cur, notes });
    if (notes.length)
      playEvent({ at: 0, len: 4, bar: 0, notes, mute: cur.mute }, draft.tuning, engine.now() + 0.01, 0.12);
    if (notes.length && pc) setCursor(Math.min(draft.slots.length - 1, cursor + 1));
  };

  const grid = (g: 1 | 2) => {
    if (g === draft.grid) return;
    set({ grid: g, slots: regrid(draft.slots, draft.grid, g) });
    setCursor((c) => (g === 1 ? c * 2 : Math.floor(c / 2)));
  };
  const addBar = () => barCount < 8 && set({ slots: [...draft.slots, ...emptySlots(1, draft.grid)] });
  const dropBar = () => {
    if (barCount <= 1) return;
    set({ slots: draft.slots.slice(0, -per) });
    setCursor((c) => Math.min(c, draft.slots.length - per - 1));
  };

  const keys = (e: KeyboardEvent) => {
    const go = (i: number) => {
      e.preventDefault();
      setCursor(Math.max(0, Math.min(draft.slots.length - 1, i)));
    };
    if (e.key === 'ArrowRight') go(cursor + 1);
    else if (e.key === 'ArrowLeft') go(cursor - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(draft.slots.length - 1);
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      setSlot(cursor, { notes: [], mute: false });
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      setSlot(cursor, { ...draft.slots[cursor]!, mute: !draft.slots[cursor]!.mute });
    }
  };

  const riff = { bars, tuning: draft.tuning, meter: [4, 4] as [number, 4], tone: draft.tone };
  const toggle = () =>
    playing
      ? stopRiff(PLAY_ID)
      : void playRiff({
          id: PLAY_ID,
          label: `${draft.name} at ${draft.bpm} BPM`,
          riff,
          bpm: draft.bpm,
          onBeat: setAnchor,
          onStop: () => setAnchor(null),
        }).then((ok) => ok || toast("This browser can't play sound."));

  // The slot playing now, from the last beat and the audio clock.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!playing || !anchor) {
      setNow(null);
      return;
    }
    let raf = 0;
    const total = draft.slots.length * draft.grid;
    const tick = () => {
      const k = anchor.pos + Math.floor(Math.max(0, engine.now() - anchor.time) / anchor.s16);
      setNow(Math.floor((k % total) / draft.grid));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [anchor, playing, draft.slots.length, draft.grid]);

  // The tab follows the slot playing, or the cursor while it is still.
  const gridRef = useRef<HTMLDivElement>(null);
  useFollowCol(gridRef, now ?? cursor);

  const save = () => {
    const name = draft.name.trim() || 'Untitled riff';
    saveNotebookRiff({
      id: draft.id,
      name,
      step: draft.step,
      tuning: draft.tuning,
      tone: draft.tone,
      bpm: draft.bpm,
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
    const ev = riffEvents(riff);
    const text = [
      `${draft.name}, in ${TUNINGS[draft.tuning].say}, ${draft.bpm} BPM`,
      ...asciiTab(ev, bars.length, NB_BAR),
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
      ? checkRiff({ bars: lines, tuning: draft.tuning, meter: [4, 4] })
      : ['Write at least one bar.'];
    if (lines.length > 8) problems.push('Eight bars at most.');
    setTypedErr(problems);
    if (problems.length) return;
    const { slots, grid: g } = barsToSlots(lines, draft.tuning);
    set({ slots, grid: g });
    setCursor(0);
    setTyped(null);
  };

  const names = tabNames(draft.tuning);
  const cur = draft.slots[cursor]!;
  const used = new Map<string, DotSpec>();
  for (const s of draft.slots)
    for (const n of s.notes)
      used.set(`${n.s}:${n.f}`, {
        s: n.s,
        f: n.f,
        colors: [NEUTRAL],
        dim: true,
        label: noteName(n, draft.tuning),
        desc: `${noteName(n, draft.tuning)}, in the riff`,
      });
  for (const n of cur.notes)
    used.set(`${n.s}:${n.f}`, {
      s: n.s,
      f: n.f,
      colors: [n.s === cur.notes[0]!.s ? NEUTRAL_ROOT : NEUTRAL],
      root: n.s === cur.notes[0]!.s,
      label: noteName(n, draft.tuning),
      desc: `${noteName(n, draft.tuning)}, in the selected slot`,
    });
  const slotName = (i: number) => {
    const b = Math.floor(i / per);
    const k = (i % per) * draft.grid;
    const beat = Math.floor(k / 4) + 1;
    const sub = k % 4;
    return `Bar ${b + 1}, beat ${beat}${sub === 0 ? '' : sub === 2 ? ' and' : sub === 1 ? ' e' : ' a'}`;
  };
  const slotDesc = (s: Slot) =>
    s.notes.length
      ? `${s.mute ? 'palm-muted ' : ''}${chordName(s.notes, draft.tuning)}: ${s.notes.map((n) => `${names[n.s]} ${n.f}`).join(', ')}`
      : 'empty';

  return (
    <>
      <PageHead
        title="Notebook"
        lede="Your own riffs, written as tab. Tap the neck to put notes in, hear them through the amp, and keep them on this device."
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
          </div>
          <div className="toolbar">
            <Seg
              label="Tuning"
              value={draft.tuning}
              onChange={(t) => set({ tuning: t })}
              options={TUNING_IDS.map((t) => [t, TUNINGS[t].short] as const)}
            />
            <Seg
              label="Tone"
              value={draft.tone}
              onChange={(t) => set({ tone: t })}
              options={TONES.map((t) => [t, AMP[t].name] as const)}
            />
            <Seg
              label="Grid"
              value={draft.grid}
              onChange={grid}
              options={[
                [2, 'Eighths'],
                [1, 'Sixteenths'],
              ]}
            />
          </div>

          <div className="tab-wrap">
            <TabNames names={names} />
            <div
              ref={gridRef}
              className="nb-grid"
              role="listbox"
              aria-label={`Slots, ${draft.grid === 2 ? 'eighths' : 'sixteenths'}. Arrows move, M palm-mutes, Delete clears.`}
              aria-activedescendant={`nb-slot-${cursor}`}
              tabIndex={0}
              onKeyDown={keys}
            >
              {Array.from({ length: barCount }, (_, b) => (
                <div key={b} className="tab-bar" style={{ ['--cols' as string]: per }}>
                  {draft.slots.slice(b * per, (b + 1) * per).map((s, k) => {
                    const i = b * per + k;
                    return (
                      <div
                        key={i}
                        id={`nb-slot-${i}`}
                        role="option"
                        aria-selected={i === cursor}
                        data-col={i}
                        className={`tab-col${i === cursor ? ' sel' : ''}${i === now ? ' playing' : ''}${(k * draft.grid) % 4 === 0 ? ' beat' : ''}`}
                        onClick={() => setCursor(i)}
                      >
                        {/* Its name in words; the frets drawn are for the eye. */}
                        <span className="sr-only">{`${slotName(i)}: ${slotDesc(s)}`}</span>
                        <span className="tab-mute" aria-hidden="true">
                          {s.mute ? '▁' : ''}
                        </span>
                        {[5, 4, 3, 2, 1, 0].map((str) => {
                          const n = s.notes.find((x) => x.s === str);
                          return (
                            <span key={str} aria-hidden="true">
                              {n ? n.f : ''}
                            </span>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <p className="nb-sel" aria-live="off">
            <strong>{slotName(cursor)}</strong>: {slotDesc(cur)}
          </p>
          <div className="toolbar">
            <Check checked={pc} onChange={setPc}>
              Tap a power chord
            </Check>
            <Check checked={octave} onChange={setOctave} disabled={!pc}>
              With the octave
            </Check>
            <Check checked={cur.mute} onChange={(m) => setSlot(cursor, { ...cur, mute: m })}>
              Palm mute this one
            </Check>
          </div>
          <Fretboard
            from={0}
            to={15}
            cw={46}
            dots={[...used.values()]}
            onCell={tap}
            label={`The neck in ${TUNINGS[draft.tuning].say}: tap to write into ${slotName(cursor)}`}
          />
          <div className="actions">
            <button type="button" className="btn ghost" onClick={() => setCursor(Math.max(0, cursor - 1))}>
              Back a slot
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setCursor(Math.min(draft.slots.length - 1, cursor + 1))}
            >
              Next slot
            </button>
            <button type="button" className="btn ghost" onClick={() => setSlot(cursor, { notes: [], mute: false })}>
              Clear this slot
            </button>
            <button type="button" className="btn ghost" onClick={addBar} disabled={barCount >= 8}>
              Add a bar
            </button>
            <button type="button" className="btn ghost" onClick={dropBar} disabled={barCount <= 1}>
              Remove the last bar
            </button>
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

          <details
            className="nb-type"
            open={typed != null}
            onToggle={(e) => (e.currentTarget.open ? setTyped((t) => t ?? bars.join('\n')) : setTyped(null))}
          >
            <summary>Type it instead</summary>
            <p className="muted">
              One bar of 4/4 per line, the same way the course's riffs are written: <code>E7p/8</code> a power chord on
              the low E at the 7th fret, an eighth; <code>E7P/4</code> with the octave, a quarter; <code>mE0/16</code>{' '}
              the open E palm-muted, a sixteenth; <code>A5+D7/8.</code> two notes at once, a dotted eighth;{' '}
              <code>r/8</code> a rest. A token without a length takes the one before.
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
