// SweepCharts.tsx - SWR and impedance plotted against frequency.

import type { Impedance, SweepPoint } from '../types';
import { swr } from '../model/analysis';
import { SmithChart } from './SmithChart';

interface SweepChartsProps {
  points: SweepPoint[];
  /** Converts antenna impedance to what the coax sees, after any transformer or coil. */
  toLine: (z: Impedance, mhz: number) => Impedance;
  matchedBy: string | null; // what does the converting, in words
  markerMHz: number; // the frequency set at the top of the page
  measured: SweepPoint[]; // from an analyzer, already on the coax side. Often empty.
}

// Drawing area, in SVG units. The plot sits inside these edges.
const W = 340;
const H = 160;
const EDGE = { left: 36, right: 8, top: 8, bottom: 20 };

interface Line {
  color: string; // a class name from index.css, such as "stroke-signal"
  values: number[];
  mhz?: number[]; // its own frequencies, if they differ from the chart's
  dashed?: boolean;
}

/** One chart with any number of lines that share a vertical scale. */
function Chart({ mhz, lines, low, high, ticks, marker }: { mhz: number[]; lines: Line[]; low: number; high: number; ticks: number[]; marker: number }) {
  const first = mhz[0];
  const last = mhz[mhz.length - 1];
  // These two functions turn a frequency or a value into a place on the picture.
  const x = (f: number) => EDGE.left + ((f - first) / (last - first)) * (W - EDGE.left - EDGE.right);
  const y = (v: number) => {
    const inside = Math.min(high, Math.max(low, v)); // keep runaway values on the chart
    return EDGE.top + ((high - inside) / (high - low)) * (H - EDGE.top - EDGE.bottom);
  };
  const digits = last - first < 1 ? 3 : 2;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Chart against frequency">
      {ticks.map(t => (
        <g key={t}>
          <line x1={EDGE.left} x2={W - EDGE.right} y1={y(t)} y2={y(t)} className="stroke-ring" opacity={0.7} />
          <text x={EDGE.left - 4} y={y(t) + 3} textAnchor="end" className="plot-label">{t}</text>
        </g>
      ))}
      {marker >= first && marker <= last && (
        <line x1={x(marker)} x2={x(marker)} y1={EDGE.top} y2={H - EDGE.bottom} className="stroke-amber" strokeDasharray="3 3" />
      )}
      {lines.map(line => (
        <polyline
          key={line.color + (line.dashed ? ' dashed' : '')}
          points={line.values.map((v, i) => `${x((line.mhz ?? mhz)[i]).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
          fill="none"
          className={line.color}
          strokeWidth={line.dashed ? 1.6 : 2.2}
          strokeDasharray={line.dashed ? '4 2.5' : undefined}
        />
      ))}
      <text x={EDGE.left} y={H - 6} className="plot-label">{first.toFixed(digits)}</text>
      <text x={(EDGE.left + W - EDGE.right) / 2} y={H - 6} textAnchor="middle" className="plot-label">MHz</text>
      <text x={W - EDGE.right} y={H - 6} textAnchor="end" className="plot-label">{last.toFixed(digits)}</text>
    </svg>
  );
}

/** A round step (1, 2 or 5 followed by zeros) giving about four lines up the side. */
function niceStep(range: number): number {
  const rough = range / 4;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const lead = rough / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

/** How far a real antenna landed from its model, and what to do about it. */
function describeShift(shiftMHz: number): string {
  const kHz = Math.round(Math.abs(shiftMHz) * 1000);
  if (kHz < 1) return 'right where the model put it.';
  return `${kHz} kHz ${shiftMHz > 0 ? 'higher, so the real one acts a little short.' : 'lower, so the real one acts a little long.'}`;
}

/** SWR against frequency by itself, for the Pattern tab. */
export function SwrChart({ points, toLine, markerMHz }: Pick<SweepChartsProps, 'points' | 'toLine' | 'markerMHz'>) {
  const ratios = points.map(p => swr(toLine(p.impedance, p.frequencyMHz)));
  const { top, ticks } = swrScale(ratios);
  return <Chart mhz={points.map(p => p.frequencyMHz)} lines={[{ color: 'stroke-signal', values: ratios }]} low={1} high={top} ticks={ticks} marker={markerMHz} />;
}

/** The top of an SWR chart, from 3 to 10, and the figures to print up its side. */
function swrScale(ratios: number[]): { top: number; ticks: number[] } {
  const top = Math.min(10, Math.max(3, Math.ceil(Math.max(...ratios))));
  return { top, ticks: top <= 5 ? Array.from({ length: top }, (_, i) => i + 1) : [1, 2, 3, 5, top].filter((t, i, all) => all.indexOf(t) === i) };
}

export function SweepCharts({ points, toLine, matchedBy, markerMHz, measured }: SweepChartsProps) {
  const mhz = points.map(p => p.frequencyMHz);
  const atLine = points.map(p => toLine(p.impedance, p.frequencyMHz));
  const r = atLine.map(z => z.R);
  const x = atLine.map(z => z.X);
  const ratios = points.map((_, i) => swr({ R: r[i], X: x[i] }));

  // Only the part of the measurement that falls inside the sweep can be drawn.
  const real = measured.filter(p => p.frequencyMHz >= mhz[0] && p.frequencyMHz <= mhz[mhz.length - 1]);
  const realMhz = real.map(p => p.frequencyMHz);
  const realSwr = real.map(p => swr(p.impedance));
  const realR = real.map(p => p.impedance.R);
  const realX = real.map(p => p.impedance.X);
  const realBest = realSwr.length > 0 ? realSwr.indexOf(Math.min(...realSwr)) : -1;

  const best = ratios.indexOf(Math.min(...ratios));
  const { top, ticks: swrTicks } = swrScale([...ratios, ...realSwr]);

  // Width of the stretch around the best point that stays under 2:1.
  let from = best;
  let to = best;
  while (from > 0 && ratios[from - 1] <= 2) from--;
  while (to < ratios.length - 1 && ratios[to + 1] <= 2) to++;
  const runsOffChart = from === 0 || to === ratios.length - 1;

  // Resonance is where X crosses zero. Look for neighbors with opposite signs.
  const cross = x.findIndex((v, i) => i > 0 && v >= 0 !== x[i - 1] >= 0);
  const resonance = cross > 0 ? mhz[cross - 1] + ((mhz[cross] - mhz[cross - 1]) * -x[cross - 1]) / (x[cross] - x[cross - 1]) : null;

  const all = [...r, ...x, ...realR, ...realX];
  const step = niceStep(Math.max(40, Math.max(...all) - Math.min(0, ...all)));
  const low = Math.floor(Math.min(0, ...all) / step) * step;
  const high = Math.ceil(Math.max(step, ...all) / step) * step;
  const zTicks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  // The sweep point nearest the frequency at the top of the page, if the sweep covers it.
  const nearest = mhz.reduce((found, f, i) => (Math.abs(f - markerMHz) < Math.abs(mhz[found] - markerMHz) ? i : found), 0);
  const marker = markerMHz >= mhz[0] && markerMHz <= mhz[mhz.length - 1] ? atLine[nearest] : null;

  return (
    <div className="space-y-4">
      <section className="panel">
        <div className="mb-1 flex justify-between gap-2">
          <h3 className="heading">SWR (50 Ω)</h3>
          <span className="text-mute">Best {ratios[best].toFixed(2)} at {mhz[best].toFixed(3)} MHz</span>
        </div>
        <Chart mhz={mhz} lines={[{ color: 'stroke-signal', values: ratios }, ...(real.length > 1 ? [{ color: 'stroke-ink', values: realSwr, mhz: realMhz, dashed: true }] : [])]} low={1} high={top} ticks={swrTicks} marker={markerMHz} />
        <p className="text-mute">
          {ratios[best] > 2
            ? 'SWR never drops below 2:1 in this range.'
            : `2:1 bandwidth: ${runsOffChart ? 'at least ' : ''}${((mhz[to] - mhz[from]) * 1000).toFixed(0)} kHz`}
        </p>
        {real.length > 1 && (
          <p className="text-ink">
            Yours: best {realSwr[realBest].toFixed(2)} at {realMhz[realBest].toFixed(3)} MHz, {describeShift(realMhz[realBest] - mhz[best])}
          </p>
        )}
        {measured.length > 0 && real.length < 2 && <p className="text-warn">Your measurement does not overlap this sweep. Press "Sweep the same range" below.</p>}
      </section>

      <section className="panel">
        <div className="mb-1 flex justify-between gap-2">
          <h3 className="heading">
            <span className="text-signal">R</span> and <span className="text-second">X</span> (Ω)
          </h3>
          <span className="text-mute">{resonance ? `Resonant at ${resonance.toFixed(3)} MHz` : 'No resonance in range'}</span>
        </div>
        <Chart
          mhz={mhz}
          lines={[
            { color: 'stroke-signal', values: r },
            { color: 'stroke-second', values: x },
            ...(real.length > 1 ? [{ color: 'stroke-signal', values: realR, mhz: realMhz, dashed: true }, { color: 'stroke-second', values: realX, mhz: realMhz, dashed: true }] : []),
          ]}
          low={low} high={high} ticks={zTicks} marker={markerMHz} />
        {matchedBy && <p className="text-mute">Shown on the coax side of an ideal {matchedBy}.</p>}
        {real.length > 1 && <p className="text-mute">Solid is the model. Dashed is your measurement.</p>}
      </section>

      <section className="panel">
        <h3 className="heading mb-1">Smith chart</h3>
        <SmithChart model={atLine} measured={real.map(p => p.impedance)} marker={marker} />
        <p className="text-mute">The center is a perfect match, and the green dashes are 2:1. The line runs from {mhz[0].toFixed(2)} to {mhz[mhz.length - 1].toFixed(2)} MHz. The amber dot is {markerMHz} MHz.</p>
      </section>
    </div>
  );
}
