// PolarPlot.tsx - the round radiation plots.
//
// These are drawn with SVG: a picture described by tags, like HTML for shapes. SVG
// stays sharp at any size. Y counts DOWNWARD in SVG, which explains the minus signs.

import type { Pattern } from '../types';
import { gainAt, plotRadius } from '../model/analysis';

interface PolarPlotProps {
  pattern: Pattern;
  peakGain: number; // the outer ring
  kind: 'azimuth' | 'elevation';
  slice: number; // azimuth plot: elevation of the cut. Elevation plot: compass angle.
  overGround: boolean;
}

const R = 100; // radius of the outer ring, in drawing units
const RINGS = [0, 3, 10, 20, 30]; // dB below the peak

/** Screen position for an angle (counterclockwise from 3 o'clock) and a radius. */
function place(angleDeg: number, radius: number): [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  return [Math.cos(a) * radius, -Math.sin(a) * radius];
}

export function PolarPlot({ pattern, peakGain, kind, slice, overGround }: PolarPlotProps) {
  const halfPlot = kind === 'elevation' && overGround; // nothing to draw underground

  // Build the outline as "x,y x,y x,y ...".
  const outline: string[] = [];
  const addPoint = (screenAngle: number, gain: number) => {
    const [x, y] = place(screenAngle, R * plotRadius(peakGain - gain));
    outline.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  };

  if (kind === 'azimuth') {
    // Forward is drawn at 12 o'clock, so turn everything by 90 degrees.
    for (let phi = 0; phi < 360; phi += pattern.phiStep) addPoint(phi + 90, gainAt(pattern, slice, phi));
  } else {
    // Angles 0 to 90 use the chosen direction; 90 to 180 use the direction behind it.
    const last = halfPlot ? 180 : 360 - pattern.thetaStep;
    for (let a = 0; a <= last; a += pattern.thetaStep) {
      const behind = a > 90 && a < 270;
      const elevation = a <= 90 ? a : a < 270 ? 180 - a : a - 360;
      addPoint(a, gainAt(pattern, elevation, behind ? slice + 180 : slice));
    }
  }

  const spokes = Array.from({ length: halfPlot ? 7 : 12 }, (_, i) => i * 30);

  return (
    <svg viewBox={halfPlot ? '-128 -118 256 136' : '-128 -118 256 236'} className="block w-full" role="img" aria-label={`${kind} radiation plot`}>
      {RINGS.map(db => {
        const r = R * plotRadius(db);
        const stroke = db === 0 ? '#475569' : '#1e293b';
        return (
          <g key={db}>
            {/* Path letters: M = move to, A = draw an arc */}
            {halfPlot ? <path d={`M ${-r} 0 A ${r} ${r} 0 0 1 ${r} 0`} fill="none" stroke={stroke} /> : <circle r={r} fill="none" stroke={stroke} />}
            <text x={3} y={-r + 8} className="plot-label">{db === 0 ? '' : `−${db}`}</text>
          </g>
        );
      })}
      {spokes.map(angle => {
        const [x, y] = place(angle, R);
        return <line key={angle} x1={0} y1={0} x2={x} y2={y} stroke="#1e293b" />;
      })}

      <polygon
        points={outline.join(' ')}
        fill={kind === 'azimuth' ? 'rgba(56,189,248,0.18)' : 'rgba(232,121,249,0.18)'}
        stroke={kind === 'azimuth' ? '#38bdf8' : '#e879f9'}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />

      {kind === 'azimuth' ? (
        <>
          <text x={0} y={-107} textAnchor="middle" className="plot-label">0° forward</text>
          <text x={-105} y={3} textAnchor="end" className="plot-label">90°</text>
          <text x={0} y={113} textAnchor="middle" className="plot-label">180°</text>
          <text x={105} y={3} className="plot-label">270°</text>
        </>
      ) : (
        <>
          <text x={0} y={-107} textAnchor="middle" className="plot-label">straight up</text>
          <text x={halfPlot ? R : R + 4} y={halfPlot ? 13 : 3} textAnchor={halfPlot ? 'end' : 'start'} className="plot-label">{slice}°</text>
          <text x={halfPlot ? -R : -R - 4} y={halfPlot ? 13 : 3} textAnchor={halfPlot ? 'start' : 'end'} className="plot-label">{(slice + 180) % 360}°</text>
          {overGround && <line x1={-R - 8} y1={0} x2={R + 8} y2={0} stroke="#22c55e" strokeWidth={1.5} />}
        </>
      )}
    </svg>
  );
}
