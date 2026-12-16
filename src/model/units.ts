// units.ts - small conversions used all over the program.
//
// THE RULE: the program THINKS in meters, always, because NEC-2 does. The Units menu
// only changes what is SHOWN and what you type. So switching units can never change the
// antenna or its results. Every length on its way to the screen goes through this file.

export type Units = 'imperial' | 'metric';

const METERS_PER_FOOT = 0.3048; // exact, by international agreement
const METERS_PER_INCH = 0.0254;

/** Speed of light / frequency, with the zeros arranged so MHz gives meters. */
export function wavelengthMeters(frequencyMHz: number): number {
  return 299.792458 / frequencyMHz;
}

/** The short name that goes beside a length: "ft" or "m". */
export function lengthUnit(units: Units): string {
  return units === 'imperial' ? 'ft' : 'm';
}

export function metersTo(units: Units, meters: number): number {
  return units === 'imperial' ? meters / METERS_PER_FOOT : meters;
}

export function toMeters(units: Units, value: number): number {
  return units === 'imperial' ? value * METERS_PER_FOOT : value;
}

/** Heights and distances as one number, such as "33.00 ft" or "10.06 m". */
export function formatLength(units: Units, meters: number, digits = 2): string {
  return `${metersTo(units, meters).toFixed(digits)} ${lengthUnit(units)}`;
}

/**
 * A length you would measure and cut, written the way a tape measure reads:
 * "33 ft 1.2 in" or "10.089 m". Short pieces use inches or centimeters alone.
 */
export function formatCut(units: Units, meters: number): string {
  if (units === 'metric') return meters < 1 ? `${(meters * 100).toFixed(1)} cm` : `${meters.toFixed(3)} m`;
  const inches = meters / METERS_PER_INCH;
  if (inches < 36) return `${inches.toFixed(2)} in`;
  // Round to a tenth of an inch BEFORE splitting off the feet. Splitting first could
  // give "32 ft 12.0 in".
  const tenths = Math.round(inches * 10);
  return `${Math.floor(tenths / 120)} ft ${((tenths % 120) / 10).toFixed(1)} in`;
}

/** Thickness of wire or pipe, such as "0.064 in" or "1.63 mm". */
export function formatThickness(units: Units, meters: number): string {
  if (units === 'imperial') return `${(meters / METERS_PER_INCH).toFixed(3)} in`;
  const mm = meters * 1000;
  return `${mm.toFixed(mm < 10 ? 2 : 1)} mm`;
}

/**
 * Units to start with: your last choice, or a guess from the browser's language.
 * The browser reports a code such as "en-US" or "de-DE"; the end is the country.
 */
export function startingUnits(): Units {
  try {
    const saved = localStorage.getItem('units'); // a note the browser keeps between visits
    if (saved === 'imperial' || saved === 'metric') return saved;
  } catch {
    // Some privacy settings block localStorage. Guessing works fine without it.
  }
  return /-(US|LR|MM)$/i.test(navigator.language) ? 'imperial' : 'metric';
}

export function rememberUnits(units: Units): void {
  try {
    localStorage.setItem('units', units);
  } catch {
    // Not being able to remember is no reason to stop.
  }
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
