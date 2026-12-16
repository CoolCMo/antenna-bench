// nec.test.ts - automatic checks that the program still gets the physics right.
// Run them with:  npm test
//
// Each test compares an answer with something known independently: a textbook value, a
// law of physics, or a published figure. If you change the code and a test fails, the
// change broke something.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkModel, checkPowerBalance, designLNetworks, designMatching, findPeak, frontToBack, lineSide, swr } from '../src/model/analysis';
import { atFrequency, buildDesign } from '../src/model/buildModel';
import { analyzeLine, COAX_TYPES, logInterpolate } from '../src/model/coax';
import { catalogVelocityFactor, conductorName, CONDUCTORS, getConductor, resistancePerMeter, resolveConductor, type Conductor } from '../src/model/conductors';
import { chokeImpedance, FERRITE_CORES, FERRITE_MIXES } from '../src/model/ferrite';
import { patternGrid, pointDeck, sweepDeck } from '../src/model/necDeck';
import { parsePoint, parseSweep } from '../src/model/necOutput';
import { getTemplate, startingParams, TEMPLATES } from '../src/model/templates';
import { longestLeg, shapeFromSpace } from '../src/model/rhombic';
import { formatCut, formatThickness, metersTo, toMeters, wavelengthMeters } from '../src/model/units';
import { runNec } from '../src/solver/engine';
import type { AntennaModel, Ground } from '../src/types';

const program = new WebAssembly.Module(readFileSync(new URL('../src/solver/nec2c.wasm', import.meta.url)));

function build(id: string, frequencyMHz: number, ground: Ground, changes: Record<string, number> = {}, conductor: Conductor = getConductor('cu14')): AntennaModel {
  const template = getTemplate(id);
  const params = { ...startingParams(template), ...changes };
  return buildDesign(template, params, { frequencyMHz, ground, conductor, segmentsPerHalfWave: template.segments ?? 15 }).model;
}
const solve = (model: AntennaModel) => parsePoint(runNec(program, pointDeck(model)), patternGrid(model), model.resistors);

/** A plain center-fed wire in free space, for comparing with theory. */
function thinDipole(lengthMeters: number, frequencyMHz: number, radius: number, loading: ReturnType<AntennaModel['loadingAt']>): AntennaModel {
  const half = lengthMeters / 2;
  return {
    title: 'dipole', ground: 'free', frequencyMHz, resistors: [], loadingAt: () => loading, feed: { tag: 1, segment: 26 },
    wires: [{ tag: 1, label: 'dipole', x1: 0, y1: -half, z1: 0, x2: 0, y2: half, z2: 0, radius, segments: 51 }],
  };
}

/** Length of a resonant dipole (where reactance is zero), found by repeated halving. */
function resonantLength(conductor: Conductor, frequencyMHz: number, measuredVf?: number): number {
  const metal = resolveConductor(conductor, frequencyMHz, measuredVf);
  let short = 0.4 * wavelengthMeters(frequencyMHz);
  let long = 0.5 * wavelengthMeters(frequencyMHz);
  for (let i = 0; i < 16; i++) {
    const middle = (short + long) / 2;
    const model = thinDipole(middle, frequencyMHz, metal.radius, metal.loading);
    if (parseSweep(runNec(program, sweepDeck(model, frequencyMHz, frequencyMHz * 1.0001, 2)))[0].impedance.X > 0) long = middle;
    else short = middle;
  }
  return (short + long) / 2;
}

describe('NEC-2 engine', () => {
  it('matches theory for a thin half-wave dipole in free space', () => {
    // Theory: exactly half a wavelength long gives about 73 + j42 ohms and 2.15 dBi.
    // The conductivity is set absurdly high because the theory assumes perfect wire.
    const result = solve(thinDipole(wavelengthMeters(14.15) / 2, 14.15, 0.00001, { kind: 'metal', conductivity: 1e15 }));
    expect(result.impedance.R).toBeGreaterThan(71);
    expect(result.impedance.R).toBeLessThan(77);
    expect(result.impedance.X).toBeGreaterThan(39);
    expect(result.impedance.X).toBeLessThan(48);
    expect(findPeak(result.pattern).gain).toBeCloseTo(2.15, 1);
  });

  it('gives the same answer every time, so no run disturbs the next', () => {
    const first = solve(build('moxon', 14.15, 'real'));
    solve(build('yagi', 146, 'free'));
    expect(solve(build('moxon', 14.15, 'real'))).toEqual(first);
  });

  it('explains a deck it cannot solve', () => {
    expect(() => parsePoint(runNec(program, 'CE\nGW 1 5 0 0 0 0 0 1 0.001\nGE 0\nEN\n'), patternGrid(build('dipole', 14.15, 'free')))).toThrow(/NEC-2/);
  });
});

describe('templates', () => {
  // it.each runs the same test once for every template.
  it.each(TEMPLATES.map(t => t.id))('%s balances its power in free space and over perfect ground', id => {
    for (const ground of ['free', 'perfect'] as const) {
      const model = build(id, 14.15, ground);
      expect(checkPowerBalance(model, solve(model))?.level).toBe('ok');
    }
  });

  it.each(TEMPLATES.map(t => t.id))('%s solves over real ground on every band without warnings', id => {
    // A random wire has a fixed length, so on UHF it would be hundreds of wavelengths long.
    for (const mhz of [1.9, 3.65, 7.15, 14.15, 28.4, 50.15, ...(id === 'random' ? [] : [146, 432.1])]) {
      const model = build(id, mhz, 'real');
      expect(checkModel(model).map(c => c.level)).toEqual(['ok']);
      const result = solve(model);
      expect(result.impedance.R).toBeGreaterThan(0);
      expect(result.radiatedPct).toBeLessThanOrEqual(result.efficiencyPct);
    }
  }, 60000);

  it('every Yagi is a good match and beams forward', () => {
    let lastGain = 0;
    for (const elements of [2, 3, 4, 5, 6, 7]) {
      const result = solve(build('yagi', 14.15, 'free', { elements }));
      const peak = findPeak(result.pattern);
      expect(swr(result.impedance)).toBeLessThan(1.5);
      expect(peak.phi).toBe(0);
      expect(peak.gain).toBeGreaterThan(lastGain); // more elements, more gain
      expect(frontToBack(result.pattern, peak)).toBeGreaterThan(9);
      lastGain = peak.gain;
    }
  });

  it('a Moxon has a deep null behind it', () => {
    const result = solve(build('moxon', 14.15, 'free'));
    expect(frontToBack(result.pattern, findPeak(result.pattern))).toBeGreaterThan(25);
  });

  it('catches wires that go underground', () => {
    expect(checkModel(build('dipole', 14.15, 'real', { height: 2, apex: 60 }))[0].level).toBe('error');
  });
});

describe('rhombic', () => {
  // L. B. Cebik (W4RNL) published NEC results for this ARRL Antenna Book rhombic:
  // 3-wavelength legs at 14 MHz, 64 degree tilt angle, 70 feet high, 600 ohm resistor.
  // https://antenna2.github.io/cebik/content/wire/lw5.html
  const design = build('rhombic', 14, 'real', { legs: 3, angleBy: 1, corner: 52, height: 21.34, ohms: 600 }, getConductor('cu12'));
  it.each([
    [14.0, 16.04, 14],
    [18.118, 17.89, 10],
    [21.0, 18.38, 9],
    [24.94, 18.31, 7],
    [28.0, 17.33, 6],
  ])('matches the published gain and takeoff angle at %s MHz', (mhz, gain, elevation) => {
    const peak = findPeak(solve(atFrequency(design, mhz)).pattern);
    expect(Math.abs(peak.gain - gain)).toBeLessThan(0.6);
    expect(Math.abs(peak.elevation - elevation)).toBeLessThanOrEqual(1);
  });

  it('accounts for all the power in free space: radiated, resistor and wire', () => {
    const model = build('rhombic', 14.15, 'free');
    const result = solve(model);
    expect(result.resistorPct).toBeGreaterThan(30);
    expect(result.resistorPct + result.efficiencyPct).toBeLessThan(100);
    expect(checkPowerBalance(model, result)?.level).toBe('ok');
  });

  it('beams both ways without the resistor', () => {
    const result = solve(build('rhombic', 14.15, 'real', { end: 1 }));
    expect(result.resistorPct).toBe(0);
    expect(frontToBack(result.pattern, findPeak(result.pattern))).toBeLessThan(6);
  });

  it('always fits the space it is given', () => {
    for (const [length, width] of [[150, 60], [60, 150], [30, 30], [400, 100]]) {
      const shape = shapeFromSpace(length, width, 21, 15);
      const angle = (shape.halfAngleDeg * Math.PI) / 180;
      expect(2 * shape.leg * Math.cos(angle)).toBeLessThanOrEqual(length + 1e-6);
      expect(2 * shape.leg * Math.sin(angle)).toBeLessThanOrEqual(width + 1e-6);
      expect(shape.leg).toBeCloseTo(longestLeg(length, width, shape.halfAngleDeg), 6);
    }
  });
});

describe('verticals', () => {
  it('a 5/8 wave beats a 1/4 wave by about 3 dB at the horizon over perfect ground', () => {
    const gain = (id: string) => findPeak(solve(build(id, 14.15, 'perfect', { base: 0.3, radials: 12 })).pattern).gain;
    const difference = gain('five_eighths') - gain('vertical');
    expect(difference).toBeGreaterThan(2.4);
    expect(difference).toBeLessThan(3.4);
  });

  it('a center-fed half-wave vertical has about the same impedance as a dipole', () => {
    expect(Math.abs(solve(build('half_vertical', 14.15, 'real', { plane: 2 })).impedance.R - 73)).toBeLessThan(8);
  });
});

describe('element types', () => {
  it('every one has its own ID and believable numbers', () => {
    expect(new Set(CONDUCTORS.map(c => c.id)).size).toBe(CONDUCTORS.length);
    for (const c of CONDUCTORS) {
      expect(c.radius).toBeGreaterThan(0.0002);
      expect(c.radius).toBeLessThan(0.035);
      const vf = catalogVelocityFactor(c, 14.15);
      expect(vf).toBeGreaterThan(0.94);
      expect(vf).toBeLessThanOrEqual(1);
      // Resistance always rises with frequency, and nothing beats solid copper.
      expect(resistancePerMeter(c, 28)).toBeGreaterThan(resistancePerMeter(c, 3.5));
      expect(resistancePerMeter(c, 14)).toBeGreaterThan(0.95 * resistancePerMeter({ ...getConductor('cu14'), radius: c.radius }, 14));
    }
  });

  it('matches a published velocity factor for insulated wire', () => {
    // Cebik: 2 mm copper wire with a 2 mm polyethylene sheath at 30 MHz. The resonant
    // half-length drops from 2.416 m to 2.302 m, a velocity factor of 0.953.
    const bare: Conductor = { id: 't', group: '', name: '', radius: 0.001, metal: { conductivity: 5.8e7, permeability: 1 } };
    const covered: Conductor = { ...bare, insulation: { radius: 0.003, er: 2.25 } };
    expect(catalogVelocityFactor(covered, 30)).toBeCloseTo(0.953, 2);
    expect(resonantLength(bare, 30) / 2).toBeCloseTo(2.416, 1);
    expect(resonantLength(covered, 30) / resonantLength(bare, 30)).toBeCloseTo(0.953, 2);
  });

  it('a typed velocity factor really shortens the antenna by that much', () => {
    const c = getConductor('thhn14');
    const ratio = resonantLength(c, 7.15, 0.95) / resonantLength({ ...c, insulation: undefined }, 7.15);
    expect(ratio).toBeCloseTo(0.95, 2);
  });

  it('insulated wire stays resonant, because the recipes cut it shorter', () => {
    expect(swr(solve(build('moxon', 14.15, 'real', {}, getConductor('thhn12'))).impedance)).toBeLessThan(1.5);
  });

  it('a thick copper coat hides steel, and a thin one does not', () => {
    const steel = getConductor('gse1');
    const copperCoat = (thickness: number) => resistancePerMeter({ ...steel, coat: { metal: { conductivity: 5.8e7, permeability: 1 }, thickness } }, 14);
    const solid = resistancePerMeter({ ...getConductor('cup1'), radius: steel.radius }, 14);
    expect(copperCoat(1e-3) / solid).toBeCloseTo(1, 2);
    expect(copperCoat(1e-6) / solid).toBeGreaterThan(5);
  });
});

describe('matching', () => {
  it('both kinds of L-network end at exactly 50 ohms', () => {
    for (const z of [{ R: 143, X: -604 }, { R: 20, X: -30 }, { R: 20, X: 60 }, { R: 1800, X: 500 }]) {
      const networks = designLNetworks(z);
      expect(networks.length).toBeGreaterThan(0);
      for (const n of networks) {
        // A part jX across an impedance: turn both into admittances, add, and turn back.
        const across = (a: { R: number; X: number }, x: number) => {
          const size = a.R ** 2 + a.X ** 2;
          const G = a.R / size;
          const B = -a.X / size - 1 / x;
          return { R: G / (G * G + B * B), X: -B / (G * G + B * B) };
        };
        const end = n.shuntAcross === 'antenna'
          ? (({ R, X }) => ({ R, X: X + n.seriesX }))(across(z, n.shuntX))
          : across({ R: z.R, X: z.X + n.seriesX }, n.shuntX);
        expect(end.R).toBeCloseTo(50, 4);
        expect(end.X).toBeCloseTo(0, 4);
      }
    }
  });

  it('a tapped base coil matches a 5/8-wave vertical', () => {
    const { impedance } = solve(build('five_eighths', 14.15, 'real'));
    const parts = designMatching(impedance, 14.15, { transformer: 1, baseCoil: true });
    expect(swr(lineSide(impedance, 14.15, parts))).toBeCloseTo(1, 4);
  });
});

describe('sweep', () => {
  it('agrees with solving one frequency at a time', () => {
    const points = parseSweep(runNec(program, sweepDeck(build('dipole', 14.15, 'real'), 14.0, 14.3, 4)));
    expect(points).toHaveLength(4);
    const single = solve({ ...build('dipole', 14.15, 'real'), frequencyMHz: 14.2 });
    expect(points[2].impedance.R).toBeCloseTo(single.impedance.R, 1);
    expect(points[2].impedance.X).toBeCloseTo(single.impedance.X, 1);
  });
});

describe('coax', () => {
  const rg213 = COAX_TYPES.find(c => c.id === 'rg213')!;

  it('reads the data sheet back exactly at a listed frequency', () => {
    expect(logInterpolate(rg213.loss, 100)).toBeCloseTo(1.9, 6);
  });

  it('adds no extra loss when matched', () => {
    const line = analyzeLine(rg213, 100, 10, { R: 50, X: 0 });
    expect(line.totalLossDb).toBeCloseTo(0.55, 6);
    expect(line.swrAtRadio).toBeCloseTo(1, 6);
  });

  it('a nearly lossless quarter wave turns 100 ohms into 25', () => {
    const lossless = { ...rg213, loss: [[1, 1e-9], [1000, 1e-9]] as [number, number][] };
    const quarterFt = (wavelengthMeters(10) * 0.66) / 4 / 0.3048;
    const { inputZ } = analyzeLine(lossless, quarterFt, 10, { R: 100, X: 0 });
    expect(inputZ.R).toBeCloseTo(25, 4);
    expect(inputZ.X).toBeCloseTo(0, 4);
  });

  it('counts reactance in the SWR, and loss lowers the SWR at the radio', () => {
    const line = analyzeLine(rg213, 200, 28, { R: 50, X: 100 });
    expect(line.swrAtLoad).toBeCloseTo(swr({ R: 50, X: 100 }), 6);
    expect(line.swrAtRadio).toBeLessThan(line.swrAtLoad);
    expect(line.totalLossDb).toBeGreaterThan(line.matchedLossDb);
  });
});

describe('choke', () => {
  it('doubling the turns gives four times the impedance', () => {
    const z = (turns: number) => chokeImpedance(FERRITE_MIXES[0], FERRITE_CORES[0], 1, turns, 7);
    expect(z(10) / z(5)).toBeCloseTo(4, 6);
  });
  it('matches the published single-turn figure', () => {
    expect(chokeImpedance(FERRITE_MIXES[0], FERRITE_CORES[0], 1, 1, 10)).toBeCloseTo(41, 6);
  });
});

describe('Units', () => {
  it('writes cut lengths the way a tape measure reads', () => {
    expect(formatCut('imperial', 10)).toBe('32 ft 9.7 in'); // 393.70 inches
    expect(formatCut('imperial', 0.1)).toBe('3.94 in');
    expect(formatCut('metric', 10)).toBe('10.000 m');
    expect(formatCut('metric', 0.1)).toBe('10.0 cm');
  });

  it('never shows 12.0 inches left over', () => {
    expect(formatCut('imperial', 0.3048 * 33 - 0.0005)).toBe('33 ft 0.0 in');
    for (let m = 0.95; m < 30; m += 0.0013) expect(formatCut('imperial', m)).not.toContain(' 12.0 in');
  });

  it('gives back the same length after converting there and back', () => {
    expect(toMeters('imperial', metersTo('imperial', 21.64))).toBeCloseTo(21.64, 10);
    expect(toMeters('imperial', 1)).toBe(0.3048);
  });

  it('shows wire and pipe sizes in the chosen units, and never both', () => {
    expect(conductorName(getConductor('cu14'), 'imperial')).toBe('14 AWG (0.064 in)');
    expect(conductorName(getConductor('cu14'), 'metric')).toBe('14 AWG (1.63 mm)');
    expect(conductorName(getConductor('cup1_2'), 'metric')).toBe('1/2 in (15.9 mm outside)');
    expect(formatThickness('imperial', 0.0254)).toBe('1.000 in');
  });

  it('always exports meters', () => {
    expect(pointDeck(build('dipole', 14.15, 'free'))).toContain('CM All lengths are in meters.');
  });
});
