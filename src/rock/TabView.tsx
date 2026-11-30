import { useEffect, useRef, type RefObject } from 'react';
import { tabNames, type TuningId } from '../theory/tuning';
import { lenName } from './describe';
import type { RiffEvent } from './riff';

/**
 * Keep column `col` (its `data-col`) in view inside a sideways-scrolling tab, the way a page is turned: nothing
 * moves while it is on screen, and once it nears the right edge (or is off to the left, as a loop starts over) the
 * tab scrolls so it sits a beat in from the left.
 */
export function useFollowCol(scroller: RefObject<HTMLElement | null>, col: number | null): void {
  useEffect(() => {
    const el = scroller.current;
    if (col == null || !el || el.scrollWidth <= el.clientWidth) return;
    const c = el.querySelector<HTMLElement>(`[data-col="${col}"]`);
    if (!c) return;
    const box = el.getBoundingClientRect();
    const r = c.getBoundingClientRect();
    const lead = 4 * r.width;
    if (r.left >= box.left && r.right <= box.right - lead) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: el.scrollLeft + r.left - box.left - lead, behavior: reduce ? 'auto' : 'smooth' });
  }, [scroller, col]);
}

/** The string names beside a tab, outside its scroll so they stay put. */
export function TabNames({ names }: { names: readonly string[] }) {
  return (
    <div className="tab-names" aria-hidden="true">
      <span className="tab-mute-name">Mute</span>
      {[5, 4, 3, 2, 1, 0].map((s) => (
        <span key={s}>{names[s]}</span>
      ))}
    </div>
  );
}

/**
 * A riff as tab: one line per string, high e on top, one column per sixteenth, the fret where each note starts.
 * Palm-muted notes carry a mark on the line above the strings. The column being played is lit as it goes.
 */
export function TabView({
  events,
  bars,
  bl,
  tuning,
  pos,
  label,
}: {
  events: readonly RiffEvent[];
  bars: number;
  bl: number;
  tuning: TuningId;
  /** The sixteenth playing now, or null when stopped. */
  pos: number | null;
  label: string;
}) {
  const names = tabNames(tuning);
  const scroller = useRef<HTMLDivElement>(null);
  const playing = pos == null ? null : (events.find((x) => x.at <= pos && pos < x.at + x.len)?.at ?? pos);
  useFollowCol(scroller, playing);
  const desc = events
    .map((e) =>
      e.notes.length
        ? `${e.mute ? 'palm-muted ' : ''}${e.notes.map((n) => `${names[n.s]} string ${n.f === 0 ? 'open' : 'fret ' + n.f}`).join(' with ')}, ${lenName(e.len)}`
        : `rest, ${lenName(e.len)}`,
    )
    .join('; ');
  return (
    <figure className="tab" aria-label={label}>
      <p className="sr-only">
        {label}: {desc}.
      </p>
      <div className="tab-wrap" aria-hidden="true">
        <TabNames names={names} />
        <div className="tab-scroll" ref={scroller}>
          {Array.from({ length: bars }, (_, b) => (
            <div key={b} className="tab-bar" style={{ ['--cols' as string]: bl }}>
              {Array.from({ length: bl }, (_, c) => {
                const at = b * bl + c;
                const e = events.find((x) => x.at === at);
                return (
                  <div
                    key={c}
                    data-col={at}
                    className={`tab-col${at === playing ? ' playing' : ''}${c % 4 === 0 ? ' beat' : ''}`}
                  >
                    <span className="tab-mute">{e?.mute ? '▁' : ''}</span>
                    {[5, 4, 3, 2, 1, 0].map((s) => {
                      const n = e?.notes.find((x) => x.s === s);
                      return <span key={s}>{n ? n.f : ''}</span>;
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}
