// types.ts - the shapes of the data that move around the program.
//
// An "interface" is a checklist: it says which named values an object must have
// and what kind each one is. It produces no running code; TypeScript uses it to
// catch mistakes before the program runs.
//
// COORDINATES. Everything in this program uses the same axes NEC-2 uses, in meters:
//     X = forward (the direction a beam points)
//     Y = sideways (the direction most wires run)
//     Z = up, with the ground at Z = 0
// Only the 3D viewer uses different axes, and it converts at the last moment.

/** A straight wire. NEC cuts it into equal pieces called segments. */
export interface Wire {
  tag: number; // NEC's ID number for the wire, starting at 1
  label: string; // the name people see
  x1: number; y1: number; z1: number; // one end
  x2: number; y2: number; z2: number; // the other end
  radius: number; // meters
  segments: number;
  parasitic?: boolean; // true = not connected to the feedline. "?" = may be left out.
}

/** Where the transmitter connects: segment number `segment` of wire `tag`. */
export interface Feed {
  tag: number;
  segment: number; // the first segment is 1
}

// The | symbol means "one of these".
export type Ground = 'free' | 'perfect' | 'real';

/** Real ground, described by two numbers. See soil.ts. */
export interface Soil {
  dielectric: number;
  conductivity: number; // siemens per meter
}

/** A resistor placed in one segment, such as the one that terminates a rhombic. */
export interface Resistor {
  tag: number;
  segment: number;
  ohms: number;
  henries?: number; // give this too, and it's a coil. The ohms are then the coil's own loss.
}

/**
 * How the metal and its insulation affect the current. Either NEC-2 works it out from
 * the conductivity, or we give it resistance and inductance for each meter of wire.
 * "kind" says which one it is, so the program can tell them apart.
 */
export type Loading =
  | { kind: 'metal'; conductivity: number }
  | { kind: 'perMeter'; ohms: number; henries: number };

/** Everything the solver needs to know about one antenna. */
export interface AntennaModel {
  title: string;
  wires: Wire[];
  feed: Feed;
  resistors: Resistor[]; // an empty list for most antennas
  ground: Ground;
  soil: Soil; // used only when ground is 'real'
  frequencyMHz: number;
  cutForMHz?: number; // the segments are short enough up to here. Normally frequencyMHz.
  /** A function, because the resistance of metal changes with frequency. */
  loadingAt: (frequencyMHz: number) => Loading;
}

/** A finding about a model: something wrong, something doubtful, or all clear. */
export interface Check {
  level: 'error' | 'warn' | 'ok';
  text: string;
}

/** Feedpoint impedance: R is resistance, X is reactance, both in ohms. */
export interface Impedance {
  R: number;
  X: number;
}

/**
 * Gain in every direction, as a table.
 * theta = angle down from straight up (0 = zenith, 90 = horizon, 180 = straight down).
 * phi   = angle around the horizon from +X toward +Y.
 */
export interface Pattern {
  thetaStep: number;
  phiStep: number;
  thetaCount: number;
  phiCount: number;
  gain: number[]; // dBi. Position in the list = phiIndex * thetaCount + thetaIndex
}

/** The answer for one frequency. */
export interface PointResult {
  frequencyMHz: number;
  impedance: Impedance;
  efficiencyPct: number; // power not lost in the wire or in a resistor
  resistorPct: number; // power turned to heat in a terminating resistor
  radiatedPct: number; // power that gets away: not lost in the wire OR the ground
  pattern: Pattern;
}

/** One step of a frequency sweep. */
export interface SweepPoint {
  frequencyMHz: number;
  impedance: Impedance;
}
