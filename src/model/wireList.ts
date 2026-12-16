// wireList.ts - tools the antenna recipes share for laying out wires.

import type { Feed, Wire } from '../types';
import { wavelengthMeters } from './units';

/** Facts every recipe needs, whatever the antenna. */
export interface BuildContext {
  frequencyMHz: number;
  metalRadius: number; // the real wire or pipe, in meters
  necRadius: number; // the radius NEC-2 is given, slightly bigger for insulated wire
  velocityFactor: number; // 1 for bare metal
  segmentsPerHalfWave: number;
}

export type Point = [x: number, y: number, z: number];

/**
 * Collects wires and works out how many segments each one needs. NEC-2 is most
 * accurate when segments that meet are similar in length, so every wire is cut
 * using the same target length.
 */
export class WireList {
  wires: Wire[] = [];
  readonly segmentLength: number;
  private readonly radius: number;

  constructor(ctx: BuildContext) {
    this.radius = ctx.necRadius;
    // NEC-2 also needs segments at least twice as long as the radius, which matters for
    // pipe on VHF and UHF. Aim for 2.5 times, to stay clear of the limit.
    this.segmentLength = Math.max(wavelengthMeters(ctx.frequencyMHz) / 2 / ctx.segmentsPerHalfWave, this.radius * 2.5);
  }

  /**
   * odd: force an odd number of segments, so that one sits exactly in the middle.
   * Round down to a whole number when the segments would otherwise become too short.
   * segments: use exactly this many, for the rare wire that needs special care.
   */
  add(label: string, a: Point, b: Point, options: { parasitic?: boolean; odd?: boolean; segments?: number } = {}): Wire {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let segments = options.segments ?? Math.max(1, Math.round(length / this.segmentLength));
    if (options.odd && segments % 2 === 0) segments += 1; // % = remainder after dividing
    while (options.segments === undefined && segments > (options.odd ? 2 : 1) && length / segments < this.radius * 2.5) segments -= options.odd ? 2 : 1;
    const wire: Wire = {
      tag: this.wires.length + 1,
      label,
      x1: a[0], y1: a[1], z1: a[2],
      x2: b[0], y2: b[1], z2: b[2],
      radius: this.radius,
      segments,
      parasitic: options.parasitic,
    };
    this.wires.push(wire);
    return wire;
  }
}

/** Feed the middle segment of a wire. */
export function feedCenter(wire: Wire): Feed {
  return { tag: wire.tag, segment: Math.ceil(wire.segments / 2) };
}

/** Level wires spreading out from the base of a vertical. */
export function addRadials(list: WireList, count: number, length: number, z: number): void {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * 2 * Math.PI; // radians: a full circle is 2 * PI
    list.add(`Radial ${i + 1}`, [0, 0, z], [Math.cos(angle) * length, Math.sin(angle) * length, z], { parasitic: true });
  }
}

/**
 * Re-cut a half-wave element for a different thickness.
 * Fat elements act electrically longer than thin ones. The lengths in this program
 * were tuned with 14 AWG wire at 14.175 MHz; pipe, or any wire on UHF, is far fatter
 * compared with a wavelength. An element's reactance is close to
 *     -120 * (ln(length / diameter) - 1) * cot(PI * length)
 * so we solve for the new length that keeps that value the same.
 * The length going in and coming out is in wavelengths.
 */
export function matchThickness(length: number, radiusInWavelengths: number): number {
  const DESIGN_RADIUS = 0.000814 / (299.792458 / 14.175);
  const slimness = (radius: number) => Math.log(length / (2 * radius)) - 1;
  // cot(PI * L) equals tan(PI * (0.5 - L)), which is easier to undo with atan.
  const before = Math.tan(Math.PI * (0.5 - length));
  const after = (before * slimness(DESIGN_RADIUS)) / slimness(radiusInWavelengths);
  return 0.5 - Math.atan(after) / Math.PI;
}

/** Meters to cut for an element near a half wave, allowing for thickness and insulation. */
export function halfWaveElement(lengthInWaves: number, ctx: BuildContext): number {
  const wl = wavelengthMeters(ctx.frequencyMHz);
  return matchThickness(lengthInWaves, ctx.metalRadius / wl) * wl * ctx.velocityFactor;
}
