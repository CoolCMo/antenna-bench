// report.ts - builds the printable report as a small web page.

import type { AntennaModel, PointResult } from '../types';
import { describeMatching, findPeak, frontToBack, lineSide, swr, wireLength, type MatchingParts } from './analysis';
import { conductorName, type Conductor } from './conductors';
import type { Fact, Template } from './templates';
import { formatCut, formatImpedance, formatLength, lengthUnit, metersTo, wavelengthMeters, type Units } from './units';

/** Everything the report shows. Passed as one object so the order cannot be mixed up. */
export interface ReportData {
  template: Template;
  model: AntennaModel;
  result: PointResult;
  conductor: Conductor;
  velocityFactor: number;
  facts: Fact[];
  matching: MatchingParts;
  groundName: string; // in words
  units: Units;
}

export function reportHtml({ template, model, result, conductor, velocityFactor, facts, matching, groundName, units }: ReportData): string {
  const matchedBy = describeMatching(matching);
  const lineZ = lineSide(result.impedance, model.frequencyMHz, matching);
  const z = result.impedance;
  const peak = findPeak(result.pattern);
  const row = (name: string, value: string) => `<tr><th>${name}</th><td>${value}</td></tr>`;

  const wires = model.wires
    .map(w => {
      const ends = [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2].map(v => `<td>${metersTo(units, v).toFixed(units === 'imperial' ? 2 : 3)}</td>`).join('');
      return `<tr><td>${w.tag}</td><td>${w.label}</td><td>${formatCut(units, wireLength(w))}</td>${ends}<td>${w.segments}</td></tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Antenna report: ${template.name}</title>
<style>
  body { font: 11pt/1.4 system-ui, sans-serif; color: #000; background: #fff; margin: 0.5in; }
  h1 { font-size: 17pt; margin: 0; } h2 { font-size: 12pt; margin: 18pt 0 4pt; }
  table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #bbb; padding: 3pt 6pt; text-align: left; }
  .wires { font-size: 8.5pt; } p { margin: 4pt 0; }
  .from { margin-top: 14pt; padding-top: 5pt; border-top: 1px solid #bbb; font-size: 9pt; } .from span { white-space: nowrap; }
</style></head><body>
<h1>${template.name}</h1>
<p>Antenna Bench report, ${new Date().toLocaleString()}. Solved with NEC-2 (nec2c).</p>
<h2>Setup</h2><table>
${row('Frequency', `${model.frequencyMHz} MHz (wavelength ${formatLength(units, wavelengthMeters(model.frequencyMHz))})`)}
${row('Ground', groundName)}
${row('Element', `${conductor.group}: ${conductorName(conductor, units)}`)}
${velocityFactor < 1 ? row('Velocity factor', velocityFactor.toFixed(3)) : ''}
</table>
<h2>Dimensions</h2><table>
${facts.map(f => row(f.label, f.text ?? formatCut(units, f.meters ?? 0))).join('')}
</table>
<h2>Results</h2><table>
${row('Feedpoint impedance', formatImpedance(z))}
${matchedBy ? row(`After an ideal ${matchedBy}`, formatImpedance(lineZ)) : ''}
${row('SWR (50 Ω)', `${swr(lineZ).toFixed(2)}:1`)}
${row('Peak gain', `${peak.gain.toFixed(2)} dBi at ${peak.elevation}° elevation, ${peak.phi}° azimuth`)}
${row('Front-to-back', `${frontToBack(result.pattern, peak).toFixed(1)} dB`)}
${row('Lost as heat in the element', `${(100 - result.efficiencyPct - result.resistorPct).toFixed(1)}%`)}
${result.resistorPct > 0 ? row(matching.loop ? 'Lost in the capacitor and joints' : 'Absorbed by the terminating resistor', `${result.resistorPct.toFixed(0)}%`) : ''}
</table>
<h2>Wires</h2><p>End coordinates are in ${units === 'imperial' ? 'feet' : 'meters'} (${lengthUnit(units)}): X forward, Y sideways, Z up.</p>
<table class="wires"><tr><th>#</th><th>Name</th><th>Length</th><th>X1</th><th>Y1</th><th>Z1</th><th>X2</th><th>Y2</th><th>Z2</th><th>Segments</th></tr>${wires}</table>
<p class="from">From <b>Antenna Bench</b>, a free tool by QSL | Design Foundry: <span>coolcmo.github.io/antenna-bench</span>. © 2026 Christopher C. Moore.</p>
</body></html>`;
}
