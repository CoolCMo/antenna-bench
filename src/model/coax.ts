// coax.ts - transmission line math for the Coax and Match tabs.

import type { Impedance } from '../types';
import { wavelengthMeters } from './units';

export interface Coax {
  id: string;
  name: string;
  z0: number; // characteristic impedance, ohms
  vf: number; // velocity factor: speed of the signal compared with light
  loss: [mhz: number, dbPer100ft: number][]; // nominal, from the maker's data sheet
}

export const COAX_TYPES: Coax[] = [
  // Belden 8240, 9258 and 8267 technical data sheets.
  { id: 'rg58', name: 'RG-58 (Belden 8240)', z0: 50, vf: 0.66, loss: [[1, 0.3], [10, 1.1], [50, 2.5], [100, 3.8], [200, 5.6], [400, 8.4], [700, 11.7]] },
  { id: 'rg8x', name: 'RG-8X (Belden 9258)', z0: 50, vf: 0.82, loss: [[1, 0.3], [10, 0.9], [50, 2.1], [100, 3.1], [200, 4.5], [400, 6.6], [700, 9.1]] },
  { id: 'rg213', name: 'RG-213 / solid RG-8 (Belden 8267)', z0: 50, vf: 0.66, loss: [[1, 0.17], [10, 0.55], [50, 1.3], [100, 1.9], [200, 2.7], [400, 4.1], [700, 6.5]] },
  // LMR-400: figures commonly published for this cable, matching its data sheet curve.
  { id: 'lmr400', name: 'LMR-400', z0: 50, vf: 0.85, loss: [[1, 0.12], [10, 0.4], [30, 0.7], [50, 0.9], [150, 1.5], [220, 1.9], [450, 2.7]] },
];

/**
 * Read a value from a table of points. Cable loss and ferrite impedance both make
 * nearly straight lines on log-log graph paper, so we draw the straight line
 * between logarithms instead of between the plain numbers.
 */
export function logInterpolate(table: [number, number][], x: number): number {
  // Pick the pair of points around x. Past either end, extend the last line.
  let i = table.findIndex(([px]) => px >= x);
  if (i === -1) i = table.length - 1;
  if (i === 0) i = 1;
  const [x1, y1] = table[i - 1];
  const [x2, y2] = table[i];
  const t = Math.log(x / x1) / Math.log(x2 / x1);
  return Math.exp(Math.log(y1) + t * Math.log(y2 / y1));
}

export interface LineResult {
  electricalWaves: number; // line length in wavelengths, allowing for velocity factor
  matchedLossDb: number; // loss if the antenna were a perfect match
  totalLossDb: number; // loss with the extra trips caused by SWR
  swrAtLoad: number;
  swrAtRadio: number;
  inputZ: Impedance; // what the radio sees
}

/**
 * What happens between the antenna and the radio.
 *
 * Follow the reflected wave. At the antenna, part of the voltage bounces back;
 * that fraction is the reflection coefficient, here called gamma. It has a size
 * and an angle, so it is a complex number with a real and an imaginary part. On
 * the way down the coax gamma gets smaller (loss) and its angle turns (delay).
 * Whatever is left of it at the bottom sets the SWR the radio sees.
 */
export function analyzeLine(coax: Coax, lengthFt: number, frequencyMHz: number, load: Impedance): LineResult {
  const { z0 } = coax;
  const matchedLossDb = (logInterpolate(coax.loss, frequencyMHz) * lengthFt) / 100;
  const electricalWaves = (lengthFt * 0.3048) / (wavelengthMeters(frequencyMHz) * coax.vf);

  // gamma at the antenna = (Z - Z0) / (Z + Z0), done with complex numbers.
  const bottom = (load.R + z0) ** 2 + load.X ** 2;
  const re = (load.R * load.R - z0 * z0 + load.X * load.X) / bottom;
  const im = (2 * load.X * z0) / bottom;
  const atLoad = Math.hypot(re, im);

  // Down the line and back: twice the loss and twice the delay.
  const atRadio = atLoad * Math.pow(10, (-2 * matchedLossDb) / 20);
  const angle = Math.atan2(im, re) - 2 * (2 * Math.PI * electricalWaves);

  // Turn the new gamma back into an impedance: Z = Z0 * (1 + gamma) / (1 - gamma).
  const gr = atRadio * Math.cos(angle);
  const gi = atRadio * Math.sin(angle);
  const divisor = (1 - gr) ** 2 + gi ** 2;
  const inputZ = { R: (z0 * (1 - gr * gr - gi * gi)) / divisor, X: (z0 * 2 * gi) / divisor };

  // Standard total-loss formula (ARRL Antenna Book). a is the matched loss as a ratio.
  const a = Math.pow(10, matchedLossDb / 10);
  const g2 = Math.min(0.999999, atLoad * atLoad);
  const totalLossDb = 10 * Math.log10((a * a - g2) / (a * (1 - g2)));

  const toSwr = (g: number) => (g >= 0.9999 ? 999 : (1 + g) / (1 - g));
  return { electricalWaves, matchedLossDb, totalLossDb, swrAtLoad: toSwr(atLoad), swrAtRadio: toSwr(atRadio), inputZ };
}
