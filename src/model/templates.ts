// templates.ts - the built-in antennas.
//
// Each template is a recipe with two parts:
//   params   the sliders it needs (name, range, starting value)
//   build    a function that turns slider values into wires
//
// Axes: X = forward, Y = sideways, Z = up. Meters throughout.
//
// The length factors were tuned by running this program's own NEC-2 engine with
// 14 AWG copper, at each template's starting height, over average ground.

import type { Feed, Wire } from '../types';
import { wavelengthMeters } from './units';

/** Describes one slider. */
export interface Param {
  key: string;
  label: string;
  kind: 'length' | 'scale' | 'degrees' | 'count' | 'percent'; // decides how it is shown
  min: number;
  max: number;
  step: number;
  start: number;
}

/** Facts every recipe needs, whatever the antenna. */
export interface BuildContext {
  frequencyMHz: number;
  wireRadius: number; // meters
  segmentsPerHalfWave: number;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  params: Param[];
  /** Impedance step-down between antenna and coax. 49 = a 49:1 transformer. */
  transformer?: number;
  build: (p: Record<string, number>, ctx: BuildContext) => { wires: Wire[]; feed: Feed };
}

// ---------------------------------------------------------------------------
// Helpers shared by the recipes
// ---------------------------------------------------------------------------

type Point = [x: number, y: number, z: number];

/**
 * Collects wires and works out how many segments each one needs. NEC-2 is most
 * accurate when segments that meet are similar in length, so every wire is cut
 * using the same target length.
 */
class WireList {
  wires: Wire[] = [];
  readonly segmentLength: number;
  private readonly radius: number;

  constructor(ctx: BuildContext) {
    this.segmentLength = wavelengthMeters(ctx.frequencyMHz) / 2 / ctx.segmentsPerHalfWave;
    this.radius = ctx.wireRadius;
  }

  /** odd: force an odd number of segments, so that one sits exactly in the middle. */
  add(label: string, a: Point, b: Point, options: { parasitic?: boolean; odd?: boolean } = {}): Wire {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let segments = Math.max(1, Math.round(length / this.segmentLength));
    if (options.odd && segments % 2 === 0) segments += 1; // % = remainder after dividing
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
function feedCenter(wire: Wire): Feed {
  return { tag: wire.tag, segment: Math.ceil(wire.segments / 2) };
}

/** Level wires spreading out from the base of a vertical. */
function addRadials(list: WireList, count: number, length: number, z: number): void {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * 2 * Math.PI; // radians: a full circle is 2 * PI
    list.add(`Radial ${i + 1}`, [0, 0, z], [Math.cos(angle) * length, Math.sin(angle) * length, z], { parasitic: true });
  }
}

// Sliders that several recipes share. "start" can differ, so this is a function.
const heightParam = (start: number, min = 1): Param => ({ key: 'height', label: 'Height', kind: 'length', min, max: 50, step: 0.1, start });
const scaleParam = (key: string, label: string): Param => ({ key, label, kind: 'scale', min: 0.7, max: 1.3, step: 0.005, start: 1 });
const baseParam: Param = { key: 'base', label: 'Base height', kind: 'length', min: 0.1, max: 10, step: 0.1, start: 0.5 };
const radialsParam: Param = { key: 'radials', label: 'Radials', kind: 'count', min: 2, max: 12, step: 1, start: 4 };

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

/**
 * Re-cut a Yagi element for a different wire thickness.
 * Fat elements act electrically longer than thin ones. The designs assume 14 AWG
 * at 14.175 MHz; on 70 cm the same wire is 30 times fatter compared with a
 * wavelength. An element's reactance is close to
 *     -120 * (ln(length / diameter) - 1) * cot(PI * length)
 * so we solve for the new length that keeps that value the same.
 */
function matchThickness(length: number, radiusInWavelengths: number): number {
  const DESIGN_RADIUS = 0.000814 / (299.792458 / 14.175);
  const slimness = (radius: number) => Math.log(length / (2 * radius)) - 1;
  // cot(PI * L) equals tan(PI * (0.5 - L)), which is easier to undo with atan.
  const before = Math.tan(Math.PI * (0.5 - length));
  const after = (before * slimness(DESIGN_RADIUS)) / slimness(radiusInWavelengths);
  return 0.5 - Math.atan(after) / Math.PI;
}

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
      const total = 0.488 * wavelengthMeters(ctx.frequencyMHz) * p.length;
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
      return { wires: list.wires, feed: feedCenter(feed) };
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
      const perimeter = 1.062 * wl * p.length;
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
      return { wires: list.wires, feed: { tag: right.tag, segment } };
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
      const d = Math.log10((2 * ctx.wireRadius) / wl);
      const scale = wl * p.size;
      const a = (-0.0008571428571 * d * d - 0.009571428571 * d + 0.3398571429) * scale; // width
      const b = (-0.002142857143 * d * d - 0.02035714286 * d + 0.008) * scale; // driven tail
      const c = (0.001809523381 * d * d + 0.01780952381 * d + 0.05164285714) * scale * p.gap; // tip gap
      const e = (0.001 * d + 0.07178571429) * scale; // reflector tail
      const half = a / 2;
      const front = (b + c + e) / 2;
      const z = p.height;

      const driven = list.add('Driven element', [front, -half, z], [front, half, z], { odd: true });
      list.add('Driven tail L', [front, -half, z], [front - b, -half, z]);
      list.add('Driven tail R', [front, half, z], [front - b, half, z]);
      list.add('Reflector', [-front, -half, z], [-front, half, z], { parasitic: true });
      list.add('Reflector tail L', [-front, -half, z], [-front + e, -half, z], { parasitic: true });
      list.add('Reflector tail R', [-front, half, z], [-front + e, half, z], { parasitic: true });
      return { wires: list.wires, feed: feedCenter(driven) };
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
        const half = (matchThickness(length, ctx.wireRadius / wl) * wl * p.length) / 2;
        const at = x * wl * p.boom;
        return list.add(label, [at, -half, p.height], [at, half, p.height], { odd: true, parasitic });
      };
      element('Reflector', design.reflector.length, design.reflector.x, true);
      const driven = element('Driven element', design.driven, 0, false);
      design.directors.forEach((dir, i) => element(`Director ${i + 1}`, dir.length, dir.x, true));
      return { wires: list.wires, feed: feedCenter(driven) };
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
      const total = 0.254 * wl * p.length;
      const up = (total * p.riser) / 100;
      const riser = list.add('Vertical riser', [0, 0, p.base], [0, 0, p.base + up]);
      list.add('Level top', [0, 0, p.base + up], [0, total - up, p.base + up]);
      addRadials(list, p.radials, 0.25 * wl, p.base);
      return { wires: list.wires, feed: { tag: riser.tag, segment: 1 } };
    },
  },
  {
    id: 'efhw',
    name: 'End-Fed Half-Wave (EFHW)',
    description: 'Half-wave wire fed at one end, where impedance is very high, through a 49:1 transformer.',
    transformer: 49,
    params: [
      heightParam(8),
      scaleParam('length', 'Length scale'),
      { key: 'counterpoise', label: 'Counterpoise (% of λ)', kind: 'percent', min: 2, max: 15, step: 1, start: 5 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const length = 0.484 * wl * p.length;
      // Current needs something to push against, so a real EFHW has a short
      // counterpoise (often just the coax shield). Here it is a short wire.
      const start = -length / 2;
      list.add('Counterpoise', [0, start - (p.counterpoise / 100) * wl, p.height], [0, start, p.height]);
      const radiator = list.add('Radiator', [0, start, p.height], [0, length / 2, p.height]);
      return { wires: list.wires, feed: { tag: radiator.tag, segment: 1 } };
    },
  },
  {
    id: 'vertical',
    name: '1/4-Wave Vertical + Radials',
    description: 'Quarter-wave vertical fed at the bottom against elevated radials. Low angle, all directions.',
    params: [baseParam, scaleParam('length', 'Radiator scale'), radialsParam, scaleParam('radialLength', 'Radial scale')],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const radiator = list.add('Radiator', [0, 0, p.base], [0, 0, p.base + 0.247 * wl * p.length]);
      addRadials(list, p.radials, 0.25 * wl * p.radialLength, p.base);
      return { wires: list.wires, feed: { tag: radiator.tag, segment: 1 } };
    },
  },
];

export function getTemplate(id: string): Template {
  return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0];
}

/** Starting slider values for a template, such as { height: 10.5, apex: 180 }. */
export function startingParams(template: Template): Record<string, number> {
  return Object.fromEntries(template.params.map(p => [p.key, p.start]));
}
