// SweepCharts.tsx - SWR and impedance plotted against frequency.

import type { Impedance, SweepPoint } from '../types';
import { swr } from '../model/analysis';

interface SweepChartsProps {
  points: SweepPoint[];
  /** Converts antenna impedance to what the coax sees, after any transformer or coil. */
  toLine: (z: Impedance, mhz: number) => Impedance;
  matchedBy: string | null; // what does the converting, in words
  markerMHz: number; // the frequency set at the top of the page
}

// Drawing area, in SVG units. The plot sits inside these edges.
const W = 340;
const H = 160;
const EDGE = { left: 36, right: 8, top: 8, bottom: 20 };

interface Line {
  color: string;
  values: number[];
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
          <line x1={EDGE.left} x2={W - EDGE.right} y1={y(t)} y2={y(t)} stroke="#1f2937" />
          <text x={EDGE.left - 4} y={y(t) + 3} textAnchor="end" className="plot-label">{t}</text>
        </g>
      ))}
      {marker >= first && marker <= last && (
        <line x1={x(marker)} x2={x(marker)} y1={EDGE.top} y2={H - EDGE.bottom} stroke="#fbbf24" strokeDasharray="3 3" />
      )}
      {lines.map(line => (
        <polyline
          key={line.color}
          points={line.values.map((v, i) => `${x(mhz[i]).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
          fill="none"
          stroke={line.color}
          strokeWidth={2}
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

export function SweepCharts({ points, toLine, matchedBy, markerMHz }: SweepChartsProps) {
  const mhz = points.map(p => p.frequencyMHz);
  const atLine = points.map(p => toLine(p.impedance, p.frequencyMHz));
  const r = atLine.map(z => z.R);
  const x = atLine.map(z => z.X);
  const ratios = points.map((_, i) => swr({ R: r[i], X: x[i] }));

  const best = ratios.indexOf(Math.min(...ratios));
  const top = Math.min(10, Math.max(3, Math.ceil(Math.max(...ratios)))); // SWR scale: 3 to 10
  const swrTicks = top <= 5 ? Array.from({ length: top }, (_, i) => i + 1) : [1, 2, 3, 5, top].filter((t, i, all) => all.indexOf(t) === i);

  // Width of the stretch around the best point that stays under 2:1.
  let from = best;
  let to = best;
  while (from > 0 && ratios[from - 1] <= 2) from--;
  while (to < ratios.length - 1 && ratios[to + 1] <= 2) to++;
  const runsOffChart = from === 0 || to === ratios.length - 1;

  // Resonance is where X crosses zero. Look for neighbors with opposite signs.
  const cross = x.findIndex((v, i) => i > 0 && v >= 0 !== x[i - 1] >= 0);
  const resonance = cross > 0 ? mhz[cross - 1] + ((mhz[cross] - mhz[cross - 1]) * -x[cross - 1]) / (x[cross] - x[cross - 1]) : null;

  const step = niceStep(Math.max(40, Math.max(...r, ...x) - Math.min(0, ...r, ...x)));
  const low = Math.floor(Math.min(0, ...r, ...x) / step) * step;
  const high = Math.ceil(Math.max(step, ...r, ...x) / step) * step;
  const zTicks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  return (
    <div className="space-y-3">
      <section className="panel">
        <div className="mb-1 flex justify-between gap-2">
          <h3 className="font-medium text-gray-300">SWR (50 Ω)</h3>
          <span className="mono text-emerald-400">Best {ratios[best].toFixed(2)} at {mhz[best].toFixed(3)} MHz</span>
        </div>
        <Chart mhz={mhz} lines={[{ color: '#34d399', values: ratios }]} low={1} high={top} ticks={swrTicks} marker={markerMHz} />
        <p className="text-gray-400">
          {ratios[best] > 2
            ? 'SWR never drops below 2:1 in this range.'
            : `2:1 bandwidth: ${runsOffChart ? 'at least ' : ''}${((mhz[to] - mhz[from]) * 1000).toFixed(0)} kHz`}
        </p>
      </section>

      <section className="panel">
        <div className="mb-1 flex justify-between gap-2">
          <h3 className="font-medium text-gray-300">
            <span className="text-sky-400">R</span> and <span className="text-rose-400">X</span> (Ω)
          </h3>
          <span className="mono text-sky-300">{resonance ? `Resonant at ${resonance.toFixed(3)} MHz` : 'No resonance in range'}</span>
        </div>
        <Chart mhz={mhz} lines={[{ color: '#38bdf8', values: r }, { color: '#fb7185', values: x }]} low={low} high={high} ticks={zTicks} marker={markerMHz} />
        {matchedBy && <p className="text-gray-400">Shown on the coax side of an ideal {matchedBy}.</p>}
      </section>
    </div>
  );
}
