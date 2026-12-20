// FooterBar.tsx - the bar at the bottom of the page: the copyright, the support link, and
// whatever buttons the tool puts after them.
//
// This file is the same in Antenna Bench and What Antenna Fits My Space, and the visualizer
// has the same bar written in plain HTML. Change the wording in one, and change it in all three.

import type { ReactNode } from 'react';

const SUPPORT = 'https://ko-fi.com/qsldesignfoundry';

/** The look every button and link in the bar shares. */
export const barItem = 'flex min-h-8 items-center hover:text-ink';

export function FooterBar({ children }: { children: ReactNode }) {
  return (
    <footer className="no-print flex shrink-0 flex-wrap items-center justify-between gap-x-5 border-t border-line bg-panel px-4 py-0.5 text-xs text-mute sm:px-6">
      <p className="min-w-0 flex-1 basis-72 py-1">
        ©&nbsp;2026 Christopher C. Moore. Every feature here is free. If this tool's useful to you,{' '}
        <a className="link whitespace-nowrap" href={SUPPORT} target="_blank" rel="noreferrer">a one-time contribution</a> is welcome but never required.
      </p>
      <div className="flex flex-wrap items-center gap-x-5">{children}</div>
    </footer>
  );
}
