// PictureCaption.tsx - the line of help over the antenna picture, 3D or plain.

import type { AntennaModel, Pattern } from '../types';
import type { Units } from '../model/units';

/** What either picture needs to know. */
export interface PictureProps {
  model: AntennaModel;
  pattern: Pattern | null;
  showPattern: boolean;
  showGrid: boolean;
  units: Units; // for the size of the ground squares
  theme: 'light' | 'dark';
  fitKey: string; // when this text changes, the camera re-centers
}

/** True on phones and tablets, where there is no mouse to hover with. */
const TOUCH_ONLY = window.matchMedia('(hover: none)').matches;

export function PictureCaption({ squares }: { squares: string | null }) {
  return (
    <p className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[60%] rounded bg-page px-2 py-1 text-sm text-mute">
      {squares && `Ground squares are ${squares}. `}{TOUCH_ONLY ? 'Swipe sideways to turn, or use two fingers to tilt and zoom.' : 'Drag to turn, scroll to zoom.'}
    </p>
  );
}
