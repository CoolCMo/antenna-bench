// report.ts - builds the printable report as a small web page.

import type { AntennaModel, PointResult } from '../types';
import { findPeak, frontToBack, swr, wireLength } from './analysis';
import type { Template } from './templates';
import { formatImpedance, formatLength, wavelengthMeters, type Units } from './units';

const GROUND_NAMES = { free: 'Free space', perfect: 'Perfect ground', real: 'Average ground (εr 13, 0.005 S/m)' };

export function reportHtml(template: Template, model: AntennaModel, result: PointResult, awg: number, units: Units): string {
  const ratio = template.transformer ?? 1;
  const z = result.impedance;
  const peak = findPeak(result.pattern);
  const row = (name: string, value: string) => `<tr><th>${name}</th><td>${value}</td></tr>`;

  const wires = model.wires
    .map(w => {
      const ends = [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2].map(v => `<td>${v.toFixed(3)}</td>`).join('');
      return `<tr><td>${w.tag}</td><td>${w.label}</td><td>${formatLength(units, wireLength(w), 3)}</td>${ends}<td>${w.segments}</td></tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Antenna report: ${template.name}</title>
<style>
  body { font: 11pt/1.4 system-ui, sans-serif; color: #000; background: #fff; margin: 0.5in; }
  h1 { font-size: 17pt; margin: 0; } h2 { font-size: 12pt; margin: 18pt 0 4pt; }
  table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #bbb; padding: 3pt 6pt; text-align: left; }
  .wires { font-size: 8.5pt; } p { margin: 4pt 0; }
</style></head><body>
<h1>${template.name}</h1>
<p>Antenna Bench report, ${new Date().toLocaleString()}. Solved with NEC-2 (nec2c).</p>
<h2>Setup</h2><table>
${row('Frequency', `${model.frequencyMHz} MHz (wavelength ${formatLength(units, wavelengthMeters(model.frequencyMHz))})`)}
${row('Ground', GROUND_NAMES[model.ground])}
${row('Wire', `${awg} AWG bare copper`)}
</table>
<h2>Results</h2><table>
${row('Feedpoint impedance', formatImpedance(z))}
${ratio > 1 ? row(`After an ideal ${ratio}:1 transformer`, formatImpedance({ R: z.R / ratio, X: z.X / ratio })) : ''}
${row('SWR (50 Ω)', `${swr({ R: z.R / ratio, X: z.X / ratio }).toFixed(2)}:1`)}
${row('Peak gain', `${peak.gain.toFixed(2)} dBi at ${peak.elevation}° elevation, ${peak.phi}° azimuth`)}
${row('Front-to-back', `${frontToBack(result.pattern, peak).toFixed(1)} dB`)}
${row('Wire efficiency', `${result.efficiencyPct.toFixed(1)}%`)}
</table>
<h2>Wires</h2><p>End coordinates are in meters: X forward, Y sideways, Z up.</p>
<table class="wires"><tr><th>#</th><th>Name</th><th>Length</th><th>X1</th><th>Y1</th><th>Z1</th><th>X2</th><th>Y2</th><th>Z2</th><th>Segments</th></tr>${wires}</table>
</body></html>`;
}
