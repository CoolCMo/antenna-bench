// necDeck.ts - writes the input file that NEC-2 reads.
//
// NEC-2 dates from the punched-card era, so its input file is still called a
// "deck" and each line a "card". A card starts with a two-letter code:
//     CM / CE  comment / end of comments
//     GW       geometry: one straight wire
//     GE       end of geometry
//     GN       ground type
//     LD       loading, used here for the resistance of copper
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

export const COPPER_CONDUCTIVITY = 5.8e7; // siemens per meter
export const REAL_GROUND = { dielectric: 13, conductivity: 0.005 }; // "average" soil

/** Angles to report. Free space needs a full sphere; over ground, the top half. */
export function patternGrid(ground: AntennaModel['ground']) {
  return ground === 'free'
    ? { thetaStep: 2, thetaCount: 91, phiStep: 5, phiCount: 72 } // 0 to 180 degrees
    : { thetaStep: 1, thetaCount: 91, phiStep: 5, phiCount: 72 }; // 0 to 90 degrees
}

/** The cards that describe the antenna and its surroundings. */
function modelCards(model: AntennaModel): string[] {
  // NEC comments must be plain ASCII characters.
  const title = model.title.replace(/[^\x20-\x7e]/g, '-');
  const cards = [`CM Antenna Bench: ${title}`, 'CE'];

  for (const w of model.wires) {
    const ends = [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2].map(n => n.toFixed(5)).join(' ');
    cards.push(`GW ${w.tag} ${w.segments} ${ends} ${w.radius.toFixed(7)}`);
  }

  // GE 0 = no ground. GE -1 = there is a ground, but no wire is joined to it.
  cards.push(model.ground === 'free' ? 'GE 0' : 'GE -1');

  // GN 1 = perfect conductor. GN 2 = real soil, by the accurate Sommerfeld method.
  if (model.ground === 'perfect') cards.push('GN 1');
  if (model.ground === 'real') cards.push(`GN 2 0 0 0 ${REAL_GROUND.dielectric} ${REAL_GROUND.conductivity}`);

  cards.push(`LD 5 0 0 0 ${COPPER_CONDUCTIVITY.toExponential(3).toUpperCase()}`);
  cards.push('EK');
  cards.push(`EX 0 ${model.feed.tag} ${model.feed.segment} 0 1 0`); // 1 volt at the feed
  return cards;
}

/** A deck for one frequency with the full 3D pattern. */
export function pointDeck(model: AntennaModel): string {
  const g = patternGrid(model.ground);
  return [
    ...modelCards(model),
    `FR 0 1 0 0 ${model.frequencyMHz.toFixed(5)} 0`,
    // 1001 asks for vertical, horizontal and total gain, plus the average gain.
    // The + 1 repeats 0 degrees as 360, closing the circle so NEC averages correctly.
    `RP 0 ${g.thetaCount} ${g.phiCount + 1} 1001 0 0 ${g.thetaStep} ${g.phiStep}`,
    'EN',
    '',
  ].join('\n');
}

/** A deck that steps through many frequencies and reports impedance only. */
export function sweepDeck(model: AntennaModel, startMHz: number, stopMHz: number, steps: number): string {
  const increment = (stopMHz - startMHz) / (steps - 1);
  return [...modelCards(model), `FR 0 ${steps} 0 0 ${startMHz.toFixed(6)} ${increment.toFixed(8)}`, 'XQ', 'EN', ''].join('\n');
}
