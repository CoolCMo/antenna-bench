// optimize.ts - "Tune it for me": tries many versions of an antenna and keeps the best.
//
// HOW IT SEARCHES. The method is called Nelder-Mead, or "the walking triangle". With two
// settings to change, picture a map where height means "how bad is this antenna". Put
// three markers on the map, look at which one is highest, and flip it over to the other
// side of the line joining the other two. Repeat, stretching the triangle when things
// improve and shrinking it when they do not, and it walks downhill to a low spot. More
// settings just mean more corners: one more than the number of settings.
//
// It finds A low spot, not always THE lowest one. So once it settles, it starts again from
// the best answer with a fresh, smaller triangle, and keeps doing that while it still finds
// something better and has tries left.
//
// Each setting gets its own size of first step. A dipole's length is about thirty times
// touchier than its apex angle: one step of the same size along both moved the SWR from
// 1.4 to 4.7, and the triangle shrank around its starting point and gave up.
//
// This file knows nothing about antennas until scoreResult() at the bottom.

import { findPeak, frontToBack, swr } from './analysis';
import type { Param, ParamValues, Template } from './recipe';
import { shownParams } from './recipe';
import type { Impedance, PointResult } from '../types';

export interface SearchOptions {
  maxTries: number;
  firstStep: number[]; // size of the first triangle along each setting, as a share of its range
  isCancelled?: () => boolean;
}

/**
 * Find the numbers (each from 0 to 1) that make `score` as small as possible.
 * score is "async" because each try waits for the NEC-2 worker.
 */
export async function minimize(score: (x: number[]) => Promise<number>, start: number[], options: SearchOptions): Promise<{ x: number[]; score: number }> {
  interface Corner { x: number[]; score: number }
  const inside = (x: number[]) => x.map(v => Math.min(1, Math.max(0, v)));
  let tries = 0;
  const visit = async (x: number[]): Promise<Corner> => {
    tries += 1;
    const at = inside(x);
    return { x: at, score: await score(at) };
  };
  const stop = () => tries >= options.maxTries || options.isCancelled?.() === true;

  let best = await visit(start);
  // Each round's triangle is a quarter the size of the last, but never vanishingly small.
  for (let round = 0, shrink = 1, last = Infinity; round < 6 && !stop() && best.score < last - 1e-4; round++, shrink = Math.max(shrink / 4, 1 / 64)) {
    last = best.score;
    const step = options.firstStep.map(s => s * shrink);
    // The starting corners: where we are, plus one step along each setting in turn.
    const corners: Corner[] = [best];
    for (let i = 0; i < start.length && !stop(); i++) {
      const x = [...best.x];
      x[i] += x[i] + step[i] <= 1 ? step[i] : -step[i]; // step the other way if there is no room
      corners.push(await visit(x));
    }
    if (corners.length <= start.length) break; // ran out of tries

    while (!stop()) {
      corners.sort((a, b) => a.score - b.score);
      const worst = corners[corners.length - 1];
      // Close enough: every corner is in nearly the same place.
      if (corners.every(c => c.x.every((v, i) => Math.abs(v - corners[0].x[i]) < 0.002))) break;

      const others = corners.slice(0, -1);
      const middle = start.map((_, i) => others.reduce((sum, c) => sum + c.x[i], 0) / others.length);
      // t = -1 is the mirror image of the worst corner; -2 goes twice as far; 0.5 is halfway in.
      const toward = (t: number) => middle.map((m, i) => m + t * (worst.x[i] - m));

      const flipped = await visit(toward(-1));
      let next = flipped;
      if (flipped.score < corners[0].score && !stop()) {
        const farther = await visit(toward(-2)); // a new best! Keep going that way
        if (farther.score < flipped.score) next = farther;
      } else if (flipped.score >= corners[corners.length - 2].score && !stop()) {
        next = await visit(toward(flipped.score < worst.score ? -0.5 : 0.5)); // overshot
      }
      if (next.score < worst.score) {
        corners[corners.length - 1] = next;
      } else {
        // Nothing helped, so pull every corner halfway toward the best one.
        for (let i = 1; i < corners.length && !stop(); i++) {
          corners[i] = await visit(corners[i].x.map((v, j) => (v + corners[0].x[j]) / 2));
        }
      }
    }
    corners.sort((a, b) => a.score - b.score);
    best = corners[0];
  }
  return best;
}

// ---------------------------------------------------------------------------
// The antenna part
// ---------------------------------------------------------------------------

export type Goal = 'match' | 'bandwidth' | 'gain' | 'frontToBack';

export const GOALS: { id: Goal; name: string; explain: string; beamsOnly?: boolean }[] = [
  { id: 'match', name: 'Lowest SWR here', explain: 'Best match at the frequency you picked.' },
  { id: 'bandwidth', name: 'Lowest SWR across the band', explain: 'Brings down the worst SWR between the sweep start and stop.' },
  { id: 'gain', name: 'Most gain', explain: 'Most gain in its best direction, while keeping SWR under 2:1.' },
  { id: 'frontToBack', name: 'Quietest off the back', explain: 'Best front-to-back ratio, while keeping SWR under 2:1 and most of the gain.', beamsOnly: true },
];

/** Settings the tuner is able to change: anything with a sliding scale. */
export function tunableParams(template: Template, params: ParamValues): Param[] {
  return shownParams(template.params, params).filter(p => p.kind !== 'choice' && p.kind !== 'count');
}

/**
 * Settings it changes unless you say otherwise: the ones you would trim with wire
 * cutters. Height, space and wire on hand are usually fixed by your yard.
 */
export function trimmedByDefault(param: Param): boolean {
  return param.kind === 'scale';
}

/**
 * Turn a place in the search (0 to 1) into a setting. Degrees, percents and ohms that move
 * in whole steps stay whole numbers. Scales and lengths may land between the slider's steps, to a thousandth.
 */
export function fromShare(param: Param, share: number): number {
  const raw = param.min + share * (param.max - param.min);
  const whole = param.step >= 1 && (param.kind === 'degrees' || param.kind === 'percent' || param.kind === 'ohms');
  return Number(raw.toFixed(whole ? 0 : 3));
}

/**
 * The size of the tuner's first step along a setting, as a share of its range. Scales are
 * trimmed with wire cutters: 0.03 of their range is 1.8 percent of the wire, plenty to
 * move a match a long way. Heights, angles and the like need bigger steps to matter.
 */
export function firstStep(param: Param): number {
  return param.kind === 'scale' ? 0.03 : 0.2;
}

export function toShare(param: Param, value: number): number {
  return (value - param.min) / (param.max - param.min);
}

/** How far over 2:1 the SWR is, made steep so that the search avoids it. */
const tooMuchSwr = (ratio: number) => Math.max(0, Math.min(ratio, 50) - 2) * 3;

/**
 * A match, as a score. Smaller is better. The logarithm tames enormous SWR figures.
 *
 * "canTrim" means a length is free to change, so any reactance (the X in R + jX) can be cut
 * away later. Then the resistance R also counts on its own, as the SWR it would give with
 * no reactance at all. Without that, a step that brings R closer to 50 ohms looks no
 * better, because it also leaves the length slightly off, and the search never takes it.
 * Both parts are smallest together at a perfect match, so the answer is the same.
 */
export function scoreMatch(lineZs: Impedance[], canTrim = false): number {
  const worst = Math.log(Math.max(...lineZs.map(z => swr(z))));
  return canTrim ? worst + Math.log(Math.max(...lineZs.map(z => swr({ R: z.R, X: 0 })))) : worst;
}

/** A pattern, as a score. startGain is what the antenna had before tuning. */
export function scorePattern(goal: 'gain' | 'frontToBack', result: PointResult, lineZ: Impedance, startGain: number): number {
  const peak = findPeak(result.pattern);
  const penalty = tooMuchSwr(swr(lineZ));
  if (goal === 'gain') return -peak.gain + penalty;
  // Past 30 dB nobody could hear the difference, so stop chasing it. Losing more than
  // half a dB of gain counts heavily against a design.
  const lostGain = Math.max(0, startGain - 0.5 - peak.gain);
  return -Math.min(30, frontToBack(result.pattern, peak)) / 3 + penalty + lostGain * 5;
}
