// Tips.tsx - the pop-up explanations for people who are new to all this.
//
// A word with a dotted line under it has a tip. Point at it, tap it, or reach it with the
// Tab key, and the tip opens. Tips start out switched on. There are three ways to switch
// them off and on: the Tips button at the top, the box in Settings, and Alt + I. All three
// change the same setting, and the browser remembers it between visits.

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** True when there is a mouse. Without one there is usually no keyboard either. */
const HAS_MOUSE = window.matchMedia('(hover: hover)').matches;

// A "context" hands a value to every component below it, however deep, so it doesn't have
// to be passed down by hand through each one.
const TipsContext = createContext<{ on: boolean; toggle: () => void }>({ on: true, toggle: () => {} });

function savedChoice(): boolean {
  try {
    return localStorage.getItem('tips') !== 'off';
  } catch {
    return true; // the browser will not let us look; carry on
  }
}

/** Wraps the whole page. It holds the setting and listens for Alt + I. */
export function TipsProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(savedChoice);
  const [notice, setNotice] = useState('');

  const toggle = useCallback(() => {
    const next = !on;
    setOn(next);
    setNotice(next ? 'Tips are on. Look for the dotted underlines.' : `Tips are off. ${HAS_MOUSE ? 'Press Alt + I to bring them back.' : 'You can switch them back on in Settings.'}`);
    try {
      localStorage.setItem('tips', next ? 'on' : 'off');
    } catch {
      // Not being able to remember is no reason to stop.
    }
  }, [on]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code is the key's place on the keyboard. e.key is what it types, and on a Mac the
      // Alt key changes that. Ctrl is ruled out because AltGr, on many European keyboards,
      // arrives as Ctrl + Alt.
      if (e.code !== 'KeyI' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      e.preventDefault();
      toggle();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [toggle]);

  // The notice says what just happened, and then clears away.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <TipsContext value={{ on, toggle }}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-12 z-50 flex justify-center px-4">
        {notice && <p className="rounded-md bg-ink px-4 py-2 text-sm text-panel shadow-lg">{notice}</p>}
      </div>
    </TipsContext>
  );
}

/** The button at the top of the page. It looks pressed while tips are on. */
export function TipsButton() {
  const { on, toggle } = useContext(TipsContext);
  return (
    <button className={`btn hidden sm:block ${on ? 'border-accent text-accent' : ''}`} aria-pressed={on} onClick={toggle}>
      {on ? 'Tips on' : 'Tips off'}
    </button>
  );
}

/** The same switch for the Settings menu, which is where phones find it. */
export function TipsCheckbox() {
  const { on, toggle } = useContext(TipsContext);
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2">
      <input type="checkbox" checked={on} onChange={toggle} /> Show beginner tips{HAS_MOUSE && ' (Alt + I)'}
    </label>
  );
}

const WIDTH = 288; // of the tip, in pixels
const GAP = 8; // between the tip, the word it explains, and the edge of the window

/** A word with a tip. `children` is the word, and `text` is the explanation. */
export function Tip({ text, children }: { text: ReactNode; children: ReactNode }) {
  const { on, toggle } = useContext(TipsContext);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null); // null until it has been measured
  const word = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const id = useId();

  // A short wait before opening, so tips don't pop up as the mouse passes by. A short wait
  // before closing too, so there's time to move the mouse onto the tip itself.
  const later = (next: boolean) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), next ? 250 : 200);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Put the tip under the word, or above it if there's no room. useLayoutEffect runs after
  // the tip is built but before it's painted, so nobody sees it jump.
  useLayoutEffect(() => {
    if (!open || !word.current || !box.current) return;
    const w = word.current.getBoundingClientRect();
    const height = box.current.offsetHeight;
    const below = w.bottom + GAP;
    setAt({
      left: Math.max(GAP, Math.min(w.left, document.documentElement.clientWidth - box.current.offsetWidth - GAP)),
      top: below + height <= window.innerHeight - GAP ? below : Math.max(GAP, w.top - height - GAP),
    });
  }, [open, text]);

  // Esc, scrolling, or a press anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const shut = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); };
    const onPress = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!box.current?.contains(target) && !word.current?.contains(target)) shut();
    };
    // Only scrolling that moves the word matters. A different column scrolling is no reason to close.
    const onScroll = (e: Event) => { if ((e.target as Node).contains(word.current)) shut(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    window.addEventListener('scroll', onScroll, true); // true: hear about the scrolling columns too
    window.addEventListener('resize', shut);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', shut);
    };
  }, [open]);

  if (!on) return children;

  const byMouse = { onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') later(true); }, onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') later(false); } };

  return (
    <>
      <button
        ref={word}
        type="button"
        className="cursor-help text-left underline decoration-ring decoration-dotted decoration-2 underline-offset-4 hover:decoration-accent"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => { clearTimeout(timer.current); setOpen(was => (HAS_MOUSE ? true : !was)); }}
        onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setOpen(true); }}
        onBlur={e => { if (!box.current?.contains(e.relatedTarget)) setOpen(false); }}
        {...byMouse}
      >
        {children}
      </button>
      {/* A "portal" puts the tip at the end of the page, so no scrolling column can cut it off. */}
      {open && createPortal(
        <div
          ref={box}
          id={id}
          role="tooltip"
          style={{ width: WIDTH, left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
          className="fixed z-40 max-w-[calc(100vw-16px)] rounded-lg border border-line bg-panel p-3.5 text-left text-sm font-normal text-ink shadow-lg"
          {...byMouse}
        >
          <div className="space-y-2">{text}</div>
          <p className="mt-3 border-t border-line pt-2 text-mute">
            {HAS_MOUSE ? 'Press Alt + I to turn tips off, or ' : ''}
            <button type="button" className="link" aria-label="Turn tips off" onClick={() => { setOpen(false); toggle(); }}>{HAS_MOUSE ? 'click here' : 'Turn tips off'}</button>
            {HAS_MOUSE && '.'}
          </p>
        </div>,
        document.body,
      )}
    </>
  );
}
