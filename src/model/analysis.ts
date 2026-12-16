// analysis.ts - turns raw NEC numbers into the figures hams talk about.

import type { AntennaModel, Impedance, Pattern, PointResult, Wire } from '../types';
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

/** The middle of the segment the transmitter connects to. */
export function feedPosition(model: AntennaModel): { x: number; y: number; z: number } {
  const w = model.wires.find(wire => wire.tag === model.feed.tag) ?? model.wires[0];
  const t = (model.feed.segment - 0.5) / w.segments; // how far along the wire, 0 to 1
  return { x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t, z: w.z1 + (w.z2 - w.z1) * t };
}

export interface Check {
  level: 'error' | 'warn' | 'ok';
  text: string;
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
      checks.push({ level: 'warn', text: `${name}: segments are longer than 0.1 λ. Increase segments.` });
    }
    if (segment < w.radius * 4) {
      checks.push({ level: 'warn', text: `${name}: segments are under 4 times the wire radius. Use fewer segments or thinner wire.` });
    }
  }

  if (checks.length === 0) {
    checks.push({ level: 'ok', text: `All ${model.wires.length} wires pass: clear of the ground, and segment sizes suit NEC-2.` });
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
