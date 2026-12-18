// Layout.tsx - the small building blocks of the screen: tabs, fold-outs, menus and the
// figures across the top. None of them knows anything about antennas.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Tip } from './Tips';

/** A row of tab buttons. <T extends string> lets it work with any set of tab names. */
export function Tabs<T extends string>({ tabs, active, onPick }: { tabs: Record<T, string>; active: T; onPick: (tab: T) => void }) {
  return (
    <div role="tablist" className="flex shrink-0 justify-between border-b border-line px-4 xl:px-5">
      {(Object.keys(tabs) as T[]).map(tab => (
        <button
          key={tab}
          role="tab"
          aria-selected={tab === active}
          onClick={() => onPick(tab)}
          className={`min-h-12 border-b-[3px] px-0.5 ${tab === active ? 'border-accent font-semibold' : 'border-transparent font-medium text-mute hover:text-ink'}`}
        >
          {tabs[tab]}
        </button>
      ))}
    </div>
  );
}

const ARROW = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className="shrink-0 transition-transform group-open:rotate-180">
    <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

/**
 * A line that opens to show more. <details> is the browser's own fold-out, so it works
 * from the keyboard without any help. `now` says what is set inside, so you can tell
 * without opening it. Fold-outs that share a `group` close one another.
 */
export function Fold({ title, now, group, startOpen = false, children }: { title: string; now?: string; group?: string; startOpen?: boolean; children: ReactNode }) {
  return (
    <details name={group} open={startOpen} className="group border-t border-line last:border-b">
      <summary className="flex min-h-11 list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="font-medium">{title}</span>
        <span className="flex min-w-0 items-center gap-2 text-mute">
          {now && <span className="truncate">{now}</span>}
          {ARROW}
        </span>
      </summary>
      <div className="space-y-3 pb-4 pt-1">{children}</div>
    </details>
  );
}

/** A button that drops down a small panel. It closes when you press Esc or click elsewhere. */
export function Menu({ label, icon, children }: { label: string; icon?: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button className="btn" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {icon}
        {icon ? <span className="hidden xl:inline">{label}</span> : label}
      </button>
      {open && <div className="absolute right-0 top-full z-30 mt-2 w-64 space-y-3 rounded-lg border border-line bg-panel p-4 shadow-lg">{children(close)}</div>}
    </div>
  );
}

/**
 * Phones only: a slim bar that keeps the main answers in sight. The page is tall there, so
 * the figures at the top are long gone by the time you reach the sliders that change them.
 * It shows up only while those figures (the `watch` element) are scrolled off the top.
 */
export function StickyFigures({ watch, dim, figures }: { watch: RefObject<HTMLElement | null>; dim: boolean; figures: [name: string, value: string][] }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!watch.current) return;
    // IntersectionObserver is the browser's way of telling us when something scrolls in or out of view.
    const watcher = new IntersectionObserver(([entry]) => setGone(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0));
    watcher.observe(watch.current);
    return () => watcher.disconnect();
  }, [watch]);

  // "sticky" holds the bar at the top of the window. Its own height is zero, so nothing below
  // it jumps when it appears. Screen readers already have the full figures, so they skip it.
  return (
    <div aria-hidden="true" className="sticky top-0 z-20 h-0 lg:hidden">
      {gone && (
        <div className="flex justify-between gap-3 border-b border-line bg-panel px-4 py-2 shadow-sm">
          {figures.map(([name, value]) => (
            <span key={name} className={`whitespace-nowrap ${dim ? 'opacity-60' : ''}`}><span className="text-sm text-mute">{name} </span><span className="font-semibold">{value}</span></span>
          ))}
        </div>
      )}
    </div>
  );
}

/** One of the big figures across the top. */
export function Figure({ name, value, unit, note, tip }: { name: string; value: string; unit?: string; note?: string; tip: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="truncate pb-1 text-mute"><Tip text={tip}>{name}</Tip></dt>
      <dd>
        <span className="whitespace-nowrap text-xl font-semibold leading-tight xl:text-2xl">
          {value}
          {unit && <span className="text-sm font-medium xl:text-base"> {unit}</span>}
        </span>
        {note && <span className="block text-sm text-mute lg:hidden xl:block">{note}</span>}
      </dd>
    </div>
  );
}
