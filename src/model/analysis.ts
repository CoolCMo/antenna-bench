// analysis.ts - turns raw NEC numbers into the figures hams talk about.

import type { AntennaModel, Check, Feed, Impedance, Pattern, PointResult, Wire } from '../types';
import { wavelengthMeters } from './units';

/**
 * Standing wave ratio against a line of impedance z0.
 * rho is the fraction of the voltage wave that bounces back from the antenna.
 */
export function swr(z: Impedance, z0 = 50): number {
  const rho = Math.hypot(z.R - z0, z.X) / Math.hypot(z.R + z0, z.X);
  return rho >= 0.9999 ? 999 : (1 + rho) / (1 - rho);
}

/** Gain in one direction. elevation: 0 = horizon, 90 = straight up. */
export function gainAt(p: Pattern, elevationDeg: number, phiDeg: number): number {
  const t = Math.round((90 - elevationDeg) / p.thetaStep);
  const f = ((Math.round(phiDeg / p.phiStep) % p.phiCount) + p.phiCount) % p.phiCount;
  return p.gain[f * p.thetaCount + t] ?? -999; // ?? = "use this if there is no value"
}

export interface Peak {
  gain: number;
  elevation: number;
  phi: number;
}

/**
 * The strongest direction. A dipole in free space is equally strong in a whole ring
 * of directions, so ties go to the one nearest the horizon, then nearest forward.
 */
export function findPeak(p: Pattern): Peak {
  const gain = p.gain.reduce((a, b) => Math.max(a, b), -Infinity);
  let best: Peak = { gain, elevation: 90, phi: 180 };
  for (let f = 0; f < p.phiCount; f++) {
    for (let t = 0; t < p.thetaCount; t++) {
      if (p.gain[f * p.thetaCount + t] < gain - 0.001) continue; // not a winner; try the next
      const elevation = 90 - t * p.thetaStep;
      const phi = f * p.phiStep;
      const offAxis = (angle: number) => Math.min(angle, 360 - angle); // 350 is 10 from forward
      const lower = Math.abs(elevation) - Math.abs(best.elevation);
      if (lower < 0 || (lower === 0 && offAxis(phi) < offAxis(best.phi))) best = { gain, elevation, phi };
    }
  }
  return best;
}

/** Peak gain minus the gain in the opposite direction at the same elevation. */
export function frontToBack(p: Pattern, peak: Peak): number {
  return peak.gain - gainAt(p, peak.elevation, peak.phi + 180);
}

/**
 * Decibels to a distance from the center of a polar plot (1 = outer ring).
 * This is the ARRL scale used in antenna books: each 2 dB shrinks it to 89%.
 */
export function plotRadius(dbBelowPeak: number): number {
  return Math.pow(0.89, Math.min(60, Math.max(0, dbBelowPeak)) / 2);
}

export function wireLength(w: Wire): number {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1);
}

/** The middle of one segment, such as the feedpoint or a terminating resistor. */
export function segmentPosition(model: AntennaModel, spot: Feed): { x: number; y: number; z: number } {
  const w = model.wires.find(wire => wire.tag === spot.tag) ?? model.wires[0];
  const t = (spot.segment - 0.5) / w.segments; // how far along the wire, 0 to 1
  return { x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t, z: w.z1 + (w.z2 - w.z1) * t };
}

/** What sits between the antenna and the coax. */
export interface Matching {
  /** Impedance step-down: 49 means a 49:1 transformer, 1 means none. A list means
   *  "pick whichever of these gives the lowest SWR". */
  transformer: number | number[];
  baseCoil?: boolean; // use a tapped coil at the base instead, as 5/8-wave verticals do
  tunedLoop?: boolean; // use a capacitor and a small coupling loop, as magnetic loops do
}

/** A tapped coil, with the values worked out for one antenna. */
export interface BaseCoil {
  henries: number; // cancels the antenna's reactance
  ratio: number; // the tap acts as a transformer: antenna resistance over coax impedance
}

/** Design the coil. It only works on an antenna with negative (capacitive) reactance. */
export function designBaseCoil(z: Impedance, frequencyMHz: number, z0 = 50): BaseCoil | null {
  if (z.X >= 0) return null;
  return { henries: -z.X / (2 * Math.PI * frequencyMHz * 1e6), ratio: z.R / z0 };
}

/** A magnetic loop's capacitor, and how hard its small coupling loop works. */
export interface LoopTuning {
  farads: number; // cancels the loop's reactance
  ratio: number; // the coupling loop acts as a transformer: loop resistance over coax impedance
}

/** Tune a loop. It only works while the loop is small enough to act like a coil (positive X). */
export function designLoopTuning(z: Impedance, frequencyMHz: number, z0 = 50): LoopTuning | null {
  if (z.X <= 0 || z.R <= 0) return null;
  return { farads: 1 / (2 * Math.PI * frequencyMHz * 1e6 * z.X), ratio: z.R / z0 };
}

/** The matching parts, once they have been chosen for one antenna at one frequency. */
export interface MatchingParts {
  transformer: number;
  coil: BaseCoil | null;
  loop?: LoopTuning | null;
}

export function designMatching(z: Impedance, frequencyMHz: number, matching: Matching): MatchingParts {
  const choices = [matching.transformer].flat(); // a single number becomes a list of one
  const swrWith = (n: number) => swr({ R: z.R / n, X: z.X / n });
  const transformer = choices.reduce((best, n) => (swrWith(n) < swrWith(best) ? n : best));
  return { transformer, coil: matching.baseCoil ? designBaseCoil(z, frequencyMHz) : null, loop: matching.tunedLoop ? designLoopTuning(z, frequencyMHz) : null };
}

/** Impedance seen by the coax. The transformer or coil is treated as perfect. */
export function lineSide(z: Impedance, frequencyMHz: number, parts: MatchingParts): Impedance {
  if (parts.coil) {
    const coilX = 2 * Math.PI * frequencyMHz * 1e6 * parts.coil.henries;
    return { R: z.R / parts.coil.ratio, X: (z.X + coilX) / parts.coil.ratio };
  }
  if (parts.loop) {
    const capacitorX = -1 / (2 * Math.PI * frequencyMHz * 1e6 * parts.loop.farads);
    return { R: z.R / parts.loop.ratio, X: (z.X + capacitorX) / parts.loop.ratio };
  }
  return { R: z.R / parts.transformer, X: z.X / parts.transformer };
}

/** The matching parts in words, or null if the coax connects straight to the antenna. */
export function describeMatching(parts: MatchingParts): string | null {
  if (parts.coil) return `${(parts.coil.henries * 1e6).toPrecision(3)} µH tapped coil`;
  if (parts.loop) return `${Number((parts.loop.farads * 1e12).toPrecision(3))} pF capacitor and a coupling loop`;
  // Under 1 means it steps up instead of down, which is written the other way around.
  if (parts.transformer < 1) return `1:${Number((1 / parts.transformer).toFixed(1))} transformer`;
  return parts.transformer > 1 ? `${parts.transformer}:1 transformer` : null;
}

/** One way to build an L-network: two parts that match any impedance to the coax. */
export interface LNetwork {
  shuntAcross: 'antenna' | 'coax'; // which side the part to ground goes on
  seriesX: number; // ohms. Positive means a coil, negative a capacitor.
  shuntX: number;
}

/**
 * Both L-networks that match z to the coax. This is what an antenna tuner does.
 * The part to ground goes on whichever side has the higher resistance.
 */
export function designLNetworks(z: Impedance, z0 = 50): LNetwork[] {
  const found: LNetwork[] = [];
  const size = z.R * z.R + z.X * z.X;
  if (z.R <= 0) return found;

  // Part to ground across the antenna. Work in admittance (1/Z): G and B.
  const G = z.R / size;
  const B = -z.X / size;
  if (G < 1 / z0) {
    const target = Math.sqrt(G / z0 - G * G); // total B that leaves exactly z0 ohms of resistance
    for (const total of [target, -target]) {
      const reactanceLeft = -total / (G * G + total * total);
      found.push({ shuntAcross: 'antenna', shuntX: -1 / (total - B), seriesX: -reactanceLeft });
    }
  }
  // Part to ground across the coax.
  if (z.R < z0) {
    const total = Math.sqrt(z.R * (z0 - z.R));
    for (const x of [total, -total]) {
      found.push({ shuntAcross: 'coax', seriesX: x - z.X, shuntX: -(z.R * z.R + x * x) / x });
    }
  }
  return found;
}

/** A reactance as a real part: "1.25 µH" for a coil or "330 pF" for a capacitor. */
export function partValue(ohms: number, frequencyMHz: number): string {
  const omega = 2 * Math.PI * frequencyMHz * 1e6;
  return ohms >= 0 ? `${((ohms / omega) * 1e6).toPrecision(3)} µH coil` : `${Number((-1e12 / (omega * ohms)).toPrecision(3))} pF capacitor`;
}

/** Look for geometry that NEC-2 cannot handle, or handles badly. */
export function checkModel(model: AntennaModel): Check[] {
  const wl = wavelengthMeters(model.frequencyMHz);
  const checks: Check[] = [];

  for (const w of model.wires) {
    const name = `Wire ${w.tag} (${w.label})`;
    const segment = wireLength(w) / w.segments;
    const lowest = Math.min(w.z1, w.z2);

    if (model.ground !== 'free' && lowest <= w.radius) {
      checks.push({ level: 'error', text: `${name} touches or goes below the ground. Raise the antenna.` });
    } else if (model.ground === 'real' && lowest < wl * 0.001) {
      checks.push({ level: 'warn', text: `${name} is extremely close to the ground (under 0.001 λ). Results may be off.` });
    }
    if (segment > wl * 0.1) {
      // A segment also has to be longer than the wire is thick. When that's what limits it, more
      // segments can't help.
      const tooThick = wireLength(w) / (w.segments + 2) < w.radius * 2.5;
      checks.push({ level: 'warn', text: `${name}: segments are longer than 0.1 λ${tooThick ? ', and it\'s too thick for shorter ones. Use something thinner, or a lower frequency.' : '. Increase segments.'}` });
    }
    if (segment < w.radius * 2) {
      checks.push({ level: 'warn', text: `${name}: segments are under twice its radius. Use fewer segments or something thinner.` });
    }
  }

  if (checks.length === 0) {
    checks.push({ level: 'ok', text: 'Every wire is clear of the ground, and the segment sizes suit NEC-2.' });
  }
  return checks;
}

/**
 * NEC's built-in honesty test, the "average gain test". With no lossy ground, the
 * power that gets away must equal the input power minus the heat in the wire. If
 * it does not, the model is bad, however believable its gain figure looks.
 */
export function checkPowerBalance(model: AntennaModel, result: PointResult): Check | null {
  if (model.ground === 'real') return null; // soil soaks up power, so no test is possible
  const errorDb = 10 * Math.log10(result.radiatedPct / result.efficiencyPct);
  return {
    level: Math.abs(errorDb) < 0.25 ? 'ok' : 'warn',
    text: `Average gain test: power balances to within ${Math.abs(errorDb).toFixed(2)} dB. Under 0.25 dB is good.`,
  };
}
