// theme.ts - light or dark.
//
// The whole switch is one label on the page: <html data-theme="dark">. index.css holds a
// set of colors for each label, so changing the label repaints everything.
//
// index.html sets that label once, before anything is drawn. Otherwise a dark page would
// flash white every time it loads. This file takes over from there.

import { useEffect, useState, useSyncExternalStore } from 'react';

export type ThemeChoice = 'auto' | 'light' | 'dark';

export const THEME_CHOICES: { id: ThemeChoice; name: string }[] = [
  { id: 'auto', name: 'Match my computer' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
];

function savedChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem('theme');
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    return 'auto'; // the browser will not let us look; carry on
  }
}

// Asks the browser whether the computer is set to dark, and hears about it if that changes.
const computerIsDark = window.matchMedia('(prefers-color-scheme: dark)');
const listen = (onChange: () => void) => {
  computerIsDark.addEventListener('change', onChange);
  return () => computerIsDark.removeEventListener('change', onChange);
};

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(savedChoice);
  // useSyncExternalStore keeps React up to date with something that lives outside it.
  const dark = useSyncExternalStore(listen, () => computerIsDark.matches);
  const theme: 'light' | 'dark' = choice === 'auto' ? (dark ? 'dark' : 'light') : choice;

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const pickTheme = (next: ThemeChoice) => {
    setChoice(next);
    try {
      localStorage.setItem('theme', next);
    } catch {
      // Not being able to remember is no reason to stop.
    }
  };
  return { choice, theme, pickTheme };
}
