// units.ts - small conversions used all over the program.

export type Units = 'm' | 'ft';

const FEET_PER_METER = 3.28084;

/** Speed of light / frequency, with the zeros arranged so MHz gives meters. */
export function wavelengthMeters(frequencyMHz: number): number {
  return 299.792458 / frequencyMHz;
}

export function metersTo(units: Units, meters: number): number {
  return units === 'ft' ? meters * FEET_PER_METER : meters;
}

export function toMeters(units: Units, value: number): number {
  return units === 'ft' ? value / FEET_PER_METER : value;
}

/** Length as text, such as "10.06 m" or "33.00 ft". */
export function formatLength(units: Units, meters: number, digits = 2): string {
  return `${metersTo(units, meters).toFixed(digits)} ${units}`;
}

/**
 * Radius in meters of an American Wire Gauge size.
 * AWG is a formula, not a list: every 39 gauge numbers the diameter changes 92 times.
 */
export function awgRadiusMeters(awg: number): number {
  const diameterMm = 0.127 * Math.pow(92, (36 - awg) / 39);
  return diameterMm / 2 / 1000;
}

/** Impedance as text, such as "70.4 - j23.2 Ω". */
export function formatImpedance(z: { R: number; X: number }): string {
  const sign = z.X >= 0 ? '+' : '−';
  return `${z.R.toFixed(1)} ${sign} j${Math.abs(z.X).toFixed(1)} Ω`;
}
