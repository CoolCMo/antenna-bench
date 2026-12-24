// recipe.ts - what an antenna recipe looks like, and the controls that recipes share.
// The recipes themselves are in templates.ts and moreTemplates.ts.

import type { Check, Feed, Resistor, Wire } from '../types';
import type { Matching } from './analysis';
import { formatLength, type Units } from './units';
import type { BuildContext } from './wireList';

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
  nameIt?: (p: ParamValues) => string; // a better label, when it depends on the other settings
}

/** The settings that matter right now, with their labels filled in. */
export function shownParams(params: Param[], values: ParamValues): Param[] {
  return params.filter(p => p.showIf?.(values) ?? true).map(p => (p.nameIt ? { ...p, label: p.nameIt(values) } : p));
}

/** A setting's value as text, such as "10.5 m" or "× 1.000". */
export function describeParam(param: Param, value: number, units: Units): string {
  switch (param.kind) {
    case 'length':
    case 'typedLength': return formatLength(units, value, 1);
    case 'degrees': return `${value}°`;
    case 'percent': return `${value}%`;
    case 'scale': return `× ${value.toFixed(3)}`;
    case 'waves': return `${value.toFixed(2)} λ`;
    case 'ohms': return `${value} Ω`;
    default: return String(value);
  }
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
  /** Highest frequency the segments suit, if that is not the one at the top of the page. */
  cutForMHz?: number;
  /** Other frequencies it is meant to work on, for antennas such as the fan dipole. */
  alsoAt?: number[];
}

export interface Template {
  id: string;
  name: string;
  group: string; // heading in the drop-down list
  description: string;
  params: Param[];
  /** true = it has a front and a back, so front-to-back ratio means something. */
  beam?: boolean;
  match?: (p: ParamValues) => Matching;
  /** Starting value for "segments per half wave". Big antennas need fewer, for speed. */
  segments?: number;
  build: (p: ParamValues, ctx: BuildContext) => Built;
}

// ---------------------------------------------------------------------------
// Controls that several recipes share
// ---------------------------------------------------------------------------

// "start" can differ from one recipe to the next, so this one is a function.
export const heightParam = (start: number, min = 1): Param => ({ key: 'height', label: 'Height', kind: 'length', min, max: 50, step: 0.1, start });
export const scaleParam = (key: string, label: string): Param => ({ key, label, kind: 'scale', min: 0.7, max: 1.3, step: 0.005, start: 1 });
export const baseParam: Param = { key: 'base', label: 'Base height', kind: 'length', min: 0.1, max: 15, step: 0.1, start: 0.5 };
export const radialsParam: Param = { key: 'radials', label: 'Radials', kind: 'count', min: 2, max: 12, step: 1, start: 4 };
export const choice = (key: string, label: string, options: string[], start = 0): Param => ({ key, label, kind: 'choice', min: 0, max: options.length - 1, step: 1, start, options });

/** Transformer ratios to choose from when feeding a half wave at its end. */
export const END_FED_RATIOS = [64, 49, 36, 25, 16, 9, 4];

/** Length of a short wire that stands in for the outside of the coax. */
export const COAX_SHIELD = 0.05; // wavelengths
