import { tabNames, type TuningId } from '../theory/tuning';
import { lenName } from './describe';
import type { RiffEvent } from './riff';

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
      <div className="tab-scroll" aria-hidden="true">
        <div className="tab-names">
          <span className="tab-mute-name">Mute</span>
          {[5, 4, 3, 2, 1, 0].map((s) => (
            <span key={s}>{names[s]}</span>
          ))}
        </div>
        {Array.from({ length: bars }, (_, b) => (
          <div key={b} className="tab-bar" style={{ ['--cols' as string]: bl }}>
            {Array.from({ length: bl }, (_, c) => {
              const at = b * bl + c;
              const e = events.find((x) => x.at === at);
              const on = pos != null && events.some((x) => x.at <= pos && pos < x.at + x.len && x.at === at);
              return (
                <div key={c} className={`tab-col${on ? ' now' : ''}${c % 4 === 0 ? ' beat' : ''}`}>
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
    </figure>
  );
}
