// touchstone.ts - reads the .s1p files that a NanoVNA and other antenna analyzers save.
//
// JARGON
//   VNA         vector network analyzer: a box that measures impedance, not just SWR.
//   Touchstone  the plain-text file format nearly every VNA can save. ".s1p" means
//               measurements of one port (one connector).
//   S11         the reflection coefficient, also called gamma: how much of the signal
//               bounced back, and how much later. A number with a real and an imaginary
//               part. 0 = nothing came back (perfect match), 1 = everything did.
//
// A file looks like this:
//     ! a comment
//     # HZ S RI R 50          <- frequency in Hz, S11 as Real and Imaginary, 50 ohm meter
//     14000000  0.12  -0.34

import type { Impedance, SweepPoint } from '../types';
import { COAX_TYPES, logInterpolate, type Coax } from './coax';
import { wavelengthMeters } from './units';

const TO_MHZ: Record<string, number> = { HZ: 1e-6, KHZ: 1e-3, MHZ: 1, GHZ: 1000 };

/** Gamma to impedance: Z = Z0 * (1 + gamma) / (1 - gamma), written out for real and imaginary parts. */
export function gammaToZ(re: number, im: number, z0 = 50): Impedance {
  const bottom = (1 - re) ** 2 + im ** 2;
  return { R: (z0 * (1 - re * re - im * im)) / bottom, X: (z0 * 2 * im) / bottom };
}

/** Impedance to gamma, the same thing backward. */
export function zToGamma(z: Impedance, z0 = 50): { re: number; im: number } {
  const bottom = (z.R + z0) ** 2 + z.X ** 2;
  return { re: (z.R * z.R - z0 * z0 + z.X * z.X) / bottom, im: (2 * z0 * z.X) / bottom };
}

export function readTouchstone(text: string): SweepPoint[] {
  // If the file has no # line, the format says to assume this.
  let toMHz = TO_MHZ.GHZ;
  let format = 'MA';
  let z0 = 50;
  const points: SweepPoint[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('!')[0].trim(); // drop comments
    if (line === '') continue;
    if (line.startsWith('#')) {
      const words = line.slice(1).trim().toUpperCase().split(/\s+/);
      toMHz = TO_MHZ[words.find(w => w in TO_MHZ) ?? 'GHZ'];
      format = words.find(w => ['RI', 'MA', 'DB'].includes(w)) ?? 'MA';
      if (words.some(w => ['Y', 'Z', 'G', 'H'].includes(w))) throw new Error('This file holds Y or Z figures. Save it from your analyzer as S-parameters.');
      const r = words.indexOf('R');
      if (r >= 0 && Number(words[r + 1]) > 0) z0 = Number(words[r + 1]);
      continue;
    }
    const [f, a, b] = line.split(/\s+/).map(Number);
    if (![f, a, b].every(Number.isFinite)) continue; // not a row of numbers; skip it
    // RI = real and imaginary. MA = size and angle. DB = size in decibels and angle.
    const size = format === 'DB' ? Math.pow(10, a / 20) : a;
    const angle = (b * Math.PI) / 180;
    const [re, im] = format === 'RI' ? [a, b] : [size * Math.cos(angle), size * Math.sin(angle)];
    if (Math.hypot(re, im) >= 1) continue; // more came back than went out: noise
    points.push({ frequencyMHz: f * toMHz, impedance: gammaToZ(re, im, z0) });
  }
  if (points.length < 2) throw new Error('No measurements found in that file. It should be an .s1p file from a NanoVNA or other analyzer.');
  return points.sort((p, q) => p.frequencyMHz - q.frequencyMHz);
}

/**
 * Work back through the coax. Measuring in the shack, you see the antenna through your
 * feedline, which turns the angle of gamma and shrinks it. Knowing the cable and its
 * length, we turn it back and grow it again. Returns null where noise makes the answer
 * impossible (more signal coming back than went out).
 */
export function removeCoax(z: Impedance, frequencyMHz: number, coax: Coax, lengthFt: number): Impedance | null {
  const { re, im } = zToGamma(z, coax.z0);
  const lossDb = (logInterpolate(coax.loss, frequencyMHz) * lengthFt) / 100;
  const waves = (lengthFt * 0.3048) / (wavelengthMeters(frequencyMHz) * coax.vf);
  const grow = Math.pow(10, (2 * lossDb) / 20); // down the cable and back, so twice
  const turn = 4 * Math.PI * waves;
  const size = Math.hypot(re, im) * grow;
  if (size >= 1) return null;
  const angle = Math.atan2(im, re) + turn;
  return gammaToZ(size * Math.cos(angle), size * Math.sin(angle), coax.z0);
}

/** A measurement the page is holding. */
export interface Measured {
  fileName: string;
  points: SweepPoint[]; // exactly as the analyzer saw them
  coaxId: string; // '' = measured right at the antenna
  coaxFeet: number;
}

/** The measurement as it would look at the antenna end of the coax. */
export function atTheAntenna(m: Measured): SweepPoint[] {
  const coax = COAX_TYPES.find(c => c.id === m.coaxId);
  if (!coax) return m.points;
  return m.points.flatMap(p => {
    const impedance = removeCoax(p.impedance, p.frequencyMHz, coax, m.coaxFeet);
    return impedance ? [{ ...p, impedance }] : []; // leave out points that noise has spoiled
  });
}
