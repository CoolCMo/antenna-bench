// solverClient.ts - the page's side of the conversation with the NEC-2 worker.
//
// PROGRAM FLOW
//   solvePoint(model)  ->  write the deck  ->  send it to a worker
//                      <-  read the report <-  worker replies with NEC's report
//
// The newest request always wins. If you are dragging a slider, an answer for where
// the slider used to be is useless, so the old worker is stopped and replaced.

import type { AntennaModel, Impedance, PointResult, SweepPoint } from '../types';
import { atFrequency } from '../model/buildModel';
import { evenSteps, listDeck, patternGrid, pointDeck } from '../model/necDeck';
import { parsePoint, parseSweep } from '../model/necOutput';
import type { WorkerReply } from './necWorker';

/** One background worker that handles one job at a time. */
class NecRunner {
  private worker: Worker | null = null;
  private busy = false;

  run(deck: string): Promise<string> {
    if (this.busy) this.stop();
    // ??= means "if this is empty, fill it in".
    this.worker ??= new Worker(new URL('./necWorker.ts', import.meta.url), { type: 'module' });
    const worker = this.worker;
    this.busy = true;

    // resolve(...) delivers the answer to whoever is waiting; reject(...) delivers an error.
    return new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        this.busy = false;
        if (event.data.report !== undefined) resolve(event.data.report);
        else reject(new Error(event.data.error ?? 'The solver failed without a reason.'));
      };
      worker.onerror = () => {
        this.stop();
        reject(new Error('The NEC-2 engine could not start. Try reloading the page.'));
      };
      worker.postMessage(deck);
    });
  }

  /** Abandon the current job. Its promise is simply never answered. */
  stop(): void {
    this.worker?.terminate(); // ?. means "only if it exists"
    this.worker = null;
    this.busy = false;
  }
}

// Separate runners, so a long sweep never holds up the live display.
const pointRunner = new NecRunner();
const sweepRunner = new NecRunner();
const bandRunner = new NecRunner();
const tuneRunner = new NecRunner();

export async function solvePoint(model: AntennaModel): Promise<PointResult> {
  const report = await pointRunner.run(pointDeck(model));
  return parsePoint(report, patternGrid(model), model.resistors);
}

export async function solveSweep(model: AntennaModel, startMHz: number, stopMHz: number, steps: number): Promise<SweepPoint[]> {
  const megahertz = evenSteps(startMHz, stopMHz, steps);
  const report = await sweepRunner.run(listDeck(model, megahertz));
  // NEC prints frequency with only 5 digits, so use our own figures.
  return parseSweep(report).map((point, i) => ({ ...point, frequencyMHz: megahertz[i] }));
}

/** Stop a sweep that nobody needs any more. */
export function cancelSweep(): void {
  sweepRunner.stop();
}

/** One try of the automatic tuner, with the full pattern. */
export async function solveTry(model: AntennaModel): Promise<PointResult> {
  const report = await tuneRunner.run(pointDeck(model));
  return parsePoint(report, patternGrid(model), model.resistors);
}

/** One try of the automatic tuner, for impedance only, which is quicker. */
export async function solveTryImpedances(model: AntennaModel, megahertz: number[]): Promise<Impedance[]> {
  const highest = atFrequency(model, Math.max(...megahertz)); // segments short enough for all
  const report = await tuneRunner.run(listDeck(highest, megahertz));
  return parseSweep(report).map(point => point.impedance);
}

/** Stop the automatic tuner. */
export function cancelTries(): void {
  tuneRunner.stop();
}

/**
 * Solve the same physical antenna on several frequencies, one after another.
 * onResult is called as each answer arrives, so the table can fill in as it goes.
 * isCancelled lets the page stop the work early.
 */
export async function solveBands(model: AntennaModel, megahertz: number[], onResult: (result: PointResult) => void, isCancelled: () => boolean): Promise<void> {
  for (const mhz of megahertz) {
    if (isCancelled()) return;
    const there = atFrequency(model, mhz);
    const report = await bandRunner.run(pointDeck(there));
    if (isCancelled()) return;
    onResult(parsePoint(report, patternGrid(there), there.resistors));
  }
}
