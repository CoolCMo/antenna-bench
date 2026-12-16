// AutoTune.tsx - the "Tune it for me" panel.
//
// PROGRAM FLOW
//   1. You pick a goal and tick the settings it may change.
//   2. minimize() (in optimize.ts) asks for a score for one version after another.
//   3. For each version we build the antenna, solve it with NEC-2, and score the answer.
//   4. The best settings are handed back to the page. "Put it back" restores yours.

import { useEffect, useRef, useState } from 'react';
import type { AntennaModel, Impedance, PointResult } from '../types';
import { designMatching, findPeak, frontToBack, lineSide, swr, checkModel } from '../model/analysis';
import { evenSteps } from '../model/necDeck';
import { fromShare, GOALS, minimize, scoreMatch, scorePattern, toShare, trimmedByDefault, tunableParams, type Goal } from '../model/optimize';
import { describeParam, type ParamValues, type Template } from '../model/recipe';
import type { Units } from '../model/units';
import { cancelTries, solveTry, solveTryImpedances } from '../solver/solverClient';
import { Select } from './Calculators';

/** The figures shown before and after. */
interface Figures { worstSwr: number; gain: number; frontToBack: number }
interface Outcome { before: Figures; after: Figures; from: ParamValues; to: ParamValues; changed: string[]; atLimit: string[]; better: boolean; where: string }

interface AutoTuneProps {
  template: Template;
  params: ParamValues;
  frequencyMHz: number;
  alsoAt: number[]; // other bands this antenna is meant for
  sweepFrom: number;
  sweepTo: number;
  units: Units;
  blocked: string | null;
  /** Builds the antenna with different settings and everything else the same. */
  buildWith: (p: ParamValues) => AntennaModel;
  onResult: (p: ParamValues) => void;
}

export function AutoTune({ template, params, frequencyMHz, alsoAt, sweepFrom, sweepTo, units, blocked, buildWith, onResult }: AutoTuneProps) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState<Goal>('match');
  const [ticks, setTicks] = useState<Record<string, boolean>>({}); // only the ones you changed
  const [progress, setProgress] = useState<{ tries: number; of: number; swr: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each run gets a number. Work that finds its number is out of date stops itself.
  const run = useRef(0);
  const stop = () => {
    run.current += 1;
    cancelTries();
    setProgress(null);
  };
  useEffect(() => () => { run.current += 1; cancelTries(); }, []); // when the panel goes away

  const goals = GOALS.filter(g => template.beam || !g.beamsOnly);
  const picked = goals.find(g => g.id === goal) ?? goals[0];
  const choices = tunableParams(template, params);
  const isTicked = (key: string) => ticks[key] ?? trimmedByDefault(template.params.find(p => p.key === key)!);
  const free = choices.filter(p => isTicked(p.key));

  // Where the match matters: here, on an antenna's other bands, or across the sweep.
  // The design frequency always comes first, because the transformer is chosen there.
  const others = picked.id === 'bandwidth' ? evenSteps(sweepFrom, sweepTo, 7) : picked.id === 'match' ? alsoAt : [];
  const spots = [frequencyMHz, ...others];
  const where = picked.id === 'bandwidth' ? 'Worst SWR in range' : spots.length > 1 ? 'Worst SWR, all its bands' : 'SWR';

  const start = async () => {
    const mine = ++run.current;
    const isCancelled = () => run.current !== mine;
    const of = Math.min(160, 30 + 25 * free.length);
    setOutcome(null);
    setError(null);
    setProgress({ tries: 0, of, swr: NaN });

    const withShares = (x: number[]): ParamValues => ({ ...params, ...Object.fromEntries(free.map((p, i) => [p.key, fromShare(p, x[i])])) });
    /** The coax side of the antenna at each spot that counts, after its transformer or coil. */
    const toLines = (zs: Impedance[]) => {
      const parts = designMatching(zs[0], frequencyMHz, template.match?.(params) ?? { transformer: 1 });
      const lines = zs.map((z, i) => lineSide(z, spots[i], parts));
      return picked.id === 'bandwidth' && lines.length > 1 ? lines.slice(1) : lines;
    };
    const measure = async (p: ParamValues): Promise<{ figures: Figures; result: PointResult }> => {
      const model = buildWith(p);
      const lines = toLines(await solveTryImpedances(model, spots));
      const result = await solveTry(model);
      const peak = findPeak(result.pattern);
      return { result, figures: { worstSwr: Math.max(...lines.map(z => swr(z))), gain: peak.gain, frontToBack: frontToBack(result.pattern, peak) } };
    };

    try {
      const before = await measure(params);
      let tries = 0;
      const score = async (x: number[]): Promise<number> => {
        if (isCancelled()) return 1e6;
        const model = buildWith(withShares(x));
        if (checkModel(model).some(c => c.level === 'error')) return 1e6; // touches the ground
        let points: number;
        let ratio: number;
        if (picked.id === 'gain' || picked.id === 'frontToBack') {
          const result = await solveTry(model);
          const line = toLines([result.impedance])[0];
          ratio = swr(line);
          points = scorePattern(picked.id, result, line, before.figures.gain);
        } else {
          const lines = toLines(await solveTryImpedances(model, spots));
          ratio = Math.max(...lines.map(z => swr(z)));
          points = scoreMatch(lines);
        }
        if (!isCancelled()) setProgress({ tries: ++tries, of, swr: ratio });
        return points;
      };
      const from = free.map(p => toShare(p, params[p.key]));
      const best = await minimize(score, from, { maxTries: of, firstStep: 0.12, isCancelled });
      if (isCancelled()) return;

      const to = withShares(best.x);
      const after = await measure(to);
      if (isCancelled()) return;
      // Did it really help? Judge the rounded settings, not the search's own opinion.
      const rate = (m: typeof before) => (picked.id === 'gain' || picked.id === 'frontToBack'
        ? scorePattern(picked.id, m.result, toLines([m.result.impedance])[0], before.figures.gain)
        : Math.log(m.figures.worstSwr));
      const better = rate(after) < rate(before) - 0.005;
      const changed = free.filter(p => to[p.key] !== params[p.key]).map(p => p.key);
      const atLimit = free.filter((_, i) => best.x[i] < 0.004 || best.x[i] > 0.996).map(p => p.label.toLowerCase());
      setOutcome({ before: before.figures, after: after.figures, from: params, to, changed, atLimit, better, where });
      if (better) onResult(to);
    } catch (e) {
      if (!isCancelled()) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!isCancelled()) setProgress(null);
    }
  };

  if (!open) {
    return <button className="btn btn-primary w-full" onClick={() => setOpen(true)} disabled={blocked !== null || choices.length === 0}>Tune it for me</button>;
  }

  const row = (name: string, key: keyof Figures, unit: string, digits: number) => outcome && (
    <tr className="border-t border-line">
      <td className="py-0.5 text-mute">{name}</td>
      <td className="text-right">{outcome.before[key].toFixed(digits)}{unit}</td>
      <td className="text-right text-ink">{outcome.after[key].toFixed(digits)}{unit}</td>
    </tr>
  );
  const isApplied = outcome?.better === true && outcome.changed.every(k => params[k] === outcome.to[k]);

  return (
    <section className="space-y-3 rounded-md border border-accent p-3">
      <div className="flex justify-between gap-2">
        <h2 className="font-semibold text-ink">Tune it for me</h2>
        <button className="text-mute underline" onClick={() => { stop(); setOpen(false); setOutcome(null); }}>Close</button>
      </div>
      <Select label="What do you want?" value={picked.id} options={goals} onChange={id => setGoal(id as Goal)} />
      <p className="text-mute">{picked.explain}{picked.id === 'match' && alsoAt.length > 0 && ' On this antenna, that means every band it covers.'}</p>
      <fieldset className="space-y-1" disabled={progress !== null}>
        <legend className="mb-1 text-mute">It may change:</legend>
        {choices.map(p => (
          <label key={p.key} className="flex cursor-pointer items-center gap-2 text-ink">
            <input type="checkbox" checked={isTicked(p.key)} onChange={e => setTicks({ ...ticks, [p.key]: e.target.checked })} />
            <span className="flex-1">{p.label}</span>
            <span className="text-mute">{describeParam(p, params[p.key], units)}</span>
          </label>
        ))}
      </fieldset>
      {progress ? (
        <>
          <progress className="block h-1.5 w-full" value={progress.tries} max={progress.of} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-mute" role="status">Try {progress.tries}, at most {progress.of}. {Number.isFinite(progress.swr) && `SWR ${progress.swr > 99 ? 'over 99' : progress.swr.toFixed(2)}`}</span>
            <button className="btn" onClick={stop}>Stop</button>
          </div>
        </>
      ) : (
        <button className="btn btn-primary w-full" onClick={start} disabled={blocked !== null || free.length === 0}>{free.length === 0 ? 'Tick something to change' : 'Start'}</button>
      )}
      {error && <p role="alert" className="text-bad">{error}</p>}
      {outcome && (
        <div className="space-y-2" role="status">
          {outcome.better ? (
            <>
              <table className="w-full">
                <thead className="text-mute"><tr><th /><th className="text-right font-normal">Before</th><th className="text-right font-normal">After</th></tr></thead>
                <tbody>
                  {row(outcome.where, 'worstSwr', ':1', 2)}
                  {row('Peak gain', 'gain', ' dBi', 1)}
                  {template.beam && row('Front-to-back', 'frontToBack', ' dB', 1)}
                  {outcome.changed.map(key => {
                    const p = template.params.find(x => x.key === key);
                    return p && (
                      <tr key={key} className="border-t border-line">
                        <td className="py-0.5 text-mute">{p.label}</td>
                        <td className="text-right">{describeParam(p, outcome.from[key], units)}</td>
                        <td className="text-right text-ink">{describeParam(p, outcome.to[key], units)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {outcome.atLimit.length > 0 && <p className="text-warn">It ran into the limit of: {outcome.atLimit.join(', ')}. A different height or antenna may serve you better.</p>}
              {isApplied && <button className="btn w-full" onClick={() => { onResult(outcome.from); setOutcome(null); }}>Put it back the way it was</button>}
            </>
          ) : (
            <p className="text-ink">It tried, and could not improve on what you have. Let it change more settings, or pick a different goal.</p>
          )}
        </div>
      )}
    </section>
  );
}
