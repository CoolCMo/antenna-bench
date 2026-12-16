// buildModel.ts - combines a recipe, its settings and a conductor into a finished model.

import type { AntennaModel, Check, Feed, Ground, Soil } from '../types';
import { resolveConductor, type Conductor } from './conductors';
import type { Fact, ParamValues, Template } from './templates';
import { AVERAGE_SOIL } from './soil';

export interface Settings {
  frequencyMHz: number;
  ground: Ground;
  soil?: Soil; // average soil, if left out
  conductor: Conductor;
  measuredVf?: number; // your own velocity factor, if you measured one
  segmentsPerHalfWave: number;
}

export interface Design {
  model: AntennaModel;
  velocityFactor: number;
  alsoAt: number[]; // other frequencies this antenna was built to cover, in MHz
  facts: Fact[];
  notes: Check[];
}

export function buildDesign(template: Template, params: ParamValues, s: Settings): Design {
  const metal = resolveConductor(s.conductor, s.frequencyMHz, s.measuredVf);
  const built = template.build(params, {
    frequencyMHz: s.frequencyMHz,
    metalRadius: s.conductor.radius,
    necRadius: metal.radius,
    velocityFactor: metal.velocityFactor,
    segmentsPerHalfWave: s.segmentsPerHalfWave,
  });
  return {
    model: {
      title: `${template.name}, ${s.frequencyMHz} MHz, ${s.conductor.group}: ${s.conductor.name}`,
      wires: built.wires,
      feed: built.feed,
      resistors: built.resistors ?? [],
      ground: s.ground,
      soil: s.soil ?? AVERAGE_SOIL,
      frequencyMHz: s.frequencyMHz,
      cutForMHz: built.cutForMHz,
      // Insulation stays the same at every frequency, but metal resistance does not.
      loadingAt: mhz => {
        const here = resolveConductor(s.conductor, mhz, s.measuredVf).loading;
        if (here.kind === 'metal' || metal.loading.kind === 'metal') return here;
        return { ...here, henries: metal.loading.henries };
      },
    },
    velocityFactor: metal.velocityFactor,
    alsoAt: built.alsoAt ?? [],
    facts: built.facts ?? [],
    notes: built.notes ?? [],
  };
}

/**
 * The same physical antenna, ready to solve on a different frequency. The wires do not
 * move. They are only cut into more segments if the new wavelength is shorter.
 */
export function atFrequency(model: AntennaModel, frequencyMHz: number): AntennaModel {
  const more = Math.max(1, frequencyMHz / (model.cutForMHz ?? model.frequencyMHz));
  const newCount = (old: number) => {
    const n = Math.round(old * more);
    return old % 2 === 1 && n % 2 === 0 ? n + 1 : n; // keep odd numbers odd
  };
  // Find the segment that covers the same spot on the wire as before.
  const move = <T extends Feed>(spot: T): T => {
    const old = model.wires.find(w => w.tag === spot.tag)!.segments;
    const place = old === 1 || spot.segment === 1 ? 0 : (spot.segment - 0.5) / old;
    const count = newCount(old);
    return { ...spot, segment: old === 1 ? Math.ceil(count / 2) : Math.floor(place * count) + 1 };
  };
  return {
    ...model,
    frequencyMHz,
    wires: model.wires.map(w => ({ ...w, segments: newCount(w.segments) })),
    feed: move(model.feed),
    resistors: model.resistors.map(move),
  };
}
