// About.tsx - the small line at the bottom of the page, and the box it opens.
//
// The engine's license (GNU GPL version 3) asks for three things wherever the program is
// offered: say there is no warranty, show how to read the license, and say clearly where
// the source code is. This box is where we do that, so please keep it easy to open.

import { useRef } from 'react';
import { version } from '../../package.json';

const SOURCE = 'https://github.com/CoolCMo/antenna-bench';
const SUPPORT = 'https://ko-fi.com/qsldesignfoundry';
const SIBLING = 'https://great-circle-visualizer.christophercmoore.workers.dev/';

// Put together here, not written out, so the simpler programs that collect addresses for
// spam don't find it. The subject line says which version the message is about.
const FEEDBACK = ['qsldesignfoundry', 'gmail.com'].join('@');
const MAILTO = `mailto:${FEEDBACK}?subject=${encodeURIComponent(`Antenna Bench ${version}`)}`;

const base = import.meta.env.BASE_URL; // the folder the site lives in, from vite.config.ts

export function About() {
  // useRef keeps hold of a real page element, so we can tell the box to open and close.
  const box = useRef<HTMLDialogElement>(null);
  const link = (href: string, text: string) => <a className="link" href={href} target="_blank" rel="noreferrer">{text}</a>;

  return (
    <footer className="flex shrink-0 items-center justify-between gap-5 border-t border-line bg-panel px-5 text-xs text-mute">
      {/* The same credit and the same wording as the Great Circle visualizer. */}
      <p className="py-1.5">
        ©&nbsp;2026 Christopher C. Moore. Every feature here is free. If this tool's useful to you, <span className="whitespace-nowrap">{link(SUPPORT, 'a one-time contribution')}</span> is
        welcome but never required.
      </p>
      <div className="flex shrink-0 flex-col items-end gap-x-5 sm:flex-row sm:items-center">
        <a className="flex min-h-7 items-center hover:text-ink" href={SIBLING} target="_blank" rel="noreferrer">Beam heading map</a>
        <a className="flex min-h-7 items-center hover:text-ink" href={MAILTO}>Send feedback</a>
        <button className="min-h-7 hover:text-ink" onClick={() => box.current?.showModal()}>About &amp; license</button>
      </div>

      {/* <dialog> is the browser's own pop-up box. It handles the Esc key for us. */}
      <dialog ref={box} aria-label="About Antenna Bench" className="dialog max-w-lg">
        <div className="space-y-2.5">
          <h2 className="text-lg font-semibold">Antenna Bench {version}</h2>
          <p>Copyright © 2026 Christopher C. Moore. Free to use, and everything runs on your own computer. Nothing you design is uploaded.</p>
          <p>
            A free tool from QSL | Design Foundry. For beam headings, try the {link(SIBLING, 'Great Circle Azimuth and Beam Width Visualizer')}.
            Questions or problems? Write to <a className="link" href={MAILTO}>{FEEDBACK}</a>.
          </p>
          <p>
            This stands on other people's work. Gerald Burke and Andrew Poggio created NEC at Lawrence Livermore National Laboratory. The
            math here is done by nec2c, Neoklis Kyriazis 5B4AZ's C translation of NEC-2, from the version kept by KJ7LNW. The rhombic and
            the quad were checked against designs published by L. B. Cebik, W4RNL.
          </p>
          <p>
            Ready for more? EZNEC by Roy Lewallen, W7EL, and 4nec2 by Arie Voors are full modeling programs. Both are free, and both open the
            .NEC files you export here.
          </p>
          <p>
            This is free software under the {link(`${base}license.txt`, 'GNU General Public License')}, version 3 or later. You may copy, change
            and share it under those terms. It comes with no warranty of any kind. The source code is {link(SOURCE, 'on GitHub')}. Other
            parts have {link(`${base}third-party-licenses.txt`, 'licenses of their own')} ({link(`${base}more-licenses.txt`, 'and two more')}).
          </p>
          <p>A model is a starting point. Expect to trim the real antenna, and keep it well away from power lines.</p>
          <button className="btn w-full" onClick={() => box.current?.close()}>Close</button>
        </div>
      </dialog>
    </footer>
  );
}
