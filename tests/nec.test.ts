// nec.test.ts - automatic checks that the program still gets the physics right.
// Run them with:  npm test
//
// Each test compares an answer with something known independently: a textbook value, a
// law of physics, or a published figure. If you change the code and a test fails, the
// change broke something.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkModel, checkPowerBalance, designLNetworks, designMatching, findPeak, frontToBack, gainAt, lineSide, swr } from '../src/model/analysis';
import { atFrequency, buildDesign } from '../src/model/buildModel';
import { analyzeLine, COAX_TYPES, logInterpolate } from '../src/model/coax';
import { catalogVelocityFactor, conductorName, CONDUCTORS, getConductor, resistancePerMeter, resolveConductor, type Conductor } from '../src/model/conductors';
import { chokeImpedance, FERRITE_CORES, FERRITE_MIXES } from '../src/model/ferrite';
import { patternGrid, pointDeck, sweepDeck } from '../src/model/necDeck';
import { parsePoint, parseSweep } from '../src/model/necOutput';
import { getTemplate, startingParams, TEMPLATES } from '../src/model/templates';
import { AVERAGE_SOIL, GROUND_CHOICES } from '../src/model/soil';
import { longestLeg, shapeFromSpace } from '../src/model/rhombic';
import { formatCut, formatThickness, metersTo, toMeters, wavelengthMeters } from '../src/model/units';
import { designToText, FIRST_DESIGN, textToDesign, type DesignState } from '../src/model/designLink';
import { firstStep, toShare, fromShare, minimize, scoreMatch, scorePattern, tunableParams } from '../src/model/optimize';
import { gammaToZ, readTouchstone, removeCoax, zToGamma } from '../src/model/touchstone';
import { aimAdvice } from '../src/model/advice';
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
    title: 'dipole', ground: 'free', frequencyMHz, resistors: [], soil: AVERAGE_SOIL, loadingAt: () => loading, feed: { tag: 1, segment: 26 },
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

  it('the cobweb matches on all five of its bands, as builders find', () => {
    // Builders report about 12.5 ohms, which is why it gets a 1:4 transformer.
    const alone = solve(build('cobweb', 14.15, 'real', { bands: 0 }));
    expect(alone.impedance.R).toBeGreaterThan(11);
    expect(alone.impedance.R).toBeLessThan(14);
    const model = build('cobweb', 14.15, 'real');
    for (const mhz of [14.15, 18.118, 21.225, 24.94, 28.4]) {
      const z = solve(atFrequency(model, mhz)).impedance;
      expect(swr({ R: z.R * 4, X: z.X * 4 })).toBeLessThan(1.9);
    }
    // NEC-2's own honesty test, on every band.
    const free = build('cobweb', 14.15, 'free');
    for (const mhz of [14.15, 18.118, 21.225, 24.94, 28.4]) {
      const r = solve(atFrequency(free, mhz));
      expect(Math.abs(10 * Math.log10(r.radiatedPct / r.efficiencyPct))).toBeLessThan(0.5);
    }
  });

  it('a small loop radiates and wastes power the way the textbook formulas say', () => {
    // Radiation resistance of a small loop: 31171 * (area / wavelength squared) squared.
    // Loss: the resistance of a thin skin of copper, all the way around the pipe.
    const wl = wavelengthMeters(14.15);
    const pipe = getConductor('cup3_4');
    const result = solve(build('magloop', 14.15, 'free', { around: 10, extra: 0 }, pipe));
    const side = (0.1 * wl) / 8;
    const area = 2 * (1 + Math.SQRT2) * side * side; // an octagon
    const radiation = 31171 * (area / wl ** 2) ** 2;
    const loss = ((0.1 * wl) / (2 * Math.PI * pipe.radius)) * Math.sqrt((Math.PI * 14.15e6 * 4e-7 * Math.PI) / 5.8e7);
    expect(result.impedance.R / (radiation + loss)).toBeGreaterThan(0.95);
    expect(result.impedance.R / (radiation + loss)).toBeLessThan(1.25);
    expect(result.efficiencyPct / ((100 * radiation) / (radiation + loss))).toBeGreaterThan(0.85);
    expect(result.efficiencyPct / ((100 * radiation) / (radiation + loss))).toBeLessThan(1.2);
    // The capacitor and coupling loop bring it to 50 ohms, and a small move in frequency spoils it.
    const parts = designMatching(result.impedance, 14.15, { transformer: 1, tunedLoop: true });
    expect(swr(lineSide(result.impedance, 14.15, parts))).toBeCloseTo(1, 3);
    expect(swr(lineSide(result.impedance, 14.2, parts))).toBeGreaterThan(3);
  });

  it('lists fan dipole wires by the length to cut', () => {
    const t = getTemplate('fan');
    const d = buildDesign(t, startingParams(t), { frequencyMHz: 14.15, ground: 'real', conductor: getConductor('cu14'), segmentsPerHalfWave: 15 });
    for (const [name, n] of [['Longest', 0], ['10 m', 1]] as const) {
      const wire = d.model.wires.filter(w => (w.label === `${name} leg R`) || (n > 0 && w.label === `Jumper ${n} R`)).reduce((sum, w) => sum + Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1), 0);
      const gap = d.model.wires.find(w => w.label === 'Feedpoint')!.y2;
      expect(d.facts.find(f => f.label === `${name} dipole, each side to cut`)!.meters).toBeCloseTo(wire + gap, 5);
    }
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

describe('published antennas', () => {
  // L. B. Cebik (W4RNL), 2-element quad of 2 mm copper wire at 14.175 MHz in free space:
  // 7.05 dBi, 40.6 dB front-to-back, 132.1 - j0 ohms, with gain falling from 7.5 to 6.6 dBi
  // between 14.0 and 14.35 MHz. https://antenna2.github.io/cebik/content/quad/qyc.html
  it('the quad matches the published gain and impedance', () => {
    const quad = build('quad', 14.175, 'free', {}, { ...getConductor('cu12'), radius: 0.001 });
    const result = solve(quad);
    expect(findPeak(result.pattern).gain).toBeCloseTo(7.05, 1);
    expect(Math.abs(result.impedance.R - 132.1)).toBeLessThan(4);
    expect(Math.abs(result.impedance.X)).toBeLessThan(4);
    expect(frontToBack(result.pattern, findPeak(result.pattern))).toBeGreaterThan(30);
    expect(findPeak(solve({ ...quad, frequencyMHz: 14.0 }).pattern).gain).toBeCloseTo(7.5, 1);
    expect(findPeak(solve({ ...quad, frequencyMHz: 14.35 }).pattern).gain).toBeCloseTo(6.6, 1);
  });

  it('the quad shape agrees with the sizes it was cut from', () => {
    const quad = build('quad', 14.175, 'free', {}, { ...getConductor('cu12'), radius: 0.001 });
    const around = (name: string) => quad.wires.filter(w => w.label.startsWith(name)).reduce((sum, w) => sum + Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1), 0);
    expect(around('Driven')).toBeCloseTo(21.366, 0); // meters, from the same page
    expect(around('Reflector')).toBeCloseTo(22.517, 0);
  });

  it('the hex beam is a real beam, inside the range its makers advertise or a little under', () => {
    const result = solve(build('hex', 14.15, 'free'));
    const peak = findPeak(result.pattern);
    expect(peak.phi).toBe(0);
    expect(peak.gain).toBeGreaterThan(4.3);
    expect(peak.gain).toBeLessThan(5.9);
    expect(frontToBack(result.pattern, peak)).toBeGreaterThan(15);
    expect(swr(result.impedance)).toBeLessThan(1.8);
  });

  it('a 2 m copper pipe J-pole matches, and is the size people really build', () => {
    // A widely copied design (KG4BIN): long side 57.96 in, short side 19.2 in.
    const pole = build('jpole', 146, 'free', {}, getConductor('cup1_2'));
    const top = Math.max(...pole.wires.map(w => w.z2)) - 3;
    const stub = pole.wires.filter(w => w.label.startsWith('Short')).reduce((sum, w) => sum + w.z2 - w.z1, 0);
    expect(Math.abs(top / 0.0254 - 57.96)).toBeLessThan(1.5);
    expect(Math.abs(stub / 0.0254 - 19.2)).toBeLessThan(1.5);
    expect(swr(solve(pole).impedance)).toBeLessThan(1.5);
  });

  it('a fan dipole works on both of its bands', () => {
    const design = buildDesign(getTemplate('fan'), startingParams(getTemplate('fan')), { frequencyMHz: 14.15, ground: 'real', conductor: getConductor('cu14'), segmentsPerHalfWave: 15 });
    expect(design.alsoAt).toEqual([28.4]);
    expect(swr(solve(design.model).impedance)).toBeLessThan(2);
    expect(swr(solve(atFrequency(design.model, 28.4)).impedance)).toBeLessThan(2);
  });

  it('a fan dipole leaves out a band that is too low, and says so', () => {
    const design = buildDesign(getTemplate('fan'), { ...startingParams(getTemplate('fan')), second: 1 }, { frequencyMHz: 14.15, ground: 'real', conductor: getConductor('cu14'), segmentsPerHalfWave: 15 });
    expect(design.alsoAt).toEqual([]);
    expect(design.notes[0].text).toContain('left out');
  });

  it('an off-center-fed dipole cut for 80 m is usable on 40, 20, 17 and 12 m', () => {
    const wire = build('ocfd', 3.65, 'real', { height: 12 });
    for (const mhz of [7.15, 14.15, 18.118, 24.94]) {
      const { R, X } = solve(atFrequency(wire, mhz)).impedance;
      expect(swr({ R: R / 4, X: X / 4 })).toBeLessThan(2.6);
    }
  });
});

describe('soil', () => {
  it('puts the chosen figures in the deck', () => {
    const model = { ...build('vertical', 14.15, 'real'), soil: { dielectric: 81, conductivity: 5 } };
    expect(pointDeck(model)).toContain('GN 2 0 0 0 81 5');
  });

  it('a vertical loves salt water far more than a dipole does', () => {
    const atTen = (id: string, soilId: string) => {
      const soil = GROUND_CHOICES.find(g => g.id === soilId)!.soil!;
      return gainAt(solve({ ...build(id, 14.15, 'real'), soil }).pattern, 10, 0);
    };
    const better = (id: string) => atTen(id, 'salt') - atTen(id, 'sand');
    expect(better('vertical')).toBeGreaterThan(5);
    expect(better('dipole')).toBeLessThan(2);
  });

  it('every choice solves', () => {
    for (const g of GROUND_CHOICES.filter(c => c.soil)) {
      const result = solve({ ...build('dipole', 14.15, 'real'), soil: g.soil! });
      expect(result.radiatedPct).toBeLessThanOrEqual(result.efficiencyPct);
    }
  });
});

describe('analyzer files', () => {
  it('reads all three number formats, and the frequency units', () => {
    // The same measurement, gamma = 0.3 - j0.4, written three ways.
    const size = 0.5;
    const angle = (Math.atan2(-0.4, 0.3) * 180) / Math.PI;
    const files = [
      '! NanoVNA\n# HZ S RI R 50\n14000000 0.3 -0.4\n14100000 0.3 -0.4\n',
      `# MHz S MA R 50\r\n14 ${size} ${angle}\r\n14.1 ${size} ${angle}\r\n`,
      `# kHz S DB R 50\n14000 ${20 * Math.log10(size)} ${angle} ! note\n14100 ${20 * Math.log10(size)} ${angle}`,
    ];
    for (const file of files) {
      const points = readTouchstone(file);
      expect(points).toHaveLength(2);
      expect(points[0].frequencyMHz).toBeCloseTo(14, 9);
      const expected = gammaToZ(0.3, -0.4);
      expect(points[0].impedance.R).toBeCloseTo(expected.R, 6);
      expect(points[0].impedance.X).toBeCloseTo(expected.X, 6);
    }
  });

  it('explains a file that is not a measurement', () => {
    expect(() => readTouchstone('hello')).toThrow(/No measurements/);
    expect(() => readTouchstone('# HZ Z RI R 50\n1 2 3\n4 5 6')).toThrow(/S-parameters/);
  });

  it('gamma and impedance convert both ways', () => {
    const z = { R: 73, X: -42 };
    const { re, im } = zToGamma(z);
    expect(gammaToZ(re, im).R).toBeCloseTo(73, 9);
    expect(gammaToZ(re, im).X).toBeCloseTo(-42, 9);
  });

  it('takes the coax back out exactly', () => {
    // Send a known antenna through 75 ft of coax, then work backward.
    const antenna = { R: 32, X: 41 };
    for (const coax of COAX_TYPES) {
      const inShack = analyzeLine(coax, 75, 14.2, antenna).inputZ;
      const back = removeCoax(inShack, 14.2, coax, 75)!;
      expect(back.R).toBeCloseTo(antenna.R, 6);
      expect(back.X).toBeCloseTo(antenna.X, 6);
    }
  });
});

describe('links', () => {
  it.each(TEMPLATES.map(t => t.id))('%s survives the trip through a link', id => {
    const template = getTemplate(id);
    // Change every setting, to be sure none is forgotten.
    const params = Object.fromEntries(template.params.map(p => [p.key, p.kind === 'choice' || p.kind === 'count' ? p.max : Number((p.min + (p.max - p.min) * 0.37).toFixed(3))]));
    const design: DesignState = {
      templateId: id, params, frequencyMHz: 7.123, groundId: 'custom', soil: { dielectric: 7, conductivity: 0.0031 },
      conductorId: 'wd1a', measuredVf: 0.955, segments: 21, sweepFrom: 7, sweepTo: 7.3, sweepSteps: 31,
    };
    expect(textToDesign('#' + designToText(design))).toEqual(design);
  });

  it('keeps ordinary links short', () => {
    expect(designToText(FIRST_DESIGN).length).toBeLessThan(60);
  });

  it('a damaged or hostile link cannot produce anything out of bounds', () => {
    expect(textToDesign('')).toBeNull();
    expect(textToDesign('#a=<script>alert(1)</script>')).toBeNull();
    const d = textToDesign('#a=yagi&f=1e99&g=__proto__&c=nope&p.elements=3.5&p.height=-5&p.boom=NaN&p.evil=1&seg=10.5&sweep=9-2-x&vf=7')!;
    expect(d.params).toEqual(startingParams(getTemplate('yagi')));
    expect(d.frequencyMHz).toBe(14.15);
    expect(d.groundId).toBe('real');
    expect(d.conductorId).toBe('cu14');
    expect(d.measuredVf).toBeUndefined();
    expect(d.segments).toBe(15);
    expect(d.sweepFrom).toBeLessThan(d.sweepTo);
  });
});

describe('automatic tuning', () => {
  it('finds the bottom of a valley it has never seen', async () => {
    const best = await minimize(async ([x, y]) => (x - 0.3) ** 2 + 10 * (y - x * x) ** 2, [0.9, 0.9], { maxTries: 200, firstStep: [0.1, 0.1] });
    expect(best.x[0]).toBeCloseTo(0.3, 1);
    expect(best.x[1]).toBeCloseTo(0.09, 1);
  });

  it('never leaves the allowed range, and respects its budget', async () => {
    let tries = 0;
    const best = await minimize(async ([x]) => { tries += 1; expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); return -x; }, [0.5], { maxTries: 40, firstStep: [0.1] });
    expect(best.x[0]).toBeCloseTo(1, 2);
    expect(tries).toBeLessThanOrEqual(42);
  });

  it('brings a badly cut dipole back to a good match', async () => {
    const template = getTemplate('dipole');
    const length = tunableParams(template, startingParams(template)).find(p => p.key === 'length')!;
    const ratio = (share: number) => swr(parseSweep(runNec(program, sweepDeck(build('dipole', 14.15, 'real', { length: fromShare(length, share) }), 14.15, 14.16, 2)))[0].impedance);
    const start = (0.85 - length.min) / (length.max - length.min);
    expect(ratio(start)).toBeGreaterThan(5);
    const best = await minimize(async ([x]) => Math.log(ratio(x)), [start], { maxTries: 40, firstStep: [firstStep(length)] });
    expect(ratio(best.x[0])).toBeLessThan(1.45);
  });

  // Chris found this one. Its length alone can't get under 1.39:1, because the feedpoint is
  // about 70 ohms. Drooping the ends lowers that toward 50 ohms, but only if the length is
  // trimmed at the same time, and a search taking equal steps along both gave up at once.
  it('droops a dipole into an inverted-V to reach 50 ohms', async () => {
    const template = getTemplate('dipole');
    const free = tunableParams(template, startingParams(template)).filter(p => p.key === 'length' || p.key === 'apex');
    const at = (x: number[]) => ({ ...startingParams(template), ...Object.fromEntries(free.map((p, i) => [p.key, fromShare(p, x[i])])) });
    const ratio = (x: number[]) => swr(parseSweep(runNec(program, sweepDeck(build('dipole', 14.15, 'real', at(x)), 14.15, 14.16, 2)))[0].impedance);
    const start = free.map(p => toShare(p, startingParams(template)[p.key]));
    expect(ratio(start)).toBeGreaterThan(1.35);
    const line = (x: number[]) => parseSweep(runNec(program, sweepDeck(build('dipole', 14.15, 'real', at(x)), 14.15, 14.16, 2)))[0].impedance;
    const best = await minimize(async x => scoreMatch([line(x)], true), start, { maxTries: 100, firstStep: free.map(firstStep) });
    expect(ratio(best.x)).toBeLessThan(1.15);
  }, 60_000);

  it('will not trade away a good match for a little gain', () => {
    const result = solve(build('yagi', 14.15, 'free'));
    expect(scorePattern('gain', result, { R: 50, X: 0 }, 7)).toBeLessThan(scorePattern('gain', result, { R: 10, X: 0 }, 7));
  });
});

describe('the beginner advice on which way to turn an antenna', () => {
  const advice = (id: string, changes: Record<string, number> = {}) => {
    const model = build(id, 14.15, 'real', changes);
    const { pattern } = solve(model);
    return aimAdvice(model, pattern, findPeak(pattern));
  };
  it('hangs a dipole square to where you want to reach', () => expect(advice('dipole')).toMatch(/run it north and south/));
  it('says direction hardly matters for a very low dipole', () => expect(advice('dipole', { height: 3 })).toMatch(/goes up, not out/));
  it('says a vertical works the same all around', () => expect(advice('vertical')).toMatch(/doesn't matter which way/));
  it('points a Yagi forward', () => expect(advice('yagi')).toMatch(/Forward faces the place/));
});
