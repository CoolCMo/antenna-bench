// About.tsx - the small line at the bottom of the page, and the box it opens.
//
// The engine's license (GNU GPL version 3) asks for three things wherever the program is
// offered: say there is no warranty, show how to read the license, and say clearly where
// the source code is. This box is where we do that, so please keep it easy to open.

import { useRef } from 'react';
import { version } from '../../package.json';

const SOURCE = 'https://github.com/CoolCMo/antenna-bench';
const base = import.meta.env.BASE_URL; // the folder the site lives in, from vite.config.ts

export function About() {
  // useRef keeps hold of a real page element, so we can tell the box to open and close.
  const box = useRef<HTMLDialogElement>(null);
  const link = (href: string, text: string) => <a className="text-sky-300 underline" href={href} target="_blank" rel="noreferrer">{text}</a>;

  return (
    <footer className="flex shrink-0 justify-between border-t border-gray-800 bg-gray-900 px-3 py-1 text-[11px] text-gray-400">
      <span>Antenna Bench {version}</span>
      <button className="hover:text-gray-200" onClick={() => box.current?.showModal()}>About &amp; license</button>

      {/* <dialog> is the browser's own pop-up box. It handles the Esc key for us. */}
      <dialog ref={box} aria-label="About Antenna Bench" className="m-auto max-w-md rounded border border-gray-700 bg-gray-900 p-4 text-xs text-gray-300 backdrop:bg-black/60">
        <div className="space-y-2.5">
          <h2 className="text-sm font-semibold text-gray-100">Antenna Bench {version}</h2>
          <p>Copyright © 2026 Christopher C. Moore. Free to use, and everything runs on your own computer. Nothing you design is uploaded.</p>
          <p>The math is done by nec2c, Neoklis Kyriazis 5B4AZ's C translation of NEC-2, from the version kept by KJ7LNW.</p>
          <p>
            This is free software under the {link(`${base}license.txt`, 'GNU General Public License')}, version 3 or later. You may copy, change
            and share it under those terms. It comes with no warranty of any kind. The source code is {link(SOURCE, 'on GitHub')}. Other
            parts have {link(`${base}third-party-licenses.txt`, 'licenses of their own')} ({link(`${base}worker-license.txt`, 'and one more')}).
          </p>
          <p>A model is a starting point. Expect to trim the real antenna, and keep it well away from power lines.</p>
          <button className="btn w-full" onClick={() => box.current?.close()}>Close</button>
        </div>
      </dialog>
    </footer>
  );
}
