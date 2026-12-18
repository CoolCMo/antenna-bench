// advice.ts - which way to turn an antenna, in plain words.
//
// The plots say "Forward", but a beginner standing in the yard with a wire wants to know
// where to tie the ends. This works it out from the finished pattern and the wires, so it
// stays right for every antenna in the list, and at every height.

import type { AntennaModel, Pattern } from '../types';
import { gainAt } from './analysis';

export function aimAdvice(model: AntennaModel, pattern: Pattern, peak: { gain: number; elevation: number; phi: number }): string {
  if (peak.elevation >= 60) {
    return 'Most of the signal goes up, not out, so it hardly matters which way you turn this one. Raising it would give it a direction.';
  }

  // Go around the compass at the antenna's best angle above the horizon.
  const around: number[] = [];
  for (let phi = 0; phi < 360; phi += pattern.phiStep) around.push(gainAt(pattern, peak.elevation, phi));
  if (peak.gain - Math.min(...around) < 3) {
    return 'The curve is close to a circle. The signal goes about the same in every direction, so it doesn\'t matter which way you turn it.';
  }

  const behind = gainAt(pattern, peak.elevation, peak.phi + 180);
  if (peak.gain - behind >= 3) {
    return peak.phi === 0
      ? 'It favors one direction. Turn the antenna so that Forward faces the place you want to reach.'
      : 'It favors one direction. Turn the antenna so that the biggest bulge faces the place you want to reach.';
  }

  // It works both ways. If it's mostly one long run of wire, say how to hang the wire.
  let x = 0;
  let y = 0;
  for (const w of model.wires) {
    x += Math.abs(w.x2 - w.x1);
    y += Math.abs(w.y2 - w.y1);
  }
  const wireRuns = y > 3 * x ? 90 : x > 3 * y ? 0 : null; // sideways, forward, or neither
  if (wireRuns !== null) {
    const apart = Math.abs(((peak.phi - wireRuns + 270) % 180) - 90); // 0 = along the wire, 90 = square to it
    if (apart > 60) return 'It\'s strongest off its broad sides and weakest off its ends. To reach east and west, run it north and south.';
    if (apart < 30) return 'It\'s strongest off its ends. To reach east and west, run it east and west.';
    return 'It\'s strongest at an angle to the wire. Turn the antenna until the biggest bulges face the places you want to reach.';
  }
  return 'It works equally well in two opposite directions. Turn the antenna so that the biggest bulges face the places you want to reach.';
}
