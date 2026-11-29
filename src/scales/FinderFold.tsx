import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { finderSummary, type FinderState } from './Finder';

/** Longer than the slowest of the fold's transitions, in case one never ends (reduced motion has none). */
const SETTLE_MS = 600;

/**
 * The scale finder, folded away at the top of the Scales bench: its button drops it down over the patterns,
 * pushing them on down the page, and folds it back up. While folded the button says what the notes picked add up to.
 */
export function FinderFold({
  open,
  onOpen,
  state,
  children,
}: {
  open: boolean;
  onOpen: (open: boolean) => void;
  state: FinderState;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Built the first time it is wanted (or about to be), then kept, so its notes and its neck are there next time.
  const [built, setBuilt] = useState(open);
  // Open and done moving: only then may its contents (focus rings, the neck's edges) reach past the fold.
  const [settled, setSettled] = useState(open);

  // Folding away with focus inside (Learn, Escape) hands focus back to the button rather than losing it: checked as
  // soon as the fold is inert, before the browser drops the focus from it.
  useLayoutEffect(() => {
    if (!open && panel.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (open) setBuilt(true);
    setSettled(false);
    if (!open) return;
    const t = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  return (
    <div className={`finder-fold${open ? ' open' : ''}`}>
      <div className="finder-fold-head">
        <button
          ref={button}
          type="button"
          className="finder-toggle"
          aria-expanded={open}
          aria-controls="finder-fold"
          aria-describedby={open ? undefined : 'finder-fold-hint'}
          onClick={() => onOpen(!open)}
          onPointerEnter={() => setBuilt(true)}
          onFocus={() => setBuilt(true)}
        >
          <span className="finder-toggle-mark" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="16" height="16">
              <path d="M3.5 6 8 10.5 12.5 6" />
            </svg>
          </span>
          Find a scale
        </button>
        <div className="finder-fold-hint" aria-hidden={open}>
          <p id="finder-fold-hint">{finderSummary(state)}</p>
        </div>
      </div>
      <div
        ref={panel}
        id="finder-fold"
        className="finder-drop"
        role="region"
        aria-label="Scale finder"
        data-open={open || undefined}
        data-settled={(open && settled) || undefined}
        inert={!open}
        onTransitionEnd={(e) => {
          if (open && e.target === e.currentTarget && e.propertyName === 'grid-template-rows') setSettled(true);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return;
          e.preventDefault();
          onOpen(false);
        }}
      >
        <div className="finder-drop-clip">
          <div className="finder-drop-body">{built ? children : null}</div>
        </div>
      </div>
    </div>
  );
}
