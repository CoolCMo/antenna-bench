// necDeck.ts - writes the input file that NEC-2 reads.
//
// NEC-2 dates from the punched-card era, so its input file is still called a
// "deck" and each line a "card". A card starts with a two-letter code:
//     CM / CE  comment / end of comments
//     GW       geometry: one straight wire
//     GE       end of geometry
//     GN       ground type
//     LD       loading: the resistance of the metal, the effect of insulation, and
//              any terminating resistor. LD -1 wipes out earlier ones.
//     EK       extended kernel: better math for fairly fat wire
//     EX       excitation: where the transmitter connects
//     FR       frequency, or a list of frequencies
//     XQ       execute: solve without a pattern
//     RP       radiation pattern: solve and report gain in many directions
//     EN       end
//
// The app solves with EXACTLY the text that "Export .NEC" saves, so the file you
// take to 4nec2, EZNEC or xnec2c describes the same antenna you saw here.

import type { AntennaModel } from '../types';
import { wavelengthMeters } from './units';

/**
 * Angles to report. Free space needs a full sphere; over ground, the top half.
 * Antennas many wavelengths long have narrow beams, so they get finer compass steps.
 */
export function patternGrid(model: AntennaModel) {
  const reach = Math.max(...model.wires.flatMap(w => [Math.hypot(w.x1, w.y1), Math.hypot(w.x2, w.y2)]));
  const phi = reach > 1.5 * wavelengthMeters(model.frequencyMHz) ? { phiStep: 2, phiCount: 180 } : { phiStep: 5, phiCount: 72 };
  return model.ground === 'free'
    ? { thetaStep: 2, thetaCount: 91, ...phi } // 0 to 180 degrees
    : { thetaStep: 1, thetaCount: 91, ...phi }; // 0 to 90 degrees
}

/** The LD cards. They depend on frequency, so a sweep writes them again at each step. */
function loadingCards(model: AntennaModel, frequencyMHz: number): string[] {
  const loading = model.loadingAt(frequencyMHz);
  const number = (n: number) => n.toExponential(4).toUpperCase(); // such as 5.8000E+7
  const cards = [
    loading.kind === 'metal'
      ? `LD 5 0 0 0 ${number(loading.conductivity)}` // type 5: conductivity
      : `LD 2 0 0 0 ${number(loading.ohms)} ${number(loading.henries)} 0`, // type 2: per meter
  ];
  for (const r of model.resistors) {
    // Type 4: a part that's the same at every frequency. Type 0: a resistor and a coil in a row.
    cards.push(r.henries ? `LD 0 ${r.tag} ${r.segment} ${r.segment} ${r.ohms} ${number(r.henries)} 0` : `LD 4 ${r.tag} ${r.segment} ${r.segment} ${r.ohms} 0`);
  }
  return cards;
}

/** The cards that describe the antenna and its surroundings. */
function modelCards(model: AntennaModel): string[] {
  // NEC comments must be plain ASCII characters.
  const title = model.title.replace(/[^\x20-\x7e]/g, '-');
  // NEC-2 only reads meters, so this file is in meters whatever the screen shows.
  const cards = [`CM Antenna Bench: ${title}`, 'CM All lengths are in meters.', 'CE'];

  for (const w of model.wires) {
    const ends = [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2].map(n => n.toFixed(5)).join(' ');
    cards.push(`GW ${w.tag} ${w.segments} ${ends} ${w.radius.toFixed(7)}`);
  }

  // GE 0 = no ground. GE -1 = there is a ground, but no wire is joined to it.
  cards.push(model.ground === 'free' ? 'GE 0' : 'GE -1');

  // GN 1 = perfect conductor. GN 2 = real soil, by the accurate Sommerfeld method.
  if (model.ground === 'perfect') cards.push('GN 1');
  if (model.ground === 'real') cards.push(`GN 2 0 0 0 ${model.soil.dielectric} ${model.soil.conductivity}`);

  cards.push('EK');
  cards.push(`EX 0 ${model.feed.tag} ${model.feed.segment} 0 1 0`); // 1 volt at the feed
  return cards;
}

/** A deck for one frequency with the full 3D pattern. */
export function pointDeck(model: AntennaModel): string {
  const g = patternGrid(model);
  return [
    ...modelCards(model),
    ...loadingCards(model, model.frequencyMHz),
    `FR 0 1 0 0 ${model.frequencyMHz.toFixed(5)} 0`,
    // 1001 asks for vertical, horizontal and total gain, plus the average gain.
    // The + 1 repeats 0 degrees as 360, closing the circle so NEC averages correctly.
    `RP 0 ${g.thetaCount} ${g.phiCount + 1} 1001 0 0 ${g.thetaStep} ${g.phiStep}`,
    'EN',
    '',
  ].join('\n');
}

/** A deck that solves a list of frequencies and reports impedance only. */
export function listDeck(model: AntennaModel, megahertz: number[]): string {
  const cards = modelCards(model);
  for (const mhz of megahertz) {
    cards.push('LD -1', ...loadingCards(model, mhz), `FR 0 1 0 0 ${mhz.toFixed(6)} 0`, 'XQ');
  }
  return [...cards, 'EN', ''].join('\n');
}

/** Evenly spaced frequencies, including both ends. */
export function evenSteps(startMHz: number, stopMHz: number, steps: number): number[] {
  return Array.from({ length: steps }, (_, i) => startMHz + ((stopMHz - startMHz) * i) / (steps - 1));
}

/** A deck that steps through many frequencies and reports impedance only. */
export function sweepDeck(model: AntennaModel, startMHz: number, stopMHz: number, steps: number): string {
  return listDeck(model, evenSteps(startMHz, stopMHz, steps));
}
