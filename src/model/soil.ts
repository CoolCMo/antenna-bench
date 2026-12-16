// soil.ts - what is under the antenna.
//
// JARGON
//   conductivity         how easily current flows through the dirt, in siemens per meter.
//                        Salt water is 1,000 times better than average soil.
//   dielectric constant  how much the dirt slows a radio wave. Also called permittivity.
//
// WHY IT MATTERS. Part of every signal bounces off the ground on its way out, sometimes
// hundreds of feet from the antenna. Horizontal antennas do not care much what they bounce
// off. Verticals care a great deal: over salt water they put out a strong, very low signal,
// and over dry sand much of it is lost.
//
// The figures are the ones in the ARRL Antenna Book, as listed at
// https://www.qsl.net/n9zia/conduct.html

import type { Ground, Soil } from '../types';

export interface GroundChoice {
  id: string;
  name: string;
  group: string; // heading in the drop-down list
  kind: Ground;
  soil?: Soil; // only when kind is 'real'
}

const REAL = 'Real ground';
const IDEAL = 'For comparing antennas';

export const GROUND_CHOICES: GroundChoice[] = [
  { id: 'real', name: 'Average soil', group: REAL, kind: 'real', soil: { dielectric: 13, conductivity: 0.005 } },
  { id: 'salt', name: 'Salt water', group: REAL, kind: 'real', soil: { dielectric: 81, conductivity: 5 } },
  { id: 'fresh', name: 'Fresh water', group: REAL, kind: 'real', soil: { dielectric: 80, conductivity: 0.001 } },
  { id: 'rich', name: 'Rich soil, low hills', group: REAL, kind: 'real', soil: { dielectric: 20, conductivity: 0.0303 } },
  { id: 'pasture', name: 'Good farmland', group: REAL, kind: 'real', soil: { dielectric: 14, conductivity: 0.01 } },
  { id: 'marsh', name: 'Flat, marshy, wooded', group: REAL, kind: 'real', soil: { dielectric: 12, conductivity: 0.0075 } },
  { id: 'sand', name: 'Dry, sandy, coastal', group: REAL, kind: 'real', soil: { dielectric: 10, conductivity: 0.002 } },
  { id: 'rocky', name: 'Rocky, steep hills', group: REAL, kind: 'real', soil: { dielectric: 13, conductivity: 0.002 } },
  { id: 'city', name: 'City, industrial', group: REAL, kind: 'real', soil: { dielectric: 5, conductivity: 0.001 } },
  { id: 'custom', name: 'My own figures', group: REAL, kind: 'real' },
  { id: 'perfect', name: 'Perfect ground', group: IDEAL, kind: 'perfect' },
  { id: 'free', name: 'Free space', group: IDEAL, kind: 'free' },
];

export const AVERAGE_SOIL: Soil = { dielectric: 13, conductivity: 0.005 };

/** What people may type for their own soil. Salt water is the far end of both. */
export const SOIL_LIMITS = { dielectric: [1, 100], conductivity: [0.0001, 6] } as const;

export function getGround(id: string): GroundChoice {
  return GROUND_CHOICES.find(g => g.id === id) ?? GROUND_CHOICES[0];
}

/** The ground in words, such as "Salt water (εr 81, 5 S/m)". */
export function describeGround(id: string, soil: Soil): string {
  const choice = getGround(id);
  return choice.kind === 'real' ? `${choice.name} (εr ${soil.dielectric}, ${soil.conductivity} S/m)` : choice.name;
}
