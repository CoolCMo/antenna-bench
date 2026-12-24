// scene.ts - what goes in the antenna picture, worked out in plain numbers.
//
// Two programs draw this picture. Viewer3D.tsx uses the computer's 3D graphics hardware.
// FlatView.tsx is the backup, and draws plain lines on a page with no 3D hardware at all.
// Everything they share is here, so both show the same antenna from the same spot.
//
// JARGON
//   vector      three numbers [x, y, z]. It can mean a place, or a direction to go.
//   dot         "dot product": how far one vector reaches along another.
//   cross       "cross product": a new direction, square to the two you give it.
//   unit        a vector scaled so its length is exactly 1. Used for pure directions.

import type { AntennaModel, Pattern } from '../types';
import { plotRadius, segmentPosition } from '../model/analysis';
import type { Units } from '../model/units';

export type Point3 = [number, number, number];

/**
 * Change from NEC's axes to the picture's axes.
 * NEC: X forward, Y sideways, Z up.   Picture: X right, Y up, Z toward you.
 */
export function toScene(x: number, y: number, z: number): Point3 {
  return [y, z, x];
}

export const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const subtract = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** Start at "a" and go "distance" in the direction "way". */
export const travel = (a: Point3, way: Point3, distance: number): Point3 => [a[0] + way[0] * distance, a[1] + way[1] * distance, a[2] + way[2] * distance];
export const unit = (a: Point3): Point3 => travel([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));

// ---------------------------------------------------------------------------
// Colors and ground squares
// ---------------------------------------------------------------------------
/**
 * Neither picture can read the CSS names in index.css, so these are the same colors
 * written out again. If you change one there, change it here too.
 */
export const COLORS = {
  light: { back: '#e9eef6', grid: '#7f8fab', axis: '#5b6b89', pattern: '#0369a1', driven: '#121a2e', other: '#77859e', mast: '#8794ac', feed: '#d98200', resistor: '#b42318', spacer: '#b42318' },
  dark: { back: '#0a1020', grid: '#4b5f86', axis: '#7a90bb', pattern: '#4fc3f7', driven: '#e7ecf5', other: '#8f9db8', mast: '#6b7a98', feed: '#ffb020', resistor: '#ff9c8f', spacer: '#ff9c8f' },
};

/** Sizes the ground squares can be. */
const SQUARES: Record<Units, { name: string; meters: number }[]> = {
  imperial: [['3 in', 0.25], ['1 ft', 1], ['10 ft', 10], ['50 ft', 50], ['100 ft', 100], ['500 ft', 500]].map(([name, feet]) => ({ name: String(name), meters: Number(feet) * 0.3048 })),
  metric: [['10 cm', 0.1], ['1 m', 1], ['5 m', 5], ['10 m', 10], ['50 m', 50], ['100 m', 100]].map(([name, meters]) => ({ name: String(name), meters: Number(meters) })),
};

/** Pick the square size that suits the view, and how many to draw each way. */
export function groundSquares(units: Units, radius: number) {
  // Aim for about 8 of them across half the view. "reduce" walks the list and keeps
  // whichever one is closest so far. Comparing logarithms means "twice too big" counts
  // the same as "twice too small".
  const miss = (s: { meters: number }) => Math.abs(Math.log(s.meters / (radius / 8)));
  const square = SQUARES[units].reduce((best, s) => (miss(s) < miss(best) ? s : best));
  return { ...square, count: 2 * Math.ceil((radius * 3) / square.meters) };
}

// ---------------------------------------------------------------------------
// The parts of the antenna that aren't wires
// ---------------------------------------------------------------------------
export interface Parts {
  feed: Point3;
  mast: [Point3, Point3] | null; // from the ground up to the feedpoint
  boom: [Point3, Point3] | null; // Yagi or Moxon
  spacers: [Point3, Point3][]; // Moxon tip insulators
  resistors: { tag: number; at: Point3 }[];
  thickness: number; // radius to draw the wires at
}

export function antennaParts(model: AntennaModel, viewRadius: number): Parts {
  const at = (spot: AntennaModel['feed']) => { const p = segmentPosition(model, spot); return toScene(p.x, p.y, p.z); };
  const feed = at(model.feed);

  // Find special wires by name.
  const find = (label: string) => model.wires.find(w => w.label === label);
  const reflector = find('Reflector');
  const noseX = Math.max(...model.wires.map(w => Math.max(w.x1, w.x2)));
  const spacers: Parts['spacers'] = [];
  for (const side of ['L', 'R']) {
    const a = find(`Driven tail ${side}`), b = find(`Reflector tail ${side}`);
    if (a && b) spacers.push([toScene(a.x2, a.y2, a.z2), toScene(b.x2, b.y2, b.z2)]);
  }

  return {
    feed,
    mast: model.ground === 'free' ? null : [[feed[0], 0, feed[2]], feed],
    boom: reflector ? [toScene(reflector.x1, 0, reflector.z1), toScene(noseX, 0, reflector.z1)] : null,
    spacers,
    resistors: model.resistors.map(r => ({ tag: r.tag, at: at(r) })),
    // Real wire is about a millimeter thick and would be invisible, so draw it at a
    // thickness that suits the size of the view. The solver uses the true radius. Antennas
    // with a lot of wires, such as a cobweb, get thinner ones so they don't run together.
    thickness: viewRadius * (model.wires.length > 25 ? 0.0028 : 0.007),
  };
}

// ---------------------------------------------------------------------------
// The radiation pattern: a ball of points, each pushed in or out by the gain
// ---------------------------------------------------------------------------
export interface PatternShape {
  corners: number[]; // x, y, z of each point, one after another
  triangles: number[]; // the surface: three corner numbers each
  pairs: number[]; // the lines we draw: two corner numbers each
}

export function patternShape(pattern: Pattern, size: number): PatternShape {
  const { thetaCount, phiCount, thetaStep, phiStep, gain } = pattern;
  const peak = gain.reduce((a, b) => Math.max(a, b), -Infinity);

  // One corner point for every direction NEC solved. Each needs three numbers: x, y, z.
  const corners: number[] = [];
  for (let f = 0; f < phiCount; f++) {
    for (let t = 0; t < thetaCount; t++) {
      const r = size * plotRadius(peak - gain[f * thetaCount + t]);
      const theta = (t * thetaStep * Math.PI) / 180;
      const phi = (f * phiStep * Math.PI) / 180;
      // Angles and a distance, converted to a position (spherical to rectangular).
      corners.push(...toScene(r * Math.sin(theta) * Math.cos(phi), r * Math.sin(theta) * Math.sin(phi), r * Math.cos(theta)));
    }
  }
  const at = (f: number, t: number) => (f % phiCount) * thetaCount + t; // which corner is which

  // The surface: two triangles fill each square patch, three corner numbers apiece.
  const triangles: number[] = [];
  for (let f = 0; f < phiCount; f++) {
    for (let t = 0; t < thetaCount - 1; t++) {
      triangles.push(at(f, t), at(f, t + 1), at(f + 1, t), at(f + 1, t), at(f, t + 1), at(f + 1, t + 1));
    }
  }

  // The lines. They run through every corner, so they curve smoothly, but there is one
  // only every 10 degrees. Big antennas have narrow beams, so theirs are closer.
  const fine = phiStep < 5;
  const around = Math.round((fine ? 6 : 10) / phiStep);
  const down = Math.round((fine ? 4 : 6) / thetaStep);
  const pairs: number[] = []; // each line piece is two corner numbers
  for (let t = down; t < thetaCount; t += down) {
    for (let f = 0; f < phiCount; f++) pairs.push(at(f, t), at(f + 1, t));
  }
  for (let f = 0; f < phiCount; f += around) {
    // All of these meet at the top, which would be a solid blot. Let only some reach it.
    const reachesTop = (f / around) % 3 === 0;
    for (let t = reachesTop ? 0 : down; t < thetaCount - 1; t++) pairs.push(at(f, t), at(f, t + 1));
  }
  return { corners, triangles, pairs };
}

// ---------------------------------------------------------------------------
// Where to stand, and where to look
// ---------------------------------------------------------------------------
export interface View {
  points: Point3[]; // what must be in the picture
  radius: number; // size of a ball that holds everything we want to see
  lobeSize: number; // how big to draw the radiation pattern
  feed: Point3; // the middle of the action: where the coax connects
}

/** How much the camera takes in from top to bottom, in degrees. */
export const FIELD_OF_VIEW = 40;

/** Work out what the camera should look at, and how big it is. */
export function measure(model: AntennaModel): View {
  // The box starts inside out, and stretches to take in each point we give it.
  const low: Point3 = [Infinity, Infinity, Infinity], high: Point3 = [-Infinity, -Infinity, -Infinity];
  const include = (p: Point3) => {
    for (let i = 0; i < 3; i++) { low[i] = Math.min(low[i], p[i]); high[i] = Math.max(high[i], p[i]); }
  };
  const halfDiagonal = () => Math.hypot(...subtract(high, low)) / 2;

  const ends = model.wires.flatMap(w => [toScene(w.x1, w.y1, w.z1), toScene(w.x2, w.y2, w.z2)]);
  ends.forEach(include);
  const antennaRadius = Math.max(0.05, halfDiagonal());
  const middleX = (low[0] + high[0]) / 2, middleZ = (low[2] + high[2]) / 2;
  const bottom = low[1];

  // Leave room for the pattern. It is centered on the feedpoint, and over ground it
  // has no lower half.
  const lobeSize = antennaRadius * 1.2;
  const feed = segmentPosition(model, model.feed);
  const [fx, fy, fz] = toScene(feed.x, feed.y, feed.z);
  const reach = lobeSize * 0.8; // it rarely fills its whole box, so allow a bit less
  include([fx - reach, fy, fz - reach]);
  include([fx + reach, fy + reach, fz + reach]);
  if (model.ground === 'free') include([fx, fy - reach, fz]);

  // Include the ground when the antenna is reasonably near it. A tiny UHF beam on a
  // tall mast would be a speck, so in that case look only at the antenna.
  if (model.ground !== 'free' && bottom < antennaRadius * 5) include([middleX, 0, middleZ]);

  // The points that must be in the picture: the ends of the wires, the foot of the mast,
  // and a ring and a cap where the lobes are likely to reach.
  const points = [...ends];
  if (low[1] === 0) points.push([middleX, 0, middleZ]);
  for (let angle = 0; angle < 360; angle += 45) {
    const turn = (angle * Math.PI) / 180;
    for (const rise of model.ground === 'free' ? [0.3, -0.3] : [0]) {
      points.push([fx + lobeSize * Math.cos(turn), fy + lobeSize * rise, fz + lobeSize * Math.sin(turn)]);
    }
  }
  points.push([fx, fy + lobeSize, fz]);

  // The ball's corners are mostly empty, so move in a little.
  return { points, radius: halfDiagonal() * 0.88, lobeSize, feed: [fx, fy, fz] };
}

/** Place the camera so everything in the view fits a picture this shape (width / height). */
export function aimCamera(view: View, shape: number) {
  // How far back must we stand for everything to fit the picture, both ways?
  const vertical = (FIELD_OF_VIEW * Math.PI) / 360; // half the viewing angle, in radians
  const horizontal = Math.atan(Math.tan(vertical) * shape);
  const direction = unit([0.62, 0.36, 0.7]); // from the front right, above
  const right = unit(cross([0, 1, 0], direction)); // the picture's own "right"
  const up = cross(direction, right); // and its own "up"

  // Aim at the middle of everything, as seen from here...
  const middleAlong = (axis: Point3) => {
    const n = view.points.map(p => dot(p, axis));
    return (Math.min(...n) + Math.max(...n)) / 2;
  };
  let target: Point3 = [0, 0, 0];
  for (const axis of [right, up, direction]) target = travel(target, axis, middleAlong(axis));
  // ...then step back until the last point fits, with a little room to spare.
  const distance = 1.14 * Math.max(...view.points.map(p => {
    const from = subtract(p, target);
    return dot(from, direction) + Math.max(Math.abs(dot(from, right)) / Math.tan(horizontal), Math.abs(dot(from, up)) / Math.tan(vertical));
  }));
  // Look slightly low, which lifts the picture clear of the caption and the button.
  target = travel(target, up, -0.07 * distance * Math.tan(vertical));
  return { target, direction, distance };
}

/**
 * Should the camera aim again? Small changes leave it alone, or the view would jump while
 * you drag a slider. Once the antenna has grown or shrunk by about two thirds, aim again. Do the
 * same if it has moved by half the size of the view, such as up a taller mast. Otherwise it
 * could leave the picture altogether.
 */
export interface Aimed { key: string; radius: number; feed: Point3 }
export function shouldAim(before: Aimed, key: string, view: View): boolean {
  const change = view.radius / before.radius;
  const moved = Math.hypot(...subtract(view.feed, before.feed));
  return key !== before.key || change >= 1.67 || change <= 0.6 || moved > before.radius / 2;
}

// ---------------------------------------------------------------------------
// 3D, or the plain drawing?
// ---------------------------------------------------------------------------
export type Picture = '3d' | 'plain';

export const PICTURE_CHOICES: { id: Picture; name: string }[] = [
  { id: '3d', name: '3D graphics' },
  { id: 'plain', name: 'Plain drawing' },
];

export function savedPicture(): Picture {
  try {
    return localStorage.getItem('picture') === 'plain' ? 'plain' : '3d';
  } catch {
    return '3d'; // the browser will not let us look; carry on
  }
}

export function savePicture(next: Picture) {
  try {
    localStorage.setItem('picture', next);
  } catch {
    // Not being able to remember is no reason to stop.
  }
}
