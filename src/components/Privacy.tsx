// Privacy.tsx - the "Privacy" link in the bar at the bottom of the page, and the box it opens.
//
// This file is the same in Antenna Bench and What Antenna Fits My Space. The visualizer and
// the front page say the same thing in plain HTML. Change one, and change all four.
//
// Keep it true: if the visit counter on qdflabs.com is changed or turned off, change this too.

import { useRef } from 'react';
import { barItem } from './FooterBar';

export function Privacy() {
  // useRef keeps hold of a real page element, so we can tell the box to open and close.
  const box = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className={barItem} onClick={() => box.current?.showModal()}>Privacy</button>
      {/* <dialog> is the browser's own pop-up box. It handles the Esc key for us. */}
      <dialog ref={box} aria-label="Privacy" className="dialog max-w-md text-base">
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Privacy</h2>
          <p>We count visits using Cloudflare, which hosts this site. We see totals, such as pages, countries, browsers, referring sites and load times, but not who you are.</p>
          <p>There are no tracking cookies, and what you enter here is never part of the count.</p>
          <button className="btn w-full" onClick={() => box.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
