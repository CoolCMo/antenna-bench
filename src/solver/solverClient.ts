// solverClient.ts - the page's side of the conversation with the NEC-2 worker.
//
// PROGRAM FLOW
//   solvePoint(model)  ->  write the deck  ->  send it to a worker
//                      <-  read the report <-  worker replies with NEC's report
//
// The newest request always wins. If you are dragging a slider, an answer for where
// the slider used to be is useless, so the old worker is stopped and replaced.

import type { AntennaModel, PointResult, SweepPoint } from '../types';
import { atFrequency } from '../model/buildModel';
import { patternGrid, pointDeck, sweepDeck } from '../model/necDeck';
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

export async function solvePoint(model: AntennaModel): Promise<PointResult> {
  const report = await pointRunner.run(pointDeck(model));
  return parsePoint(report, patternGrid(model.ground), model.resistors);
}

export async function solveSweep(model: AntennaModel, startMHz: number, stopMHz: number, steps: number): Promise<SweepPoint[]> {
  const report = await sweepRunner.run(sweepDeck(model, startMHz, stopMHz, steps));
  // NEC prints frequency with only 5 digits, so recompute it exactly.
  return parseSweep(report).map((point, i) => ({
    ...point,
    frequencyMHz: startMHz + ((stopMHz - startMHz) * i) / (steps - 1),
  }));
}

/** Stop a sweep that nobody needs any more. */
export function cancelSweep(): void {
  sweepRunner.stop();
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
    onResult(parsePoint(report, patternGrid(there.ground), there.resistors));
  }
}
