// BandTable.tsx - how the antenna on screen behaves on other ham bands.
// Most useful for a rhombic or a random wire, which are meant to cover many bands.

import { useEffect, useRef, useState } from 'react';
import type { AntennaModel, Impedance, PointResult } from '../types';
import { findPeak, frontToBack, swr } from '../model/analysis';
import { BANDS } from '../model/bands';
import { solveBands } from '../solver/solverClient';

interface BandTableProps {
  model: AntennaModel;
  toLine: (z: Impedance, mhz: number) => Impedance;
  blocked: string | null; // a reason the model cannot be solved
  retuned: boolean; // a magnetic loop, whose capacitor is set again for each band
}

export function BandTable({ model, toLine, blocked, retuned }: BandTableProps) {
  const [answers, setAnswers] = useState<{ model: AntennaModel; results: PointResult[]; done: boolean; error?: string } | null>(null);

  // A "ref" holds a value that survives redraws but does not cause one when it changes.
  // This one always holds the model now on screen, so old work knows it is out of date.
  const latest = useRef(model);
  useEffect(() => { latest.current = model; }, [model]);

  // Far below its design frequency an antenna is hopeless, and far above it the solver
  // needs too many segments. Stay between a quarter and 4.5 times the design frequency.
  const bands = BANDS.filter(b => b.mhz > model.frequencyMHz * 0.24 && b.mhz < model.frequencyMHz * 4.5);
  const current = answers?.model === model ? answers : null;

  const run = async () => {
    const results: PointResult[] = [];
    setAnswers({ model, results: [], done: false });
    try {
      await solveBands(
        model,
        bands.map(b => b.mhz),
        result => {
          results.push(result);
          setAnswers({ model, results: [...results], done: false });
        },
        () => latest.current !== model,
      );
      if (latest.current === model) setAnswers({ model, results, done: true });
    } catch (error) {
      setAnswers({ model, results, done: true, error: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <section className="panel space-y-2">
      <h3 className="heading">This same antenna on other bands</h3>
      {!current && (
        <>
          <p className="text-mute">Keeps the wires as they are and solves them on each ham band nearby.</p>
          <button className="btn w-full" onClick={run} disabled={blocked !== null}>Check {bands.length} bands</button>
        </>
      )}
      {current && (
        <table className="w-full">
          <thead className="text-mute">
            <tr>
              <th className="text-left font-normal">Band</th>
              <th className="text-right font-normal">SWR</th>
              <th className="text-right font-normal">Gain, dBi</th>
              <th className="text-right font-normal">Takeoff</th>
              <th className="text-right font-normal">F/B, dB</th>
            </tr>
          </thead>
          <tbody className="">
            {current.results.map(r => {
              const ratio = swr(toLine(r.impedance, r.frequencyMHz));
              const peak = findPeak(r.pattern);
              const color = ratio <= 2 ? 'text-good' : ratio <= 5 ? 'text-warn' : 'text-bad';
              return (
                <tr key={r.frequencyMHz} className="border-t border-line">
                  <td className="py-0.5 text-ink">{BANDS.find(b => b.mhz === r.frequencyMHz)?.name}</td>
                  <td className={`text-right ${color}`}>{ratio > 99 ? '>99' : ratio.toFixed(1)}</td>
                  <td className="text-right">{peak.gain.toFixed(1)}</td>
                  <td className="text-right">{peak.elevation}°</td>
                  <td className="text-right">{frontToBack(r.pattern, peak).toFixed(0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {current && !current.done && <p className="text-mute">Solving {current.results.length + 1} of {bands.length}…</p>}
      {current?.error && <p role="alert" className="text-bad">{current.error}</p>}
      {current?.done && <p className="text-mute">{retuned ? 'These assume you set the capacitor again for each band, so watch the gain column. It shows what the loop loses on the lower bands.' : 'SWR is at the coax with no tuner. 2:1 or less is ready to go. Up to about 5:1 is within reach of most tuners.'}</p>}
    </section>
  );
}
