import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

/** How long the pointer may be off the fret and its menu before a menu opened by hovering folds away. */
const HOVER_CLOSE_MS = 200;

export interface NavItem {
  to: string;
  t: string;
  d: ReactNode;
  /** This item is the page open now. */
  current: boolean;
}

function Chevron() {
  return (
    <svg className="fret-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 3.5 5 6.5 8 3.5" />
    </svg>
  );
}

/**
 * A tool on the neck with pages under it (CAGED, Scales, Practice). On a wide screen the fret drops a little menu
 * down from the neck (on hover with a mouse, or on a press); in the phone's drawer it unfolds its pages as frets of
 * their own under it.
 */
export function NavMenu(props: {
  label: string;
  items: NavItem[];
  /** One of its pages is open now. */
  here: boolean;
  drawer: boolean;
  style: CSSProperties;
  /** A line under the label on the fret: a streak, a count due. */
  sub?: string;
}) {
  return props.drawer ? <DrawerMenu {...props} /> : <PopMenu {...props} />;
}

function PopMenu({ label, items, here, style, sub }: Parameters<typeof NavMenu>[0]) {
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  // Opened by the pointer resting on it (folds away when it leaves), or by a press (stays until dismissed).
  const via = useRef<'hover' | 'press'>('press');
  const timer = useRef(0);

  // A new page folds it away.
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    window.clearTimeout(timer.current);
    if (!open) {
      via.current = 'hover';
      setOpen(true);
    }
  };
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || via.current !== 'hover') return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className="fret tool fret-menu pop"
        style={style}
        aria-current={here ? 'page' : undefined}
        onPointerEnter={enter}
        onPointerLeave={leave}
        onClick={(e) => {
          e.preventDefault();
          window.clearTimeout(timer.current);
          // A press on a menu the pointer opened keeps it open, now until it is dismissed.
          if (open && via.current === 'hover') via.current = 'press';
          else {
            via.current = 'press';
            setOpen(!open);
          }
        }}
      >
        <span className="fret-label">
          {label}
          <Chevron />
        </span>
        {sub ? <span className="fret-sub">{sub}</span> : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu nav-menu"
          side="bottom"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          onPointerEnter={enter}
          onPointerLeave={leave}
          // Opened by hovering, focus stays where it was; opened by a press, it goes to the first page.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            if (via.current === 'press') (e.currentTarget as HTMLElement).querySelector('a')?.focus();
          }}
          onCloseAutoFocus={(e) => via.current === 'hover' && e.preventDefault()}
        >
          {items.map((it) => (
            <Link
              key={it.to}
              to={it.to}
              className="nav-menu-item"
              aria-current={it.current ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              <span className="nav-menu-name">{it.t}</span>
              <span className="nav-menu-desc">{it.d}</span>
            </Link>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DrawerMenu({ label, items, here, style, sub }: Parameters<typeof NavMenu>[0]) {
  const id = useId();
  // Unfolded already when the drawer opens on one of its pages, so the page you are on shows.
  const [open, setOpen] = useState(here);
  useEffect(() => {
    if (here) setOpen(true);
  }, [here]);
  return (
    <>
      <button
        type="button"
        className={`fret tool fret-menu${here ? ' here' : ''}`}
        style={style}
        aria-expanded={open}
        aria-controls={id}
        data-state={open ? 'open' : 'closed'}
        onClick={() => setOpen(!open)}
      >
        <span className="fret-label">
          {label}
          <Chevron />
        </span>
        {sub ? <span className="fret-sub">{sub}</span> : null}
      </button>
      <div id={id} className="fret-group" data-open={open || undefined} inert={!open}>
        <div className="fret-group-clip">
          {items.map((it) => (
            <Link
              key={it.to}
              to={it.to}
              className="fret tool sub"
              style={style}
              aria-current={it.current ? 'page' : undefined}
            >
              <span className="fret-label">{it.t}</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}

/** Where each Scales page goes: on the Scales page already, it keeps the scale and key in hand. */
export function useScalesItems(): { here: boolean; items: NavItem[] } {
  const loc = useLocation();
  const here = loc.pathname === '/scales';
  const finding = here && new URLSearchParams(loc.search).get('find') === '1';
  const to = (find: boolean) => {
    const q = new URLSearchParams(here ? loc.search : '');
    if (find) q.set('find', '1');
    else q.delete('find');
    const s = q.toString();
    return `/scales${s ? `?${s}` : ''}`;
  };
  return {
    here,
    items: [
      {
        to: to(false),
        t: 'Scale patterns',
        d: 'Every scale in every key, pattern by pattern.',
        current: here && !finding,
      },
      {
        to: to(true),
        t: 'Find a scale',
        d: 'Tap the notes you know and see which scales hold them.',
        current: finding,
      },
    ],
  };
}
