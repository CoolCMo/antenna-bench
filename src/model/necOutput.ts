// necOutput.ts - reads the report NEC-2 prints and picks out the numbers we need.
//
// The report was designed for a line printer in 1980: pages of columns with
// headings. We look for the headings, then read the columns under them.

import type { Impedance, Pattern, PointResult, Resistor, SweepPoint } from '../types';

/** Split a line into its columns. /\s+/ is a pattern meaning "any run of spaces". */
function columns(line: string): string[] {
  return line.trim().split(/\s+/);
}

/** Every impedance in the report, one for each frequency solved. */
function readImpedances(lines: string[]): SweepPoint[] {
  const points: SweepPoint[] = [];
  let frequencyMHz = NaN; // NaN = "not a number": nothing found yet

  lines.forEach((line, i) => {
    if (line.includes('FREQUENCY :')) {
      frequencyMHz = parseFloat(line.split(':')[1]);
    } else if (line.includes('ANTENNA INPUT PARAMETERS')) {
      // The numbers sit 3 lines below this heading. Fixed-width slices are used
      // because two long numbers can touch, leaving no space to split on.
      const row = lines[i + 3] ?? '';
      const numbers = row.slice(12).match(/-?\d\.\d+E[+-]\d+/g) ?? [];
      const impedance: Impedance = { R: Number(numbers[4]), X: Number(numbers[5]) };
      if (!Number.isFinite(impedance.R) || !Number.isFinite(impedance.X)) {
        throw new Error('NEC-2 could not find an impedance for this antenna.');
      }
      points.push({ frequencyMHz, impedance });
    }
  });
  return points;
}

/** If the report has no results, find out why and say so in plain words. */
function requireResults(points: SweepPoint[], report: string): void {
  if (points.length > 0) return;
  const complaint = report.split('\n').find(line => /ERROR|FAULT|INTERSECT/i.test(line));
  throw new Error(`NEC-2 rejected this model. ${complaint ? columns(complaint).join(' ') : 'It gave no reason.'}`);
}

/**
 * Share of the transmitter's power that turns to heat in the resistors.
 * NEC lists the current in every segment. Power is half the peak current squared,
 * times the resistance.
 */
function readResistorPct(lines: string[], resistors: Resistor[]): number {
  if (resistors.length === 0) return 0;
  const inputRow = lines[lines.findIndex(line => line.includes('ANTENNA INPUT PARAMETERS')) + 3];
  const inputPower = Number(inputRow.slice(12).match(/-?\d\.\d+E[+-]\d+/g)?.[8]);

  const seen: Record<number, number> = {}; // how many segments of each wire so far
  let watts = 0;
  const start = lines.findIndex(line => line.includes('CURRENTS AND LOCATION'));
  for (let i = start + 5; i < lines.length; i++) {
    const row = lines[i].match(/^\s*\d+\s+(\d+)\s/);
    if (!row) break; // the end of the table
    const tag = Number(row[1]);
    seen[tag] = (seen[tag] ?? 0) + 1;
    const part = resistors.find(r => r.tag === tag && r.segment === seen[tag]);
    if (part) {
      const amps = Number(lines[i].match(/-?\d\.\d+E[+-]\d+/g)?.[2]); // real, imaginary, SIZE
      watts += 0.5 * amps * amps * part.ohms;
    }
  }
  return (100 * watts) / inputPower;
}

export function parsePoint(report: string, grid: Omit<Pattern, 'gain'>, resistors: Resistor[] = []): PointResult {
  const lines = report.split('\n');
  const points = readImpedances(lines);
  requireResults(points, report);

  // --- The gain table ---
  const start = lines.findIndex(line => line.includes('RADIATION PATTERNS'));
  const wanted = grid.thetaCount * grid.phiCount;
  const gain: number[] = [];
  for (let i = start + 5; start >= 0 && i < lines.length && gain.length < wanted; i++) {
    const cells = columns(lines[i]);
    if (cells.length < 5) break; // a blank line ends the table
    gain.push(Number(cells[4])); // theta, phi, vertical, horizontal, TOTAL
  }
  if (gain.length !== wanted) throw new Error('NEC-2 returned an incomplete radiation pattern.');

  // --- Where the power went ---
  const efficiencyPct = Number(report.match(/EFFICIENCY\s*=\s*([\d.]+)/)?.[1]);
  // NEC averages the gain over the directions we asked about. Multiplying by that
  // share of the whole sphere (4 * PI) gives the part of the power that got away.
  const average = report.match(/AVERAGE POWER GAIN:\s*(\S+).*\(\+?([\d.]+)\)\*PI/);
  const radiatedPct = average ? (Number(average[1]) * Number(average[2]) * 100) / 4 : NaN;

  return { ...points[0], efficiencyPct, radiatedPct, resistorPct: readResistorPct(lines, resistors), pattern: { ...grid, gain } };
}

export function parseSweep(report: string): SweepPoint[] {
  const points = readImpedances(report.split('\n'));
  requireResults(points, report);
  return points;
}
