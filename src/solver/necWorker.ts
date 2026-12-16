// necWorker.ts - the background thread that runs NEC-2.
//
// A browser page has one main thread. While it does math it cannot draw or answer
// clicks, so the page freezes. A "worker" is a second thread. It shares no
// variables with the page; the two sides can only send each other messages.
//
// This file must be loaded ONLY as a worker. The page never imports it. In the old
// project one file was used both ways, and it ended up answering messages meant
// for the page itself.

import { runNec } from './engine';
// "?url" tells Vite: do not read this file, just give me its web address.
import wasmUrl from './nec2c.wasm?url';

export interface WorkerReply {
  report?: string;
  error?: string;
}

// Download and compile the engine once. A Promise is an IOU for a value that is
// still on its way; "await" below waits for it.
const program: Promise<WebAssembly.Module> = fetch(wasmUrl).then(async response => {
  if (!response.ok) throw new Error(`Could not download the NEC-2 engine (HTTP ${response.status}).`);
  return WebAssembly.compile(await response.arrayBuffer());
});

self.onmessage = async (event: MessageEvent<string>) => {
  let reply: WorkerReply;
  try {
    reply = { report: runNec(await program, event.data) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
