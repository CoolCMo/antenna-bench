// nec.test.ts - automatic checks that the program still gets the physics right.
// Run them with:  npm test
//
// Each test compares an answer with something known independently: a textbook value, a
// law of physics, or a published figure. If you change the code and a test fails, the
// change broke something.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkModel, checkPowerBalance, findPeak, frontToBack, swr } from '../src/model/analysis';
import { analyzeLine, COAX_TYPES, logInterpolate } from '../src/model/coax';
import { chokeImpedance, FERRITE_CORES, FERRITE_MIXES } from '../src/model/ferrite';
import { patternGrid, pointDeck, sweepDeck } from '../src/model/necDeck';
import { parsePoint, parseSweep } from '../src/model/necOutput';
import { getTemplate, startingParams, TEMPLATES } from '../src/model/templates';
import { awgRadiusMeters, wavelengthMeters } from '../src/model/units';
import { runNec } from '../src/solver/engine';
import type { AntennaModel, Ground } from '../src/types';

const program = new WebAssembly.Module(readFileSync(new URL('../src/solver/nec2c.wasm', import.meta.url)));

function build(id: string, frequencyMHz: number, ground: Ground, changes: Record<string, number> = {}): AntennaModel {
  const template = getTemplate(id);
  const params = { ...startingParams(template), ...changes };
  const context = { frequencyMHz, wireRadius: awgRadiusMeters(14), segmentsPerHalfWave: 15 };
  return { title: id, ...template.build(params, context), ground, frequencyMHz };
}
const solve = (model: AntennaModel) => parsePoint(runNec(program, pointDeck(model)), patternGrid(model.ground));

describe('NEC-2 engine', () => {
  it('matches theory for a thin half-wave dipole in free space', () => {
    // Theory: exactly half a wavelength long gives about 73 + j42 ohms and 2.15 dBi.
    const half = wavelengthMeters(14.15) / 4;
    const model: AntennaModel = {
      title: 'thin dipole', ground: 'free', frequencyMHz: 14.15, feed: { tag: 1, segment: 26 },
      wires: [{ tag: 1, label: 'dipole', x1: 0, y1: -half, z1: 0, x2: 0, y2: half, z2: 0, radius: 0.00001, segments: 51 }],
    };
    // Leave out copper loss (the LD card), because the theory assumes perfect wire.
    const deck = pointDeck(model).replace(/^LD.*\n/m, '');
    const result = parsePoint(runNec(program, deck), patternGrid('free'));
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
    expect(() => parsePoint(runNec(program, 'CE\nGW 1 5 0 0 0 0 0 1 0.001\nGE 0\nEN\n'), patternGrid('free'))).toThrow(/NEC-2/);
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
    for (const mhz of [1.9, 3.65, 7.15, 14.15, 21.225, 28.4, 50.15, 146, 432.1]) {
      const model = build(id, mhz, 'real');
      expect(checkModel(model).map(c => c.level)).toEqual(['ok']);
      const result = solve(model);
      expect(result.impedance.R).toBeGreaterThan(0);
      expect(result.radiatedPct).toBeLessThanOrEqual(result.efficiencyPct);
    }
  }, 30000);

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
