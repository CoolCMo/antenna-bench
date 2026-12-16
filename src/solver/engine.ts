// engine.ts - runs the real NEC-2 program.
//
// JARGON
//   WebAssembly (wasm)  compiled machine code that browsers can run. nec2c.wasm is
//                       the C program nec2c, compiled for this purpose.
//   WASI                the short list of operating-system services (open a file,
//                       write, exit) that such a program expects to find.
//   shim                a stand-in. A browser has no disk, so a small library
//                       pretends to be one, entirely in memory.
//
// PROGRAM FLOW
//   1. Put the deck in a pretend file called in.nec.
//   2. Run:  nec2c -i in.nec -o out.txt
//   3. Read the pretend file out.txt and return its text.

import { ConsoleStdout, File, OpenFile, PreopenDirectory, WASI } from '@bjorn3/browser_wasi_shim';

export function runNec(program: WebAssembly.Module, deck: string): string {
  const input = new File(new TextEncoder().encode(deck)); // text to bytes
  const folder = new PreopenDirectory('.', new Map([['in.nec', input]]));

  const complaints: string[] = [];
  const collect = ConsoleStdout.lineBuffered(line => complaints.push(line));

  const wasi = new WASI(
    ['nec2c', '-i', 'in.nec', '-o', 'out.txt'], // the command line
    [], // environment variables: none
    [new OpenFile(new File([])), collect, collect, folder], // keyboard, screen, errors, disk
  );

  // A new "instance" each time means new memory, so no run can affect the next.
  const instance = new WebAssembly.Instance(program, { wasi_snapshot_preview1: wasi.wasiImport });
  // "as ..." tells TypeScript a type it has no way to work out for itself.
  const exitCode = wasi.start(instance as { exports: { memory: WebAssembly.Memory; _start: () => unknown } });

  const output = folder.dir.contents.get('out.txt');
  const report = output instanceof File ? new TextDecoder().decode(output.data) : '';

  if (exitCode !== 0) {
    // NEC prints most complaints in the report itself, so look in both places.
    const reason = complaints.join(' ') || report.trim().split('\n').slice(-3).join(' ').replace(/\s+/g, ' ');
    throw new Error(`NEC-2 stopped early. ${reason}`);
  }
  return report;
}
