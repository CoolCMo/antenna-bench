// ferrite.ts - common-mode choke estimates.
//
// THE KEY IDEA: impedance grows with the SQUARE of the number of turns. Twice the
// turns gives four times the impedance, because each turn adds magnetism and each
// turn also feels all of it. One pass through the hole counts as one turn.
//
// LIMITS. These are maker's typical figures for one turn, scaled up. Ferrite varies
// by about 20%, and a real winding has stray capacitance that pulls the impedance
// down at higher frequencies, more so with many turns. Measure if it matters.

import { logInterpolate } from './coax';
import type { Units } from './units';

export interface FerriteMix {
  id: string;
  name: string;
  note: string;
  oneTurn: [mhz: number, ohms: number][]; // one turn on an FT240 core
}

export const FERRITE_MIXES: FerriteMix[] = [
  {
    id: '31',
    name: 'Mix 31 (best for 1–10 MHz)',
    note: 'Single-turn figures: Fair-Rite 2631803802.',
    oneTurn: [[1, 10.2], [5, 32.5], [10, 41], [25, 61], [100, 110], [250, 175]],
  },
  {
    id: '43',
    name: 'Mix 43 (best for 10–100 MHz)',
    note: 'Figures at 25 and 100 MHz are published. Below 25 MHz they are estimated, so expect more error on the low bands.',
    oneTurn: [[1, 7], [10, 30], [25, 46], [100, 108]],
  },
  {
    id: '61',
    name: 'Mix 61 (best above 100 MHz)',
    note: 'Below about 25 MHz mix 61 is a low-loss inductor: good for transformers, poor for HF chokes. Calculated from permeability 125; not valid above 30 MHz.',
    // Inductive reactance, 2 * PI * f * L, where one turn on an FT240-61 is 0.171 uH.
    oneTurn: [[1, 1.07], [30, 32.2]],
  },
];

export interface FerriteCore {
  id: string;
  name: string;
  outside: number; // millimeters
  inside: number;
  height: number;
}

export const FERRITE_CORES: FerriteCore[] = [
  { id: 'ft240', name: 'FT240', outside: 61, inside: 35.55, height: 12.7 },
  { id: 'ft140', name: 'FT140', outside: 35.55, inside: 23, height: 12.7 },
  { id: 'ft114', name: 'FT114', outside: 29, inside: 19, height: 7.5 },
];

/** The name to show, with the outside diameter: "FT240 (2.40 in)" or "FT240 (61 mm)". */
export function coreName(core: FerriteCore, units: Units): string {
  return `${core.name} (${units === 'imperial' ? `${(core.outside / 25.4).toFixed(2)} in` : `${Math.round(core.outside)} mm`})`;
}

/** How much magnetic path a toroid offers: its height times ln(outside / inside). */
function shape(core: FerriteCore): number {
  return core.height * Math.log(core.outside / core.inside);
}

/** Impedance of a choke, in ohms. `stacked` is the number of cores side by side. */
export function chokeImpedance(mix: FerriteMix, core: FerriteCore, stacked: number, turns: number, frequencyMHz: number): number {
  const oneTurn = (logInterpolate(mix.oneTurn, frequencyMHz) * shape(core)) / shape(FERRITE_CORES[0]);
  return oneTurn * stacked * turns * turns;
}

/** Fewest turns that reach a target impedance. */
export function turnsFor(target: number, mix: FerriteMix, core: FerriteCore, stacked: number, frequencyMHz: number): number {
  return Math.ceil(Math.sqrt(target / chokeImpedance(mix, core, stacked, 1, frequencyMHz)));
}
