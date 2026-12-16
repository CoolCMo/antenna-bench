// conductors.ts - what the antenna is made of, and what that does to radio current.
//
// JARGON
//   skin effect       radio current stays near the surface of metal. At 7 MHz it is
//                     only about 0.001 inch deep in copper. So the OUTSIDE is what
//                     matters: a thin coat of copper or zinc can hide steel beneath,
//                     and a pipe works as well as a solid rod.
//   conductivity      how easily a metal carries current. Copper is 58 million.
//   permeability      how magnetic a metal is (1 = not at all). Being magnetic squeezes
//                     the current into an even thinner skin, so steel is very lossy.
//   dielectric        any insulator. Its "dielectric constant" (er) says how much it
//                     slows a wave. Air is 1, polyethylene about 2.3, PVC about 3.
//   velocity factor   VF: how fast the wave travels along the wire compared with light.
//                     Insulation slows it a little, so insulated antennas are cut shorter.
//
// HOW INSULATION IS MODELED. NEC-2 only understands bare wire. The standard workaround
// gives it a slightly fatter bare wire with some extra inductance spread along it, which
// slows the wave by the same amount. (That is all the insulation really does.)

import type { Loading } from '../types';
import { awgRadiusMeters, formatThickness, wavelengthMeters, type Units } from './units';

const MU0 = 4e-7 * Math.PI; // magnetic constant, henries per meter
const INCH = 0.0254; // meters

interface Metal {
  conductivity: number; // siemens per meter
  permeability: number;
}

const COPPER: Metal = { conductivity: 5.8e7, permeability: 1 };
const COPPER_ALLOY_85: Metal = { conductivity: 4.93e7, permeability: 1 }; // 85% of copper
const ALUMINUM: Metal = { conductivity: 3.5e7, permeability: 1 }; // electrical grade wire
const ALUMINUM_TUBE: Metal = { conductivity: 2.5e7, permeability: 1 }; // 6061-T6
const ALUMINUM_5052: Metal = { conductivity: 2.0e7, permeability: 1 }; // WD-36 and fence wire alloys
const ZINC: Metal = { conductivity: 1.69e7, permeability: 1 };
const STEEL: Metal = { conductivity: 6e6, permeability: 100 }; // permeability varies a lot

export interface Conductor {
  id: string;
  group: string; // heading in the drop-down list
  name: string;
  showSize?: 'across' | 'outside'; // add the diameter after the name; see conductorName
  radius: number; // of the metal, in meters
  metal: Metal;
  coat?: { metal: Metal; thickness: number }; // plating over the main metal
  insulation?: { radius: number; er: number }; // outside radius of the insulation
  /** Resistance worked out elsewhere, as [MHz, ohms per meter]. Used for mixed strands. */
  resistanceTable?: [number, number][];
  note?: string;
}

// ---------------------------------------------------------------------------
// The catalog
// ---------------------------------------------------------------------------

function bareWire(group: string, prefix: string, metal: Metal, gauges: number[]): Conductor[] {
  return gauges.map(awg => {
    const radius = awgRadiusMeters(awg);
    return { id: `${prefix}${awg}`, group, name: `${awg} AWG`, showSize: 'across', radius, metal };
  });
}

/** Copper-clad steel, 30% conductivity grade. The copper is about 13% of the radius. */
function copperClad(awg: number, insulationInches?: number): Conductor {
  const radius = awgRadiusMeters(awg);
  return {
    id: insulationInches ? `ccsi${awg}` : `ccs${awg}`,
    group: insulationInches ? 'Insulated antenna and building wire' : 'Copper-clad steel wire (Copperweld)',
    name: insulationInches ? `${awg} AWG copper-clad steel, polyethylene jacket` : `${awg} AWG`,
    showSize: 'across',
    radius,
    metal: STEEL,
    coat: { metal: COPPER, thickness: radius * 0.13 },
    insulation: insulationInches ? { radius: radius + insulationInches * INCH, er: 2.3 } : undefined,
    note: '30% conductivity grade. Solid wire assumed; finely stranded copper-clad has thinner copper and more loss on the low bands.',
  };
}

function insulated(id: string, group: string, name: string, awg: number, insulationInches: number, er: number, note?: string): Conductor {
  const radius = awgRadiusMeters(awg);
  return { id, group, name, showSize: 'across', radius, metal: COPPER, insulation: { radius: radius + insulationInches * INCH, er }, note };
}

/**
 * Pipe, tube or conduit, sold by a nominal size that differs from its real diameter.
 * The nominal size is a trade name, so "1/2 in" stays "1/2 in" even in metric.
 */
function tubes(group: string, prefix: string, metal: Metal, sizes: [nominal: string, outside: number][], coat?: Conductor['coat'], note?: string): Conductor[] {
  return sizes.map(([nominal, outside]) => ({
    id: prefix + nominal.replace(/\W/g, '_'),
    group,
    name: `${nominal} in`,
    showSize: 'outside' as const,
    radius: (outside / 2) * INCH,
    metal,
    coat,
    note,
  }));
}

const MILITARY = 'Military surplus field wire';
const COMM = 'Telephone and data wire';
const BUILDING = 'Insulated antenna and building wire';

// EMT = thin-wall conduit. Rigid = heavy threaded conduit. Both come in steel and aluminum.
const EMT_SIZES: [string, number][] = [['1/2', 0.706], ['3/4', 0.922], ['1', 1.163], ['1-1/4', 1.51], ['1-1/2', 1.74], ['2', 2.197]];
const RIGID_SIZES: [string, number][] = [['1/2', 0.84], ['3/4', 1.05], ['1', 1.315], ['1-1/4', 1.66], ['1-1/2', 1.9], ['2', 2.375]];
const ZINC_NOTE = 'The zinc coat carries most of the current above about 10 MHz. Below that, current reaches the steel and loss climbs. Coating thickness is a typical value, not a measurement.';

// RF resistance of one WD-1A conductor, from tools/field_wire_resistance.py.
const WD1_RESISTANCE: [number, number][] = [[1.9, 0.19], [3.65, 0.32], [7.1, 0.6], [14.2, 1.16], [28.5, 2.05], [50, 2.8], [146, 3.85]];
const WD1_NOTE = 'Four copper and three steel strands. RF resistance was calculated from the strands, give or take about 15%: roughly twice solid copper of this size on 40 m and four times on 10 m.';

export const CONDUCTORS: Conductor[] = [
  ...bareWire('Bare copper wire', 'cu', COPPER, [8, 10, 12, 14, 16, 18, 20, 22]),
  ...bareWire('Bare aluminum wire', 'al', ALUMINUM, [8, 10, 12, 14]),
  { id: 'alfence17', group: 'Bare aluminum wire', name: '17 AWG electric fence wire', showSize: 'across', radius: 0.0225 * INCH, metal: ALUMINUM_5052, note: 'Fence wire alloys vary. This uses a typical figure, about 35% of copper.' },
  ...[12, 14, 16, 18].map(awg => copperClad(awg)),

  insulated('thhn10', BUILDING, '10 AWG THHN', 10, 0.024, 3.0),
  insulated('thhn12', BUILDING, '12 AWG THHN', 12, 0.019, 3.0),
  insulated('thhn14', BUILDING, '14 AWG THHN', 14, 0.019, 3.0),
  insulated('pvc18', BUILDING, '18 AWG hookup wire, PVC', 18, 0.03, 3.0),
  insulated('spk16', BUILDING, '16 AWG speaker wire, split apart', 16, 0.03, 3.0),
  copperClad(14, 0.025),
  copperClad(18, 0.025),

  // WD-1A/TT: MIL-DTL-49104. Conductor .033 in, insulation .070 in, conductors .0685 in apart.
  { id: 'wd1a', group: MILITARY, name: 'WD-1A/TT, one conductor', radius: 0.0165 * INCH, metal: COPPER, resistanceTable: WD1_RESISTANCE, insulation: { radius: 0.035 * INCH, er: 2.3 }, note: WD1_NOTE },
  {
    id: 'wd1a2', group: MILITARY, name: 'WD-1A/TT, both conductors joined', metal: COPPER,
    // Two wires side by side act like one fatter wire: the square root of (radius x spacing).
    radius: Math.sqrt(0.0165 * 0.0685) * INCH, resistanceTable: WD1_RESISTANCE.map(([f, r]) => [f, r / 2]),
    insulation: { radius: Math.sqrt(0.035 * 0.0685) * INCH, er: 2.3 }, note: `${WD1_NOTE} Join the two conductors at both ends.`,
  },
  { id: 'wd14', group: MILITARY, name: 'WD-1/TT or WD-14/TT, one conductor', radius: 0.0165 * INCH, metal: COPPER, resistanceTable: WD1_RESISTANCE, insulation: { radius: 0.044 * INCH, er: 2.5 }, note: WD1_NOTE },
  // WF-16/U: MIL-DTL-55425. Seven .0085 in strands of a hard copper alloy.
  { id: 'wf16', group: MILITARY, name: 'WF-16/U, one conductor', radius: 0.01275 * INCH, metal: COPPER_ALLOY_85, insulation: { radius: 0.0415 * INCH, er: 2.35 }, note: 'All copper alloy with no steel, so it has less loss than WD-1A.' },
  // WD-36/TT: .022 in solid 5052 aluminum with a .007 in polyethylene wall.
  { id: 'wd36', group: MILITARY, name: 'WD-36/TT assault wire, one conductor', radius: 0.011 * INCH, metal: ALUMINUM_5052, insulation: { radius: 0.018 * INCH, er: 2.28 }, note: 'Very light, thin and weak. Best for temporary antennas.' },

  insulated('cat5', COMM, '24 AWG, one wire from CAT5e', 24, 0.008, 2.3, 'Solid copper assumed. Cheap "CCA" cable is copper-coated aluminum.'),
  insulated('cat6', COMM, '23 AWG, one wire from CAT6', 23, 0.009, 2.3, 'Solid copper assumed. Cheap "CCA" cable is copper-coated aluminum.'),
  insulated('tel22', COMM, '22 AWG telephone station wire', 22, 0.01, 3.0),
  insulated('bell18', COMM, '18 AWG bell or thermostat wire', 18, 0.016, 3.0),
  { ...copperClad(18, 0.03), id: 'drop', group: COMM, name: '18 AWG telephone drop wire (copper-clad steel)', note: 'Strong, made to hang between poles. Dimensions are typical; they vary by maker.' },

  ...tubes('Copper pipe (type L or M)', 'cup', COPPER, [['1/4', 0.375], ['3/8', 0.5], ['1/2', 0.625], ['3/4', 0.875], ['1', 1.125], ['1-1/4', 1.375], ['1-1/2', 1.625], ['2', 2.125]]),
  ...tubes('Aluminum tubing (6061-T6)', 'alt', ALUMINUM_TUBE, [['3/8', 0.375], ['1/2', 0.5], ['5/8', 0.625], ['3/4', 0.75], ['7/8', 0.875], ['1', 1], ['1-1/8', 1.125], ['1-1/4', 1.25], ['1-1/2', 1.5], ['2', 2]]),
  ...tubes('Aluminum conduit, EMT', 'ale', ALUMINUM_TUBE, EMT_SIZES),
  ...tubes('Aluminum conduit, rigid', 'alr', ALUMINUM_TUBE, RIGID_SIZES),
  ...tubes('Galvanized steel conduit, EMT', 'gse', STEEL, EMT_SIZES, { metal: ZINC, thickness: 20e-6 }, ZINC_NOTE),
  ...tubes('Galvanized steel conduit, rigid', 'gsr', STEEL, RIGID_SIZES, { metal: ZINC, thickness: 45e-6 }, ZINC_NOTE),
];

/** The name to show, with the diameter in the chosen units: "14 AWG (1.63 mm)". */
export function conductorName(c: Conductor, units: Units): string {
  if (!c.showSize) return c.name;
  return `${c.name} (${formatThickness(units, c.radius * 2)}${c.showSize === 'outside' ? ' outside' : ''})`;
}

export function getConductor(id: string): Conductor {
  return CONDUCTORS.find(c => c.id === id) ?? CONDUCTORS.find(c => c.id === 'cu14')!;
}

// ---------------------------------------------------------------------------
// Resistance
// ---------------------------------------------------------------------------

/** A complex number: a real part and an imaginary part. */
type Complex = [re: number, im: number];
const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const divide = (a: Complex, b: Complex): Complex => {
  const size = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / size, (a[1] * b[0] - a[0] * b[1]) / size];
};

function skinDepth(metal: Metal, hertz: number): number {
  return 1 / Math.sqrt(Math.PI * hertz * MU0 * metal.permeability * metal.conductivity);
}

/** Resistance of a square patch of thick metal surface, in ohms. */
function surfaceResistance(metal: Metal, hertz: number): number {
  return 1 / (metal.conductivity * skinDepth(metal, hertz));
}

/**
 * RF resistance in ohms per meter of length.
 * For plated metal, treat the coat as a very short transmission line that ends in the
 * metal underneath: if the coat is several skin depths thick, the current never gets
 * to the far end and the metal underneath makes no difference.
 */
export function resistancePerMeter(c: Conductor, frequencyMHz: number): number {
  if (c.resistanceTable) return interpolate(c.resistanceTable, frequencyMHz);
  const hertz = frequencyMHz * 1e6;
  let surface = surfaceResistance(c.metal, hertz);

  if (c.coat) {
    const r1 = surfaceResistance(c.coat.metal, hertz);
    const z1: Complex = [r1, r1]; // a metal surface has equal resistance and reactance
    const z2: Complex = [surface, surface];
    const x = c.coat.thickness / skinDepth(c.coat.metal, hertz);
    // tanh of the complex number (x + jx)
    const bottom = Math.cosh(2 * x) + Math.cos(2 * x);
    const tanh: Complex = [Math.sinh(2 * x) / bottom, Math.sin(2 * x) / bottom];
    surface = multiply(z1, divide(add(z2, multiply(z1, tanh)), add(z1, multiply(z2, tanh))))[0];
  }
  return surface / (2 * Math.PI * c.radius); // spread around the outside of the wire
}

/** Straight line between points on log-log paper. Past the ends, extend the last line. */
function interpolate(table: [number, number][], x: number): number {
  let i = table.findIndex(([px]) => px >= x);
  if (i === -1) i = table.length - 1;
  if (i === 0) i = 1;
  const [x1, y1] = table[i - 1];
  const [x2, y2] = table[i];
  return y1 * Math.pow(y2 / y1, Math.log(x / x1) / Math.log(x2 / x1));
}

// ---------------------------------------------------------------------------
// Velocity factor
// ---------------------------------------------------------------------------
// One number describes the insulation completely: "slowing", which is
//     (1 - 1/er) * ln(insulation radius / metal radius)
// The velocity factor follows from it. LOOP sets how far out from the wire its field
// effectively reaches, in wavelengths; it was fitted to this program's own NEC-2 runs.

const LOOP = 0.0765;
const reach = (radius: number, frequencyMHz: number) => Math.log((LOOP * wavelengthMeters(frequencyMHz)) / radius);

/** The velocity factor this wire should have, worked out from its insulation. */
export function catalogVelocityFactor(c: Conductor, frequencyMHz: number): number {
  if (!c.insulation) return 1;
  const slowing = (1 - 1 / c.insulation.er) * Math.log(c.insulation.radius / c.radius);
  return Math.sqrt(1 - slowing / reach(c.radius, frequencyMHz));
}

export interface ResolvedConductor {
  radius: number; // the radius to give NEC-2
  loading: Loading;
  velocityFactor: number;
}

/**
 * Work out everything NEC-2 needs to know about a conductor at one frequency.
 * measuredVf replaces the calculated velocity factor when you have measured your own.
 */
export function resolveConductor(c: Conductor, frequencyMHz: number, measuredVf?: number): ResolvedConductor {
  const velocityFactor = measuredVf ?? catalogVelocityFactor(c, frequencyMHz);

  // Plain bare wire: NEC-2 can work out the resistance itself from the conductivity.
  if (velocityFactor >= 1 && !c.coat && !c.resistanceTable) {
    return { radius: c.radius, loading: { kind: 'metal', conductivity: c.metal.conductivity }, velocityFactor: 1 };
  }

  // Everything else: we work out resistance and inductance per meter ourselves.
  const slowing = (1 - velocityFactor * velocityFactor) * reach(c.radius, frequencyMHz);
  const ohmsPerMeter = resistancePerMeter(c, frequencyMHz);
  const insideMetal = ohmsPerMeter / (2 * Math.PI * frequencyMHz * 1e6); // skin effect adds equal reactance
  return {
    radius: c.radius * Math.exp(slowing),
    loading: { kind: 'perMeter', ohms: ohmsPerMeter, henries: (MU0 / (2 * Math.PI)) * slowing + insideMetal },
    velocityFactor,
  };
}
