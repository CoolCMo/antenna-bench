// SmithChart.tsx - impedance drawn on a Smith chart.
//
// HOW TO READ ONE. The exact center is a perfect 50 ohm match. The farther from the
// center, the worse the SWR; the dashed circle is 2:1. In the top half X is
// above zero, as when a dipole is too long. In the bottom half it is below zero, as when
// a dipole is too short. The straight line across the middle is resonance: X is zero.
//
// WHY IT LOOKS LIKE THAT. It is a map of gamma, the reflection coefficient, which can
// never be bigger than 1, so everything fits in one circle. The curved grid lines mark
// where R or X stays the same. Nobody drew them to be pretty; that is the math.

import type { Impedance } from '../types';
import { zToGamma } from '../model/touchstone';

const R = 100; // radius of the chart, in drawing units
const RESISTANCE = [0.2, 0.5, 1, 2, 5]; // grid lines, as multiples of 50 ohms
const REACTANCE = [0.2, 0.5, 1, 2, 5];

/** Place on the picture. SVG counts downward, so "up" needs a minus sign. */
function place(z: Impedance): [number, number] {
  const { re, im } = zToGamma(z);
  return [re * R, -im * R];
}
const outline = (points: Impedance[]) => points.map(z => place(z).map(n => n.toFixed(1)).join(',')).join(' ');

interface SmithChartProps {
  model: Impedance[]; // in order of frequency
  measured: Impedance[];
  marker: Impedance | null; // the frequency at the top of the page
}

export function SmithChart({ model, measured, marker }: SmithChartProps) {
  const dot = marker && place(marker);
  return (
    <svg viewBox="-112 -112 224 224" className="mx-auto block w-full max-w-72" role="img" aria-label="Smith chart">
      <defs><clipPath id="inside"><circle r={R} /></clipPath></defs>
      <circle r={R} fill="none" className="stroke-mute" />
      <g clipPath="url(#inside)" fill="none" className="stroke-ring" opacity={0.8}>
        {/* Circles of equal resistance all touch the right-hand edge. */}
        {RESISTANCE.map(r => <circle key={r} cx={(R * r) / (1 + r)} r={R / (1 + r)} />)}
        {/* Arcs of equal reactance, above and below the middle. */}
        {REACTANCE.map(x => <circle key={x} cx={R} cy={-R / x} r={R / x} />)}
        {REACTANCE.map(x => <circle key={-x} cx={R} cy={R / x} r={R / x} />)}
        <line x1={-R} x2={R} />
      </g>
      <circle r={R / 3} fill="none" className="stroke-accent" strokeDasharray="3 3" />
      {[0.5, 1, 2].map(r => <text key={r} x={(R * (r - 1)) / (r + 1) + 2} y={-2} className="plot-label">{r * 50}</text>)}
      <text x={0} y={-104} textAnchor="middle" className="plot-label">+X, inductive</text>
      <text x={0} y={110} textAnchor="middle" className="plot-label">−X, capacitive</text>

      {measured.length > 1 && <polyline points={outline(measured)} fill="none" className="stroke-ink" strokeWidth={1.6} strokeDasharray="4 2.5" />}
      <polyline points={outline(model)} fill="none" className="stroke-signal" strokeWidth={2.2} strokeLinejoin="round" />
      {dot && <circle cx={dot[0]} cy={dot[1]} r={3.2} className="fill-amber" />}
    </svg>
  );
}
