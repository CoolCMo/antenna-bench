// templates.ts - the built-in antennas.
//
// Each template is a recipe with these parts:
//   params   the controls it needs (name, range, starting value)
//   match    what goes between the antenna and the coax, if anything
//   build    a function that turns the control values into wires
//
// Axes: X = forward, Y = sideways, Z = up. Meters throughout.
//
// The length factors were tuned by running this program's own NEC-2 engine with
// 14 AWG copper, at each template's starting height, over average ground.

import type { Check, Feed, Resistor, Wire } from '../types';
import type { Matching } from './analysis';
import { heightForGoal, longestLeg, shapeFromLeg, shapeFromSpace } from './rhombic';
import { wavelengthMeters } from './units';
import { addRadials, feedCenter, halfWaveElement, WireList, type BuildContext } from './wireList';

/** Values of all the controls, such as { height: 10.5, apex: 180 }. */
export type ParamValues = Record<string, number>;

/** Describes one control. */
export interface Param {
  key: string;
  label: string;
  /** Decides how it is shown. A 'choice' is a drop-down list; its value is 0, 1, 2 ... */
  kind: 'length' | 'typedLength' | 'scale' | 'degrees' | 'count' | 'percent' | 'waves' | 'ohms' | 'choice';
  min: number;
  max: number;
  step: number;
  start: number;
  options?: string[]; // for a 'choice'
  showIf?: (p: ParamValues) => boolean; // hide the control when it has no effect
}

/** A line in the Dimensions box. Give meters, and it is shown in feet or meters. */
export interface Fact {
  label: string;
  meters?: number;
  text?: string;
}

export interface Built {
  wires: Wire[];
  feed: Feed;
  resistors?: Resistor[];
  facts?: Fact[];
  notes?: Check[]; // advice about this antenna
}

export interface Template {
  id: string;
  name: string;
  description: string;
  params: Param[];
  match?: (p: ParamValues) => Matching;
  /** Starting value for "segments per half wave". Big antennas need fewer, for speed. */
  segments?: number;
  build: (p: ParamValues, ctx: BuildContext) => Built;
}

// ---------------------------------------------------------------------------
// Controls that several recipes share
// ---------------------------------------------------------------------------

// "start" can differ from one recipe to the next, so this one is a function.
const heightParam = (start: number, min = 1): Param => ({ key: 'height', label: 'Height', kind: 'length', min, max: 50, step: 0.1, start });
const scaleParam = (key: string, label: string): Param => ({ key, label, kind: 'scale', min: 0.7, max: 1.3, step: 0.005, start: 1 });
const baseParam: Param = { key: 'base', label: 'Base height', kind: 'length', min: 0.1, max: 15, step: 0.1, start: 0.5 };
const radialsParam: Param = { key: 'radials', label: 'Radials', kind: 'count', min: 2, max: 12, step: 1, start: 4 };
const choice = (key: string, label: string, options: string[], start = 0): Param => ({ key, label, kind: 'choice', min: 0, max: options.length - 1, step: 1, start, options });

/** Transformer ratios to choose from when feeding a half wave at its end. */
const END_FED_RATIOS = [64, 49, 36, 25, 16, 9, 4];

/** Length of a short wire that stands in for the outside of the coax. */
const COAX_SHIELD = 0.05; // wavelengths

// Yagi designs, by number of elements. Every number is in wavelengths, so one
// design works on any band. They came from an automatic search with the NEC-2
// engine: best gain in free space while keeping the front-to-back ratio near 20 dB
// (10 dB for 2 elements) and SWR under 1.8 from 14.0 to 14.35 MHz, 14 AWG copper.
interface YagiElement {
  length: number;
  x: number; // position along the boom; the driven element is at 0
}
interface YagiDesign {
  reflector: YagiElement;
  driven: number; // length only
  directors: YagiElement[];
}
const YAGI_DESIGNS: Record<number, YagiDesign> = {
  2: {
    reflector: { length: 0.4982, x: -0.1574 },
    driven: 0.4781,
    directors: [],
  },
  3: {
    reflector: { length: 0.4984, x: -0.2003 },
    driven: 0.4863,
    directors: [{ length: 0.4619, x: 0.1579 }],
  },
  4: {
    reflector: { length: 0.5026, x: -0.1663 },
    driven: 0.4893,
    directors: [
      { length: 0.4748, x: 0.0975 },
      { length: 0.449, x: 0.3175 },
    ],
  },
  5: {
    reflector: { length: 0.5009, x: -0.1446 },
    driven: 0.4879,
    directors: [
      { length: 0.474, x: 0.129 },
      { length: 0.4698, x: 0.3838 },
      { length: 0.4579, x: 0.6548 },
    ],
  },
  6: {
    reflector: { length: 0.5078, x: -0.133 },
    driven: 0.4906,
    directors: [
      { length: 0.4765, x: 0.1025 },
      { length: 0.4693, x: 0.3348 },
      { length: 0.4673, x: 0.6385 },
      { length: 0.4547, x: 0.9171 },
    ],
  },
  7: {
    reflector: { length: 0.4984, x: -0.2112 },
    driven: 0.4845,
    directors: [
      { length: 0.4701, x: 0.1707 },
      { length: 0.4442, x: 0.3452 },
      { length: 0.4646, x: 0.5199 },
      { length: 0.4622, x: 0.8426 },
      { length: 0.4582, x: 1.1339 },
    ],
  },
};

// ---------------------------------------------------------------------------
// The recipes
// ---------------------------------------------------------------------------

export const TEMPLATES: Template[] = [
  {
    id: 'dipole',
    name: 'Dipole / Inverted-V',
    description: 'Half-wave wire fed in the middle. Lower the apex angle to droop the ends into an inverted-V.',
    params: [
      heightParam(10.5),
      scaleParam('length', 'Length scale'),
      { key: 'apex', label: 'Apex angle', kind: 'degrees', min: 60, max: 180, step: 5, start: 180 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const total = halfWaveElement(0.488, ctx) * p.length;
      // A one-segment wire joins the two legs at the top, and the feed goes there.
      // That puts the feedpoint exactly in the center at any apex angle.
      const gap = list.segmentLength / 2;
      const leg = total / 2 - gap;
      const halfApex = (p.apex / 2) * (Math.PI / 180); // JavaScript trig uses radians
      const tipY = gap + leg * Math.sin(halfApex);
      const tipZ = p.height - leg * Math.cos(halfApex);

      list.add('Left leg', [0, -tipY, tipZ], [0, -gap, p.height]);
      const feed = list.add('Feedpoint', [0, -gap, p.height], [0, gap, p.height], { odd: true });
      list.add('Right leg', [0, gap, p.height], [0, tipY, tipZ]);
      return { wires: list.wires, feed: feedCenter(feed), facts: [{ label: 'Total length', meters: total }, { label: 'Each leg', meters: total / 2 }] };
    },
  },
  {
    id: 'delta_loop',
    name: 'Full-Wave Delta Loop',
    description: 'One-wavelength triangle, fed a quarter wave down from the top for low-angle, vertically polarized DX.',
    params: [
      { ...baseParam, label: 'Bottom wire height', max: 30, start: 3 }, // ...baseParam = copy it, then change these
      scaleParam('length', 'Length scale'),
      { key: 'width', label: 'Bottom wire share', kind: 'percent', min: 20, max: 45, step: 1, start: 33 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const perimeter = 1.062 * wl * ctx.velocityFactor * p.length;
      const width = (perimeter * p.width) / 100;
      const side = (perimeter - width) / 2;
      // Pythagoras gives the height of the triangle.
      const top = p.base + Math.sqrt(side * side - (width / 2) ** 2);

      list.add('Bottom', [0, -width / 2, p.base], [0, width / 2, p.base]);
      const right = list.add('Right side', [0, width / 2, p.base], [0, 0, top]);
      list.add('Left side', [0, 0, top], [0, -width / 2, p.base]);

      // The right side runs bottom to top, so measure back down from the top.
      const fromBottom = Math.max(0, side - 0.25 * wl) / side; // 0 to 1
      const segment = Math.min(right.segments, Math.floor(fromBottom * right.segments) + 1);
      return {
        wires: list.wires,
        feed: { tag: right.tag, segment },
        facts: [{ label: 'Wire around the loop', meters: perimeter }, { label: 'Top height', meters: top }, { label: 'Feedpoint, up the side', meters: side * fromBottom }],
      };
    },
  },
  {
    id: 'moxon',
    name: 'Moxon Rectangle (2-El)',
    description: 'Compact two-element beam. Folding the tips toward each other gives a deep null off the back.',
    params: [heightParam(10), scaleParam('size', 'Overall scale'), { ...scaleParam('gap', 'Tip gap scale'), min: 0.5, max: 2 }],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      // L. B. Cebik's (W4RNL) design equations. They depend on wire thickness,
      // through d = the logarithm of the wire diameter in wavelengths.
      const d = Math.log10((2 * ctx.metalRadius) / wl);
      const vf = ctx.velocityFactor; // shortens the wires, but not the gaps between them
      const scale = wl * p.size;
      const a = (-0.0008571428571 * d * d - 0.009571428571 * d + 0.3398571429) * scale * vf; // width
      const b = (-0.002142857143 * d * d - 0.02035714286 * d + 0.008) * scale * vf; // driven tail
      const c = (0.001809523381 * d * d + 0.01780952381 * d + 0.05164285714) * scale * p.gap; // tip gap
      const e = (0.001 * d + 0.07178571429) * scale * vf; // reflector tail
      const half = a / 2;
      const front = (b + c + e) / 2;
      const z = p.height;

      const driven = list.add('Driven element', [front, -half, z], [front, half, z], { odd: true });
      list.add('Driven tail L', [front, -half, z], [front - b, -half, z]);
      list.add('Driven tail R', [front, half, z], [front - b, half, z]);
      list.add('Reflector', [-front, -half, z], [-front, half, z], { parasitic: true });
      list.add('Reflector tail L', [-front, -half, z], [-front + e, -half, z], { parasitic: true });
      list.add('Reflector tail R', [-front, half, z], [-front + e, half, z], { parasitic: true });
      return { wires: list.wires, feed: feedCenter(driven), facts: [{ label: 'Width', meters: a }, { label: 'Front to back', meters: b + c + e }, { label: 'Tip gap', meters: c }] };
    },
  },
  {
    id: 'yagi',
    name: 'Yagi-Uda Beam (2–7 El)',
    description: 'Directional beam: a reflector behind the driven element and directors in front of it.',
    params: [
      { key: 'elements', label: 'Elements', kind: 'count', min: 2, max: 7, step: 1, start: 3 },
      heightParam(12),
      scaleParam('boom', 'Boom scale'),
      { ...scaleParam('length', 'Element scale'), min: 0.9, max: 1.1, step: 0.002 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const design = YAGI_DESIGNS[p.elements];
      const element = (label: string, length: number, x: number, parasitic: boolean) => {
        const half = (halfWaveElement(length, ctx) * p.length) / 2;
        const at = x * wl * p.boom;
        return list.add(label, [at, -half, p.height], [at, half, p.height], { odd: true, parasitic });
      };
      element('Reflector', design.reflector.length, design.reflector.x, true);
      const driven = element('Driven element', design.driven, 0, false);
      design.directors.forEach((dir, i) => element(`Director ${i + 1}`, dir.length, dir.x, true));
      const positions = list.wires.map(w => w.x1);
      return { wires: list.wires, feed: feedCenter(driven), facts: [{ label: 'Boom length', meters: Math.max(...positions) - Math.min(...positions) }] };
    },
  },
  {
    id: 'inv_l',
    name: 'Inverted-L',
    description: 'Quarter-wave wire that goes up, then bends level. Saves height on the low bands.',
    params: [
      baseParam,
      scaleParam('length', 'Length scale'),
      { key: 'riser', label: 'Vertical share', kind: 'percent', min: 20, max: 90, step: 1, start: 50 },
      radialsParam,
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const total = (halfWaveElement(0.488, ctx) / 0.488) * 0.254 * p.length;
      const up = (total * p.riser) / 100;
      const riser = list.add('Vertical riser', [0, 0, p.base], [0, 0, p.base + up]);
      list.add('Level top', [0, 0, p.base + up], [0, total - up, p.base + up]);
      addRadials(list, p.radials, 0.25 * wl * ctx.velocityFactor, p.base);
      return { wires: list.wires, feed: { tag: riser.tag, segment: 1 }, facts: [{ label: 'Wire, not counting radials', meters: total }, { label: 'Top height', meters: p.base + up }] };
    },
  },
  {
    id: 'efhw',
    name: 'End-Fed Half-Wave (EFHW)',
    description: 'Half-wave wire fed at one end, where impedance is very high, through a 49:1 transformer.',
    match: p => ({ transformer: p.ratio === 0 ? 49 : END_FED_RATIOS }),
    params: [
      heightParam(8),
      scaleParam('length', 'Length scale'),
      { key: 'counterpoise', label: 'Counterpoise (% of λ)', kind: 'percent', min: 2, max: 15, step: 1, start: 5 },
      choice('ratio', 'Transformer', ['49:1', 'Best fit for this antenna']),
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const length = halfWaveElement(0.484, ctx) * p.length;
      // Current needs something to push against, so a real EFHW has a short
      // counterpoise (often just the coax shield). Here it is a short wire.
      const start = -length / 2;
      list.add('Counterpoise', [0, start - (p.counterpoise / 100) * wl, p.height], [0, start, p.height]);
      const radiator = list.add('Radiator', [0, start, p.height], [0, length / 2, p.height]);
      return { wires: list.wires, feed: { tag: radiator.tag, segment: 1 }, facts: [{ label: 'Radiator', meters: length }, { label: 'Counterpoise', meters: (p.counterpoise / 100) * wl }] };
    },
  },
  {
    id: 'vertical',
    name: '1/4-Wave Vertical',
    description: 'Quarter-wave vertical fed at the bottom against elevated radials. Low angle, all directions.',
    params: [baseParam, scaleParam('length', 'Radiator scale'), radialsParam, scaleParam('radialLength', 'Radial scale')],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const height = halfWaveElement(0.488, ctx) * (0.247 / 0.488) * p.length;
      const radial = 0.25 * wavelengthMeters(ctx.frequencyMHz) * ctx.velocityFactor * p.radialLength;
      const radiator = list.add('Radiator', [0, 0, p.base], [0, 0, p.base + height]);
      addRadials(list, p.radials, radial, p.base);
      return { wires: list.wires, feed: { tag: radiator.tag, segment: 1 }, facts: [{ label: 'Radiator', meters: height }, { label: 'Each radial', meters: radial }] };
    },
  },
  {
    id: 'half_vertical',
    name: '1/2-Wave Vertical',
    description: 'Half-wave vertical. It barely needs a ground plane, because very little current flows at its bottom end.',
    params: [
      choice('plane', 'Ground plane', ['Radials', 'None, fed at the bottom', 'None, fed in the middle'], 1),
      { ...baseParam, start: 3 },
      scaleParam('length', 'Radiator scale'),
      { ...radialsParam, showIf: p => p.plane === 0 },
    ],
    // The bottom of a half wave is a high-impedance point. The middle is close to 73 ohms.
    // Pipe has a lower end impedance than wire, so let the program choose the ratio.
    match: p => ({ transformer: p.plane === 2 ? 1 : END_FED_RATIOS }),
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const centerFed = p.plane === 2;
      const height = halfWaveElement(centerFed ? 0.488 : 0.484, ctx) * p.length;
      const radiator = list.add('Radiator', [0, 0, p.base], [0, 0, p.base + height], { odd: centerFed });
      const facts: Fact[] = [{ label: 'Radiator', meters: height }, { label: 'Top height', meters: p.base + height }];
      if (p.plane === 0) {
        addRadials(list, p.radials, 0.25 * wl * ctx.velocityFactor, p.base);
        facts.push({ label: 'Each radial', meters: 0.25 * wl * ctx.velocityFactor });
      }
      if (p.plane === 1) list.add('Coax shield', [0, 0, p.base], [-COAX_SHIELD * wl, 0, p.base], { parasitic: true });
      return {
        wires: list.wires,
        feed: centerFed ? feedCenter(radiator) : { tag: radiator.tag, segment: 1 },
        facts,
        notes: centerFed ? [{ level: 'ok', text: 'Run the coax away at a right angle for at least a quarter wave and put a choke at the feedpoint, or the coax becomes part of the antenna.' }] : [],
      };
    },
  },
  {
    id: 'five_eighths',
    name: '5/8-Wave Vertical',
    description: 'Longer vertical that aims more power at the horizon, if it has a good ground plane under it.',
    params: [
      choice('plane', 'Ground plane', ['Radials', 'None, just the coax shield']),
      { ...baseParam, start: 3 },
      scaleParam('length', 'Radiator scale'),
      { ...radialsParam, showIf: p => p.plane === 0 },
      { ...scaleParam('radialLength', 'Radial scale'), max: 2.5, showIf: p => p.plane === 0 },
    ],
    // Too long to be resonant: a tapped coil at the base cancels the reactance.
    match: () => ({ transformer: 1, baseCoil: true }),
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const height = halfWaveElement(0.488, ctx) * (0.61 / 0.488) * p.length;
      const radiator = list.add('Radiator', [0, 0, p.base], [0, 0, p.base + height]);
      const facts: Fact[] = [{ label: 'Radiator', meters: height }, { label: 'Top height', meters: p.base + height }];
      const notes: Check[] = [];
      if (p.plane === 0) {
        const radial = 0.25 * wl * ctx.velocityFactor * p.radialLength;
        addRadials(list, p.radials, radial, p.base);
        facts.push({ label: 'Each radial', meters: radial });
      } else {
        list.add('Coax shield', [0, 0, p.base], [-COAX_SHIELD * wl, 0, p.base], { parasitic: true });
        notes.push({ level: 'warn', text: 'A 5/8-wave gets its low angle from the ground plane beneath it. Without one, a half-wave vertical usually does as well or better and is easier to match. Compare the two.' });
      }
      return { wires: list.wires, feed: { tag: radiator.tag, segment: 1 }, facts, notes };
    },
  },
  {
    id: 'random',
    name: 'Random Wire',
    description: 'A wire of whatever length fits, used on many bands through a 9:1 transformer and an antenna tuner.',
    params: [
      { key: 'wire', label: 'Wire length', kind: 'typedLength', min: 3, max: 300, step: 0.5, start: 21.64 },
      { key: 'counterpoise', label: 'Counterpoise length', kind: 'typedLength', min: 1, max: 80, step: 0.5, start: 5.18 },
      { key: 'near', label: 'Feedpoint height', kind: 'length', min: 0.5, max: 30, step: 0.1, start: 2.5 },
      { key: 'far', label: 'Far end height', kind: 'length', min: 0.5, max: 50, step: 0.1, start: 10 },
      choice('ratio', 'Transformer', ['9:1', '4:1', 'None']),
    ],
    match: p => ({ transformer: [9, 4, 1][p.ratio] }),
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const notes: Check[] = [];
      // The wire slopes. It cannot rise more than its own length, so limit the far end.
      const rise = Math.max(-0.95 * p.wire, Math.min(0.95 * p.wire, p.far - p.near));
      const along = Math.sqrt(p.wire ** 2 - rise ** 2);
      if (rise !== p.far - p.near) notes.push({ level: 'warn', text: 'The wire is too short to reach the far end height, so the model hangs it as steeply as it can.' });

      list.add('Counterpoise', [0, -p.counterpoise, p.near], [0, 0, p.near]);
      const wire = list.add('Wire', [0, 0, p.near], [0, along, p.near + rise]);

      // Near a whole number of half waves, the fed end has very high impedance.
      const halfWaves = p.wire / (halfWaveElement(0.484, ctx));
      const distance = Math.abs(halfWaves - Math.round(halfWaves));
      if (p.wire < 0.2 * wl) {
        notes.push({ level: 'warn', text: 'This wire is under a quarter wave here, so it will be hard to match and lossy. Use a longer wire or a higher band.' });
      } else if (Math.round(halfWaves) >= 1 && distance < 0.1) {
        notes.push({ level: 'warn', text: `This wire is close to ${Math.round(halfWaves)} half wave${Math.round(halfWaves) > 1 ? 's' : ''} on this frequency, where impedance is very high. A tuner may not match it. Try a different length.` });
      }
      return {
        wires: list.wires,
        feed: { tag: wire.tag, segment: 1 },
        facts: [{ label: 'Wire in wavelengths', text: `${(p.wire / wl).toFixed(2)} λ` }, { label: 'Wire in half waves', text: halfWaves.toFixed(2) }, { label: 'Ground distance covered', meters: along }],
        notes,
      };
    },
  },
  {
    id: 'rhombic',
    name: 'Rhombic',
    description: 'A large diamond of wire with high gain and wide bandwidth. Size it by leg length or by the space you have.',
    segments: 11,
    params: [
      choice('sizing', 'Size it by', ['Leg length in wavelengths', 'The space I have']),
      { key: 'legs', label: 'Each leg', kind: 'waves', min: 1, max: 8, step: 0.25, start: 3, showIf: p => p.sizing === 0 },
      { key: 'spaceLength', label: 'Space, along the beam', kind: 'typedLength', min: 1, max: 1000, step: 1, start: 152.4, showIf: p => p.sizing === 1 },
      { key: 'spaceWidth', label: 'Space, side to side', kind: 'typedLength', min: 1, max: 1000, step: 1, start: 60.96, showIf: p => p.sizing === 1 },
      heightParam(15),
      choice('angleBy', 'Corner angle', ['Best for a takeoff angle', 'Set it myself']),
      { key: 'goal', label: 'Takeoff angle to aim for', kind: 'degrees', min: 5, max: 45, step: 1, start: 15, showIf: p => p.angleBy === 0 },
      { key: 'corner', label: 'Angle between the legs at the feed', kind: 'degrees', min: 16, max: 120, step: 1, start: 52, showIf: p => p.angleBy === 1 },
      choice('end', 'Far end', ['Resistor: beams one way', 'Open: beams both ways']),
      { key: 'ohms', label: 'Terminating resistor', kind: 'ohms', min: 200, max: 1500, step: 10, start: 700, showIf: p => p.end === 0 },
      choice('ratio', 'Transformer at the feed', ['9:1 (450 Ω)', '12:1 (600 Ω)', '16:1 (800 Ω)'], 2),
    ],
    match: p => ({ transformer: [9, 12, 16][p.ratio] }),
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const bySpace = p.sizing === 1;

      // --- Choose the shape ---
      let shape;
      if (p.angleBy === 1) {
        const half = p.corner / 2;
        shape = { halfAngleDeg: half, leg: bySpace ? longestLeg(p.spaceLength, p.spaceWidth, half) : p.legs * wl };
      } else {
        shape = bySpace ? shapeFromSpace(p.spaceLength, p.spaceWidth, wl, p.goal) : shapeFromLeg(p.legs * wl, wl, p.goal);
      }
      const angle = (shape.halfAngleDeg * Math.PI) / 180;
      const halfLength = shape.leg * Math.cos(angle);
      const halfWidth = shape.leg * Math.sin(angle);
      const z = p.height;

      // --- Lay out the wires ---
      // The sharp corners are cut off by a short cross wire, which holds the feed at
      // one end and the resistor at the other. The legs are trimmed to meet it.
      const gap = Math.min(list.segmentLength * 0.75, halfWidth * 0.2); // half the cross wire
      const inset = (gap / Math.tan(angle)); // how far back the corner is cut
      const x = halfLength - inset;
      const feed = list.add('Feed', [-x, -gap, z], [-x, gap, z], { odd: true });
      list.add('Feed leg L', [-x, gap, z], [0, halfWidth, z]);
      list.add('Feed leg R', [-x, -gap, z], [0, -halfWidth, z]);
      list.add('Far leg L', [0, halfWidth, z], [x, gap, z]);
      list.add('Far leg R', [0, -halfWidth, z], [x, -gap, z]);
      const resistors: Resistor[] = [];
      if (p.end === 0) {
        const far = list.add('Termination', [x, -gap, z], [x, gap, z], { odd: true });
        resistors.push({ ...feedCenter(far), ohms: p.ohms });
      }

      // --- Advice ---
      const notes: Check[] = [];
      const legWaves = shape.leg / wl;
      if (legWaves < 1.5) {
        notes.push({ level: 'warn', text: `The legs are only ${legWaves.toFixed(2)} λ long. Rhombics work best from 2 λ up. In this much space, a Yagi or Moxon usually does as well or better.` });
      }
      const idealHeight = heightForGoal(p.goal) * wl;
      if (p.angleBy === 0 && z < idealHeight * 0.6) {
        notes.push({ level: 'warn', text: `At this height the ground pushes the beam higher than ${p.goal}°. Compare it with the takeoff angle in the results, then raise the antenna or aim for a higher angle.` });
      }
      return {
        wires: list.wires,
        feed: feedCenter(feed),
        resistors,
        facts: [
          { label: 'Each leg', meters: shape.leg },
          { label: 'Each leg, in wavelengths', text: `${legWaves.toFixed(2)} λ` },
          { label: 'Length, feed to far end', meters: halfLength * 2 },
          { label: 'Width, side to side', meters: halfWidth * 2 },
          { label: 'Corner angle at the feed', text: `${(shape.halfAngleDeg * 2).toFixed(1)}°` },
          { label: 'Tilt angle (as in handbooks)', text: `${(90 - shape.halfAngleDeg).toFixed(1)}°` },
          { label: 'Wire for all four legs', meters: shape.leg * 4 },
          ...(p.angleBy === 0 ? [{ label: `Ideal height for ${p.goal}°`, meters: idealHeight }] : []),
        ],
        notes,
      };
    },
  },
];

export function getTemplate(id: string): Template {
  return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0];
}

/** Starting values of a template's controls. */
export function startingParams(template: Template): ParamValues {
  return Object.fromEntries(template.params.map(p => [p.key, p.start]));
}
